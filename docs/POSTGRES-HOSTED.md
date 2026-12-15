# PostgreSQL (SKU hosted — futuro)

## Decisión de producto

| SKU | Base de datos | Notas |
|-----|---------------|--------|
| **Appliance on‑prem (actual)** | SQLite (`data/mon-red.db`) | Binario portable, tray, factory reset por archivos, backups `VACUUM INTO` / `.db.enc` |
| **Hosted (futuro)** | PostgreSQL | Despliegue gestionado / HA; no es el default del producto vendido hoy |

No se mantiene un “dual backend eterno” en el mismo modo de deploy. Postgres es un **SKU distinto** cuando el producto licenciable on‑prem ya esté estable.

## Cuándo abordarlo

Después de:

1. Perfil Empresa + defaults neutros
2. Licencias `.lic` en producción interna
3. Operación estable del appliance SQLite

## Trabajo estimado (orden de magnitud L)

- Reescribir migraciones / baseline PG
- Sustituir `SqlitePool` y placeholders `?` → `$1`
- Backups `pg_dump` / managed
- Preflight y factory reset sin modelo de archivo único
- ETL opcional `sqlite → postgres` para clientes que migren

## Licencias

Cuando exista el SKU hosted, el emisor podrá usar `edition: hosted` (o feature flag equivalente). Hasta entonces no emitir ediciones que asuman Postgres.
