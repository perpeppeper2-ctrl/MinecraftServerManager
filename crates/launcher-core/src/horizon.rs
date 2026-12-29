use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::{
    format_display_command, DetectedLauncher, LaunchCommandSpec, LauncherCapabilities,
    LauncherCategory, LauncherError, LauncherInstance,
};

pub const HORIZON_ADAPTER_ID: &str = "horizon-solo";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonVersionInfo {
    pub version_id: String,
    pub dir: String,
    pub client_exe_path: Option<String>,
    pub has_client_exe: bool,
    pub is_selected: bool,
    pub is_instance_pinned: bool,
    pub is_prepared: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HorizonSoloStatus {
    pub detected: bool,
    pub data_dir: Option<String>,
    pub runtime_dir: Option<String>,
    pub selected_version: Option<String>,
    pub minecraft_dir: Option<String>,
    pub versions: Vec<HorizonVersionInfo>,
    pub solo_only_notice: String,
}

#[derive(Debug, Deserialize)]
struct HorizonSettingsFile {
    selected: Option<String>,
    minecraft_dir: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HorizonInstancesFile {
    #[serde(default)]
    instances: BTreeMap<String, HorizonInstanceRef>,
}

#[derive(Debug, Deserialize)]
struct HorizonInstanceRef {
    version: Option<String>,
}

fn find_horizon_launcher_dir() -> Option<PathBuf> {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let p = PathBuf::from(appdata).join("horizon-launcher");
        if p.is_dir() {
            return Some(p);
        }
    }
    None
}

fn find_horizon_runtime_dir() -> Option<PathBuf> {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let p = PathBuf::from(appdata).join("horizon");
        if p.is_dir() {
            return Some(p);
        }
    }
    None
}

/// Scans Horizon strictly as a Solo Play / Singleplayer client.
/// Never reads `accounts.json` and never exposes `horizon-server.exe`.
pub fn get_horizon_solo_status(custom_data_dir: Option<&Path>) -> HorizonSoloStatus {
    let owned = custom_data_dir
        .map(PathBuf::from)
        .or_else(find_horizon_launcher_dir);
    let runtime_dir = find_horizon_runtime_dir().map(|p| p.to_string_lossy().to_string());

    let Some(data_dir) = owned.filter(|p| p.is_dir()) else {
        return HorizonSoloStatus {
            detected: false,
            data_dir: None,
            runtime_dir,
            selected_version: None,
            minecraft_dir: None,
            versions: Vec::new(),
            solo_only_notice:
                "ไม่พบ Horizon Launcher — โปรเจกต์นี้จำกัด Horizon เป็น Solo Play / Singleplayer เท่านั้น"
                    .to_string(),
        };
    };

    let mut selected_version = None;
    let mut minecraft_dir = None;
    if let Ok(raw) = fs::read_to_string(data_dir.join("settings.json")) {
        if let Ok(settings) = serde_json::from_str::<HorizonSettingsFile>(&raw) {
            selected_version = settings.selected;
            minecraft_dir = settings.minecraft_dir;
        }
    }

    let mut pinned_versions = std::collections::BTreeSet::new();
    if let Ok(raw) = fs::read_to_string(data_dir.join("instances.json")) {
        if let Ok(parsed) = serde_json::from_str::<HorizonInstancesFile>(&raw) {
            for r in parsed.instances.values() {
                if let Some(v) = r.version.as_ref() {
                    pinned_versions.insert(v.clone());
                }
            }
        }
    }

    let mut versions = Vec::new();
    let versions_root = data_dir.join("versions");
    if versions_root.is_dir() {
        if let Ok(entries) = fs::read_dir(&versions_root) {
            for entry in entries.filter_map(Result::ok) {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let ver_id = entry.file_name().to_string_lossy().to_string();
                let client_exe = path.join("horizon-client.exe");
                let has_client_exe = client_exe.is_file();
                let is_prepared = path.join(".installed").is_file()
                    || path.join(".horizon-game-architecture.json").is_file();
                versions.push(HorizonVersionInfo {
                    is_selected: selected_version.as_deref() == Some(ver_id.as_str()),
                    is_instance_pinned: pinned_versions.contains(&ver_id),
                    client_exe_path: if has_client_exe {
                        Some(client_exe.to_string_lossy().to_string())
                    } else {
                        None
                    },
                    has_client_exe,
                    is_prepared,
                    version_id: ver_id,
                    dir: path.to_string_lossy().to_string(),
                });
            }
        }
    }
    versions.sort_by(|a, b| {
        b.is_selected
            .cmp(&a.is_selected)
            .then_with(|| b.version_id.cmp(&a.version_id))
    });

    HorizonSoloStatus {
        detected: true,
        data_dir: Some(data_dir.to_string_lossy().to_string()),
        runtime_dir,
        selected_version,
        minecraft_dir,
        versions,
        solo_only_notice:
            "Horizon ถูกตั้งค่าเป็น Solo Play / Singleplayer เท่านั้น (แยกขาดจาก Fabric Server และไม่เปิดใช้งาน horizon-server หรือการติดตั้ง Mod จาก Fabric)"
                .to_string(),
    }
}

