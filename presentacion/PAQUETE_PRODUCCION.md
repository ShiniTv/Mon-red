# Paquete de Producción Audiovisual y Auditoría — MON-RED 2.0

**Alcance:** Auditoría técnica y funcional verificada sobre el código fuente real de `ShiniTv/Mon-red` (`v2.0.0`) y paquete completo de pre-producción, grabación de pantalla, locución IA y post-producción.

> **Regla de verificación:** Cada módulo, tabla, endpoint, permiso y comportamiento descrito aquí fue verificado directamente en `backend/src/**`, `backend/migrations_pg/**`, `frontend/src/**`, `agent/src/**` e `integrations/whatsapp-webjs/**`. No existen métricas inventadas ni módulos ficticios.

---

## FASE 1 — Auditoría Profunda, Mapa Real y Cálculo de Duración

### 1.1 Estado real de capacidades (Implementadas vs. Configurables vs. Legado)

| Clasificación | Componentes verificados en el código |
|---|---|
| **Activas / Implementadas por defecto** | Backend Rust (`mon-red-server` v2.0.0 en Axum 0.8 + Tokio) con SPA React 19 embebida vía `rust-embed`; base de datos **PostgreSQL 16+** (40 tablas, 4 migraciones en `migrations_pg/`); motor de sondeo ICMP/TCP/HTTP/SNMP/Agente + correlación padre-hijo (`root_incident_id`); mesa de servicio (`service_records`) con evidencias WebP y SLA; portal público `/report` (configurable on/off); escáner CIDR hasta `/22` (máx. 1024 IPs) con snapshots diff y hallazgos (`rogue_host`, `mac_change`, `port_drift`, `ip_conflict`); receptor Syslog UDP (`5140`); bitácora WORM con hash chain SHA-256; RBAC con 4 roles base + roles editables + 31 permisos + overrides por usuario; acceso remoto launcher (RDP/SSH/TeamViewer/AnyDesk/RustDesk); diagnóstico (`ping`, `traceroute`, `dns`, `tcp`, `http`, `compare-neighbors`); exportaciones XLSX/HTML/CSV; agente `mon-red-agent`; modo `/widget` y `/control` (loopback). |
| **Configurables (requieren credenciales o activación)** | Autenticación LDAP/LDAPS (`[ldap]` en `mon-red.toml`); MFA obligatorio por rol (`require_mfa_roles = ["admin"]`); políticas de alerta P2–P4 (P1 viene activa, P2/P3/P4 desactivadas por defecto en `0001_baseline.sql`); canales de notificación Telegram, Webhook, Email SMTP y puente local WhatsApp (`integrations/whatsapp-webjs`); ventanas de mantenimiento y turnos (`duty_shifts`); reportes programados (`scheduled_reports` diarios/semanales); TLS propio (`tls_cert_path` / `tls_key_path`) o `behind_https`; política de sesión única (`auth_single_session_on_login`); allowlist de Syslog (`allowed_sources`); portal público con PIN (`/report`). |
| **Legado / Retirado (sin bloqueo activo)** | **Licenciamiento `.lic` (Ed25519):** el emisor `issue-license` y la verificación Ed25519 permanecen en `backend/src/license.rs`, pero `license_middleware` y `feature_middleware` fueron convertidos explícitamente en *no-op* (`always allow`), y `frontend/src/nav.ts` indica que todas las secciones están controladas únicamente por permisos RBAC. Asimismo, `PRODUCT.md` aún menciona SQLite como motor on-prem anterior, pero el binario actual compila exclusivamente contra `sqlx` + `postgres`. |

---

### 1.2 Mapa Real del Sistema

#### A. Superficies Web (Frontend React 19 + TypeScript + Vite 6 + Tailwind v4)
1. **Panel Staff (`/app/<sección>`)** — 14 secciones divididas en 2 entornos conmutables:
   - **Entorno Red (12 secciones):** `overview` (Inicio), `noc` (NOC / Wallboard), `devices` (Equipos + Drawer), `topology` (Topología padre-hijo), `scanner` (Auditoría de red), `incidents` (Incidentes y Runbooks), `notifications` (Canales, reglas y entregas), `handoff` (Entrega de turno), `syslog` (Eventos y reglas Syslog), `knowledge` (Base de conocimiento), `audit` (Bitácora WORM y reportes), `settings` (Configuración).
   - **Entorno Tickets (6 secciones):** `ticketsDashboard` (`/app/tickets` — Dashboard y cola de mesa de servicio), `services` (`/app/services` — Portal/gestión operativa de tickets, agenda y evidencias), más acceso compartido a `notifications`, `knowledge`, `audit` y `settings`.
