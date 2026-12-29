use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use uuid::Uuid;

use crate::features::{e4mc_work_dir, gate_work_dir, read_backend_server_port};
use crate::AppState;

const ADOPTIUM_JAVA21_API: &str =
    "https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse";
const E4MCBIAT_LATEST_API: &str =
    "https://api.github.com/repos/DuncanRuns/e4mcbiat/releases/latest";
const MINEKUBE_GATE_LATEST_API: &str = "https://api.github.com/repos/minekube/gate/releases/latest";
const GEYSER_LATEST_API: &str =
    "https://download.geysermc.org/v2/projects/geyser/versions/latest/builds/latest";

const MAX_BINARY_BYTES: u64 = 160 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledComponentResult {
    pub component: String,
    pub version: String,
    pub path: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct AdoptiumRelease {
    #[serde(default)]
    release_name: String,
    binary: AdoptiumBinary,
}

#[derive(Debug, Clone, Deserialize)]
struct AdoptiumBinary {
    package: AdoptiumPackage,
}

#[derive(Debug, Clone, Deserialize)]
struct AdoptiumPackage {
    link: String,
    checksum: String,
}

#[derive(Debug, Clone, Deserialize)]
struct GeyserBuild {
    version: String,
    build: u64,
    downloads: GeyserDownloads,
}

#[derive(Debug, Clone, Deserialize)]
struct GeyserDownloads {
    standalone: GeyserStandaloneArtifact,
}

#[derive(Debug, Clone, Deserialize)]
struct GeyserStandaloneArtifact {
    name: String,
    sha256: String,
}

fn build_http_agent(timeout_secs: u64) -> ureq::Agent {
    let tls = ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::NativeTls)
        .root_certs(ureq::tls::RootCerts::PlatformVerifier)
        .build();
    ureq::Agent::config_builder()
        .tls_config(tls)
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        .user_agent("MinecraftServerManager/0.1.0")
        .build()
        .new_agent()
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn normalize_expected_sha256(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed)
        .trim()
        .to_ascii_lowercase();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex)
    } else {
        None
    }
}

fn verify_sha256_if_present(bytes: &[u8], expected: Option<&str>) -> Result<String, String> {
    let actual = sha256_hex(bytes);
    if let Some(exp_raw) = expected {
        if let Some(exp) = normalize_expected_sha256(exp_raw) {
            if actual != exp {
                return Err(format!(
                    "SHA-256 ไม่ตรงกับต้นทาง (expected {exp}, got {actual})"
                ));
            }
        }
    }
    Ok(actual)
}

fn check_magic(bytes: &[u8], expected: &[u8], label: &str) -> Result<(), String> {
    if bytes.len() < expected.len() || &bytes[..expected.len()] != expected {
        return Err(format!("ไฟล์ที่ดาวน์โหลดไม่ใช่ {label} ที่ถูกต้อง"));
    }
    Ok(())
}

fn download_bytes(url: &str, timeout_secs: u64) -> Result<Vec<u8>, String> {
    if !url.starts_with("https://") {
        return Err("อนุญาตเฉพาะการดาวน์โหลดผ่าน HTTPS เท่านั้น".to_string());
    }
    let agent = build_http_agent(timeout_secs);
    let mut resp = agent
        .get(url)
        .call()
        .map_err(|e| format!("ดาวน์โหลดไม่สำเร็จ: {e}"))?;
    resp.body_mut()
        .with_config()
        .limit(MAX_BINARY_BYTES)
        .read_to_vec()
        .map_err(|e| format!("อ่านข้อมูลดาวน์โหลดไม่สำเร็จ: {e}"))
}

fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("สร้างโฟลเดอร์ไม่สำเร็จ: {e}"))?;
    }
    let tmp = target.with_extension(format!("tmp-{}", Uuid::new_v4()));
    let mut file = File::create(&tmp).map_err(|e| format!("สร้างไฟล์ชั่วคราวไม่สำเร็จ: {e}"))?;
    file.write_all(bytes)
        .map_err(|e| format!("เขียนไฟล์ไม่สำเร็จ: {e}"))?;
    file.sync_all().ok();
    drop(file);
    if target.exists() {
        let _ = fs::remove_file(target);
    }
    fs::rename(&tmp, target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("ย้ายไฟล์เข้าปลายทางไม่สำเร็จ: {e}")
    })?;
    Ok(())
}

fn pick_e4mc_asset(release: &GithubRelease) -> Option<&GithubAsset> {
    release
        .assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase().ends_with("-all.jar"))
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".jar"))
        })
}

