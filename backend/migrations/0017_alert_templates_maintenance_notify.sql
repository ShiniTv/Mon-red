-- Plantillas de mensaje para alertas / tickets / mantenimiento
CREATE TABLE IF NOT EXISTS alert_message_templates (
    id TEXT PRIMARY KEY NOT NULL,
    event_type TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    subject_template TEXT NOT NULL,
    body_template TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE (event_type, category)
);

INSERT OR IGNORE INTO alert_message_templates (id, event_type, category, subject_template, body_template, is_enabled, updated_at)
VALUES
(
  'tpl-service-ticket',
  'service_ticket',
  '',
  '[{{priority}}] Ticket: {{title}}',
  'Evento: {{event}}
Categoría: {{category}}
Prioridad: {{priority}}
Estado: {{status}}
Solicitante: {{requester}}
Área: {{department}}
Ubicación: {{location}}

{{description}}',
  1,
  datetime('now')
),
(
  'tpl-maintenance-start',
  'maintenance_start',
  '',
  'Inicio de mantenimiento: {{title}}',
  'Se inició la ventana de mantenimiento «{{title}}».
Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}

Durante este periodo las alarmas de sonda pueden silenciarse.',
  1,
  datetime('now')
),
(
  'tpl-maintenance-end',
  'maintenance_end',
  '',
  'Fin de mantenimiento: {{title}}',
  'Finalizó la ventana de mantenimiento «{{title}}».
Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}

El monitoreo vuelve a generar alertas con normalidad.',
  1,
  datetime('now')
);

-- Estado de transición para notificar inicio/fin una sola vez
CREATE TABLE IF NOT EXISTS maintenance_notify_state (
    window_id TEXT PRIMARY KEY NOT NULL,
    was_active INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (window_id) REFERENCES maintenance_windows(id) ON DELETE CASCADE
);

-- Preferencia por ventana (1 = avisar al grupo al iniciar/terminar)
ALTER TABLE maintenance_windows ADD COLUMN notify_on_transition INTEGER NOT NULL DEFAULT 1;
