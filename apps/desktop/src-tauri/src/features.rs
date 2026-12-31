use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use app_core::{collect_sampled_metrics, redact_secrets, SampledMetrics};
use database::{
    BackupRecord, MetricPoint, NewBackupInput, RemoteDeviceRecord, UpsertLauncherInput,
};
use launcher_core::horizon::{
    detect_horizon_as_launcher, get_horizon_solo_status, launch_horizon_solo_client,
    list_horizon_solo_instances, HorizonSoloStatus,
};
use launcher_core::prism::{
    detect_prism, launch_prism_instance, list_prism_instances, PRISM_ADAPTER_ID,
};
use launcher_core::{
    check_compatibility, CompatibilityCheck, DetectedLauncher, LaunchCommandSpec, LauncherInstance,
};
use serde::{Deserialize, Serialize};
use server_core::backups::{
    create_zip_backup, restore_zip_backup, verify_zip_backup, BackupVerifyResult,
};
use server_core::mods::{
    install_modrinth_fabric_mod, scan_instance_mods, search_modrinth_fabric_mods,
    toggle_mod_enabled, InstalledModInfo, ModrinthSearchHit,
};
use server_core::properties::{read_server_properties, write_server_properties_safely};
use server_core::slp_ping::ping_minecraft_server;
use server_core::world_library;
use server_core::worlds::WorldInfo;
use tauri::State;
use uuid::Uuid;

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherScanResponse {
    pub launchers: Vec<DetectedLauncher>,
    pub instances: Vec<LauncherInstance>,
    pub compatibility: Vec<CompatibilityCheck>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringSnapshotResponse {
    pub sampled: SampledMetrics,
    pub online_players: Option<i64>,
    pub history: Vec<MetricPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatusResponse {
    pub remote_enabled: bool,
    pub tailscale_installed: bool,
    pub tailscale_version: Option<String>,
    pub tailscale_ip: Option<String>,
    pub devices: Vec<RemoteDeviceRecord>,
    pub security_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub provider: String,
    pub endpoint: String,
    pub model: String,
    pub allow_log_context: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            provider: "local_rules".to_string(),
            endpoint: "http://127.0.0.1:11434".to_string(),
            model: "llama3.2".to_string(),
            allow_log_context: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatusResponse {
    pub settings: AiSettings,
    pub ollama_installed: bool,
    pub ollama_reachable: bool,
    pub ollama_models: Vec<String>,
    pub policy_note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticFinding {
    pub severity: String,
    pub area: String,
    pub summary: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosticsResponse {
    pub instance_name: String,
    pub findings: Vec<DiagnosticFinding>,
    pub redacted_excerpt: String,
    pub llm_summary: Option<String>,
    pub llm_used: bool,
    pub approval_note: String,
}

#[tauri::command]
pub fn scan_launchers(state: State<'_, AppState>) -> Result<LauncherScanResponse, String> {
    let prism = detect_prism();
    let horizon = detect_horizon_as_launcher();
    let mut instances = Vec::new();
    if prism.detected {
        if let Ok(list) = list_prism_instances(prism.data_dir.as_deref().map(Path::new)) {
            instances.extend(list);
        }
    }
    if horizon.detected {
        instances.extend(list_horizon_solo_instances(
            horizon.data_dir.as_deref().map(Path::new),
        ));
    }

    let servers = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        for l in [&prism, &horizon] {
            let cat = match l.category {
                launcher_core::LauncherCategory::MinecraftLauncher => "minecraft_launcher",
                launcher_core::LauncherCategory::SoloPlay => "solo_play",
                launcher_core::LauncherCategory::Custom => "custom",
            };
            let _ = db.upsert_launcher(&UpsertLauncherInput {
                id: format!("lnch-{}", l.adapter_id),
                adapter_id: l.adapter_id.clone(),
                display_name: l.display_name.clone(),
                category: cat.to_string(),
                detected: l.detected,
                executable_path: l.executable_path.clone(),
                data_dir: l.data_dir.clone(),
                version: l.version.clone(),
            });
        }
        db.list_server_instances().unwrap_or_default()
    };

    let mut compatibility = Vec::new();
    for srv in &servers {
        for client in &instances {
            if client.launcher_id == PRISM_ADAPTER_ID {
                compatibility.push(check_compatibility(
                    client,
                    &srv.id,
                    &srv.name,
                    &srv.engine,
                    &srv.minecraft_version,
                    srv.loader_version.as_deref(),
                ));
            }
        }
    }

    Ok(LauncherScanResponse {
        launchers: vec![prism, horizon],
        instances,
        compatibility,
    })
}

#[tauri::command]
pub fn launch_prism_client(
    external_id: String,
    server_address: Option<String>,
    state: State<'_, AppState>,
) -> Result<LaunchCommandSpec, String> {
    let prism = detect_prism();
    let exe = prism
        .executable_path
        .ok_or_else(|| "ไม่พบไฟล์ prismlauncher.exe บนเครื่อง".to_string())?;
    let spec = launch_prism_instance(Path::new(&exe), &external_id, server_address.as_deref())
        .map_err(|e| e.to_string())?;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "launcher",
            &format!(
                "Launched Prism Launcher instance '{external_id}'{}",
                server_address
                    .as_deref()
                    .map(|a| format!(" -> {a}"))
                    .unwrap_or_default()
            ),
        );
    }
    Ok(spec)
}

#[tauri::command]
pub fn get_horizon_status() -> HorizonSoloStatus {
    get_horizon_solo_status(None)
}

#[tauri::command]
pub fn launch_horizon_solo(
    version_id: String,
    state: State<'_, AppState>,
) -> Result<LaunchCommandSpec, String> {
    let spec = launch_horizon_solo_client(&version_id, None).map_err(|e| e.to_string())?;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "horizon",
            &format!("Launched Horizon Solo Play client ({version_id})"),
        );
    }
    Ok(spec)
}

