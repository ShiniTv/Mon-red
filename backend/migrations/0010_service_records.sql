-- Registro de servicios (reparación / mantenimiento / inspección) + evidencias multimedia.

CREATE TABLE IF NOT EXISTS service_records (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    service_type TEXT NOT NULL DEFAULT 'maintenance'
        CHECK (service_type IN ('repair', 'maintenance', 'inspection', 'upgrade', 'other')),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'closed')),
    performed_at TEXT NOT NULL,
    performed_by_user_id TEXT,
    performed_by_name TEXT NOT NULL DEFAULT '',
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    closed_at TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (performed_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_service_records_device_performed
    ON service_records(device_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_records_status ON service_records(status);
CREATE INDEX IF NOT EXISTS idx_service_records_type ON service_records(service_type);
CREATE INDEX IF NOT EXISTS idx_service_records_performed ON service_records(performed_at DESC);

CREATE TABLE IF NOT EXISTS service_media (
    id TEXT PRIMARY KEY NOT NULL,
    service_record_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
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
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_service_media_service
    ON service_media(service_record_id, created_at);
CREATE INDEX IF NOT EXISTS idx_service_media_device
    ON service_media(device_id, created_at DESC);
