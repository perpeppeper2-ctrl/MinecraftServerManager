use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use app_core::{redact_secrets, ServerLifecycleState};
use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::eula::read_eula_accepted;
use crate::logs::{
    classify_log_level, is_server_ready_line, ConsoleLine, LogLevel, LogStream, RotatingLogWriter,
};
use crate::port_probe::is_port_available;
use crate::validation::validate_console_command;
use crate::ServerCoreError;

const MAX_CONSOLE_BUFFER: usize = 600;
const MAX_LOG_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_LOG_ARCHIVES: usize = 5;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct StartServerConfig {
    pub instance_id: String,
    pub java_path: PathBuf,
    pub working_dir: PathBuf,
    pub logs_dir: PathBuf,
    pub server_jar: PathBuf,
    pub port: u16,
    pub ram_min_mb: u64,
    pub ram_max_mb: u64,
    pub java_major: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedServerStatus {
    pub instance_id: String,
    pub state: ServerLifecycleState,
    pub pid: Option<u32>,
    pub started_at_utc: Option<String>,
    pub last_exit_code: Option<i32>,
    pub last_error: Option<String>,
    pub readiness_detected: bool,
    pub log_line_count: u64,
}

struct InstanceRuntime {
    state: ServerLifecycleState,
    pid: Option<u32>,
    started_at_utc: Option<String>,
    last_exit_code: Option<i32>,
    last_error: Option<String>,
    readiness_detected: bool,
    next_line_id: u64,
    console: VecDeque<ConsoleLine>,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    log_writer: Option<RotatingLogWriter>,
}

impl InstanceRuntime {
    fn new() -> Self {
        Self {
            state: ServerLifecycleState::Offline,
            pid: None,
            started_at_utc: None,
            last_exit_code: None,
            last_error: None,
            readiness_detected: false,
            next_line_id: 1,
            console: VecDeque::new(),
            child: None,
            stdin: None,
            log_writer: None,
        }
    }

    fn push_line(&mut self, stream: LogStream, raw_text: &str) {
        let redacted = redact_secrets(raw_text);
        let level = classify_log_level(&redacted, stream);
        let ts = Utc::now().to_rfc3339();
        let id = self.next_line_id;
        self.next_line_id += 1;

        if let Some(ref mut writer) = self.log_writer {
            writer.append_line(stream, &ts, &redacted);
        }
        if self.console.len() >= MAX_CONSOLE_BUFFER {
            self.console.pop_front();
        }
        self.console.push_back(ConsoleLine {
            id,
            stream,
            level,
            text: redacted,
            timestamp_utc: ts,
        });
    }

    fn snapshot(&self, instance_id: &str) -> ManagedServerStatus {
        ManagedServerStatus {
            instance_id: instance_id.to_string(),
            state: self.state,
            pid: self.pid,
            started_at_utc: self.started_at_utc.clone(),
            last_exit_code: self.last_exit_code,
            last_error: self.last_error.clone(),
            readiness_detected: self.readiness_detected,
            log_line_count: self.next_line_id.saturating_sub(1),
        }
    }
}

#[derive(Clone, Default)]
pub struct ServerProcessManager {
    runtimes: Arc<Mutex<HashMap<String, InstanceRuntime>>>,
}

impl ServerProcessManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start(&self, cfg: StartServerConfig) -> Result<ManagedServerStatus, ServerCoreError> {
        if !cfg.working_dir.is_dir() {
            return Err(ServerCoreError::MissingFile(
                cfg.working_dir.to_string_lossy().to_string(),
            ));
        }
        if !cfg.server_jar.is_file() {
            return Err(ServerCoreError::MissingFile(
                cfg.server_jar.to_string_lossy().to_string(),
            ));
        }
        if !cfg.java_path.is_file() && cfg.java_path.as_os_str() != "java" {
            return Err(ServerCoreError::MissingFile(
                cfg.java_path.to_string_lossy().to_string(),
            ));
        }
        if cfg.java_major < 21 {
            return Err(ServerCoreError::JavaVersionUnsupported(
                cfg.java_major.to_string(),
            ));
        }
        if !read_eula_accepted(&cfg.working_dir) {
            return Err(ServerCoreError::EulaNotAccepted);
        }

        // Prevent double-start
        {
            let map = self.runtimes.lock().map_err(|_| {
                ServerCoreError::Process("process manager lock poisoned".to_string())
            })?;
            if let Some(rt) = map.get(&cfg.instance_id) {
                if matches!(
                    rt.state,
                    ServerLifecycleState::Preparing
                        | ServerLifecycleState::Starting
                        | ServerLifecycleState::Online
                        | ServerLifecycleState::Stopping
                ) {
                    return Err(ServerCoreError::AlreadyRunning);
                }
            }
        }

        if !is_port_available(cfg.port) {
            return Err(ServerCoreError::PortInUse(cfg.port));
        }

        let jar_name = cfg
            .server_jar
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| ServerCoreError::MissingFile("invalid server jar name".to_string()))?
            .to_string();

        // Build safe argument array — never concatenate shell strings.
        // Apply low-pause G1GC tuning flags (Aikar-style, safe for 1-3 GB+ heaps).
        let mut cmd = Command::new(&cfg.java_path);
        cmd.arg(format!("-Xms{}M", cfg.ram_min_mb))
            .arg(format!("-Xmx{}M", cfg.ram_max_mb))
            .args([
                "-XX:+UseG1GC",
                "-XX:+ParallelRefProcEnabled",
                "-XX:MaxGCPauseMillis=50",
                "-XX:+UnlockExperimentalVMOptions",
                "-XX:+DisableExplicitGC",
                "-XX:G1NewSizePercent=30",
                "-XX:G1MaxNewSizePercent=40",
                "-XX:G1HeapRegionSize=8M",
                "-XX:G1ReservePercent=20",
                "-XX:G1HeapWastePercent=5",
                "-XX:G1MixedGCCountTarget=4",
                "-XX:InitiatingHeapOccupancyPercent=15",
                "-XX:G1MixedGCLiveThresholdPercent=90",
                "-XX:G1RSetUpdatingPauseTimePercent=5",
                "-XX:SurvivorRatio=32",
                "-XX:+PerfDisableSharedMem",
                "-XX:MaxTenuringThreshold=1",
            ])
            .arg("-jar")
            .arg(&jar_name)
            .arg("nogui")
            .current_dir(&cfg.working_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| ServerCoreError::Process(format!("failed to spawn java: {e}")))?;
        let pid = child.id();
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let log_writer =
            RotatingLogWriter::open(&cfg.logs_dir, MAX_LOG_FILE_BYTES, MAX_LOG_ARCHIVES).ok();

        let status = {
            let mut map = self.runtimes.lock().map_err(|_| {
                ServerCoreError::Process("process manager lock poisoned".to_string())
            })?;
            let rt = map
                .entry(cfg.instance_id.clone())
                .or_insert_with(InstanceRuntime::new);
            rt.state = ServerLifecycleState::Starting;
            rt.pid = Some(pid);
            rt.started_at_utc = Some(Utc::now().to_rfc3339());
            rt.last_exit_code = None;
            rt.last_error = None;
            rt.readiness_detected = false;
            rt.stdin = stdin;
            rt.child = Some(child);
            rt.log_writer = log_writer;
            rt.push_line(
                LogStream::System,
                &format!(
                    "Starting server process (PID {pid}) with -Xms{}M -Xmx{}M on port {}",
                    cfg.ram_min_mb, cfg.ram_max_mb, cfg.port
                ),
            );
            rt.snapshot(&cfg.instance_id)
        };

        if let Some(out) = stdout {
            let runtimes = Arc::clone(&self.runtimes);
            let id = cfg.instance_id.clone();
            thread::spawn(move || {
                let reader = BufReader::new(out);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut map) = runtimes.lock() {
                        if let Some(rt) = map.get_mut(&id) {
                            let ready = is_server_ready_line(&line);
                            rt.push_line(LogStream::Stdout, &line);
                            if ready && rt.state == ServerLifecycleState::Starting {
                                rt.readiness_detected = true;
                                rt.state = ServerLifecycleState::Online;
                                rt.push_line(
                                    LogStream::System,
                                    "Server reported ready (Online state detected from stdout).",
                                );
                            }
                        }
                    }
                }
            });
        }

        if let Some(err) = stderr {
            let runtimes = Arc::clone(&self.runtimes);
            let id = cfg.instance_id.clone();
            thread::spawn(move || {
                let reader = BufReader::new(err);
                for line in reader.lines().map_while(Result::ok) {
                    if let Ok(mut map) = runtimes.lock() {
                        if let Some(rt) = map.get_mut(&id) {
                            rt.push_line(LogStream::Stderr, &line);
                        }
                    }
                }
            });
        }

        // Background watcher updates state automatically when the JVM exits.
        {
            let runtimes = Arc::clone(&self.runtimes);
            let id = cfg.instance_id;
            thread::spawn(move || loop {
                thread::sleep(Duration::from_millis(300));
                let mut map = match runtimes.lock() {
                    Ok(m) => m,
                    Err(_) => break,
                };
                let Some(rt) = map.get_mut(&id) else {
                    break;
                };
                let Some(ref mut child) = rt.child else {
                    break;
                };
                if child.id() != pid {
                    break;
                }
                match child.try_wait() {
                    Ok(Some(exit)) => {
                        let code = exit.code();
                        rt.last_exit_code = code;
                        rt.stdin = None;
                        rt.child = None;
                        rt.pid = None;
                        let was_stopping = rt.state == ServerLifecycleState::Stopping;
                        if was_stopping || exit.success() {
                            rt.state = ServerLifecycleState::Offline;
                            rt.push_line(
                                LogStream::System,
                                &format!("Server exited cleanly (code: {code:?})."),
                            );
                        } else {
                            rt.state = ServerLifecycleState::Failed;
                            let msg = format!("Server exited unexpectedly (code: {code:?}).");
                            rt.last_error = Some(msg.clone());
                            rt.push_line(LogStream::System, &msg);
                        }
                        break;
                    }
                    Ok(None) => {}
                    Err(e) => {
                        rt.last_error = Some(e.to_string());
                        break;
                    }
                }
            });
        }

        Ok(status)
    }

    pub fn send_command(&self, instance_id: &str, command: &str) -> Result<(), ServerCoreError> {
        let valid = validate_console_command(command)?;
        let mut map = self
            .runtimes
            .lock()
            .map_err(|_| ServerCoreError::Process("process manager lock poisoned".to_string()))?;
        let rt = map
            .get_mut(instance_id)
            .ok_or(ServerCoreError::NotRunning)?;
        let stdin = rt.stdin.as_mut().ok_or(ServerCoreError::NotRunning)?;
        writeln!(stdin, "{valid}")
            .and_then(|_| stdin.flush())
            .map_err(|e| ServerCoreError::Process(format!("failed to write stdin: {e}")))?;
        rt.push_line(LogStream::System, &format!("> {valid}"));
        Ok(())
    }

    /// Sends `stop` via stdin and waits for graceful shutdown up to `timeout`.
    /// Never kills the process automatically as a default.
    pub fn stop_graceful(
        &self,
        instance_id: &str,
        timeout: Duration,
    ) -> Result<ManagedServerStatus, ServerCoreError> {
        {
            let mut map = self.runtimes.lock().map_err(|_| {
                ServerCoreError::Process("process manager lock poisoned".to_string())
            })?;
            let rt = map
                .get_mut(instance_id)
                .ok_or(ServerCoreError::NotRunning)?;
            if rt.child.is_none() {
                return Err(ServerCoreError::NotRunning);
            }
            rt.state = ServerLifecycleState::Stopping;
            if let Some(stdin) = rt.stdin.as_mut() {
                let _ = writeln!(stdin, "stop").and_then(|_| stdin.flush());
                rt.push_line(LogStream::System, "Sent graceful 'stop' command via stdin.");
            }
        }

        let start = Instant::now();
        loop {
            if let Ok(mut map) = self.runtimes.lock() {
                if let Some(rt) = map.get_mut(instance_id) {
                    if let Some(ref mut child) = rt.child {
                        if let Ok(Some(exit)) = child.try_wait() {
                            rt.last_exit_code = exit.code();
                            rt.child = None;
                            rt.stdin = None;
                            rt.pid = None;
                            rt.state = ServerLifecycleState::Offline;
                            rt.push_line(
                                LogStream::System,
                                &format!("Server stopped gracefully (code: {:?}).", exit.code()),
                            );
                            return Ok(rt.snapshot(instance_id));
                        }
                    } else {
                        return Ok(rt.snapshot(instance_id));
                    }
                } else {
                    return Err(ServerCoreError::NotRunning);
                }
            }
            if start.elapsed() >= timeout {
                return Err(ServerCoreError::StopTimeout(timeout.as_secs()));
            }
            thread::sleep(Duration::from_millis(200));
        }
    }

    /// Explicit fallback only when a user confirms killing an unresponsive server.
    pub fn force_stop(&self, instance_id: &str) -> Result<ManagedServerStatus, ServerCoreError> {
        let mut map = self
            .runtimes
            .lock()
            .map_err(|_| ServerCoreError::Process("process manager lock poisoned".to_string()))?;
        let rt = map
            .get_mut(instance_id)
            .ok_or(ServerCoreError::NotRunning)?;
        let Some(ref mut child) = rt.child else {
            return Err(ServerCoreError::NotRunning);
        };
        let _ = child.kill();
        let exit = child.wait().ok();
        rt.last_exit_code = exit.and_then(|e| e.code());
        rt.child = None;
        rt.stdin = None;
        rt.pid = None;
        rt.state = ServerLifecycleState::Offline;
        rt.push_line(
            LogStream::System,
            "Force Stop executed by explicit user request.",
        );
        Ok(rt.snapshot(instance_id))
    }

    pub fn status(&self, instance_id: &str) -> ManagedServerStatus {
        let map = match self.runtimes.lock() {
            Ok(m) => m,
            Err(_) => {
                return ManagedServerStatus {
                    instance_id: instance_id.to_string(),
                    state: ServerLifecycleState::Failed,
                    pid: None,
                    started_at_utc: None,
                    last_exit_code: None,
                    last_error: Some("process manager lock poisoned".to_string()),
                    readiness_detected: false,
                    log_line_count: 0,
                };
            }
        };
        map.get(instance_id)
            .map(|rt| rt.snapshot(instance_id))
            .unwrap_or(ManagedServerStatus {
                instance_id: instance_id.to_string(),
                state: ServerLifecycleState::Offline,
                pid: None,
                started_at_utc: None,
                last_exit_code: None,
                last_error: None,
                readiness_detected: false,
                log_line_count: 0,
            })
    }

    pub fn console_since(&self, instance_id: &str, after_id: u64) -> Vec<ConsoleLine> {
        let Ok(map) = self.runtimes.lock() else {
            return Vec::new();
        };
        let Some(rt) = map.get(instance_id) else {
            return Vec::new();
        };
        rt.console
            .iter()
            .filter(|line| line.id > after_id)
            .cloned()
            .collect()
    }

    pub fn is_running(&self, instance_id: &str) -> bool {
        matches!(
            self.status(instance_id).state,
            ServerLifecycleState::Preparing
                | ServerLifecycleState::Starting
                | ServerLifecycleState::Online
                | ServerLifecycleState::Stopping
        )
    }

    /// Ensures the error level enum stays exported for consumers.
    pub fn has_errors(&self, instance_id: &str) -> bool {
        let Ok(map) = self.runtimes.lock() else {
            return false;
        };
        map.get(instance_id)
            .is_some_and(|rt| rt.console.iter().any(|l| l.level == LogLevel::Error))
    }
}