fn pick_gate_windows_asset(release: &GithubRelease) -> Option<&GithubAsset> {
    release.assets.iter().find(|a| {
        let lower = a.name.to_ascii_lowercase();
        lower.contains("windows") && lower.contains("amd64") && lower.ends_with(".exe")
    })
}

fn extract_java_zip_safely(zip_bytes: &[u8], dest_dir: &Path) -> Result<PathBuf, String> {
    let cursor = io::Cursor::new(zip_bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|e| format!("เปิดไฟล์ ZIP ของ Java 21 ไม่ได้: {e}"))?;

    let stage_dir = dest_dir.with_file_name(format!("jdk-21-stage-{}", Uuid::new_v4()));
    fs::create_dir_all(&stage_dir).map_err(|e| format!("สร้างโฟลเดอร์ชั่วคราวไม่ได้: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("อ่านรายการใน ZIP ไม่ได้: {e}"))?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        // Strip single top-level directory (e.g. jdk-21.0.x+y-jre/)
        let stripped: PathBuf = rel.components().skip(1).collect();
        if stripped.as_os_str().is_empty() {
            continue;
        }
        let out_path = stage_dir.join(&stripped);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("สร้างโฟลเดอร์ย่อยไม่ได้: {e}"))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("สร้างโฟลเดอร์ไฟล์ไม่ได้: {e}"))?;
            }
            let mut out_file =
                File::create(&out_path).map_err(|e| format!("สร้างไฟล์ปลายทางไม่ได้: {e}"))?;
            io::copy(&mut entry, &mut out_file)
                .map_err(|e| format!("แตกไฟล์ Java 21 ไม่สำเร็จ: {e}"))?;
        }
    }

    let staged_java = stage_dir.join("bin").join("java.exe");
    if !staged_java.is_file() {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("ไม่พบ bin/java.exe หลังแตกไฟล์ Adoptium Java 21".to_string());
    }

    if dest_dir.exists() {
        fs::remove_dir_all(dest_dir)
            .map_err(|e| format!("ลบโฟลเดอร์ Java 21 เดิมไม่ได้ (ปิดเซิร์ฟเวอร์ก่อนลองใหม่): {e}"))?;
    }
    if let Some(parent) = dest_dir.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("สร้างโฟลเดอร์ tools ไม่ได้: {e}"))?;
    }
    fs::rename(&stage_dir, dest_dir).map_err(|e| {
        let _ = fs::remove_dir_all(&stage_dir);
        format!("ย้าย Java 21 เข้าปลายทางไม่ได้: {e}")
    })?;
    Ok(dest_dir.join("bin").join("java.exe"))
}

fn generate_default_gate_config(backend_port: u16, floodgate_key_path: Option<&Path>) -> String {
    let secret = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let secret48 = &secret[..48];
    let bedrock_section = if let Some(key_path) = floodgate_key_path {
        let escaped = key_path.to_string_lossy().replace('\'', "''");
        format!(
            "  bedrock:\r\n\
    enabled: true\r\n\
    geyserListenAddr: 127.0.0.1:25567\r\n\
    usernameFormat: \".%s\"\r\n\
    preserveDotPrefix: true\r\n\
    floodgateKeyPath: '{escaped}'\r\n\
    backendFloodgate:\r\n\
      enabled: true\r\n\
      allowedServers:\r\n\
        - survival\r\n\
      unlinkedIdentity: floodgate\r\n"
        )
    } else {
        "  bedrock:\r\n    enabled: false\r\n".to_string()
    };

    format!(
        "config:\r\n\
  bind: 0.0.0.0:25565\r\n\
  onlineMode: true\r\n\
  compression:\r\n\
    threshold: 512\r\n\
    level: 1\r\n\
  status:\r\n\
    motd: \"Minecraft Server Manager\"\r\n\
    showMaxPlayers: 10\r\n\
  forwarding:\r\n\
    mode: velocity\r\n\
    velocitySecret: \"{secret48}\"\r\n\
  servers:\r\n\
    survival: 127.0.0.1:{backend_port}\r\n\
  try:\r\n\
    - survival\r\n\
{bedrock_section}\
connect:\r\n\
  enabled: true\r\n\
  allowOfflineModePlayers: false\r\n"
    )
}

