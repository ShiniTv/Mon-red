# Base de datos MON-RED

Documento **segmentado**: qué es, dónde está, cómo entrar, cómo mirar datos, backups.  
Índice general: [README.md](README.md).

---

## A. Resumen (30 segundos)

| Pregunta | Respuesta |
|----------|-----------|
| ¿Motor? | **PostgreSQL** (no SQLite como principal) |
| ¿Lab típico? | Contenedor Docker `monred-pg` en puerto **5432** |
| ¿Dónde está la URL? | `mon-red.toml` → `[database].url` |
| ¿La carpeta `data/` es la BD? | **No.** Es media + clave AES + backups cifrados |
| ¿Cómo miro tablas? | `psql` vía Docker, o DBeaver / pgAdmin |

---

## B. Arquitectura de datos

```text
┌─────────────────────┐     SQL      ┌──────────────────────────┐
│  mon-red-server.exe │ ───────────► │  PostgreSQL (monred-pg)  │
│  (puerto 8440)      │              │  DB: monred  user: monred│
└─────────────────────┘              └──────────────────────────┘
           │                                      │
           │ escribe                              │ volumen Docker
           ▼                                      ▼
    data/  (path en toml)              monred_pg_data (disco Docker)
    ├─ mon-red.key
    ├─ backups/*.pg.dump.enc
    └─ media/
```

Migraciones del esquema: `backend/migrations_pg/*.sql` (aplicadas al arrancar / preflight).

---

## C. Credenciales de lab (Docker)

Definidas en `docker-compose.pg.yml` (cámbialas en producción):

| Campo | Valor lab por defecto |
|-------|------------------------|
| Host | `127.0.0.1` |
| Puerto | `5432` |
| Usuario | `monred` |
| Contraseña | `monred_lab_change_me` |
| Base | `monred` |
| URL | `postgres://monred:monred_lab_change_me@127.0.0.1:5432/monred` |

La misma URL debe estar en `mon-red.toml`:

```toml
[database]
url = "postgres://monred:monred_lab_change_me@127.0.0.1:5432/monred"
path = "data"
```

`path` = directorio local de ficheros; **no** es el datadir de Postgres.

---

## D. Arrancar / comprobar Postgres

### ¿`mon-red.exe` arranca Docker solo?

**No.** El ejecutable **solo se conecta** a la URL de `[database].url` en `mon-red.toml`. No inicia Docker ni instala Postgres.

| Cómo arrancas | Qué pasa con la BD |
|---------------|--------------------|
| Solo `mon-red.exe` / `ops.ps1 run` | Exige que Postgres **ya esté** escuchando en esa URL. Si no, falla al conectar. |
| `scripts\start-lab.ps1` | Sí: levanta `docker compose` (`monred-pg`) y luego el binario. |
| Docker Desktop con `restart: unless-stopped` | Tras reiniciar Windows, el contenedor **puede** volver solo si Docker arranca al inicio; eso es del contenedor, no de mon-red. |
| Postgres nativo como servicio Windows | Independiente: el servicio PG arranca con Windows; mon-red solo usa la URL. |

```powershell
# Desde la raíz del repo — levantar BD lab a mano
docker compose -f docker-compose.pg.yml up -d
docker inspect --format="{{.State.Health.Status}}" monred-pg
# debe decir: healthy
```

Lab completo (Postgres + mon-red):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-lab.ps1
```

---

## E. Cómo entrar a la base de datos

### E.1 Método recomendado (sin instalar cliente): `psql` dentro del contenedor

```powershell
docker exec -it monred-pg psql -U monred -d monred
```

Saldrás al prompt `monred=#`. Para salir: `\q`

**Una sola consulta sin entrar interactivo:**

```powershell
docker exec monred-pg psql -U monred -d monred -c "SELECT COUNT(*) FROM users;"
```

### E.2 Cliente en Windows (opcional)

