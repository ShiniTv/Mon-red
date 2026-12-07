-- MON-RED 2.0: Evolución integral de esquema (Topología, Multi-protocolo, SNMP, Agente, Auditoría Continua, Syslog y Alertas Confiables)

-- 1. Perfiles SNMP (v2c / v3)
CREATE TABLE IF NOT EXISTS snmp_profiles (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    version TEXT NOT NULL DEFAULT 'v2c' CHECK (version IN ('v2c', 'v3')),
    community TEXT,
    v3_username TEXT,
    v3_auth_protocol TEXT,
    v3_auth_password TEXT,
    port INTEGER NOT NULL DEFAULT 161,
    timeout_ms INTEGER NOT NULL DEFAULT 2500,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. Reconstruir tabla devices con nuevos tipos, estados, topología padre-hijo, SNMP y agente
CREATE TABLE devices_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    asset_tag TEXT UNIQUE,
    hostname TEXT NOT NULL,
    display_name TEXT NOT NULL,
    device_type TEXT NOT NULL CHECK (
        device_type IN (
            'server', 'workstation', 'router', 'switch', 'firewall',
            'ap', 'ups', 'nas', 'pos', 'printer', 'fiscal_printer',
            'dvr', 'camera', 'phone_ip', 'other'
        )
    ),
    ip_address TEXT NOT NULL UNIQUE,
    mac_address TEXT,
    vendor TEXT,
    os_info TEXT,
    department TEXT,
    location TEXT,
    site_name TEXT,
    assigned_user TEXT,
    criticality TEXT NOT NULL DEFAULT 'normal' CHECK (criticality IN ('critical', 'high', 'normal')),
    status TEXT NOT NULL DEFAULT 'unknown' CHECK (
        status IN ('online', 'degraded', 'offline', 'unreachable', 'maintenance', 'unknown')
    ),
    check_method TEXT NOT NULL DEFAULT 'icmp_and_tcp' CHECK (
        check_method IN ('icmp_and_tcp', 'icmp', 'tcp', 'http', 'snmp', 'agent')
    ),
    tcp_ports_json TEXT NOT NULL DEFAULT '[3389,445,22]',
    expected_ports_json TEXT,
    check_interval_sec INTEGER NOT NULL DEFAULT 30,
    fail_threshold INTEGER NOT NULL DEFAULT 3,
    degraded_latency_ms REAL,
    packet_loss_threshold_pct REAL NOT NULL DEFAULT 25.0,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    flapping_count INTEGER NOT NULL DEFAULT 0,
    last_state_change_at TEXT,
    last_seen_at TEXT,
    last_checked_at TEXT,
    last_latency_ms REAL,
    last_jitter_ms REAL,
    last_packet_loss_pct REAL,
    last_method_used TEXT,
    parent_device_id TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    maintenance_until TEXT,
    snmp_enabled INTEGER NOT NULL DEFAULT 0,
    snmp_profile_id TEXT,
    agent_token_hash TEXT UNIQUE,
    agent_last_seen_at TEXT,
    agent_version TEXT,
    notes TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (parent_device_id) REFERENCES devices_v2(id) ON DELETE SET NULL,
    FOREIGN KEY (snmp_profile_id) REFERENCES snmp_profiles(id) ON DELETE SET NULL
);

INSERT INTO devices_v2 (
    id, asset_tag, hostname, display_name, device_type, ip_address,
    mac_address, vendor, os_info, department, location, assigned_user,
    criticality, status, check_method, tcp_ports_json, check_interval_sec,
    fail_threshold, consecutive_failures, last_seen_at, last_checked_at,
    last_latency_ms, last_method_used, notes, is_enabled, created_at, updated_at
)
SELECT
    id, asset_tag, hostname, display_name, device_type, ip_address,
    mac_address, vendor, os_info, department, location, assigned_user,
    criticality, status, check_method, tcp_ports_json, check_interval_sec,
    fail_threshold, consecutive_failures, last_seen_at, last_checked_at,
    last_latency_ms, last_method_used, notes, is_enabled, created_at, updated_at
FROM devices;

DROP TABLE devices;
ALTER TABLE devices_v2 RENAME TO devices;

CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
CREATE INDEX IF NOT EXISTS idx_devices_type ON devices(device_type);
CREATE INDEX IF NOT EXISTS idx_devices_criticality ON devices(criticality);
CREATE INDEX IF NOT EXISTS idx_devices_parent ON devices(parent_device_id);
CREATE INDEX IF NOT EXISTS idx_devices_site ON devices(site_name);

-- 3. Ampliar check_results con pérdida de paquetes y jitter
ALTER TABLE check_results ADD COLUMN packet_loss_pct REAL;
ALTER TABLE check_results ADD COLUMN jitter_ms REAL;

