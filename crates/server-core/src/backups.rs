use std::fs::{self, File};
use std::io;
use std::path::{Component, Path};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::mods::sha256_file_hex;
use crate::ServerCoreError;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedBackupArtifact {
    pub archive_path: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub file_count: usize,
    pub backup_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupVerifyResult {
    pub valid: bool,
    pub actual_sha256: String,
    pub entry_count: usize,
    pub message: String,
}

fn should_skip_relative(rel: &Path) -> bool {
    let name = rel
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if name == "session.lock" {
        return true;
    }
    if let Some(first) = rel.components().next() {
        let s = first.as_os_str().to_string_lossy().to_ascii_lowercase();
        if s == "backups" || s == "cache" || s == "libraries" || s == "versions" {
            return true;
        }
    }
    false
}

/// Creates a real ZIP backup archive and computes its SHA-256 checksum.
/// Supports `world_only` (world + configs) and `full_instance` (world + mods + config + properties).
pub fn create_zip_backup(
    working_dir: &Path,
    backup_dir: &Path,
    backup_type: &str,
    label: &str,
) -> Result<CreatedBackupArtifact, ServerCoreError> {
    if !working_dir.is_dir() {
        return Err(ServerCoreError::MissingFile(
            working_dir.to_string_lossy().to_string(),
        ));
    }
    let normalized_type = match backup_type {
        "world_only" | "full_instance" | "pre_restore" => backup_type,
        _ => {
            return Err(ServerCoreError::Validation(
                "backup_type must be world_only, full_instance, or pre_restore".to_string(),
            ))
        }
    };

    fs::create_dir_all(backup_dir)?;
    let ts = Utc::now().format("%Y%m%dT%H%M%SZ");
    let safe_label: String = label
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(24)
        .collect();
    let archive_name = if safe_label.is_empty() {
        format!("{normalized_type}-{ts}.zip")
    } else {
        format!("{normalized_type}-{safe_label}-{ts}.zip")
    };
    let archive_path = backup_dir.join(&archive_name);
    let tmp_path = backup_dir.join(format!("{archive_name}.tmp"));

    let world_names = crate::world_library::list_names(working_dir)
        .map_err(|e| ServerCoreError::Validation(e.to_string()))?;
    let mut include_prefixes: Vec<&str> = match normalized_type {
        "world_only" => vec![
            "server.properties",
            "whitelist.json",
            "ops.json",
            "banned-players.json",
            "banned-ips.json",
        ],
        _ => vec![
            "mods",
            "config",
            "server.properties",
            "whitelist.json",
            "ops.json",
            "banned-players.json",
            "banned-ips.json",
            "eula.txt",
        ],
    };

    if normalized_type == "world_only" {
        include_prefixes.push(&world_names[0]);
    } else {
        include_prefixes.extend(world_names.iter().map(String::as_str));
    }
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut file_count = 0usize;
    {
        let file = File::create(&tmp_path)?;
        let mut zip = ZipWriter::new(file);

        for entry in WalkDir::new(working_dir).into_iter().filter_map(Result::ok) {
            if !entry.file_type().is_file() {
                continue;
            }
            let Ok(rel) = entry.path().strip_prefix(working_dir) else {
                continue;
            };
            if should_skip_relative(rel) {
                continue;
            }
            let Some(first) = rel.components().next() else {
                continue;
            };
            let first_name = first.as_os_str().to_string_lossy();
            if !include_prefixes
                .iter()
                .any(|p| p.eq_ignore_ascii_case(&first_name))
            {
                continue;
            }

            let zip_name = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().to_string())
                .collect::<Vec<_>>()
                .join("/");
            zip.start_file(&zip_name, options)
                .map_err(|e| ServerCoreError::Process(format!("zip write error: {e}")))?;
            let mut src = match File::open(entry.path()) {
                Ok(f) => f,
                Err(_) => continue,
            };
            io::copy(&mut src, &mut zip)?;
            file_count += 1;
        }
        zip.finish()
            .map_err(|e| ServerCoreError::Process(format!("zip finish error: {e}")))?;
    }

    fs::rename(&tmp_path, &archive_path)?;
    let size_bytes = fs::metadata(&archive_path)?.len();
    let sha256 = sha256_file_hex(&archive_path)?;

    Ok(CreatedBackupArtifact {
        archive_path: archive_path.to_string_lossy().to_string(),
        size_bytes,
        sha256,
        file_count,
        backup_type: normalized_type.to_string(),
    })
}

