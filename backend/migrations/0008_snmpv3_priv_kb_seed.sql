-- SNMPv3 authPriv (AES) + artículos iniciales de conocimiento NOC.

ALTER TABLE snmp_profiles ADD COLUMN v3_priv_protocol TEXT;
ALTER TABLE snmp_profiles ADD COLUMN v3_priv_password TEXT;

INSERT OR IGNORE INTO knowledge_articles (
    id, title, body, device_id, device_type, vendor, tags_json, is_enabled, created_by, created_at, updated_at
) VALUES
(
    'kb-seed-mikrotik-offline',
    'MikroTik sin respuesta ICMP',
    '1) Confirma si el padre (switch/router de sede) está online.
2) Ping y traceroute desde MON-RED.
3) Si hay Winbox/SSH: /system resource print y /interface print.
4) Revisa logs: /log print where topics~"critical".
5) Si SNMP v3: verifica usuario USM, auth y priv (AES).
6) Documenta la causa al cerrar el incidente.',
    NULL,
    'router',
    'MikroTik',
    '["mikrotik","offline","winbox"]',
    1,
    NULL,
    datetime('now'),
    datetime('now')
),
(
    'kb-seed-switch-ifdown',
    'Puerto de switch caído (interface_down)',
    '1) Identifica ifIndex / nombre en el detalle del incidente.
2) Descarta interfaces lógicas (loopback, null, vlan admin).
3) Revisa cableado, SFP y el equipo vecino.
4) Si es uplink crítico, escala antes de flapeo.
5) Tras recuperar, confirma oper-status up por SNMP.',
    NULL,
    'switch',
    '',
    '["snmp","interface","cable"]',
    1,
    NULL,
    datetime('now'),
    datetime('now')
),
(
    'kb-seed-camera-rtsp',
    'Cámara / DVR: host vivo pero RTSP caído',
    '1) Verifica ping al NVR/cámara.
2) Prueba servicio RTSP (puerto 554 o URL rtsp://).
3) Credenciales de stream y canal correcto (ch1/main).
4) Reinicio suave del canal en el DVR antes de reiniciar el equipo.
5) Si hay PoE: revisa puerto del switch y consumo.',
    NULL,
    'camera',
    '',
    '["rtsp","camera","dvr"]',
    1,
    NULL,
    datetime('now'),
    datetime('now')
),
(
    'kb-seed-dvr-rtsp',
    'DVR sin stream',
    '1) Confirma IP y servicio RTSP en la ficha del equipo.
2) Comprueba disco del DVR y canales activos.
3) Revisa uplink PoE/switch hacia las cámaras.
4) Si el DVR responde HTTP pero no RTSP, reinicia el servicio de streaming.',
    NULL,
    'dvr',
    '',
    '["rtsp","dvr"]',
    1,
    NULL,
    datetime('now'),
    datetime('now')
);
