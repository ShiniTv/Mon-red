-- MON-RED: Esquema inicial SQLite (WAL mode)

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'technician', 'auditor')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    client_ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY NOT NULL,
    asset_tag TEXT UNIQUE,
    hostname TEXT NOT NULL,
    display_name TEXT NOT NULL,
    device_type TEXT NOT NULL CHECK (
        device_type IN ('server', 'workstation', 'pos', 'printer', 'fiscal_printer', 'dvr', 'camera', 'other')
    ),
    ip_address TEXT NOT NULL UNIQUE,
    mac_address TEXT,
    vendor TEXT,
    os_info TEXT,
    department TEXT,
    location TEXT,
    assigned_user TEXT,
    criticality TEXT NOT NULL DEFAULT 'normal' CHECK (criticality IN ('critical', 'high', 'normal')),
    status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('online', 'degraded', 'offline', 'maintenance', 'unknown')),
    check_method TEXT NOT NULL DEFAULT 'icmp_and_tcp' CHECK (check_method IN ('icmp_and_tcp', 'icmp', 'tcp')),
    tcp_ports_json TEXT NOT NULL DEFAULT '[3389,445,22]',
    check_interval_sec INTEGER NOT NULL DEFAULT 30,
    fail_threshold INTEGER NOT NULL DEFAULT 3,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_seen_at TEXT,
    last_checked_at TEXT,
    last_latency_ms REAL,
    last_method_used TEXT,
    notes TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
CREATE INDEX IF NOT EXISTS idx_devices_type ON devices(device_type);
CREATE INDEX IF NOT EXISTS idx_devices_criticality ON devices(criticality);

CREATE TABLE IF NOT EXISTS device_remote_access (
    device_id TEXT PRIMARY KEY NOT NULL,
    teamviewer_id TEXT,
    anydesk_id TEXT,
    rustdesk_id TEXT,
    rdp_enabled INTEGER NOT NULL DEFAULT 0,
    rdp_port INTEGER NOT NULL DEFAULT 3389,
    rdp_username TEXT,
    ssh_enabled INTEGER NOT NULL DEFAULT 0,
    ssh_port INTEGER NOT NULL DEFAULT 22,
    ssh_username TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS check_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('online', 'degraded', 'offline')),
    latency_ms REAL,
    method_used TEXT NOT NULL,
    error_detail TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_check_results_device_time ON check_results(device_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_check_results_checked_at ON check_results(checked_at);

CREATE TABLE IF NOT EXISTS daily_uptime_stats (
    device_id TEXT NOT NULL,
    stat_date TEXT NOT NULL,
    checks_total INTEGER NOT NULL DEFAULT 0,
    checks_ok INTEGER NOT NULL DEFAULT 0,
    checks_degraded INTEGER NOT NULL DEFAULT 0,
    checks_offline INTEGER NOT NULL DEFAULT 0,
    avg_latency_ms REAL,
    max_latency_ms REAL,
    PRIMARY KEY (device_id, stat_date),
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'normal')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
    title TEXT NOT NULL,
    started_at TEXT NOT NULL,
    acknowledged_at TEXT,
    acknowledged_by TEXT,
    resolved_at TEXT,
    resolution_note TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_device_status ON incidents(device_id, status);
CREATE INDEX IF NOT EXISTS idx_incidents_started_at ON incidents(started_at DESC);

CREATE TABLE IF NOT EXISTS alert_channels (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram', 'webhook', 'email')),
    config_json TEXT NOT NULL,
    min_criticality TEXT NOT NULL DEFAULT 'high' CHECK (min_criticality IN ('critical', 'high', 'normal')),
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id TEXT,
    actor_username TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    metadata_json TEXT,
    client_ip TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
