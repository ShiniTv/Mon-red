-- Procedimiento para un enlace que estaba arriba y pasó a caído.
INSERT OR IGNORE INTO runbooks (id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at) VALUES
('rb-interface-down', 'Enlace o puerto caído', 'interface_down', '',
 '[{"title":"Confirmar que el puerto no se apagó a propósito","detail":"Si el administrador lo dejó en down, el incidente se cierra solo. Si sigue en up y el operativo está down, el corte no fue pedido."},{"title":"Ver qué cuelga de ese puerto","detail":"Revisa la topología y los equipos hijos. Si varios caen juntos, atiende este enlace antes que cada host."},{"title":"Cable, SFP y errores","detail":"Revisa el cable o el módulo, y los contadores de error de la interfaz en la ficha del equipo."},{"title":"Si es un enlace entre equipos","detail":"Revisa el puerto del otro extremo. Un solo lado caído suele ser cable o puerto; los dos lados caídos suelen ser el enlace."},{"title":"Dejar constancia","detail":"Marca los pasos y anota qué se cambió antes de resolver."}]',
 1, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');

-- Las reglas que ya avisan de equipo caído también avisan de un puerto caído.
UPDATE alert_rules
SET event_types_json = replace(event_types_json, '"device_down"', '"device_down","interface_down"')
WHERE instr(event_types_json, '"interface_down"') = 0
  AND instr(event_types_json, '"device_down"') > 0;