2. **Portal Público con PIN (`/report`)** — Creación rápida de tickets para empleados sin cuenta staff, protegido con PIN hasheado con Argon2 y rate limit persistente por IP (20 envíos/hora en `login_rate_limits`) más umbrales de escalamiento automático a prioridad `critical` por IP/MAC repetida.
3. **Panel de Control Local (`/control`)** — Solo accesible por `PeerIp` loopback (`127.0.0.1` / `::1`, ignorando `X-Forwarded-For`). Permite ver estado, activar/desactivar inicio automático con Windows, ejecutar `--preflight`, apagar ordenadamente (`shutdown`) y solicitar `factory-reset`.
4. **Widget / Monitor Secundario (`/widget` y `/widget?fs=1`)** — Vista compacta (`400 × 560`) o pantalla completa para monitor secundario/TV NOC.

#### B. Roles y RBAC (31 permisos granulares en `backend/src/permissions.rs`)
- **4 roles de sistema no eliminables:**
  - `admin` (Administrador): 31 permisos completos.
  - `technician` (Técnico): 22 permisos operativos (red, escáner, incidentes, tickets, turno, conocimiento; sin gestión de usuarios/roles/reglas syslog/configuración global).
  - `auditor` (Auditor): 14 permisos de solo lectura (`*.view` en red, incidentes, tickets, auditoría y configuración).
  - `reporter` (Reportero): 3 permisos (`portal.use`, `tickets.create`, `tickets.view_own`).
- **Extensibilidad:** Creación y edición de **roles personalizados** (`roles` + `role_permissions`) y **excepciones por usuario** (`user_permission_overrides` con efecto `grant` o `deny`), con bloqueo de seguridad para impedir que un admin se quite `roles.manage` o deje el sistema sin usuarios con `roles.manage`.

#### C. Base de Datos PostgreSQL 16+ (40 tablas en `migrations_pg/0001_baseline.sql` + `0002..0004`)
- **Identidad y acceso (7):** `users`, `sessions`, `app_settings`, `roles`, `role_permissions`, `user_permission_overrides`, `login_rate_limits`.
- **Inventario, monitoreo y telemetría (10):** `snmp_profiles`, `devices`, `device_remote_access`, `check_results`, `daily_uptime_stats`, `device_services`, `device_metrics`, `device_interfaces`, `metric_thresholds`, `remote_command_jobs`.
- **Incidentes, alertas y mantenimiento (11):** `incidents`, `runbooks`, `incident_runbook_checks`, `alert_channels`, `alert_rules`, `alert_deliveries`, `alert_message_templates`, `alert_policies`, `scheduled_reports`, `maintenance_windows`, `maintenance_notify_state`.
- **Auditoría de red y Syslog (6):** `scan_schedules`, `scan_snapshots`, `network_findings`, `network_policies`, `syslog_events`, `syslog_rules`.
- **Operación y mesa de ayuda (6):** `knowledge_articles`, `duty_shifts`, `service_records`, `service_media`, `service_comments`, `audit_logs` (con triggers PL/pgSQL `audit_logs_forbid_update` y `audit_logs_forbid_delete`).

#### D. API, Tiempo Real y Seguridad (`backend/src/api/mod.rs`)
- **114 definiciones de ruta** (`113` bajo `/api/*` + `/health`) con compresión gzip (`CompressionLayer`), límite de cuerpo alineado a 10 MiB+ (`DefaultBodyLimit`), CORS restringido a `localhost` por defecto y cabeceras HTTP de seguridad (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `HSTS` cuando TLS/HTTPS activo).
- **Tiempo real:** `GET /api/events` vía **SSE** (Server-Sent Events) usando `tokio::sync::broadcast` con keep-alive cada 15 s y evento `resync_required` si hay desfase.
- **Seguridad verificada:**
  - Contraseñas y PINs con **Argon2**.
  - Sesiones en cookie `HttpOnly`, `SameSite=Lax`, SHA-256 del token almacenado en `sessions`.
  - **MFA TOTP** (`totp-rs`) exigible por rol (`require_mfa_roles`).
  - Cifrado en reposo **AES-256-GCM** (`SecretBox` en `crypto.rs`, prefijo `enc:v1:` y respaldos `MRB1` con `mon-red.key` de 32 bytes o `MON_RED_SECRET_KEY`) para tokens, contraseñas SMTP, comunidades SNMP y dumps de PostgreSQL.
  - Protección **SSRF** (`ssrf.rs`): bloquea metadatos cloud (`169.254.169.254`, `metadata.google.internal`, IPv4 decimal, link-local y esquemas no HTTP/S) permitiendo RFC1918 LAN.
  - **Agente (`mon-red-agent`)**: autenticación por Bearer `mra_…` (hash SHA-256), caducidad (`token_ttl_days = 90`), vinculación opcional a primera IP (`bind_client_ip = true`), rate limit mínimo de telemetría y lista blanca estricta de comandos remotos (`system_info`, `flush_dns`, `service_restart`).