pub fn detect_horizon_as_launcher() -> DetectedLauncher {
    let status = get_horizon_solo_status(None);
    let selected_exe = status
        .versions
        .iter()
        .find(|v| v.is_selected && v.has_client_exe)
        .or_else(|| status.versions.iter().find(|v| v.has_client_exe))
        .and_then(|v| v.client_exe_path.clone());

    let manual_hint = selected_exe
        .as_deref()
        .map(|exe| format_display_command(exe, &[]));

    DetectedLauncher {
        adapter_id: HORIZON_ADAPTER_ID.to_string(),
        display_name: "Horizon (Solo Play Only)".to_string(),
        category: LauncherCategory::SoloPlay,
        detected: status.detected,
        version: status.selected_version,
        executable_path: selected_exe,
        data_dir: status.data_dir,
        capabilities: LauncherCapabilities {
            can_list_instances: status.detected,
            can_launch_instance: status.versions.iter().any(|v| v.has_client_exe),
            can_direct_connect: false,
            can_read_mods: false,
            supports_multiplayer_server_engine: false,
        },
        notes: status.solo_only_notice,
        manual_launch_hint: manual_hint,
    }
}

pub fn list_horizon_solo_instances(data_dir: Option<&Path>) -> Vec<LauncherInstance> {
    let status = get_horizon_solo_status(data_dir);
    status
        .versions
        .into_iter()
        .map(|v| LauncherInstance {
            external_id: v.version_id.clone(),
            launcher_id: HORIZON_ADAPTER_ID.to_string(),
            name: format!("Horizon {} (Solo Play)", v.version_id),
            minecraft_version: None,
            loader: Some("horizon-solo".to_string()),
            loader_version: Some(v.version_id),
            instance_dir: Some(v.dir),
            mod_count: 0,
            last_played_at: None,
        })
        .collect()
}

/// Launches ONLY `horizon-client.exe` for singleplayer Solo Play.
/// Strictly refuses any version string with path traversal or non-client executables.
pub fn launch_horizon_solo_client(
    version_id: &str,
    custom_data_dir: Option<&Path>,
) -> Result<LaunchCommandSpec, LauncherError> {
    if version_id.trim().is_empty()
        || version_id.contains("..")
        || version_id.contains('/')
        || version_id.contains('\\')
        || version_id.chars().any(char::is_control)
    {
        return Err(LauncherError::InvalidInput(
            "invalid Horizon version id".to_string(),
        ));
    }
    let status = get_horizon_solo_status(custom_data_dir);
    let ver = status
        .versions
        .into_iter()
        .find(|v| v.version_id == version_id)
        .ok_or_else(|| LauncherError::InstanceNotFound(version_id.to_string()))?;

    let Some(exe) = ver.client_exe_path else {
        return Err(LauncherError::NotDetected(format!(
            "horizon-client.exe not found in {}",
            ver.dir
        )));
    };
    let exe_path = Path::new(&exe);
    if !exe_path.is_file()
        || exe_path.file_name().and_then(|s| s.to_str()) != Some("horizon-client.exe")
    {
        return Err(LauncherError::Unsupported(
            "Only horizon-client.exe is permitted for Solo Play".to_string(),
        ));
    }

    let mut cmd = Command::new(exe_path);
    cmd.current_dir(&ver.dir);
    cmd.spawn()
        .map_err(|e| LauncherError::LaunchFailed(format!("failed to start Horizon client: {e}")))?;

    Ok(LaunchCommandSpec {
        program: exe.clone(),
        args: Vec::new(),
        working_dir: Some(ver.dir),
        display_command: format_display_command(&exe, &[]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_horizon_solo_without_exposing_server_exe() {
        let dir = std::env::temp_dir().join(format!("msm-horizon-{}", uuid::Uuid::new_v4()));
        let v1 = dir.join("versions").join("v0.2.97");
        fs::create_dir_all(&v1).unwrap();
        fs::write(v1.join("horizon-client.exe"), b"stub").unwrap();
        fs::write(v1.join("horizon-server.exe"), b"should-be-ignored").unwrap();
        fs::write(
            dir.join("settings.json"),
            r#"{"selected":"v0.2.97","minecraft_dir":"C:\\mc"}"#,
        )
        .unwrap();
        fs::write(
            dir.join("instances.json"),
            r#"{"instances":{"horizon":{"version":"v0.2.97"}}}"#,
        )
        .unwrap();

        let status = get_horizon_solo_status(Some(&dir));
        assert!(status.detected);
        assert_eq!(status.selected_version.as_deref(), Some("v0.2.97"));
        assert_eq!(status.versions.len(), 1);
        assert!(status.versions[0].has_client_exe);
        assert!(status.versions[0]
            .client_exe_path
            .as_deref()
            .unwrap()
            .ends_with("horizon-client.exe"));

        assert!(launch_horizon_solo_client("../evil", Some(&dir)).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
