-- Programación de servicios: citas (scheduled_at) + estados scheduled/cancelled.
-- SQLite no permite ALTER de CHECK; se recrea la tabla preservando datos.

PRAGMA foreign_keys = OFF;

CREATE TABLE service_records_new (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    service_type TEXT NOT NULL DEFAULT 'maintenance'
        CHECK (service_type IN ('repair', 'maintenance', 'inspection', 'upgrade', 'other')),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('scheduled', 'open', 'in_progress', 'closed', 'cancelled')),
    performed_at TEXT NOT NULL,
    scheduled_at TEXT,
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

INSERT INTO service_records_new (
    id, device_id, title, description, service_type, status,
    performed_at, scheduled_at, performed_by_user_id, performed_by_name,
    created_by, created_at, updated_at, closed_at
)
SELECT
    id, device_id, title, description, service_type, status,
    performed_at, NULL, performed_by_user_id, performed_by_name,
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

PRAGMA foreign_keys = ON;
