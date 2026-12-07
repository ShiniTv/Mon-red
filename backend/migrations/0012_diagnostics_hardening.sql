-- RTSP en servicios de sondeo, políticas de auditoría, plantillas seed y heartbeat del monitor.

-- SQLite no permite ALTER CHECK: recrear device_services con rtsp.
-- RTSP: recreación de device_services (SQLite no permite ALTER CHECK).
-- Si esta versión omitió created_at/updated_at, 0013 lo repara.
CREATE TABLE IF NOT EXISTS device_services_v2 (
    id TEXT PRIMARY KEY NOT NULL,
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    service_type TEXT NOT NULL CHECK (service_type IN ('tcp', 'http', 'https', 'dns', 'tls', 'rtsp')),
    target TEXT NOT NULL,
    expected_status INTEGER,
    expected_keyword TEXT,
    ssl_warn_days INTEGER NOT NULL DEFAULT 21,
    is_critical INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'unknown',
    last_latency_ms REAL,
    last_error TEXT,
    ssl_days_remaining INTEGER,
    ssl_expires_at TEXT,
    ssl_subject TEXT,
    last_checked_at TEXT,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO device_services_v2 (
    id, device_id, name, service_type, target, expected_status, expected_keyword,
    ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
    ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
)
SELECT
    id, device_id, name, service_type, target, expected_status, expected_keyword,
    ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
    ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
FROM device_services;

DROP TABLE device_services;
ALTER TABLE device_services_v2 RENAME TO device_services;
CREATE INDEX IF NOT EXISTS idx_device_services_device ON device_services(device_id);

-- Políticas simples de auditoría de red (subredes / vendors permitidos).
CREATE TABLE IF NOT EXISTS network_policies (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    policy_type TEXT NOT NULL CHECK (policy_type IN ('allowed_subnets', 'allowed_vendors')),
    value_json TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Seed de reglas syslog por vendor (si no existen).
INSERT OR IGNORE INTO syslog_rules (id, name, pattern, max_severity, alert_criticality, is_enabled, created_at)
VALUES
('sr-mikrotik-link', 'MikroTik enlace caído', '(?i)(link down|interface .* down)', 4, 'high', 1, '2026-01-01T00:00:00Z'),
('sr-cisco-auth', 'Cisco autenticación fallida', '(?i)(authentication failure|login failed|invalid user)', 4, 'warning', 1, '2026-01-01T00:00:00Z'),
('sr-windows-disk', 'Windows disco / espacio', '(?i)(disk|volume).*(full|low|critical)|low disk space', 3, 'high', 1, '2026-01-01T00:00:00Z');

-- Actualizar runbooks built-in con acciones ejecutables.
UPDATE runbooks SET steps_json = '[{"title":"Confirmar el síntoma","detail":"Lee el detalle del incidente, el último chequeo y el syslog del equipo antes de tocar nada.","action":"open-syslog"},{"title":"Ver si el corte es local o de la sede","detail":"Revisa la topología. Si el equipo padre está caído, atiende esa causa primero.","action":"compare-neighbors"},{"title":"Probar alcance","detail":"Lanza ping desde esta consola. Si no hay respuesta, usa traceroute.","action":"diagnose:ping"},{"title":"Dejar constancia al cerrar","detail":"Marca los pasos que cumpliste y escribe en la nota de resolución qué se hizo."}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-generic';

UPDATE runbooks SET steps_json = '[{"title":"Descartar mantenimiento","detail":"Confirma que el equipo no está en ventana de mantenimiento ni pausado a mano.","action":"check-now"},{"title":"Ping y traceroute","detail":"Haz ping. Si no responde, lanza traceroute y anota el último salto.","action":"diagnose:ping"},{"title":"Energía y cable","detail":"Comprueba alimentación, UPS, cable y el puerto del switch de acceso."},{"title":"Aislar el fallo","detail":"Compara con vecinos del mismo padre: ¿solo este host o todo el enlace?","action":"compare-neighbors"}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-device-down';

UPDATE runbooks SET steps_json = '[{"title":"Distinguir host y servicio","detail":"Haz ping. Si el host responde, revisa los puertos de servicio.","action":"diagnose:ping"},{"title":"Entrar si el host vive","detail":"Abre la sesión remota auditada y revisa el servicio caído.","action":"remote:rdp"},{"title":"Mirar CPU, RAM y disco","detail":"Un disco lleno o CPU al límite tumba servicios aunque el ping responda."},{"title":"Leer el syslog de la hora del corte","detail":"Busca errores de disco, autenticación o apagado.","action":"open-syslog"},{"title":"Consola física o gestión fuera de banda","detail":"Si no hay ping, revisa UPS o consola del rack."}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-device-down-server';

UPDATE runbooks SET steps_json = '[{"title":"Leer el motivo","detail":"El detalle trae latencia, pérdida o puertos. No lo trates como caída total.","action":"check-now"},{"title":"Comparar con la sede","detail":"Si otro equipo del mismo padre va bien, el problema es local.","action":"compare-neighbors"},{"title":"Ping y traceroute","detail":"Confirma latencia y ruta.","action":"diagnose:ping"},{"title":"Intermitencia","detail":"Si oscila, revisa cable, duplex o saturación."}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-device-degraded';

UPDATE runbooks SET steps_json = '[{"title":"Identificar el servicio","detail":"Anota nombre, tipo y puerto o URL."},{"title":"Ver si el host sigue arriba","detail":"Si el equipo está offline, sigue el procedimiento de equipo sin respuesta.","action":"diagnose:ping"},{"title":"Probar el endpoint","detail":"Lanza la prueba TCP/HTTP del servicio fallido.","action":"diagnose:tcp"},{"title":"Reiniciar solo ese servicio","detail":"Entra por acceso remoto y reinicia el servicio. Luego sondea.","action":"check-now"}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-service-down';

UPDATE runbooks SET steps_json = '[{"title":"Leer el mensaje","detail":"El detalle trae la regla, el texto y la hora.","action":"open-syslog"},{"title":"Tratar la causa","detail":"Si habla de disco, autenticación o enlace, corrige eso."},{"title":"Dejarlo abierto si se repite","detail":"Mientras el mensaje siga entrando, el incidente debe seguir abierto."},{"title":"Anotar el cambio","detail":"Al resolver, escribe qué se cambió."}]',
    updated_at = '2026-03-12T00:00:00Z'
WHERE id = 'rb-syslog-alert';

INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('monitor_last_cycle_at', '', '2026-03-12T00:00:00Z');
INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('agent_stale_minutes', '5', '2026-03-12T00:00:00Z');