#[tauri::command]
pub async fn list_server_worlds(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<WorldInfo>, String> {
    let rec = state
        .db
        .lock()
        .map_err(|_| "database busy")?
        .get_server_instance(&instance_id)
        .map_err(|e| e.to_string())?
        .ok_or("server not found")?;
    tauri::async_runtime::spawn_blocking(move || {
        world_library::list(&rec.id, &rec.name, Path::new(&rec.working_dir))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pick_world_source(zip: bool) -> Result<Option<String>, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new().set_title("เลือกโลก Minecraft Java Edition");
        let picked = if zip {
            dialog.add_filter("Minecraft ZIP", &["zip"]).pick_file()
        } else {
            dialog.pick_folder()
        };
        picked.map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string());
    #[cfg(not(windows))]
    {
        let _ = zip;
        Err("กรุณาลากโฟลเดอร์หรือไฟล์ ZIP มาวางในหน้านี้".into())
    }
}

#[tauri::command]
pub async fn add_server_world(
    instance_id: String,
    name: String,
    source: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let rec = state
        .db
        .lock()
        .map_err(|_| "database busy")?
        .get_server_instance(&instance_id)
        .map_err(|e| e.to_string())?
        .ok_or("server not found")?;
    tauri::async_runtime::spawn_blocking(move || {
        world_library::add(
            Path::new(&rec.working_dir),
            &name,
            source.as_deref().map(Path::new),
            &rec.minecraft_version,
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn select_server_world(
    instance_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _guard = state
        .launch_guard
        .try_lock()
        .map_err(|_| "เซิร์ฟเวอร์กำลังเริ่มทำงาน")?;
    let mut db = state.db.lock().map_err(|_| "database busy")?;
    let rec = db
        .get_server_instance(&instance_id)
        .map_err(|e| e.to_string())?
        .ok_or("server not found")?;
    let root = Path::new(&rec.working_dir);
    if state.process_manager.is_running(&instance_id)
        || !server_core::port_probe::is_port_available(read_backend_server_port(root, rec.port))
    {
        return Err("กรุณาหยุดเซิร์ฟเวอร์ก่อนสลับโลก หรือเช็กพอร์ตที่ถูกใช้งาน".into());
    }
    let backup = world_library::select(
        root,
        Path::new(&rec.backup_dir),
        &name,
        &rec.minecraft_version,
    )
    .map_err(|e| e.to_string())?;
    if let Err(err) = db.select_world(&instance_id, &name, &root.join(&name).to_string_lossy()) {
        fs::copy(&backup, root.join("server.properties"))
            .map_err(|e| format!("คืนการตั้งค่าไม่สำเร็จ {e} ดูไฟล์ {}", backup.display()))?;
        return Err(err.to_string());
    }
    let _ = db.record_instance_event(
        "info",
        "world",
        Some(&instance_id),
        &format!("Selected world {name}"),
    );
    Ok(())
}

#[tauri::command]
pub fn list_instance_mods(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<InstalledModInfo>, String> {
    let mods_dir = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        rec.mods_dir
    };
    scan_instance_mods(Path::new(&mods_dir)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_instance_mod(
    instance_id: String,
    file_name: String,
    enable: bool,
    state: State<'_, AppState>,
) -> Result<String, String> {
    crate::require_stopped(&state, &instance_id)?;
    let mods_dir = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        rec.mods_dir
    };
    let new_name =
        toggle_mod_enabled(Path::new(&mods_dir), &file_name, enable).map_err(|e| e.to_string())?;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mods",
            Some(&instance_id),
            &format!("Mod '{file_name}' -> '{new_name}'"),
        );
    }
    Ok(new_name)
}

#[tauri::command]
pub async fn search_fabric_mods_online(
    query: String,
    minecraft_version: String,
) -> Result<Vec<ModrinthSearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_modrinth_fabric_mods(&query, &minecraft_version, 12)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_fabric_mod_online(
    instance_id: String,
    project_id_or_slug: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    crate::require_stopped(&state, &instance_id)?;
    let (mods_dir, mc_ver) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        if rec.engine.eq_ignore_ascii_case("horizon") {
            return Err("ไม่อนุญาตให้ติดตั้ง Mod ของ Fabric ลงใน Horizon".to_string());
        }
        (PathBuf::from(rec.mods_dir), rec.minecraft_version)
    };
    let slug = project_id_or_slug.clone();
    let (path, version, sha256) = tauri::async_runtime::spawn_blocking(move || {
        install_modrinth_fabric_mod(&mods_dir, &slug, &mc_ver)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("mod.jar")
        .to_string();
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mods",
            Some(&instance_id),
            &format!(
                "Installed Modrinth Fabric mod '{fname}' ({version}, sha256={}...)",
                &sha256[..12.min(sha256.len())]
            ),
        );
    }
    Ok(format!("{fname} (v{version})"))
}

#[tauri::command]
pub async fn create_server_backup(
    instance_id: String,
    backup_type: String,
    note: Option<String>,
    state: State<'_, AppState>,
) -> Result<BackupRecord, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let wd = PathBuf::from(&rec.working_dir);
    let bd = PathBuf::from(&rec.backup_dir);
    let btype = backup_type.clone();
    let label = note.clone().unwrap_or_else(|| "manual".to_string());
    let artifact =
        tauri::async_runtime::spawn_blocking(move || create_zip_backup(&wd, &bd, &btype, &label))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;

    let id = format!("bkp-{}", Uuid::new_v4());
    let record = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.insert_backup(&NewBackupInput {
            id: &id,
            instance_id: &instance_id,
            backup_type: &artifact.backup_type,
            archive_path: &artifact.archive_path,
            size_bytes: artifact.size_bytes,
            sha256: &artifact.sha256,
            verified: true,
            note: note.as_deref().filter(|s| !s.trim().is_empty()),
        })
        .map_err(|e| e.to_string())?;
        let _ = db.record_instance_event(
            "info",
            "backup",
            Some(&instance_id),
            &format!(
                "Created {} backup ({} files, {} bytes, SHA-256 verified)",
                artifact.backup_type, artifact.file_count, artifact.size_bytes
            ),
        );
        db.get_backup(&id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "backup record missing after insert".to_string())?
    };
    Ok(record)
}

#[tauri::command]
pub fn list_server_backups(
    instance_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<BackupRecord>, String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.list_backups(instance_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn verify_server_backup(
    backup_id: String,
    state: State<'_, AppState>,
) -> Result<BackupVerifyResult, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_backup(&backup_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "backup not found".to_string())?
    };
    let path = PathBuf::from(&rec.archive_path);
    let expected = rec.sha256.clone();
    let res =
        tauri::async_runtime::spawn_blocking(move || verify_zip_backup(&path, expected.as_deref()))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;

    if let Ok(db) = state.db.lock() {
        let _ = db.mark_backup_verified(&backup_id, res.valid);
    }
    Ok(res)
}

#[tauri::command]
pub async fn restore_server_backup(
    backup_id: String,
    confirmed: bool,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if !confirmed {
        return Err("ต้องยืนยันการ Restore ก่อนเขียนทับไฟล์โลก".to_string());
    }
    let (backup, srv) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let backup = db
            .get_backup(&backup_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "backup not found".to_string())?;
        let srv = db
            .get_server_instance(&backup.instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        (backup, srv)
    };
    crate::require_stopped(&state, &srv.id)?;

    let archive = PathBuf::from(&backup.archive_path);
    let wd = PathBuf::from(&srv.working_dir);
    let bd = PathBuf::from(&srv.backup_dir);
    let expected = backup.sha256.clone();
    let (safety, restored_count) = tauri::async_runtime::spawn_blocking(move || {
        restore_zip_backup(&archive, &wd, &bd, expected.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    if let Ok(db) = state.db.lock() {
        let root = Path::new(&srv.working_dir);
        let active = world_library::active_name(root).map_err(|e| e.to_string())?;
        let mut db = db;
        db.select_world(&srv.id, &active, &root.join(&active).to_string_lossy())
            .map_err(|e| e.to_string())?;
        let sid = format!("bkp-{}", Uuid::new_v4());
        let _ = db.insert_backup(&NewBackupInput {
            id: &sid,
            instance_id: &srv.id,
            backup_type: "pre_restore",
            archive_path: &safety.archive_path,
            size_bytes: safety.size_bytes,
            sha256: &safety.sha256,
            verified: true,
            note: Some("Automatic safety backup before restore"),
        });
        let _ = db.record_instance_event(
            "warn",
            "backup",
            Some(&srv.id),
            &format!(
                "Restored backup '{backup_id}' ({restored_count} files) with pre_restore snapshot"
            ),
        );
    }
    Ok(format!(
        "Restore สำเร็จ ({restored_count} ไฟล์) พร้อมสร้างไฟล์สำรองก่อนเขียนทับอัตโนมัติแล้ว"
    ))
}

#[tauri::command]
pub fn delete_server_backup(
    backup_id: String,
    delete_file: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let r = db
            .get_backup(&backup_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "backup not found".to_string())?;
        db.delete_backup_record(&backup_id)
            .map_err(|e| e.to_string())?;
        r
    };
    if delete_file {
        let p = Path::new(&rec.archive_path);
        if p.is_file() {
            let _ = fs::remove_file(p);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn collect_monitoring_snapshot(
    state: State<'_, AppState>,
) -> Result<MonitoringSnapshotResponse, String> {
    let first_port = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.list_server_instances()
            .ok()
            .and_then(|list| list.first().map(|s| (s.id.clone(), s.port)))
    };

    let sampled = tauri::async_runtime::spawn_blocking(collect_sampled_metrics)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;

    let online_players = if let Some((_, port)) = first_port.as_ref() {
        let p = *port;
        tauri::async_runtime::spawn_blocking(move || {
            let res = ping_minecraft_server("127.0.0.1", p, Duration::from_secs(1));
            res.players_online
        })
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    let history = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let disk_free = sampled.system.disks.first().map(|d| d.free_gb);
        let _ = db.insert_metric(
            first_port.as_ref().map(|(id, _)| id.as_str()),
            sampled.system.cpu_usage_percent.map(f64::from),
            sampled.system.used_ram_mb as i64,
            disk_free,
            online_players,
        );
        db.list_recent_metrics(40).map_err(|e| e.to_string())?
    };

    Ok(MonitoringSnapshotResponse {
        sampled,
        online_players,
        history,
    })
}

#[tauri::command]
pub fn get_remote_status(state: State<'_, AppState>) -> Result<RemoteStatusResponse, String> {
    let (tailscale_installed, tailscale_version, tailscale_ip) = probe_tailscale();
    let (remote_enabled, devices) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let raw = db
            .get_setting("remote_enabled")
            .ok()
            .flatten()
            .unwrap_or_else(|| "false".to_string());
        let enabled = serde_json::from_str::<bool>(&raw).unwrap_or(false);
        let devices = db.list_remote_devices().map_err(|e| e.to_string())?;
        (enabled, devices)
    };
    Ok(RemoteStatusResponse {
        remote_enabled,
        tailscale_installed,
        tailscale_version,
        tailscale_ip,
        devices,
        security_note:
            "รองรับเฉพาะ Tailscale Private Network เท่านั้น (ปิดเป็นค่าเริ่มต้น และไม่เปิด Port/Firewall สู่สาธารณะอัตโนมัติ)"
                .to_string(),
    })
}

fn new_hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

fn find_tailscale_exe() -> String {
    let candidates = [
        "tailscale",
        r"C:\Program Files\Tailscale\tailscale.exe",
        r"C:\Program Files (x86)\Tailscale\tailscale.exe",
    ];
    for c in candidates {
        if c == "tailscale" {
            if new_hidden_command(c)
                .arg("version")
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
            {
                return c.to_string();
            }
        } else if Path::new(c).is_file() {
            return c.to_string();
        }
    }
    "tailscale".to_string()
}

fn probe_tailscale() -> (bool, Option<String>, Option<String>) {
    let exe = find_tailscale_exe();
    let Ok(ver_out) = new_hidden_command(&exe).arg("version").output() else {
        return (false, None, None);
    };
    if !ver_out.status.success() {
        return (false, None, None);
    }
    let version = String::from_utf8_lossy(&ver_out.stdout)
        .lines()
        .next()
        .map(|s| s.trim().to_string());
    let ip = new_hidden_command(&exe)
        .args(["ip", "-4"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .map(|s| s.trim().to_string())
        })
        .filter(|s| !s.is_empty());
    (true, version, ip)
}

#[tauri::command]
pub fn set_remote_enabled(enabled: bool, state: State<'_, AppState>) -> Result<bool, String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.set_setting("remote_enabled", if enabled { "true" } else { "false" })
        .map_err(|e| e.to_string())?;
    let _ = db.record_event(
        "info",
        "remote",
        &format!("Remote Tailscale mode toggled to {enabled}"),
    );
    Ok(enabled)
}

#[tauri::command]
pub fn add_remote_device_record(
    device_name: String,
    tailscale_node_id: Option<String>,
    role: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let name = device_name.trim();
    if name.len() < 2 || name.len() > 64 {
        return Err("ชื่ออุปกรณ์ต้องยาว 2–64 ตัวอักษร".to_string());
    }
    let safe_role = match role.as_str() {
        "viewer" | "operator" => role,
        _ => "viewer".to_string(),
    };
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.add_remote_device(
        &format!("dev-{}", Uuid::new_v4()),
        name,
        tailscale_node_id
            .as_deref()
            .filter(|s| !s.trim().is_empty()),
        &safe_role,
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn revoke_remote_device_record(
    device_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.revoke_remote_device(&device_id)
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn load_ai_settings(db: &database::Database) -> AiSettings {
    db.get_setting("ai_settings")
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn probe_ollama(endpoint: &str) -> (bool, bool, Vec<String>) {
    let installed = Command::new("ollama")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    let url = format!("{}/api/tags", endpoint.trim_end_matches('/'));
    if !url.starts_with("http://127.0.0.1") && !url.starts_with("http://localhost") {
        return (installed, false, Vec::new());
    }
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .new_agent();
    let Ok(mut resp) = agent.get(&url).call() else {
        return (installed, false, Vec::new());
    };
    let Ok(val) = resp.body_mut().read_json::<serde_json::Value>() else {
        return (installed, true, Vec::new());
    };
    let models = val
        .get("models")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    item.get("name")
                        .and_then(|n| n.as_str())
                        .map(ToOwned::to_owned)
                })
                .collect()
        })
        .unwrap_or_default();
    (installed, true, models)
}

#[tauri::command]
pub async fn get_ai_status(state: State<'_, AppState>) -> Result<AiStatusResponse, String> {
    let settings = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        load_ai_settings(&db)
    };
    let ep = settings.endpoint.clone();
    let (ollama_installed, ollama_reachable, ollama_models) =
        tauri::async_runtime::spawn_blocking(move || probe_ollama(&ep))
            .await
            .unwrap_or((false, false, Vec::new()));

    Ok(AiStatusResponse {
        settings,
        ollama_installed,
        ollama_reachable,
        ollama_models,
        policy_note:
            "AI Assistant ทำงานแบบ Read-only และ Redact ข้อมูลลับก่อนวิเคราะห์เสมอ จะไม่แก้ไฟล์หรือตั้งค่าเซิร์ฟเวอร์โดยไม่ได้รับอนุมัติจากผู้ใช้"
                .to_string(),
    })
}

#[tauri::command]
pub fn save_ai_settings(
    settings: AiSettings,
    state: State<'_, AppState>,
) -> Result<AiSettings, String> {
    let safe_provider = match settings.provider.as_str() {
        "local_rules" | "ollama_local" => settings.provider.clone(),
        _ => return Err("รองรับ provider เฉพาะ local_rules และ ollama_local".to_string()),
    };
    let ep = settings.endpoint.trim().to_string();
    if !ep.starts_with("http://127.0.0.1") && !ep.starts_with("http://localhost") {
        return Err(
            "เพื่อความปลอดภัย อนุญาตเฉพาะ endpoint ภายในเครื่อง (localhost / 127.0.0.1)".to_string(),
        );
    }
    let clean = AiSettings {
        provider: safe_provider,
        endpoint: ep,
        model: settings.model.trim().to_string(),
        allow_log_context: settings.allow_log_context,
    };
    let json = serde_json::to_string(&clean).map_err(|e| e.to_string())?;
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.set_setting("ai_settings", &json)
        .map_err(|e| e.to_string())?;
    Ok(clean)
}

#[tauri::command]
pub async fn analyze_server_diagnostics(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<AiDiagnosticsResponse, String> {
    let (rec, settings) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        let settings = load_ai_settings(&db);
        (rec, settings)
    };

    let wd = PathBuf::from(&rec.working_dir);
    let props = read_server_properties(&wd, rec.port).ok();
    let mods = scan_instance_mods(Path::new(&rec.mods_dir)).unwrap_or_default();
    let mut findings = Vec::new();

    if !rec.eula_accepted {
        findings.push(DiagnosticFinding {
            severity: "warn".to_string(),
            area: "EULA".to_string(),
            summary: "ยังไม่ได้ยอมรับ Minecraft EULA".to_string(),
            recommendation: "เปิดหน้า Server Manager เพื่อตรวจข้อตกลงและกดยอมรับเอง".to_string(),
        });
    }
    if let Some(p) = &props {
        if !p.online_mode {
            findings.push(DiagnosticFinding {
                severity: "warn".to_string(),
                area: "Security".to_string(),
                summary: "online-mode ถูกปิดอยู่ (false)".to_string(),
                recommendation: "แนะนำให้เปิด online-mode=true เพื่อตรวจสอบบัญชีแท้และป้องกันการปลอมชื่อ"
                    .to_string(),
            });
        }
        if !p.white_list {
            findings.push(DiagnosticFinding {
                severity: "warn".to_string(),
                area: "Security".to_string(),
                summary: "white-list ถูกปิดอยู่ (false)".to_string(),
                recommendation: "เปิด white-list=true หากเป็นเซิร์ฟเวอร์เล่นกับเพื่อน".to_string(),
            });
        }
        if p.view_distance > 12 {
            findings.push(DiagnosticFinding {
                severity: "warn".to_string(),
                area: "Performance".to_string(),
                summary: format!("view-distance สูง ({}) อาจกิน RAM/CPU มาก", p.view_distance),
                recommendation: "ลดเป็น 8–10 สำหรับเครื่อง 16 GB เพื่อให้ TPS นิ่ง".to_string(),
            });
        }
    }
    if rec.ram_max_mb > 6144 {
        findings.push(DiagnosticFinding {
            severity: "warn".to_string(),
            area: "Memory".to_string(),
            summary: format!("ตั้ง RAM Max สูง ({} MB)", rec.ram_max_mb),
            recommendation: "แนะนำ 2048–4096 MB สำหรับ Fabric 1.21.11 เพื่อเหลือ RAM ให้ Windows และเกม"
                .to_string(),
        });
    }
    for m in &mods {
        if let Some(w) = &m.compatibility_warning {
            findings.push(DiagnosticFinding {
                severity: "error".to_string(),
                area: format!("Mod: {}", m.name),
                summary: w.clone(),
                recommendation: "ปิดใช้งาน Mod นี้ในหน้า Mods ก่อนเปิดเซิร์ฟเวอร์".to_string(),
            });
        }
    }

    let latest_log_path = Path::new(&rec.logs_dir).join("latest.log");
    let raw_tail = fs::read_to_string(&latest_log_path)
        .ok()
        .map(|txt| {
            let lines: Vec<&str> = txt.lines().collect();
            let start = lines.len().saturating_sub(35);
            lines[start..].join("\n")
        })
        .unwrap_or_default();
    let redacted_excerpt = redact_secrets(&raw_tail);

    let warn_count = redacted_excerpt.matches("/WARN]").count();
    let error_count = redacted_excerpt.matches("/ERROR]").count();
    if error_count > 0 {
        findings.push(DiagnosticFinding {
            severity: "error".to_string(),
            area: "Logs".to_string(),
            summary: format!("พบข้อความ ERROR จำนวน {error_count} บรรทัดใน latest.log"),
            recommendation: "ตรวจสอบบรรทัดที่ถูก Redact ด้านล่างหรือเปิดหน้า Server Console".to_string(),
        });
    } else if warn_count > 0 {
        findings.push(DiagnosticFinding {
            severity: "warn".to_string(),
            area: "Logs".to_string(),
            summary: format!("พบข้อความ WARN จำนวน {warn_count} บรรทัดใน latest.log"),
            recommendation: "ตรวจสอบรายละเอียดเพิ่มเติมได้ใน Server Console".to_string(),
        });
    }

    if findings.is_empty() {
        findings.push(DiagnosticFinding {
            severity: "ok".to_string(),
            area: "Overall".to_string(),
            summary: "ไม่พบปัญหาด้านความปลอดภัย พอร์ต RAM หรือ Mod ในการตรวจล่าสุด".to_string(),
            recommendation: "แนะนำให้สร้าง Backup ในหน้า Backups เป็นระยะ".to_string(),
        });
    }

    let mut llm_summary = None;
    let mut llm_used = false;
    if settings.provider == "ollama_local" && settings.allow_log_context {
        let ep = settings.endpoint.clone();
        let model = settings.model.clone();
        let prompt = format!(
            "Summarize this Minecraft Fabric server log excerpt in 3 short Thai bullet points. Never invent errors.\n\n{}",
            redacted_excerpt
        );
        if let Ok(Some(text)) = tauri::async_runtime::spawn_blocking(move || {
            let url = format!("{}/api/generate", ep.trim_end_matches('/'));
            let agent = ureq::Agent::config_builder()
                .timeout_global(Some(Duration::from_secs(20)))
                .build()
                .new_agent();
            let body = serde_json::json!({
                "model": model,
                "prompt": prompt,
                "stream": false
            });
            let mut resp = agent.post(&url).send_json(&body).ok()?;
            let val: serde_json::Value = resp.body_mut().read_json().ok()?;
            val.get("response")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned)
        })
        .await
        {
            llm_summary = Some(text);
            llm_used = true;
        }
    }

    Ok(AiDiagnosticsResponse {
        instance_name: rec.name,
        findings,
        redacted_excerpt,
        llm_summary,
        llm_used,
        approval_note: "ผลวิเคราะห์นี้เป็นคำแนะนำแบบ Read-only เท่านั้น ไม่มีการแก้ไขไฟล์อัตโนมัติ".to_string(),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileCrossplayInfo {
    pub instance_id: String,
    pub instance_name: String,
    pub minecraft_version: String,
    pub java_port: u16,
    pub bedrock_port: u16,
    pub whitelist_enabled: bool,
    pub lan_ips: Vec<String>,
    pub tailscale_ip: Option<String>,
    pub fabric_api_installed: bool,
    pub geyser_installed: bool,
    pub floodgate_installed: bool,
    pub geyser_standalone_installed: bool,
    pub geyser_standalone_running: bool,
    pub geyser_standalone_pid: Option<u32>,
    pub geyser_standalone_dir: Option<String>,
    pub geyser_signaling_mode: Option<String>,
    pub playit_installed: bool,
    pub playit_running: bool,
    pub playit_java_address: Option<String>,
    pub playit_bedrock_host: Option<String>,
    pub pinggy_running: bool,
    pub pinggy_pid: Option<u32>,
    pub pinggy_java_address: Option<String>,
    pub e4mc_installed: bool,
    pub e4mc_running: bool,
    pub e4mc_pid: Option<u32>,
    pub e4mc_domain: Option<String>,
    pub minekube_installed: bool,
    pub minekube_running: bool,
    pub minekube_pid: Option<u32>,
    pub minekube_connect_enabled: bool,
    pub minekube_endpoint: Option<String>,
    pub minekube_domain_locked: bool,
    pub minekube_java_address: Option<String>,
    pub minekube_bedrock_address: Option<String>,
    pub portwarp_installed: bool,
    pub portwarp_logged_in: bool,
    pub portwarp_running: bool,
    pub portwarp_tunnels: Vec<PortwarpTunnelEntry>,
    pub portwarp_login_url: Option<String>,
    pub portwarp_login_code: Option<String>,
    pub ready_for_mobile: bool,
    pub geyser_config_path: String,
    pub firewall_command: String,
    pub notes: Vec<String>,
}

fn find_playit_exe() -> Option<String> {
    let fixed = Path::new(r"C:\Program Files\playit_gg\bin\playit.exe");
    if fixed.is_file() {
        return Some(fixed.to_string_lossy().to_string());
    }
    if new_hidden_command("playit")
        .arg("version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some("playit".to_string());
    }
    None
}

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(ch);
    }
    out
}

fn parse_playit_tunnels(
    raw: &str,
    java_port: u16,
    bedrock_port: u16,
) -> (Option<String>, Option<String>) {
    let clean = strip_ansi(raw);
    let mut java_addr = None;
    let mut bedrock_host = None;
    for chunk in clean.split(['\n', '\r', '│']) {
        let Some((left, right)) = chunk.split_once("=>") else {
            continue;
        };
        let target = right.trim();
        let host_part = left
            .split_whitespace()
            .rev()
            .find(|tok| {
                tok.contains('.')
                    && tok
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':'))
            })
            .unwrap_or("");
        if host_part.is_empty() {
            continue;
        }
        let target_port = target
            .rsplit(':')
            .next()
            .and_then(|p| p.parse::<u16>().ok());
        if target_port == Some(java_port) && java_addr.is_none() {
            java_addr = Some(host_part.trim_end_matches(':').to_string());
        } else if target_port == Some(bedrock_port) && bedrock_host.is_none() {
            let only_host = host_part.split(':').next().unwrap_or(host_part);
            if !only_host.is_empty() {
                bedrock_host = Some(only_host.to_string());
            }
        }
    }
    (java_addr, bedrock_host)
}

fn probe_playit(java_port: u16, bedrock_port: u16) -> (bool, bool, Option<String>, Option<String>) {
    let Some(exe) = find_playit_exe() else {
        return (false, false, None, None);
    };
    let running = new_hidden_command(&exe)
        .arg("status")
        .output()
        .ok()
        .map(|o| {
            let txt = String::from_utf8_lossy(&o.stdout);
            txt.contains("Phase: running")
        })
        .unwrap_or(false);
    if !running {
        return (true, false, None, None);
    }

    let tmp_path = std::env::temp_dir().join(format!("msm_playit_{}.txt", Uuid::new_v4().simple()));
    let Ok(file) = fs::File::create(&tmp_path) else {
        return (true, true, None, None);
    };
    let spawn_res = new_hidden_command(&exe)
        .arg("attach")
        .stdout(std::process::Stdio::from(file))
        .stderr(std::process::Stdio::null())
        .spawn();
    let Ok(mut child) = spawn_res else {
        let _ = fs::remove_file(&tmp_path);
        return (true, true, None, None);
    };
    let deadline = std::time::Instant::now() + Duration::from_millis(2200);
    while std::time::Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            break;
        }
        std::thread::sleep(Duration::from_millis(120));
    }
    let _ = child.kill();
    let _ = child.wait();
    let raw = fs::read_to_string(&tmp_path).unwrap_or_default();
    let _ = fs::remove_file(&tmp_path);
    let (java_addr, bedrock_host) = parse_playit_tunnels(&raw, java_port, bedrock_port);
    (true, true, java_addr, bedrock_host)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinggyTunnelStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub address: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct E4mcStatus {
    pub installed: bool,
    pub running: bool,
    pub pid: Option<u32>,
    pub domain: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MinekubeGateStatus {
    pub installed: bool,
    pub running: bool,
    pub pid: Option<u32>,
    pub connect_enabled: bool,
    pub endpoint: Option<String>,
    pub domain_locked: bool,
    pub java_address: Option<String>,
    pub bedrock_address: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortwarpTunnelEntry {
    pub name: String,
    pub protocol: String,
    pub address: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortwarpStatus {
    pub installed: bool,
    pub logged_in: bool,
    pub running: bool,
    pub tunnels: Vec<PortwarpTunnelEntry>,
    pub login_url: Option<String>,
    pub login_code: Option<String>,
}

pub(crate) fn e4mc_work_dir(default_servers_root: &Path) -> PathBuf {
    default_servers_root
        .parent()
        .unwrap_or(default_servers_root)
        .join("e4mcbiat")
}

fn find_e4mc_jar(e4_dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(e4_dir).ok()?;
    let mut best: Option<PathBuf> = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if name.starts_with("e4mcbiat") && name.ends_with(".jar") {
                best = Some(p);
                break;
            }
        }
    }
    best
}

fn find_e4mc_pid() -> Option<u32> {
    let script = "$p = Get-CimInstance Win32_Process -Filter \"Name='java.exe'\" | Where-Object { $_.CommandLine -match 'e4mcbiat' } | Select-Object -First 1; if ($p) { $p.ProcessId }";
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .ok()
}

fn parse_e4mc_domain(raw: &str) -> Option<String> {
    let clean = strip_ansi(raw);
    let mut found = None;
    for line in clean.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(pos) = lower.find("domain:") {
            let tail = &line[pos + "domain:".len()..];
            let dom: String = tail
                .trim()
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
                .collect();
            if dom.contains(".e4mc.link") {
                found = Some(dom);
            }
        }
    }
    found
}

fn read_text_auto_encoding(path: &Path) -> String {
    let Ok(bytes) = fs::read(path) else {
        return String::new();
    };
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

fn probe_e4mc(e4_dir: &Path) -> E4mcStatus {
    let installed = find_e4mc_jar(e4_dir).is_some();
    if !installed {
        return E4mcStatus {
            installed: false,
            running: false,
            pid: None,
            domain: None,
        };
    }
    let pid = find_e4mc_pid();
    let running = pid.is_some();
    let domain = if running {
        let log = read_text_auto_encoding(&e4_dir.join("e4mcbiat.log"));
        parse_e4mc_domain(&log)
    } else {
        None
    };
    E4mcStatus {
        installed: true,
        running,
        pid,
        domain,
    }
}

pub(crate) fn start_e4mc_for_dir(
    e4_dir: &Path,
    java_path: &str,
    port: u16,
) -> Result<E4mcStatus, String> {
    let Some(jar) = find_e4mc_jar(e4_dir) else {
        return Err("ยังไม่พบไฟล์ e4mcbiat-*.jar ในโฟลเดอร์ e4mcbiat".to_string());
    };
    if let Some(pid) = find_e4mc_pid() {
        let st = probe_e4mc(e4_dir);
        if st.domain.is_some() {
            return Ok(st);
        }
        let _ = new_hidden_command("taskkill")
            .args(["/PID", &pid.to_string(), "/F"])
            .output();
        std::thread::sleep(Duration::from_millis(300));
    }
    let log_path = e4_dir.join("e4mcbiat.log");
    let _ = fs::remove_file(&log_path);
    let log_file =
        fs::File::create(&log_path).map_err(|e| format!("ไม่สามารถสร้างไฟล์ e4mcbiat.log ได้: {e}"))?;
    let err_file = log_file
        .try_clone()
        .map_err(|e| format!("ไม่สามารถผูก stderr ของ e4mcbiat ได้: {e}"))?;
    let java_exe = if Path::new(java_path).is_file() {
        java_path
    } else {
        "java"
    };
    let _child = new_hidden_command(java_exe)
        .current_dir(e4_dir)
        .args([
            "-Xms128M",
            "-Xmx256M",
            "-XX:+UseZGC",
            "-XX:+ZGenerational",
            "-XX:+DisableExplicitGC",
            "-XX:+AlwaysPreTouch",
            "-jar",
            &jar.to_string_lossy(),
            "nogui",
            &format!("port={port}"),
        ])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::from(log_file))
        .stderr(std::process::Stdio::from(err_file))
        .spawn()
        .map_err(|e| format!("ไม่สามารถเริ่ม e4mcbiat ได้: {e}"))?;

    let deadline = std::time::Instant::now() + Duration::from_secs(12);
    while std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(450));
        let st = probe_e4mc(e4_dir);
        if st.domain.is_some() {
            return Ok(st);
        }
    }
    Ok(probe_e4mc(e4_dir))
}

