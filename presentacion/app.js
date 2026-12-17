(() => {
  'use strict';

  /* ─── Datos reales auditados desde ShiniTv/Mon-red ─── */

  const SLIDE_META = [
    { index: 0, title: 'Portada de Impacto', chapters: [1], desc: 'Propuesta de valor, triple audiencia y métricas reales del código.' },
    { index: 1, title: 'Problema y Visión Global', chapters: [1, 2], desc: 'Silos operativos vs. paridad Red ↔ Tickets en 4 superficies.' },
    { index: 2, title: 'Mapa Interactivo de Módulos', chapters: [3, 4, 5, 6], desc: '14 módulos reales con entradas, salidas, permisos y conexiones.' },
    { index: 3, title: 'Flujos Operativos E2E', chapters: [3, 4, 5, 6, 8], desc: 'Recorrido animado paso a paso de los 4 procesos principales.' },
    { index: 4, title: 'Arquitectura Técnica SVG', chapters: [7], desc: 'Diagrama clicable por capas: UI, Axum, Tokio, PostgreSQL y Agente.' },
    { index: 5, title: 'Seguridad, WORM y Stack', chapters: [7, 8], desc: 'Bitácora SHA-256, AES-256-GCM, Argon2, SSRF y stack verificado.' },
    { index: 6, title: 'Plan de Video y Tomas Reales', chapters: [8], desc: '8 capítulos (11:15), corte ejecutivo (3:30) y runbook T01–T14.' }
  ];

  const MODULES = [
    {
      id: 'overview',
      name: 'Inicio (Overview)',
      domain: 'red',
      route: '/app/overview',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'exec ops',
      users: 'Admin, Técnico, Auditor',
      brief: 'Responde en <2 s si la red está sana o qué cola requiere atención.',
      does: 'Consolida anillo de salud, equipos por estado, incidentes abiertos, tickets pendientes y sparklines de tendencia.',
      inputs: ['GET /api/overview', 'Stream SSE /api/events', 'Estado de check_results y incidents'],
      outputs: ['Vista ejecutiva inmediata', 'Accesos rápidos a DeviceDrawer e IncidentDrawer'],
      connects: ['NOC', 'Equipos', 'Incidentes', 'Tickets']
    },
    {
      id: 'noc',
      name: 'NOC & Widget / TV',
      domain: 'red',
      route: '/app/noc · /widget',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops exec',
      users: 'Operadores NOC, Monitores TV',
      brief: 'Wallboard de vigilancia continua y vista compacta para monitor secundario.',
      does: 'Muestra tarjetas de equipos críticos, latencia tabular en tiempo real y modo pantalla completa (/widget?fs=1).',
      inputs: ['GET /api/overview', 'SSE /api/events'],
      outputs: ['Tablero de sala de operaciones', 'Alertas visuales y sonoras opcionales'],
      connects: ['Inicio', 'Incidentes', 'Equipos']
    },
    {
      id: 'devices',
      name: 'Equipos, Sondas y SNMP',
      domain: 'red',
      route: '/app/devices',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops tech',
      users: 'Admin, Técnico, Auditor (lectura)',
      brief: 'Inventario de 15 tipos de equipo con monitoreo multi-protocolo y acceso remoto.',
      does: 'Sondea ICMP en ráfaga, TCP, HTTP/HTTPS (con vencimiento TLS), SNMP v2c/v3 (interfaces, tóner, UPS, MikroTik) y métricas del agente. Soporta importación CSV y diagnóstico directo.',
      inputs: ['CSV / Formulario / Plantillas', 'Sondas Tokio Semaphore (32)', 'SNMP v2c/v3 & Agente mra_…'],
      outputs: ['check_results', 'daily_uptime_stats', 'device_metrics', 'device_interfaces'],
      connects: ['Topología', 'Incidentes', 'Agente', 'Conocimiento']
    },
    {
      id: 'topology',
      name: 'Topología Padre-Hijo',
      domain: 'red',
      route: '/app/topology',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops tech',
      users: 'Admin, Técnico, Auditor',
      brief: 'Jerarquía de dependencias de red para suprimir falsas alarmas en cascada.',
      does: 'Relaciona cada dispositivo con parent_device_id; si el padre cae, los hijos dependientes marcan unreachable y agrupan alertas bajo root_incident_id.',
      inputs: ['GET /api/topology', 'devices.parent_device_id'],
      outputs: ['Árbol visual de dependencias', 'Supresión automática de alertas hijas'],
      connects: ['Equipos', 'Incidentes']
    },
    {
      id: 'scanner',
      name: 'Escáner y Auditoría de Red',
      domain: 'red',
      route: '/app/scanner',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops tech',
      users: 'Admin, Técnico, Auditor (lectura)',
      brief: 'Descubrimiento CIDR (hasta /22, máx. 1024 IPs) y diff de seguridad.',
      does: 'Escanea bajo demanda o por cron, guarda scan_snapshots y compara con el anterior para detectar rogue_host, mac_change, port_drift e ip_conflict contra network_policies.',
      inputs: ['CIDR o rango IP-IP (≤1024 IPs)', 'scan_schedules', 'network_policies'],
      outputs: ['scan_snapshots', 'network_findings', 'Alertas P3 de seguridad'],
      connects: ['Equipos', 'Notificaciones']
    },
    {
      id: 'syslog',
      name: 'Receptor Syslog UDP',
      domain: 'red',
      route: '/app/syslog',
      status: 'Configurable',
      statusClass: 'warn',
      audience: 'tech ops',
      users: 'Admin, Técnico, Auditor',
      brief: 'Escucha UDP (puerto 5140/514) para eventos de MikroTik, Cisco y Windows.',
      does: 'Parsea prioridad/facility/severity, filtra por allowed_sources (IP/CIDR) y evalúa reglas regex en syslog_rules para disparar incidentes o notificaciones.',
      inputs: ['Paquetes UDP :5140', 'syslog.allowed_sources', 'syslog_rules (regex)'],
      outputs: ['syslog_events', 'Alertas syslog_alert'],
      connects: ['Equipos', 'Notificaciones']
    },
    {
      id: 'incidents',
      name: 'Incidentes, SLA y Runbooks',
      domain: 'incidents',
      route: '/app/incidents',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops exec',
      users: 'Admin, Técnico, Auditor (lectura)',
      brief: 'Ciclo de vida de incidentes con tiempos objetivo SLA y listas de verificación.',
      does: 'Gestiona estados open → acknowledged → resolved, asignaciones, checklists interactivos (RunbooksPanel), artículos de conocimiento y exportación individual.',
      inputs: ['Fallos de monitor/SNMP/Syslog/Scanner', 'sla targets', 'runbooks'],
      outputs: ['incidents', 'incident_runbook_checks', 'Reportes de disponibilidad'],
      connects: ['Topología', 'Notificaciones', 'Entrega de Turno', 'Conocimiento']
    },
    {
      id: 'notifications',
      name: 'Notificaciones y Políticas P1–P4',
      domain: 'incidents',
      route: '/app/notifications',
      status: 'Configurable',
      statusClass: 'warn',
      audience: 'ops tech',
      users: 'Admin, Técnico',
      brief: 'Enrutamiento inteligente multicanal con reintentos y ventanas de silencio.',
      does: 'Evalúa políticas P1 (activa por defecto) y P2–P4 (opcionales), aplica plantillas {{var}}, respeta maintenance_windows y encola entregas en alert_deliveries (hasta 4 intentos).',
      inputs: ['Telegram / SMTP / Webhook / WhatsApp WebJS', 'alert_policies', 'maintenance_windows'],
      outputs: ['alert_deliveries (sent/failed)', 'Reportes programados diarios/semanales'],
      connects: ['Incidentes', 'Tickets', 'Escáner']
    },
    {
      id: 'handoff',
      name: 'Entrega de Turno (Handoff)',
      domain: 'incidents',
      route: '/app/handoff',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops exec',
      users: 'Admin, Técnico, Auditor',
      brief: 'Resumen operativo para cambio de guardia sin perder contexto.',
      does: 'Consolida guardias activas (duty_shifts), incidentes abiertos o recientes y tickets pendientes o con SLA próximo a vencer.',
      inputs: ['GET /api/handoff', 'duty_shifts', 'incidents & service_records'],
      outputs: ['Tablero de relevo de turno'],
      connects: ['Incidentes', 'Tickets']
    },
    {
      id: 'tickets',
      name: 'Mesa de Servicio y Tickets',
      domain: 'tickets',
      route: '/app/tickets · /app/services',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops exec',
      users: 'Admin, Técnico, Auditor (lectura)',
      brief: 'Helpdesk completo: cola por SLA, agenda, comentarios y evidencias WebP.',
      does: 'Administra solicitudes (hardware, red, impresora, cámara, facturación, caja, software, otro), citas programadas y adjuntos comprimidos a WebP con hash SHA-256.',
      inputs: ['Creación interna o desde /report', 'service_sla targets', 'Imágenes antes/durante/después'],
      outputs: ['service_records', 'service_media (WebP + thumb)', 'Reportes ejecutivos XLSX/HTML'],
      connects: ['Portal Público', 'Equipos', 'Notificaciones']
    },
    {
      id: 'portal',
      name: 'Portal Público con PIN',
      domain: 'tickets',
      route: '/report',
      status: 'Configurable',
      statusClass: 'warn',
      audience: 'exec ops',
      users: 'Empleados (sin cuenta staff)',
      brief: 'Ventanilla simple para empleados protegida por PIN Argon2 y rate limit.',
      does: 'Permite reportar fallas rápidas por departamento y ubicación; limita a 20 envíos/hora por IP y escala automáticamente a critical si se superan umbrales por IP/MAC.',
      inputs: ['POST /api/public/tickets', 'PIN Argon2', 'IP/MAC cliente'],
      outputs: ['Ticket directo en /app/tickets', 'Aviso opcional P4'],
      connects: ['Mesa de Servicio', 'Notificaciones']
    },
    {
      id: 'knowledge',
      name: 'Base de Conocimiento',
      domain: 'tickets',
      route: '/app/knowledge',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'ops tech',
      users: 'Admin, Técnico, Auditor',
      brief: 'Guías internas vinculadas por equipo, tipo de dispositivo o fabricante.',
      does: 'Muestra artículos sugeridos automáticamente dentro de DeviceDrawer e IncidentDrawer para acelerar diagnósticos repetitivos.',
      inputs: ['knowledge_articles', 'Filtros device_id / device_type / vendor'],
      outputs: ['Asistencia contextual en incidentes y fichas'],
      connects: ['Equipos', 'Incidentes']
    },
    {
      id: 'audit',
      name: 'Bitácora WORM y Reportes',
      domain: 'security',
      route: '/app/audit',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'exec tech',
      users: 'Admin, Auditor, Técnico (consulta)',
      brief: 'Registro inmutable con cadena SHA-256 y exportaciones gerenciales.',
      does: 'Registra diffs before/after en PostgreSQL bloqueado contra UPDATE/DELETE por triggers; verifica integridad de la cadena y exporta XLSX, HTML y CSV.',
      inputs: ['Eventos de auth, red, tickets, roles y sistema'],
      outputs: ['Verificación SHA-256 OK/FAIL', 'executive.xlsx / executive.html / CSV'],
      connects: ['Configuración', 'Acceso Remoto', 'Tickets']
    },
    {
      id: 'settings',
      name: 'Configuración, RBAC y Control Local',
      domain: 'security',
      route: '/app/settings · /control',
      status: 'Activo',
      statusClass: 'ok',
      audience: 'tech exec',
      users: 'Admin (y localhost en /control)',
      brief: 'Roles editables (31 permisos), Empresa, MFA, respaldos cifrados y autostart.',
      does: 'Gestiona usuarios, roles + overrides grant/deny, perfil Empresa, TOTP MFA, política de sesión única, backups cifrados MRB1, poda de disco y control loopback (/control).',
      inputs: ['roles / user_permission_overrides', 'mon-red.toml', 'PeerIp loopback'],
      outputs: ['Control de acceso efectivo', 'Respaldos .pg.dump.enc'],
      connects: ['Bitácora WORM', 'Agente', 'Todos los módulos']
    }
  ];

  const FLOWS = [
    {
      id: 'outage',
      tab: 'Caída + Topología',
      title: 'Caída de enlace → Correlación padre-hijo → Runbook y Cierre',
      subtitle: 'Cómo MON-RED evita tormentas de alertas cuando falla un nodo troncal.',
      steps: [
        {
          title: '1. Sonda detecta fallo',
          actor: 'Motor Tokio (cada 5 s)',
          desc: 'La ráfaga ICMP/TCP sobre el Gateway supera el umbral fail_threshold configurado.',
          tech: 'monitor/mod.rs → check_results INSERT + consecutive_failures',
          audience: 'tech ops'
        },
        {
          title: '2. Correlación Topológica',
          actor: 'Árbol parent_device_id',
          desc: 'Los switches y APs hijos cuyo padre está offline pasan a estado unreachable sin abrir 30 incidentes paralelos.',
          tech: 'incidents.root_incident_id + suppressed_children_count++',
          audience: 'ops exec'
        },
        {
          title: '3. Política P1 y Alerta',
          actor: 'Worker alert_deliveries',
          desc: 'Si no hay ventana de mantenimiento activa, P1 envía aviso único a Telegram, Email o puente WhatsApp.',
          tech: 'alert_policies (P1) → cola con máx. 4 reintentos',
          audience: 'exec ops'
        },
        {
          title: '4. Runbook y Diagnóstico',
          actor: 'Técnico en IncidentDrawer',
          desc: 'El operador sigue los pasos del runbook, lanza ping/traceroute y consulta artículos vinculados.',
          tech: 'POST /api/incidents/{id}/steps + POST /api/devices/{id}/diagnose',
          audience: 'ops'
        },
        {
          title: '5. Recuperación y WORM',
          actor: 'Cierre + Bitácora SHA-256',
          desc: 'Al volver el enlace se registra recovery, nota de resolución y sello criptográfico en audit_logs.',
          tech: 'SSE broadcast → UI en vivo + entry_hash encadenado',
          audience: 'exec tech'
        }
      ]
    },
    {
      id: 'ticket',
      tab: 'Portal /report + SLA',
      title: 'Empleado reporta con PIN → Cola Tickets + SLA → Evidencia WebP',
      subtitle: 'Flujo completo de mesa de servicio sin fricción para el personal.',
      steps: [
        {
          title: '1. Acceso a /report',
          actor: 'Empleado (sin usuario)',
          desc: 'Abre la URL interna, elige falla rápida (ej. facturadora), departamento e ingresa el PIN numérico.',
          tech: 'GET /api/public/report-config + verificación Argon2',
          audience: 'exec ops'
        },
        {
          title: '2. Protección y Escalado',
          actor: 'Backend public_report.rs',
          desc: 'Aplica límite de 20 envíos/hora por IP y escala automáticamente a critical si hay reportes repetidos por IP/MAC.',
          tech: 'login_rate_limits (pubreport:{ip}) + app_settings límites',
          audience: 'tech'
        },
        {
          title: '3. Cola y Temporizador SLA',
          actor: 'Técnico en /app/tickets',
          desc: 'El ticket entra en vivo al tablero ordenado por prioridad y fecha límite sla_due_at.',
          tech: 'service_records INSERT + cálculo sla::service_minutes_for',
          audience: 'ops'
        },
        {
          title: '4. Evidencia WebP',
          actor: 'Técnico en campo / escritorio',
          desc: 'Sube fotos antes/durante/después; el servidor redimensiona, comprime a WebP y guarda SHA-256.',
          tech: 'POST /api/service-records/{id}/media (image + webp crates)',
          audience: 'ops tech'
        },
        {
          title: '5. Cierre y Reporte Gerencial',
          actor: 'Directivos / Auditoría',
          desc: 'El historial alimenta indicadores de reincidencia y se exporta a XLSX o HTML corporativo.',
          tech: 'GET /api/reports/executive.xlsx | .html',
          audience: 'exec'
        }
      ]
    },
    {
      id: 'scanner',
      tab: 'Escáner + Diff',
      title: 'Escaneo CIDR /22 → Snapshot Diff → Hallazgos de Seguridad',
      subtitle: 'Detección continua de intrusos, cambios de MAC y puertos abiertos inesperados.',
      steps: [
        {
          title: '1. Expansión Segura',
          actor: 'scanner/mod.rs',
          desc: 'Expande CIDR (máx. /22) o rango IP-IP con tope estricto de 1024 direcciones para proteger la LAN.',
          tech: 'expand_scan_target() → cap MAX_HOSTS = 1024',
          audience: 'tech'
        },
        {
          title: '2. Descubrimiento Paralelo',
          actor: 'Sondas ICMP + TCP + MAC',
          desc: 'Detecta hosts vivos, puertos clave, banners y fabricante OUI asociado a la dirección física.',
          tech: 'Semaphore concurrente → DiscoveredHost[]',
          audience: 'tech ops'
        },
        {
          title: '3. Captura de Snapshot',
          actor: 'Tabla scan_snapshots',
          desc: 'Almacena la foto completa de hosts y puertos activos con duración y conteo de cambios.',
          tech: 'POST /api/scanner/scan → scan_snapshots INSERT',
          audience: 'ops'
        },
        {
          title: '4. Comparación Diff',
          actor: 'Snapshot actual vs. previo',
          desc: 'Contrasta contra inventario y políticas permitidas detectando rogue_host, mac_change o port_drift.',
          tech: 'GET /api/scanner/snapshots/{id}/diff + network_policies',
          audience: 'ops tech'
        },
        {
          title: '5. Hallazgo y Alerta P3',
          actor: 'Tabla network_findings',
          desc: 'Crea hallazgo abierto (open/acknowledged/resolved/ignored) y notifica si P3 está habilitada.',
          tech: 'PATCH /api/findings/{id} + audit_logs',
          audience: 'exec ops'
        }
      ]
    },
    {
      id: 'agent',
      tab: 'Agente Rust',
      title: 'Agente mon-red-agent → Métricas → Comando Remoto Allowlisted',
      subtitle: 'Telemetría interna segura y acciones acotadas en servidores Windows/Linux.',
      steps: [
        {
          title: '1. Token mra_… Protegido',
          actor: 'Admin genera token',
          desc: 'El token se guarda solo como hash SHA-256, caduca por defecto a los 90 días y se fija a la primera IP.',
          tech: 'POST /api/devices/{id}/agent-token → bind_client_ip',
          audience: 'tech'
        },
        {
          title: '2. Push de Telemetría',
          actor: 'mon-red-agent.exe (sysinfo)',
          desc: 'Envía CPU, RAM, discos por volumen, uptime y estado de servicios vigilados cada 10–600 s.',
          tech: 'POST /api/agent/telemetry (Bearer mra_…)',
          audience: 'ops tech'
        },
        {
          title: '3. Evaluación de Umbrales',
          actor: 'metric_thresholds',
          desc: 'Compara contra umbrales warn/crit (global o por equipo) y abre incidente si se exceden.',
          tech: 'evaluate_metric_thresholds() → device_metrics INSERT',
          audience: 'ops'
        },
        {
          title: '4. Orden Remota Acotada',
          actor: 'Técnico en panel',
          desc: 'Solicita solo comandos de lista blanca (system_info, flush_dns, service_restart) con motivo obligatorio.',
          tech: 'POST /api/devices/{id}/remote-commands → remote_command_jobs',
          audience: 'tech ops'
        },
        {
          title: '5. Ejecución y Reporte',
          actor: 'Agente → Servidor',
          desc: 'El agente ejecuta sin shell arbitrario, devuelve stdout y exit_code, y queda auditado.',
          tech: 'POST /api/agent/jobs/{id}/complete + audit_logs',
          audience: 'tech exec'
        }
      ]
    }
  ];

  const ARCH_LAYERS = {
    ui: {
      title: '1. Capa UI Web Embebida (rust-embed)',
      badge: 'frontend/src/ → frontend/dist',
      summary: 'La interfaz React 19 + TypeScript se compila con Vite 6 y viaja incrustada dentro de mon-red.exe mediante rust-embed. No requiere servidor web externo.',
      bullets: [
        '14 secciones en /app/* conmutables entre entorno Red y entorno Tickets.',
        '3 superficies dedicadas: /report (portal PIN), /widget (TV/compacto) y /control (loopback).',
        'Actualización en tiempo real por EventSource (/api/events) y paleta rápida Ctrl+K (cmdk).',
        'Diseño Linear Operate + Apple HIG (apple-theme.css) adaptado a escritorio y móvil (<768px).'
      ]
    },
    api: {
      title: '2. Capa API HTTP & Seguridad (Axum 0.8 + Tower)',
      badge: 'backend/src/api/mod.rs · 114 rutas',
      summary: 'Router Axum con compresión gzip, CORS restringido a localhost por defecto, límite multipart ≥12 MiB y middleware de cabeceras de seguridad.',
      bullets: [
        'Auth Argon2 + cookies HttpOnly/SameSite=Lax + MFA TOTP obligatorio configurable por rol.',
        'Bind LDAP/LDAPS simple opcional y bloqueo persistente ante fuerza bruta (login_rate_limits).',
        'RBAC con 4 roles base + roles editables + 31 permisos + excepciones grant/deny por usuario.',
        'SSRF Guard (ssrf.rs) y verificación de PeerIp TCP real para rutas administrativas locales.'
      ]
    },
    engines: {
      title: '3. Motores Asíncronos en Segundo Plano (Tokio)',
      badge: 'monitor · snmp · scanner · syslog · alerts',
      summary: 'Seis trabajadores concurrentes en Tokio ejecutan la vigilancia y automatización continua sin bloquear las peticiones de usuario.',
      bullets: [
        'Monitor: tick 5 s, semáforo de 32 sondas paralelas (ICMP ráfaga, TCP, HTTP/TLS, agente stale).',
        'SNMP v2c/v3: sondeo USM (MD5/SHA-1/SHA-256 + DES/AES) para interfaces, tóner, UPS y temperatura.',
        'Escáner CIDR (/22 máx. 1024 IPs) + Syslog UDP (:5140) con regex + reportes programados.',
        'Cola persistente alert_deliveries con políticas P1–P4, plantillas {{var}} y reintentos.'
      ]
    },
    db: {
      title: '4. Persistencia PostgreSQL 16 + Cifrado en Reposo',
      badge: 'migrations_pg/ · 40 tablas · SecretBox',
      summary: 'Base PostgreSQL 16+ gestionada con SQLx y 4 migraciones explícitas, acompañada de almacenamiento local cifrado en data/.',
      bullets: [
        'Bitácora WORM (audit_logs): triggers impiden UPDATE/DELETE y encadenan cada fila con SHA-256.',
        'SecretBox (AES-256-GCM): cifra secretos en JSON (enc:v1:) y respaldos pg_dump (MRB1) con mon-red.key.',
        'Evidencias fotográficas (service_media): conversión a WebP, miniatura y huella SHA-256.',
        'Preflight automático en cada arranque (--preflight) con reporte en data/preflight-last.json.'
      ]
    },
    integrations: {
      title: '5. Agente Remoto & Integraciones Externas',
      badge: 'agent/ · integrations/whatsapp-webjs/',
      summary: 'Ecosistema conectado sin depender de servicios SaaS propietarios.',
      bullets: [
        'mon-red-agent.exe: binario Rust ligero con telemetría push y 3 comandos allowlisted.',
        'Puente WhatsApp local (Node + whatsapp-web.js en 127.0.0.1:3001) con cola, gap 4 s y rate limit.',
        'Canales nativos hacia Telegram Bot API, Email SMTP (lettre TLS) y Webhooks JSON.',
        'Lanzador auditado de acceso remoto: RDP (.rdp descargable), SSH, TeamViewer, AnyDesk y RustDesk.'
      ]
    }
  };

  const CHAPTERS = [
    {
      num: 1,
      time: '00:00 – 01:10',
      title: 'Gancho y Problema: Redes y Tickets en Silos',
      words: 152,
      source: 'HTML Slides 1–2 + Flash /app/overview',
      exec: true,
      clips: 'T01, T02',
      vo: 'En muchas empresas ocurre siempre lo mismo. La red se vigila con una herramienta, y las fallas del personal llegan por otro lado. A veces por mensajes sueltos, llamadas urgentes o planillas que nadie actualiza.\n\nCuando algo falla, el equipo técnico pierde minutos valiosos buscando qué ocurrió primero. Y la gerencia tampoco tiene una vista clara de cuánto tardan en resolverse los problemas.\n\nPara resolver esa brecha existe MON-RED.\n\nMON-RED es una plataforma interna de monitoreo de red, gestión de incidentes y mesa de servicio. Todo funciona dentro de un mismo sistema, instalado en tu propio servidor y sin depender de suscripciones en la nube.\n\nEl punto clave es su equilibrio. Vigila routers, servidores, impresoras o cámaras en tiempo real. Pero al mismo tiempo atiende los reportes diarios de los empleados con la misma prioridad operativa.\n\nUna sola pantalla, un solo historial, evidencia real y control total dentro de tu red privada.'
    },
    {
      num: 2,
      time: '01:10 – 02:25',
      title: 'Visión Global y Primer Contacto (Inicio + NOC)',
      words: 163,
      source: 'Sistema Real (/app/overview, /app/noc, /widget)',
      exec: true,
      clips: 'T02, T03',
      vo: 'Al entrar a MON-RED, la pantalla de inicio responde una pregunta en menos de dos segundos. La red está sana, o hay una cola que requiere atención inmediata.\n\nEn la parte superior ves el anillo de salud general junto a los indicadores clave. Equipos activos, degradados, fuera de línea, incidentes abiertos y tickets pendientes.\n\nDebajo aparecen las gráficas de tendencia rápida. Muestran latencia, disponibilidad y carga reciente sin llenar la vista de ruido visual. Todo está pensado para leerse rápido, tanto en escritorio como en teléfono desde el terreno.\n\nSi trabajas en una sala de operaciones o tienes un monitor dedicado, el modo NOC convierte la pantalla en un tablero de vigilancia continua. Y si solo quieres tener el pulso de la red en una esquina, el sistema incluye un modo widget compacto y otro para televisor.\n\nPara moverte rápido, basta con presionar Control más K. Desde esa paleta de comandos puedes saltar a cualquier módulo o buscar un equipo específico al instante.'
    },
    {
      num: 3,
      time: '02:25 – 03:50',
      title: 'Inventario, Topología y Monitoreo Multi-protocolo',
      words: 184,
      source: 'Sistema Real (/app/devices, Drawer, /app/topology)',
      exec: false,
      clips: 'T04, T05, T12',
      vo: 'El corazón del monitoreo vive en el inventario de equipos. Aquí puedes registrar servidores, routers, switches, firewalls, antenas, sistemas de energía ininterrumpida, cámaras, impresoras fiscales o puntos de venta. Incluso puedes importar lotes completos desde archivos CSV o usar plantillas predefinidas.\n\nCada equipo se evalúa con múltiples métodos de prueba. Sondeos de ping en ráfaga para medir latencia, variación y pérdida de paquetes. Verificación de puertos clave, peticiones web con validación de certificados digitales y consultas periódicas por protocolo de red.\n\nAl abrir la ficha de un dispositivo, ves su historial de latencia en el tiempo, sus servicios asociados y los días que faltan para que venza un certificado de seguridad.\n\nSi el equipo usa monitoreo avanzado por agente o protocolo SNMP versión dos o tres, también muestra procesador, memoria, disco, nivel de tóner, temperatura o batería. Incluso el tráfico y los errores por cada puerto de red.\n\nPero lo más útil está en la vista de topología. Allí defines qué equipo depende de otro. Si cae el enlace principal de internet, MON-RED entiende quién es el padre y evita falsas alarmas en cascada.'
    },
    {
      num: 4,
      time: '03:50 – 05:10',
      title: 'Incidentes con SLA, Runbooks y Alertas Inteligentes',
      words: 171,
      source: 'Sistema Real (/app/incidents, /handoff, /notifications)',
      exec: false,
      clips: 'T06, T07',
      vo: 'Cuando un equipo falla de verdad, se abre un incidente con nivel de severidad y tiempo objetivo de respuesta.\n\nGracias a la correlación de topología, el sistema agrupa las caídas dependientes bajo un incidente raíz. Así, el técnico atiende la causa real del problema en lugar de perderse entre alertas repetidas.\n\nAl abrir el incidente, el operador no improvisa. Cuenta con guías paso a paso llamadas runbooks, y artículos vinculados de la base de conocimiento, donde marca cada verificación y documenta la nota de cierre.\n\nCuando cambia el turno de guardia, el módulo de entrega de turno resume automáticamente qué incidentes siguen abiertos, qué tickets están vencidos y quién está asignado en ese momento.\n\nLas notificaciones tampoco saturan el teléfono. MON-RED trabaja con políticas por niveles de prioridad. Por defecto solo envía avisos críticos del negocio, y permite habilitar canales hacia Telegram, correo electrónico, webhooks o un puente local de WhatsApp con control de frecuencia y reintentos automáticos.\n\nAdemás, puedes programar ventanas de mantenimiento recurrentes para silenciar alertas durante cambios planificados.'
    },
    {
      num: 5,
      time: '05:10 – 06:35',
      title: 'Mesa de Servicio, Portal con PIN y Evidencias',
      words: 189,
      source: 'Sistema Real (/report + /app/tickets + /app/services)',
      exec: true,
      clips: 'T08, T09 (split-screen)',
      vo: 'MON-RED le da exactamente el mismo peso a la mesa de ayuda que al monitoreo de red. Desde el selector del menú lateral, el equipo cambia al entorno de tickets en un clic.\n\nAllí vive el tablero de atención diaria, ordenada por prioridad, categoría y tiempo objetivo de respuesta.\n\nPara los empleados de la empresa, el sistema ofrece un portal público de reportes protegido con un código numérico personal. No necesitan recordar usuarios complejos ni ver paneles técnicos de red.\n\nEl usuario entra a la dirección de reportes, elige qué está fallando, indica su departamento y escribe el código de acceso. En segundos el ticket entra directo al tablero del técnico, con límite de envíos por dirección de red y reglas automáticas de escalamiento si se repite una falla crítica.\n\nDurante la atención, el técnico agenda citas, deja comentarios y adjunta fotografías antes, durante y después del trabajo. El sistema las convierte a formato WebP y calcula su huella digital para ahorrar espacio y garantizar integridad.\n\nPara la gerencia, los reportes ejecutivos muestran tiempos de respuesta y fallas frecuentes, listos para exportar a hojas de cálculo o documentos HTML.'
    },
    {
      num: 6,
      time: '06:35 – 08:00',
      title: 'Auditoría de Red, Escáner, Syslog y Acceso Remoto',
      words: 184,
      source: 'Sistema Real (/app/scanner, /syslog, Diagnóstico/Remoto)',
      exec: false,
      clips: 'T10, T11',
      vo: 'Más allá de saber si un equipo responde, una red corporativa cambia todos los días. Por eso MON-RED integra un módulo de auditoría y descubrimiento de red.\n\nPuedes lanzar escaneos bajo demanda o programarlos de forma periódica sobre tus subredes o rangos IP, con un tope máximo de direcciones por escaneo para no saturar el tráfico interno.\n\nCada escaneo guarda una fotografía de los equipos y puertos activos, y la compara contra la captura anterior. Si aparece un equipo no autorizado, cambia la dirección física de una tarjeta de red o se abre un puerto inesperado, el sistema genera un hallazgo de seguridad y puede validar políticas de subredes o fabricantes permitidos.\n\nA esto se suma un receptor integrado de registros de eventos por red. Escucha mensajes de routers, firewalls o servidores, los filtra por orígenes permitidos y dispara alertas según reglas configuradas.\n\nFinalmente, cuando hace falta intervenir un equipo, el técnico cuenta con diagnóstico directo desde el navegador, incluyendo pruebas de ruta, DNS y comparación con vecinos. También lanza sesiones remotas hacia acceso nativo, SSH, TeamViewer, AnyDesk o RustDesk, registrando siempre el motivo.'
    },
    {
      num: 7,
      time: '08:00 – 09:40',
      title: 'Arquitectura Interna, Seguridad WORM y Stack Real',
      words: 207,
      source: 'HTML Slides 5–6 + /app/audit + /app/settings',
      exec: false,
      clips: 'T12, T13',
      vo: 'Veamos ahora cómo está construido MON-RED por dentro, pensado para quienes administran la infraestructura y la seguridad.\n\nTodo el servidor corre como un único ejecutable compilado en Rust con el framework web Axum y el motor asíncrono Tokio. La interfaz en React y TypeScript viaja incrustada dentro del mismo binario.\n\nLas actualizaciones de estado se transmiten en tiempo real hacia los navegadores mediante eventos del servidor, sin recargar la página.\n\nToda la información vive en una base de datos PostgreSQL de cuarenta tablas, controlada con migraciones explícitas y verificaciones previas al arranque.\n\nEn seguridad, las contraseñas y códigos de acceso se protegen con Argon2. Las sesiones usan cookies seguras de solo lectura por el navegador, y puedes exigir autenticación de dos factores con códigos temporales o validar usuarios contra un directorio LDAP corporativo. Además, el motor bloquea peticiones hacia direcciones internas de metadatos para evitar abusos de red.\n\nLos secretos sensibles se cifran en disco con algoritmo AES de doscientos cincuenta y seis bits, igual que los respaldos automáticos en caliente.\n\nLos permisos usan roles editables con treinta y un permisos granulares y excepciones por usuario.\n\nY cada acción crítica queda en una bitácora inmutable de solo escritura, encadenada con huella digital SHA-256 verificable desde el panel.'
    },
    {
      num: 8,
      time: '09:40 – 11:15',
      title: 'Despliegue On-Premise, Agente y Cierre',
      words: 184,
      source: 'Sistema Real (/control) + Terminal + HTML Slide 1/7',
      exec: true,
      clips: 'T14',
      vo: 'Todo este sistema se despliega en tu propia red sin depender de terceros en internet.\n\nEn servidores Windows funciona de forma portable junto a PostgreSQL nativo, ideal para operar veinticuatro horas sin carga extra, o en laboratorio con contenedores. Además incluye un panel de control exclusivo accesible solo desde el servidor local, para verificar la salud previa al arranque, gestionar el inicio automático con Windows o detener el proceso ordenadamente.\n\nPara servidores y estaciones críticas que requieren métricas internas, MON-RED cuenta con un agente ligero también escrito en Rust. Envía uso de procesador, memoria, discos y estado de servicios mediante un token único que puede caducar y vincularse a una sola dirección IP.\n\nDesde el panel central, el técnico incluso puede enviar órdenes puntuales al agente, restringidas estrictamente a consultar información del sistema, limpiar caché de nombres o reiniciar un servicio autorizado, siempre registrando el motivo.\n\nDe esta forma, MON-RED une en un solo lugar la visibilidad de la infraestructura, el orden de la mesa de ayuda y la trazabilidad que exige una operación moderna.\n\nUn sistema rápido, auditable y completamente bajo tu control.'
    }
  ];

  const CLIPS = [
    { id: 'T01', url: 'presentacion/index.html (Slides 1–2, tecla F)', action: 'Slide 1 fija 5 s → Slide 2 → clic en comparativa (14 s)' },
    { id: 'T02', url: '/app/overview', action: 'Hover anillo de salud + SignalStrip + Ctrl+K buscar equipo (15 s)' },
    { id: 'T03', url: '/app/noc y /widget?fs=1', action: 'Wallboard quieto 5 s + cambio a widget pantalla completa (10 s)' },
    { id: 'T04', url: '/app/devices + DeviceDrawer', action: 'Filtro lista → abrir ficha → scroll tendencias, servicios e interfaces (22 s)' },
    { id: 'T05', url: '/app/topology', action: 'Árbol padre-hijo: hover en Gateway padre y equipo dependiente (10 s)' },
    { id: 'T06', url: '/app/incidents + /app/handoff', action: 'Abrir IncidentDrawer → marcar 2 pasos Runbook → vista Handoff (20 s)' },
    { id: 'T07', url: '/app/notifications', action: 'Mostrar canales, políticas P1–P4 y entregas recientes (10 s)' },
    { id: 'T08', url: '/report (ventana incógnito)', action: 'Elegir falla, departamento, PIN y enviar ticket (18 s)' },
    { id: 'T09', url: '/app/tickets y /app/services', action: 'Cambiar a entorno Tickets, abrir ticket, subir foto WebP, exportar (24 s)' },
    { id: 'T10', url: '/app/scanner', action: 'Subred /24, ejecutar escaneo / snapshot diff y hallazgos (16 s)' },
    { id: 'T11', url: '/app/syslog + DeviceDrawer Remoto', action: 'Reglas Syslog + prueba Ping + selector RDP/SSH/AnyDesk/RustDesk (16 s)' },
    { id: 'T12', url: 'presentacion/index.html (Slides 3–6, F)', action: 'Clic en módulos, pasos de flujo y 5 capas SVG de arquitectura (38 s)' },
    { id: 'T13', url: '/app/audit y /app/settings', action: 'Verificar cadena SHA-256 + pestañas Empresa, Roles y Seguridad (16 s)' },
    { id: 'T14', url: '/control + PowerShell + Slide 1', action: 'Control loopback, .\mon-red.exe --preflight OK y cierre (15 s)' }
  ];

  /* ─── Estado Global ─── */
  const state = {
    slide: 0,
    totalSlides: SLIDE_META.length,
    audience: 'all',
    moduleFilter: 'all',
    selectedModuleId: 'overview',
    flowIndex: 0,
    flowStep: 0,
    flowTimer: null,
    selectedLayer: 'ui',
    execCutHighlight: false,
    notesOpen: false,
    overviewOpen: false,
    recordingMode: false,
    timerSeconds: 0,
    timerInterval: null
  };

  /* ─── Referencias DOM ─── */
  const slides = Array.from(document.querySelectorAll('.slide'));
  const slideCounter = document.getElementById('slideCounter');
  const progressFill = document.getElementById('progressFill');
  const notesDrawer = document.getElementById('notesDrawer');
  const notesTitle = document.getElementById('notesTitle');
  const notesBody = document.getElementById('notesBody');
  const overviewModal = document.getElementById('overviewModal');
  const overviewGrid = document.getElementById('overviewGrid');
  const recordToast = document.getElementById('recordToast');
  const timerDisplay = document.getElementById('timerDisplay');
  const btnTimerToggle = document.getElementById('btnTimerToggle');

  /* ─── Navegación de Diapositivas ─── */
  function goToSlide(idx) {
    const clamped = Math.max(0, Math.min(state.totalSlides - 1, idx));
    state.slide = clamped;
    slides.forEach((s, i) => s.classList.toggle('is-active', i === clamped));
    slideCounter.textContent = `${clamped + 1} / ${state.totalSlides}`;
    progressFill.style.width = `${((clamped + 1) / state.totalSlides) * 100}%`;
    document.getElementById('btnPrevSlide').disabled = clamped === 0;
    document.getElementById('btnNextSlide').disabled = clamped === state.totalSlides - 1;
    renderNotes();
    renderOverviewGrid();
  }

  /* ─── Audiencia ─── */
  function setAudience(mode) {
    state.audience = mode;
    if (mode === 'all') {
      document.body.removeAttribute('data-audience-filter');
    } else {
      document.body.setAttribute('data-audience-filter', mode);
    }
    document.querySelectorAll('.aud-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.audienceBtn === mode);
    });
  }

  /* ─── Slide 2: Problema vs Solución ─── */
  document.getElementById('problemToggle').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-problem-mode]');
    if (!btn) return;
    const mode = btn.dataset.problemMode;
    document.getElementById('compareGrid').dataset.mode = mode;
    document.querySelectorAll('#problemToggle .seg-btn').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
  });

  /* ─── Slide 3: Mapa de Módulos ─── */
  function renderModules() {
    const grid = document.getElementById('modulesGrid');
    const visible = MODULES.filter((m) => state.moduleFilter === 'all' || m.domain === state.moduleFilter);
    if (!visible.some((m) => m.id === state.selectedModuleId) && visible.length) {
      state.selectedModuleId = visible[0].id;
    }

    grid.innerHTML = visible
      .map(
        (m) => `
      <button type="button" class="mod-card ${m.id === state.selectedModuleId ? 'is-selected' : ''}" data-mod-id="${m.id}" data-audience="${m.audience}">
        <div class="mod-top">
          <span class="mod-name">${m.name}</span>
          <span class="status-chip ${m.statusClass}">${m.status}</span>
        </div>
        <span class="mod-route mono">${m.route}</span>
        <p class="mod-brief">${m.brief}</p>
      </button>`
      )
      .join('');

    const current = MODULES.find((m) => m.id === state.selectedModuleId) || visible[0];
    if (current) {
      document.getElementById('moduleInspector').innerHTML = `
        <div class="insp-head">
          <div>
            <span class="section-kicker mono">${current.route}</span>
            <h3>${current.name}</h3>
          </div>
          <span class="status-chip ${current.statusClass}">${current.status}</span>
        </div>
        <div class="insp-block">
          <span class="insp-label">Qué hace (verificado en código)</span>
          <p>${current.does}</p>
        </div>
        <div class="insp-block">
          <span class="insp-label">Quién lo usa</span>
          <p>${current.users}</p>
        </div>
        <div class="insp-block">
          <span class="insp-label">Entradas reales</span>
          <ul>${current.inputs.map((i) => `<li><code>${i}</code></li>`).join('')}</ul>
        </div>
        <div class="insp-block">
          <span class="insp-label">Salidas / Persistencia</span>
          <ul>${current.outputs.map((o) => `<li><code>${o}</code></li>`).join('')}</ul>
        </div>
        <div class="insp-block">
          <span class="insp-label">Conexiones con otros módulos</span>
          <div class="conn-chips">${current.connects.map((c) => `<span class="conn-chip">${c}</span>`).join('')}</div>
        </div>
      `;
    }
  }

  document.getElementById('moduleFilterBar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mod-filter]');
    if (!btn) return;
    state.moduleFilter = btn.dataset.modFilter;
    document.querySelectorAll('#moduleFilterBar .pill-btn').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });
    renderModules();
  });

  document.getElementById('modulesGrid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-mod-id]');
    if (!card) return;
    state.selectedModuleId = card.dataset.modId;
    renderModules();
  });

  /* ─── Slide 4: Flujos Operativos E2E ─── */
  function stopFlowPlay() {
    if (state.flowTimer) {
      clearInterval(state.flowTimer);
      state.flowTimer = null;
      document.getElementById('flowPlay').textContent = 'Reproducir flujo';
    }
  }

  function renderFlows() {
    const tabsEl = document.getElementById('flowTabs');
    tabsEl.innerHTML = FLOWS.map(
      (f, i) => `<button type="button" class="pill-btn ${i === state.flowIndex ? 'is-active' : ''}" data-flow-idx="${i}">${f.tab}</button>`
    ).join('');

    const flow = FLOWS[state.flowIndex];
    document.getElementById('flowTitle').textContent = flow.title;
    document.getElementById('flowSubtitle').textContent = flow.subtitle;

    const pipe = document.getElementById('flowPipeline');
    pipe.innerHTML = flow.steps
      .map((s, idx) => {
        const cls = idx === state.flowStep ? 'is-current' : idx < state.flowStep ? 'is-done' : '';
        return `
        <button type="button" class="flow-step-card ${cls}" data-step-idx="${idx}" data-audience="${s.audience}">
          <span class="step-num mono">PASO ${idx + 1}/5</span>
          <span class="step-title">${s.title.replace(/^\d+\.\s*/, '')}</span>
          <span class="step-actor">${s.actor}</span>
        </button>`;
      })
      .join('');

    const step = flow.steps[state.flowStep];
    document.getElementById('flowDetailBox').innerHTML = `
      <div>
        <h4>${step.title} — <span class="accent-text">${step.actor}</span></h4>
        <p>${step.desc}</p>
      </div>
      <div>
        <span class="insp-label">Traza en el código real</span>
        <p><code>${step.tech}</code></p>
      </div>
    `;
  }

  document.getElementById('flowTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-flow-idx]');
    if (!btn) return;
    stopFlowPlay();
    state.flowIndex = Number(btn.dataset.flowIdx);
    state.flowStep = 0;
    renderFlows();
  });

  document.getElementById('flowPipeline').addEventListener('click', (e) => {
    const card = e.target.closest('[data-step-idx]');
    if (!card) return;
    stopFlowPlay();
    state.flowStep = Number(card.dataset.stepIdx);
    renderFlows();
  });

  document.getElementById('flowPrev').addEventListener('click', () => {
    stopFlowPlay();
    state.flowStep = Math.max(0, state.flowStep - 1);
    renderFlows();
  });

  document.getElementById('flowNext').addEventListener('click', () => {
    stopFlowPlay();
    const max = FLOWS[state.flowIndex].steps.length - 1;
    state.flowStep = Math.min(max, state.flowStep + 1);
    renderFlows();
  });

  document.getElementById('flowPlay').addEventListener('click', () => {
    if (state.flowTimer) {
      stopFlowPlay();
      return;
    }
    document.getElementById('flowPlay').textContent = 'Pausar flujo';
    state.flowTimer = setInterval(() => {
      const max = FLOWS[state.flowIndex].steps.length - 1;
      state.flowStep = state.flowStep >= max ? 0 : state.flowStep + 1;
      renderFlows();
    }, 2200);
  });

  /* ─── Slide 5: Arquitectura SVG ─── */
  function renderArchInspector() {
    const info = ARCH_LAYERS[state.selectedLayer];
    document.querySelectorAll('.arch-layer').forEach((g) => {
      g.classList.toggle('is-selected', g.dataset.layer === state.selectedLayer);
    });
    document.getElementById('archInspector').innerHTML = `
      <div>
        <span class="section-kicker mono">${info.badge}</span>
        <h3>${info.title}</h3>
      </div>
      <p style="margin:0; font-size:13.5px; color:var(--text-secondary)">${info.summary}</p>
      <div class="insp-block">
        <span class="insp-label">Detalles verificados en el código</span>
        <ul>${info.bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
      </div>
    `;
  }

  document.getElementById('archSvg').addEventListener('click', (e) => {
    const layer = e.target.closest('.arch-layer');
    if (!layer) return;
    state.selectedLayer = layer.dataset.layer;
    renderArchInspector();
  });
  document.getElementById('archSvg').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const layer = e.target.closest('.arch-layer');
      if (!layer) return;
      e.preventDefault();
      state.selectedLayer = layer.dataset.layer;
      renderArchInspector();
    }
  });

  /* ─── Slide 7: Capítulos y Clips ─── */
  function renderProductionSlide() {
    const tbody = document.getElementById('chaptersTbody');
    tbody.innerHTML = CHAPTERS.map((ch) => {
      const dim = state.execCutHighlight && !ch.exec ? 'is-dimmed' : '';
      const execRow = state.execCutHighlight && ch.exec ? 'is-exec' : '';
      return `
        <tr class="${dim} ${execRow}">
          <td class="mono"><strong>#${ch.num}</strong></td>
          <td class="mono">${ch.time}</td>
          <td>${ch.title}</td>
          <td class="mono">${ch.words}</td>
          <td>${ch.source}</td>
          <td>${ch.exec ? '<span class="status-chip ok">Incluido</span>' : '<span class="status-chip info">Máster</span>'}</td>
        </tr>`;
    }).join('');

    document.getElementById('clipsList').innerHTML = CLIPS.map(
      (c) => `
      <div class="clip-row">
        <div class="clip-row-top"><span>${c.id}</span><code>${c.url}</code></div>
        <div style="color:var(--text-secondary)">${c.action}</div>
      </div>`
    ).join('');
  }

  document.getElementById('btnToggleExecCut').addEventListener('click', (e) => {
    state.execCutHighlight = !state.execCutHighlight;
    e.currentTarget.classList.toggle('primary', state.execCutHighlight);
    e.currentTarget.textContent = state.execCutHighlight ? 'Mostrar todos (11:15)' : 'Resaltar Corte Ejecutivo (3:30)';
    renderProductionSlide();
  });

  /* ─── Panel de Guion y Cronómetro [N / T] ─── */
  function renderNotes() {
    const meta = SLIDE_META[state.slide];
    notesTitle.textContent = `Diapositiva ${meta.index + 1}: ${meta.title}`;
    const chaps = CHAPTERS.filter((c) => meta.chapters.includes(c.num));
    notesBody.innerHTML = chaps
      .map(
        (ch) => `
      <article class="vo-card">
        <div class="vo-card-head">
          <span>CAPÍTULO ${ch.num} · ${ch.title}</span>
          <span class="mono">${ch.time} (${ch.words} pal.)</span>
        </div>
        <p class="vo-text">${ch.vo}</p>
        <div class="vo-cues">
          <strong>Tomas reales:</strong> <code>${ch.clips}</code> · <strong>Visual:</strong> ${ch.source}
        </div>
      </article>`
      )
      .join('');
  }

  function toggleNotes(force) {
    state.notesOpen = typeof force === 'boolean' ? force : !state.notesOpen;
    notesDrawer.classList.toggle('is-open', state.notesOpen);
    notesDrawer.setAttribute('aria-hidden', String(!state.notesOpen));
  }

  function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  btnTimerToggle.addEventListener('click', () => {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
      btnTimerToggle.textContent = 'Reanudar';
    } else {
      btnTimerToggle.textContent = 'Pausar';
      state.timerInterval = setInterval(() => {
        state.timerSeconds += 1;
        timerDisplay.textContent = formatTime(state.timerSeconds);
      }, 1000);
    }
  });

  document.getElementById('btnTimerReset').addEventListener('click', () => {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    state.timerSeconds = 0;
    timerDisplay.textContent = '00:00';
    btnTimerToggle.textContent = 'Iniciar';
  });

  /* ─── Índice de Diapositivas [O] ─── */
  function renderOverviewGrid() {
    overviewGrid.innerHTML = SLIDE_META.map(
      (s) => `
      <button type="button" class="ov-card ${s.index === state.slide ? 'is-current' : ''}" data-ov-idx="${s.index}">
        <span class="section-kicker mono">DIAPOSITIVA ${s.index + 1} · CAP. ${s.chapters.join(', ')}</span>
        <strong>${s.title}</strong>
        <span style="font-size:12px; color:var(--text-secondary)">${s.desc}</span>
      </button>`
    ).join('');
  }

  function toggleOverview(force) {
    state.overviewOpen = typeof force === 'boolean' ? force : !state.overviewOpen;
    overviewModal.classList.toggle('is-open', state.overviewOpen);
    overviewModal.setAttribute('aria-hidden', String(!state.overviewOpen));
  }

  overviewGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-ov-idx]');
    if (!card) return;
    goToSlide(Number(card.dataset.ovIdx));
    toggleOverview(false);
  });

  /* ─── Modo Grabación Limpio [F] ─── */
  let toastTimeout = null;
  function toggleRecordingMode(force) {
    state.recordingMode = typeof force === 'boolean' ? force : !state.recordingMode;
    document.body.classList.toggle('recording-mode', state.recordingMode);
    if (state.recordingMode) {
      toggleOverview(false);
      toggleNotes(false);
      recordToast.classList.add('is-visible');
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => recordToast.classList.remove('is-visible'), 2600);
    } else {
      recordToast.classList.remove('is-visible');
    }
  }

  /* ─── Eventos UI y Teclado ─── */
  document.querySelector('.audience-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-audience-btn]');
    if (btn) setAudience(btn.dataset.audienceBtn);
  });

  document.getElementById('btnPrevSlide').addEventListener('click', () => goToSlide(state.slide - 1));
  document.getElementById('btnNextSlide').addEventListener('click', () => goToSlide(state.slide + 1));
  document.getElementById('btnNotes').addEventListener('click', () => toggleNotes());
  document.getElementById('btnCloseNotes').addEventListener('click', () => toggleNotes(false));
  document.getElementById('btnOverview').addEventListener('click', () => toggleOverview());
  document.getElementById('btnCloseOverview').addEventListener('click', () => toggleOverview(false));
  document.getElementById('overviewBackdrop').addEventListener('click', () => toggleOverview(false));
  document.getElementById('btnRecordMode').addEventListener('click', () => toggleRecordingMode());

  document.getElementById('btnTheme').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    document.getElementById('themeLabel').textContent = isDark ? 'Claro' : 'Oscuro';
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'ArrowRight' || (e.key === ' ' && tag !== 'BUTTON')) {
      e.preventDefault();
      goToSlide(state.slide + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToSlide(state.slide - 1);
    } else if (e.key === 'Home') {
      goToSlide(0);
    } else if (e.key === 'End') {
      goToSlide(state.totalSlides - 1);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleRecordingMode();
    } else if (e.key === 'n' || e.key === 'N' || e.key === 't' || e.key === 'T') {
      e.preventDefault();
      toggleNotes();
    } else if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      toggleOverview();
    } else if (e.key === 'Escape') {
      if (state.overviewOpen) toggleOverview(false);
      else if (state.notesOpen) toggleNotes(false);
      else if (state.recordingMode) toggleRecordingMode(false);
    } else if (/^[1-7]$/.test(e.key)) {
      goToSlide(Number(e.key) - 1);
    }
  });

  /* ─── Inicialización ─── */
  renderModules();
  renderFlows();
  renderArchInspector();
  renderProductionSlide();
  goToSlide(0);
})();
