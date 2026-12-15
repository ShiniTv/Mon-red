# Inventario de datos para plantillas de reporte

Motor: **MON-RED**. Nombre del sistema / logos: **Configuración → Empresa**.

Usa este documento para diseñar PDF/Word/Excel. Marca **[HOY]** = ya sale en el reporte ejecutivo. **[DISP]** = existe en el sistema y se puede añadir a una plantilla. **[FILTRO]** = se puede filtrar.

---

## 0. Cabecera y marca (toda plantilla)

| Campo | Origen | Notas |
|-------|--------|--------|
| Logo empresa | Empresa → **Logo de la empresa** | Cliente / portada de informes |
| Logo sistema | Empresa → **Logo del sistema** | Departamento / panel (si vacío = mark motor MON-RED adjunto) |
| Nombre del sistema | `product_name` | Ej. B.U.H.O |
| Nombre empresa | `name` / `organization_name` | Ej. Grupo San Juan C.A. |
| Razón social | `legal_name` | |
| RIF / NIT | `tax_id` | |
| Dirección | `address` | |
| Ciudad / sede | `city` | |
| Teléfono | `phone` | |
| Correo | `email` | |
| Sitio web | `website` | |
| Pie de informe | `report_footer` | Texto libre confidencial |
| Licenciado a | Licencia `.lic` | Informativo |
| Motor | Siempre `MON-RED` | Pie “Powered by” opcional |
| Título del reporte | Definido por plantilla | Ej. “Informe ejecutivo de red” |
| Período | 7 / 30 / 90 / custom días | **[FILTRO]** `days` |
| Filtro área | `department` | **[FILTRO]** |
| Filtro sede | `site_name` | **[FILTRO]** |
| Generado el | `generated_at` | ISO datetime |
| Emitido por | `generated_by` | Usuario |

---

## 1. KPIs / totales de flota **[HOY]**

| Campo | Significado |
|-------|-------------|
| `total_devices` | Equipos en inventario (según filtro) |
| `online` | En línea |
| `degraded` | Degradado (latencia/pérdida) |
| `offline` | Fuera de línea |
| `unreachable` | Inalcanzable |
| `maintenance` | En mantenimiento |
| `unknown` | Estado desconocido |
| `open_incidents` | Incidentes no resueltos (global) |
| `open_findings` | Hallazgos de red abiertos |

---

## 2. SLA / MTTR de red **[HOY]**

| Campo | Significado |
|-------|-------------|
| `fleet_sla_pct` | % disponibilidad media flota en el período |
| `mttr_minutes` | Tiempo medio de resolución (minutos) |
| `incidents_in_period` | Incidentes iniciados en el período |
| `resolved_in_period` | De esos, cuántos cerrados |

---

## 3. Inventario de equipos (filas) **[HOY]**

| Campo | Significado |
|-------|-------------|
| `asset_tag` | Código / etiqueta |
| `display_name` | Nombre visible |
| `hostname` | Hostname |
| `device_type` | server, workstation, router, switch, firewall, ap, ups, nas, pos, printer, fiscal_printer, dvr, camera, phone_ip, other |
| `ip_address` | IP |
| `site_name` | Sede |
| `department` | Área / departamento |
| `assigned_user` | Responsable |
| `criticality` | critical / high / medium / low |
| `status` | online / degraded / offline / unreachable / maintenance / unknown |
| `last_latency_ms` | Última latencia |
| `uptime_30d_pct` | % uptime en el período del reporte |

**También existen en el sistema [DISP] (aún no en ejecutivo):** MAC, vendor, OS, ubicación, tags, método de chequeo, puertos TCP, parent/topología, SNMP, notas, maintenance_until, telemetría agente (CPU/RAM/disco/temp).

---

## 4. Incidentes de red **[HOY]** (hasta 100 del período)

| Campo | Significado |
|-------|-------------|
| `device_name` | Equipo |
| `incident_type` | Tipo |
| `severity` | critical / high / medium / low |
| `status` | abierto / ack / resuelto… |
| `title` | Título |
| `started_at` | Inicio |
| `resolved_at` | Cierre (si hay) |

**[DISP]:** runbooks, pasos, asignado, export forense ZIP, ventanas de mantenimiento, SLA por criticidad.

---

## 5. Hallazgos de seguridad de red **[HOY]** (hasta 50)

| Campo | Significado |
|-------|-------------|
| `finding_type` | Tipo (rogue, MAC change, port drift…) |
| `severity` | Severidad |
| `ip_address` | IP |
| `mac_address` | MAC |
| `hostname` | Hostname visto |
| `summary` | Resumen |
| `status` | open / acknowledged / closed… |
| `detected_at` | Detectado |

**[DISP]:** diffs de escaneo (IPs añadidas/quitadas/cambiadas), historial de snapshots.

---

## 6. Certificados TLS por vencer **[HOY]** (≤ 45 días)

