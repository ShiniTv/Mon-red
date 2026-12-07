-- Helpdesk: tickets empresariales (device opcional) + comentarios.
-- SQLite no permite ALTER de NOT NULL/CHECK fácilmente; recreamos tablas preservando datos.

PRAGMA foreign_keys = OFF;

CREATE TABLE service_records_new (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT,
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
    requester_user_id TEXT,
    assigned_to_user_id TEXT,
    performed_at TEXT NOT NULL,
    scheduled_at TEXT,
    performed_by_user_id TEXT,
    performed_by_name TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    closed_at TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (requester_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO service_records_new (
    id, device_id, title, description, service_type, status,
    category, priority, department, location_text,
    requester_name, requester_user_id, assigned_to_user_id,
    performed_at, scheduled_at, performed_by_user_id, performed_by_name,
    created_by, created_at, updated_at, closed_at
)
SELECT
    id, device_id, title, description, service_type, status,
    CASE
        WHEN service_type IN ('repair', 'maintenance', 'inspection', 'upgrade') THEN 'hardware'
        ELSE 'otro'
    END,
    'medium',
    '',
    '',
    COALESCE(performed_by_name, ''),
    created_by,
    NULL,
    performed_at, scheduled_at, performed_by_user_id, performed_by_name,
    created_by, created_at, updated_at, closed_at
FROM service_records;

DROP TABLE service_records;
ALTER TABLE service_records_new RENAME TO service_records;

CREATE INDEX IF NOT EXISTS idx_service_records_device_performed
    ON service_records(device_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_records_status ON service_records(status);
CREATE INDEX IF NOT EXISTS idx_service_records_type ON service_records(service_type);
CREATE INDEX IF NOT EXISTS idx_service_records_performed ON service_records(performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_records_scheduled
    ON service_records(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_service_records_priority ON service_records(priority, status);
CREATE INDEX IF NOT EXISTS idx_service_records_category ON service_records(category);
CREATE INDEX IF NOT EXISTS idx_service_records_assignee ON service_records(assigned_to_user_id);
CREATE INDEX IF NOT EXISTS idx_service_records_requester ON service_records(requester_user_id);

CREATE TABLE service_media_new (
    id TEXT PRIMARY KEY NOT NULL,
    service_record_id TEXT NOT NULL,
    device_id TEXT,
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
    uploaded_by TEXT,
    captured_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (service_record_id) REFERENCES service_records(id) ON DELETE CASCADE,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO service_media_new (
    id, service_record_id, device_id, kind, caption, original_filename, content_type,
    storage_path, thumb_path, byte_size, width, height, sha256,
    uploaded_by, captured_at, created_at
)
SELECT
    id, service_record_id, device_id, kind, caption, original_filename, content_type,
    storage_path, thumb_path, byte_size, width, height, sha256,
    uploaded_by, captured_at, created_at
FROM service_media;

DROP TABLE service_media;
ALTER TABLE service_media_new RENAME TO service_media;

CREATE INDEX IF NOT EXISTS idx_service_media_service
    ON service_media(service_record_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_media_device
    ON service_media(device_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_comments (
    id TEXT PRIMARY KEY NOT NULL,
    service_record_id TEXT NOT NULL,
    author_user_id TEXT,
    author_name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (service_record_id) REFERENCES service_records(id) ON DELETE CASCADE,
    FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_service_comments_service
    ON service_comments(service_record_id, created_at ASC);

-- Rol reporter para portal de tickets (empleados no técnicos).
CREATE TABLE users_new (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'technician', 'auditor', 'reporter')),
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
