-- Minecraft Server Manager - Initial Schema (v1)
-- Covers all core tables specified in Master Prompt Section 14.
-- Never store plaintext passwords, Microsoft tokens, or API keys in SQLite.

CREATE TABLE IF NOT EXISTS servers (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    engine TEXT NOT NULL,
    minecraft_version TEXT NOT NULL,
    loader_version TEXT,
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    engine TEXT NOT NULL,
    minecraft_version TEXT NOT NULL,
    recommended_ram_mb INTEGER NOT NULL CHECK (recommended_ram_mb >= 512),
    view_distance INTEGER NOT NULL DEFAULT 8 CHECK (view_distance BETWEEN 2 AND 32),
    simulation_distance INTEGER NOT NULL DEFAULT 6 CHECK (simulation_distance BETWEEN 2 AND 32),
    settings_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worlds (
    id TEXT PRIMARY KEY NOT NULL,
    server_id TEXT,
    name TEXT NOT NULL,
    world_dir TEXT NOT NULL UNIQUE,
    seed TEXT,
    game_mode TEXT NOT NULL DEFAULT 'survival',
    size_bytes INTEGER,
    last_played_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS server_instances (
    id TEXT PRIMARY KEY NOT NULL,
    server_id TEXT NOT NULL,
    world_id TEXT,
    profile_id TEXT,
    java_path TEXT NOT NULL,
    working_dir TEXT NOT NULL UNIQUE,
    mods_dir TEXT NOT NULL,
    config_dir TEXT NOT NULL,
    logs_dir TEXT NOT NULL,
    backup_dir TEXT NOT NULL,
    port INTEGER NOT NULL UNIQUE CHECK (port BETWEEN 1 AND 65535),
    ram_min_mb INTEGER NOT NULL CHECK (ram_min_mb >= 512),
    ram_max_mb INTEGER NOT NULL CHECK (ram_max_mb >= ram_min_mb),
    status TEXT NOT NULL DEFAULT 'offline',
    eula_accepted INTEGER NOT NULL DEFAULT 0 CHECK (eula_accepted IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (server_id) REFERENCES servers(id) ON DELETE CASCADE,
    FOREIGN KEY (world_id) REFERENCES worlds(id) ON DELETE SET NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS mods (
    id TEXT PRIMARY KEY NOT NULL,
    instance_id TEXT NOT NULL,
    mod_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    author TEXT,
    side TEXT NOT NULL DEFAULT 'unknown',
    minecraft_version TEXT,
    loader TEXT,
    source_url TEXT,
    license TEXT,
    sha256 TEXT,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    installed_at TEXT NOT NULL,
    UNIQUE (instance_id, mod_id),
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY NOT NULL,
    instance_id TEXT NOT NULL,
    username TEXT NOT NULL,
    uuid TEXT,
    whitelisted INTEGER NOT NULL DEFAULT 0 CHECK (whitelisted IN (0, 1)),
    is_operator INTEGER NOT NULL DEFAULT 0 CHECK (is_operator IN (0, 1)),
    last_seen_at TEXT,
    UNIQUE (instance_id, username),
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS backups (
    id TEXT PRIMARY KEY NOT NULL,
    instance_id TEXT NOT NULL,
    world_id TEXT,
    backup_type TEXT NOT NULL,
    archive_path TEXT NOT NULL UNIQUE,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT,
    verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
    note TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE CASCADE,
    FOREIGN KEY (world_id) REFERENCES worlds(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT,
    cpu_percent REAL,
    ram_used_mb INTEGER,
    disk_free_gb REAL,
    player_count INTEGER,
    tps REAL,
    mspt REAL,
    recorded_at TEXT NOT NULL,
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    severity TEXT NOT NULL DEFAULT 'info',
    category TEXT NOT NULL,
    instance_id TEXT,
    message TEXT NOT NULL,
    details_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    task_type TEXT NOT NULL,
    status TEXT NOT NULL,
    progress_percent REAL,
    instance_id TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (instance_id) REFERENCES server_instances(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS remote_devices (
    id TEXT PRIMARY KEY NOT NULL,
    device_name TEXT NOT NULL,
    tailscale_node_id TEXT UNIQUE,
    role TEXT NOT NULL DEFAULT 'viewer',
    paired_at TEXT NOT NULL,
    last_seen_at TEXT,
    revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1))
);

CREATE TABLE IF NOT EXISTS launchers (
    id TEXT PRIMARY KEY NOT NULL,
    adapter_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('minecraft_launcher', 'solo_play', 'custom')),
    detected INTEGER NOT NULL DEFAULT 0 CHECK (detected IN (0, 1)),
    executable_path TEXT,
    data_dir TEXT,
    version TEXT,
    last_checked_at TEXT
);

CREATE TABLE IF NOT EXISTS launcher_capabilities (
    launcher_id TEXT NOT NULL,
    capability TEXT NOT NULL,
    supported INTEGER NOT NULL CHECK (supported IN (0, 1)),
    notes TEXT,
    PRIMARY KEY (launcher_id, capability),
    FOREIGN KEY (launcher_id) REFERENCES launchers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS launcher_instances (
    id TEXT PRIMARY KEY NOT NULL,
    launcher_id TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    minecraft_version TEXT,
    loader TEXT,
    loader_version TEXT,
    instance_dir TEXT,
    last_scanned_at TEXT NOT NULL,
    UNIQUE (launcher_id, external_id),
    FOREIGN KEY (launcher_id) REFERENCES launchers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS launcher_profiles (
    id TEXT PRIMARY KEY NOT NULL,
    launcher_id TEXT NOT NULL,
    profile_name TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    notes TEXT,
    UNIQUE (launcher_id, profile_name),
    FOREIGN KEY (launcher_id) REFERENCES launchers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    launcher_instance_id TEXT,
    server_instance_id TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    exit_code INTEGER,
    FOREIGN KEY (launcher_instance_id) REFERENCES launcher_instances(id) ON DELETE SET NULL,
    FOREIGN KEY (server_instance_id) REFERENCES server_instances(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS server_connections (
    id TEXT PRIMARY KEY NOT NULL,
    launcher_instance_id TEXT NOT NULL,
    server_instance_id TEXT NOT NULL,
    last_connected_at TEXT,
    UNIQUE (launcher_instance_id, server_instance_id),
    FOREIGN KEY (launcher_instance_id) REFERENCES launcher_instances(id) ON DELETE CASCADE,
    FOREIGN KEY (server_instance_id) REFERENCES server_instances(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS compatibility_results (
    id TEXT PRIMARY KEY NOT NULL,
    server_instance_id TEXT,
    launcher_instance_id TEXT,
    check_kind TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('compatible', 'warning', 'incompatible', 'unknown')),
    summary TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    FOREIGN KEY (server_instance_id) REFERENCES server_instances(id) ON DELETE CASCADE,
    FOREIGN KEY (launcher_instance_id) REFERENCES launcher_instances(id) ON DELETE CASCADE
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_metrics_recorded_at ON metrics(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_backups_instance_created ON backups(instance_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_launcher_instances_launcher ON launcher_instances(launcher_id);
CREATE INDEX IF NOT EXISTS idx_mods_instance ON mods(instance_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

-- Seed safe default presets (no server/user data created)
INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES
    ('performance_mode', '"performance"', '2026-12-28T00:00:00Z'),
    ('ui_sound_enabled', 'false', '2026-12-28T00:00:00Z'),
    ('remote_enabled', 'false', '2026-12-28T00:00:00Z');