pub fn verify_zip_backup(
    archive_path: &Path,
    expected_sha256: Option<&str>,
) -> Result<BackupVerifyResult, ServerCoreError> {
    if !archive_path.is_file() {
        return Ok(BackupVerifyResult {
            valid: false,
            actual_sha256: String::new(),
            entry_count: 0,
            message: "ไม่พบไฟล์ Backup บนดิสก์".to_string(),
        });
    }
    let actual_sha256 = sha256_file_hex(archive_path)?;
    if let Some(expected) = expected_sha256.filter(|s| !s.is_empty()) {
        if !expected.eq_ignore_ascii_case(&actual_sha256) {
            return Ok(BackupVerifyResult {
                valid: false,
                actual_sha256,
                entry_count: 0,
                message: "ค่า SHA-256 ไม่ตรงกับตอนสร้างไฟล์ (ไฟล์อาจเสียหายหรือถูกแก้ไข)".to_string(),
            });
        }
    }

    let file = File::open(archive_path)?;
    let archive = match ZipArchive::new(file) {
        Ok(a) => a,
        Err(e) => {
            return Ok(BackupVerifyResult {
                valid: false,
                actual_sha256,
                entry_count: 0,
                message: format!("โครงสร้างไฟล์ ZIP เสียหาย: {e}"),
            });
        }
    };
    let entry_count = archive.len();
    Ok(BackupVerifyResult {
        valid: true,
        actual_sha256,
        entry_count,
        message: format!("ตรวจสอบผ่าน: SHA-256 ตรงกัน และพบ {entry_count} ไฟล์ใน ZIP"),
    })
}

/// Safely restores a ZIP backup into `working_dir`.
/// Always blocks zip-slip path traversal and creates a `pre_restore` safety backup first.
pub fn restore_zip_backup(
    archive_path: &Path,
    working_dir: &Path,
    backup_dir: &Path,
    expected_sha256: Option<&str>,
) -> Result<(CreatedBackupArtifact, usize), ServerCoreError> {
    let verify = verify_zip_backup(archive_path, expected_sha256)?;
    if !verify.valid {
        return Err(ServerCoreError::Validation(format!(
            "Backup verification failed before restore: {}",
            verify.message
        )));
    }

    // Create automatic safety snapshot before overwriting existing server files.
    let safety_backup = create_zip_backup(working_dir, backup_dir, "pre_restore", "auto")?;

    let file = File::open(archive_path)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| ServerCoreError::Process(format!("failed to open backup zip: {e}")))?;

    let mut restored = 0usize;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| ServerCoreError::Process(format!("zip entry error: {e}")))?;
        let Some(safe_rel) = entry.enclosed_name() else {
            return Err(ServerCoreError::Validation(
                "Backup archive contains unsafe path traversal entry".to_string(),
            ));
        };
        if safe_rel.components().any(|c| {
            matches!(
                c,
                Component::ParentDir | Component::RootDir | Component::Prefix(_)
            )
        }) {
            return Err(ServerCoreError::Validation(
                "Backup archive contains invalid path".to_string(),
            ));
        }

        let target = app_core::safe_join(working_dir, &safe_rel)?;
        if entry.is_dir() {
            fs::create_dir_all(&target)?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut out = File::create(&target)?;
        io::copy(&mut entry, &mut out)?;
        restored += 1;
    }

    Ok((safety_backup, restored))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_verifies_and_restores_zip_backup() {
        let root = std::env::temp_dir().join(format!("msm-backup-{}", uuid::Uuid::new_v4()));
        let wd = root.join("srv");
        let bd = wd.join("backups");
        fs::create_dir_all(wd.join("world")).unwrap();
        fs::write(wd.join("world").join("level.dat"), b"world-v1").unwrap();
        fs::write(wd.join("world").join("session.lock"), b"lock").unwrap();
        fs::write(wd.join("server.properties"), b"motd=v1\n").unwrap();

        let created = create_zip_backup(&wd, &bd, "world_only", "unit").unwrap();
        assert!(created.size_bytes > 0);
        assert_eq!(created.file_count, 2); // level.dat + server.properties (session.lock skipped)

        let verify =
            verify_zip_backup(Path::new(&created.archive_path), Some(&created.sha256)).unwrap();
        assert!(verify.valid);
        let bad = verify_zip_backup(Path::new(&created.archive_path), Some("0000")).unwrap();
        assert!(!bad.valid);

        // Mutate world and restore
        fs::write(wd.join("world").join("level.dat"), b"world-corrupted").unwrap();
        let (safety, count) = restore_zip_backup(
            Path::new(&created.archive_path),
            &wd,
            &bd,
            Some(&created.sha256),
        )
        .unwrap();
        assert_eq!(count, 2);
        assert!(Path::new(&safety.archive_path).is_file());
        assert_eq!(
            fs::read(wd.join("world").join("level.dat")).unwrap(),
            b"world-v1"
        );

        let _ = fs::remove_dir_all(&root);
    }
}
