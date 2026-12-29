use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::ZipArchive;

use crate::ServerCoreError;

const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModInfo {
    pub file_name: String,
    pub enabled: bool,
    pub mod_id: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub environment: String,
    pub minecraft_requirement: Option<String>,
    pub loader_requirement: Option<String>,
    pub license: Option<String>,
    pub size_bytes: u64,
    pub sha256: String,
    pub compatibility_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModrinthSearchHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub server_side: String,
    pub client_side: String,
    pub license: String,
    pub page_url: String,
}

#[derive(Debug, Deserialize)]
struct FabricModJson {
    id: Option<String>,
    name: Option<String>,
    version: Option<String>,
    environment: Option<String>,
    authors: Option<Vec<serde_json::Value>>,
    license: Option<serde_json::Value>,
    depends: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
struct ModrinthSearchResponse {
    hits: Vec<ModrinthHitRaw>,
}

#[derive(Debug, Deserialize)]
struct ModrinthHitRaw {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    author: String,
    downloads: u64,
    server_side: String,
    client_side: String,
    license: String,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersion {
    version_number: String,
    files: Vec<ModrinthVersionFile>,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersionFile {
    url: String,
    filename: String,
    primary: bool,
    hashes: Option<ModrinthHashes>,
}

#[derive(Debug, Deserialize)]
struct ModrinthHashes {
    sha256: Option<String>,
}

fn build_http_agent(timeout_secs: u64) -> ureq::Agent {
    let tls = ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::NativeTls)
        .root_certs(ureq::tls::RootCerts::PlatformVerifier)
        .build();
    ureq::Agent::config_builder()
        .tls_config(tls)
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        .user_agent("MinecraftServerManager/0.1.0 (local-desktop)")
        .build()
        .new_agent()
}

pub fn sha256_file_hex(path: &Path) -> Result<String, ServerCoreError> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(hex_encode(&digest))
}

pub fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn parse_fabric_mod_json(jar_path: &Path) -> Option<FabricModJson> {
    let file = File::open(jar_path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let mut entry = archive.by_name("fabric.mod.json").ok()?;
    let mut text = String::new();
    entry.read_to_string(&mut text).ok()?;
    serde_json::from_str(&text).ok()
}

fn extract_author(authors: Option<Vec<serde_json::Value>>) -> Option<String> {
    let list = authors?;
    let names: Vec<String> = list
        .into_iter()
        .filter_map(|v| match v {
            serde_json::Value::String(s) => Some(s),
            serde_json::Value::Object(map) => map
                .get("name")
                .and_then(|n| n.as_str())
                .map(ToOwned::to_owned),
            _ => None,
        })
        .take(3)
        .collect();
    if names.is_empty() {
        None
    } else {
        Some(names.join(", "))
    }
}

fn extract_license(val: Option<serde_json::Value>) -> Option<String> {
    match val? {
        serde_json::Value::String(s) => Some(s),
        serde_json::Value::Array(arr) => {
            let items: Vec<String> = arr
                .into_iter()
                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                .collect();
            if items.is_empty() {
                None
            } else {
                Some(items.join(", "))
            }
        }
        _ => None,
    }
}

fn value_as_req_string(val: Option<&serde_json::Value>) -> Option<String> {
    match val? {
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Array(arr) => {
            let items: Vec<String> = arr
                .iter()
                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                .collect();
            if items.is_empty() {
                None
            } else {
                Some(items.join(" | "))
            }
        }
        _ => None,
    }
}

pub fn scan_instance_mods(mods_dir: &Path) -> Result<Vec<InstalledModInfo>, ServerCoreError> {
    if !mods_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut mods = Vec::new();
    for entry in fs::read_dir(mods_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        let lower = file_name.to_ascii_lowercase();
        let enabled = if lower.ends_with(".jar") {
            true
        } else if lower.ends_with(".jar.disabled") {
            false
        } else {
            continue;
        };

        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let sha256 = sha256_file_hex(&path).unwrap_or_default();
        let meta = parse_fabric_mod_json(&path);

        let (mod_id, name, version, author, environment, mc_req, loader_req, license) = match meta {
            Some(m) => {
                let env = m.environment.unwrap_or_else(|| "*".to_string());
                let mc_req = m
                    .depends
                    .as_ref()
                    .and_then(|d| value_as_req_string(d.get("minecraft")));
                let loader_req = m
                    .depends
                    .as_ref()
                    .and_then(|d| value_as_req_string(d.get("fabricloader")));
                let id = m.id.unwrap_or_else(|| file_name.clone());
                let name = m.name.unwrap_or_else(|| id.clone());
                let ver = m.version.unwrap_or_else(|| "unknown".to_string());
                (
                    id,
                    name,
                    ver,
                    extract_author(m.authors),
                    env,
                    mc_req,
                    loader_req,
                    extract_license(m.license),
                )
            }
            None => (
                file_name.clone(),
                file_name.clone(),
                "unknown".to_string(),
                None,
                "unknown".to_string(),
                None,
                None,
                None,
            ),
        };

        let compatibility_warning = if environment.eq_ignore_ascii_case("client") {
            Some("Mod นี้ระบุว่าเป็น client-only อาจทำให้เซิร์ฟเวอร์เปิดไม่ขึ้น".to_string())
        } else {
            None
        };

        mods.push(InstalledModInfo {
            file_name,
            enabled,
            mod_id,
            name,
            version,
            author,
            environment,
            minecraft_requirement: mc_req,
            loader_requirement: loader_req,
            license,
            size_bytes,
            sha256,
            compatibility_warning,
        });
    }
    mods.sort_by_key(|a| a.name.to_lowercase());
    Ok(mods)
}

fn validate_mod_filename(file_name: &str) -> Result<(), ServerCoreError> {
    if file_name.is_empty()
        || file_name.contains("..")
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.chars().any(char::is_control)
    {
        return Err(ServerCoreError::Validation(
            "Invalid mod filename".to_string(),
        ));
    }
    let lower = file_name.to_ascii_lowercase();
    if !lower.ends_with(".jar") && !lower.ends_with(".jar.disabled") {
        return Err(ServerCoreError::Validation(
            "Mod filename must end with .jar or .jar.disabled".to_string(),
        ));
    }
    Ok(())
}

pub fn toggle_mod_enabled(
    mods_dir: &Path,
    file_name: &str,
    enable: bool,
) -> Result<String, ServerCoreError> {
    validate_mod_filename(file_name)?;
    let src = app_core::safe_join(mods_dir, Path::new(file_name))?;
    if !src.is_file() {
        return Err(ServerCoreError::MissingFile(file_name.to_string()));
    }
    let target_name = if enable {
        file_name
            .strip_suffix(".disabled")
            .unwrap_or(file_name)
            .to_string()
    } else if file_name.to_ascii_lowercase().ends_with(".disabled") {
        file_name.to_string()
    } else {
        format!("{file_name}.disabled")
    };
    if target_name == file_name {
        return Ok(target_name);
    }
    let dst = app_core::safe_join(mods_dir, Path::new(&target_name))?;
    fs::rename(&src, &dst)?;
    Ok(target_name)
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Live search against Modrinth API v2 filtered strictly to Fabric server-compatible mods.
pub fn search_modrinth_fabric_mods(
    query: &str,
    minecraft_version: &str,
    limit: u8,
) -> Result<Vec<ModrinthSearchHit>, ServerCoreError> {
    let facets = format!(
        r#"[["categories:fabric"],["versions:{}"],["project_type:mod"],["server_side:required","server_side:optional"]]"#,
        minecraft_version.trim()
    );
    let url = format!(
        "{MODRINTH_API_BASE}/search?query={}&facets={}&limit={}",
        percent_encode(query.trim()),
        percent_encode(&facets),
        limit.clamp(1, 20)
    );
    let agent = build_http_agent(25);
    let resp: ModrinthSearchResponse = agent
        .get(&url)
        .call()
        .map_err(|e| ServerCoreError::Process(format!("Modrinth search failed: {e}")))?
        .body_mut()
        .read_json()
        .map_err(|e| ServerCoreError::Process(format!("Modrinth response invalid: {e}")))?;

    Ok(resp
        .hits
        .into_iter()
        .map(|h| ModrinthSearchHit {
            page_url: format!("https://modrinth.com/mod/{}", h.slug),
            project_id: h.project_id,
            slug: h.slug,
            title: h.title,
            description: h.description,
            author: h.author,
            downloads: h.downloads,
            server_side: h.server_side,
            client_side: h.client_side,
            license: h.license,
        })
        .collect())
}

/// Downloads the latest compatible Fabric JAR from Modrinth into `mods_dir`.
/// Never allows installing into Horizon paths.
pub fn install_modrinth_fabric_mod(
    mods_dir: &Path,
    project_id_or_slug: &str,
    minecraft_version: &str,
) -> Result<(PathBuf, String, String), ServerCoreError> {
    let lower_dir = mods_dir.to_string_lossy().to_ascii_lowercase();
    if lower_dir.contains("horizon") {
        return Err(ServerCoreError::Validation(
            "Installing Fabric server mods into Horizon is blocked by project policy".to_string(),
        ));
    }
    let id = project_id_or_slug.trim();
    if id.is_empty() || id.contains('/') || id.contains("..") {
        return Err(ServerCoreError::Validation(
            "Invalid Modrinth project id".to_string(),
        ));
    }

    let loaders = percent_encode(r#"["fabric"]"#);
    let game_versions = percent_encode(&format!(r#"["{}"]"#, minecraft_version.trim()));
    let versions_url = format!(
        "{MODRINTH_API_BASE}/project/{id}/version?loaders={loaders}&game_versions={game_versions}"
    );

    let agent = build_http_agent(45);
    let versions: Vec<ModrinthVersion> = agent
        .get(&versions_url)
        .call()
        .map_err(|e| ServerCoreError::Process(format!("Modrinth version lookup failed: {e}")))?
        .body_mut()
        .read_json()
        .map_err(|e| ServerCoreError::Process(format!("Modrinth version JSON invalid: {e}")))?;

    let ver = versions.into_iter().next().ok_or_else(|| {
        ServerCoreError::MissingFile(format!(
            "No compatible Fabric version of '{id}' found for Minecraft {minecraft_version}"
        ))
    })?;
    let file = ver
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| ver.files.first())
        .ok_or_else(|| {
            ServerCoreError::MissingFile("No JAR file in Modrinth release".to_string())
        })?;

    validate_mod_filename(&file.filename)?;
    if !file.url.starts_with("https://") {
        return Err(ServerCoreError::Validation(
            "Refusing non-HTTPS mod download URL".to_string(),
        ));
    }

    let bytes = agent
        .get(&file.url)
        .call()
        .map_err(|e| ServerCoreError::Process(format!("Mod download failed: {e}")))?
        .body_mut()
        .with_config()
        .limit(64 * 1024 * 1024)
        .read_to_vec()
        .map_err(|e| ServerCoreError::Process(format!("Mod download body error: {e}")))?;

    if bytes.len() < 128 || &bytes[0..4] != b"PK\x03\x04" {
        return Err(ServerCoreError::Validation(
            "Downloaded file is not a valid JAR archive".to_string(),
        ));
    }

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let computed_sha256 = hex_encode(&hasher.finalize());
    if let Some(expected) = file.hashes.as_ref().and_then(|h| h.sha256.as_deref()) {
        if !expected.eq_ignore_ascii_case(&computed_sha256) {
            return Err(ServerCoreError::Validation(
                "Downloaded mod SHA-256 checksum mismatch".to_string(),
            ));
        }
    }

    fs::create_dir_all(mods_dir)?;
    let tmp = app_core::safe_join(mods_dir, Path::new(&format!("{}.download", file.filename)))?;
    let final_path = app_core::safe_join(mods_dir, Path::new(&file.filename))?;
    {
        let mut out = File::create(&tmp)?;
        out.write_all(&bytes)?;
        out.flush()?;
    }
    fs::rename(&tmp, &final_path)?;

    Ok((final_path, ver.version_number, computed_sha256))
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    #[test]
    fn scans_fabric_mod_jar_and_toggles_enabled() {
        let dir = std::env::temp_dir().join(format!("msm-mods-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let jar_path = dir.join("sample-mod.jar");
        {
            let f = File::create(&jar_path).unwrap();
            let mut z = ZipWriter::new(f);
            z.start_file("fabric.mod.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(
                br#"{"id":"samplemod","name":"Sample Mod","version":"1.2.3","environment":"*","depends":{"minecraft":"1.21.11","fabricloader":">=0.16.0"},"authors":["Tester"],"license":"MIT"}"#,
            )
            .unwrap();
            z.finish().unwrap();
        }

        let scanned = scan_instance_mods(&dir).unwrap();
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].mod_id, "samplemod");
        assert_eq!(scanned[0].version, "1.2.3");
        assert!(scanned[0].enabled);
        assert_eq!(scanned[0].sha256.len(), 64);

        let disabled_name = toggle_mod_enabled(&dir, "sample-mod.jar", false).unwrap();
        assert_eq!(disabled_name, "sample-mod.jar.disabled");
        let re_enabled = toggle_mod_enabled(&dir, &disabled_name, true).unwrap();
        assert_eq!(re_enabled, "sample-mod.jar");

        assert!(install_modrinth_fabric_mod(
            Path::new(r"C:\Users\x\AppData\Roaming\horizon\mods"),
            "lithium",
            "1.21.11"
        )
        .is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
