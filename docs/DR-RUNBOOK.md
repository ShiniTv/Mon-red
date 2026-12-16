# Runbook DR — servidor central MON-RED

Objetivos: **RPO ≤ 24 h**, **RTO ≤ 4 h**.

## Inventario crítico

| Activo | Ubicación |
|--------|-----------|
| PostgreSQL | Host central (`[database].url`) |
| Clave AES | `data/mon-red.key` (escrow obligatorio) |
| Config | `mon-red.toml` |
| Backups cifrados | `data/backups/*.pg.dump.enc` |
| Media | `data/media/` |

## Backup diario

- Automático: motor monitor → `pg_dump -Fc` + AES (`interval_hours`, default 24).
- Verificar presencia de dump reciente en `data/backups/`.
- Escrow de `mon-red.key` fuera del servidor (USB/cofre/gestor).

## Restore drill (lab)

1. Instalar Postgres vacío + crear DB/rol.
2. Copiar `mon-red.toml` y `mon-red.key` (misma clave que cifró el dump).
3. Descifrar dump (herramienta ops / API) → `backup.dump`.
4. `mon-red.exe --restore-dump backup.dump`
5. `mon-red.exe --preflight` → login smoke + `/health`.
6. Anotar tiempo total (meta RTO ≤ 4 h).

## Factory reset (nivel B)

`POST /api/local/factory-reset` (loopback) → rearrange → wipe `data/` local + `DROP SCHEMA public` + migraciones.

## Contactos / red

- Puerto UI/API: TCP **8440** (MikroTik → servidor).
- Syslog: UDP **5140** (allowlist).
- WhatsApp bridge: solo `127.0.0.1`.

Detalle Postgres: [`POSTGRES-CUTOVER.md`](POSTGRES-CUTOVER.md) · URLs: [`URLS.md`](URLS.md).
