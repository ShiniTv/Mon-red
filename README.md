# MON-RED — Plataforma Interna de Monitoreo y Auditoría de Red

**Empieza aquí → [Guía de instalación paso a paso](docs/GUIA-INSTALACION.md)** (para instalarlo sin saber de desarrollo).

**Cheatsheet de comandos → [docs/COMANDOS-Y-OPERACION.md](docs/COMANDOS-Y-OPERACION.md)** (compilar, podar disco, factory reset, reportes públicos, panel de control).

**Estructura del repo → [docs/ESTRUCTURA.md](docs/ESTRUCTURA.md)** (qué va a Git vs build/runtime local; no subir `dist/` ni `target/`).

**MON-RED** es un sistema **on-premise (self-hosted)** desarrollado en **Rust + React/TypeScript** y compilado en un único binario ligero con base de datos **SQLite (modo WAL)** embebida. Está diseñado para operar 24/7 dentro de la red local empresarial con una interfaz minimalista orientada a auditoría interna y soporte TI.

## Cómo se usa en la red (modelo recomendado)

1. **Un solo PC servidor** ejecuta `dist\mon-red.exe` (o el servicio Windows).
2. El resto del personal abre en el navegador: `http://IP-DEL-SERVIDOR:8440`.
3. **No** copies la carpeta completa del proyecto a cada equipo ni instales el sistema en cada escritorio.

El puerto del panel es **8440** (no 1860). Las credenciales de desarrollo (`cargo run` → `backend\data`) **no** son las del portable (`dist\data`).

## Capacidades Principales

- **Monitoreo híbrido**: Ping ICMP + sondas TCP/HTTP/TLS/DNS/RTSP (sin privilegios de admin) con histéresis (`online`, `degraded`, `offline`, `unreachable`, `maintenance`) y **SSE** en vivo.
- **SNMP + Agente**: perfiles SNMP v2c/v3 (CPU, memoria, interfaces, UPS, tóner, MikroTik) y **mon-red-agent** para telemetría push, umbrales y comandos auditados. Guía: [`docs/guia-telemetria.html`](docs/guia-telemetria.html).
- **Manual operativo interactivo** (Grupo de Empresas San Juan): guía viva con capturas, animaciones y configuración paso a paso — abrir [`docs/manual-operativo/index.html`](docs/manual-operativo/index.html). PDF de respaldo: [`docs/manual-operativo/MON-RED-Manual-Operativo.pdf`](docs/manual-operativo/MON-RED-Manual-Operativo.pdf).
- **Cockpit de causa raíz**: hipótesis rankeadas, timeline forense, runbooks con acciones ejecutables, diagnóstico ampliado (ping/traceroute/DNS/TCP/HTTP/vecinos) y deep links `#incident=` / `#device=`.
- **Inventario + plantillas**: servidores, workstations, routers, switches, POS, impresoras, cámaras, etc., con plantillas de alta precargadas.
- **Acceso remoto auditado**: TeamViewer, AnyDesk, RustDesk, RDP y SSH; cada sesión queda en la bitácora WORM.
- **Auditoría de red continua**: escáner CIDR, hallazgos (rogue/MAC/port drift), diff entre snapshots, syslog UDP en vivo y políticas/reglas por vendor.
- **Incidentes, SLA y turno**: asignación, escalado, handoff de turno, export forense ZIP y reportes programados (ejecutivo / seguridad / remotos).
- **Mesa de servicio / helpdesk**: tickets empresariales (categoría, prioridad, asignación, comentarios, evidencias); rol `reporter` con portal de reportes en LAN/VPN.
- **RBAC**: Argon2, cookies `HttpOnly`, MFA TOTP, LDAP opcional y roles `admin`, `technician`, `auditor`, `reporter`.

## Arranque rápido (portable)

Detalle completo: [docs/GUIA-INSTALACION.md](docs/GUIA-INSTALACION.md).

```powershell
cd dist
.\mon-red.exe
```

Abre `http://127.0.0.1:8440`. Completa el asistente de administrador (solo desde este PC). Desde la LAN: `http://IP-DEL-SERVIDOR:8440`.

En **Sistema → Usuarios**, crea cuentas **reporter** (portal de tickets) y **technician** (mesa de servicio).

### Verificar instalación (preflight)

```powershell
cd dist
.\mon-red.exe --preflight
```

El informe queda en `data\preflight-last.json`.

### Si olvidaste el admin del portable

Con `mon-red.exe` detenido:

```powershell
.\scripts\reset-admin-setup.ps1
```

Luego vuelve a arrancar desde `dist\` y crea el administrador en `http://127.0.0.1:8440`. Se conserva inventario/tickets; solo se reinicia el acceso.

## Compilación (solo desarrolladores)

```powershell
powershell -ExecutionPolicy Bypass -File .\compilar.ps1
powershell -ExecutionPolicy Bypass -File .\probar.ps1
```

- **`compilar.ps1`** → genera/actualiza `dist\mon-red.exe` y `dist\mon-red-agent.exe` (cache en `build\`).
- **`probar.ps1`** → arranca el portable. Panel: `http://127.0.0.1:8440`.
- **No se genera instalador**: el uso oficial es la carpeta `dist`.

### Liberar espacio de compilación

`build\` puede ocupar varios GB. Cuando ya no compiles:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Más detalle: [docs/ESTRUCTURA.md](docs/ESTRUCTURA.md) · [docs/MANTENIMIENTO-DISCO.md](docs/MANTENIMIENTO-DISCO.md) · [docs/COMANDOS-Y-OPERACION.md](docs/COMANDOS-Y-OPERACION.md).

## Servicio 24/7 (opcional, solo servidor)

Si quieres que arranque solo al encender Windows:

```powershell
.\scripts\install-windows-service.ps1 -Port 8440
```

Respaldos:

```powershell
.\scripts\backup-sqlite.ps1
```

## Mesa de servicio (helpdesk)

- **Técnicos / admin**: módulo **Tickets / Servicios** — cola con prioridad, categoría, asignación, comentarios, evidencias y chip **SLA**.
- **Reporteros**: al iniciar sesión ven el **Centro de ayuda** para reportar fallas y seguir sus tickets.
- **Reportes públicos (PIN)**: en **Sistema** activa el portal `/?mode=report` para que el personal reporte **sin crear usuario**; se registra IP y cruce con inventario. Ver [COMANDOS-Y-OPERACION.md](docs/COMANDOS-Y-OPERACION.md).
- **SLA de tickets**: configurable en **Sistema → Umbrales**.
- **Notificaciones**: WhatsApp vía **whatsapp-web.js** (puente local; grupos o número), Telegram, email; plantillas y reglas `service_ticket` / `maintenance_*`. Guía: [docs/WHATSAPP-WEBJS.md](docs/WHATSAPP-WEBJS.md).
- Acceso previsto en **LAN/VPN** (`host = 0.0.0.0` en `mon-red.toml`). No expongas el panel a Internet en esta etapa.

## Desarrollo Local

Terminal 1 (Backend Rust):

```powershell
cd backend
cargo run
```

Terminal 2 (Frontend Vite con proxy `/api` -> `:8440`):

```powershell
cd frontend
npm run dev
```

Recuerda: la base de desarrollo (`backend\data`) es independiente de la del portable (`dist\data`).
