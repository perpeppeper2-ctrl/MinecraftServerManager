use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::ServerCoreError;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPropertiesConfig {
    pub motd: String,
    pub server_port: u16,
    pub max_players: u32,
    pub online_mode: bool,
    pub white_list: bool,
    pub enforce_whitelist: bool,
    pub view_distance: u32,
    pub simulation_distance: u32,
    pub difficulty: String,
    pub gamemode: String,
    pub pvp: bool,
    pub spawn_protection: u32,
}

impl ServerPropertiesConfig {
    /// Safe low-overhead defaults matching Master Prompt Section 7.4.
    pub fn safe_default(port: u16, motd: Option<&str>) -> Self {
        Self {
            motd: motd
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Minecraft Server Manager (Fabric 1.21.11)")
                .to_string(),
            server_port: port,
            max_players: 10,
            online_mode: true,
            white_list: true,
            enforce_whitelist: true,
            view_distance: 8,
            simulation_distance: 5,
            difficulty: "normal".to_string(),
            gamemode: "survival".to_string(),
            pvp: true,
            spawn_protection: 16,
        }
    }

    pub fn to_entries(&self) -> Vec<(&'static str, String)> {
        vec![
            ("motd", self.motd.clone()),
            ("server-port", self.server_port.to_string()),
            ("max-players", self.max_players.to_string()),
            ("online-mode", bool_str(self.online_mode).to_string()),
            ("white-list", bool_str(self.white_list).to_string()),
            (
                "enforce-whitelist",
                bool_str(self.enforce_whitelist).to_string(),
            ),
            ("view-distance", self.view_distance.to_string()),
            ("simulation-distance", self.simulation_distance.to_string()),
            ("difficulty", self.difficulty.clone()),
            ("gamemode", self.gamemode.clone()),
            ("pvp", bool_str(self.pvp).to_string()),
            ("spawn-protection", self.spawn_protection.to_string()),
            ("pause-when-empty-seconds", "0".to_string()),
            ("region-file-compression", "lz4".to_string()),
            ("sync-chunk-writes", "false".to_string()),
            ("entity-broadcast-range-percentage", "75".to_string()),
        ]
    }
}

fn bool_str(v: bool) -> &'static str {
    if v {
        "true"
    } else {
        "false"
    }
}

fn parse_bool(v: Option<&String>, default: bool) -> bool {
    match v.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("true") => true,
        Some("false") => false,
        _ => default,
    }
}

pub fn parse_properties_map(content: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            map.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    map
}

pub fn read_server_properties(
    working_dir: &Path,
    fallback_port: u16,
) -> Result<ServerPropertiesConfig, ServerCoreError> {
    let path = working_dir.join("server.properties");
    if !path.is_file() {
        return Ok(ServerPropertiesConfig::safe_default(fallback_port, None));
    }
    let content = fs::read_to_string(path)?;
    let map = parse_properties_map(&content);
    let mut cfg = ServerPropertiesConfig::safe_default(fallback_port, None);
    if let Some(v) = map.get("motd") {
        cfg.motd = v.clone();
    }
    if let Some(v) = map.get("server-port").and_then(|s| s.parse().ok()) {
        cfg.server_port = v;
    }
    if let Some(v) = map.get("max-players").and_then(|s| s.parse().ok()) {
        cfg.max_players = v;
    }
    cfg.online_mode = parse_bool(map.get("online-mode"), cfg.online_mode);
    cfg.white_list = parse_bool(map.get("white-list"), cfg.white_list);
    cfg.enforce_whitelist = parse_bool(map.get("enforce-whitelist"), cfg.enforce_whitelist);
    if let Some(v) = map.get("view-distance").and_then(|s| s.parse().ok()) {
        cfg.view_distance = v;
    }
    if let Some(v) = map.get("simulation-distance").and_then(|s| s.parse().ok()) {
        cfg.simulation_distance = v;
    }
    if let Some(v) = map.get("difficulty") {
        cfg.difficulty = v.clone();
    }
    if let Some(v) = map.get("gamemode") {
        cfg.gamemode = v.clone();
    }
    cfg.pvp = parse_bool(map.get("pvp"), cfg.pvp);
    if let Some(v) = map.get("spawn-protection").and_then(|s| s.parse().ok()) {
        cfg.spawn_protection = v;
    }
    Ok(cfg)
}