pub(crate) fn stop_e4mc_for_dir() -> Result<bool, String> {
    let Some(pid) = find_e4mc_pid() else {
        return Ok(false);
    };
    let out = new_hidden_command("taskkill")
        .args(["/PID", &pid.to_string(), "/F"])
        .output()
        .map_err(|e| format!("ไม่สามารถหยุด e4mcbiat ได้: {e}"))?;
    Ok(out.status.success())
}

fn update_gate_connect_name_yaml(raw: &str, name: &str) -> String {
    let mut out = Vec::new();
    let mut in_connect = false;
    let mut replaced = false;
    let mut saw_connect = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && !line.starts_with(' ')
            && !line.starts_with('\t')
        {
            if in_connect && !replaced {
                out.push(format!("  name: {name}"));
                replaced = true;
            }
            in_connect = trimmed == "connect:";
            if in_connect {
                saw_connect = true;
            }
        }
        if in_connect && trimmed.starts_with("name:") && !replaced {
            out.push(format!("  name: {name}"));
            replaced = true;
            continue;
        }
        out.push(line.to_string());
    }
    if in_connect && !replaced {
        out.push(format!("  name: {name}"));
    }
    if !saw_connect {
        out.push("connect:".to_string());
        out.push("  enabled: true".to_string());
        out.push(format!("  name: {name}"));
        out.push("  allowOfflineModePlayers: false".to_string());
    }
    let mut res = out.join("\r\n");
    res.push_str("\r\n");
    res
}

