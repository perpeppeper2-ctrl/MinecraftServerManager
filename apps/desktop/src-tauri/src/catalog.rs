use super::AppState;
use launcher_core::prism::list_prism_instances;
use server_core::mods::{download_pack, search_catalog, CatalogResults};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::State;

#[tauri::command]
pub fn open_catalog_project(kind: String, project: String) -> Result<(), String> {
    if !matches!(kind.as_str(), "resourcepack" | "modpack" | "plugin" | "mod")
        || project.is_empty()
        || project.len() > 64
        || !project.bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return Err("Invalid Modrinth project".into());
    }
    let kind = if kind == "plugin" { "mod" } else { &kind };
    std::process::Command::new("explorer.exe")
        .arg(format!("https://modrinth.com/{kind}/{project}"))
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn browse_catalog(
    kind: String,
    version: String,
    query: String,
    order: String,
    offset: u32,
) -> Result<CatalogResults, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_catalog(&kind, &query, &version, &order, offset, 12)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

fn pack_folder(
    root: &Path,
    kind: &str,
    version: &str,
    prism: Option<&str>,
) -> Result<PathBuf, String> {
    if !matches!(kind, "resourcepack" | "modpack" | "plugin" | "mod") {
        return Err("Invalid pack type".into());
    }
    if let Some(id) = prism {
        if kind != "resourcepack" {
            return Err("ใช้ Prism Import สำหรับไฟล์ .mrpack".into());
        }
        let list = list_prism_instances(None).map_err(|e| e.to_string())?;
        let inst = list
            .into_iter()
            .find(|i| i.external_id == id && i.minecraft_version.as_deref() == Some(version))
            .and_then(|i| i.instance_dir)
            .ok_or("ไม่พบโปรไฟล์ Prism ที่ตรงกับเวอร์ชัน")?;
        let dir = Path::new(&inst);
        let game = ["minecraft", ".minecraft"]
            .iter()
            .map(|p| dir.join(p))
            .find(|p| p.is_dir())
            .ok_or("เปิดเกมในโปรไฟล์นี้ก่อนหนึ่งครั้ง")?;
        let path = game.join("resourcepacks");
        if path.is_symlink() || game.is_symlink() {
            return Err("กรุณาเลือกโฟลเดอร์จริงที่ไม่ได้ลิงก์ไปที่อื่น".into());
        }
        return Ok(path);
    }
    Ok(root
        .parent()
        .ok_or("ไม่พบโฟลเดอร์แอป")?
        .join("pack-library")
        .join(kind))
}

#[tauri::command]
pub async fn save_catalog_pack(
    kind: String,
    version: String,
    project: String,
    prism: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let root = state.default_servers_root.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = pack_folder(&root, &kind, &version, prism.as_deref())?;
        download_pack(&dir, &kind, &project, &version)
            .map(|p| p.to_string_lossy().to_string())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_pack_folder(
    kind: String,
    version: String,
    prism: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let dir = pack_folder(
        &state.default_servers_root,
        &kind,
        &version,
        prism.as_deref(),
    )?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    super::features::open_folder_in_explorer(dir.to_string_lossy().to_string())
}