#### E. Automatizaciones en Segundo Plano (Workers Tokio)
1. **Motor de monitoreo** (`monitor/mod.rs`): tick cada 5 s con semáforo (`max_concurrent_checks = 32`), ráfaga ICMP (`ping_count = 3`), jitter/pérdida, probes TCP/HTTP/TLS (días restantes SSL), detección de agentes inactivos (`agent_stale_minutes`), correlación padre-hijo y auto-respaldo cifrado `pg_dump`.
2. **Motor SNMP** (`snmp/mod.rs` + `v3.rs`): sondeo periódico SNMP v2c/v3 (MD5/SHA-1/SHA-256, DES/AES) para CPU, RAM, disco, interfaces (bps/errores), tóner (Printer-MIB), batería/energía UPS (UPS-MIB) y temperatura MikroTik.
3. **Worker de alertas** (`alerts/mod.rs`): cola persistente `alert_deliveries` con reintentos (hasta 4 intentos) hacia Telegram, Webhook, Email SMTP (`lettre`) y puente local WhatsApp (`whatsapp-webjs` en `127.0.0.1:3001` con `SEND_GAP_MS=4000` y rate limit anti-ban).
4. **Escáner programado** (`scanner/mod.rs`): escaneos periódicos CIDR/`IP-IP` con comparación contra último snapshot (`rogue_host`, `mac_change`, `port_drift`).
5. **Receptor Syslog UDP** (`syslog/mod.rs`): escucha UDP (puerto `5140` / `514`) con parseo PRI/facility/severity y evaluación de reglas regex.
6. **Worker de reportes programados** (`api/mod.rs`): envíos diarios o semanales (`executive`, `security`, `remote`) por canal configurado.

---

### 1.3 Cálculo de Duración Óptima y Estructura de Capítulos

Con base en la complejidad real auditada (2 ejes operativos de igual peso + 14 secciones + 4 superficies + motor Rust/PostgreSQL/Agente/WORM), un video de 5 minutos dejaría fuera flujos clave. A una cadencia conversacional natural de **~135–138 palabras por minuto**, el guion verificado tiene **1,434 palabras habladas** (~10 min 35 s de locución + ~40 s de pausas y respiración visual entre capítulos), dando una duración óptima de **11 minutos 15 segundos** en un **Video Máster** de **8 capítulos** autocontenidos.

| Cap. | Título | Tiempo | Duración | Palabras exactas | Audiencia foco | Corte Ejecutivo (3:30) |
|---|---|---|---|---|---|---|
| **1** | Gancho y Problema: Redes y Tickets en Silos | `00:00 – 01:10` | `1:10` | 152 | Empresarios / General | **SÍ (1:10 completo)** |
| **2** | Visión Global y Primer Contacto (Inicio + NOC) | `01:10 – 02:25` | `1:15` | 163 | Empresarios / Operadores | **SÍ (1:15 completo)** |
| **3** | Inventario, Topología y Monitoreo Multi-protocolo | `02:25 – 03:50` | `1:25` | 184 | Operadores / Técnicos | Omitir detalle |
| **4** | Incidentes con SLA, Runbooks y Alertas Inteligentes | `03:50 – 05:10` | `1:20` | 171 | Operadores / Directivos | Omitir detalle |
| **5** | Mesa de Servicio, Portal con PIN y Evidencias | `05:10 – 06:35` | `1:25` | 189 | Empleados / Operadores | **SÍ (0:40 clave)** |
| **6** | Auditoría de Red, Escáner, Syslog y Acceso Remoto | `06:35 – 08:00` | `1:25` | 184 | Operadores / TI | Omitir detalle |
| **7** | Arquitectura Interna, Seguridad WORM y Stack Real | `08:00 – 09:40` | `1:40` | 207 | Equipo Técnico | Omitir detalle |
| **8** | Despliegue On-Premise, Agente y Cierre | `09:40 – 11:15` | `1:35` | 184 | Directivos / Técnico | **SÍ (0:25 cierre)** |
| **TOTAL** | **Video Máster Capitulado** | **`00:00 – 11:15`** | **`11:15`** | **1,434** | **Triple Audiencia** | **Corte Rápido: 3:30** |