pub(crate) fn gate_work_dir(default_servers_root: &Path) -> PathBuf {
    default_servers_root
        .parent()
        .unwrap_or(default_servers_root)
        .join("minekube-gate")
}

pub(crate) fn portwarp_work_dir(default_servers_root: &Path) -> PathBuf {
    default_servers_root
        .parent()
        .unwrap_or(default_servers_root)
        .join("portwarp")
}

pub(crate) fn read_backend_server_port(working_dir: &Path, fallback: u16) -> u16 {
    read_server_properties(working_dir, fallback)
        .map(|p| p.server_port)
        .unwrap_or(fallback)
}

fn find_gate_exe(gate_dir: &Path) -> Option<PathBuf> {
    let exe = gate_dir.join("gate.exe");
    if exe.is_file() {
        Some(exe)
    } else {
        None
    }
}

fn find_gate_pid() -> Option<u32> {
    let script = "$p = Get-CimInstance Win32_Process -Filter \"Name='gate.exe'\" | Select-Object -First 1; if ($p) { $p.ProcessId }";
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .ok()
}

fn parse_gate_connect_enabled(raw: &str) -> bool {
    let mut in_connect = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if !line.starts_with(' ') && !line.starts_with('\t') {
            in_connect = trimmed == "connect:";
            continue;
        }
        if in_connect {
            if let Some(rest) = trimmed.strip_prefix("enabled:") {
                return rest.trim().eq_ignore_ascii_case("true");
            }
        }
    }
    false
}

fn update_gate_connect_yaml(raw: &str, enabled: bool) -> String {
    let target = if enabled { "true" } else { "false" };
    let mut out = Vec::new();
    let mut in_connect = false;
    let mut replaced = false;
    let mut saw_connect = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && !line.starts_with(' ')
            && !line.starts_with('\t')
        {
            if in_connect && !replaced {
                out.push(format!("  enabled: {target}"));
                replaced = true;
            }
            in_connect = trimmed == "connect:";
            if in_connect {
                saw_connect = true;
            }
        }
        if in_connect && trimmed.starts_with("enabled:") && !replaced {
            out.push(format!("  enabled: {target}"));
            replaced = true;
            continue;
        }
        out.push(line.to_string());
    }
    if in_connect && !replaced {
        out.push(format!("  enabled: {target}"));
    }
    if !saw_connect {
        out.push("connect:".to_string());
        out.push(format!("  enabled: {target}"));
        out.push("  allowOfflineModePlayers: false".to_string());
    }
    let mut res = out.join("\r\n");
    res.push_str("\r\n");
    res
}

fn parse_gate_endpoint(raw: &str) -> Option<String> {
    let mut last = None;
    for chunk in raw.split("\"endpoint\": \"").skip(1) {
        let ep: String = chunk
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        if !ep.is_empty() {
            last = Some(ep);
        }
    }
    if last.is_none() {
        for chunk in raw.split("\"endpoint\":\"").skip(1) {
            let ep: String = chunk
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if !ep.is_empty() {
                last = Some(ep);
            }
        }
    }
    last
}

