use std::path::Path;

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::properties::parse_properties_map;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
    pub active: bool,
    pub instance_id: String,
    pub instance_name: String,
    pub world_name: String,
    pub world_dir: String,
    pub exists: bool,
    pub has_level_dat: bool,
    pub has_session_lock: bool,
    pub size_bytes: u64,
    pub file_count: usize,
    pub dimensions: Vec<String>,
}

pub fn directory_size_and_count(root: &Path) -> (u64, usize) {
    if !root.is_dir() {
        return (0, 0);
    }
    let mut size = 0u64;
    let mut count = 0usize;
    for entry in WalkDir::new(root).into_iter().filter_map(Result::ok) {
        if entry.file_type().is_file() {
            count += 1;
            size += entry.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }
    (size, count)
}

pub fn inspect_world(
    instance_id: &str,
    instance_name: &str,
    working_dir: &Path,
    configured_world_dir: Option<&Path>,
) -> WorldInfo {
    let mut world_name = "world".to_string();
    let props_path = working_dir.join("server.properties");
    if let Ok(content) = std::fs::read_to_string(&props_path) {
        let map = parse_properties_map(&content);
        if let Some(level) = map.get("level-name").filter(|s| !s.trim().is_empty()) {
            world_name = level.trim().to_string();
        }
    }

    let resolved = configured_world_dir
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| working_dir.join(&world_name));
    let exists = resolved.is_dir();
    let has_level_dat = resolved.join("level.dat").is_file();
    let has_session_lock = resolved.join("session.lock").is_file();
    let (size_bytes, file_count) = directory_size_and_count(&resolved);

    let mut dimensions = Vec::new();
    if exists {
        if resolved.join("region").is_dir() {
            dimensions.push("Overworld".to_string());
        }
        if resolved.join("DIM-1").is_dir() {
            dimensions.push("Nether (DIM-1)".to_string());
        }
        if resolved.join("DIM1").is_dir() {
            dimensions.push("The End (DIM1)".to_string());
        }
    }

    WorldInfo {
        active: true,
        instance_id: instance_id.to_string(),
        instance_name: instance_name.to_string(),
        world_name,
        world_dir: resolved.to_string_lossy().to_string(),
        exists,
        has_level_dat,
        has_session_lock,
        size_bytes,
        file_count,
        dimensions,
    }
}