> **Opción modular (cápsulas breves):** Cada capítulo entre `01:10` y `09:40` puede exportarse individualmente sin regrabar audio ni pantalla como cápsula de capacitación de **1.5 minutos** (NOC y Monitoreo, Incidentes y Alertas, Helpdesk y Portal `/report`, Seguridad y Arquitectura).

---

## FASE 2 — Dirección de Arte, Guion Técnico, Runbook y Post-Producción

### 2.1 Dirección de Arte, Ritmo y Mezcla de Audio

- **Paleta cromática oficial (fiel a `frontend/src/styles/apple-theme.css`):**
  - **Modo NOC Oscuro (portada, arquitectura y tomas nocturnas/wallboard):** Lienzo `#000000`, superficies `#1d1d1f` y `#2c2c2e`, acento `#0a84ff`, OK `#30d158`, Advertencia `#ffd60a`, Crítico `#ff453a`, Texto `#f5f5f7` / `#a1a1a6`.
  - **Modo Claro Operate (demos operativas y portal):** Lienzo `#f5f5f7`, tarjetas `#ffffff`, acento `#0071e3`, OK `#248a3d`, Advertencia `#b25000`, Crítico `#d70015`, Texto `#1d1d1f` / `#6e6e73`.
- **Tipografía:** `SF Pro` / stack nativo del sistema (`-apple-system`, `Segoe UI`, `system-ui`) para títulos y copy; `SF Mono` / `Consolas` con `tabular-nums` para IPs, latencias, hashes, puertos y comandos.
- **Estilo de Motion Graphics:** Sobrio y técnico (*Linear Operate*). Sin gradientes púrpuras genéricos ni rebotes exagerados. Entradas y callouts en `220–280 ms` con `cubic-bezier(0.22, 1, 0.36, 1)`.
- **Curva de ritmo:**
  - `00:00–01:10` (Gancho): Ágil, cortes cada 4–6 segundos entre diapositiva HTML y pantallazos reales.
  - `01:10–08:00` (Demos operativas): Pausado y claro; zoom suave `115%–130%` en campos y resultados clave; respiración de `0.8–1.2 s` entre acciones.
  - `08:00–09:40` (Arquitectura): Limpio, diagramas SVG animados capa por capa mientras la voz explica el flujo de datos.
- **Subtítulos dinámicos:** Parte inferior centrada (zona segura 90 px desde el borde), fuente semibold blanca sobre pastilla oscura semitransparente `rgba(0,0,0,0.72)`, máx. 2 líneas de 42 caracteres, resaltando en `#0a84ff` o `#30d158` términos clave.
- **Mezcla de audio (Estándar YouTube / Web `-14 LUFS`):**
  - **Voz en off (IA):** `-14 LUFS` integrados, picos normalizados a `-3 dB`, filtro pasa-altos suave a `80 Hz`.
  - **Música de fondo (ambient tech / minimal pulse sin letra):** `-26 dB` en pasajes hablados (`-18 dB` en intro/outro), con *sidechain ducking* de `-6` a `-8 dB` cuando entra la voz.
  - **SFX (sutiles, sin saturar):** Clic suave/tick de UI y *whoosh* corto a `-18 dB` a `-22 dB` solo en cambios de capítulo o aparición de callouts críticos.

---

### 2.2 Guion Técnico Audiovisual

