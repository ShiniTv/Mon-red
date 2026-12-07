-- Repara device_services tras 0012 (faltaban created_at/updated_at; el API los exige).
-- Copia solo columnas comunes y rellena timestamps desde last_checked_at si hace falta.

CREATE TABLE device_services_fixed (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    service_type TEXT NOT NULL CHECK (service_type IN ('tcp', 'http', 'https', 'dns', 'tls', 'rtsp')),
    target TEXT NOT NULL,
    expected_status INTEGER,
    expected_keyword TEXT,
    ssl_warn_days INTEGER NOT NULL DEFAULT 21,
    is_critical INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'unknown',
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

INSERT INTO device_services_fixed (
    id, device_id, name, service_type, target, expected_status, expected_keyword,
    ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
    ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at, created_at, updated_at
)
SELECT
    id, device_id, name, service_type, target, expected_status, expected_keyword,
    ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
    ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at,
    COALESCE(last_checked_at, '1970-01-01T00:00:00Z'),
    COALESCE(last_checked_at, '1970-01-01T00:00:00Z')
FROM device_services;

DROP TABLE IF EXISTS device_services_v2;
DROP TABLE device_services;
ALTER TABLE device_services_fixed RENAME TO device_services;
CREATE INDEX IF NOT EXISTS idx_device_services_device ON device_services(device_id);
