use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use app_core::{
    collect_system_snapshot, detect_java_runtime, probe_java_executable, JavaRuntimeInfo,
    ServerLifecycleState, SystemSnapshot,
};
use database::{Database, DatabaseSummary, NewServerInstanceInput, ServerInstanceRecord};
use serde::{Deserialize, Serialize};
use server_core::eula::{read_eula_accepted, write_eula};
use server_core::logs::ConsoleLine;
use server_core::players::{read_ops, read_whitelist, OpEntry, WhitelistEntry};
use server_core::port_probe::is_port_available;
use server_core::process::{ManagedServerStatus, ServerProcessManager, StartServerConfig};
use server_core::properties::{
    read_server_properties, write_server_properties_safely, ServerPropertiesConfig,
};
use server_core::slp_ping::{ping_minecraft_server, ServerPingResult};
use server_core::validation::{
    slugify_instance_name, validate_instance_name, validate_minecraft_username, validate_port,
    validate_ram_budget,
};
use server_fabric::{
    download_fabric_server_jar, fetch_fabric_metadata as fetch_fabric_meta, FabricMetadataSummary,
};
use tauri::{Manager, State};
use uuid::Uuid;

mod catalog;
mod features;
mod installers;
mod listeners;

pub(crate) struct AppState {
    pub(crate) db: Mutex<Database>,
    pub(crate) launch_guard: Mutex<()>,
    pub(crate) process_manager: ServerProcessManager,
    pub(crate) portable_jdk_candidates: Vec<PathBuf>,
    pub(crate) default_servers_root: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppStatus {
    app_version: String,
    phase: String,
    performance_mode: String,
    database: DatabaseSummary,
    java: JavaRuntimeInfo,
    system: SystemSnapshot,
    online_server_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EventItem {
    id: i64,
    severity: String,
    category: String,
    instance_id: Option<String>,
    message: String,
    created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInstanceView {
    external: bool,
    port_owner_pid: Option<u32>,
    record: ServerInstanceRecord,
    runtime: ManagedServerStatus,
    eula_file_accepted: bool,
    jar_exists: bool,
    port_available: bool,
    backend_port: u16,
    reserved_ports: Vec<u16>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerDetailsView {
    instance: ServerInstanceView,
    properties: ServerPropertiesConfig,
    whitelist: Vec<WhitelistEntry>,
    ops: Vec<OpEntry>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateFabricServerRequest {
    name: String,
    minecraft_version: String,
    loader_version: String,
    installer_version: String,
    port: u16,
    ram_min_mb: u64,
    ram_max_mb: u64,
    motd: Option<String>,
    custom_parent_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateServerResponse {
    instance: ServerInstanceView,
    jar_size_bytes: u64,
    ram_warning: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateServerSettingsRequest {
    instance_id: String,
    ram_min_mb: u64,
    ram_max_mb: u64,
    properties: ServerPropertiesConfig,
}

fn lifecycle_label(state: ServerLifecycleState) -> &'static str {
    match state {
        ServerLifecycleState::Offline => "offline",
        ServerLifecycleState::Preparing => "preparing",
        ServerLifecycleState::Starting => "starting",
        ServerLifecycleState::Online => "online",
        ServerLifecycleState::Stopping => "stopping",
        ServerLifecycleState::Failed => "failed",
        ServerLifecycleState::Recovering => "recovering",
    }
}

fn build_instance_view(pm: &ServerProcessManager, rec: ServerInstanceRecord) -> ServerInstanceView {
    let mut runtime = pm.status(&rec.id);
    let working = Path::new(&rec.working_dir);
    let eula_file_accepted = read_eula_accepted(working);
    let jar_exists = working.join("server.jar").is_file();
    let backend_port = features::read_backend_server_port(working, rec.port);
    let port_available = is_port_available(backend_port);
    let listener = if !port_available
        && matches!(
            runtime.state,
            ServerLifecycleState::Offline | ServerLifecycleState::Failed
        ) {
        listeners::inspect(backend_port, working)
    } else {
        None
    };
    let external = listener.as_ref().is_some_and(|l| l.same_server);
    let port_owner_pid = listener.map(|l| l.pid);
    if external {
        let ready =
            ping_minecraft_server("127.0.0.1", backend_port, Duration::from_millis(550)).online;
        runtime.pid = port_owner_pid;
        runtime.state = if ready {
            ServerLifecycleState::Online
        } else {
            ServerLifecycleState::Recovering
        };
        runtime.readiness_detected = ready;
        runtime.last_error = None;
        runtime.last_exit_code = None;
    }
    let mut reserved_ports = vec![rec.port, backend_port];
    if rec.port != backend_port {
        if let Some(dir) = working.parent().and_then(Path::parent) {
            if let Ok(config) = fs::read_to_string(dir.join("minekube-gate/config.yml")) {
                for line in config.lines() {
                    if let Some(addr) = line.trim().strip_prefix("geyserListenAddr:") {
                        if let Some(port) = addr.split('#').next().and_then(|v| {
                            v.trim()
                                .trim_matches(['\'', '"'])
                                .rsplit(':')
                                .next()?
                                .parse::<u16>()
                                .ok()
                        }) {
                            reserved_ports.push(port);
                        }
                    }
                }
            }
        }
    }
    ServerInstanceView {
        external,
        port_owner_pid,
        record: rec,
        runtime,
        eula_file_accepted,
        jar_exists,
        port_available,
        backend_port,
        reserved_ports,
    }
}

fn check_port_assignment(
    db: &Database,
    pm: &ServerProcessManager,
    port: u16,
    except: Option<&str>,
) -> Result<(), String> {
    for rec in db.list_server_instances().map_err(|e| e.to_string())? {
        if Some(rec.id.as_str()) != except {
            let view = build_instance_view(pm, rec);
            if view.reserved_ports.contains(&port) {
                return Err(format!(
                    "พอร์ต {port} ถูกจองไว้สำหรับ {} กรุณาเลือกพอร์ตอื่น",
                    view.record.name
                ));
            }
        }
    }
    Ok(())
}

fn require_stopped(state: &AppState, id: &str) -> Result<(), String> {
    if state.process_manager.is_running(id) {
        return Err("กรุณาหยุดเซิร์ฟเวอร์ก่อนดำเนินการ".into());
    }
    let rec = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned")?
        .get_server_instance(id)
        .map_err(|e| e.to_string())?
        .ok_or("server not found")?;
    let root = Path::new(&rec.working_dir);
    let port = features::read_backend_server_port(root, rec.port);
    if !is_port_available(port) && listeners::inspect(port, root).is_some_and(|l| l.same_server) {
        return Err(format!(
            "{} เปิดอยู่ในโปรเซสเดิมที่พอร์ต {port} กรุณาหยุดจากช่องทางเดิมก่อน",
            rec.name
        ));
    }
    Ok(())
}

fn sync_runtime_status_to_db(state: &AppState, instance_id: &str) {
    let runtime = state.process_manager.status(instance_id);
    if let Ok(db) = state.db.lock() {
        let _ = db.update_server_instance_status(instance_id, lifecycle_label(runtime.state));
    }
}

#[tauri::command]
async fn get_app_status(state: State<'_, AppState>) -> Result<AppStatus, String> {
    let (database, performance_mode, ids) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let database = db.summary().map_err(|e| e.to_string())?;
        let raw_mode = db
            .get_setting("performance_mode")
            .map_err(|e| e.to_string())?
            .unwrap_or_else(|| "\"performance\"".to_string());
        let performance_mode =
            serde_json::from_str::<String>(&raw_mode).unwrap_or_else(|_| "performance".to_string());
        let ids = db.list_server_instances().unwrap_or_default();
        (database, performance_mode, ids)
    };
    let manager = state.process_manager.clone();
    let online_server_count = tauri::async_runtime::spawn_blocking(move || {
        ids.into_iter()
            .map(|rec| build_instance_view(&manager, rec))
            .filter(|v| v.runtime.state == ServerLifecycleState::Online)
            .count()
    })
    .await
    .map_err(|e| e.to_string())?;
    let java = detect_java_runtime(&state.portable_jdk_candidates);
    let system = collect_system_snapshot().map_err(|e| e.to_string())?;

    Ok(AppStatus {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        phase: "Full Suite · Fabric + ULI + Horizon Solo".to_string(),
        performance_mode,
        database,
        java,
        system,
        online_server_count,
    })
}

#[tauri::command]
fn set_performance_mode(mode: String, state: State<'_, AppState>) -> Result<String, String> {
    let allowed = match mode.as_str() {
        "performance" | "balanced" | "visual" => mode,
        _ => return Err("unsupported performance mode".to_string()),
    };
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let encoded = serde_json::to_string(&allowed).map_err(|e| e.to_string())?;
    db.set_setting("performance_mode", &encoded)
        .map_err(|e| e.to_string())?;
    db.record_event(
        "info",
        "settings",
        &format!("Performance mode set to {allowed}"),
    )
    .map_err(|e| e.to_string())?;
    Ok(allowed)
}

#[tauri::command]
fn get_recent_events(state: State<'_, AppState>) -> Result<Vec<EventItem>, String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let mut stmt = db
        .connection()
        .prepare("SELECT id, severity, category, instance_id, message, created_at FROM events ORDER BY id DESC LIMIT 40")
        .map_err(|e| e.to_string())?;
    let items = stmt
        .query_map([], |row| {
            Ok(EventItem {
                id: row.get(0)?,
                severity: row.get(1)?,
                category: row.get(2)?,
                instance_id: row.get(3)?,
                message: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(items)
}

#[tauri::command]
async fn fetch_fabric_metadata(minecraft_version: String) -> Result<FabricMetadataSummary, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_fabric_meta(&minecraft_version))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_server_instances(
    state: State<'_, AppState>,
) -> Result<Vec<ServerInstanceView>, String> {
    let records = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.list_server_instances().map_err(|e| e.to_string())?
    };
    let pm = state.process_manager.clone();
    let mut views = tauri::async_runtime::spawn_blocking(move || {
        records
            .into_iter()
            .map(|rec| build_instance_view(&pm, rec))
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())?;
    for view in &mut views {
        let live = lifecycle_label(view.runtime.state);
        if live != view.record.status {
            if let Ok(db) = state.db.lock() {
                let _ = db.update_server_instance_status(&view.record.id, live);
            }
        }
        view.record.status = live.to_string();
    }
    views.sort_by_key(|v| {
        (
            v.runtime.state != ServerLifecycleState::Online,
            v.record.port,
        )
    });
    Ok(views)
}

#[tauri::command]
fn get_server_details(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ServerDetailsView, String> {
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let working = Path::new(&rec.working_dir);
    let properties = read_server_properties(working, rec.port).map_err(|e| e.to_string())?;
    let whitelist = read_whitelist(working).map_err(|e| e.to_string())?;
    let ops = read_ops(working).map_err(|e| e.to_string())?;
    let instance = build_instance_view(&state.process_manager, rec);
    Ok(ServerDetailsView {
        instance,
        properties,
        whitelist,
        ops,
    })
}

#[tauri::command]
async fn create_fabric_server(
    request: CreateFabricServerRequest,
    state: State<'_, AppState>,
) -> Result<CreateServerResponse, String> {
    let name = validate_instance_name(&request.name).map_err(|e| e.to_string())?;
    let port = validate_port(request.port).map_err(|e| e.to_string())?;
    let sys = collect_system_snapshot().map_err(|e| e.to_string())?;
    let ram_warning = validate_ram_budget(
        request.ram_min_mb,
        request.ram_max_mb,
        sys.available_ram_mb,
        sys.total_ram_mb,
    )
    .map_err(|e| e.to_string())?;

    let java = detect_java_runtime(&state.portable_jdk_candidates);
    if !java.found || !java.meets_minecraft_1_21_11 {
        return Err(
            "Java 21 LTS or newer is required to create and run Fabric 1.21.11 servers".to_string(),
        );
    }
    let java_path = java.path.unwrap_or_else(|| "java".to_string());

    let parent_dir = match request.custom_parent_dir.as_deref().map(str::trim) {
        Some(p) if !p.is_empty() => PathBuf::from(p),
        _ => state.default_servers_root.clone(),
    };
    let slug = slugify_instance_name(&name);
    let short_id = Uuid::new_v4().simple().to_string()[..6].to_string();
    let working_dir = parent_dir.join(format!("{slug}-{short_id}"));
    let world_dir = working_dir.join("world");
    let mods_dir = working_dir.join("mods");
    let config_dir = working_dir.join("config");
    let logs_dir = working_dir.join("logs");
    let backup_dir = working_dir.join("backups");

    {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        if db.server_name_exists(&name).map_err(|e| e.to_string())? {
            return Err(format!(
                "ชื่อเซิร์ฟเวอร์ '{name}' มีอยู่ในระบบแล้ว กรุณาเปลี่ยนชื่ออื่น (เช่น '{name} 2')"
            ));
        }
        check_port_assignment(&db, &state.process_manager, port, None)?;
        if db.server_port_in_use(port).map_err(|e| e.to_string())? {
            let suggested_port = port.saturating_add(1);
            return Err(format!(
                "พอร์ต {port} ถูกใช้งานโดยเซิร์ฟเวอร์อื่นในระบบแล้ว กรุณาเปลี่ยนพอร์ต (เช่น {suggested_port})"
            ));
        }
        if db
            .world_dir_in_use(&world_dir.to_string_lossy())
            .map_err(|e| e.to_string())?
        {
            return Err("โฟลเดอร์โลกนี้ถูกใช้งานโดยเซิร์ฟเวอร์อื่นแล้ว".to_string());
        }
    }

    let wd_clone = working_dir.clone();
    let mc_ver = request.minecraft_version.trim().to_string();
    let loader_ver = request.loader_version.trim().to_string();
    let installer_ver = request.installer_version.trim().to_string();
    let (_jar_path, jar_size_bytes) = tauri::async_runtime::spawn_blocking(move || {
        download_fabric_server_jar(&wd_clone, &mc_ver, &loader_ver, &installer_ver)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    for d in [&mods_dir, &config_dir, &logs_dir, &backup_dir] {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }

    // Never auto-accept EULA on server creation.
    if let Err(e) = write_eula(&working_dir, false) {
        let _ = fs::remove_dir_all(&working_dir);
        return Err(e.to_string());
    }
    let props = ServerPropertiesConfig::safe_default(port, request.motd.as_deref());
    if let Err(e) = write_server_properties_safely(&working_dir, &backup_dir, &props) {
        let _ = fs::remove_dir_all(&working_dir);
        return Err(e.to_string());
    }

    let server_id = format!("srv-{}", Uuid::new_v4());
    let instance_id = format!("inst-{}", Uuid::new_v4());
    let world_id = format!("world-{}", Uuid::new_v4());
    let input = NewServerInstanceInput {
        server_id,
        instance_id: instance_id.clone(),
        world_id,
        name: name.clone(),
        engine: "fabric".to_string(),
        minecraft_version: request.minecraft_version.trim().to_string(),
        loader_version: Some(request.loader_version.trim().to_string()),
        description: request.motd.filter(|s| !s.trim().is_empty()),
        java_path,
        working_dir: working_dir.to_string_lossy().to_string(),
        world_dir: world_dir.to_string_lossy().to_string(),
        mods_dir: mods_dir.to_string_lossy().to_string(),
        config_dir: config_dir.to_string_lossy().to_string(),
        logs_dir: logs_dir.to_string_lossy().to_string(),
        backup_dir: backup_dir.to_string_lossy().to_string(),
        port,
        ram_min_mb: request.ram_min_mb,
        ram_max_mb: request.ram_max_mb,
    };

    let rec = {
        let mut db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        check_port_assignment(&db, &state.process_manager, port, None)?;
        let created = match db.create_server_instance(&input) {
            Ok(c) => c,
            Err(e) => {
                let _ = fs::remove_dir_all(&working_dir);
                let msg = e.to_string();
                if msg.contains("UNIQUE constraint failed: servers.name") {
                    return Err(format!("ชื่อเซิร์ฟเวอร์ '{name}' มีอยู่ในระบบแล้ว กรุณาเปลี่ยนชื่ออื่น"));
                }
                if msg.contains("UNIQUE constraint failed: server_instances.port") {
                    return Err(format!(
                        "พอร์ต {port} ถูกใช้งานโดยเซิร์ฟเวอร์อื่นในระบบแล้ว กรุณาเปลี่ยนพอร์ต"
                    ));
                }
                return Err(msg);
            }
        };
        let _ = db.record_instance_event(
            "info",
            "server",
            Some(&instance_id),
            &format!(
                "Created Fabric {} (loader {}) instance '{}' on port {} (EULA pending)",
                input.minecraft_version,
                request.loader_version.trim(),
                name,
                port
            ),
        );
        created
    };

    let instance = build_instance_view(&state.process_manager, rec);
    Ok(CreateServerResponse {
        instance,
        jar_size_bytes,
        ram_warning,
    })
}

#[tauri::command]
fn accept_server_eula(
    instance_id: String,
    accepted: bool,
    state: State<'_, AppState>,
) -> Result<ServerInstanceView, String> {
    let rec = {
        let mut db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        write_eula(Path::new(&rec.working_dir), accepted).map_err(|e| e.to_string())?;
        db.update_server_instance_eula(&instance_id, accepted)
            .map_err(|e| e.to_string())?;
        let _ = db.record_instance_event(
            "info",
            "eula",
            Some(&instance_id),
            &format!(
                "User explicitly set EULA acceptance to {accepted} for '{}'",
                rec.name
            ),
        );
        let _ = &mut *db;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    Ok(build_instance_view(&state.process_manager, rec))
}

#[tauri::command]
fn update_server_settings(
    request: UpdateServerSettingsRequest,
    state: State<'_, AppState>,
) -> Result<ServerDetailsView, String> {
    require_stopped(&state, &request.instance_id)?;
    let port = validate_port(request.properties.server_port).map_err(|e| e.to_string())?;
    let sys = collect_system_snapshot().map_err(|e| e.to_string())?;
    let _ = validate_ram_budget(
        request.ram_min_mb,
        request.ram_max_mb,
        sys.available_ram_mb,
        sys.total_ram_mb,
    )
    .map_err(|e| e.to_string())?;

    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let rec = db
            .get_server_instance(&request.instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?;
        let current = features::read_backend_server_port(Path::new(&rec.working_dir), rec.port);
        if current != rec.port && port != current {
            return Err("พอร์ตภายในเชื่อมอยู่กับ Gate กรุณาคงค่าเดิม".into());
        }
        if port != current && !is_port_available(port) {
            return Err(format!("พอร์ต {port} มีโปรแกรมอื่นใช้งานอยู่ กรุณาเลือกพอร์ตว่าง"));
        }
        check_port_assignment(&db, &state.process_manager, port, Some(&rec.id))?;
        let public_port = if current == rec.port { port } else { rec.port };
        write_server_properties_safely(
            Path::new(&rec.working_dir),
            Path::new(&rec.backup_dir),
            &request.properties,
        )
        .map_err(|e| e.to_string())?;
        db.update_server_instance_config(
            &request.instance_id,
            public_port,
            request.ram_min_mb,
            request.ram_max_mb,
            None,
        )
        .map_err(|e| e.to_string())?;
        let _ = db.record_instance_event(
            "info",
            "config",
            Some(&request.instance_id),
            &format!(
                "Updated server.properties & RAM ({}-{} MB, port {}) with backup",
                request.ram_min_mb, request.ram_max_mb, port
            ),
        );
        db.get_server_instance(&request.instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let working = Path::new(&rec.working_dir);
    let properties = read_server_properties(working, rec.port).map_err(|e| e.to_string())?;
    let whitelist = read_whitelist(working).map_err(|e| e.to_string())?;
    let ops = read_ops(working).map_err(|e| e.to_string())?;
    Ok(ServerDetailsView {
        instance: build_instance_view(&state.process_manager, rec),
        properties,
        whitelist,
        ops,
    })
}

fn prepare_start_config(
    state: &AppState,
    instance_id: &str,
) -> Result<(StartServerConfig, String, bool), String> {
    require_stopped(state, instance_id)?;
    let rec = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
    };
    let sys = collect_system_snapshot().map_err(|e| e.to_string())?;
    let _ = validate_ram_budget(
        rec.ram_min_mb,
        rec.ram_max_mb,
        sys.available_ram_mb,
        sys.total_ram_mb,
    )
    .map_err(|e| e.to_string())?;

    let rec_java = PathBuf::from(&rec.java_path);
    let java = if rec_java.is_file() {
        probe_java_executable(&rec_java, "instance_config")
            .filter(|j| j.meets_minecraft_1_21_11)
            .unwrap_or_else(|| detect_java_runtime(&state.portable_jdk_candidates))
    } else {
        detect_java_runtime(&state.portable_jdk_candidates)
    };
    if !java.found || !java.meets_minecraft_1_21_11 {
        return Err("Java 21 LTS or newer is required to start Fabric 1.21.11".to_string());
    }
    let java_path = java.path.unwrap_or_else(|| rec.java_path.clone());
    let working_dir = PathBuf::from(&rec.working_dir);
    let backend_port = features::read_backend_server_port(&working_dir, rec.port);
    let cfg = StartServerConfig {
        instance_id: rec.id.clone(),
        java_path: PathBuf::from(java_path),
        server_jar: working_dir.join("server.jar"),
        logs_dir: PathBuf::from(&rec.logs_dir),
        working_dir,
        port: backend_port,
        ram_min_mb: rec.ram_min_mb,
        ram_max_mb: rec.ram_max_mb,
        java_major: java.major_version.unwrap_or(0),
    };
    let use_gate = rec.port != backend_port;
    if use_gate
        && !features::gate_work_dir(&state.default_servers_root)
            .join("config.yml")
            .is_file()
    {
        return Err("ไม่พบไฟล์ตั้งค่า Gate สำหรับพอร์ตเข้าเล่น".into());
    }
    Ok((cfg, rec.name, use_gate))
}

#[tauri::command]
fn start_server(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ManagedServerStatus, String> {
    let _guard = state
        .launch_guard
        .try_lock()
        .map_err(|_| "กำลังเริ่มเซิร์ฟเวอร์หรือสลับโลก")?;
    let (cfg, name, use_gate) = prepare_start_config(&state, &instance_id)?;
    let wd = cfg.working_dir.clone();
    let jp = cfg.java_path.to_string_lossy().to_string();
    let status = state
        .process_manager
        .start(cfg)
        .map_err(|e| e.to_string())?;
    sync_runtime_status_to_db(&state, &instance_id);
    let gate_dir = features::gate_work_dir(&state.default_servers_root);
    let gate_note = match if use_gate {
        features::start_gate_for_dir(&gate_dir)
    } else {
        Ok(None)
    } {
        Ok(Some(gpid)) => format!(", Minekube Gate PID {gpid}"),
        Ok(None) => String::new(),
        Err(err) => format!(", Minekube Gate warning: {err}"),
    };
    let geyser_note = match features::start_geyser_standalone_for_dir(&wd, &jp) {
        Ok(Some(gpid)) => format!(", Geyser-Standalone PID {gpid}"),
        Ok(None) => String::new(),
        Err(err) => format!(", Geyser-Standalone warning: {err}"),
    };
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "lifecycle",
            Some(&instance_id),
            &format!(
                "Started server '{name}' (PID {:?}{gate_note}{geyser_note})",
                status.pid
            ),
        );
    }
    Ok(status)
}

#[tauri::command]
async fn stop_server(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ManagedServerStatus, String> {
    let (wd, use_gate) = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .map(|r| {
                let dir = PathBuf::from(r.working_dir);
                let gate = features::read_backend_server_port(&dir, r.port) != r.port;
                (dir, gate)
            })
            .ok_or("server instance not found")?
    };
    let pm = state.process_manager.clone();
    let id = instance_id.clone();
    let gate_dir = features::gate_work_dir(&state.default_servers_root);
    let status = tauri::async_runtime::spawn_blocking(move || {
        let res = pm.stop_graceful(&id, Duration::from_secs(25));
        if res.is_ok() {
            let _ = features::stop_geyser_standalone_for_dir(&wd);
            if use_gate {
                let _ = features::stop_gate_for_dir(&gate_dir);
            }
        }
        res
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    sync_runtime_status_to_db(&state, &instance_id);
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "lifecycle",
            Some(&instance_id),
            "Stopped server gracefully",
        );
    }
    Ok(status)
}

#[tauri::command]
fn force_stop_server(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ManagedServerStatus, String> {
    let status = state
        .process_manager
        .force_stop(&instance_id)
        .map_err(|e| e.to_string())?;
    if let Ok(db) = state.db.lock() {
        if let Ok(Some(rec)) = db.get_server_instance(&instance_id) {
            let _ = features::stop_geyser_standalone_for_dir(Path::new(&rec.working_dir));
            if features::read_backend_server_port(Path::new(&rec.working_dir), rec.port) != rec.port
            {
                let _ = features::stop_gate_for_dir(&features::gate_work_dir(
                    &state.default_servers_root,
                ));
            }
        }
    }
    sync_runtime_status_to_db(&state, &instance_id);
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "warn",
            "lifecycle",
            Some(&instance_id),
            "Force-stopped server by explicit user action",
        );
    }
    Ok(status)
}

#[tauri::command]
async fn restart_server(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ManagedServerStatus, String> {
    if state.process_manager.is_running(&instance_id) {
        let pm = state.process_manager.clone();
        let id = instance_id.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            pm.stop_graceful(&id, Duration::from_secs(25))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    }
    let _guard = state
        .launch_guard
        .try_lock()
        .map_err(|_| "กำลังเริ่มเซิร์ฟเวอร์หรือสลับโลก")?;
    let (cfg, name, use_gate) = prepare_start_config(&state, &instance_id)?;
    let wd = cfg.working_dir.clone();
    let jp = cfg.java_path.to_string_lossy().to_string();
    let status = state
        .process_manager
        .start(cfg)
        .map_err(|e| e.to_string())?;
    if use_gate {
        let _ = features::start_gate_for_dir(&features::gate_work_dir(&state.default_servers_root));
    }
    let _ = features::start_geyser_standalone_for_dir(&wd, &jp);
    sync_runtime_status_to_db(&state, &instance_id);
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "lifecycle",
            Some(&instance_id),
            &format!("Restarted server '{name}' (PID {:?})", status.pid),
        );
    }
    Ok(status)
}

#[tauri::command]
fn send_server_command(
    instance_id: String,
    command: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .process_manager
        .send_command(&instance_id, &command)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn external_log_tail(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<ConsoleLine>, String> {
    use server_core::logs::{classify_log_level, LogStream};
    use std::io::{Read, Seek, SeekFrom};
    let rec = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned")?
        .get_server_instance(&instance_id)
        .map_err(|e| e.to_string())?
        .ok_or("server not found")?;
    let root = Path::new(&rec.working_dir);
    if !listeners::inspect(features::read_backend_server_port(root, rec.port), root)
        .is_some_and(|l| l.same_server)
    {
        return Ok(Vec::new());
    }
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let path = root
        .join("logs/latest.log")
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !path.starts_with(&root) {
        return Err("Log outside server folder".into());
    }
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let start = file
        .metadata()
        .map_err(|e| e.to_string())?
        .len()
        .saturating_sub(96 * 1024);
    file.seek(SeekFrom::Start(start))
        .map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(96 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&bytes);
    let mut lines = text.lines().rev().take(250).collect::<Vec<_>>();
    if start > 0 {
        lines.pop();
    }
    Ok(lines
        .into_iter()
        .rev()
        .enumerate()
        .map(|(id, raw)| ConsoleLine {
            id: id as u64 + 1,
            stream: LogStream::Stdout,
            level: classify_log_level(raw, LogStream::Stdout),
            text: app_core::redact_secrets(raw),
            timestamp_utc: String::new(),
        })
        .collect())
}

#[tauri::command]
fn get_server_console(
    instance_id: String,
    after_id: u64,
    state: State<'_, AppState>,
) -> Result<(ManagedServerStatus, Vec<ConsoleLine>), String> {
    let status = state.process_manager.status(&instance_id);
    let lines = state.process_manager.console_since(&instance_id, after_id);
    Ok((status, lines))
}

#[tauri::command]
async fn ping_local_server(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<ServerPingResult, String> {
    let port = {
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        db.get_server_instance(&instance_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "server instance not found".to_string())?
            .port
    };
    tauri::async_runtime::spawn_blocking(move || {
        ping_minecraft_server("127.0.0.1", port, Duration::from_secs(3))
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn manage_whitelist_player(
    instance_id: String,
    username: String,
    action: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let valid_user = validate_minecraft_username(&username).map_err(|e| e.to_string())?;
    let cmd = match action.as_str() {
        "add" => format!("whitelist add {valid_user}"),
        "remove" => format!("whitelist remove {valid_user}"),
        _ => return Err("unsupported whitelist action".to_string()),
    };
    if state.process_manager.status(&instance_id).state != ServerLifecycleState::Online {
        return Err(
            "กรุณาเปิด Server เป็นสถานะ Online ก่อนเพื่อให้เซิร์ฟเวอร์ตรวจสอบ UUID แท้จาก Mojang และอัปเดต whitelist.json"
                .to_string(),
        );
    }
    state
        .process_manager
        .send_command(&instance_id, &cmd)
        .map_err(|e| e.to_string())?;
    if let Ok(db) = state.db.lock() {
        let _ = db.record_instance_event(
            "info",
            "players",
            Some(&instance_id),
            &format!("Sent command: {cmd}"),
        );
    }
    Ok(cmd)
}

#[tauri::command]
fn delete_server_instance_record(
    instance_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    require_stopped(&state, &instance_id)?;
    let mut db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let name = db
        .get_server_instance(&instance_id)
        .map_err(|e| e.to_string())?
        .map(|r| r.name)
        .unwrap_or_else(|| instance_id.clone());
    db.delete_server_instance_record(&instance_id)
        .map_err(|e| e.to_string())?;
    let _ = db.record_event(
        "warn",
        "server",
        &format!("Removed instance record '{name}' (server files on disk were kept untouched)"),
    );
    Ok(())
}

fn find_portable_jdk_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let mut push_unique = |p: PathBuf| {
        if !candidates.contains(&p) {
            candidates.push(p);
        }
    };
    if let Ok(cwd) = std::env::current_dir() {
        push_unique(
            cwd.join("tools")
                .join("jdk-21")
                .join("bin")
                .join("java.exe"),
        );
        for anc in cwd.ancestors().take(4) {
            push_unique(
                anc.join("tools")
                    .join("jdk-21")
                    .join("bin")
                    .join("java.exe"),
            );
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().skip(1).take(4) {
            push_unique(
                anc.join("tools")
                    .join("jdk-21")
                    .join("bin")
                    .join("java.exe"),
            );
        }
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let appdata = PathBuf::from(appdata);
        push_unique(
            appdata
                .join("dev.local.minecraft-server-manager")
                .join("tools")
                .join("jdk-21")
                .join("bin")
                .join("java.exe"),
        );
        push_unique(
            appdata
                .join("PrismLauncher")
                .join("java")
                .join("java-runtime-delta")
                .join("bin")
                .join("java.exe"),
        );
    }
    candidates
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .try_init();

    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("failed to resolve app data dir: {e}"))?;
            let db_path = app_data_dir.join("minecraft-server-manager.db");
            let default_servers_root = app_data_dir.join("servers");
            let _ = fs::create_dir_all(&default_servers_root);

            let db = Database::open(&db_path)
                .map_err(|e| format!("failed to open sqlite database: {e}"))?;
            let _ = db.record_event(
                "info",
                "lifecycle",
                concat!(
                    "Application started (Minecraft Server Manager v",
                    env!("CARGO_PKG_VERSION"),
                    ")"
                ),
            );

            app.manage(AppState {
                db: Mutex::new(db),
                launch_guard: Mutex::new(()),
                process_manager: ServerProcessManager::new(),
                portable_jdk_candidates: find_portable_jdk_candidates(),
                default_servers_root,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<AppState>().process_manager.has_children() {
                    api.prevent_close();
                    let _ = window.minimize();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_status,
            set_performance_mode,
            get_recent_events,
            fetch_fabric_metadata,
            list_server_instances,
            get_server_details,
            create_fabric_server,
            accept_server_eula,
            update_server_settings,
            start_server,
            stop_server,
            force_stop_server,
            restart_server,
            send_server_command,
            get_server_console,
            external_log_tail,
            ping_local_server,
            manage_whitelist_player,
            delete_server_instance_record,
            features::scan_launchers,
            features::launch_prism_client,
            features::get_horizon_status,
            features::launch_horizon_solo,
            features::list_server_worlds,
            features::add_server_world,
            features::select_server_world,
            features::pick_world_source,
            features::list_instance_mods,
            catalog::browse_catalog,
            catalog::save_catalog_pack,
            catalog::open_pack_folder,
            catalog::open_catalog_project,
            features::toggle_instance_mod,
            features::search_fabric_mods_online,
            features::install_fabric_mod_online,
            features::create_server_backup,
            features::list_server_backups,
            features::verify_server_backup,
            features::restore_server_backup,
            features::delete_server_backup,
            features::collect_monitoring_snapshot,
            features::get_remote_status,
            features::set_remote_enabled,
            features::add_remote_device_record,
            features::revoke_remote_device_record,
            features::get_ai_status,
            features::save_ai_settings,
            features::analyze_server_diagnostics,
            features::get_mobile_crossplay_info,
            features::start_geyser_standalone,
            features::stop_geyser_standalone,
            features::start_pinggy_tunnel,
            features::stop_pinggy_tunnel,
            features::start_e4mcbiat,
            features::stop_e4mcbiat,
            features::set_server_whitelist_enabled,
            features::set_minekube_connect_name,
            features::start_minekube_gate,
            features::stop_minekube_gate,
            features::set_minekube_connect_enabled,
            features::start_portwarp_login,
            features::start_portwarp_tunnels,
            features::stop_portwarp_tunnels,
            features::enable_mobile_crossplay,
            features::open_folder_in_explorer,
            installers::install_portable_java21,
            installers::install_e4mcbiat,
            installers::install_minekube_gate,
            installers::install_geyser_standalone,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Minecraft Server Manager");
}
