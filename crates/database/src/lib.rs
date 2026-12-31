use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationRecord {
    pub version: i64,
    pub name: String,
    pub applied_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSummary {
    pub path: String,
    pub schema_version: i64,
    pub table_count: i64,
    pub server_count: i64,
    pub backup_count: i64,
    pub launcher_count: i64,
    pub migrations: Vec<MigrationRecord>,
}

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    name: "001_initial_schema",
    sql: include_str!("../migrations/001_initial_schema.sql"),
}];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInstanceRecord {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub engine: String,
    pub minecraft_version: String,
    pub loader_version: Option<String>,
    pub description: Option<String>,
    pub world_dir: Option<String>,
    pub java_path: String,
    pub working_dir: String,
    pub mods_dir: String,
    pub config_dir: String,
    pub logs_dir: String,
    pub backup_dir: String,
    pub port: u16,
    pub ram_min_mb: u64,
    pub ram_max_mb: u64,
    pub status: String,
    pub eula_accepted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct NewServerInstanceInput {
    pub server_id: String,
    pub instance_id: String,
    pub world_id: String,
    pub name: String,
    pub engine: String,
    pub minecraft_version: String,
    pub loader_version: Option<String>,
    pub description: Option<String>,
    pub java_path: String,
    pub working_dir: String,
    pub world_dir: String,
    pub mods_dir: String,
    pub config_dir: String,
    pub logs_dir: String,
    pub backup_dir: String,
    pub port: u16,
    pub ram_min_mb: u64,
    pub ram_max_mb: u64,
}

#[derive(Debug, Clone)]
pub struct NewBackupInput<'a> {
    pub id: &'a str,
    pub instance_id: &'a str,
    pub backup_type: &'a str,
    pub archive_path: &'a str,
    pub size_bytes: u64,
    pub sha256: &'a str,
    pub verified: bool,
    pub note: Option<&'a str>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRecord {
    pub id: String,
    pub instance_id: String,
    pub instance_name: String,
    pub backup_type: String,
    pub archive_path: String,
    pub size_bytes: u64,
    pub sha256: Option<String>,
    pub verified: bool,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricPoint {
    pub id: i64,
    pub instance_id: Option<String>,
    pub cpu_percent: Option<f64>,
    pub ram_used_mb: Option<i64>,
    pub disk_free_gb: Option<f64>,
    pub player_count: Option<i64>,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDeviceRecord {
    pub id: String,
    pub device_name: String,
    pub tailscale_node_id: Option<String>,
    pub role: String,
    pub paired_at: String,
    pub last_seen_at: Option<String>,
    pub revoked: bool,
}

#[derive(Debug, Clone)]
pub struct UpsertLauncherInput {
    pub id: String,
    pub adapter_id: String,
    pub display_name: String,
    pub category: String,
    pub detected: bool,
    pub executable_path: Option<String>,
    pub data_dir: Option<String>,
    pub version: Option<String>,
}

pub struct Database {
    conn: Connection,
    path: PathBuf,
}

impl Database {
    /// Opens (or creates) an SQLite database file, configures safety pragmas,
    /// backs up the existing file when pending migrations exist, and applies migrations.
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let existed = path.exists();
        let mut conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA journal_mode = WAL;
             PRAGMA busy_timeout = 5000;",
        )?;

        ensure_migrations_table(&conn)?;
        let current = current_version(&conn)?;
        let pending: Vec<&Migration> = MIGRATIONS.iter().filter(|m| m.version > current).collect();

        if existed && !pending.is_empty() {
            let backup_name = format!(
                "{}.pre-v{}-{}.bak",
                path.file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("app.db"),
                pending.last().map(|m| m.version).unwrap_or(current),
                Utc::now().format("%Y%m%d%H%M%S")
            );
            let backup_path = path.with_file_name(backup_name);
            fs::copy(path, &backup_path)?;
        }

        apply_migrations(&mut conn, &pending)?;

        Ok(Self {
            conn,
            path: path.to_path_buf(),
        })
    }

    pub fn open_in_memory() -> Result<Self, DbError> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        ensure_migrations_table(&conn)?;
        let pending: Vec<&Migration> = MIGRATIONS.iter().collect();
        apply_migrations(&mut conn, &pending)?;
        Ok(Self {
            conn,
            path: PathBuf::from(":memory:"),
        })
    }

    pub fn summary(&self) -> Result<DatabaseSummary, DbError> {
        let schema_version = current_version(&self.conn)?;
        let table_count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            [],
            |row| row.get(0),
        )?;
        let server_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM servers", [], |row| row.get(0))?;
        let backup_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM backups", [], |row| row.get(0))?;
        let launcher_count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM launchers", [], |row| row.get(0))?;

        let mut stmt = self.conn.prepare(
            "SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC",
        )?;
        let migrations = stmt
            .query_map([], |row| {
                Ok(MigrationRecord {
                    version: row.get(0)?,
                    name: row.get(1)?,
                    applied_at: row.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(DatabaseSummary {
            path: self.path.to_string_lossy().to_string(),
            schema_version,
            table_count,
            server_count,
            backup_count,
            launcher_count,
            migrations,
        })
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, DbError> {
        let mut stmt = self
            .conn
            .prepare("SELECT value_json FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting(&self, key: &str, value_json: &str) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO settings (key, value_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![key, value_json, now],
        )?;
        Ok(())
    }

    pub fn record_event(
        &self,
        severity: &str,
        category: &str,
        message: &str,
    ) -> Result<(), DbError> {
        self.record_instance_event(severity, category, None, message)
    }

    pub fn record_instance_event(
        &self,
        severity: &str,
        category: &str,
        instance_id: Option<&str>,
        message: &str,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO events (severity, category, instance_id, message, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![severity, category, instance_id, message, now],
        )?;
        Ok(())
    }

    pub fn reconcile_stale_statuses(&self) -> Result<usize, DbError> {
        let now = Utc::now().to_rfc3339();
        let count = self.conn.execute(
            "UPDATE server_instances SET status = 'offline', updated_at = ?1 WHERE status IN ('preparing', 'starting', 'online', 'stopping')",
            params![now],
        )?;
        Ok(count)
    }

    pub fn world_dir_in_use(&self, world_dir: &str) -> Result<bool, DbError> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM worlds WHERE lower(world_dir) = lower(?1)",
            params![world_dir],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn server_name_exists(&self, name: &str) -> Result<bool, DbError> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM servers WHERE lower(trim(name)) = lower(trim(?1))",
            params![name],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn server_port_in_use(&self, port: u16) -> Result<bool, DbError> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM server_instances WHERE port = ?1",
            params![port as i64],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn create_server_instance(
        &mut self,
        input: &NewServerInstanceInput,
    ) -> Result<ServerInstanceRecord, DbError> {
        let now = Utc::now().to_rfc3339();
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO servers (id, name, engine, minecraft_version, loader_version, description, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![
                input.server_id,
                input.name,
                input.engine,
                input.minecraft_version,
                input.loader_version,
                input.description,
                now,
            ],
        )?;
        tx.execute(
            "INSERT INTO worlds (id, server_id, name, world_dir, game_mode, created_at)
             VALUES (?1, ?2, ?3, ?4, 'survival', ?5)",
            params![
                input.world_id,
                input.server_id,
                "world",
                input.world_dir,
                now,
            ],
        )?;
        tx.execute(
            "INSERT INTO server_instances (
                id, server_id, world_id, java_path, working_dir, mods_dir, config_dir, logs_dir, backup_dir,
                port, ram_min_mb, ram_max_mb, status, eula_accepted, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'offline', 0, ?13, ?13)",
            params![
                input.instance_id,
                input.server_id,
                input.world_id,
                input.java_path,
                input.working_dir,
                input.mods_dir,
                input.config_dir,
                input.logs_dir,
                input.backup_dir,
                input.port as i64,
                input.ram_min_mb as i64,
                input.ram_max_mb as i64,
                now,
            ],
        )?;
        tx.commit()?;
        self.get_server_instance(&input.instance_id)?
            .ok_or(DbError::Sqlite(rusqlite::Error::QueryReturnedNoRows))
    }

    pub fn list_server_instances(&self) -> Result<Vec<ServerInstanceRecord>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT
                si.id, si.server_id, s.name, s.engine, s.minecraft_version, s.loader_version,
                s.description, w.world_dir, si.java_path, si.working_dir, si.mods_dir,
                si.config_dir, si.logs_dir, si.backup_dir, si.port, si.ram_min_mb, si.ram_max_mb,
                si.status, si.eula_accepted, si.created_at, si.updated_at
             FROM server_instances si
             JOIN servers s ON s.id = si.server_id
             LEFT JOIN worlds w ON w.id = si.world_id
             ORDER BY si.created_at DESC",
        )?;
        let rows = stmt
            .query_map([], map_server_instance_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_server_instance(
        &self,
        instance_id: &str,
    ) -> Result<Option<ServerInstanceRecord>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT
                si.id, si.server_id, s.name, s.engine, s.minecraft_version, s.loader_version,
                s.description, w.world_dir, si.java_path, si.working_dir, si.mods_dir,
                si.config_dir, si.logs_dir, si.backup_dir, si.port, si.ram_min_mb, si.ram_max_mb,
                si.status, si.eula_accepted, si.created_at, si.updated_at
             FROM server_instances si
             JOIN servers s ON s.id = si.server_id
             LEFT JOIN worlds w ON w.id = si.world_id
             WHERE si.id = ?1",
        )?;
        let mut rows = stmt.query(params![instance_id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(map_server_instance_row(row)?))
        } else {
            Ok(None)
        }
    }

    pub fn update_server_instance_status(
        &self,
        instance_id: &str,
        status: &str,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "UPDATE server_instances SET status = ?1, updated_at = ?2 WHERE id = ?3",
            params![status, now, instance_id],
        )?;
        Ok(())
    }

    pub fn update_server_instance_eula(
        &self,
        instance_id: &str,
        accepted: bool,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "UPDATE server_instances SET eula_accepted = ?1, updated_at = ?2 WHERE id = ?3",
            params![if accepted { 1 } else { 0 }, now, instance_id],
        )?;
        Ok(())
    }

    pub fn update_server_instance_config(
        &self,
        instance_id: &str,
        port: u16,
        ram_min_mb: u64,
        ram_max_mb: u64,
        java_path: Option<&str>,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        if let Some(jp) = java_path {
            self.conn.execute(
                "UPDATE server_instances SET port = ?1, ram_min_mb = ?2, ram_max_mb = ?3, java_path = ?4, updated_at = ?5 WHERE id = ?6",
                params![port as i64, ram_min_mb as i64, ram_max_mb as i64, jp, now, instance_id],
            )?;
        } else {
            self.conn.execute(
                "UPDATE server_instances SET port = ?1, ram_min_mb = ?2, ram_max_mb = ?3, updated_at = ?4 WHERE id = ?5",
                params![port as i64, ram_min_mb as i64, ram_max_mb as i64, now, instance_id],
            )?;
        }
        Ok(())
    }

    pub fn select_world(
        &mut self,
        instance_id: &str,
        name: &str,
        dir: &str,
    ) -> Result<(), DbError> {
        let tx = self.conn.transaction()?;
        let server_id: String = tx.query_row(
            "SELECT server_id FROM server_instances WHERE id=?1",
            [instance_id],
            |r| r.get(0),
        )?;
        tx.execute("INSERT INTO worlds (id,server_id,name,world_dir,created_at) VALUES ('world-'||lower(hex(randomblob(16))),?1,?2,?3,?4) ON CONFLICT(world_dir) DO NOTHING",
            params![server_id,name,dir,Utc::now().to_rfc3339()])?;
        let id: String = tx.query_row(
            "SELECT id FROM worlds WHERE server_id=?1 AND world_dir=?2",
            params![server_id, dir],
            |r| r.get(0),
        )?;
        tx.execute(
            "UPDATE server_instances SET world_id=?1,updated_at=?2 WHERE id=?3",
            params![id, Utc::now().to_rfc3339(), instance_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn delete_server_instance_record(&mut self, instance_id: &str) -> Result<(), DbError> {
        let Some(rec) = self.get_server_instance(instance_id)? else {
            return Ok(());
        };
        let tx = self.conn.transaction()?;
        tx.execute(
            "DELETE FROM worlds WHERE server_id = ?1",
            params![rec.server_id],
        )?;
        tx.execute("DELETE FROM servers WHERE id = ?1", params![rec.server_id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn insert_backup(&self, input: &NewBackupInput<'_>) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO backups (id, instance_id, backup_type, archive_path, size_bytes, sha256, verified, note, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                input.id,
                input.instance_id,
                input.backup_type,
                input.archive_path,
                input.size_bytes as i64,
                input.sha256,
                if input.verified { 1 } else { 0 },
                input.note,
                now
            ],
        )?;
        Ok(())
    }

    pub fn list_backups(&self, instance_id: Option<&str>) -> Result<Vec<BackupRecord>, DbError> {
        let map_row = |row: &rusqlite::Row<'_>| {
            let size_i64: i64 = row.get(5)?;
            let verified_i64: i64 = row.get(7)?;
            Ok(BackupRecord {
                id: row.get(0)?,
                instance_id: row.get(1)?,
                instance_name: row.get(2)?,
                backup_type: row.get(3)?,
                archive_path: row.get(4)?,
                size_bytes: size_i64.max(0) as u64,
                sha256: row.get(6)?,
                verified: verified_i64 == 1,
                note: row.get(8)?,
                created_at: row.get(9)?,
            })
        };
        if let Some(id) = instance_id {
            let mut stmt = self.conn.prepare(
                "SELECT b.id, b.instance_id, s.name, b.backup_type, b.archive_path, b.size_bytes, b.sha256, b.verified, b.note, b.created_at
                 FROM backups b
                 JOIN server_instances si ON si.id = b.instance_id
                 JOIN servers s ON s.id = si.server_id
                 WHERE b.instance_id = ?1
                 ORDER BY b.created_at DESC",
            )?;
            let rows = stmt
                .query_map(params![id], map_row)?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT b.id, b.instance_id, s.name, b.backup_type, b.archive_path, b.size_bytes, b.sha256, b.verified, b.note, b.created_at
                 FROM backups b
                 JOIN server_instances si ON si.id = b.instance_id
                 JOIN servers s ON s.id = si.server_id
                 ORDER BY b.created_at DESC",
            )?;
            let rows = stmt
                .query_map([], map_row)?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        }
    }

    pub fn get_backup(&self, backup_id: &str) -> Result<Option<BackupRecord>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT b.id, b.instance_id, s.name, b.backup_type, b.archive_path, b.size_bytes, b.sha256, b.verified, b.note, b.created_at
             FROM backups b
             JOIN server_instances si ON si.id = b.instance_id
             JOIN servers s ON s.id = si.server_id
             WHERE b.id = ?1",
        )?;
        let mut rows = stmt.query(params![backup_id])?;
        if let Some(row) = rows.next()? {
            let size_i64: i64 = row.get(5)?;
            let verified_i64: i64 = row.get(7)?;
            Ok(Some(BackupRecord {
                id: row.get(0)?,
                instance_id: row.get(1)?,
                instance_name: row.get(2)?,
                backup_type: row.get(3)?,
                archive_path: row.get(4)?,
                size_bytes: size_i64.max(0) as u64,
                sha256: row.get(6)?,
                verified: verified_i64 == 1,
                note: row.get(8)?,
                created_at: row.get(9)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn mark_backup_verified(&self, backup_id: &str, verified: bool) -> Result<(), DbError> {
        self.conn.execute(
            "UPDATE backups SET verified = ?1 WHERE id = ?2",
            params![if verified { 1 } else { 0 }, backup_id],
        )?;
        Ok(())
    }

    pub fn delete_backup_record(&self, backup_id: &str) -> Result<(), DbError> {
        self.conn
            .execute("DELETE FROM backups WHERE id = ?1", params![backup_id])?;
        Ok(())
    }

    pub fn insert_metric(
        &self,
        instance_id: Option<&str>,
        cpu_percent: Option<f64>,
        ram_used_mb: i64,
        disk_free_gb: Option<f64>,
        player_count: Option<i64>,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO metrics (instance_id, cpu_percent, ram_used_mb, disk_free_gb, player_count, recorded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![instance_id, cpu_percent, ram_used_mb, disk_free_gb, player_count, now],
        )?;
        // Keep table bounded to last 240 rows for low disk overhead.
        self.conn.execute(
            "DELETE FROM metrics WHERE id NOT IN (SELECT id FROM metrics ORDER BY id DESC LIMIT 240)",
            [],
        )?;
        Ok(())
    }

    pub fn list_recent_metrics(&self, limit: usize) -> Result<Vec<MetricPoint>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, instance_id, cpu_percent, ram_used_mb, disk_free_gb, player_count, recorded_at
             FROM metrics ORDER BY id DESC LIMIT ?1",
        )?;
        let mut rows = stmt
            .query_map(params![limit.clamp(1, 240) as i64], |row| {
                Ok(MetricPoint {
                    id: row.get(0)?,
                    instance_id: row.get(1)?,
                    cpu_percent: row.get(2)?,
                    ram_used_mb: row.get(3)?,
                    disk_free_gb: row.get(4)?,
                    player_count: row.get(5)?,
                    recorded_at: row.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows.reverse();
        Ok(rows)
    }

    pub fn upsert_launcher(&self, input: &UpsertLauncherInput) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO launchers (id, adapter_id, display_name, category, detected, executable_path, data_dir, version, last_checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(adapter_id) DO UPDATE SET
               display_name = excluded.display_name,
               category = excluded.category,
               detected = excluded.detected,
               executable_path = excluded.executable_path,
               data_dir = excluded.data_dir,
               version = excluded.version,
               last_checked_at = excluded.last_checked_at",
            params![
                input.id,
                input.adapter_id,
                input.display_name,
                input.category,
                if input.detected { 1 } else { 0 },
                input.executable_path,
                input.data_dir,
                input.version,
                now
            ],
        )?;
        Ok(())
    }

    pub fn list_remote_devices(&self) -> Result<Vec<RemoteDeviceRecord>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, device_name, tailscale_node_id, role, paired_at, last_seen_at, revoked
             FROM remote_devices ORDER BY paired_at DESC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                let revoked_i64: i64 = row.get(6)?;
                Ok(RemoteDeviceRecord {
                    id: row.get(0)?,
                    device_name: row.get(1)?,
                    tailscale_node_id: row.get(2)?,
                    role: row.get(3)?,
                    paired_at: row.get(4)?,
                    last_seen_at: row.get(5)?,
                    revoked: revoked_i64 == 1,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn add_remote_device(
        &self,
        id: &str,
        device_name: &str,
        tailscale_node_id: Option<&str>,
        role: &str,
    ) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO remote_devices (id, device_name, tailscale_node_id, role, paired_at, revoked)
             VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params![id, device_name, tailscale_node_id, role, now],
        )?;
        Ok(())
    }

    pub fn revoke_remote_device(&self, id: &str) -> Result<(), DbError> {
        self.conn.execute(
            "UPDATE remote_devices SET revoked = 1 WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }
}

fn map_server_instance_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ServerInstanceRecord> {
    let port_i64: i64 = row.get(14)?;
    let ram_min_i64: i64 = row.get(15)?;
    let ram_max_i64: i64 = row.get(16)?;
    let eula_int: i64 = row.get(18)?;
    Ok(ServerInstanceRecord {
        id: row.get(0)?,
        server_id: row.get(1)?,
        name: row.get(2)?,
        engine: row.get(3)?,
        minecraft_version: row.get(4)?,
        loader_version: row.get(5)?,
        description: row.get(6)?,
        world_dir: row.get(7)?,
        java_path: row.get(8)?,
        working_dir: row.get(9)?,
        mods_dir: row.get(10)?,
        config_dir: row.get(11)?,
        logs_dir: row.get(12)?,
        backup_dir: row.get(13)?,
        port: port_i64.clamp(0, u16::MAX as i64) as u16,
        ram_min_mb: ram_min_i64.max(0) as u64,
        ram_max_mb: ram_max_i64.max(0) as u64,
        status: row.get(17)?,
        eula_accepted: eula_int == 1,
        created_at: row.get(19)?,
        updated_at: row.get(20)?,
    })
}

fn ensure_migrations_table(conn: &Connection) -> Result<(), DbError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )?;
    Ok(())
}

fn current_version(conn: &Connection) -> Result<i64, DbError> {
    let ver: Option<i64> =
        conn.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })?;
    Ok(ver.unwrap_or(0))
}

fn apply_migrations(conn: &mut Connection, pending: &[&Migration]) -> Result<(), DbError> {
    for migration in pending {
        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        let now = Utc::now().to_rfc3339();
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            params![migration.version, migration.name, now],
        )?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_create_all_required_tables() {
        let db = Database::open_in_memory().unwrap();
        let summary = db.summary().unwrap();
        assert_eq!(summary.schema_version, 1);
        assert_eq!(summary.migrations.len(), 1);

        let expected = [
            "servers",
            "server_instances",
            "worlds",
            "profiles",
            "mods",
            "players",
            "backups",
            "metrics",
            "events",
            "tasks",
            "settings",
            "remote_devices",
            "launchers",
            "launcher_instances",
            "launcher_capabilities",
            "launcher_profiles",
            "game_sessions",
            "server_connections",
            "compatibility_results",
        ];
        for table in expected {
            let exists: i64 = db
                .connection()
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                    params![table],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(exists, 1, "missing table: {table}");
        }
    }

    #[test]
    fn settings_roundtrip_and_foreign_keys_enforced() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(
            db.get_setting("performance_mode").unwrap().as_deref(),
            Some("\"performance\"")
        );
        db.set_setting("performance_mode", "\"balanced\"").unwrap();
        assert_eq!(
            db.get_setting("performance_mode").unwrap().as_deref(),
            Some("\"balanced\"")
        );

        let fk_err = db.connection().execute(
            "INSERT INTO server_instances (
                id, server_id, java_path, working_dir, mods_dir, config_dir, logs_dir, backup_dir,
                port, ram_min_mb, ram_max_mb, created_at, updated_at
             ) VALUES ('i1', 'missing-server', 'java', 'w', 'm', 'c', 'l', 'b', 25565, 1024, 2048, 't', 't')",
            [],
        );
        assert!(fk_err.is_err(), "foreign key constraint must fail");
    }

    #[test]
    fn file_database_reopen_is_idempotent() {
        let dir = std::env::temp_dir().join(format!("msm-db-test-{}", uuid::Uuid::new_v4()));
        let db_path = dir.join("app.db");
        {
            let db = Database::open(&db_path).unwrap();
            db.record_event("info", "test", "hello").unwrap();
            assert_eq!(db.summary().unwrap().schema_version, 1);
        }
        {
            let db = Database::open(&db_path).unwrap();
            let summary = db.summary().unwrap();
            assert_eq!(summary.schema_version, 1);
            assert_eq!(summary.migrations.len(), 1);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn server_instance_crud_and_uniqueness() {
        let mut db = Database::open_in_memory().unwrap();
        let input = NewServerInstanceInput {
            server_id: "srv-1".to_string(),
            instance_id: "inst-1".to_string(),
            world_id: "world-1".to_string(),
            name: "Fabric Survival".to_string(),
            engine: "fabric".to_string(),
            minecraft_version: "1.21.11".to_string(),
            loader_version: Some("0.20.1".to_string()),
            description: Some("Phase 2 test".to_string()),
            java_path: "java".to_string(),
            working_dir: "C:\\servers\\s1".to_string(),
            world_dir: "C:\\servers\\s1\\world".to_string(),
            mods_dir: "C:\\servers\\s1\\mods".to_string(),
            config_dir: "C:\\servers\\s1\\config".to_string(),
            logs_dir: "C:\\servers\\s1\\logs".to_string(),
            backup_dir: "C:\\servers\\s1\\backups".to_string(),
            port: 25565,
            ram_min_mb: 1024,
            ram_max_mb: 3072,
        };
        let created = db.create_server_instance(&input).unwrap();
        assert_eq!(created.name, "Fabric Survival");
        assert!(!created.eula_accepted);
        assert!(db.world_dir_in_use("C:\\servers\\s1\\world").unwrap());

        db.select_world("inst-1", "Second", r"C:\servers\s1\Second")
            .unwrap();
        assert_eq!(
            db.get_server_instance("inst-1")
                .unwrap()
                .unwrap()
                .world_dir
                .as_deref(),
            Some(r"C:\servers\s1\Second")
        );
        db.select_world("inst-1", "world", &input.world_dir)
            .unwrap();
        assert_eq!(
            db.get_server_instance("inst-1").unwrap().unwrap().world_dir,
            Some(input.world_dir.clone())
        );
        db.update_server_instance_eula("inst-1", true).unwrap();
        db.update_server_instance_status("inst-1", "online")
            .unwrap();
        let fetched = db.get_server_instance("inst-1").unwrap().unwrap();
        assert!(fetched.eula_accepted);
        assert_eq!(fetched.status, "online");

        assert_eq!(db.reconcile_stale_statuses().unwrap(), 1);
        let after_reconcile = db.get_server_instance("inst-1").unwrap().unwrap();
        assert_eq!(after_reconcile.status, "offline");

        db.delete_server_instance_record("inst-1").unwrap();
        assert!(db.list_server_instances().unwrap().is_empty());
    }
}
