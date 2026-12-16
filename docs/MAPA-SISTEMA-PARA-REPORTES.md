# Mapa del sistema MON-RED (para diseñar informes)

Documento de referencia para armar un **modelo/plantilla de reporte**.

| Capa | Nombre |
|------|--------|
| **Motor / vendor** | **MON-RED** (binario, rutas técnicas) |
| **Nombre del sistema (instalación)** | Configurable en **Configuración → Empresa** (ej. **B.U.H.O**) |
| **Cliente / empresa** | Perfil Empresa (razón social, RIF, marca, pie de informe) |

---

## 1. Qué es el sistema (en una frase)

Plataforma **on‑premise** (Windows, SQLite, puerto 8440) que une en un solo producto:

1. **Monitoreo y auditoría de red** (NOC / inventario / incidentes / SLA)  
2. **Mesa de servicio** (tickets / portal de empleados)  
3. **Seguridad de red básica** (escáner, hallazgos, syslog)  
4. **Gobierno** (usuarios, roles, bitácora, respaldos, marca empresa)

Despliegue típico: un PC servidor en LAN/VPN; el resto entra por navegador.

---

## 2. Quién lo usa

| Rol práctico | Qué hace |
|--------------|----------|
| **Admin** | Usuarios, roles, umbrales, SNMP, subredes, Empresa, respaldos, canales de alerta |
| **Operador / técnico de red** | Equipos, NOC, incidentes, escáner, syslog, diagnóstico, remoto, informes |
| **Técnico de tickets** | Cola de mesa de servicio, asignar, evidencias, cerrar |
| **Reportero (empleado)** | Solo portal público/PIN: abrir y comentar tickets (no ve el panel de red) |

---

## 3. Dos modos de trabajo (UI)

| Modo | Módulos principales |
|------|---------------------|
| **Redes** | Inicio, NOC, Equipos, Topología, Auditoría Red, Incidentes, Notificaciones, Turno, Syslog, Conocimiento, Reportes/SLA, Sistema |
| **Tickets** | Dashboard tickets, Mesa de servicio, Notificaciones, Conocimiento, Reportes/SLA, Sistema |

---

## 4. Módulos y qué se puede hacer (inventario funcional)

### 4.1 Inicio (Overview)
- Resumen de flota: totales por estado (online, degradado, offline, etc.).
- Acceso rápido al estado general de la red.

### 4.2 NOC / Wallboard
- Muro operativo a pantalla completa / TV.
- Atención de incidentes en vivo, rotación de paneles, sonido (según config).

### 4.3 Equipos (inventario)
- Alta / edición / baja de dispositivos.
- Tipos: PC, servidor, router, switch, firewall, AP, impresora, fiscal, UPS, cámara, etc.
- Datos típicos: código/asset tag, nombre, hostname, IP, MAC, sede, área, criticidad, responsable.
- Servicios por equipo (HTTP/TCP/puertos, SSL days remaining).
- Import CSV, plantillas.
- Sondeo manual (`check-now`, check-all).
- Tendencias (latencia / uptime histórico).
- Token de agente, telemetría (CPU, RAM, disco, etc.) y umbrales.
- Diagnóstico (herramientas de red).
- Acceso remoto (lanzar sesión / RDP) con auditoría.

### 4.4 Topología
- Vista de relaciones / mapa lógico de la red inventariada.

### 4.5 Auditoría de red (Escáner)
- Escaneo de subredes / rangos configurables.
- Programación de escaneos.
- Snapshots y diff entre escaneos.
- **Hallazgos** (`findings`): p.ej. host no inventariado (rogue), cambio de MAC, drift de puertos.
- Estados de hallazgo: abierto / reconocido / cerrado (según flujo).

### 4.6 Incidentes y SLA
- Incidentes automáticos o operativos ligados a equipos.
- Severidad / criticidad, estado (abierto, ack, resuelto…).
- Runbooks / pasos de atención.
- Export forense de incidente (paquete).
- Políticas SLA de atención (plazos por criticidad) para red y para tickets.
- Ventanas de mantenimiento.

