pub mod backups;
pub mod eula;
pub mod logs;
pub mod mods;
pub mod players;
pub mod port_probe;
pub mod process;
pub mod properties;
pub mod slp_ping;
pub mod validation;
pub mod world_library;
pub mod worlds;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum ServerCoreError {
    #[error("validation error: {0}")]
    Validation(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("core error: {0}")]
    Core(#[from] app_core::CoreError),
    #[error("port {0} is already in use")]
    PortInUse(u16),
    #[error("EULA has not been accepted for this server instance")]
    EulaNotAccepted,
    #[error("server instance is already running")]
    AlreadyRunning,
    #[error("server instance is not running")]
    NotRunning,
    #[error("server did not stop within {0}s; you can wait longer or use Force Stop")]
    StopTimeout(u64),
    #[error("Java 21 or newer is required for Minecraft 1.21.11 (detected: {0})")]
    JavaVersionUnsupported(String),
    #[error("missing required server file: {0}")]
    MissingFile(String),
    #[error("process error: {0}")]
    Process(String),
}