#[tauri::command]
pub async fn install_portable_java21(
    state: State<'_, AppState>,
) -> Result<InstalledComponentResult, String> {
    let dest_dir = state
        .default_servers_root
        .parent()
        .unwrap_or(&state.default_servers_root)
        .join("tools")
        .join("jdk-21");

    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<InstalledComponentResult, String> {
            let agent = build_http_agent(30);
            let releases: Vec<AdoptiumRelease> = agent
                .get(ADOPTIUM_JAVA21_API)
                .call()
                .map_err(|e| format!("ดึงข้อมูล Adoptium Java 21 ไม่สำเร็จ: {e}"))?
                .body_mut()
                .read_json()
                .map_err(|e| format!("แปลงข้อมูล Adoptium JSON ไม่สำเร็จ: {e}"))?;
            let rel = releases
                .first()
                .ok_or_else(|| "ไม่พบแพ็กเกจ Java 21 สำหรับ Windows x64".to_string())?;
            let bytes = download_bytes(&rel.binary.package.link, 180)?;
            check_magic(&bytes, b"PK\x03\x04", "ZIP")?;
            let sha256 = verify_sha256_if_present(&bytes, Some(&rel.binary.package.checksum))?;
            let java_exe = extract_java_zip_safely(&bytes, &dest_dir)?;
            Ok(InstalledComponentResult {
                component: "java21".to_string(),
                version: rel.release_name.clone(),
                path: java_exe.to_string_lossy().into_owned(),
                sha256,
                size_bytes: bytes.len() as u64,
                note: "ติดตั้ง Eclipse Temurin JRE 21 และตรวจ SHA-256 เรียบร้อย".to_string(),
            })
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "installer",
            &format!("Installed portable Java 21 ({})", res.version),
        );
    }
    Ok(res)
}

#[tauri::command]
pub async fn install_e4mcbiat(
    state: State<'_, AppState>,
) -> Result<InstalledComponentResult, String> {
    let e4_dir = e4mc_work_dir(&state.default_servers_root);
    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<InstalledComponentResult, String> {
            let agent = build_http_agent(30);
            let rel: GithubRelease = agent
                .get(E4MCBIAT_LATEST_API)
                .call()
                .map_err(|e| format!("ดึงรายการ e4mcbiat ไม่สำเร็จ: {e}"))?
                .body_mut()
                .read_json()
                .map_err(|e| format!("แปลง JSON ของ e4mcbiat ไม่สำเร็จ: {e}"))?;
            let asset = pick_e4mc_asset(&rel)
                .ok_or_else(|| "ไม่พบไฟล์ JAR ใน release ล่าสุดของ e4mcbiat".to_string())?;
            let bytes = download_bytes(&asset.browser_download_url, 120)?;
            check_magic(&bytes, b"PK\x03\x04", "JAR")?;
            let sha256 = verify_sha256_if_present(&bytes, asset.digest.as_deref())?;
            let target = e4_dir.join(&asset.name);
            write_atomic(&target, &bytes)?;
            Ok(InstalledComponentResult {
                component: "e4mcbiat".to_string(),
                version: rel.tag_name,
                path: target.to_string_lossy().into_owned(),
                sha256,
                size_bytes: bytes.len() as u64,
                note: "ติดตั้ง e4mcbiat ล่าสุดเรียบร้อย (พร้อมเปิดอุโมงค์ Java QUIC)".to_string(),
            })
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "installer",
            &format!("Installed e4mcbiat {}", res.version),
        );
    }
    Ok(res)
}

#[tauri::command]
pub async fn install_minekube_gate(
    instance_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<InstalledComponentResult, String> {
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let (backend_port, floodgate_key) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        if let Some(id) = instance_id.as_deref() {
            if let Ok(Some(rec)) = db.get_server_instance(id) {
                let work_dir = PathBuf::from(&rec.working_dir);
                let port = read_backend_server_port(&work_dir, rec.port);
                let key = work_dir.join("config").join("floodgate").join("key.pem");
                (port, if key.is_file() { Some(key) } else { None })
            } else {
                (25566, None)
            }
        } else {
            (25566, None)
        }
    };

    let res = tauri::async_runtime::spawn_blocking(
        move || -> Result<InstalledComponentResult, String> {
            let agent = build_http_agent(30);
            let rel: GithubRelease = agent
                .get(MINEKUBE_GATE_LATEST_API)
                .call()
                .map_err(|e| format!("ดึงรายการ Minekube Gate ไม่สำเร็จ: {e}"))?
                .body_mut()
                .read_json()
                .map_err(|e| format!("แปลง JSON ของ Minekube Gate ไม่สำเร็จ: {e}"))?;
            let asset = pick_gate_windows_asset(&rel)
                .ok_or_else(|| "ไม่พบ gate_windows_amd64.exe ใน release ล่าสุด".to_string())?;
            let bytes = download_bytes(&asset.browser_download_url, 150)?;
            check_magic(&bytes, b"MZ", "Windows EXE")?;
            let sha256 = verify_sha256_if_present(&bytes, asset.digest.as_deref())?;
            let target = gate_dir.join("gate.exe");
            write_atomic(&target, &bytes)?;

            let cfg_path = gate_dir.join("config.yml");
            let cfg_note = if !cfg_path.is_file() {
                let cfg = generate_default_gate_config(backend_port, floodgate_key.as_deref());
                write_atomic(&cfg_path, cfg.as_bytes())?;
                " (สร้าง config.yml พร้อมคีย์ velocitySecret ใหม่แบบสุ่มแล้ว)"
            } else {
                " (คงไฟล์ config.yml เดิมไว้)"
            };

            Ok(InstalledComponentResult {
                component: "minekube-gate".to_string(),
                version: rel.tag_name,
                path: target.to_string_lossy().into_owned(),
                sha256,
                size_bytes: bytes.len() as u64,
                note: format!("ติดตั้ง Minekube Gate เรียบร้อย{cfg_note}"),
            })
        },
    )
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "installer",
            &format!("Installed Minekube Gate {}", res.version),
        );
    }
    Ok(res)
}

