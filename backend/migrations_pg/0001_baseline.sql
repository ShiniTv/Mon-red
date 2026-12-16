-- MON-RED PostgreSQL baseline (equivalent to SQLite migrations 0001–0020).
-- Fresh Postgres installs apply this single file instead of backend/migrations/*.sql.

BEGIN;

-- ---------------------------------------------------------------------------
-- Core auth & settings
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
);

CREATE UNIQUE INDEX idx_users_username_lower ON users (LOWER(username));

CREATE TABLE sessions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    client_ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX idx_sessions_user_id ON sessions(user_id);

CREATE TABLE app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE roles (
    id TEXT PRIMARY KEY NOT NULL,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE role_permissions (
    role_key TEXT NOT NULL,
    permission TEXT NOT NULL,
    PRIMARY KEY (role_key, permission),
    FOREIGN KEY (role_key) REFERENCES roles(key) ON DELETE CASCADE
);

CREATE TABLE user_permission_overrides (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('grant', 'deny')),
    PRIMARY KEY (user_id, permission)
);

CREATE TABLE login_rate_limits (
    rate_key TEXT PRIMARY KEY NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    window_start TEXT NOT NULL,
    locked_until TEXT
);

-- ---------------------------------------------------------------------------
-- SNMP & devices
-- ---------------------------------------------------------------------------

CREATE TABLE snmp_profiles (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE,
    version TEXT NOT NULL DEFAULT 'v2c' CHECK (version IN ('v2c', 'v3')),
    community TEXT,
    v3_username TEXT,
    v3_auth_protocol TEXT,
    v3_auth_password TEXT,
    v3_priv_protocol TEXT,
    v3_priv_password TEXT,
    port INTEGER NOT NULL DEFAULT 161,
    timeout_ms INTEGER NOT NULL DEFAULT 2500,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE devices (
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
    degraded_latency_ms DOUBLE PRECISION,
    packet_loss_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 25.0,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    flapping_count INTEGER NOT NULL DEFAULT 0,
    last_state_change_at TEXT,
    last_seen_at TEXT,
    last_checked_at TEXT,
    last_latency_ms DOUBLE PRECISION,
    last_jitter_ms DOUBLE PRECISION,
    last_packet_loss_pct DOUBLE PRECISION,
    last_method_used TEXT,
    parent_device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    maintenance_until TEXT,
    snmp_enabled INTEGER NOT NULL DEFAULT 0,
    snmp_profile_id TEXT REFERENCES snmp_profiles(id) ON DELETE SET NULL,
    agent_token_hash TEXT UNIQUE,
    agent_last_seen_at TEXT,
    agent_version TEXT,
    notes TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_devices_status ON devices(status);
CREATE INDEX idx_devices_type ON devices(device_type);
CREATE INDEX idx_devices_criticality ON devices(criticality);
CREATE INDEX idx_devices_parent ON devices(parent_device_id);
CREATE INDEX idx_devices_site ON devices(site_name);

CREATE TABLE device_remote_access (
    device_id TEXT PRIMARY KEY NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    teamviewer_id TEXT,
    anydesk_id TEXT,
    rustdesk_id TEXT,
    teamviewer_password TEXT,
    anydesk_password TEXT,
    rustdesk_password TEXT,
    rdp_enabled INTEGER NOT NULL DEFAULT 0,
    rdp_port INTEGER NOT NULL DEFAULT 3389,
    rdp_username TEXT,
    ssh_enabled INTEGER NOT NULL DEFAULT 0,
    ssh_port INTEGER NOT NULL DEFAULT 22,
    ssh_username TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE check_results (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    checked_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('online', 'degraded', 'offline')),
    latency_ms DOUBLE PRECISION,
    method_used TEXT NOT NULL,
    error_detail TEXT,
    packet_loss_pct DOUBLE PRECISION,
    jitter_ms DOUBLE PRECISION
);

CREATE INDEX idx_check_results_device_time ON check_results(device_id, checked_at DESC);
CREATE INDEX idx_check_results_checked_at ON check_results(checked_at);

CREATE TABLE daily_uptime_stats (
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    stat_date TEXT NOT NULL,
    checks_total INTEGER NOT NULL DEFAULT 0,
    checks_ok INTEGER NOT NULL DEFAULT 0,
    checks_degraded INTEGER NOT NULL DEFAULT 0,
    checks_offline INTEGER NOT NULL DEFAULT 0,
    avg_latency_ms DOUBLE PRECISION,
    max_latency_ms DOUBLE PRECISION,
    PRIMARY KEY (device_id, stat_date)
);

CREATE TABLE device_services (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    service_type TEXT NOT NULL CHECK (service_type IN ('tcp', 'http', 'https', 'dns', 'tls', 'rtsp')),
    target TEXT NOT NULL,
    expected_status INTEGER,
    expected_keyword TEXT,
    ssl_warn_days INTEGER NOT NULL DEFAULT 21,
    is_critical INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'unknown',
    last_latency_ms DOUBLE PRECISION,
    last_error TEXT,
    ssl_days_remaining INTEGER,
    ssl_expires_at TEXT,
    ssl_subject TEXT,
    last_checked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_device_services_device ON device_services(device_id);

CREATE TABLE device_metrics (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('snmp', 'agent')),
    collected_at TEXT NOT NULL,
    cpu_pct DOUBLE PRECISION,
    mem_pct DOUBLE PRECISION,
    disk_max_pct DOUBLE PRECISION,
    uptime_sec INTEGER,
    temp_c DOUBLE PRECISION,
    toner_pct DOUBLE PRECISION,
    battery_pct DOUBLE PRECISION,
    power_status TEXT,
    payload_json TEXT
);

CREATE INDEX idx_device_metrics_device_time ON device_metrics(device_id, collected_at DESC);

CREATE TABLE device_interfaces (
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    if_index INTEGER NOT NULL,
    name TEXT NOT NULL,
    descr TEXT,
    admin_status TEXT NOT NULL DEFAULT 'up',
    oper_status TEXT NOT NULL DEFAULT 'unknown',
    speed_bps INTEGER,
    in_bps DOUBLE PRECISION,
    out_bps DOUBLE PRECISION,
    in_errors INTEGER NOT NULL DEFAULT 0,
    out_errors INTEGER NOT NULL DEFAULT 0,
    last_in_octets INTEGER,
    last_out_octets INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (device_id, if_index)
);

CREATE TABLE metric_thresholds (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT REFERENCES devices(id) ON DELETE CASCADE,
    metric_key TEXT NOT NULL CHECK (metric_key IN ('cpu_pct', 'mem_pct', 'disk_max_pct', 'battery_pct', 'toner_pct', 'temp_c')),
    warn_value DOUBLE PRECISION NOT NULL,
    crit_value DOUBLE PRECISION NOT NULL,
    comparison TEXT NOT NULL DEFAULT 'gt' CHECK (comparison IN ('gt', 'lt')),
    is_enabled INTEGER NOT NULL DEFAULT 1
);

-- ---------------------------------------------------------------------------
-- Incidents & runbooks
-- ---------------------------------------------------------------------------

CREATE TABLE incidents (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    incident_type TEXT NOT NULL DEFAULT 'device_down',
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'warning', 'normal')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
    title TEXT NOT NULL,
    root_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
    suppressed_children_count INTEGER NOT NULL DEFAULT 0,
    details_json TEXT,
    escalation_level INTEGER NOT NULL DEFAULT 0,
    last_notified_at TEXT,
    started_at TEXT NOT NULL,
    acknowledged_at TEXT,
    acknowledged_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TEXT,
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolution_note TEXT,
    assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TEXT
);

CREATE INDEX idx_incidents_device_status ON incidents(device_id, status);
CREATE INDEX idx_incidents_started_at ON incidents(started_at DESC);
CREATE INDEX idx_incidents_type ON incidents(incident_type);
CREATE INDEX idx_incidents_assigned_to ON incidents(assigned_to);

CREATE TABLE runbooks (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    incident_type TEXT NOT NULL DEFAULT '',
    device_type TEXT NOT NULL DEFAULT '',
    steps_json TEXT NOT NULL,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_runbooks_match ON runbooks(incident_type, device_type);

CREATE TABLE incident_runbook_checks (
    incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    step_index INTEGER NOT NULL,
    runbook_id TEXT REFERENCES runbooks(id) ON DELETE SET NULL,
    checked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    checked_at TEXT NOT NULL,
    PRIMARY KEY (incident_id, step_index)
);

-- ---------------------------------------------------------------------------
-- Alerts & notifications
-- ---------------------------------------------------------------------------

CREATE TABLE alert_channels (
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

CREATE TABLE alert_rules (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    channel_id TEXT NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
    event_types_json TEXT NOT NULL DEFAULT '["device_down","device_degraded","service_down","ssl_expiring","metric_threshold","rogue_host","mac_change","port_drift","syslog_alert","interface_down"]',
    device_types_json TEXT NOT NULL DEFAULT '[]',
    departments_json TEXT NOT NULL DEFAULT '[]',
    min_criticality TEXT NOT NULL DEFAULT 'normal' CHECK (min_criticality IN ('critical', 'high', 'warning', 'normal')),
    escalation_after_min INTEGER NOT NULL DEFAULT 0,
    renotify_interval_min INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE alert_deliveries (
    id TEXT PRIMARY KEY NOT NULL,
    incident_id TEXT,
    channel_id TEXT NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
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
    created_at TEXT NOT NULL
);

CREATE INDEX idx_alert_deliveries_status_retry ON alert_deliveries(status, next_retry_at);
CREATE INDEX idx_alert_deliveries_created ON alert_deliveries(created_at DESC);

CREATE TABLE alert_message_templates (
    id TEXT PRIMARY KEY NOT NULL,
    event_type TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    subject_template TEXT NOT NULL,
    body_template TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE (event_type, category)
);

CREATE TABLE alert_policies (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    relevance_rank INTEGER NOT NULL CHECK (relevance_rank BETWEEN 1 AND 4),
    event_types_json TEXT NOT NULL DEFAULT '[]',
    device_types_json TEXT NOT NULL DEFAULT '[]',
    min_severity TEXT NOT NULL DEFAULT 'high'
        CHECK (min_severity IN ('critical', 'high', 'warning', 'normal')),
    require_device_criticality TEXT
        CHECK (
            require_device_criticality IS NULL
            OR require_device_criticality IN ('critical', 'high', 'normal')
        ),
    channel_id TEXT REFERENCES alert_channels(id) ON DELETE SET NULL,
    renotify_interval_min INTEGER NOT NULL DEFAULT 60,
    is_enabled INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_alert_policies_rank ON alert_policies(relevance_rank, sort_order);
CREATE INDEX idx_alert_policies_enabled ON alert_policies(is_enabled);

CREATE TABLE scheduled_reports (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    report_type TEXT NOT NULL CHECK (report_type IN ('executive', 'security', 'remote')),
    channel_id TEXT NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
    frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly')),
    weekday INTEGER,
    hour_utc INTEGER NOT NULL DEFAULT 12,
    last_sent_at TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Maintenance
-- ---------------------------------------------------------------------------

CREATE TABLE maintenance_windows (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    device_id TEXT REFERENCES devices(id) ON DELETE CASCADE,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekly')),
    weekday INTEGER,
    start_time TEXT,
    end_time TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    notify_on_transition INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE maintenance_notify_state (
    window_id TEXT PRIMARY KEY NOT NULL REFERENCES maintenance_windows(id) ON DELETE CASCADE,
    was_active INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Network audit & syslog
-- ---------------------------------------------------------------------------

CREATE TABLE scan_schedules (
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

CREATE TABLE scan_snapshots (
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

CREATE INDEX idx_scan_snapshots_created ON scan_snapshots(created_at DESC);

CREATE TABLE network_findings (
    id TEXT PRIMARY KEY NOT NULL,
    finding_type TEXT NOT NULL CHECK (finding_type IN ('rogue_host', 'mac_change', 'port_drift', 'ip_conflict')),
    severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'warning', 'normal')),
    ip_address TEXT NOT NULL,
    mac_address TEXT,
    hostname TEXT,
    device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    summary TEXT NOT NULL,
    details_json TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'ignored')),
    detected_at TEXT NOT NULL,
    resolved_at TEXT
);

CREATE INDEX idx_network_findings_status ON network_findings(status, detected_at DESC);

CREATE TABLE network_policies (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    policy_type TEXT NOT NULL CHECK (policy_type IN ('allowed_subnets', 'allowed_vendors')),
    value_json TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE syslog_events (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    received_at TEXT NOT NULL,
    source_ip TEXT NOT NULL,
    device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    facility INTEGER NOT NULL DEFAULT 1,
    severity INTEGER NOT NULL DEFAULT 6,
    severity_label TEXT NOT NULL DEFAULT 'info',
    hostname TEXT,
    app_name TEXT,
    message TEXT NOT NULL
);

CREATE INDEX idx_syslog_events_time ON syslog_events(received_at DESC);
CREATE INDEX idx_syslog_events_device ON syslog_events(device_id, received_at DESC);

CREATE TABLE syslog_rules (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    pattern TEXT NOT NULL,
    max_severity INTEGER NOT NULL DEFAULT 3,
    alert_criticality TEXT NOT NULL DEFAULT 'high' CHECK (alert_criticality IN ('critical', 'high', 'warning', 'normal')),
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Knowledge, shifts, remote commands
-- ---------------------------------------------------------------------------

CREATE TABLE knowledge_articles (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    device_type TEXT NOT NULL DEFAULT '',
    vendor TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_knowledge_device ON knowledge_articles(device_id);
CREATE INDEX idx_knowledge_type ON knowledge_articles(device_type);

CREATE TABLE duty_shifts (
    id TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekly')),
    weekday INTEGER,
    start_time TEXT,
    end_time TEXT,
    site_scope TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX idx_duty_shifts_user ON duty_shifts(user_id);
CREATE INDEX idx_duty_shifts_enabled ON duty_shifts(is_enabled);

CREATE TABLE remote_command_jobs (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    requested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    requested_by_name TEXT NOT NULL,
    command_key TEXT NOT NULL,
    args_json TEXT NOT NULL DEFAULT '{}',
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'done', 'failed', 'cancelled')),
    stdout_text TEXT,
    exit_code INTEGER,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);

CREATE INDEX idx_remote_jobs_device_status ON remote_command_jobs(device_id, status, created_at);

-- ---------------------------------------------------------------------------
-- Helpdesk / service records
-- ---------------------------------------------------------------------------

CREATE TABLE service_records (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    service_type TEXT NOT NULL DEFAULT 'other'
        CHECK (service_type IN ('repair', 'maintenance', 'inspection', 'upgrade', 'other')),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('scheduled', 'open', 'in_progress', 'closed', 'cancelled')),
    category TEXT NOT NULL DEFAULT 'otro'
        CHECK (category IN (
            'hardware', 'red', 'impresora', 'camara', 'facturacion', 'caja', 'software', 'otro'
        )),
    priority TEXT NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high', 'critical')),
    department TEXT NOT NULL DEFAULT '',
    location_text TEXT NOT NULL DEFAULT '',
    requester_name TEXT NOT NULL DEFAULT '',
    requester_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    assigned_to_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    performed_at TEXT NOT NULL,
    scheduled_at TEXT,
    performed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    performed_by_name TEXT NOT NULL DEFAULT '',
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    closed_at TEXT,
    sla_due_at TEXT,
    issue_key TEXT NOT NULL DEFAULT '',
    client_ip TEXT,
    client_mac TEXT
);

CREATE INDEX idx_service_records_device_performed ON service_records(device_id, performed_at DESC);
CREATE INDEX idx_service_records_status ON service_records(status);
CREATE INDEX idx_service_records_type ON service_records(service_type);
CREATE INDEX idx_service_records_performed ON service_records(performed_at DESC);
CREATE INDEX idx_service_records_scheduled ON service_records(status, scheduled_at);
CREATE INDEX idx_service_records_priority ON service_records(priority, status);
CREATE INDEX idx_service_records_category ON service_records(category);
CREATE INDEX idx_service_records_assignee ON service_records(assigned_to_user_id);
CREATE INDEX idx_service_records_requester ON service_records(requester_user_id);
CREATE INDEX idx_service_records_sla_due ON service_records(status, sla_due_at);
CREATE INDEX idx_service_records_issue ON service_records(issue_key, status);
CREATE INDEX idx_service_records_client_ip ON service_records(client_ip, priority, created_at);
CREATE INDEX idx_service_records_client_mac ON service_records(client_mac, priority, created_at);

CREATE TABLE service_media (
    id TEXT PRIMARY KEY NOT NULL,
    service_record_id TEXT NOT NULL REFERENCES service_records(id) ON DELETE CASCADE,
    device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'other'
        CHECK (kind IN ('before', 'during', 'after', 'other')),
    caption TEXT NOT NULL DEFAULT '',
    original_filename TEXT NOT NULL DEFAULT '',
    content_type TEXT NOT NULL DEFAULT 'image/webp',
    storage_path TEXT NOT NULL,
    thumb_path TEXT NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    captured_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX idx_service_media_service ON service_media(service_record_id, created_at);
CREATE INDEX idx_service_media_device ON service_media(device_id, created_at DESC);

CREATE TABLE service_comments (
    id TEXT PRIMARY KEY NOT NULL,
    service_record_id TEXT NOT NULL REFERENCES service_records(id) ON DELETE CASCADE,
    author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX idx_service_comments_service ON service_comments(service_record_id, created_at ASC);

-- ---------------------------------------------------------------------------
-- Audit log (WORM — no FK on actor_user_id per migration 0016)
-- ---------------------------------------------------------------------------

CREATE TABLE audit_logs (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    actor_user_id TEXT,
    actor_username TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    metadata_json TEXT,
    client_ip TEXT,
    created_at TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    prev_hash TEXT,
    entry_hash TEXT
);

CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX idx_audit_logs_action ON audit_logs(action);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

CREATE OR REPLACE FUNCTION audit_logs_forbid_mutate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'La bitácora es de solo escritura (WORM)';
END;
$$;

CREATE TRIGGER audit_logs_forbid_update
    BEFORE UPDATE ON audit_logs
    FOR EACH ROW
    EXECUTE PROCEDURE audit_logs_forbid_mutate();

CREATE TRIGGER audit_logs_forbid_delete
    BEFORE DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE PROCEDURE audit_logs_forbid_mutate();

-- ---------------------------------------------------------------------------
-- Bootstrap reference data (from SQLite migration seeds)
-- ---------------------------------------------------------------------------

INSERT INTO metric_thresholds (id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled) VALUES
    ('default-cpu', NULL, 'cpu_pct', 85.0, 95.0, 'gt', 1),
    ('default-mem', NULL, 'mem_pct', 85.0, 95.0, 'gt', 1),
    ('default-disk', NULL, 'disk_max_pct', 85.0, 95.0, 'gt', 1),
    ('default-battery', NULL, 'battery_pct', 40.0, 20.0, 'lt', 1),
    ('default-toner', NULL, 'toner_pct', 15.0, 5.0, 'lt', 1),
    ('default-temp', NULL, 'temp_c', 75.0, 85.0, 'gt', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO roles (id, key, name, description, is_system, created_at, updated_at) VALUES
    ('role-admin', 'admin', 'Administrador', 'Control total del sistema', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-technician', 'technician', 'Técnico', 'Opera equipos, incidentes y tickets', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-auditor', 'auditor', 'Auditor', 'Consulta y reportes, sin operación', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-reporter', 'reporter', 'Reportero', 'Reporta fallas desde el portal', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_key, permission) VALUES
    ('reporter', 'portal.use'),
    ('reporter', 'tickets.create'),
    ('reporter', 'tickets.view_own'),
    ('auditor', 'app.staff'),
    ('auditor', 'overview.view'),
    ('auditor', 'noc.view'),
    ('auditor', 'devices.view'),
    ('auditor', 'topology.view'),
    ('auditor', 'scanner.view'),
    ('auditor', 'incidents.view'),
    ('auditor', 'notifications.view'),
    ('auditor', 'handoff.view'),
    ('auditor', 'syslog.view'),
    ('auditor', 'tickets.view'),
    ('auditor', 'knowledge.view'),
    ('auditor', 'audit.view'),
    ('auditor', 'settings.view'),
    ('technician', 'app.staff'),
    ('technician', 'overview.view'),
    ('technician', 'noc.view'),
    ('technician', 'devices.view'),
    ('technician', 'devices.operate'),
    ('technician', 'devices.remote'),
    ('technician', 'topology.view'),
    ('technician', 'scanner.view'),
    ('technician', 'scanner.operate'),
    ('technician', 'incidents.view'),
    ('technician', 'incidents.operate'),
    ('technician', 'notifications.view'),
    ('technician', 'notifications.operate'),
    ('technician', 'handoff.view'),
    ('technician', 'handoff.operate'),
    ('technician', 'syslog.view'),
    ('technician', 'tickets.view'),
    ('technician', 'tickets.create'),
    ('technician', 'tickets.operate'),
    ('technician', 'knowledge.view'),
    ('technician', 'knowledge.operate'),
    ('technician', 'audit.view'),
    ('technician', 'settings.view'),
    ('admin', 'app.staff'),
    ('admin', 'portal.use'),
    ('admin', 'overview.view'),
    ('admin', 'noc.view'),
    ('admin', 'devices.view'),
    ('admin', 'devices.operate'),
    ('admin', 'devices.remote'),
    ('admin', 'topology.view'),
    ('admin', 'scanner.view'),
    ('admin', 'scanner.operate'),
    ('admin', 'incidents.view'),
    ('admin', 'incidents.operate'),
    ('admin', 'incidents.manage'),
    ('admin', 'notifications.view'),
    ('admin', 'notifications.operate'),
    ('admin', 'handoff.view'),
    ('admin', 'handoff.operate'),
    ('admin', 'syslog.view'),
    ('admin', 'syslog.manage'),
    ('admin', 'tickets.view'),
    ('admin', 'tickets.view_own'),
    ('admin', 'tickets.create'),
    ('admin', 'tickets.operate'),
    ('admin', 'knowledge.view'),
    ('admin', 'knowledge.operate'),
    ('admin', 'knowledge.manage'),
    ('admin', 'audit.view'),
    ('admin', 'settings.view'),
    ('admin', 'settings.manage'),
    ('admin', 'users.manage'),
    ('admin', 'roles.manage')
ON CONFLICT (role_key, permission) DO NOTHING;

INSERT INTO app_settings (key, value, updated_at) VALUES
    ('monitor_last_cycle_at', '', '2026-03-12T00:00:00Z'),
    ('agent_stale_minutes', '5', '2026-03-12T00:00:00Z'),
    ('public_report_critical_ip_limit', '3', '2026-12-10T00:00:00Z'),
    ('public_report_critical_mac_limit', '3', '2026-12-10T00:00:00Z'),
    ('public_report_critical_window_hours', '24', '2026-12-10T00:00:00Z')
ON CONFLICT (key) DO NOTHING;

INSERT INTO syslog_rules (id, name, pattern, max_severity, alert_criticality, is_enabled, created_at) VALUES
    ('sr-mikrotik-link', 'MikroTik enlace caído', '(?i)(link down|interface .* down)', 4, 'high', 1, '2026-01-01T00:00:00Z'),
    ('sr-cisco-auth', 'Cisco autenticación fallida', '(?i)(authentication failure|login failed|invalid user)', 4, 'warning', 1, '2026-01-01T00:00:00Z'),
    ('sr-windows-disk', 'Windows disco / espacio', '(?i)(disk|volume).*(full|low|critical)|low disk space', 3, 'high', 1, '2026-01-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO alert_policies (
    id, code, name, description, relevance_rank,
    event_types_json, device_types_json, min_severity, require_device_criticality,
    channel_id, renotify_interval_min, is_enabled, sort_order, created_at, updated_at
) VALUES
(
    'pol-p1-business', 'p1_business', 'P1 · Crítico de negocio',
    'Internet/gateway, servidores o equipos critical caídos, saturación grave (métrica critical) y UPS en batería. Único nivel activo por defecto para proteger el número de WhatsApp.',
    1,
    '["device_down","interface_down","metric_threshold","snmp_alert"]',
    '["server","router","firewall","ups"]',
    'high', NULL, NULL, 60, 1, 10,
    '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
),
(
    'pol-p2-ops', 'p2_ops', 'P2 · Alto operativo',
    'Servicios caídos, otras, recuperaciones high+ y otras caídas high. Activar solo si el grupo puede absorber más volumen.',
    2,
    '["service_down","interface_down","recovery","device_down"]',
    '[]', 'high', NULL, NULL, 60, 0, 20,
    '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
),
(
    'pol-p3-security', 'p3_security', 'P3 · Seguridad',
    'Hosts no autorizados y cambios de MAC. Desactivado por defecto.',
    3,
    '["rogue_host","mac_change"]',
    '[]', 'high', NULL, NULL, 30, 0, 30,
    '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
),
(
    'pol-p4-helpdesk', 'p4_helpdesk', 'P4 · Mesa / contexto',
    'Tickets de servicio e inicio/fin de mantenimiento. Activar a mano si el grupo TI debe ver helpdesk por WhatsApp.',
    4,
    '["service_ticket","maintenance_start","maintenance_end"]',
    '[]', 'normal', NULL, NULL, 15, 0, 40,
    '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO alert_message_templates (id, event_type, category, subject_template, body_template, is_enabled, updated_at) VALUES
(
    'tpl-service-ticket', 'service_ticket', '',
    '[{{priority}}] Ticket: {{title}}',
    '{{event}} · {{category}} · {{status}}
{{requester}} · {{department}} · {{location}}

{{description}}
Acción: tomar o asignar en helpdesk.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-maintenance-start', 'maintenance_start', '',
    'Inicio mantenimiento: {{title}}',
    'Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}
Acción: esperar silencio de sondas en este alcance.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-maintenance-end', 'maintenance_end', '',
    'Fin mantenimiento: {{title}}',
    'Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}
Acción: el monitoreo vuelve a alertar con normalidad.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-device-down', 'device_down', '',
    'Caída: {{device}}',
    'IP: {{ip}} | Tipo: {{type}} | Criticidad: {{criticality}}
Intentos: {{failures}}
Detalle: {{detail}}
Acción: verificar energía, enlace y reachability.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-device-degraded', 'device_degraded', '',
    'Degradación: {{device}}',
    'IP: {{ip}}
Motivo: {{detail}}
Latencia: {{latency}} ms | Pérdida: {{loss}}%
Acción: revisar carga del enlace y servicios del equipo.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-recovery', 'recovery', '',
    'Recuperado: {{device}}',
    'IP: {{ip}}
Método: {{method}} | Latencia: {{latency}} ms | Pérdida: {{loss}}%
Acción: confirmar cierre del incidente en MON-RED.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-interface-down', 'interface_down', '',
    'Interfaz caída: {{device}} / {{interface}}',
    'IP: {{ip}}
Puerto: {{interface}}
Acción: revisar cableado, SFP y estado admin/oper del puerto.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-service-down', 'service_down', '',
    'Servicio: {{service}} en {{device}}',
    'IP: {{ip}} | {{svc_type}} → {{target}}
Detalle: {{detail}}
Acción: verificar proceso/app y reinicio controlado si aplica.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-ssl-expiring', 'ssl_expiring', '',
    'SSL por vencer ({{days}}d): {{target}}',
    'Equipo: {{device}} ({{ip}})
Destino: {{target}}
Acción: renovar certificado antes del vencimiento.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-agent-stale', 'agent_stale', '',
    'Agente sin reportar: {{device}}',
    'IP: {{ip}}
Sin heartbeat > {{minutes}} min
Acción: revisar servicio del agente y conectividad del host.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-metric-threshold', 'metric_threshold', '',
    'Umbral: {{metric}} en {{device}}',
    'IP: {{ip}}
{{metric}} = {{value}} (alerta {{warn}} / crítico {{crit}})
Acción: revisar recurso y procesos del equipo.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-snmp-alert', 'snmp_alert', '',
    'UPS/SNMP crítico: {{device}}',
    'IP: {{ip}}
Detalle: {{detail}}
Acción: atender corte eléctrico / autonomía de UPS de inmediato.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-syslog-alert', 'syslog_alert', '',
    'Syslog: {{device}}',
    'Origen: {{ip}}
Regla: {{rule}}
{{detail}}
Acción: validar severidad y aplicar runbook asociado.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-rogue-host', 'rogue_host', '',
    'Host no autorizado: {{ip}}',
    'MAC: {{mac}}
{{detail}}
Acción: validar en inventario o aislar el puerto.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-mac-change', 'mac_change', '',
    'Cambio MAC: {{ip}}',
    'Equipo: {{device}}
{{detail}}
Acción: confirmar reemplazo legítimo del equipo.',
    1, '2026-01-01T00:00:00Z'
),
(
    'tpl-port-drift', 'port_drift', '',
    'Puertos cambiaron: {{ip}}',
    '{{detail}}
Acción: contrastar con baseline y política de seguridad.',
    1, '2026-01-01T00:00:00Z'
)
ON CONFLICT (event_type, category) DO NOTHING;

COMMIT;