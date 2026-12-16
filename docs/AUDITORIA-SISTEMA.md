# Auditoría del sistema MON-RED

**Estado:** Fases 0–6 en código; **soak PG lab iniciado** (Docker `monred-pg`)  
**Fecha:** 2026-03-16 (soak lab)  
**Plan:** modernización multi-sede (servidor central + PostgreSQL)  
**Producto UI:** Linear Operate manda; Apple solo chrome  

Este documento es la fuente de verdad de hallazgos hasta que se cierren. Cada ID tiene fase dueña y estado.

---

## 1. Contexto operativo auditado

| Aspecto | Realidad |
|---------|----------|
| Despliegue objetivo | **Un servidor central** (Windows) accesible desde todas las sedes |
| Red | MikroTik por sede; Starlink + fibra; mismas máscaras / enrutamiento corporativo |
| Stack hoy (código) | Axum + SPA React embebida; **PostgreSQL** via sqlx (`migrations_pg`); puerto **8440**; syslog UDP **5140** |
| Stack legacy | SQLite WAL solo para ETL / rollback durante soak 7d |
| Carga | Agregada (todas las sedes → un nodo): operadores, monitor, syslog, tickets |

### 1.1 Threat model (nodo central)

```text
[Operadores sedes] --TCP 8440--> [mon-red.exe]
[Equipos / probes] <--ICMP/SNMP/TCP-- [mon-red.exe]
[Syslog fuentes]   --UDP 5140--> [mon-red.exe]
[mon-red-agent]    --Bearer--> /api/agent/*
[whatsapp-webjs]   --HTTP local--> webhooks (si habilitado)
[Admin local]      --loopback--> /api/local/* , setup
```

**Activos:** DB (inventario, tickets, secretos cifrados), `mon-red.key`, sesiones, backups, media, bitácora WORM.  
**Amenazas prioritarias:** bypass de control local, SSRF desde el servidor, abuso syslog/portal, pérdida de datos sin restore, exposición LAN (HTTP, WhatsApp).

### 1.2 Decisiones de producto (cerradas en plan)

| ID | Decisión |
|----|----------|
| D1 | Un servidor central (no instancia por sede) |
| D2 | Cutover PostgreSQL único (sin dual) |
| D3 | UI: Operate = trabajo; Apple = chrome only |
| D6 | RBAC por sede: **no en v1** (documentado; reabrir solo a pedido) |
| D7 | MFA obligatoria para roles privilegiados (Fase 4) |
| D8 | Licencias: mantener retiradas; limpiar confusión, no reactivar |
| D9 | Soak PG 7 días con snapshot SQLite para rollback |
| D10 | RPO ≤ 24 h / RTO ≤ 4 h |

### 1.3 Estimación de carga (rellenar en sitio)

| Métrica | Estimado (pendiente medición) | Notas |
|---------|-------------------------------|-------|
| Dispositivos totales (todas las sedes) | _TBD_ | Critica paginación + pool PG |
| Operadores concurrentes pico | _TBD_ | SSE + sesiones |
| Eventos syslog / min | _TBD_ | Retención + allowlist |
| Tickets abiertos típicos | _TBD_ | |
| Intervalo monitor (s) | ver `mon-red.toml` | Contención writers |

---

## 2. Superficie de ataque — rutas especiales

### 2.1 Sin autenticación de sesión

| Método | Ruta | Notas |
|--------|------|-------|
| GET | `/health` | Ping DB + versión |
| GET | `/api/auth/status` | Cookie opcional |
| POST | `/api/auth/setup` | Solo loopback (riesgo si `trust_proxy`) |
| POST | `/api/auth/login` | Rate limit DB |
| POST | `/api/auth/logout` | Cookie opcional |
| GET | `/api/company/logo` | Público |
| GET | `/api/company/system-logo` | Público |
| GET | `/api/public/report-config` | Org name / enabled |
| POST | `/api/public/tickets` | PIN + rate limit memoria |
| POST | `/api/agent/telemetry` | Bearer agente |
| POST | `/api/agent/jobs/{id}/complete` | Bearer agente |

