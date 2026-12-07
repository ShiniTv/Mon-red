-- Turnos de guardia NOC + cola de comandos remotos auditados (agente).

CREATE TABLE IF NOT EXISTS duty_shifts (
    id TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL,
    user_id TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekly')),
    weekday INTEGER,
    start_time TEXT,
    end_time TEXT,
    site_scope TEXT,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_duty_shifts_user ON duty_shifts(user_id);
CREATE INDEX IF NOT EXISTS idx_duty_shifts_enabled ON duty_shifts(is_enabled);

CREATE TABLE IF NOT EXISTS remote_command_jobs (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    requested_by TEXT,
    requested_by_name TEXT NOT NULL,
    command_key TEXT NOT NULL,
    args_json TEXT NOT NULL DEFAULT '{}',
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'done', 'failed', 'cancelled')),
    stdout_text TEXT,
    exit_code INTEGER,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_remote_jobs_device_status
    ON remote_command_jobs(device_id, status, created_at);
