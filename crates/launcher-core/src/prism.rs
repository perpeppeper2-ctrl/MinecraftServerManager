use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use chrono::{TimeZone, Utc};
use serde::Deserialize;

use crate::{
    format_display_command, DetectedLauncher, LaunchCommandSpec, LauncherCapabilities,
    LauncherCategory, LauncherError, LauncherInstance,
};

pub const PRISM_ADAPTER_ID: &str = "prism-launcher";

#[derive(Debug, Deserialize)]
struct MmcPack {
    #[serde(default)]
    components: Vec<MmcComponent>,
}

#[derive(Debug, Deserialize)]
struct MmcComponent {
    uid: String,
    version: Option<String>,
    #[serde(rename = "cachedVersion")]
    cached_version: Option<String>,
}

fn candidate_executables() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let p = PathBuf::from(&profile);
        out.push(
            p.join("Desktop")
                .join("PrismLauncher")
                .join("prismlauncher.exe"),
        );
        out.push(
            p.join("AppData")
                .join("Local")
                .join("Programs")
                .join("PrismLauncher")
                .join("prismlauncher.exe"),
        );
        out.push(
            p.join("AppData")
                .join("Local")
                .join("PrismLauncher")
                .join("prismlauncher.exe"),
        );
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let l = PathBuf::from(local);
        out.push(
            l.join("Programs")
                .join("PrismLauncher")
                .join("prismlauncher.exe"),
        );
        out.push(l.join("PrismLauncher").join("prismlauncher.exe"));
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        out.push(
            PathBuf::from(pf)
                .join("PrismLauncher")
                .join("prismlauncher.exe"),
        );
    }
    out
}

fn find_data_dir() -> Option<PathBuf> {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let p = PathBuf::from(appdata).join("PrismLauncher");
        if p.is_dir() {
            return Some(p);
        }
    }
    None
}

fn query_prism_registry_version() -> (Option<PathBuf>, Option<String>) {
    #[cfg(windows)]
    {
        let roots = [
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall",
            r"HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall",
        ];
        for root in roots {
            let Ok(output) = Command::new("reg")
                .args(["query", root, "/s", "/f", "Prism Launcher"])
                .output()
            else {
                continue;
            };
            if !output.status.success() {
                continue;
            }
            let text = String::from_utf8_lossy(&output.stdout);
            let mut key_path: Option<String> = None;
            for line in text.lines() {
                let t = line.trim();
                if t.starts_with("HKEY_") && t.contains("Uninstall\\") {
                    key_path = Some(t.to_string());
                    break;
                }
            }
            if let Some(kp) = key_path {
                let Ok(details) = Command::new("reg").args(["query", &kp]).output() else {
                    continue;
                };
                if !details.status.success() {
                    continue;
                }
                let dtext = String::from_utf8_lossy(&details.stdout);
                let mut version = None;
                let mut install_loc = None;
                for line in dtext.lines() {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if parts.len() >= 3 && parts[0] == "DisplayVersion" {
                        version = Some(parts[2..].join(" "));
                    } else if parts.len() >= 3 && parts[0] == "InstallLocation" {
                        install_loc =
                            Some(PathBuf::from(parts[2..].join(" ")).join("prismlauncher.exe"));
                    }
                }
                if version.is_some() || install_loc.is_some() {
                    return (install_loc, version);
                }
            }
        }
    }
    (None, None)
}