### 4.7 Notificaciones / Alertas
- Canales: email, webhooks, plantillas, (WhatsApp si está configurado).
- Reglas y políticas de escalamiento.
- Historial de entregas.
- Prueba de canal.

### 4.8 Turno / Handoff
- Quién está de turno (duty shifts).
- Resumen de handoff entre operadores.

### 4.9 Syslog
- Receptor UDP de syslog (routers, firewalls, servidores).
- Eventos, reglas de alerta sobre mensajes.
- Retención configurable.

### 4.10 Mesa de servicio (Tickets)
- Tickets: crear, asignar, estados, prioridades, categorías, sedes.
- Evidencias fotográficas (antes/durante/después).
- Comentarios / timeline.
- Dashboard de cola.
- Portal público con PIN (empleados sin cuenta completa).
- SLA de tickets.

### 4.11 Conocimiento
- Artículos / base de conocimiento operativa.
- Pistas (hints) ligadas a incidencias o tickets.

### 4.12 Reportes / SLA / Auditoría (lo que hoy imprime)
- Bitácora de auditoría (acciones de usuarios) con cadena SHA-256 verificable.
- **Reporte ejecutivo** (período 7/30/90 días):
  - Totales de flota + SLA flota + MTTR + incidentes abiertos + hallazgos abiertos
  - Inventario con SLA/uptime por equipo
  - Certificados TLS próximos a vencer
  - Hallazgos de seguridad abiertos
  - Últimas sesiones remotas auditadas
- Export: PDF vía impresión navegador, Excel ejecutivo, CSV inventario, CSV bitácora.
- Reportes programados (diario/semanal) a un canal de alerta.

### 4.13 Sistema (configuración)
- Instancia: salud, preflight, respaldo cifrado, disco, prune.
- **Empresa**: **nombre del sistema** (p. ej. B.U.H.O), nombre comercial, razón social, RIF, dirección, ciudad, teléfono, correo, web, pie de informe, **logo empresa** + **logo sistema** (reemplaza MON-RED).
- ~~Licencia~~: retirada del producto operativo (sin `.lic` ni bloqueo por seats).
- Umbrales / SLA.
- Perfiles SNMP.
- Subredes del escáner.
- Widget / TV.
- Seguridad: contraseña, MFA/TOTP, sesiones.
- Usuarios y roles/permisos (RBAC).
- Portal público (PIN, límites).

### 4.14 Otros modos
- **Widget** de estado de red (ventana compacta / TV).
- **Panel local** (`?mode=control`): arranque, migraciones, apagar (loopback).
- **Tray** Windows: abrir panel, autostart, preflight, salir.

---

## 5. Datos que el informe ejecutivo YA puede mostrar hoy

Fuente API: `GET /api/reports/executive?days=N`

| Bloque | Campos / contenido |
|--------|---------------------|
| **Empresa** | `organization_name`, `product_name` (sistema), legal_name, tax_id, address, city, phone, email, website, report_footer, has_logo |
| **Meta** | `generated_at`, `generated_by`, `period_days` |
| **Totales** | total_devices, online, degraded, offline, unreachable, maintenance, unknown, open_incidents, open_findings |
| **SLA** | fleet_sla_pct, mttr_minutes, incidents_in_period, resolved_in_period |
| **Inventario (filas)** | asset_tag, display_name, hostname, device_type, ip_address, site_name, department, assigned_user, criticality, status, last_latency_ms, uptime_30d_pct |
| **Incidentes recientes** | device_name, type, severity, status, title, started_at, resolved_at |
| **Hallazgos** | severity, summary, ip_address, status, detected_at… |
| **Certificados SSL** | device, service, target, days_remaining, expires_at, subject |
| **Remotos** | actor, summary, created_at (desde bitácora) |

