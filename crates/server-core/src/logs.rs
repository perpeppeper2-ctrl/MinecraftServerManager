use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LogStream {
    Stdout,
    Stderr,
    System,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LogLevel {
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleLine {
    pub id: u64,
    pub stream: LogStream,
    pub level: LogLevel,
    pub text: String,
    pub timestamp_utc: String,
}

pub fn classify_log_level(line: &str, stream: LogStream) -> LogLevel {
    let upper = line.to_ascii_uppercase();
    if upper.contains("/ERROR]")
        || upper.contains("/FATAL]")
        || upper.contains("EXCEPTION")
        || upper.contains("CRASH REPORT")
        || upper.contains("FAILED TO BIND TO PORT")
        || (stream == LogStream::Stderr && !upper.contains("WARN"))
    {
        LogLevel::Error
    } else if upper.contains("/WARN]") || upper.contains("WARNING") {
        LogLevel::Warn
    } else {
        LogLevel::Info
    }
}

/// Detects genuine Fabric/Vanilla server readiness line from stdout.
pub fn is_server_ready_line(line: &str) -> bool {
    line.contains("Done (") && line.contains("For help, type \"help\"")
}

/// Writes redacted console output with bounded size rotation.
pub struct RotatingLogWriter {
    log_path: PathBuf,
    max_bytes: u64,
    max_files: usize,
    current_bytes: u64,
    writer: Option<BufWriter<File>>,
}

impl RotatingLogWriter {
    pub fn open(logs_dir: &Path, max_bytes: u64, max_files: usize) -> std::io::Result<Self> {
        fs::create_dir_all(logs_dir)?;
        let log_path = logs_dir.join("manager-console.log");
        let current_bytes = fs::metadata(&log_path).map(|m| m.len()).unwrap_or(0);
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)?;
        Ok(Self {
            log_path,
            max_bytes,
            max_files: max_files.max(1),
            current_bytes,
            writer: Some(BufWriter::new(file)),
        })
    }

    pub fn append_line(&mut self, stream: LogStream, timestamp_utc: &str, redacted_text: &str) {
        let label = match stream {
            LogStream::Stdout => "OUT",
            LogStream::Stderr => "ERR",
            LogStream::System => "SYS",
        };
        let entry = format!("[{timestamp_utc}] [{label}] {redacted_text}\n");
        let entry_len = entry.len() as u64;
        if self.current_bytes + entry_len > self.max_bytes {
            let _ = self.rotate();
        }
        if let Some(ref mut w) = self.writer {
            if w.write_all(entry.as_bytes()).is_ok() {
                let _ = w.flush();
                self.current_bytes += entry_len;
            }
        }
    }

    fn rotate(&mut self) -> std::io::Result<()> {
        if let Some(mut w) = self.writer.take() {
            let _ = w.flush();
        }
        // Shift old rotated files: .(n-1) -> .n
        for idx in (1..self.max_files).rev() {
            let src = self.log_path.with_extension(format!("log.{idx}"));
            let dst = self.log_path.with_extension(format!("log.{}", idx + 1));
            if src.exists() {
                let _ = fs::rename(src, dst);
            }
        }
        let first_archive = self.log_path.with_extension("log.1");
        if self.log_path.exists() {
            let _ = fs::rename(&self.log_path, first_archive);
        }
        let file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&self.log_path)?;
        self.current_bytes = 0;
        self.writer = Some(BufWriter::new(file));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_levels_and_readiness() {
        assert_eq!(
            classify_log_level(
                "[12:00:00] [Server thread/INFO]: Done (4.210s)! For help, type \"help\"",
                LogStream::Stdout
            ),
            LogLevel::Info
        );
        assert!(is_server_ready_line(
            "[12:00:00] [Server thread/INFO]: Done (4.210s)! For help, type \"help\""
        ));
        assert_eq!(
            classify_log_level(
                "[12:00:00] [Server thread/WARN]: Can't keep up!",
                LogStream::Stdout
            ),
            LogLevel::Warn
        );
        assert_eq!(
            classify_log_level(
                "[12:00:00] [Server thread/ERROR]: **** FAILED TO BIND TO PORT!",
                LogStream::Stdout
            ),
            LogLevel::Error
        );
    }

    #[test]
    fn rotating_writer_caps_file_size() {
        let dir = std::env::temp_dir().join(format!("msm-log-{}", uuid::Uuid::new_v4()));
        let mut writer = RotatingLogWriter::open(&dir, 120, 3).unwrap();
        for i in 0..10 {
            writer.append_line(
                LogStream::Stdout,
                "2026-12-28T00:00:00Z",
                &format!("log entry number {i} padding text"),
            );
        }
        assert!(dir.join("manager-console.log").is_file());
        assert!(dir.join("manager-console.log.1").is_file());
        let _ = fs::remove_dir_all(&dir);
    }
}