pub fn detect_prism() -> DetectedLauncher {
    let (reg_exe, reg_version) = query_prism_registry_version();
    let mut exe_path: Option<PathBuf> = reg_exe.filter(|p| p.is_file());
    if exe_path.is_none() {
        exe_path = candidate_executables().into_iter().find(|p| p.is_file());
    }
    let data_dir = find_data_dir();
    let detected = exe_path.is_some() || data_dir.is_some();
    let manual_hint = exe_path.as_ref().map(|exe| {
        format_display_command(
            &exe.to_string_lossy(),
            &["--launch".to_string(), "<instance>".to_string()],
        )
    });

    DetectedLauncher {
        adapter_id: PRISM_ADAPTER_ID.to_string(),
        display_name: "Prism Launcher".to_string(),
        category: LauncherCategory::MinecraftLauncher,
        detected,
        version: reg_version,
        executable_path: exe_path.map(|p| p.to_string_lossy().to_string()),
        data_dir: data_dir.map(|p| p.to_string_lossy().to_string()),
        capabilities: LauncherCapabilities {
            can_list_instances: data_dir_has_instances(),
            can_launch_instance: detected,
            can_direct_connect: detected,
            can_read_mods: data_dir_has_instances(),
            supports_multiplayer_server_engine: false,
        },
        notes: if detected {
            "ตรวจพบ Prism Launcher พร้อมอ่านรายการ Instance แบบ Read-only (ไม่อ่าน accounts.json/token)"
                .to_string()
        } else {
            "ไม่พบ Prism Launcher ในเส้นทางมาตรฐาน".to_string()
        },
        manual_launch_hint: manual_hint,
    }
}

fn data_dir_has_instances() -> bool {
    find_data_dir()
        .map(|d| d.join("instances").is_dir())
        .unwrap_or(false)
}

pub fn list_prism_instances(
    data_dir: Option<&Path>,
) -> Result<Vec<LauncherInstance>, LauncherError> {
    let owned_dir;
    let base = match data_dir {
        Some(p) => p,
        None => {
            owned_dir = find_data_dir()
                .ok_or_else(|| LauncherError::NotDetected("Prism Launcher data dir".to_string()))?;
            owned_dir.as_path()
        }
    };
    let instances_root = base.join("instances");
    if !instances_root.is_dir() {
        return Ok(Vec::new());
    }

    let mut instances = Vec::new();
    for entry in fs::read_dir(&instances_root)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let folder_name = entry.file_name().to_string_lossy().to_string();
        if folder_name.starts_with('_') || folder_name.starts_with('.') {
            continue;
        }
        if let Some(inst) = parse_prism_instance_dir(&folder_name, &path) {
            instances.push(inst);
        }
    }
    instances.sort_by_key(|a| a.name.to_lowercase());
    Ok(instances)
}