| Capítulo / Tiempo | Audiencia foco | Voz en off exacta (resumen sincronizado; texto completo en `guion_locucion_ia.txt`) | Fuente visual (Sistema real vs. HTML) | Acción de pantalla exacta | Animación / Zoom / Callout | Transición y SFX |
|---|---|---|---|---|---|---|
| **Cap. 1**<br>`00:00 – 01:10` | Empresarios / General | *"En muchas empresas, la red se vigila por un lado y las fallas del personal llegan por otro..."* → Presenta el costo operativo de herramientas aisladas y la propuesta unificada de MON-RED 2.0 on-premise. | **HTML Slide 1 (Portada)** → corte a **HTML Slide 2 (Problema vs. Visión)** → flash rápido de **Sistema Real (`/app/overview`)**. | Slide 1 fija 4 s → transición a Slide 2 → clic en toggle "Fragmentado vs. Unificado" → corte al panel real en `overview`. | Entrada de anillo de salud + aparición secuencial de 3 tarjetas de dolor operativo; callout con "1 servidor · LAN/VPN · Sin SaaS". | Fade desde negro `0.4 s` + pulso musical entrante; *whoosh* suave (`-20 dB`) al pasar a Slide 2. |
| **Cap. 2**<br>`01:10 – 02:25` | Empresarios / Operadores | *"Al entrar a MON-RED, la pantalla de inicio responde una sola pregunta en menos de dos segundos..."* → Explica `PageSituation`, `SignalStrip`, `NocPage` (wallboard) y `Ctrl+K` (`CommandPalette`). | **Sistema Real (`/app/overview`)** → **Sistema Real (`/app/noc`)** → **Sistema Real (`/widget?fs=1`)**. | En `/app/overview`: hover en anillo de salud y sparklines (3 s). Clic en "NOC" en sidebar. Pausa 4 s en tarjetas wallboard. Presionar `Ctrl+K`, escribir `router` y cerrar con `Esc`. | Zoom `120%` al anillo de salud (`PageSituation`) y a las métricas tabulares; callout `"< 2 s para diagnosticar estado"`. | Corte limpio + *ui-tick* (`-22 dB`) al abrir `Ctrl+K`. |
| **Cap. 3**<br>`02:25 – 03:50` | Operadores / Técnicos | *"El corazón del monitoreo vive en el inventario de equipos..."* → Muestra `DevicesPage`, `DeviceDrawer`, sondas (`ICMP`, `TCP`, `HTTP`, `SNMP`, `Agente`), servicios TLS/HTTP y `TopologyPage` con correlación padre-hijo. | **Sistema Real (`/app/devices`)** → **DeviceDrawer** → **Sistema Real (`/app/topology`)** → apoyo **HTML Slide 3 (Mapa de módulos)**. | Clic en un router o servidor → abre `DeviceDrawer` → scroll por tendencias de latencia/jitter, servicios (TLS días restantes) y pestaña SNMP/interfaces → clic en "Topología" → expandir árbol padre-hijo. | Zoom `125%` a gráfico de latencia/pérdida y días SSL; flecha SVG sobre enlace padre-hijo en topología (`root_incident_id`). | Cross-dissolve `0.3 s` entre Drawer y Topología; *whoosh* corto al mostrar Slide 3. |
| **Cap. 4**<br>`03:50 – 05:10` | Operadores / Directivos | *"Cuando un enlace principal cae, muchas herramientas inundan el teléfono con cincuenta alertas..."* → Muestra supresión de hijos, `IncidentsPage`, `IncidentDrawer` con `RunbooksPanel`, SLA, `HandoffPage` y `NotificationsPage` (políticas P1–P4 y WhatsApp/Telegram/Email). | **Sistema Real (`/app/incidents`)** → **IncidentDrawer + Runbook** → **Sistema Real (`/app/handoff`)** → **Sistema Real (`/app/notifications`)**. | Abrir incidente activo → marcar 2 pasos del runbook en `IncidentDrawer` → ir a `Handoff` (ver turno y resumen) → ir a `Notifications` (mostrar políticas P1–P4 e historial de entregas). | Callout `"Supresión de alertas en cascada"` + zoom `120%` sobre `SlaBadge` y checkbox del runbook; badge en P1 `"Activa por defecto"`. | Corte rítmico por acción + *soft-click* (`-22 dB`) en checkboxes y tabs. |
| **Cap. 5**<br>`05:10 – 06:35` | Empleados / Operadores | *"MON-RED le da exactamente el mismo peso a la mesa de ayuda..."* → Cambio al entorno **Tickets** (`ticketsDashboard`, `services`), creación desde **Portal Público `/report`** con PIN, adjunto WebP antes/durante/después y reporte ejecutivo XLSX/HTML. | **Sistema Real (`/report` en ventana privada/limpia)** → cambio a **Entorno Tickets (`/app/tickets` y `/app/services`)** → descarga/vista de **Reporte Ejecutivo**. | En `/report`: ingresar PIN, elegir categoría ("No imprime la facturadora"), enviar ticket (pausa 2 s en confirmación) → cambiar en sidebar a entorno **Tickets** → abrir ticket recién creado → subir foto evidencia y cambiar estado a `in_progress` / `closed`. | Pantalla dividida breve (izquierda `/report`, derecha `/app/tickets`) para mostrar entrada inmediata; zoom `125%` a la tarjeta SLA y miniatura WebP. | *Slide-wipe* lateral `0.35 s` entre portal empleado y panel técnico. |
| **Cap. 6**<br>`06:35 – 08:00` | Operadores / TI | *"Más allá del ping, la red cambia todos los días..."* → Escáner de subred (`ScannerPage`, tope `/22` / 1024 IPs, diff de snapshots y `network_findings`), `SyslogPage` (UDP 5140 + reglas regex) y acceso remoto auditado (`remote-launch` + `diagnose`). | **Sistema Real (`/app/scanner`)** → **Sistema Real (`/app/syslog`)** → **DeviceDrawer (Diagnóstico y Acceso Remoto)**. | En `/app/scanner`: mostrar subred `/24`, clic en "Escanear" o abrir snapshot diff y pestaña Hallazgos (`rogue_host`, `mac_change`, `port_drift`) → ir a `/app/syslog` → volver a `DeviceDrawer` y pulsar `ping`/`traceroute` y botones RDP/AnyDesk/RustDesk. | Timelapse `2x` si el escaneo tarda > 3 s; zoom `125%` a la tabla diff y motivo obligatorio de auditoría en acceso remoto. | *Whoosh* técnico + *data-blip* sutil al aparecer hallazgos. |
| **Cap. 7**<br>`08:00 – 09:40` | Equipo Técnico | *"Detrás de esta interfaz hay un único ejecutable compilado en Rust..."* → Explicación profunda de arquitectura por capas, PostgreSQL 16 (40 tablas), WORM `audit_logs` con hash chain SHA-256, `SecretBox` AES-256-GCM, Argon2 + TOTP MFA, validación SSRF y SSE en `/app/audit` y `/app/settings`. | **HTML Slide 5 (Arquitectura interactiva)** → **HTML Slide 6 (Seguridad & Stack)** → **Sistema Real (`/app/audit` botón "Verificar cadena" + `/app/settings`)**. | En Slide 5: clic secuencial en cada una de las 5 capas SVG (UI → API → Motores → PostgreSQL/Crypto → Integraciones). Corte a `/app/audit`: clic en verificar cadena WORM. Corte a `/app/settings`: mostrar pestañas Roles/Permisos, Empresa y Seguridad. | Iluminación capa por capa en SVG; zoom `130%` sobre `prev_hash` / `entry_hash` y verificación `OK` de la cadena WORM. | *Tech-pulse* suave en transiciones entre capas SVG. |
| **Cap. 8**<br>`09:40 – 11:15` | Directivos / Técnico | *"Todo este ecosistema se despliega sin depender de la nube..."* → `mon-red.exe` portable + PostgreSQL nativo (o Docker en lab), `/control` loopback, agente `mon-red-agent.exe` con comandos en lista blanca, y resumen de cierre. | **Sistema Real (`/control`)** → **Terminal PowerShell (arranque `mon-red-agent` / `preflight`)** → **HTML Slide 7 / Portada de cierre**. | En `/control`: mostrar autostart y estado preflight → corte a terminal mostrando `--preflight OK` y `mon-red-agent.exe --server ... --token mra_...` → cierre en HTML Slide 1/7 con tagline y resumen. | Callout `"1 binario · 1 base PostgreSQL · Control total on-premise"`; fade out limpio de pantalla y música. | *Fade out* de música `2.5 s` hasta silencio completo. |