### 2.2 Solo loopback (sin sesión)

| Prefijo | Riesgo |
|---------|--------|
| `/api/local/*` | Shutdown, factory-reset, preflight, autostart |
| `/api/local/license` | Import licencia |

**C1:** si `trust_proxy=true`, `ClientIp` confía en `X-Forwarded-For` → posible bypass.

### 2.3 URLs UI actuales → objetivo Fase 3

| Hoy | Canónico |
|-----|----------|
| `/?mode=report` | `/report` |
| `/?mode=control` | `/control` |
| `/?mode=widget` (+ `fs=1`) | `/widget` |
| `/#section=…` | `/app/…` |

---

## 3. Matriz secciones × permisos (vista)

| Sección UI (`nav.ts`) | Permiso(s) view típicos |
|----------------------|-------------------------|
| overview | `overview.view` |
| noc | `noc.view` |
| devices | `devices.view` (+ operate/remote) |
| topology | `topology.view` |
| scanner | `scanner.view` (+ operate) |
| incidents | `incidents.view` (+ operate/manage) |
| notifications | `notifications.view` |
| handoff | `handoff.view` |
| syslog | `syslog.view` (+ manage) |
| ticketsDashboard / services | `tickets.view` / operate / create |
| knowledge | `knowledge.view` |
| audit | `audit.view` |
| settings | `settings.view` (+ manage, users, roles) |
| Portal reportero | `portal.use` / tickets propios (sin `app.staff`) |
| Staff shell | `app.staff` |

Catálogo completo: `backend/src/permissions.rs`.

---

## 4. Registro de hallazgos

Leyenda estado: `open` | `in_progress` | `mitigated` | `closed` | `accepted` (riesgo aceptado).

### 4.1 CRITICAL

| ID | Hallazgo | Evidencia | Fase | Estado |
|----|----------|-----------|------|--------|
| **C1** | `trust_proxy` + XFF puede hacer pasar por loopback `/api/local/*` y setup | Mitigado: `PeerIp` (ConnectInfo) en local/setup/license local | 1 | mitigated |
| **C2** | Diagnose HTTP: URL arbitraria + `danger_accept_invalid_certs` → SSRF | Mitigado: `ssrf.rs` + `accept_invalid_certs` default false | 1 | mitigated |
| **C3** | Monitor HTTP probes: mismo patrón SSRF/certs | Mitigado: validación SSRF de URL; certs autofirmados solo tras validar URL (LAN) | 1 | mitigated |
| **C4** | WhatsApp bridge en `0.0.0.0`, API key opcional | Mitigado: bind `127.0.0.1`, API key obligatoria, `/status` protegido | 1 | mitigated |
| **C5** | Restore parcial: `pg_dump` auto + `--restore-dump`; drill live + escrow key → Fase 6 | `db.rs`, `docs/POSTGRES-CUTOVER.md` | 2+6 | in_progress |
| **C6** | Preflight falla y el servidor arranca igual | Mitigado: fail-closed; `--force` / `MON_RED_FORCE_START` emergencia | 1 | mitigated |

### 4.2 HIGH

| ID | Hallazgo | Fase | Estado |
|----|----------|------|--------|
| **H1** | Token agente: TTL + IP pin + rate-limit telemetría (`[agent]`) | 4 | mitigated |
| **H2** | SSE `/api/events`: todo staff ve todos los eventos (sin filtro sede) | 4 / accepted v1 (D6) | open |
| **H3** | Syslog UDP `0.0.0.0`, `allowed_sources=[]` → flood/DoS disco | Aviso fuerte en arranque + docs; allowlist sigue ops | 1 | mitigated |
| **H4** | LDAP `ldap://` + skip TLS; provision solo default_role; MFA admin vía `require_mfa_roles` | 4 (D7) | mitigated |
| **H5** | Portal PIN: rate limit en memoria (reset al reiniciar) | Persistente en `login_rate_limits` (`pubreport:{ip}`) | 1 | mitigated |
| **H6** | SMTP `tls_mode: none` permitido | Bloqueado salvo `allow_insecure_smtp=true` | 1 | mitigated |
| **H7** | Scanner cap bajado a **1024** hosts | 4 | mitigated |
| **H8** | HTTP default `0.0.0.0`; cookies sin Secure si no TLS | Warn en boot + config.example | 1 + ops | mitigated |
| **H9** | Retención audit WORM (`[audit].retention_days`, purge con session flag) | 4 | mitigated |
| **H10** | `site_name` en equipos sin RBAC por sede | 0 doc; v1 = D6 no implementar | accepted |
| **H11** | Reportes: logo data-URI; literales → `product_name`; fonts sistema (sin Google) | 5 | mitigated |