fn parse_gate_configured_name(raw: &str) -> Option<String> {
    let mut in_connect = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if !line.starts_with(' ') && !line.starts_with('\t') {
            in_connect = trimmed == "connect:";
            continue;
        }
        if in_connect {
            if let Some(rest) = trimmed.strip_prefix("name:") {
                let val = rest.trim().trim_matches(['\'', '"']);
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

fn probe_minekube_gate(gate_dir: &Path) -> MinekubeGateStatus {
    let installed = find_gate_exe(gate_dir).is_some() && gate_dir.join("config.yml").is_file();
    if !installed {
        return MinekubeGateStatus {
            installed: false,
            running: false,
            pid: None,
            connect_enabled: false,
            endpoint: None,
            domain_locked: false,
            java_address: None,
            bedrock_address: None,
        };
    }
    let cfg_raw = fs::read_to_string(gate_dir.join("config.yml")).unwrap_or_default();
    let connect_enabled = parse_gate_connect_enabled(&cfg_raw);
    let configured_name = parse_gate_configured_name(&cfg_raw);
    let domain_locked = configured_name.is_some();
    let pid = find_gate_pid();
    let running = pid.is_some();
    let endpoint = if running && connect_enabled {
        let log = fs::read_to_string(gate_dir.join("gate.log")).unwrap_or_default();
        let err = fs::read_to_string(gate_dir.join("gate.err")).unwrap_or_default();
        configured_name.or_else(|| parse_gate_endpoint(&format!("{log}\n{err}")))
    } else {
        configured_name
    };
    let (java_address, bedrock_address) = if running && connect_enabled {
        match &endpoint {
            Some(ep) => (
                Some(format!("{ep}.play.minekube.net")),
                Some(format!("{ep}.play.minekube.net:19132")),
            ),
            None => (None, None),
        }
    } else {
        (None, None)
    };
    MinekubeGateStatus {
        installed: true,
        running,
        pid,
        connect_enabled,
        endpoint,
        domain_locked,
        java_address,
        bedrock_address,
    }
}

pub(crate) fn start_gate_for_dir(gate_dir: &Path) -> Result<Option<u32>, String> {
    let Some(exe) = find_gate_exe(gate_dir) else {
        return Ok(None);
    };
    let cfg = gate_dir.join("config.yml");
    if !cfg.is_file() {
        return Ok(None);
    }
    if let Some(pid) = find_gate_pid() {
        return Ok(Some(pid));
    }
    let log_path = gate_dir.join("gate.log");
    let err_path = gate_dir.join("gate.err");
    let log_file =
        fs::File::create(&log_path).map_err(|e| format!("ไม่สามารถสร้างไฟล์ gate.log ได้: {e}"))?;
    let err_file =
        fs::File::create(&err_path).map_err(|e| format!("ไม่สามารถสร้างไฟล์ gate.err ได้: {e}"))?;
    let child = new_hidden_command(&exe.to_string_lossy())
        .current_dir(gate_dir)
        .args(["-c", &cfg.to_string_lossy()])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::from(log_file))
        .stderr(std::process::Stdio::from(err_file))
        .spawn()
        .map_err(|e| format!("ไม่สามารถเริ่ม Minekube Gate ได้: {e}"))?;
    Ok(Some(child.id()))
}

pub(crate) fn stop_gate_for_dir(_gate_dir: &Path) -> Result<bool, String> {
    let Some(pid) = find_gate_pid() else {
        return Ok(false);
    };
    let out = new_hidden_command("taskkill")
        .args(["/PID", &pid.to_string(), "/F"])
        .output()
        .map_err(|e| format!("ไม่สามารถหยุด Minekube Gate ได้: {e}"))?;
    Ok(out.status.success())
}

fn find_portwarp_exe(pw_dir: &Path) -> Option<PathBuf> {
    let local = pw_dir.join("pwrp.exe");
    if local.is_file() {
        return Some(local);
    }
    if new_hidden_command("pwrp")
        .arg("version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some(PathBuf::from("pwrp"));
    }
    None
}

fn parse_portwarp_login_details(raw: &str) -> (Option<String>, Option<String>) {
    let clean = strip_ansi(raw);
    let mut url = None;
    let mut code = None;
    for tok in clean.split_whitespace() {
        if url.is_none() && (tok.starts_with("https://") || tok.starts_with("http://")) {
            let trimmed = tok.trim_end_matches([',', '.', ')', ']']);
            if trimmed.contains("portwarp") {
                url = Some(trimmed.to_string());
            }
        }
        if code.is_none()
            && tok.len() >= 6
            && tok.len() <= 12
            && tok.contains('-')
            && tok
                .chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-')
        {
            code = Some(tok.to_string());
        }
    }
    (url, code)
}

fn parse_portwarp_tunnels(raw: &str) -> Vec<PortwarpTunnelEntry> {
    let clean = strip_ansi(raw);
    let mut entries = Vec::new();
    for line in clean.lines() {
        let stripped = line
            .trim()
            .trim_matches(|c: char| matches!(c, '│' | '╭' | '╮' | '╰' | '╯' | '─' | '├' | '┤'));
        let trimmed = stripped.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("No tunnels")
            || trimmed.starts_with("Your Tunnels")
            || trimmed.starts_with("NAME")
            || trimmed.starts_with("#   NAME")
            || trimmed.starts_with('#')
            || trimmed.starts_with('-')
            || trimmed.starts_with('=')
            || trimmed.contains("tunnel(s)")
        {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        let proto = if lower.contains("tcp+udp") {
            "TCP+UDP"
        } else if lower.contains("udp") {
            "UDP"
        } else if lower.contains("tcp") {
            "TCP"
        } else {
            ""
        };
        if proto.is_empty() {
            continue;
        }
        let host_addr = trimmed
            .split_whitespace()
            .find(|t| {
                (t.contains(".pwrp.") || t.contains(".portwarp.") || t.contains(".tryportwarp."))
                    && t.contains('.')
                    && !t.starts_with("http")
                    && t.chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':'))
            })
            .map(|s| s.to_string());
        let port_map = if let Some((left, right)) = trimmed.split_once('→') {
            let lport = left.split_whitespace().next_back().unwrap_or("");
            let rport = right.split_whitespace().next().unwrap_or("");
            if !lport.is_empty() && !rport.is_empty() {
                Some(format!("{lport} → {rport}"))
            } else {
                None
            }
        } else {
            None
        };
        let status = if lower.contains("live")
            || lower.contains("running")
            || lower.contains("online")
            || lower.contains("connected")
            || lower.contains("active")
        {
            "online"
        } else if lower.contains("disabled") {
            "disabled"
        } else {
            "stopped"
        };
        let name = trimmed
            .split("  ")
            .map(|s| s.trim())
            .find(|s| {
                !s.is_empty()
                    && !s.chars().all(|c| c.is_ascii_digit())
                    && !s.eq_ignore_ascii_case("tcp")
                    && !s.eq_ignore_ascii_case("udp")
                    && !s.eq_ignore_ascii_case("tcp+udp")
            })
            .unwrap_or("tunnel")
            .to_string();
        let addr = host_addr.or(port_map).unwrap_or_default();
        entries.push(PortwarpTunnelEntry {
            name,
            protocol: proto.to_string(),
            address: addr,
            status: status.to_string(),
        });
    }
    entries
}

fn find_portwarp_login_pid() -> Option<u32> {
    let script = "$p = Get-CimInstance Win32_Process -Filter \"Name='pwrp.exe'\" | Where-Object { $_.CommandLine -match '\\blogin\\b' } | Select-Object -First 1; if ($p) { $p.ProcessId }";
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .ok()
}

fn probe_portwarp(pw_dir: &Path) -> PortwarpStatus {
    let Some(exe) = find_portwarp_exe(pw_dir) else {
        return PortwarpStatus {
            installed: false,
            logged_in: false,
            running: false,
            tunnels: Vec::new(),
            login_url: None,
            login_code: None,
        };
    };
    let status_txt = new_hidden_command(&exe.to_string_lossy())
        .arg("status")
        .output()
        .ok()
        .map(|o| {
            format!(
                "{}\n{}",
                String::from_utf8_lossy(&o.stdout),
                String::from_utf8_lossy(&o.stderr)
            )
        })
        .unwrap_or_default();
    let clean_status = strip_ansi(&status_txt).to_ascii_lowercase();
    let logged_in = !clean_status.is_empty()
        && !clean_status.contains("not logged in")
        && !clean_status.contains("run: pwrp login");

    let (login_url, login_code) = if !logged_in && find_portwarp_login_pid().is_some() {
        let llog = fs::read_to_string(pw_dir.join("login.log")).unwrap_or_default();
        let lerr = fs::read_to_string(pw_dir.join("login.err")).unwrap_or_default();
        parse_portwarp_login_details(&format!("{llog}\n{lerr}"))
    } else {
        (None, None)
    };

    if !logged_in {
        return PortwarpStatus {
            installed: true,
            logged_in: false,
            running: false,
            tunnels: Vec::new(),
            login_url,
            login_code,
        };
    }

    let ps_txt = new_hidden_command(&exe.to_string_lossy())
        .args(["ps", "--once"])
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let ps_clean = strip_ansi(&ps_txt).to_ascii_lowercase();
    let running = !ps_clean.trim().is_empty()
        && !ps_clean.contains("no running")
        && !ps_clean.contains("no tunnels")
        && !ps_clean.contains("no active")
        && (ps_clean.contains("online")
            || ps_clean.contains("running")
            || ps_clean.contains("connected")
            || ps_clean.contains(".pwrp."));

    let tunnels_txt = new_hidden_command(&exe.to_string_lossy())
        .arg("tunnels")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let tunnels = parse_portwarp_tunnels(&tunnels_txt);

    PortwarpStatus {
        installed: true,
        logged_in: true,
        running,
        tunnels,
        login_url: None,
        login_code: None,
    }
}

fn parse_pinggy_tcp_address(raw: &str) -> Option<String> {
    let clean = strip_ansi(raw);
    let mut found = None;
    for chunk in clean.split("tcp://").skip(1) {
        let addr: String = chunk
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':'))
            .collect();
        if let Some((host, port)) = addr.rsplit_once(':') {
            if !host.is_empty() && port.parse::<u16>().is_ok() {
                found = Some(addr);
            }
        }
    }
    found
}

fn find_pinggy_pid() -> Option<u32> {
    let script = "$p = Get-CimInstance Win32_Process -Filter \"Name='ssh.exe'\" | Where-Object { $_.CommandLine -match 'pinggy\\.io' } | Select-Object -First 1; if ($p) { $p.ProcessId }";
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .ok()
}

fn pinggy_work_dir(default_servers_root: &Path) -> PathBuf {
    default_servers_root
        .parent()
        .unwrap_or(default_servers_root)
        .join("pinggy")
}