/// Copies an existing file into `backup_dir` with a UTC timestamp before modification.
pub fn backup_file_if_exists(
    source: &Path,
    backup_dir: &Path,
    label: &str,
) -> Result<Option<PathBuf>, ServerCoreError> {
    if !source.is_file() {
        return Ok(None);
    }
    fs::create_dir_all(backup_dir)?;
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("config");
    let ts = Utc::now().format("%Y%m%dT%H%M%SZ");
    let dest = backup_dir.join(format!("{name}.{label}.{ts}.bak"));
    fs::copy(source, &dest)?;
    Ok(Some(dest))
}

/// Updates `server.properties`, preserving comments/unknown keys and backing up the previous file.
pub fn write_server_properties_safely(
    working_dir: &Path,
    backup_dir: &Path,
    config: &ServerPropertiesConfig,
) -> Result<Option<PathBuf>, ServerCoreError> {
    if config.server_port == 0 {
        return Err(ServerCoreError::Validation(
            "server-port must be between 1 and 65535".to_string(),
        ));
    }
    if config.view_distance < 2 || config.view_distance > 32 {
        return Err(ServerCoreError::Validation(
            "view-distance must be between 2 and 32".to_string(),
        ));
    }
    if config.simulation_distance < 2 || config.simulation_distance > 32 {
        return Err(ServerCoreError::Validation(
            "simulation-distance must be between 2 and 32".to_string(),
        ));
    }
    if config.max_players == 0 || config.max_players > 500 {
        return Err(ServerCoreError::Validation(
            "max-players must be between 1 and 500".to_string(),
        ));
    }
    if config.motd.contains('\n') || config.motd.contains('\r') {
        return Err(ServerCoreError::Validation(
            "motd must be a single line".to_string(),
        ));
    }

    fs::create_dir_all(working_dir)?;
    let path = working_dir.join("server.properties");
    let backup = backup_file_if_exists(&path, backup_dir, "pre-edit")?;

    let updates: BTreeMap<&str, String> = config.to_entries().into_iter().collect();
    let mut written_keys = std::collections::BTreeSet::new();
    let mut lines: Vec<String> = Vec::new();

    if path.is_file() {
        let existing = fs::read_to_string(&path)?;
        for line in existing.lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() && !trimmed.starts_with('#') {
                if let Some((k, _)) = trimmed.split_once('=') {
                    let key = k.trim();
                    if let Some(new_val) = updates.get(key) {
                        lines.push(format!("{key}={new_val}"));
                        written_keys.insert(key.to_string());
                        continue;
                    }
                }
            }
            lines.push(line.to_string());
        }
    } else {
        lines.push("# Minecraft server properties".to_string());
        lines.push("# Generated with safe defaults by Minecraft Server Manager".to_string());
    }

    for (k, v) in updates {
        if !written_keys.contains(k) {
            lines.push(format!("{k}={v}"));
        }
    }

    let tmp_path = working_dir.join("server.properties.tmp");
    let mut content = lines.join("\n");
    content.push('\n');
    fs::write(&tmp_path, content)?;
    fs::rename(&tmp_path, &path)?;

    Ok(backup)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn properties_backup_and_preserve_unknown_keys() {
        let dir = std::env::temp_dir().join(format!("msm-props-{}", uuid::Uuid::new_v4()));
        let backup_dir = dir.join("backups");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("server.properties"),
            "# comment\ncustom-key=hello\nserver-port=25565\n",
        )
        .unwrap();

        let mut cfg = ServerPropertiesConfig::safe_default(25566, Some("Test Server"));
        cfg.online_mode = true;
        let bak = write_server_properties_safely(&dir, &backup_dir, &cfg).unwrap();
        assert!(bak.is_some());
        assert!(bak.unwrap().is_file());

        let content = fs::read_to_string(dir.join("server.properties")).unwrap();
        assert!(content.contains("# comment"));
        assert!(content.contains("custom-key=hello"));
        assert!(content.contains("server-port=25566"));
        assert!(content.contains("online-mode=true"));
        assert!(content.contains("white-list=true"));

        let parsed = read_server_properties(&dir, 25565).unwrap();
        assert_eq!(parsed.server_port, 25566);
        assert!(parsed.online_mode);
        let _ = fs::remove_dir_all(&dir);
    }
}
