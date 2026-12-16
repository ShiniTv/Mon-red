# PostgreSQL

> **2026-03-16:** cutover on‑prem a PostgreSQL **cableado en código**. Operativa: [`POSTGRES-CUTOVER.md`](POSTGRES-CUTOVER.md). Hallazgos: [`AUDITORIA-SISTEMA.md`](AUDITORIA-SISTEMA.md).

## SKUs

| SKU | Base de datos | Estado |
|-----|---------------|--------|
| **Appliance on‑prem (central multi-sede)** | PostgreSQL (`[database].url`) | Código listo; soak/ETL en sitio |
| **Legacy SQLite** | `data/mon-red.db` | Solo ETL / rollback durante soak 7d |
| **Hosted (futuro)** | PostgreSQL gestionado / HA | Mismo motor; despliegue distinto |

Sin dual permanente. Un solo motor: Postgres.

## Ya hecho (Fase 2 código)

- `sqlx` feature `postgres`; `PgPool`
- `backend/migrations_pg/0001_baseline.sql` al arranque
- Backups `pg_dump -Fc` + cifrado AES
- Restore: `mon-red.exe --restore-dump <archivo.dump>`
- Runbook ETL: `scripts/etl-sqlite-to-pg.md`

## Pendiente en sitio

1. Instalar Postgres 14+ y crear DB/rol
2. Configurar `url` / `MON_RED_DATABASE_URL`
3. ETL desde SQLite si hay datos
4. Restore drill + escrow `mon-red.key`
5. Soak 7 días

## Hosted (futuro)

Misma app; `edition: hosted` / flags de despliegue cuando exista el SKU. No emitir licencias que asuman otro motor.