fn probe_pinggy(pinggy_dir: &Path) -> PinggyTunnelStatus {
    let pid = find_pinggy_pid();
    if pid.is_none() {
        return PinggyTunnelStatus {
            running: false,
            pid: None,
            address: None,
        };
    }
    let log = fs::read_to_string(pinggy_dir.join("pinggy_live.log")).unwrap_or_default();
    let err = fs::read_to_string(pinggy_dir.join("pinggy_live.err")).unwrap_or_default();
    let combined = format!("{log}\n{err}");
    let address = parse_pinggy_tcp_address(&combined);
    PinggyTunnelStatus {
        running: true,
        pid,
        address,
    }
}

fn stop_pinggy_processes() -> Result<bool, String> {
    let script = "$procs = Get-CimInstance Win32_Process -Filter \"Name='ssh.exe'\" | Where-Object { $_.CommandLine -match 'pinggy\\.io' }; $cnt = 0; foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $cnt++ }; $cnt";
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", script])
        .output()
        .map_err(|e| format!("ไม่สามารถหยุด Pinggy ได้: {e}"))?;
    let count = String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .unwrap_or(0);
    Ok(count > 0)
}

fn start_pinggy_detached(pinggy_dir: &Path, java_port: u16) -> Result<PinggyTunnelStatus, String> {
    fs::create_dir_all(pinggy_dir).map_err(|e| format!("ไม่สามารถสร้างโฟลเดอร์ pinggy ได้: {e}"))?;
    if let Some(pid) = find_pinggy_pid() {
        let existing = probe_pinggy(pinggy_dir);
        if existing.address.is_some() {
            return Ok(PinggyTunnelStatus {
                running: true,
                pid: Some(pid),
                address: existing.address,
            });
        }
        let _ = stop_pinggy_processes();
        std::thread::sleep(Duration::from_millis(300));
    }

    let askpass = pinggy_dir.join("pinggy_empty_pass.cmd");
    let log_path = pinggy_dir.join("pinggy_live.log");
    let err_path = pinggy_dir.join("pinggy_live.err");
    let ps1_path = pinggy_dir.join("run_pinggy_tunnel.ps1");

    let _ = fs::remove_file(&log_path);
    let _ = fs::remove_file(&err_path);
    fs::write(&askpass, "@echo off\r\n")
        .map_err(|e| format!("ไม่สามารถสร้างไฟล์ช่วยเชื่อมต่อ Pinggy ได้: {e}"))?;

    let esc = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let script_body = format!(
        "$env:SSH_ASKPASS = '{askpass}'\r\n\
$env:SSH_ASKPASS_REQUIRE = 'force'\r\n\
$env:DISPLAY = 'dummy:0'\r\n\
$p = Start-Process -FilePath 'C:\\WINDOWS\\System32\\OpenSSH\\ssh.exe' -ArgumentList '-tt','-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=NUL','-o','ServerAliveInterval=20','-o','ServerAliveCountMax=3','-o','ConnectTimeout=10','-p','443','-R0:127.0.0.1:{java_port}','tcp@free.pinggy.io' -RedirectStandardOutput '{log}' -RedirectStandardError '{err}' -NoNewWindow -PassThru\r\n\
$p.WaitForExit()\r\n",
        askpass = esc(&askpass),
        log = esc(&log_path),
        err = esc(&err_path),
    );
    fs::write(&ps1_path, script_body).map_err(|e| format!("ไม่สามารถสร้างสคริปต์ Pinggy ได้: {e}"))?;

    let launch_cmd = format!(
        "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{{ ShowWindow = [uint16]0 }}; $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{{ CommandLine = 'powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"{ps1}\"'; CurrentDirectory = '{dir}'; ProcessStartupInformation = $si }}; $res.ReturnValue",
        ps1 = esc(&ps1_path),
        dir = esc(pinggy_dir),
    );
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", &launch_cmd])
        .output()
        .map_err(|e| format!("ไม่สามารถเริ่ม Pinggy ได้: {e}"))?;
    let rv = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if rv != "0" {
        return Err(format!("เริ่มโปรเซส Pinggy ไม่สำเร็จ (code={rv})"));
    }

    let deadline = std::time::Instant::now() + Duration::from_secs(16);
    while std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(600));
        let log = fs::read_to_string(&log_path).unwrap_or_default();
        let err = fs::read_to_string(&err_path).unwrap_or_default();
        let combined = format!("{log}\n{err}");
        if let Some(addr) = parse_pinggy_tcp_address(&combined) {
            return Ok(PinggyTunnelStatus {
                running: true,
                pid: find_pinggy_pid(),
                address: Some(addr),
            });
        }
    }

    Ok(probe_pinggy(pinggy_dir))
}

pub(crate) fn find_geyser_standalone_pid(jar_path: &Path) -> Option<u32> {
    let needle = jar_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$p = Get-CimInstance Win32_Process | Where-Object {{ $_.Name -eq 'java.exe' -and $_.CommandLine -like '*{needle}*' }} | Select-Object -First 1; if ($p) {{ $p.ProcessId }}"
    );
    let out = new_hidden_command("powershell")
        .args(["-NoProfile", "-Command", &script])
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u32>()
        .ok()
}

pub(crate) fn read_geyser_signaling_mode(config_path: &Path) -> Option<String> {
    let content = fs::read_to_string(config_path).ok()?;
    let mut in_signaling = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if trimmed == "signaling:" {
            in_signaling = true;
            continue;
        }
        if in_signaling {
            if !line.starts_with("    ")
                && !line.starts_with('\t')
                && !line.starts_with("  mode:")
                && !line.starts_with("  ")
            {
                in_signaling = false;
            }
            if let Some(rest) = trimmed.strip_prefix("mode:") {
                let val = rest.trim().trim_matches(['\'', '"']);
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

pub(crate) fn start_geyser_standalone_for_dir(
    working_dir: &Path,
    java_path: &str,
) -> Result<Option<u32>, String> {
    let geyser_dir = working_dir.join("geyser-standalone");
    let jar_path = geyser_dir.join("Geyser-Standalone.jar");
    if !jar_path.is_file() {
        return Ok(None);
    }
    if let Some(existing_pid) = find_geyser_standalone_pid(&jar_path) {
        return Ok(Some(existing_pid));
    }
    let java_exe = if Path::new(java_path).is_file() {
        java_path
    } else {
        "java"
    };
    let log_path = geyser_dir.join("geyser.log");
    let log_file =
        fs::File::create(&log_path).map_err(|e| format!("ไม่สามารถสร้างไฟล์ geyser.log ได้: {e}"))?;
    let err_file = log_file
        .try_clone()
        .map_err(|e| format!("ไม่สามารถผูก stderr ของ Geyser ได้: {e}"))?;
    let child = new_hidden_command(java_exe)
        .current_dir(&geyser_dir)
        .args([
            "-Xms256M",
            "-Xmx512M",
            "-XX:+UseZGC",
            "-XX:+ZGenerational",
            "-XX:+DisableExplicitGC",
            "-XX:+AlwaysPreTouch",
            "-jar",
            &jar_path.to_string_lossy(),
            "--nogui",
        ])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::from(log_file))
        .stderr(std::process::Stdio::from(err_file))
        .spawn()
        .map_err(|e| format!("ไม่สามารถเริ่ม Geyser-Standalone ได้: {e}"))?;
    Ok(Some(child.id()))
}

pub(crate) fn stop_geyser_standalone_for_dir(working_dir: &Path) -> Result<bool, String> {
    let jar_path = working_dir
        .join("geyser-standalone")
        .join("Geyser-Standalone.jar");
    if !jar_path.is_file() {
        return Ok(false);
    }
    let Some(pid) = find_geyser_standalone_pid(&jar_path) else {
        return Ok(false);
    };
    let out = new_hidden_command("taskkill")
        .args(["/PID", &pid.to_string(), "/F"])
        .output()
        .map_err(|e| format!("ไม่สามารถหยุด Geyser-Standalone ได้: {e}"))?;
    Ok(out.status.success())
}

fn detect_lan_ipv4_addresses() -> Vec<String> {
    let mut ips = Vec::new();
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if !ip.starts_with("127.") && !ip.starts_with("169.254.") {
                    ips.push(ip);
                }
            }
        }
    }
    ips
}

