-- Base de conocimiento, MFA TOTP, rate-limit persistente y bitácora WORM.

CREATE TABLE IF NOT EXISTS knowledge_articles (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    device_id TEXT,
    device_type TEXT NOT NULL DEFAULT '',
    vendor TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_device ON knowledge_articles(device_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_type ON knowledge_articles(device_type);

ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS login_rate_limits (
    rate_key TEXT PRIMARY KEY NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    window_start TEXT NOT NULL,
    locked_until TEXT
);

-- WORM: la bitácora encadenada no se edita ni se borra fila a fila.
CREATE TRIGGER IF NOT EXISTS audit_logs_forbid_update
BEFORE UPDATE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'La bitácora es de solo escritura (WORM)');
END;

CREATE TRIGGER IF NOT EXISTS audit_logs_forbid_delete
BEFORE DELETE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'La bitácora es de solo escritura (WORM)');
END;