---

### 2.3 Runbook de Grabación de Pantalla (Pre-producción en silencio)

**Configuración recomendada (OBS Studio o Microsoft Clipchamp):**
- **Resolución y FPS:** `1920×1080` (o `3840×2160`) a `60 fps`, formato `.mkv` (remux a `.mp4` en OBS), escala del navegador al `100%` (o `110%` si grabas en 4K para mayor nitidez de texto Operate `13px`), **sin audio de micrófono ni escritorio**.
- **Datos de prueba realistas previos (sin datos sensibles reales):**
  - Configurar `organization_name` en `mon-red.toml` / Empresa como `"Empresa Demo"`.
  - Tener **10–15 equipos** cargados (ej. `Gateway MikroTik` `192.168.1.1` padre de `Switch Core`, `Servidor Facturación`, `UPS Sala TI`, `Impresora Caja`, `Cámara Acceso`; al menos 1 equipo en estado `degraded` o `offline` con incidente abierto, y 1 equipo con `mon-red-agent.exe` enviando CPU/RAM/disco).
  - Tener al menos **1 canal configurado** (ej. Webhook/Email de prueba), **3–4 tickets** en cola, **1 snapshot de escaneo**, **eventos Syslog** visibles y **2 artículos** en Base de Conocimiento.

| Toma | Fuente / URL exacta | Preparación previa | Secuencia exacta de cursor y pausas (en silencio) | Duración clip |
|---|---|---|---|---|
| **T01** | `presentacion/index.html` (Slide 1 y Slide 2, tecla `F`) | Activar modo `Completo` y pulsar `F` para pantalla limpia. | 1) Mantener Slide 1 quieta **5 s**. 2) Flecha derecha a Slide 2, esperar **3 s**. 3) Hacer clic en el selector comparativo ("Silos vs. MON-RED") y esperar **4 s**. | `~14 s` |
| **T02** | `http://127.0.0.1:8440/app/overview` | Tema oscuro NOC activo, sesión admin iniciada. | 1) Dejar vista fija **3 s**. 2) Mover cursor sobre el anillo de salud (`PageSituation`), pausar **2 s**. 3) Recorrer horizontalmente las tarjetas de `SignalStrip`, pausar **3 s**. 4) Presionar `Ctrl+K`, escribir `mikrotik` lento, esperar **2 s**, pulsar `Esc`. | `~15 s` |
| **T03** | `http://127.0.0.1:8440/app/noc` y `/widget?fs=1` | Equipos variados en NOC (online + 1 alerta). | 1) Abrir `/app/noc`, esperar **5 s** sin mover el ratón (para toma limpia de wallboard). 2) Cambiar a pestaña con `/widget?fs=1`, esperar **4 s**. | `~10 s` |
| **T04** | `http://127.0.0.1:8440/app/devices` | Lista de 10+ equipos visible. | 1) Mostrar listado **3 s**, usar buscador o filtro por tipo y limpiar. 2) Clic en un equipo con métricas (agente o SNMP) para abrir `DeviceDrawer`, esperar **2 s**. 3) Scroll suave mostrando latencia/jitter, servicios (HTTP/TLS) e interfaces/métricas, pausando **3 s** en cada bloque. | `~22 s` |
| **T05** | `http://127.0.0.1:8440/app/topology` | Equipos vinculados con `parent_device_id`. | 1) Abrir topología, esperar **3 s**. 2) Hacer hover sobre el nodo padre (`Gateway`) y sobre un nodo hijo dependiente, pausar **3 s**. | `~10 s` |
| **T06** | `http://127.0.0.1:8440/app/incidents` y `/app/handoff` | Al menos 1 incidente abierto con runbook asociado. | 1) Mostrar lista de incidentes **3 s**. 2) Clic para abrir `IncidentDrawer`, pausar **2 s** en `SlaBadge`. 3) Marcar 2 casillas del runbook paso a paso (esperar **1.5 s** por clic). 4) Ir en el sidebar a `Entrega de turno` (`/app/handoff`), scroll suave y pausa **4 s**. | `~20 s` |
| **T07** | `http://127.0.0.1:8440/app/notifications` | Políticas P1–P4 visibles + historial `alert_deliveries`. | 1) Abrir `/app/notifications`, pausar **3 s** en canales y políticas P1–P4. 2) Clic en tab/sección de entregas y pausar **3 s**. | `~10 s` |
| **T08** | `http://127.0.0.1:8440/report` (ventana incógnito) | Portal `/report` habilitado en Ajustes con PIN `1234` de prueba. | 1) Mostrar pantalla limpia **2 s**. 2) Seleccionar falla rápida ("No imprime la facturadora"), llenar departamento/ubicación/solicitante e ingresar PIN, pausar **1.5 s**. 3) Clic en Enviar y mantener pantalla de confirmación **4 s**. | `~18 s` |
| **T09** | `http://127.0.0.1:8440/app/tickets` y `/app/services` | Cambiar selector de entorno a **Tickets**. | 1) Mostrar dashboard `/app/tickets` **3 s**. 2) Clic en el ticket recién creado en T08, abrir detalle **2 s**. 3) Subir imagen de prueba (captura neutra) como evidencia `before`, pausar **3 s**. 4) Cambiar estado a `En progreso` y agregar comentario breve. 5) Mostrar botón de exportar reporte ejecutivo. | `~24 s` |
| **T10** | `http://127.0.0.1:8440/app/scanner` | Subred `/24` local configurada. | 1) Abrir `/app/scanner`, mostrar rango `/24` y botón Escanear **2 s**. 2) Lanzar escaneo (o abrir último snapshot diff), pausar **4 s** en resultados y **4 s** en pestaña Hallazgos. | `~16 s` |
| **T11** | `http://127.0.0.1:8440/app/syslog` + `DeviceDrawer` | Reglas Syslog activas y logs de prueba; equipo con acceso remoto configurado. | 1) Mostrar `/app/syslog` con tabla y reglas regex **4 s**. 2) Abrir cualquier `DeviceDrawer` → sección Diagnóstico → clic en `Ping`, esperar salida **3 s**. 3) Hover sobre botones RDP / SSH / RustDesk / AnyDesk y campo motivo, esperar **3 s**. | `~16 s` |
| **T12** | `presentacion/index.html` (Slides 3, 4, 5 y 6, tecla `F`) | Modo `Técnico` o `Completo` + tecla `F`. | 1) Slide 3 (Mapa módulos): clic en 3 nodos distintos dejando **3 s** cada tarjeta. 2) Slide 4 (Flujos): avanzar 4 pasos de un flujo, **2 s** por paso. 3) Slide 5 (Arquitectura SVG): clic secuencial en las 5 capas, **3 s** por capa. 4) Slide 6 (Seguridad & Stack): scroll suave **4 s**. | `~38 s` |
| **T13** | `http://127.0.0.1:8440/app/audit` y `/app/settings` | Bitácora con acciones previas registradas. | 1) En `/app/audit`: clic en **"Verificar integridad"** (cadena SHA-256), pausar **3 s** sobre resultado válido. 2) Ir a `/app/settings`: mostrar brevemente pestañas `Empresa`, `Roles y permisos` (excepciones por usuario) y `Seguridad` (TOTP/sesiones), **2.5 s** cada una. | `~16 s` |
| **T14** | `http://127.0.0.1:8440/control` + PowerShell + Slide 7 | Terminal PowerShell con fuente grande (`16pt`) en `Mon-red\dist`. | 1) En `/control`: mostrar estado local y preflight **3 s**. 2) En terminal: ejecutar `.\mon-red.exe --preflight` y mostrar salida `Preflight OK`, pausar **3 s**. 3) Corte a Slide 7 / Slide 1 de `presentacion/index.html` y mantener **5 s**. | `~15 s` |