### 4.3 MEDIUM

| ID | Hallazgo | Fase | Estado |
|----|----------|------|--------|
| **M1** | `GET /api/devices` con `limit`/`offset` (default 500, max 2000) | 4 | mitigated |
| **M2** | `overview` agregado SQL; `topology` capped 2000 nodos | 4 | mitigated |
| **M3** | Default `probe_timeout_ms` → 3500 | 4 + ops | mitigated |
| **M4** | Webhooks a loopback/LAN intencionales = SSRF residual interno | 1 (política) | open |
| **M5** | Scanner IPv4-céntrico; IPv6 débil | 4 | open |
| **M6** | Sesión cookie 7 días; sin rotación en login | 4 | open |
| **M7** | Headers: `X-Frame-Options`/`nosniff`/`Referrer-Policy`; HSTS si HTTPS | 4 | mitigated |
| **M8** | ETL SQLite→PG: runbook en `scripts/etl-sqlite-to-pg.md`; validar conteos en sitio | 2 | in_progress |
| **M9** | `dist/data`, `*.key` en máquina de build — higiene | 6 | open |
| **M10** | Inter quitado de `main.tsx`; stack SF / Segoe / system-ui | 5 | mitigated |
| **M11** | `.operate-workbench` fuerza densidad Operate; Apple = chrome | 5 | mitigated |

### 4.4 LOW

| ID | Hallazgo | Fase | Estado |
|----|----------|------|--------|
| **L1** | TraceLayer puede loguear rutas sensibles | 6 | open |
| **L2** | `/health` expone versión | accepted | accepted |
| **L3** | PIN portal compartido (ops) | ops | accepted |
| **L4** | Licenciamiento middleware no-op (confusión) | 4/5 cleanup | open |
| **L5** | Sin CI (cargo test / Playwright / gitleaks) | 6 | open |
| **L6** | E2E solo a11y smoke | 5/6 | open |
| **L7** | Comentario migración DB desfasado (v19 vs v20) | Comentario corregido a v20 | 1 | closed |

---

## 5. Datos sin política de retención clara

| Almacén | Riesgo | Acción |
|---------|--------|--------|
| `audit_logs` (WORM) | Disco infinito | Fase 4: export/archive + política |
| Syslog events | Flood + disco | Fase 1 allowlist; Fase 4 retención |
| Métricas / trends | Crecimiento | Fase 4 |
| Scan snapshots / findings | Disco | Fase 4 |
| Media tickets | Disco | ops + prune existente |
| Backups `.db.enc` / futuros `pg_dump` | Rotación | Fase 2/6 |

---

## 6. UI — checklist anti-regresión (D3)

Fuente: `frontend/DESIGN.md` + regla `linear-operate-ui.mdc`.

- [x] Contenido ops en `.operate-workbench` (densidad forzada; sin animación en filas).
- [x] KPIs / `SignalStrip` ≤ 4 (contrato DESIGN).
- [x] Sin `rounded-2xl` nuevos en control/listados (tokens `--radius-*`).
- [x] Tipografía SF system stack; Inter quitado de `main.tsx` / package.json.
- [x] Apple theme = chrome (sidebar/dock/colores); workbench Operate.
- [x] Touch ≥ 44px bajo `md`; pivot chrome solo en `md` (768) — e2e.

