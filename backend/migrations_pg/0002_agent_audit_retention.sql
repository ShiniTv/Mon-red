-- H1: expiry + IP pin del token de agente
ALTER TABLE devices ADD COLUMN IF NOT EXISTS agent_token_expires_at TEXT;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS agent_token_bound_ip TEXT;

CREATE INDEX IF NOT EXISTS idx_devices_agent_token_expires
    ON devices (agent_token_expires_at)
    WHERE agent_token_hash IS NOT NULL;

-- H9: purga controlada de audit_logs (WORM se mantiene salvo session flag)
CREATE OR REPLACE FUNCTION audit_logs_forbid_mutate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF current_setting('app.allow_audit_purge', true) = 'on' AND TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'La bitácora es de solo escritura (WORM)';
END;
$$;