#[tauri::command]
pub async fn get_mobile_crossplay_info(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<MobileCrossplayInfo, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let bedrock_port: u16 = 19132;
    let pinggy_dir = pinggy_work_dir(&state.default_servers_root);
    let e4_dir = e4mc_work_dir(&state.default_servers_root);
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let pw_dir = portwarp_work_dir(&state.default_servers_root);
    let info = tauri::async_runtime::spawn_blocking(move || -> MobileCrossplayInfo {
        let props = read_server_properties(Path::new(&rec.working_dir), rec.port).ok();
        let whitelist_enabled = props.as_ref().map(|p| p.white_list).unwrap_or(false);
        let mods = scan_instance_mods(Path::new(&rec.mods_dir)).unwrap_or_default();
        let has_mod = |needle: &str| {
            mods.iter().any(|m| {
                m.enabled
                    && (m.mod_id.to_ascii_lowercase().contains(needle)
                        || m.file_name.to_ascii_lowercase().contains(needle))
            })
        };
        let fabric_api_installed = has_mod("fabric-api") || has_mod("fabric_api");
        let geyser_installed = has_mod("geyser");
        let floodgate_installed = has_mod("floodgate");
        let geyser_dir = Path::new(&rec.working_dir).join("geyser-standalone");
        let geyser_jar = geyser_dir.join("Geyser-Standalone.jar");
        let geyser_standalone_installed = geyser_jar.is_file();
        let geyser_standalone_pid = if geyser_standalone_installed {
            find_geyser_standalone_pid(&geyser_jar)
        } else {
            None
        };
        let geyser_standalone_running = geyser_standalone_pid.is_some();
        let geyser_config_path_buf = if geyser_standalone_installed {
            geyser_dir.join("config.yml")
        } else {
            Path::new(&rec.config_dir)
                .join("Geyser-Fabric")
                .join("config.yml")
        };
        let geyser_signaling_mode = read_geyser_signaling_mode(&geyser_config_path_buf);
        let ready_for_mobile = (fabric_api_installed && geyser_installed && floodgate_installed)
            || (geyser_standalone_installed && floodgate_installed);
        let (_, _, tailscale_ip) = probe_tailscale();
        let (playit_installed, playit_running, playit_java_address, playit_bedrock_host) =
            probe_playit(rec.port, bedrock_port);
        let pinggy_status = probe_pinggy(&pinggy_dir);
        let e4mc_status = probe_e4mc(&e4_dir);
        let gate_status = probe_minekube_gate(&gate_dir);
        let portwarp_status = probe_portwarp(&pw_dir);
        let lan_ips = detect_lan_ipv4_addresses();
        let firewall_command = format!(
            "New-NetFirewallRule -DisplayName \"GeyserMC Bedrock UDP\" -Direction Inbound -Protocol UDP -LocalPort {bedrock_port} -Action Allow; New-NetFirewallRule -DisplayName \"GeyserMC Bedrock TCP\" -Direction Inbound -Protocol TCP -LocalPort {bedrock_port} -Action Allow"
        );
        let notes = vec![
            "โหมด Geyser-Standalone (NetherNet) ใช้ร่วมกับ ViaFabric/ViaVersion เพื่อรองรับ Minecraft มือถือเวอร์ชันใหม่บน Java 1.21.11".to_string(),
            "ในไฟล์ config.yml ของ Geyser ให้ตั้ง java.auth-type: floodgate และ signaling.mode: hybrid เพื่อรองรับ LAN, Tailscale และ playit.gg พร้อมกัน".to_string(),
            "หากเปิด white-list=true ให้เพิ่มชื่อผู้เล่นมือถือด้วยคำสั่ง fwhitelist add <XboxGamertag> ใน Console".to_string(),
            "แอปจะไม่แก้ Windows Firewall หรือแสดง Token/Secret ของ playit.gg บนหน้าจอ".to_string(),
        ];
        MobileCrossplayInfo {
            instance_id: rec.id,
            instance_name: rec.name,
            minecraft_version: rec.minecraft_version,
            java_port: rec.port,
            bedrock_port,
            whitelist_enabled,
            lan_ips,
            tailscale_ip,
            fabric_api_installed,
            geyser_installed,
            floodgate_installed,
            geyser_standalone_installed,
            geyser_standalone_running,
            geyser_standalone_pid,
            geyser_standalone_dir: geyser_standalone_installed
                .then(|| geyser_dir.to_string_lossy().to_string()),
            geyser_signaling_mode,
            playit_installed,
            playit_running,
            playit_java_address,
            playit_bedrock_host,
            pinggy_running: pinggy_status.running,
            pinggy_pid: pinggy_status.pid,
            pinggy_java_address: pinggy_status.address,
            e4mc_installed: e4mc_status.installed,
            e4mc_running: e4mc_status.running,
            e4mc_pid: e4mc_status.pid,
            e4mc_domain: e4mc_status.domain,
            minekube_installed: gate_status.installed,
            minekube_running: gate_status.running,
            minekube_pid: gate_status.pid,
            minekube_connect_enabled: gate_status.connect_enabled,
            minekube_endpoint: gate_status.endpoint,
            minekube_domain_locked: gate_status.domain_locked,
            minekube_java_address: gate_status.java_address,
            minekube_bedrock_address: gate_status.bedrock_address,
            portwarp_installed: portwarp_status.installed,
            portwarp_logged_in: portwarp_status.logged_in,
            portwarp_running: portwarp_status.running,
            portwarp_tunnels: portwarp_status.tunnels,
            portwarp_login_url: portwarp_status.login_url,
            portwarp_login_code: portwarp_status.login_code,
            ready_for_mobile,
            geyser_config_path: geyser_config_path_buf.to_string_lossy().to_string(),
            firewall_command,
            notes,
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(info)
}

#[tauri::command]
pub async fn start_geyser_standalone(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<Option<u32>, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let wd = PathBuf::from(&rec.working_dir);
    let jp = rec.java_path.clone();
    let pid =
        tauri::async_runtime::spawn_blocking(move || start_geyser_standalone_for_dir(&wd, &jp))
            .await
            .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mobile",
            Some(&instance_id),
            &format!("Started Geyser-Standalone (PID {pid:?})"),
        );
    }
    Ok(pid)
}

#[tauri::command]
pub async fn stop_geyser_standalone(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let wd = PathBuf::from(&rec.working_dir);
    let stopped = tauri::async_runtime::spawn_blocking(move || stop_geyser_standalone_for_dir(&wd))
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mobile",
            Some(&instance_id),
            &format!("Stopped Geyser-Standalone (stopped={stopped})"),
        );
    }
    Ok(stopped)
}

#[tauri::command]
pub async fn start_pinggy_tunnel(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<PinggyTunnelStatus, String> {
    let java_port = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
            .port
    };
    let pinggy_dir = pinggy_work_dir(&state.default_servers_root);
    let status =
        tauri::async_runtime::spawn_blocking(move || start_pinggy_detached(&pinggy_dir, java_port))
            .await
            .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mobile",
            Some(&instance_id),
            &format!("Started Pinggy Java tunnel ({:?})", status.address),
        );
    }
    Ok(status)
}

#[tauri::command]
pub async fn stop_pinggy_tunnel(state: State<'_, AppState>) -> Result<bool, String> {
    let stopped = tauri::async_runtime::spawn_blocking(stop_pinggy_processes)
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!("Stopped Pinggy Java tunnel (stopped={stopped})"),
        );
    }
    Ok(stopped)
}

#[tauri::command]
pub async fn start_e4mcbiat(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<E4mcStatus, String> {
    let (java_path, target_port) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        (rec.java_path, rec.port)
    };
    let e4_dir = e4mc_work_dir(&state.default_servers_root);
    let st = tauri::async_runtime::spawn_blocking(move || {
        start_e4mc_for_dir(&e4_dir, &java_path, target_port)
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mobile",
            Some(&instance_id),
            &format!("Started e4mcbiat (domain={:?})", st.domain),
        );
    }
    Ok(st)
}

#[tauri::command]
pub async fn stop_e4mcbiat(state: State<'_, AppState>) -> Result<bool, String> {
    let stopped = tauri::async_runtime::spawn_blocking(stop_e4mc_for_dir)
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!("Stopped e4mcbiat (stopped={stopped})"),
        );
    }
    Ok(stopped)
}

#[tauri::command]
pub async fn set_server_whitelist_enabled(
    instance_id: String,
    enabled: bool,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    if !state.process_manager.is_running(&instance_id) {
        crate::require_stopped(&state, &instance_id)?;
    }
    let (wd, backup_dir, port) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        (
            PathBuf::from(rec.working_dir),
            PathBuf::from(rec.backup_dir),
            rec.port,
        )
    };
    let mut cfg = read_server_properties(&wd, port).map_err(|e| e.to_string())?;
    cfg.white_list = enabled;
    cfg.enforce_whitelist = enabled;
    write_server_properties_safely(&wd, &backup_dir, &cfg).map_err(|e| e.to_string())?;
    if state.process_manager.is_running(&instance_id) {
        let cmd = if enabled {
            "whitelist on"
        } else {
            "whitelist off"
        };
        let _ = state.process_manager.send_command(&instance_id, cmd);
    }
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "security",
            Some(&instance_id),
            &format!("Set server whitelist enabled={enabled}"),
        );
    }
    Ok(enabled)
}

#[tauri::command]
pub async fn set_minekube_connect_name(
    name: String,
    state: State<'_, AppState>,
) -> Result<MinekubeGateStatus, String> {
    let clean = name.trim().to_string();
    if clean.len() < 3
        || clean.len() > 40
        || !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("ชื่อโดเมนต้องยาว 3–40 ตัวอักษร และใช้ได้เฉพาะ a-z, A-Z, 0-9 หรือ -".to_string());
    }
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let status =
        tauri::async_runtime::spawn_blocking(move || -> Result<MinekubeGateStatus, String> {
            let cfg_path = gate_dir.join("config.yml");
            if !cfg_path.is_file() {
                return Err("ยังไม่พบไฟล์ตั้งค่า minekube-gate/config.yml".to_string());
            }
            let raw = fs::read_to_string(&cfg_path)
                .map_err(|e| format!("ไม่สามารถอ่าน config.yml ของ Gate ได้: {e}"))?;
            let updated = update_gate_connect_name_yaml(&raw, &clean);
            fs::write(&cfg_path, updated)
                .map_err(|e| format!("ไม่สามารถบันทึก config.yml ของ Gate ได้: {e}"))?;
            if find_gate_pid().is_some() {
                let _ = stop_gate_for_dir(&gate_dir);
                std::thread::sleep(Duration::from_millis(500));
                start_gate_for_dir(&gate_dir)?;
                std::thread::sleep(Duration::from_millis(1200));
            }
            Ok(probe_minekube_gate(&gate_dir))
        })
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!(
                "Locked Minekube Connect domain name to {:?}",
                status.endpoint
            ),
        );
    }
    Ok(status)
}

#[tauri::command]
pub async fn start_minekube_gate(state: State<'_, AppState>) -> Result<MinekubeGateStatus, String> {
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let status =
        tauri::async_runtime::spawn_blocking(move || -> Result<MinekubeGateStatus, String> {
            start_gate_for_dir(&gate_dir)?;
            let deadline = std::time::Instant::now() + Duration::from_secs(10);
            while std::time::Instant::now() < deadline {
                let st = probe_minekube_gate(&gate_dir);
                if !st.connect_enabled || st.java_address.is_some() {
                    return Ok(st);
                }
                std::thread::sleep(Duration::from_millis(500));
            }
            Ok(probe_minekube_gate(&gate_dir))
        })
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!(
                "Started Minekube Gate (running={}, endpoint={:?})",
                status.running, status.endpoint
            ),
        );
    }
    Ok(status)
}

#[tauri::command]
pub async fn stop_minekube_gate(state: State<'_, AppState>) -> Result<bool, String> {
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let stopped = tauri::async_runtime::spawn_blocking(move || stop_gate_for_dir(&gate_dir))
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!("Stopped Minekube Gate (stopped={stopped})"),
        );
    }
    Ok(stopped)
}

#[tauri::command]
pub async fn set_minekube_connect_enabled(
    enabled: bool,
    state: State<'_, AppState>,
) -> Result<MinekubeGateStatus, String> {
    let gate_dir = gate_work_dir(&state.default_servers_root);
    let status =
        tauri::async_runtime::spawn_blocking(move || -> Result<MinekubeGateStatus, String> {
            let cfg_path = gate_dir.join("config.yml");
            if !cfg_path.is_file() {
                return Err("ยังไม่พบไฟล์ตั้งค่า minekube-gate/config.yml".to_string());
            }
            let raw = fs::read_to_string(&cfg_path)
                .map_err(|e| format!("ไม่สามารถอ่าน config.yml ของ Gate ได้: {e}"))?;
            let updated = update_gate_connect_yaml(&raw, enabled);
            fs::write(&cfg_path, updated)
                .map_err(|e| format!("ไม่สามารถบันทึก config.yml ของ Gate ได้: {e}"))?;
            if find_gate_pid().is_some() {
                let _ = stop_gate_for_dir(&gate_dir);
                std::thread::sleep(Duration::from_millis(500));
                start_gate_for_dir(&gate_dir)?;
            } else if enabled {
                start_gate_for_dir(&gate_dir)?;
            }
            if enabled {
                let deadline = std::time::Instant::now() + Duration::from_secs(12);
                while std::time::Instant::now() < deadline {
                    let st = probe_minekube_gate(&gate_dir);
                    if st.java_address.is_some() {
                        return Ok(st);
                    }
                    std::thread::sleep(Duration::from_millis(500));
                }
            }
            Ok(probe_minekube_gate(&gate_dir))
        })
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            &format!(
                "Set Minekube Connect enabled={enabled} (endpoint={:?})",
                status.endpoint
            ),
        );
    }
    Ok(status)
}

