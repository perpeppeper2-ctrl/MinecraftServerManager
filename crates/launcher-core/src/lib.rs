pub mod horizon;
pub mod prism;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LauncherError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("launcher not detected: {0}")]
    NotDetected(String),
    #[error("instance not found: {0}")]
    InstanceNotFound(String),
    #[error("unsupported action: {0}")]
    Unsupported(String),
    #[error("invalid argument: {0}")]
    InvalidInput(String),
    #[error("launch failed: {0}")]
    LaunchFailed(String),
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LauncherCategory {
    MinecraftLauncher,
    SoloPlay,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherCapabilities {
    pub can_list_instances: bool,
    pub can_launch_instance: bool,
    pub can_direct_connect: bool,
    pub can_read_mods: bool,
    /// Always `false` for Horizon Solo Play (strict project rule).
    pub supports_multiplayer_server_engine: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedLauncher {
    pub adapter_id: String,
    pub display_name: String,
    pub category: LauncherCategory,
    pub detected: bool,
    pub version: Option<String>,
    pub executable_path: Option<String>,
    pub data_dir: Option<String>,
    pub capabilities: LauncherCapabilities,
    pub notes: String,
    pub manual_launch_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherInstance {
    pub external_id: String,
    pub launcher_id: String,
    pub name: String,
    pub minecraft_version: Option<String>,
    pub loader: Option<String>,
    pub loader_version: Option<String>,
    pub instance_dir: Option<String>,
    pub mod_count: usize,
    pub last_played_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchCommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub working_dir: Option<String>,
    pub display_command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CompatibilityStatus {
    Compatible,
    Warning,
    Incompatible,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibilityCheck {
    pub launcher_instance_id: String,
    pub launcher_instance_name: String,
    pub server_instance_id: String,
    pub server_name: String,
    pub status: CompatibilityStatus,
    pub summary: String,
}

/// Evaluates whether a client launcher instance can cleanly join a managed server instance.
pub fn check_compatibility(
    client: &LauncherInstance,
    server_instance_id: &str,
    server_name: &str,
    server_engine: &str,
    server_mc_version: &str,
    server_loader_version: Option<&str>,
) -> CompatibilityCheck {
    if client.launcher_id == horizon::HORIZON_ADAPTER_ID {
        return CompatibilityCheck {
            launcher_instance_id: client.external_id.clone(),
            launcher_instance_name: client.name.clone(),
            server_instance_id: server_instance_id.to_string(),
            server_name: server_name.to_string(),
            status: CompatibilityStatus::Incompatible,
            summary: "Horizon ถูกจำกัดเป็นโหมด Solo Play / Singleplayer เท่านั้น ไม่รองรับการเชื่อมต่อเป็น Client/Server กับ Fabric ในระบบนี้".to_string(),
        };
    }

    let Some(client_mc) = client.minecraft_version.as_deref() else {
        return CompatibilityCheck {
            launcher_instance_id: client.external_id.clone(),
            launcher_instance_name: client.name.clone(),
            server_instance_id: server_instance_id.to_string(),
            server_name: server_name.to_string(),
            status: CompatibilityStatus::Unknown,
            summary: "ไม่สามารถอ่านเวอร์ชัน Minecraft ของ Instance นี้ได้".to_string(),
        };
    };

    if client_mc != server_mc_version {
        return CompatibilityCheck {
            launcher_instance_id: client.external_id.clone(),
            launcher_instance_name: client.name.clone(),
            server_instance_id: server_instance_id.to_string(),
            server_name: server_name.to_string(),
            status: CompatibilityStatus::Incompatible,
            summary: format!("เวอร์ชันไม่ตรงกัน: Client {client_mc} vs Server {server_mc_version}"),
        };
    }

    let client_loader = client.loader.as_deref().unwrap_or("vanilla");
    if server_engine.eq_ignore_ascii_case("fabric") && client_loader.eq_ignore_ascii_case("fabric")
    {
        if let (Some(cv), Some(sv)) = (client.loader_version.as_deref(), server_loader_version) {
            if cv == sv {
                return CompatibilityCheck {
                    launcher_instance_id: client.external_id.clone(),
                    launcher_instance_name: client.name.clone(),
                    server_instance_id: server_instance_id.to_string(),
                    server_name: server_name.to_string(),
                    status: CompatibilityStatus::Compatible,
                    summary: format!("ตรงกันทั้งหมด: Minecraft {client_mc} + Fabric Loader {cv}"),
                };
            }
            return CompatibilityCheck {
                launcher_instance_id: client.external_id.clone(),
                launcher_instance_name: client.name.clone(),
                server_instance_id: server_instance_id.to_string(),
                server_name: server_name.to_string(),
                status: CompatibilityStatus::Warning,
                summary: format!(
                    "MC {client_mc} ตรงกัน แต่ Fabric Loader ต่างกัน (Client {cv} vs Server {sv})"
                ),
            };
        }
        return CompatibilityCheck {
            launcher_instance_id: client.external_id.clone(),
            launcher_instance_name: client.name.clone(),
            server_instance_id: server_instance_id.to_string(),
            server_name: server_name.to_string(),
            status: CompatibilityStatus::Compatible,
            summary: format!("MC {client_mc} + Fabric ตรงกัน"),
        };
    }

    if server_engine.eq_ignore_ascii_case("fabric") && client_loader.eq_ignore_ascii_case("vanilla")
    {
        return CompatibilityCheck {
            launcher_instance_id: client.external_id.clone(),
            launcher_instance_name: client.name.clone(),
            server_instance_id: server_instance_id.to_string(),
            server_name: server_name.to_string(),
            status: CompatibilityStatus::Warning,
            summary: format!(
                "MC {client_mc} ตรงกัน แต่ Client เป็น Vanilla (อาจเข้าได้หากเซิร์ฟเวอร์ไม่มี Mod ฝั่ง Client)"
            ),
        };
    }

    CompatibilityCheck {
        launcher_instance_id: client.external_id.clone(),
        launcher_instance_name: client.name.clone(),
        server_instance_id: server_instance_id.to_string(),
        server_name: server_name.to_string(),
        status: CompatibilityStatus::Unknown,
        summary: format!("MC {client_mc} (Client {client_loader} vs Server {server_engine})"),
    }
}

pub fn format_display_command(program: &str, args: &[String]) -> String {
    let mut parts = Vec::with_capacity(args.len() + 1);
    if program.contains(' ') {
        parts.push(format!("\"{program}\""));
    } else {
        parts.push(program.to_string());
    }
    for a in args {
        if a.contains(' ') {
            parts.push(format!("\"{a}\""));
        } else {
            parts.push(a.clone());
        }
    }
    parts.join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compatibility_detects_exact_match_and_mismatch() {
        let client = LauncherInstance {
            external_id: "1.21.11".to_string(),
            launcher_id: prism::PRISM_ADAPTER_ID.to_string(),
            name: "1.21.11".to_string(),
            minecraft_version: Some("1.21.11".to_string()),
            loader: Some("fabric".to_string()),
            loader_version: Some("0.20.1".to_string()),
            instance_dir: None,
            mod_count: 0,
            last_played_at: None,
        };
        let ok = check_compatibility(
            &client,
            "s1",
            "Survival Fabric",
            "fabric",
            "1.21.11",
            Some("0.20.1"),
        );
        assert_eq!(ok.status, CompatibilityStatus::Compatible);

        let bad = check_compatibility(&client, "s2", "Old", "fabric", "1.20.4", Some("0.15.0"));
        assert_eq!(bad.status, CompatibilityStatus::Incompatible);
    }

    #[test]
    fn horizon_is_always_blocked_from_server_compatibility() {
        let h = LauncherInstance {
            external_id: "v0.2.97".to_string(),
            launcher_id: horizon::HORIZON_ADAPTER_ID.to_string(),
            name: "Horizon v0.2.97".to_string(),
            minecraft_version: Some("26.3".to_string()),
            loader: Some("horizon-rust".to_string()),
            loader_version: Some("v0.2.97".to_string()),
            instance_dir: None,
            mod_count: 0,
            last_played_at: None,
        };
        let res = check_compatibility(&h, "s1", "Any", "fabric", "26.3", None);
        assert_eq!(res.status, CompatibilityStatus::Incompatible);
    }
}
