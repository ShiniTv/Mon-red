-- Políticas de notificación WhatsApp por escala de relevancia (P1–P4).
-- Por defecto solo P1 envía; P2–P4 se activan a mano.

CREATE TABLE IF NOT EXISTS alert_policies (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    relevance_rank INTEGER NOT NULL CHECK (relevance_rank BETWEEN 1 AND 4),
    event_types_json TEXT NOT NULL DEFAULT '[]',
    device_types_json TEXT NOT NULL DEFAULT '[]',
    min_severity TEXT NOT NULL DEFAULT 'high'
        CHECK (min_severity IN ('critical', 'high', 'warning', 'normal')),
    require_device_criticality TEXT
        CHECK (
            require_device_criticality IS NULL
            OR require_device_criticality IN ('critical', 'high', 'normal')
        ),
    channel_id TEXT,
    renotify_interval_min INTEGER NOT NULL DEFAULT 60,
    is_enabled INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (channel_id) REFERENCES alert_channels(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_policies_rank ON alert_policies(relevance_rank, sort_order);
CREATE INDEX IF NOT EXISTS idx_alert_policies_enabled ON alert_policies(is_enabled);

INSERT OR IGNORE INTO alert_policies (
  id, code, name, description, relevance_rank,
  event_types_json, device_types_json, min_severity, require_device_criticality,
  channel_id, renotify_interval_min, is_enabled, sort_order, created_at, updated_at
) VALUES
(
  'pol-p1-business',
  'p1_business',
  'P1 · Crítico de negocio',
  'Internet/gateway, servidores o equipos critical caídos, saturación grave (métrica critical) y UPS en batería. Único nivel activo por defecto para proteger el número de WhatsApp.',
  1,
  '["device_down","interface_down","metric_threshold","snmp_alert"]',
  '["server","router","firewall","ups"]',
  'high',
  NULL,
  NULL,
  60,
  1,
  10,
  datetime('now'),
  datetime('now')
),
(
  'pol-p2-ops',
  'p2_ops',
  'P2 · Alto operativo',
  'Servicios caídos, otras, recuperaciones high+ y otras caídas high. Activar solo si el grupo puede absorber más volumen.',
  2,
  '["service_down","interface_down","recovery","device_down"]',
  '[]',
  'high',
  NULL,
  NULL,
  60,
  0,
  20,
  datetime('now'),
  datetime('now')
),
(
  'pol-p3-security',
  'p3_security',
  'P3 · Seguridad',
  'Hosts no autorizados y cambios de MAC. Desactivado por defecto.',
  3,
  '["rogue_host","mac_change"]',
  '[]',
  'high',
  NULL,
  NULL,
  30,
  0,
  30,
  datetime('now'),
  datetime('now')
),
(
  'pol-p4-helpdesk',
  'p4_helpdesk',
  'P4 · Mesa / contexto',
  'Tickets de servicio e inicio/fin de mantenimiento. Activar a mano si el grupo TI debe ver helpdesk por WhatsApp.',
  4,
  '["service_ticket","maintenance_start","maintenance_end"]',
  '[]',
  'normal',
  NULL,
  NULL,
  15,
  0,
  40,
  datetime('now'),
  datetime('now')
);

-- Vincular al primer canal WhatsApp L1 si existe
UPDATE alert_policies
SET channel_id = (
  SELECT id FROM alert_channels
  WHERE channel_type = 'whatsapp' AND is_enabled = 1
  ORDER BY escalation_level ASC, created_at ASC
  LIMIT 1
),
updated_at = datetime('now')
WHERE channel_id IS NULL
  AND EXISTS (
    SELECT 1 FROM alert_channels WHERE channel_type = 'whatsapp' AND is_enabled = 1
  );

-- Las reglas sueltas del canal WhatsApp dejan de aplicar (las políticas mandan)
UPDATE alert_rules
SET is_enabled = 0,
    updated_at = datetime('now')
WHERE channel_id IN (
  SELECT id FROM alert_channels WHERE channel_type = 'whatsapp'
);
