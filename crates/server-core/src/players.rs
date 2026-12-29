use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::ServerCoreError;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhitelistEntry {
    pub uuid: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpEntry {
    pub uuid: String,
    pub name: String,
    pub level: u8,
    #[serde(default)]
    pub bypasses_player_limit: bool,
}

pub fn read_whitelist(working_dir: &Path) -> Result<Vec<WhitelistEntry>, ServerCoreError> {
    let path = working_dir.join("whitelist.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(path)?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    let entries: Vec<WhitelistEntry> = serde_json::from_str(&content)?;
    Ok(entries)
}

pub fn read_ops(working_dir: &Path) -> Result<Vec<OpEntry>, ServerCoreError> {
    let path = working_dir.join("ops.json");
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(path)?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    let entries: Vec<OpEntry> = serde_json::from_str(&content)?;
    Ok(entries)
}
