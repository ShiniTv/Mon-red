-- Clasificación de reportes, origen del portal y roles con permisos.

ALTER TABLE service_records ADD COLUMN issue_key TEXT NOT NULL DEFAULT '';
ALTER TABLE service_records ADD COLUMN client_ip TEXT;
ALTER TABLE service_records ADD COLUMN client_mac TEXT;

UPDATE service_records SET issue_key = CASE
    WHEN title = 'No imprime la facturadora' THEN 'facturadora'
    WHEN title = 'Sin conexión a red / Wi-Fi' THEN 'red'
    WHEN title = 'PC lenta o no enciende' THEN 'pc'
    WHEN title = 'Error en sistema de ventas' THEN 'sistema'
    WHEN title = 'Error de impresora' THEN 'impresora'
    WHEN title = 'Error de facturación' THEN 'facturacion'
    WHEN title = 'Otros' THEN 'otros'
    ELSE issue_key
END;

CREATE INDEX IF NOT EXISTS idx_service_records_issue
    ON service_records(issue_key, status);
CREATE INDEX IF NOT EXISTS idx_service_records_client_ip
    ON service_records(client_ip, priority, created_at);
CREATE INDEX IF NOT EXISTS idx_service_records_client_mac
    ON service_records(client_mac, priority, created_at);

CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY NOT NULL,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_key TEXT NOT NULL,
    permission TEXT NOT NULL,
    PRIMARY KEY (role_key, permission),
    FOREIGN KEY (role_key) REFERENCES roles(key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_permission_overrides (
    user_id TEXT NOT NULL,
    permission TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('grant', 'deny')),
    PRIMARY KEY (user_id, permission),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO roles (id, key, name, description, is_system, created_at, updated_at) VALUES
    ('role-admin', 'admin', 'Administrador', 'Control total del sistema', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-technician', 'technician', 'Técnico', 'Opera equipos, incidentes y tickets', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-auditor', 'auditor', 'Auditor', 'Consulta y reportes, sin operación', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'),
    ('role-reporter', 'reporter', 'Reportero', 'Reporta fallas desde el portal', 1, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z');

INSERT OR IGNORE INTO role_permissions (role_key, permission) VALUES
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
    ('admin', 'roles.manage');

PRAGMA foreign_keys = OFF;

CREATE TABLE users_new (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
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

INSERT INTO users_new (
    id, username, full_name, email, password_hash, role, is_active,
    totp_secret, totp_enabled, created_at, updated_at, last_login_at
)
SELECT
    id, username, full_name, email, password_hash, role, is_active,
    totp_secret, totp_enabled, created_at, updated_at, last_login_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES
    ('public_report_critical_ip_limit', '3', '2026-12-10T00:00:00Z'),
    ('public_report_critical_mac_limit', '3', '2026-12-10T00:00:00Z'),
    ('public_report_critical_window_hours', '24', '2026-12-10T00:00:00Z');
