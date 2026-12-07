-- Quién está atendiendo el incidente (aparte del acuse de recibo).
ALTER TABLE incidents ADD COLUMN assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE incidents ADD COLUMN assigned_at TEXT;

CREATE INDEX IF NOT EXISTS idx_incidents_assigned_to ON incidents(assigned_to);
