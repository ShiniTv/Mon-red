-- Paridad BIGINT (INT8) para devices.agent_interval_sec (agregado como INTEGER en 0004).
ALTER TABLE devices
    ALTER COLUMN agent_interval_sec TYPE BIGINT USING agent_interval_sec::bigint;