1. Instala [pgAdmin](https://www.pgadmin.org/) o [DBeaver](https://dbeaver.io/).  
2. Nueva conexión PostgreSQL:
   - Host `127.0.0.1`, puerto `5432`
   - Database `monred`, user `monred`, password del compose/toml  
3. Explora el esquema `public`.

### E.3 `psql` nativo (si tienes PostgreSQL instalado)

```powershell
$env:PGPASSWORD = "monred_lab_change_me"
psql -h 127.0.0.1 -p 5432 -U monred -d monred
```

En lab con wrappers: `scripts\pg-bin` + `MON_RED_PG_BIN` (ver [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md)).

---

## F. Comandos útiles dentro de `psql`

| Comando | Qué hace |
|---------|----------|
| `\dt` | Listar tablas |
| `\d users` | Describir tabla `users` |
| `\d+ devices` | Detalle + tamaño |
| `\dn` | Schemas |
| `\l` | Listar bases |
| `\x` | Alternar vista expandida (filas legibles) |
| `\q` | Salir |

### Consultas de ejemplo

```sql
-- Usuarios
SELECT id, username, full_name, role, is_active, created_at FROM users;

-- Sesiones activas (aprox.)
SELECT id, user_id, client_ip, created_at, expires_at FROM sessions;

-- Equipos
SELECT id, display_name, ip_address, status, criticality FROM devices LIMIT 50;

-- Tickets recientes
SELECT id, title, status, priority, created_at FROM service_records
ORDER BY created_at DESC LIMIT 20;

-- Bitácora
SELECT id, actor_username, action, summary, created_at FROM audit_logs
ORDER BY id DESC LIMIT 20;

-- Ajustes (empresa, portal, etc.) — JSON en value
SELECT key, left(value, 120) AS value_preview, updated_at FROM app_settings;

-- Versión de migraciones sqlx
SELECT version, description, installed_on FROM _sqlx_migrations ORDER BY version;
```

---

## G. Mapa de tablas (agrupado)

Lista real del lab (puede crecer con migraciones):

| Grupo | Tablas (ejemplos) |
|-------|-------------------|
| Auth / RBAC | `users`, `sessions`, `roles`, `role_permissions`, `login_rate_limits` |
| Inventario | `devices`, `device_services`, `device_interfaces`, `device_remote_access`, `device_metrics`, `snmp_profiles` |
| Monitoreo | `check_results`, `daily_uptime_stats`, `metric_thresholds`, `maintenance_*` |
| Incidentes | `incidents`, `runbooks`, `incident_runbook_checks`, `network_findings`, `network_policies` |
| Alertas | `alert_channels`, `alert_rules`, `alert_policies`, `alert_deliveries`, `alert_message_templates` |
| Tickets | `service_records`, `service_comments`, `service_media` |
| Escáner | `scan_schedules`, `scan_snapshots` |
| Gobierno | `audit_logs`, `app_settings`, `knowledge_articles`, `duty_shifts`, `scheduled_reports` |
| Sistema | `_sqlx_migrations` |

Para listado exacto en tu instancia: `\dt` (§F).

---

## H. Carpeta `data/` (otra vez: no es Postgres)

```text
data/
  mon-red.key           # AES — escrow obligatorio
  preflight-last.json
  backups/              # *.pg.dump.enc
  media/                # adjuntos de tickets
```

Tamaño típico tras reset: **megabytes**. Si el repo pesa GB → [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md).

---

## I. Backup y restore (vista operativa)

| Acción | Dónde |
|--------|-------|
| Auto | Monitor → `pg_dump` + cifrar → `data/backups/` |
| Manual | Panel Sistema (admin) descargar respaldo |
| Restore | [DR-RUNBOOK.md](DR-RUNBOOK.md) + [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md) |

Sin `mon-red.key` no se abren los `.enc`.

---

## J. Problemas frecuentes

| Síntoma | Qué revisar |
|---------|-------------|
| `connection refused` :5432 | `docker compose … up -d`, health del contenedor |
| Password auth failed | URL en toml ≠ compose; caracteres especiales en URL |
| Tablas vacías tras “limpieza” | Borraste volumen `-v` o factory reset |
| UI dice SQLite | Frontend viejo; rebuild; el motor real es Postgres |
| Repo 12 GB | Caches Rust, no la BD → [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md) |

---

## K. Seguridad

- La contraseña lab **no** es para producción.  
- No subas `mon-red.toml` ni dumps ni `.key` a Git (ya están en `.gitignore`).  
- Acceso `psql`/GUI solo desde hosts de confianza; en prod restringe `5432` al localhost del servidor MON-RED.

---

## L. Documentos relacionados

- Cutover técnico: [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md)  
- Hosted: [POSTGRES-HOSTED.md](POSTGRES-HOSTED.md)  
- DR: [DR-RUNBOOK.md](DR-RUNBOOK.md)  
- Limpieza disco: [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md)  
- Escáner (no es BD): [ESCANER-SUBREDES.md](ESCANER-SUBREDES.md)
