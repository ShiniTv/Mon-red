-- Intervalo de telemetría del agente por equipo (segundos). 10–600; default 30.
ALTER TABLE devices
    ADD COLUMN IF NOT EXISTS agent_interval_sec INTEGER NOT NULL DEFAULT 30;

COMMENT ON COLUMN devices.agent_interval_sec IS
    'Segundos entre telemetrías mon-red-agent (el servidor lo indica en la respuesta de /api/agent/telemetry)';