---

## 7. Reportes / plantillas

| Pieza | Estado |
|-------|--------|
| `backend/report_templates/executive-a4.html` | Guía A4; placeholders Empresa + KPIs |
| XLSX ejecutivo | Portada Empresa |
| `inventario.columns.csv` / `bitacora.columns.csv` | Referencia columnas |
| Configuración → Empresa | Origen de marca, RIF, pie, logos |

**H11:** logo data-URI + `product_name` + fonts sistema (cerrado). Filtros sede/área siguen opcionales.

Refs: `docs/INVENTARIO-DATOS-REPORTES.md`, `docs/MAPA-SISTEMA-PARA-REPORTES.md`.

---

## 8. Backlog por fase (orden de ejecución)

| Fase | Objetivo | IDs principales | Criterio de salida |
|------|----------|-----------------|-------------------|
| **0** | Este documento | — | Completo (este archivo) |
| **1** | Seguridad P0 | C1–C4, C6, H3, H5, H6, H8, M4 | Tests negativos + checklist MikroTik |
| **2** | PostgreSQL cutover | C5, M8, H5 persistente, L7 | Solo PG; restore drill; soak 7d |
| **3** | URLs path | — | `/report` `/control` `/widget` `/app/*` + redirects |
| **4** | Perf + sec restante | M1–M3, M5–M7, H1, H4, H7, H9, D7 | Listados acotados; retención; MFA admin |
| **5** | UI Operate + reportes | M10, M11, H11, L4, L6 | Checklist §6; logo en informe; e2e |
| **6** | CI / DR / carga | C5 drill, M9, L1, L5 | CI verde; RPO/RTO; runbook |

**Regla:** no iniciar Fase 2 (Postgres) hasta cerrar C1–C4 y C6 en Fase 1.

---

## 9. Nota ops red (MikroTik)

| Servicio | Puerto | Dirección |
|----------|--------|-----------|
| UI + API | TCP **8440** | Sedes → servidor |
| Syslog | UDP **5140** | Fuentes → servidor (si habilitado) |
| Probes | ICMP/SNMP/TCP | Servidor → equipos sedes |
| WhatsApp bridge | solo **127.0.0.1** | Tras Fase 1 |

Starlink: timeouts de probe y ventanas de scanner conservadores (M3).

---

## 10. Historial

| Fecha | Cambio |
|-------|--------|
| 2026-03-16 | Creación Fase 0 — registro inicial desde plan auditado |
| 2026-03-16 | Fase 1 — C1–C4, C6, H3/H5/H6/H8 mitigados; tests unitarios SSRF/loopback |
| 2026-03-16 | Fase 2 (código) — sqlx Postgres, `migrations_pg`, backups `pg_dump`, `--restore-dump`, wipe PG en factory reset, docs cutover/ETL; falta apply live + soak 7d |
| 2026-03-16 | Fase 3 — URLs canónicas `/report` `/control` `/widget` `/app/*` + redirects legacy `?mode=` / `#section=` |
| 2026-03-16 | Fase 4 — H1 agente TTL/IP/rate-limit, H9 audit retention, workspace Cargo + release-fast |
| 2026-03-16 | Fase 5 — Operate workbench, Inter/BUHO/logo/fonts, e2e URLs |
| 2026-03-16 | Fase 6 (inicio) — CI GitHub Actions + `docs/DR-RUNBOOK.md` |
| 2026-03-16 | Lab cutover: Docker Postgres 16, migraciones v3, preflight OK, login/overview smoke, `pg_dump`→`monred_drill` restore OK; soak 7d desde hoy |

---

## 11. Próximo paso

**Soak 7d** (lab): mantener `docker compose -f docker-compose.pg.yml up -d` + mon-red. Día 7: go/no-go. Instalar cliente `pg_dump` en PATH (o `scripts/pg-tools-path.ps1`) para backups auto. Producción: repetir con Postgres dedicado + escrow `mon-red.key`.
