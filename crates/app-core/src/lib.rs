use std::path::{Component, Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("path escapes allowed base directory")]
    PathTraversal,
    #[error("path must not be empty")]
    EmptyPath,
    #[error("system metrics unavailable: {0}")]
    Sysinfo(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PerformanceMode {
    /// Default to Performance for modest GPUs such as NVIDIA GeForce GT 730 2 GB.
    #[default]
    Performance,
    Balanced,
    Visual,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ServerLifecycleState {
    Offline,
    Preparing,
    Starting,
    Online,
    Stopping,
    Failed,
    Recovering,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub cpu_usage_percent: Option<f32>,
    pub cpu_cores: usize,
    pub total_ram_mb: u64,
    pub used_ram_mb: u64,
    pub available_ram_mb: u64,
    pub disks: Vec<DiskSnapshot>,
    pub measured_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskSnapshot {
    pub name: String,
    pub mount_point: String,
    pub total_gb: f64,
    pub free_gb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntimeInfo {
    pub found: bool,
    pub source: Option<String>,
    pub path: Option<String>,
    pub version_line: Option<String>,
    pub major_version: Option<u32>,
    #[serde(rename = "meetsMinecraft1_21_11")]
    pub meets_minecraft_1_21_11: bool,
}

/// Validates that `relative` stays strictly under `base` and contains no parent traversal.
pub fn safe_join(base: &Path, relative: &Path) -> Result<PathBuf, CoreError> {
    if relative.as_os_str().is_empty() {
        return Err(CoreError::EmptyPath);
    }
    if relative.is_absolute() {
        return Err(CoreError::PathTraversal);
    }
    for component in relative.components() {
        match component {
            Component::Normal(_) | Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(CoreError::PathTraversal);
            }
        }
    }
    Ok(base.join(relative))
}

/// Redacts common secret patterns before logs or AI payloads leave the process.
pub fn redact_secrets(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for line in input.lines() {
        let lower = line.to_ascii_lowercase();
        let sensitive = lower.contains("token=")
            || lower.contains("password=")
            || lower.contains("api_key=")
            || lower.contains("apikey=")
            || lower.contains("authorization:")
            || lower.contains("bearer ");
        if sensitive {
            out.push_str("[REDACTED SENSITIVE LINE]\n");
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }
    if !input.ends_with('\n') && out.ends_with('\n') {
        out.pop();
    }
    out
}

/// Reads real OS metrics from `sysinfo`. Never fabricates values.
pub fn collect_system_snapshot() -> Result<SystemSnapshot, CoreError> {
    let mut sys = System::new().map_err(|e| CoreError::Sysinfo(e.to_string()))?;
    sys.refresh_memory();
    sys.refresh_cpu_usage();
    let cpu_usage = {
        let usage = sys.global_cpu_usage();
        if usage.is_finite() {
            Some((usage * 10.0).round() / 10.0)
        } else {
            None
        }
    };

    let disks_info =
        Disks::new_with_refreshed_list().map_err(|e| CoreError::Sysinfo(e.to_string()))?;
    let disks = disks_info
        .iter()
        .map(|d| {
            let total_gb = (d.total_space() as f64 / 1_073_741_824.0 * 100.0).round() / 100.0;
            let free_gb = (d.available_space() as f64 / 1_073_741_824.0 * 100.0).round() / 100.0;
            DiskSnapshot {
                name: d.name().to_string_lossy().to_string(),
                mount_point: d.mount_point().to_string_lossy().to_string(),
                total_gb,
                free_gb,
            }
        })
        .collect();

    Ok(SystemSnapshot {
        cpu_usage_percent: cpu_usage,
        cpu_cores: sys.cpus().len(),
        total_ram_mb: sys.total_memory() / 1_048_576,
        used_ram_mb: sys.used_memory() / 1_048_576,
        available_ram_mb: sys.available_memory() / 1_048_576,
        disks,
        measured_at_utc: chrono::Utc::now().to_rfc3339(),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessMetric {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f32,
    pub memory_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SampledMetrics {
    pub system: SystemSnapshot,
    pub java_processes: Vec<ProcessMetric>,
}

/// Takes two CPU samples (~200 ms apart) for an accurate real CPU percentage and reads Java process usage.
pub fn collect_sampled_metrics() -> Result<SampledMetrics, CoreError> {
    let mut sys = System::new().map_err(|e| CoreError::Sysinfo(e.to_string()))?;
    sys.refresh_cpu_usage();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    std::thread::sleep(std::time::Duration::from_millis(200));
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

    let cpu_usage = {
        let usage = sys.global_cpu_usage();
        if usage.is_finite() {
            Some((usage * 10.0).round() / 10.0)
        } else {
            None
        }
    };

    let disks_info =
        Disks::new_with_refreshed_list().map_err(|e| CoreError::Sysinfo(e.to_string()))?;
    let disks = disks_info
        .iter()
        .map(|d| {
            let total_gb = (d.total_space() as f64 / 1_073_741_824.0 * 100.0).round() / 100.0;
            let free_gb = (d.available_space() as f64 / 1_073_741_824.0 * 100.0).round() / 100.0;
            DiskSnapshot {
                name: d.name().to_string_lossy().to_string(),
                mount_point: d.mount_point().to_string_lossy().to_string(),
                total_gb,
                free_gb,
            }
        })
        .collect();

    let mut java_processes = Vec::new();
    for (pid, proc_info) in sys.processes() {
        let name = proc_info.name().to_string_lossy().to_string();
        if name.to_ascii_lowercase().contains("java") {
            let cpu = proc_info.cpu_usage();
            java_processes.push(ProcessMetric {
                pid: pid.as_u32(),
                name,
                cpu_percent: if cpu.is_finite() {
                    (cpu * 10.0).round() / 10.0
                } else {
                    0.0
                },
                memory_mb: proc_info.memory() / 1_048_576,
            });
        }
    }
    java_processes.sort_by_key(|a| std::cmp::Reverse(a.memory_mb));

    Ok(SampledMetrics {
        system: SystemSnapshot {
            cpu_usage_percent: cpu_usage,
            cpu_cores: sys.cpus().len(),
            total_ram_mb: sys.total_memory() / 1_048_576,
            used_ram_mb: sys.used_memory() / 1_048_576,
            available_ram_mb: sys.available_memory() / 1_048_576,
            disks,
            measured_at_utc: chrono::Utc::now().to_rfc3339(),
        },
        java_processes,
    })
}

/// Parses the major Java version from `java -version` output (e.g. `21` from `version "21.0.13.1"`).
pub fn parse_java_major(output: &str) -> Option<u32> {
    let marker = "version \"";
    let start = output.find(marker)? + marker.len();
    let rest = &output[start..];
    let end = rest.find('"')?;
    let ver = &rest[..end];
    let mut parts = ver.split('.');
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

/// Checks system `PATH` first, then optional project-local portable JDK directory.
pub fn detect_java_runtime(portable_candidates: &[PathBuf]) -> JavaRuntimeInfo {
    if let Some(info) = probe_java_executable(Path::new("java"), "system_path") {
        return info;
    }
    for candidate in portable_candidates {
        if candidate.is_file() {
            if let Some(info) = probe_java_executable(candidate, "portable_tools") {
                return info;
            }
        }
    }
    JavaRuntimeInfo {
        found: false,
        source: None,
        path: None,
        version_line: None,
        major_version: None,
        meets_minecraft_1_21_11: false,
    }
}

/// Probes a specific Java executable path and parses its version metadata.
pub fn probe_java_executable(exe: &Path, source: &str) -> Option<JavaRuntimeInfo> {
    let output = Command::new(exe).arg("-version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let combined = format!("{stderr}\n{stdout}");
    let version_line = combined
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(ToOwned::to_owned);
    let major = parse_java_major(&combined);
    Some(JavaRuntimeInfo {
        found: true,
        source: Some(source.to_string()),
        path: Some(exe.to_string_lossy().to_string()),
        version_line,
        major_version: major,
        meets_minecraft_1_21_11: major.is_some_and(|m| m >= 21),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_join_blocks_traversal() {
        let base = Path::new("C:\\servers\\survival");
        assert!(safe_join(base, Path::new("..\\other")).is_err());
        assert!(safe_join(base, Path::new("mods/../../secret")).is_err());
        assert!(safe_join(base, Path::new("C:\\Windows")).is_err());
        assert!(safe_join(base, Path::new("")).is_err());
        let ok = safe_join(base, Path::new("mods/fabric-api.jar")).unwrap();
        assert_eq!(ok, base.join("mods/fabric-api.jar"));
    }

    #[test]
    fn redact_secrets_masks_tokens() {
        let sample = "INFO server started\nAuthorization: Bearer abc123\napi_key=sk-test\nDone";
        let redacted = redact_secrets(sample);
        assert!(redacted.contains("INFO server started"));
        assert!(!redacted.contains("abc123"));
        assert!(!redacted.contains("sk-test"));
        assert!(redacted.contains("[REDACTED SENSITIVE LINE]"));
    }

    #[test]
    fn parse_java_major_handles_modern_and_legacy() {
        assert_eq!(
            parse_java_major("openjdk version \"21.0.13.1\" 2026-10-20"),
            Some(21)
        );
        assert_eq!(parse_java_major("java version \"1.8.0_401\""), Some(8));
        assert_eq!(parse_java_major("invalid output"), None);
    }

    #[test]
    fn system_snapshot_reads_real_memory() {
        let snap = collect_system_snapshot().expect("system snapshot should succeed on Windows");
        assert!(snap.total_ram_mb > 0);
        assert!(snap.cpu_cores > 0);
    }

    #[test]
    fn java_runtime_serializes_expected_camel_case_field() {
        let info = JavaRuntimeInfo {
            found: true,
            source: Some("portable_tools".to_string()),
            path: Some("C:\\tools\\jdk-21\\bin\\java.exe".to_string()),
            version_line: Some("openjdk version \"21.0.13.1\"".to_string()),
            major_version: Some(21),
            meets_minecraft_1_21_11: true,
        };
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(
            json.get("meetsMinecraft1_21_11"),
            Some(&serde_json::json!(true))
        );
    }
}