---

### 2.4 Guía de Post-Producción y Checklist de Exportación

1. **Sincronización voz → imagen:** Importa primero los 8 audios de `guion_locucion_ia.txt` por capítulo dejando `0.8 s` de aire entre capítulos. Luego recorta las tomas `T01–T14` sobre la pista de voz (nunca al revés).
2. **Pantalla dividida (Split-screen):**
   - En **Cap. 5 (`05:35–06:00`)**: izquierda `/report` (empleado enviando reporte) | derecha `/app/tickets` (técnico recibiendo en cola).
   - En **Cap. 4 (`04:05–04:25`)**: arriba lista de incidentes / topología | abajo alerta formateada.
3. **Jump-cuts y Timelapses:**
   - Acelera a `2.5x–4x` esperas de escaneo (`/app/scanner`) o carga inicial de gráficos para que ningún tiempo muerto supere `1.5 s`.
4. **Zoom-ins guiados (`115%–130%`, curva *Ease-In-Out* de `0.4 s`):**
   - Anillo de salud en `overview`; gráfica de latencia/jitter y días SSL en `DeviceDrawer`; `SlaBadge` y pasos de runbook; resultado `OK` de verificación de cadena SHA-256 en `/app/audit`; comando `mon-red-agent.exe` en terminal.
5. **Mezcla de HTML interactivo y sistema real:**
   - Usa las vistas de `/presentacion/index.html` en **modo pantalla limpia (`F`)** como "capas de explicación conceptual y arquitectura" al abrir un capítulo y en el Cap. 7, y regresa al sistema real para la demostración tangible.
6. **Checklist de exportación (16:9):**
   - [ ] Resolución `1920×1080` (o `3840×2160`), `60 fps` constantes, relación `16:9`.
   - [ ] Códec H.264 (`High Profile`), bitrate CBR/VBR `18–25 Mbps` (1080p) o `45–60 Mbps` (4K).
   - [ ] Audio AAC `48 kHz`, `320 kbps` estéreo, sonoridad integrada `-14 LUFS` (±1 LU), pico verdadero ≤ `-1.5 dBTP`.
   - [ ] Ninguna IP pública real ni contraseña de producción visible en pantalla.
   - [ ] Marcadores de capítulo YouTube añadidos en la descripción (`00:00`, `01:10`, `02:25`, `03:50`, `05:10`, `06:35`, `08:00`, `09:40`).