#[tauri::command]
pub async fn install_geyser_standalone(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<InstalledComponentResult, String> {
    let working_dir = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        PathBuf::from(rec.working_dir)
    };
    let geyser_dir = working_dir.join("geyser-standalone");

    let res = tauri::async_runtime::spawn_blocking(move || -> Result<InstalledComponentResult, String> {
        let agent = build_http_agent(30);
        let build: GeyserBuild = agent
            .get(GEYSER_LATEST_API)
            .call()
            .map_err(|e| format!("ดึงข้อมูล GeyserMC ไม่สำเร็จ: {e}"))?
            .body_mut()
            .read_json()
            .map_err(|e| format!("แปลง JSON ของ GeyserMC ไม่สำเร็จ: {e}"))?;
        let dl_url = format!(
            "https://download.geysermc.org/v2/projects/geyser/versions/{}/builds/{}/downloads/standalone",
            build.version, build.build
        );
        let bytes = download_bytes(&dl_url, 150)?;
        check_magic(&bytes, b"PK\x03\x04", "JAR")?;
        let sha256 = verify_sha256_if_present(&bytes, Some(&build.downloads.standalone.sha256))?;
        let target = geyser_dir.join(&build.downloads.standalone.name);
        write_atomic(&target, &bytes)?;
        Ok(InstalledComponentResult {
            component: "geyser-standalone".to_string(),
            version: format!("{}-b{}", build.version, build.build),
            path: target.to_string_lossy().into_owned(),
            sha256,
            size_bytes: bytes.len() as u64,
            note: "ติดตั้ง Geyser-Standalone และตรวจ SHA-256 เรียบร้อย".to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "installer",
            Some(&instance_id),
            &format!("Installed Geyser-Standalone {}", res.version),
        );
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_expected_github_assets() {
        let e4 = GithubRelease {
            tag_name: "v0.2.2".to_string(),
            assets: vec![
                GithubAsset {
                    name: "e4mcbiat-0.2.2.jar".to_string(),
                    browser_download_url: "https://example.com/slim.jar".to_string(),
                    digest: None,
                },
                GithubAsset {
                    name: "e4mcbiat-0.2.2-all.jar".to_string(),
                    browser_download_url: "https://example.com/all.jar".to_string(),
                    digest: None,
                },
            ],
        };
        assert_eq!(
            pick_e4mc_asset(&e4).map(|a| a.name.as_str()),
            Some("e4mcbiat-0.2.2-all.jar")
        );

        let gate = GithubRelease {
            tag_name: "v0.86.1".to_string(),
            assets: vec![
                GithubAsset {
                    name: "gate_0.86.1_linux_amd64".to_string(),
                    browser_download_url: "https://example.com/linux".to_string(),
                    digest: None,
                },
                GithubAsset {
                    name: "gate_0.86.1_windows_amd64.exe".to_string(),
                    browser_download_url: "https://example.com/win.exe".to_string(),
                    digest: Some("sha256:abc".to_string()),
                },
            ],
        };
        assert_eq!(
            pick_gate_windows_asset(&gate).map(|a| a.name.as_str()),
            Some("gate_0.86.1_windows_amd64.exe")
        );
    }

    #[test]
    fn verifies_sha256_and_generates_unique_gate_secret() {
        let data = b"hello minecraft";
        let expected = sha256_hex(data);
        assert!(verify_sha256_if_present(data, Some(&format!("sha256:{expected}"))).is_ok());
        assert!(verify_sha256_if_present(
            data,
            Some("0000000000000000000000000000000000000000000000000000000000000000")
        )
        .is_err());

        let c1 = generate_default_gate_config(25566, None);
        let c2 = generate_default_gate_config(25566, None);
        assert!(c1.contains("127.0.0.1:25566"));
        assert!(c1.contains("connect:"));
        assert_ne!(c1, c2);
    }
}