pub fn parse_prism_instance_dir(external_id: &str, dir: &Path) -> Option<LauncherInstance> {
    let cfg_path = dir.join("instance.cfg");
    let pack_path = dir.join("mmc-pack.json");
    if !cfg_path.is_file() && !pack_path.is_file() {
        return None;
    }

    let mut display_name = external_id.to_string();
    let mut last_played_at = None;
    if let Ok(cfg_text) = fs::read_to_string(&cfg_path) {
        for line in cfg_text.lines() {
            if let Some((k, v)) = line.trim().split_once('=') {
                match k.trim() {
                    "name" if !v.trim().is_empty() => display_name = v.trim().to_string(),
                    "lastLaunchTime" => {
                        if let Ok(ms) = v.trim().parse::<i64>() {
                            if ms > 0 {
                                if let Some(dt) = Utc.timestamp_millis_opt(ms).single() {
                                    last_played_at = Some(dt.to_rfc3339());
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    let mut minecraft_version = None;
    let mut loader = Some("vanilla".to_string());
    let mut loader_version = None;
    if let Ok(pack_text) = fs::read_to_string(&pack_path) {
        if let Ok(pack) = serde_json::from_str::<MmcPack>(&pack_text) {
            for comp in pack.components {
                let ver = comp.version.or(comp.cached_version);
                match comp.uid.as_str() {
                    "net.minecraft" => minecraft_version = ver,
                    "net.fabricmc.fabric-loader" => {
                        loader = Some("fabric".to_string());
                        loader_version = ver;
                    }
                    "org.quiltmc.quilt-loader" => {
                        loader = Some("quilt".to_string());
                        loader_version = ver;
                    }
                    "net.minecraftforge" => {
                        loader = Some("forge".to_string());
                        loader_version = ver;
                    }
                    "net.neoforged" => {
                        loader = Some("neoforge".to_string());
                        loader_version = ver;
                    }
                    _ => {}
                }
            }
        }
    }

    let mod_count = count_mods_in_dir(&dir.join("minecraft").join("mods"))
        .max(count_mods_in_dir(&dir.join(".minecraft").join("mods")));

    Some(LauncherInstance {
        external_id: external_id.to_string(),
        launcher_id: PRISM_ADAPTER_ID.to_string(),
        name: display_name,
        minecraft_version,
        loader,
        loader_version,
        instance_dir: Some(dir.to_string_lossy().to_string()),
        mod_count,
        last_played_at,
    })
}

fn count_mods_in_dir(mods_dir: &Path) -> usize {
    if !mods_dir.is_dir() {
        return 0;
    }
    fs::read_dir(mods_dir)
        .ok()
        .map(|rd| {
            rd.filter_map(Result::ok)
                .filter(|e| {
                    e.file_name()
                        .to_string_lossy()
                        .to_ascii_lowercase()
                        .ends_with(".jar")
                })
                .count()
        })
        .unwrap_or(0)
}

pub fn build_prism_launch_command(
    exe_path: &Path,
    external_id: &str,
    server_address: Option<&str>,
) -> Result<LaunchCommandSpec, LauncherError> {
    if external_id.trim().is_empty()
        || external_id.contains("..")
        || external_id.chars().any(char::is_control)
    {
        return Err(LauncherError::InvalidInput(
            "invalid Prism instance identifier".to_string(),
        ));
    }
    let mut args = vec!["--launch".to_string(), external_id.trim().to_string()];
    if let Some(addr) = server_address.map(str::trim).filter(|s| !s.is_empty()) {
        if addr.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(LauncherError::InvalidInput(
                "invalid server address".to_string(),
            ));
        }
        args.push("--server".to_string());
        args.push(addr.to_string());
    }
    let program = exe_path.to_string_lossy().to_string();
    let display_command = format_display_command(&program, &args);
    Ok(LaunchCommandSpec {
        program,
        args,
        working_dir: exe_path.parent().map(|p| p.to_string_lossy().to_string()),
        display_command,
    })
}

pub fn launch_prism_instance(
    exe_path: &Path,
    external_id: &str,
    server_address: Option<&str>,
) -> Result<LaunchCommandSpec, LauncherError> {
    if !exe_path.is_file() {
        return Err(LauncherError::NotDetected(
            exe_path.to_string_lossy().to_string(),
        ));
    }
    let spec = build_prism_launch_command(exe_path, external_id, server_address)?;
    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args);
    if let Some(ref wd) = spec.working_dir {
        cmd.current_dir(wd);
    }
    cmd.spawn()
        .map_err(|e| LauncherError::LaunchFailed(format!("failed to start Prism Launcher: {e}")))?;
    Ok(spec)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prism_mmc_pack_and_builds_safe_cli() {
        let dir = std::env::temp_dir().join(format!("msm-prism-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(dir.join("minecraft").join("mods")).unwrap();
        fs::write(
            dir.join("minecraft").join("mods").join("sodium.jar"),
            b"fake",
        )
        .unwrap();
        fs::write(
            dir.join("instance.cfg"),
            "name=My Fabric 1.21.11\nlastLaunchTime=1796126934458\n",
        )
        .unwrap();
        fs::write(
            dir.join("mmc-pack.json"),
            r#"{"components":[
                {"uid":"net.minecraft","version":"1.21.11"},
                {"uid":"net.fabricmc.fabric-loader","version":"0.20.1"}
            ]}"#,
        )
        .unwrap();

        let inst = parse_prism_instance_dir("1.21.11", &dir).unwrap();
        assert_eq!(inst.name, "My Fabric 1.21.11");
        assert_eq!(inst.minecraft_version.as_deref(), Some("1.21.11"));
        assert_eq!(inst.loader.as_deref(), Some("fabric"));
        assert_eq!(inst.loader_version.as_deref(), Some("0.20.1"));
        assert_eq!(inst.mod_count, 1);

        let spec = build_prism_launch_command(
            Path::new(r"C:\Prism\prismlauncher.exe"),
            "1.21.11",
            Some("127.0.0.1:25565"),
        )
        .unwrap();
        assert_eq!(
            spec.args,
            vec!["--launch", "1.21.11", "--server", "127.0.0.1:25565"]
        );
        assert!(build_prism_launch_command(
            Path::new(r"C:\Prism\prismlauncher.exe"),
            "../bad",
            None
        )
        .is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