#[tauri::command]
pub async fn start_portwarp_login(state: State<'_, AppState>) -> Result<PortwarpStatus, String> {
    let pw_dir = portwarp_work_dir(&state.default_servers_root);
    let status = tauri::async_runtime::spawn_blocking(move || -> Result<PortwarpStatus, String> {
        let Some(exe) = find_portwarp_exe(&pw_dir) else {
            return Err("ยังไม่พบไฟล์ pwrp.exe ของ Portwarp".to_string());
        };
        if find_portwarp_login_pid().is_none() {
            let _ = fs::create_dir_all(&pw_dir);
            let log_path = pw_dir.join("login.log");
            let err_path = pw_dir.join("login.err");
            let _ = fs::remove_file(&log_path);
            let _ = fs::remove_file(&err_path);
            let log_file = fs::File::create(&log_path)
                .map_err(|e| format!("ไม่สามารถสร้าง login.log ได้: {e}"))?;
            let err_file = fs::File::create(&err_path)
                .map_err(|e| format!("ไม่สามารถสร้าง login.err ได้: {e}"))?;
            new_hidden_command(&exe.to_string_lossy())
                .current_dir(&pw_dir)
                .arg("login")
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::from(log_file))
                .stderr(std::process::Stdio::from(err_file))
                .spawn()
                .map_err(|e| format!("ไม่สามารถเริ่มคำสั่ง pwrp login ได้: {e}"))?;
        }
        let deadline = std::time::Instant::now() + Duration::from_secs(8);
        while std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(500));
            let st = probe_portwarp(&pw_dir);
            if st.logged_in || st.login_url.is_some() || st.login_code.is_some() {
                return Ok(st);
            }
        }
        Ok(probe_portwarp(&pw_dir))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(status)
}

#[tauri::command]
pub async fn start_portwarp_tunnels(state: State<'_, AppState>) -> Result<PortwarpStatus, String> {
    let pw_dir = portwarp_work_dir(&state.default_servers_root);
    let status = tauri::async_runtime::spawn_blocking(move || -> Result<PortwarpStatus, String> {
        let Some(exe) = find_portwarp_exe(&pw_dir) else {
            return Err("ยังไม่พบไฟล์ pwrp.exe ของ Portwarp".to_string());
        };
        let out = new_hidden_command(&exe.to_string_lossy())
            .current_dir(&pw_dir)
            .args(["connect", "--all", "--detach"])
            .output()
            .map_err(|e| format!("ไม่สามารถเปิด Tunnel Portwarp ได้: {e}"))?;
        if !out.status.success() {
            let msg = format!(
                "{} {}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            return Err(format!(
                "เปิด Portwarp ไม่สำเร็จ: {}",
                redact_secrets(msg.trim())
            ));
        }
        std::thread::sleep(Duration::from_millis(1000));
        Ok(probe_portwarp(&pw_dir))
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event(
            "info",
            "mobile",
            "Started Portwarp tunnels (--all --detach)",
        );
    }
    Ok(status)
}

#[tauri::command]
pub async fn stop_portwarp_tunnels(state: State<'_, AppState>) -> Result<PortwarpStatus, String> {
    let pw_dir = portwarp_work_dir(&state.default_servers_root);
    let status = tauri::async_runtime::spawn_blocking(move || -> Result<PortwarpStatus, String> {
        let Some(exe) = find_portwarp_exe(&pw_dir) else {
            return Err("ยังไม่พบไฟล์ pwrp.exe ของ Portwarp".to_string());
        };
        let _ = new_hidden_command(&exe.to_string_lossy())
            .current_dir(&pw_dir)
            .arg("stop")
            .output()
            .map_err(|e| format!("ไม่สามารถหยุด Portwarp ได้: {e}"))?;
        Ok(probe_portwarp(&pw_dir))
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_event("info", "mobile", "Stopped Portwarp tunnels");
    }
    Ok(status)
}

#[tauri::command]
pub async fn enable_mobile_crossplay(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    crate::require_stopped(&state, &instance_id)?;
    let (mods_dir, mc_ver) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        if rec.engine.eq_ignore_ascii_case("horizon") {
            return Err("ไม่อนุญาตให้ติดตั้ง Geyser/Floodgate ลงใน Horizon Solo".to_string());
        }
        (PathBuf::from(rec.mods_dir), rec.minecraft_version)
    };

    let installed = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<String>, String> {
        let mut results = Vec::new();
        for slug in ["fabric-api", "geyser", "floodgate"] {
            let (path, version, sha256) = install_modrinth_fabric_mod(&mods_dir, slug, &mc_ver)
                .map_err(|e| format!("ติดตั้ง {slug} ไม่สำเร็จ: {e}"))?;
            let fname = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(slug)
                .to_string();
            results.push(format!(
                "{fname} (v{version}, sha256={}...)",
                &sha256[..12.min(sha256.len())]
            ));
        }
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "mobile",
            Some(&instance_id),
            &format!(
                "Installed Bedrock mobile crossplay mods: {}",
                installed.join(", ")
            ),
        );
    }
    Ok(installed)
}

#[tauri::command]
pub fn open_folder_in_explorer(path: String) -> Result<(), String> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err("ไม่พบโฟลเดอร์ที่ระบุ".to_string());
    }
    let allowed_roots: Vec<PathBuf> = ["APPDATA", "LOCALAPPDATA", "USERPROFILE"]
        .into_iter()
        .filter_map(|k| std::env::var(k).ok().map(PathBuf::from))
        .collect();
    if !allowed_roots.iter().any(|root| target.starts_with(root)) {
        return Err("ไม่อนุญาตให้เปิดโฟลเดอร์นอกพื้นที่ผู้ใช้".to_string());
    }
    Command::new("explorer.exe")
        .arg(target)
        .spawn()
        .map_err(|e| format!("เปิด File Explorer ไม่สำเร็จ: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_playit_java_and_bedrock_tunnels() {
        let sample = "\x1b[32m│● example-java.tun.ply.gg => 127.0.0.1:25565\x1b[0m\n│● example-bedrock.tun.ply.gg:12722 => 127.0.0.1:19132\n";
        let (java, bedrock) = parse_playit_tunnels(sample, 25565, 19132);
        assert_eq!(java.as_deref(), Some("example-java.tun.ply.gg"));
        assert_eq!(bedrock.as_deref(), Some("example-bedrock.tun.ply.gg"));
    }

    #[test]
    fn parses_pinggy_tcp_address() {
        let sample = "\x1b[32mYour tunnel will expire in 60 minutes.\x1b[0m\ntcp://elqqz-115-84-115-111.run.pinggy-free.link:36257\n";
        assert_eq!(
            parse_pinggy_tcp_address(sample).as_deref(),
            Some("elqqz-115-84-115-111.run.pinggy-free.link:36257")
        );
    }

    #[test]
    fn reads_geyser_signaling_mode_safely() {
        let tmp = std::env::temp_dir().join(format!("msm_geyser_cfg_{}.yml", Uuid::new_v4()));
        let yaml =
            "bedrock:\n  signaling:\n    mode: hybrid\n    nxs:\n      token: file:nxs-token.txt\n";
        let _ = fs::write(&tmp, yaml);
        assert_eq!(read_geyser_signaling_mode(&tmp).as_deref(), Some("hybrid"));
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn parses_gate_connect_endpoint_and_toggle() {
        let log = r#"{"endpoint": "silver-loon-Fpn", "addr": "wss://watch-connect.minekube.net"}"#;
        assert_eq!(parse_gate_endpoint(log).as_deref(), Some("silver-loon-Fpn"));
        let cfg = "config:\n  bind: 0.0.0.0:25565\nconnect:\n  enabled: false\n  allowOfflineModePlayers: false\n";
        assert!(!parse_gate_connect_enabled(cfg));
        let updated = update_gate_connect_yaml(cfg, true);
        assert!(parse_gate_connect_enabled(&updated));
    }

    #[test]
    fn parses_portwarp_login_details() {
        let raw = "Open https://portwarp.com/device and enter code: AB12-CD34\n";
        let (url, code) = parse_portwarp_login_details(raw);
        assert_eq!(url.as_deref(), Some("https://portwarp.com/device"));
        assert_eq!(code.as_deref(), Some("AB12-CD34"));
    }

    #[test]
    fn parses_portwarp_unicode_table_tunnels() {
        let raw = "│   #   NAME          TYPE  PORTS           NODE        STATUS    LIVE           │\n│   1   Minecraft J…  TCP   25565 → 10781   Sao Paulo…  enabled   idle           │\n";
        let entries = parse_portwarp_tunnels(raw);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "Minecraft J…");
        assert_eq!(entries[0].protocol, "TCP");
        assert_eq!(entries[0].address, "25565 → 10781");
        assert_eq!(entries[0].status, "stopped");
    }

    #[test]
    fn parses_e4mc_domain_and_locks_gate_name() {
        let log = "Outdated Java!\nConnected, domain: example-room.ap.e4mc.link\n";
        assert_eq!(
            parse_e4mc_domain(log).as_deref(),
            Some("example-room.ap.e4mc.link")
        );
        let cfg = "config:\n  bind: 0.0.0.0:25565\nconnect:\n  enabled: true\n  name: old-name\n";
        let updated = update_gate_connect_name_yaml(cfg, "my-server-name");
        assert_eq!(
            parse_gate_configured_name(&updated).as_deref(),
            Some("my-server-name")
        );

        let tmp = std::env::temp_dir().join(format!("msm_e4mc_utf16_{}.log", std::process::id()));
        let mut utf16 = vec![0xFFu8, 0xFEu8];
        for unit in log.encode_utf16() {
            utf16.extend_from_slice(&unit.to_le_bytes());
        }
        let _ = fs::write(&tmp, utf16);
        assert_eq!(
            parse_e4mc_domain(&read_text_auto_encoding(&tmp)).as_deref(),
            Some("example-room.ap.e4mc.link")
        );
        let _ = fs::remove_file(&tmp);
    }
}