-- 4. Servicios / sondas específicas por equipo (TCP, HTTP, HTTPS, TLS, DNS)
CREATE TABLE IF NOT EXISTS device_services (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    service_type TEXT NOT NULL CHECK (service_type IN ('tcp', 'http', 'https', 'dns', 'tls')),
    target TEXT NOT NULL,
    expected_status INTEGER,
    expected_keyword TEXT,
    ssl_warn_days INTEGER NOT NULL DEFAULT 15,
    is_critical INTEGER NOT NULL DEFAULT 1,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('online', 'degraded', 'offline', 'unknown')),
    last_latency_ms REAL,
    last_error TEXT,
    ssl_days_remaining INTEGER,
    ssl_expires_at TEXT,
    ssl_subject TEXT,
    last_checked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_device_services_device ON device_services(device_id);

-- 5. Reconstruir incidents con nuevos tipos, severidad warning, correlación y escalamiento
CREATE TABLE incidents_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    incident_type TEXT NOT NULL DEFAULT 'device_down',
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'warning', 'normal')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
    title TEXT NOT NULL,
    root_incident_id TEXT,
    suppressed_children_count INTEGER NOT NULL DEFAULT 0,
    details_json TEXT,
    escalation_level INTEGER NOT NULL DEFAULT 0,
    last_notified_at TEXT,
    started_at TEXT NOT NULL,
    acknowledged_at TEXT,
    acknowledged_by TEXT,
    resolved_at TEXT,
    resolved_by TEXT,
    resolution_note TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (root_incident_id) REFERENCES incidents_v2(id) ON DELETE SET NULL,
    FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO incidents_v2 (
    id, device_id, severity, status, title, started_at,
    acknowledged_at, acknowledged_by, resolved_at, resolution_note
)
SELECT
    id, device_id, severity, status, title, started_at,
    acknowledged_at, acknowledged_by, resolved_at, resolution_note
FROM incidents;

DROP TABLE incidents;
ALTER TABLE incidents_v2 RENAME TO incidents;

