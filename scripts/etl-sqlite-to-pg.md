# ETL SQLite → PostgreSQL

Uso: sitios que ya tienen `data/mon-red.db` y van a cutover al servidor central con Postgres.

## Orden recomendado (respetar FK)

1. `users`, `sites`, `settings`, `settings_meta`
2. `devices`, `device_credentials`
3. `alerts`, `alert_history`, `alert_comments`, `alert_attachments`
4. `outages`, `outage_history`
5. `maintenance_windows`, `notification_channels`, `notification_rules`, `notification_log`
6. `report_templates`, `report_schedules`, `report_runs`
7. `audit_log`, `sessions`, `login_attempts`, `portal_rate_limit`
8. `syslog_events`, `metrics_samples` (volumen alto: filtrar por retención)
9. Resto (`whatsapp_*`, `license_*` si aplica, etc.)

## Pasos

```powershell
# 1) Postgres vacío + mon-red una vez → aplica migrations_pg
$env:MON_RED_DATABASE_URL = "postgres://monred:...@127.0.0.1:5432/monred"
.\mon-red.exe --preflight

# 2) Exportar SQLite (ejemplo: CSV por tabla)
sqlite3 data\mon-red.db ".mode csv" ".headers on" ".output users.csv" "SELECT * FROM users;"

# 3) Importar (ajustar tipos boolean/timestamp)
# psql -c "\copy users FROM 'users.csv' WITH (FORMAT csv, HEADER true)"

# 4) Alinear sequences
# SELECT setval(pg_get_serial_sequence('users','id'), (SELECT MAX(id) FROM users));

# 5) Verificar conteos SQLite vs PG por tabla
# 6) Soak 7 días con snapshot SQLite retenido
```

Notas:

- Booleanos SQLite `0/1` → PG `FALSE/TRUE`.
- Timestamps epoch / texto → `timestamptz` (`to_timestamp` o parse ISO).
- No migrar `sessions` caducadas si se acepta re-login forzado.
- Tras ETL: `--reset-admin` solo si hace falta recuperar acceso.
