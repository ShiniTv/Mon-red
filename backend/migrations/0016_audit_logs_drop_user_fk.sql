-- Drop FK on audit_logs.actor_user_id so user hard-delete no longer
-- triggers ON DELETE SET NULL (blocked by WORM forbid-update trigger).
-- Historical actor_user_id + actor_username are preserved as plain text.

PRAGMA foreign_keys = OFF;

DROP TRIGGER IF EXISTS audit_logs_forbid_update;
DROP TRIGGER IF EXISTS audit_logs_forbid_delete;

CREATE TABLE audit_logs_new (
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
    before_json TEXT,
    after_json TEXT,
    prev_hash TEXT,
    entry_hash TEXT
);

INSERT INTO audit_logs_new (
    id, actor_user_id, actor_username, action, entity_type, entity_id,
    summary, metadata_json, client_ip, created_at,
    before_json, after_json, prev_hash, entry_hash
)
SELECT
    id, actor_user_id, actor_username, action, entity_type, entity_id,
    summary, metadata_json, client_ip, created_at,
    before_json, after_json, prev_hash, entry_hash
FROM audit_logs;

DROP TABLE audit_logs;
ALTER TABLE audit_logs_new RENAME TO audit_logs;

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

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

PRAGMA foreign_keys = ON;