CREATE INDEX IF NOT EXISTS idx_incidents_device_status ON incidents(device_id, status);
CREATE INDEX IF NOT EXISTS idx_incidents_started_at ON incidents(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_type ON incidents(incident_type);

-- 6. Reconstruir alert_channels para soportar WhatsApp y nivel de escalamiento
CREATE TABLE alert_channels_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    channel_type TEXT NOT NULL CHECK (channel_type IN ('telegram', 'webhook', 'email', 'whatsapp')),
    config_json TEXT NOT NULL,
    min_criticality TEXT NOT NULL DEFAULT 'high' CHECK (min_criticality IN ('critical', 'high', 'warning', 'normal')),
    escalation_level INTEGER NOT NULL DEFAULT 1,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

INSERT INTO alert_channels_v2 (
    id, name, channel_type, config_json, min_criticality, is_enabled, created_at, updated_at
)
SELECT
    id, name, channel_type, config_json, min_criticality, is_enabled, created_at, updated_at
FROM alert_channels;

DROP TABLE alert_channels;
ALTER TABLE alert_channels_v2 RENAME TO alert_channels;

-- 7. Reglas de enrutamiento de alertas y escalamiento
CREATE TABLE IF NOT EXISTS alert_rules (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    event_types_json TEXT NOT NULL DEFAULT '["device_down","device_degraded","service_down","ssl_expiring","metric_threshold","rogue_host","mac_change","port_drift","syslog_alert"]',
    device_types_json TEXT NOT NULL DEFAULT '[]',
    departments_json TEXT NOT NULL DEFAULT '[]',
    min_criticality TEXT NOT NULL DEFAULT 'normal' CHECK (min_criticality IN ('critical', 'high', 'warning', 'normal')),
    escalation_after_min INTEGER NOT NULL DEFAULT 0,
    renotify_interval_min INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (channel_id) REFERENCES alert_channels(id) ON DELETE CASCADE
);

-- 8. Cola persistente de entregas de alertas con reintentos
CREATE TABLE IF NOT EXISTS alert_deliveries (
    id TEXT PRIMARY KEY NOT NULL,
    incident_id TEXT,
    channel_id TEXT NOT NULL,
    channel_name TEXT NOT NULL,
    channel_type TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    html_body TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 4,
    next_retry_at TEXT NOT NULL,
    sent_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (channel_id) REFERENCES alert_channels(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_status_retry ON alert_deliveries(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_created ON alert_deliveries(created_at DESC);

-- 9. Ventanas de mantenimiento programadas
CREATE TABLE IF NOT EXISTS maintenance_windows (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    device_id TEXT,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekly')),
    weekday INTEGER,
    start_time TEXT,
    end_time TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

-- 10. Telemetría profunda (SNMP y Agente) + Interfaces de red + Umbrales
CREATE TABLE IF NOT EXISTS device_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('snmp', 'agent')),
    collected_at TEXT NOT NULL,
    cpu_pct REAL,
    mem_pct REAL,
    disk_max_pct REAL,
    uptime_sec INTEGER,
    temp_c REAL,
    toner_pct REAL,
    battery_pct REAL,
    power_status TEXT,
    payload_json TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_device_metrics_device_time ON device_metrics(device_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS device_interfaces (
    device_id TEXT NOT NULL,
    if_index INTEGER NOT NULL,
    name TEXT NOT NULL,
    descr TEXT,
    admin_status TEXT NOT NULL DEFAULT 'up',
    oper_status TEXT NOT NULL DEFAULT 'unknown',
    speed_bps INTEGER,
    in_bps REAL,
    out_bps REAL,
    in_errors INTEGER NOT NULL DEFAULT 0,
    out_errors INTEGER NOT NULL DEFAULT 0,
    last_in_octets INTEGER,
    last_out_octets INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (device_id, if_index),
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS metric_thresholds (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT,
    metric_key TEXT NOT NULL CHECK (metric_key IN ('cpu_pct', 'mem_pct', 'disk_max_pct', 'battery_pct', 'toner_pct', 'temp_c')),
    warn_value REAL NOT NULL,
    crit_value REAL NOT NULL,
    comparison TEXT NOT NULL DEFAULT 'gt' CHECK (comparison IN ('gt', 'lt')),
    is_enabled INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO metric_thresholds (id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled) VALUES
    ('default-cpu', NULL, 'cpu_pct', 85.0, 95.0, 'gt', 1),
    ('default-mem', NULL, 'mem_pct', 85.0, 95.0, 'gt', 1),
    ('default-disk', NULL, 'disk_max_pct', 85.0, 95.0, 'gt', 1),
    ('default-battery', NULL, 'battery_pct', 40.0, 20.0, 'lt', 1),
    ('default-toner', NULL, 'toner_pct', 15.0, 5.0, 'lt', 1),
    ('default-temp', NULL, 'temp_c', 75.0, 85.0, 'gt', 1);

-- 11. Auditoría continua de red (Escaneos programados, Instantáneas, Hallazgos de seguridad)
CREATE TABLE IF NOT EXISTS scan_schedules (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    cidr TEXT NOT NULL,
    ports_json TEXT NOT NULL DEFAULT '[22,80,443,445,3389,554,9100,1433,3306,5432,8080,8291]',
    interval_min INTEGER NOT NULL DEFAULT 30,
    alert_on_rogue INTEGER NOT NULL DEFAULT 1,
    alert_on_mac_change INTEGER NOT NULL DEFAULT 1,
    alert_on_port_drift INTEGER NOT NULL DEFAULT 1,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scan_snapshots (
    id TEXT PRIMARY KEY NOT NULL,
    cidr TEXT NOT NULL,
    scanned_hosts INTEGER NOT NULL,
    active_hosts_count INTEGER NOT NULL,
    rogue_count INTEGER NOT NULL DEFAULT 0,
    changes_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL,
    hosts_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scan_snapshots_created ON scan_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS network_findings (
    id TEXT PRIMARY KEY NOT NULL,
    finding_type TEXT NOT NULL CHECK (finding_type IN ('rogue_host', 'mac_change', 'port_drift', 'ip_conflict')),
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'warning', 'normal')),
    ip_address TEXT NOT NULL,
    mac_address TEXT,
    hostname TEXT,
    device_id TEXT,
    summary TEXT NOT NULL,
    details_json TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'ignored')),
    detected_at TEXT NOT NULL,
    resolved_at TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_network_findings_status ON network_findings(status, detected_at DESC);

-- 12. Receptor Syslog y reglas
CREATE TABLE IF NOT EXISTS syslog_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at TEXT NOT NULL,
    source_ip TEXT NOT NULL,
    device_id TEXT,
    facility INTEGER NOT NULL DEFAULT 1,
    severity INTEGER NOT NULL DEFAULT 6,
    severity_label TEXT NOT NULL DEFAULT 'info',
    hostname TEXT,
    app_name TEXT,
    message TEXT NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_syslog_events_time ON syslog_events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_syslog_events_device ON syslog_events(device_id, received_at DESC);

CREATE TABLE IF NOT EXISTS syslog_rules (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    pattern TEXT NOT NULL,
    max_severity INTEGER NOT NULL DEFAULT 3,
    alert_criticality TEXT NOT NULL DEFAULT 'high' CHECK (alert_criticality IN ('critical', 'high', 'warning', 'normal')),
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

-- 13. Bitácora forense con diffs y cadena SHA-256
ALTER TABLE audit_logs ADD COLUMN before_json TEXT;
ALTER TABLE audit_logs ADD COLUMN after_json TEXT;
ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_logs ADD COLUMN entry_hash TEXT;

-- 14. Reportes programados
CREATE TABLE IF NOT EXISTS scheduled_reports (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    report_type TEXT NOT NULL CHECK (report_type IN ('executive', 'security', 'remote')),
    channel_id TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly')),
    weekday INTEGER,
    hour_utc INTEGER NOT NULL DEFAULT 12,
    last_sent_at TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (channel_id) REFERENCES alert_channels(id) ON DELETE CASCADE
);