| Campo | Significado |
|-------|-------------|
| `device_name` | Equipo |
| `service_name` | Servicio |
| `target` | Host:puerto / URL |
| `ssl_days_remaining` | Días restantes |
| `ssl_expires_at` | Fecha expiración |
| `ssl_subject` | Subject del certificado |

---

## 7. Sesiones / acciones remotas **[HOY]** (últimas 50)

De bitácora (`action` tipo `remote.*`):

| Campo | Significado |
|-------|-------------|
| `actor_username` | Quién |
| `action` | Acción |
| `summary` | Resumen |
| `entity_id` | Equipo / entidad |
| `client_ip` | IP cliente |
| `created_at` | Cuándo |
| `entry_hash` / `prev_hash` | Cadena auditoría |

---

## 8. Bitácora completa de auditoría **[DISP]** (CSV hoy; PDF plantilla aparte)

| Campo | Significado |
|-------|-------------|
| `actor_username` | Usuario |
| `action` | Acción (login, company.update, remote…, etc.) |
| `entity_type` / `entity_id` | Objeto afectado |
| `summary` | Texto |
| `metadata_json` / `before_json` / `after_json` | Detalle |
| `client_ip` | IP |
| `created_at` | Fecha |
| Cadena SHA-256 | Verificación de integridad |

---

## 9. Mesa de servicio / tickets **[DISP]** (aún NO en PDF ejecutivo)

| Campo | Significado |
|-------|-------------|
| `issue_key` | Clave / número |
| `title` / `description` | Asunto y detalle |
| `service_type` | Tipo de servicio |
| `status` | open / in_progress / scheduled / closed… |
| `category` | Categoría |
| `priority` | Prioridad |
| `department` | Área |
| `location_text` | Ubicación |
| `device_name` / `device_hostname` | Equipo ligado (si hay) |
| `requester_name` | Solicitante |
| `assigned_to_name` | Asignado |
| `performed_by_name` | Quien ejecutó |
| `performed_at` / `completed_at` / `closed_at` | Fechas |
| `sla_due_at` | Vencimiento SLA ticket |
| `media_count` / `comment_count` | Evidencias y comentarios |
| Comentarios | autor, texto, fecha |
| Evidencias | fotos antes/durante/después (URLs/archivos) |

KPIs tickets posibles: abiertos, en progreso, cerrados en período, vencidos SLA, por categoría/prioridad/sede.

---

## 10. Turno / handoff **[DISP]**

| Campo | Significado |
|-------|-------------|
| Operadores de turno | nombre, turno, sede |
| `open_incidents` / `critical_open` / `high_open` | Conteo |
| `unassigned_open` | Sin asignar |
| `sla_at_risk` | En riesgo SLA |
| `notes` | Notas de entrega |
| Turnos programados | label, horario, recurrencia, sede |

---

## 11. Syslog **[DISP]**

| Campo | Significado |
|-------|-------------|
| Fuente IP | Equipo emisor |
| Severidad / facility | Nivel |
| Mensaje | Texto |
| Timestamp | Cuándo |
| Reglas de alerta | Coincidencias disparadas |

---

## 12. Topología / relaciones **[DISP]**

Parent/child entre equipos, mapa lógico (mejor como anexo visual que como tabla densa).

---

## 13. Conocimiento **[DISP]**

Título, cuerpo, tags, vínculo a incidente/ticket (anexo o referencias, no núcleo del ejecutivo).

---

## 14. Tipos de reporte sugeridos (qué bloques mezclar)

| Tipo | Bloques recomendados |
|------|----------------------|
| **A. Ejecutivo gerencial** | Cabecera + KPIs §1–2 + top 5 hallazgos + top incidentes + pie |
| **B. Operativo de red** | Cabecera + §1–4 + certs §6 + offline destacados |
| **C. Seguridad** | Cabecera + §5 + resumen por severidad + remotos §7 |
| **D. Mesa de servicio** | Cabecera + §9 KPIs + tabla tickets |
| **E. Cumplimiento** | Cabecera + §8 bitácora + §7 remotos + verificación hash |
| **F. Handoff de turno** | Cabecera + §10 + incidentes abiertos + tickets abiertos |

---

## 15. Formatos de salida actuales

| Formato | Qué incluye hoy |
|---------|-----------------|
| Impresión HTML → PDF | Ejecutivo A+B+C (sin tickets) |
| Excel `.xlsx` | Portada + inventario/SLA (+ hojas del ejecutivo) |
| CSV inventario | Flota |
| CSV bitácora | Auditoría |
| ZIP incidente | Paquete forense de un incidente |
| Programado (canal) | Resumen a email/webhook |

---

## 16. Cómo entregarnos tu plantilla

1. PDF/Word/PPT o imagen anotada.  
2. Lista ordenada de secciones + columnas exactas.  
3. Indicar: A4 sí/no · un tipo o varios (A–F) · ¿tickets en el mismo PDF?

Con eso fijamos la plantilla de impresión a tu modelo.