Productos de salida actuales: `GET /api/reports/executive.html` (imprimir/PDF), `.xlsx`, CSV inventario BUHO, CSV bitácora BUHO.

---

## 6. Otros informes / exportaciones que existen (además del ejecutivo)

| Salida | Contenido |
|--------|-----------|
| CSV inventario | Flota de equipos |
| CSV bitácora | Eventos de auditoría |
| XLSX ejecutivo | Portada, KPIs, Inventario, Incidentes, Seguridad, Bitácora |
| ZIP incidente | Paquete forense de un incidente |
| Reportes programados | Resumen por email/canal (ejecutivo / seguridad / remotos) |

---

## 7. Ideas de “tipos de reporte” que puedes modelar

Usa esto como menú al diseñar tu plantilla (puedes hacer **uno solo** o una familia):

| Tipo sugerido | Incluye | Público típico |
|---------------|---------|----------------|
| **A. Ejecutivo gerencial** (1–2 pág.) | Cabecera empresa, KPIs, top hallazgos, SLA/MTTR, pie | Gerencia / dueño |
| **B. Operativo de red** | Inventario+SLA, offline, incidentes abiertos, certs SSL | Jefe de sistemas |
| **C. Seguridad de red** | Hallazgos (rogue/MAC/puertos), resumen por severidad, tendencias de escaneo | Seguridad / auditoría |
| **D. Mesa de servicio** | Tickets abiertos/cerrados, SLA tickets, categorías, tiempos | Mesa / gerencia ops |
| **E. Cumplimiento / bitácora** | Cadena SHA-256, accesos remotos, cambios críticos | Auditoría interna |
| **F. Turno / handoff** | Quién entrega, incidentes abiertos, tickets pendientes | Operadores de turno |

El PDF “Imprimir” (`executive.html`) integra **A+B+C+D+E** (KPIs, inventario/TLS, tickets del período, bitácora SHA-256).

---

## 8. Elementos de marca que tu modelo debe contemplar

| Elemento | Origen |
|----------|--------|
| Logo cliente | Configuración → Empresa (o mark por defecto si no hay logo) |
| Nombre del sistema | Empresa (`product_name`, ej. B.U.H.O) |
| Nombre en informes | Empresa (`name`) |
| ~~Licenciado a~~ | Retirado — usar solo datos de Empresa |
| RIF / razón social / dirección / tel / mail / web / pie | Empresa |
| Motor | MON-RED (siempre) |
| Sistema en cabecera | `product_name` de Empresa |
| Período | 7 / 30 / 90 días (o el que definas) |
| Emisor | Usuario que genera |
| Fecha/hora generación | Servidor |

---

## 9. Cómo facilitarnos tu modelo (para implementarlo igual)

Puedes entregar **cualquiera** de esto:

1. **PDF o Word/PowerPoint** de 1–2 páginas “así debe verse” (con secciones nombradas).  
2. **Imagen/sketch** anotado (cabecera / KPIs / tablas / pie).  
3. **Lista de secciones** ordenadas + columnas exactas de cada tabla.  
4. Opcional: qué **no** debe salir (ej. no URL localhost, no tema oscuro).

Indica también:
- Tamaño: **A4 vertical** (recomendado) u otro  
- ¿Un solo reporte ejecutivo o varios tipos (A/B/C…)?  
- ¿Incluir tickets en el mismo PDF o aparte?

Con eso adaptamos la plantilla print (y alineamos Excel) a **tu** modelo.

---

## 10. Límites actuales (para no prometer de más en el primer modelo)

- El PDF actual es **impresión del navegador**, no un generador PDF servidor.  
- El ejecutivo **no incluye aún** cola completa de tickets ni gráficos de tendencia largos.  
- Datos vacíos (0 equipos) son posibles en instalaciones nuevas; el diseño debe contemplar “sin datos”.  
- Escala y tipografía de pantalla ≠ tipografía de impresión (hay que separar plantilla print).
