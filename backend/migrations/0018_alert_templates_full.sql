-- Plantillas precisas y accionables (1 por evento, sin categorías).
-- WhatsApp solo notifica las cubiertas por las reglas selectivas.
DELETE FROM alert_message_templates;

INSERT INTO alert_message_templates (id, event_type, category, subject_template, body_template, is_enabled, updated_at)
VALUES
(
  'tpl-service-ticket',
  'service_ticket',
  '',
  '[{{priority}}] Ticket: {{title}}',
  '{{event}} · {{category}} · {{status}}
{{requester}} · {{department}} · {{location}}

{{description}}
Acción: tomar o asignar en helpdesk.',
  1,
  datetime('now')
),
(
  'tpl-maintenance-start',
  'maintenance_start',
  '',
  'Inicio mantenimiento: {{title}}',
  'Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}
Acción: esperar silencio de sondas en este alcance.',
  1,
  datetime('now')
),
(
  'tpl-maintenance-end',
  'maintenance_end',
  '',
  'Fin mantenimiento: {{title}}',
  'Alcance: {{scope}}
Recurrencia: {{recurrence}}
Horario: {{window}}
Acción: el monitoreo vuelve a alertar con normalidad.',
  1,
  datetime('now')
),
(
  'tpl-device-down',
  'device_down',
  '',
  'Caída: {{device}}',
  'IP: {{ip}} | Tipo: {{type}} | Criticidad: {{criticality}}
Intentos: {{failures}}
Detalle: {{detail}}
Acción: verificar energía, enlace y reachability.',
  1,
  datetime('now')
),
(
  'tpl-device-degraded',
  'device_degraded',
  '',
  'Degradación: {{device}}',
  'IP: {{ip}}
Motivo: {{detail}}
Latencia: {{latency}} ms | Pérdida: {{loss}}%
Acción: revisar carga del enlace y servicios del equipo.',
  1,
  datetime('now')
),
(
  'tpl-recovery',
  'recovery',
  '',
  'Recuperado: {{device}}',
  'IP: {{ip}}
Método: {{method}} | Latencia: {{latency}} ms | Pérdida: {{loss}}%
Acción: confirmar cierre del incidente en MON-RED.',
  1,
  datetime('now')
),
(
  'tpl-interface-down',
  'interface_down',
  '',
  'Interfaz caída: {{device}} / {{interface}}',
  'IP: {{ip}}
Puerto: {{interface}}
Acción: revisar cableado, SFP y estado admin/oper del puerto.',
  1,
  datetime('now')
),
(
  'tpl-service-down',
  'service_down',
  '',
  'Servicio: {{service}} en {{device}}',
  'IP: {{ip}} | {{svc_type}} → {{target}}
Detalle: {{detail}}
Acción: verificar proceso/app y reinicio controlado si aplica.',
  1,
  datetime('now')
),
(
  'tpl-ssl-expiring',
  'ssl_expiring',
  '',
  'SSL por vencer ({{days}}d): {{target}}',
  'Equipo: {{device}} ({{ip}})
Destino: {{target}}
Acción: renovar certificado antes del vencimiento.',
  1,
  datetime('now')
),
(
  'tpl-agent-stale',
  'agent_stale',
  '',
  'Agente sin reportar: {{device}}',
  'IP: {{ip}}
Sin heartbeat > {{minutes}} min
Acción: revisar servicio del agente y conectividad del host.',
  1,
  datetime('now')
),
(
  'tpl-metric-threshold',
  'metric_threshold',
  '',
  'Umbral: {{metric}} en {{device}}',
  'IP: {{ip}}
{{metric}} = {{value}} (alerta {{warn}} / crítico {{crit}})
Acción: revisar recurso y procesos del equipo.',
  1,
  datetime('now')
),
(
  'tpl-snmp-alert',
  'snmp_alert',
  '',
  'UPS/SNMP crítico: {{device}}',
  'IP: {{ip}}
Detalle: {{detail}}
Acción: atender corte eléctrico / autonomía de UPS de inmediato.',
  1,
  datetime('now')
),
(
  'tpl-syslog-alert',
  'syslog_alert',
  '',
  'Syslog: {{device}}',
  'Origen: {{ip}}
Regla: {{rule}}
{{detail}}
Acción: validar severidad y aplicar runbook asociado.',
  1,
  datetime('now')
),
(
  'tpl-rogue-host',
  'rogue_host',
  '',
  'Host no autorizado: {{ip}}',
  'MAC: {{mac}}
{{detail}}
Acción: validar en inventario o aislar el puerto.',
  1,
  datetime('now')
),
(
  'tpl-mac-change',
  'mac_change',
  '',
  'Cambio MAC: {{ip}}',
  'Equipo: {{device}}
{{detail}}
Acción: confirmar reemplazo legítimo del equipo.',
  1,
  datetime('now')
),
(
  'tpl-port-drift',
  'port_drift',
  '',
  'Puertos cambiaron: {{ip}}',
  '{{detail}}
Acción: contrastar con baseline y política de seguridad.',
  1,
  datetime('now')
);
