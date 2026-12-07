-- Plazo SLA por ticket (helpdesk). Se recalcula al crear/cambiar prioridad.

ALTER TABLE service_records ADD COLUMN sla_due_at TEXT;

CREATE INDEX IF NOT EXISTS idx_service_records_sla_due
    ON service_records(status, sla_due_at);
