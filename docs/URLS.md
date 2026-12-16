# URLs canónicas (Fase 3)

| Superficie | Canónica | Legacy (redirige) |
|------------|----------|-------------------|
| App / sección | `/app/{slug}` | `/#section={slug}` |
| **Portal público de tickets** | **`/report`** | `/?mode=report` |
| Panel control (loopback) | `/control` | `/?mode=control` |
| Widget TV | `/widget` · `/widget?fs=1` | `/?mode=widget` |

## Portal de tickets vs menú «Reportes / SLA»

| | Portal público | Reportes / SLA (staff) |
|--|----------------|------------------------|
| URL | `http://<host>:8440/report` | `/app/audit` (menú lateral) |
| Quién | Empleados con PIN | Técnicos / admin con login |
| Qué hace | Abrir tickets | Bitácora, SLA/MTTR, Excel/PDF ejecutivo |

**Comparte siempre** `…/report`. No uses `/?mode=report` en carteles o correos (solo existe como redirect). Guía paso a paso: [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md).

## Slugs `/app/*`

`overview`, `noc`, `devices`, `topology`, `scanner`, `incidents`, `notifications`, `handoff`, `syslog`, `tickets` (ticketsDashboard), `services`, `knowledge`, `audit`, `settings`.

Deep-link: `/app/devices?device=<id>`, `/app/incidents?incident=<id>`.

Auth: `/report` es público (PIN); `/control` exige loopback en API; `/widget` y `/app/*` usan sesión staff.
