(() => {
  'use strict';

  /* ─── Índice maestro de láminas ─── */
  const SLIDE_INFO = [
    { title: 'Bienvenida Oficial', tag: 'LÁMINA 01 · PORTADA', desc: 'Lanzamiento oficial en Grupo de Empresas SAN JUAN, C.A.' },
    { title: 'Identidad B.U.H.O', tag: 'LÁMINA 02 · ACRÓNIMO', desc: 'Significado de B.U.H.O, logo de Tecnología y motor MON-RED 2.0.' },
    { title: 'Qué es y Finalidad', tag: 'LÁMINA 03 · PROPÓSITO', desc: 'Problema que resuelve, soberanía on-premise y beneficios.' },
    { title: 'Stack Tecnológico', tag: 'LÁMINA 04 · INGENIERÍA', desc: 'Rust, PostgreSQL 16, React 19 y seguridad criptográfica.' },
    { title: 'Mapa de Módulos', tag: 'LÁMINA 05 · ECOSISTEMA', desc: 'Los 4 pilares integrados de Tickets, Red, Incidentes y Auditoría.' },
    { title: 'Secuencia de Arranque (24s)', tag: 'LÁMINA 06 · ARRANQUE', desc: 'Pantalla cinematográfica de inicialización del sistema B.U.H.O.' },
    { title: 'Arranque y Centro de Mando', tag: 'LÁMINA 07 · SISTEMA REAL', desc: 'Setup inicial, perfil Empresa, Overview, NOC y /control.' },
    { title: 'Portal de Tickets (/report)', tag: 'LÁMINA 08 · FOCO PRINCIPAL', desc: 'Cómo reporta fallas cualquier colaborador en 15 segundos con PIN.' },
    { title: 'Mesa de Servicio TI', tag: 'LÁMINA 09 · FOCO PRINCIPAL', desc: 'Cola SLA, clasificación de fallas, evidencias WebP y agenda.' },
    { title: 'Red, Incidentes y Turnos', tag: 'LÁMINA 10 · OPERACIÓN', desc: 'Runbooks, topología anti-tormentas, entrega de turno y alertas P1–P4.' },
    { title: 'Auditoría, Escáner y RBAC', tag: 'LÁMINA 11 · CONTROL', desc: 'Bitácora WORM SHA-256, reporte ejecutivo, escáner y permisos.' },
    { title: 'Paso a Demostración en Vivo', tag: 'LÁMINA 12 · EN DIRECTO', desc: 'Transición directa al servidor real para configurar desde cero.' }
  ];

  /* ─── Datos de láminas con capturas reales y modales por apartado ─── */
  const SCREEN_SLIDES = [
    /* Slide 7 (index 6): Arranque, Empresa y Centro de Mando */
    {
      kicker: 'RECORRIDO DEL SISTEMA · PARTE 1 DE 5',
      title: 'Inicialización segura, identidad corporativa y Centro de Mando',
      focusTag: null,
      tabs: [
        {
          id: 'overview',
          label: 'Centro de Mando (Overview)',
          url: 'http://127.0.0.1:8440/app/overview',
          img: 'assets/screens/06b_overview_dark.png',
          apartados: [
            {
              x: 8, y: 8,
              title: 'Selector Dual: Redes / Tickets',
              route: 'Barra lateral · Entornos',
              what: 'Conmutador principal que divide la interfaz en dos espacios de trabajo: Infraestructura de Red y Mesa de Servicio (Tickets).',
              how: 'Con un clic cambia todas las opciones del menú lateral según el rol y permisos del operador, manteniendo el mismo estándar visual.',
              why: 'Permite que el personal de soporte de tickets trabaje enfocado sin distraerse con menús técnicos de routers o syslog.'
            },
            {
              x: 34, y: 20,
              title: 'Anillo de Salud de Flota (< 2 s)',
              route: 'GET /api/overview',
              what: 'Indicador visual inmediato del estado global de equipos, disponibilidad, incidentes activos y hallazgos abiertos.',
              how: 'Se actualiza en vivo mediante Server-Sent Events (/api/events) cada vez que una sonda o agente reporta un cambio.',
              why: 'Cualquier gerente o técnico sabe en menos de dos segundos si la operación de la empresa está estable o requiere intervención.'
            },
            {
              x: 11, y: 13,
              title: 'Paleta Rápida de Comandos (Ctrl+K)',
              route: 'Atajo global · cmdk',
              what: 'Buscador universal integrado para saltar a cualquier pantalla o localizar un equipo específico sin navegar por menús.',
              how: 'Basta presionar Ctrl+K y escribir parte del nombre, IP o sección para abrir la ficha al instante.',
              why: 'Ahorra minutos valiosos durante emergencias operativas tanto en escritorio como en tablets o teléfonos.'
            },
            {
              x: 78, y: 58,
              title: 'Panel de Incidentes Activos en Vivo',
              route: '/app/incidents',
              what: 'Columna lateral que prioriza las caídas reales de infraestructura que requieren atención inmediata.',
              how: 'Muestra severidad, tiempo transcurrido y enlace directo al detalle para asignar responsable o ejecutar diagnóstico.',
              why: 'Evita que una falla crítica en un servidor o enlace pase inadvertida mientras el equipo atiende otras tareas.'
            }
          ]
        },
        {
          id: 'setup',
          label: 'Setup Inicial (Solo Localhost)',
          url: 'http://127.0.0.1:8440/',
          img: 'assets/screens/01_setup_empty.png',
          apartados: [
            {
              x: 50, y: 31,
              title: 'Inicialización Restringida al Servidor Local',
              route: 'POST /api/auth/setup (PeerIp loopback)',
              what: 'Pantalla de primer arranque para crear la cuenta del administrador principal cuando la base de datos está vacía.',
              how: 'El servidor verifica la IP TCP real (PeerIp) y bloquea el registro inicial si alguien intenta hacerlo desde otro equipo de la red.',
              why: 'Garantiza que nadie externo tome control de B.U.H.O durante su primera puesta en marcha en Grupo San Juan.'
            },
            {
              x: 50, y: 78,
              title: 'Política de Contraseñas y Registro WORM',
              route: 'Argon2 + audit_logs (system.setup)',
              what: 'Validación mínima de 8 caracteres cifrada con Argon2 y creación inmediata del primer sello en la bitácora inmutable.',
              how: 'Al pulsar Inicializar MON-RED se crea la cookie de sesión HttpOnly y queda trazado el origen de la instalación.',
              why: 'Establece trazabilidad y cumplimiento desde el minuto cero de operación.'
            }
          ]
        },
        {
          id: 'company',
          label: 'Identidad B.U.H.O (Empresa)',
          url: 'http://127.0.0.1:8440/app/settings (Empresa)',
          img: 'assets/screens/05_settings_company.png',
          apartados: [
            {
              x: 72, y: 31,
              title: 'Nombre del Sistema: B.U.H.O',
              route: 'PUT /api/company · product_name',
              what: 'Campo configurable donde el Departamento de Tecnología define el nombre visible del sistema en barra lateral, login y reportes.',
              how: 'Al escribir B.U.H.O y los datos de Grupo de Empresas SAN JUAN, C.A., toda la interfaz adopta nuestra identidad institucional.',
              why: 'Separa el motor técnico subyacente (MON-RED) de la marca interna cercana y reconocible por los colaboradores.'
            },
            {
              x: 52, y: 40,
              title: 'Logos Corporativo y del Sistema',
              route: 'POST /api/company/logo & system-logo',
              what: 'Permite cargar el emblema de Grupo San Juan para portadas e informes y el búho de Tecnología para el panel.',
              how: 'Se almacenan de forma local en data/media y aparecen automáticamente en reportes ejecutivos XLSX y HTML/PDF.',
              why: 'Cada informe entregado a gerencia lleva membrete oficial, RIF/NIT y pie institucional verificable.'
            }
          ]
        },
        {
          id: 'control',
          label: 'Consola Local (/control)',
          url: 'http://127.0.0.1:8440/control',
          img: 'assets/screens/28_local_control.png',
          apartados: [
            {
              x: 50, y: 29,
              title: 'Estado del Servidor y Migraciones v4/v4',
              route: 'GET /api/local/status (solo 127.0.0.1)',
              what: 'Utilidad exclusiva del equipo servidor para comprobar salud de PostgreSQL, esquema al día y URL activa.',
              how: 'Solo responde a conexiones locales del propio servidor; cualquier petición remota en la LAN es rechazada.',
              why: 'Simplifica el mantenimiento técnico sin tener que memorizar comandos ni abrir consolas negras.'
            },
            {
              x: 50, y: 78,
              title: 'Inicio Automático y Apagado Seguro',
              route: 'POST /api/local/autostart & shutdown',
              what: 'Botones para registrar el arranque con Windows, podar respaldos antiguos y detener el servidor ordenadamente.',
              how: 'Cierra conexiones abiertas a PostgreSQL y motores Tokio de forma limpia evitando corrupción de sesiones.',
              why: 'Asegura continuidad operativa 24/7 ante reinicios programados o cortes eléctricos.'
            }
          ]
        }
      ]
    },

    /* Slide 8 (index 7): PARÉNTESIS PRINCIPAL 1 — PORTAL /report */
    {
      kicker: 'PARÉNTESIS PRINCIPAL · USO PARA TODO EL PERSONAL DE GRUPO SAN JUAN',
      title: 'Portal de Reportes (/report): cómo pide soporte cualquier colaborador',
      focusTag: 'FOCO PRINCIPAL · PORTAL DE TICKETS',
      tabs: [
        {
          id: 'report_form',
          label: 'Formulario de Reporte (/report)',
          url: 'http://IP-SERVIDOR:8440/report',
          img: 'assets/screens/18_public_report_filled.png',
          apartados: [
            {
              x: 56, y: 25,
              title: 'Identificación Simple y PIN de Acceso',
              route: 'Portal /report · Validación con PIN Argon2',
              what: 'El trabajador solo escribe su nombre y el código PIN interno de la empresa, sin crear cuentas ni recordar contraseñas.',
              how: 'El servidor valida el PIN contra el hash Argon2 configurado por TI y registra la IP de origen para trazabilidad.',
              why: 'Elimina barreras de adopción: cualquier persona en caja, almacén, ventas o administración puede reportar en segundos.'
            },
            {
              x: 24, y: 36,
              title: 'Botones de Falla Rápida (Un Clic)',
              route: 'Portal /report · Plantillas de falla frecuente',
              what: 'Opciones predefinidas para los problemas reales del día a día: facturadora, red/Wi-Fi, PC lenta, sistema de ventas, impresora o facturación.',
              how: 'Al pulsar una tarjeta se preselecciona automáticamente la categoría y la urgencia sugerida para acelerar la carga.',
              why: 'Estandariza cómo llegan las solicitudes a TI y permite medir qué falla se repite más en la empresa.'
            },
            {
              x: 68, y: 66,
              title: 'Adjuntar Captura o Foto del Problema',
              route: 'Portal /report · Evidencia WebP optimizada',
              what: 'Permite tomar una foto desde el teléfono o subir una captura de pantalla del error antes de enviar el ticket.',
              how: 'El backend procesa la imagen, la convierte a WebP liviano y genera miniatura automáticamente.',
              why: 'Una foto evita llamadas largas explicando mensajes de error: el técnico ve exactamente qué ocurrió.'
            },
            {
              x: 63, y: 74,
              title: 'Urgencia y Compromiso SLA Visible',
              route: 'Normal < 2h · Alta < 45m · Crítica < 15m',
              what: 'Selector claro de prioridad con el tiempo objetivo de respuesta visible en pantalla para alinear expectativas.',
              how: 'Además, si llegan múltiples reportes críticos desde la misma IP o MAC en pocas horas, el sistema los detecta y escala.',
              why: 'Da transparencia al usuario y protege la operación cuando una falla impacta áreas críticas como facturación o caja.'
            },
            {
              x: 64, y: 81,
              title: 'Envío Protegido Anti-Abuso',
              route: 'Portal /report · Límite 20 envíos/hora por IP',
              what: 'Botón final de envío con protección persistente en base de datos contra envíos masivos o duplicados accidentales.',
              how: 'Crea el ticket en PostgreSQL, calcula su fecha límite SLA y notifica en tiempo real al tablero de TI.',
              why: 'Garantiza orden en la cola de soporte incluso en momentos de alta demanda.'
            }
          ]
        },
        {
          id: 'report_sent',
          label: 'Confirmación y Número de Ticket',
          url: 'http://IP-SERVIDOR:8440/report (Enviado)',
          img: 'assets/screens/19_public_report_sent.png',
          apartados: [
            {
              x: 38, y: 47,
              title: 'Código Único de Seguimiento (#Ticket)',
              route: 'UUID corto trazable + botón copiar',
              what: 'Comprobante inmediato con el número de ticket asignado, solicitante, tipo de falla y urgencia registrada.',
              how: 'El usuario puede copiar el código con un clic como respaldo de su solicitud.',
              why: 'Da certeza inmediata al colaborador de que su caso ya entró formalmente a la Bitácora (B) de B.U.H.O.'
            },
            {
              x: 50, y: 63,
              title: 'Ingreso Instantáneo a Mesa de Servicio',
              route: 'SSE Broadcast → /app/tickets',
              what: 'Resumen verificado de la solicitud ya almacenada en PostgreSQL y visible al instante en la pantalla del equipo técnico.',
              how: 'No requiere recargar el navegador ni esperar correos intermedios.',
              why: 'Reduce el tiempo entre que ocurre la falla y el técnico toma acción.'
            }
          ]
        }
      ]
    },

    /* Slide 9 (index 8): PARÉNTESIS PRINCIPAL 2 — MESA DE SERVICIO TI */
    {
      kicker: 'PARÉNTESIS PRINCIPAL · OPERACIÓN DIARIA DE SOPORTE Y TICKETS',
      title: 'Mesa de Servicio B.U.H.O: cómo gestiona, atiende y resuelve TI',
      focusTag: 'FOCO PRINCIPAL · GESTIÓN DE TICKETS',
      tabs: [
        {
          id: 'tickets_dash',
          label: 'Dashboard de Tickets (/app/tickets)',
          url: 'http://127.0.0.1:8440/app/tickets',
          img: 'assets/screens/20_tickets_dashboard.png',
          apartados: [
            {
              x: 31, y: 16,
              title: 'Anillo SLA y Estado de la Cola',
              route: 'service_records · sla_due_at',
              what: 'Muestra el porcentaje de cumplimiento SLA y el resumen de tickets abiertos, en progreso, vencidos y programados.',
              how: 'Calcula en tiempo real si algún ticket está próximo a vencer su tiempo objetivo según prioridad.',
              why: 'Permite a supervisión y TI priorizar antes de que un caso supere el tiempo comprometido.'
            },
            {
              x: 55, y: 29,
              title: 'Métricas de Flujo (Abiertos vs. Vencidos)',
              route: 'SignalStrip · Tendencia operativa',
              what: 'Tres tarjetas visuales que reflejan la evolución de tickets abiertos, en atención y vencimientos SLA.',
              how: 'Actualiza los contadores en vivo conforme los técnicos toman, trabajan o cierran casos.',
              why: 'Muestra con claridad la carga real del Departamento de Tecnología en cada jornada.'
            },
            {
              x: 42, y: 50,
              title: 'Cola Activa con Origen y Prioridad',
              route: 'Portal público · Categoría · SLA',
              what: 'Lista accionable donde aparece cada caso (por ejemplo el reporte recién enviado desde /report) con su badge de origen y SLA.',
              how: 'Incluye pestañas rápidas para filtrar Todos, Míos, Sin asignar o con SLA vencido.',
              why: 'Ningún ticket queda huérfano: todo el equipo ve quién atiende qué caso.'
            },
            {
              x: 82, y: 50,
              title: 'Panel "Qué Ocurrió" (Reincidencias)',
              route: 'GET /api/service-records/issue-summary',
              what: 'Agrupador lateral que cuenta automáticamente cuántas fallas hay por cada tipo (facturadora, red, PC, sistema, etc.).',
              how: 'Al hacer clic sobre una categoría filtra de inmediato todos los casos relacionados.',
              why: 'Ayuda a detectar problemas crónicos en un departamento o equipo para resolver la causa raíz definitiva.'
            }
          ]
        },
        {
          id: 'services_queue',
          label: 'Atención, Agenda y Evidencias (/app/services)',
          url: 'http://127.0.0.1:8440/app/services',
          img: 'assets/screens/21_services_evidence.png',
          apartados: [
            {
              x: 45, y: 31,
              title: 'Filtros, Agenda de Citas y Mantenimiento',
              route: 'Filtros: categoría, prioridad, estado, fechas',
              what: 'Barra completa para buscar por solicitante o área, filtrar por fechas o revisar citas programadas y próximos 7 días.',
              how: 'Permite planificar mantenimientos preventivos sin mezclarlos con urgencias del día.',
              why: 'Ordena tanto el soporte correctivo inmediato como las jornadas programadas en oficinas o sucursales.'
            },
            {
              x: 46, y: 51,
              title: 'Evidencia WebP (Antes / Durante / Después)',
              route: 'service_media · SHA-256 + miniatura',
              what: 'Cada ticket conserva comentarios técnicos y fotografías comprimidas en WebP con su etiqueta de etapa y hash de integridad.',
              how: 'El técnico sube la imagen desde PC o móvil; el sistema reduce el peso automáticamente conservando nitidez.',
              why: 'Construye el Historial (H) visual de cada reparación para futuras consultas y respaldo ante gerencia.'
            },
            {
              x: 89, y: 50,
              title: 'Ciclo Operativo en Un Clic',
              route: 'Programado → Abierto → En progreso → Cerrado',
              what: 'Botones directos para iniciar atención, programar cita o registrar nuevos servicios internos vinculados a un equipo.',
              how: 'Cada transición de estado actualiza el reloj SLA y registra actor, fecha y hora en auditoría.',
              why: 'Documenta con exactitud cuánto tomó atender y cerrar cada solicitud.'
            }
          ]
        }
      ]
    },

    /* Slide 10 (index 9): RED, INCIDENTES, RUNBOOKS Y TURNOS */
    {
      kicker: 'RECORRIDO DEL SISTEMA · PARTE 4 DE 5',
      title: 'Vigilancia de Red, Incidentes con Runbooks, Turnos y Alertas',
      focusTag: null,
      tabs: [
        {
          id: 'incidents',
          label: 'Incidentes y Runbooks',
          url: 'http://127.0.0.1:8440/app/incidents',
          img: 'assets/screens/15_incident_drawer_runbook.png',
          apartados: [
            {
              x: 74, y: 10,
              title: 'Clasificación, Estado y Plazo SLA',
              route: 'incidents · root_incident_id',
              what: 'Cabecera del incidente que indica criticidad, tipo de evento (ej. DEVICE_DOWN) y minutos restantes del SLA.',
              how: 'Si un enlace padre cae, los equipos dependientes quedan suprimidos bajo el incidente raíz evitando avalanchas de avisos.',
              why: 'Enfoca al equipo técnico directamente en la causa real del problema.'
            },
            {
              x: 76, y: 31,
              title: 'Motor de Causa Probable y Vecinos',
              route: 'POST /api/devices/{id}/diagnose',
              what: 'Analiza pérdida de paquetes y topología para sugerir el diagnóstico más probable y comparar con equipos vecinos.',
              how: 'Con un clic en compare-neighbors comprueba si los equipos del mismo switch también fallan o si es un daño aislado.',
              why: 'Reduce drásticamente el tiempo de diagnóstico técnico.'
            },
            {
              x: 75, y: 78,
              title: 'Diagnóstico en Vivo y Acceso Remoto',
              route: 'Ping · Traceroute · DNS · TCP · SSH/RDP',
              what: 'Botones integrados para ejecutar pruebas de red en el acto o abrir sesión remota auditada al equipo.',
              how: 'Cada lanzamiento remoto (RDP, SSH, AnyDesk, RustDesk, TeamViewer) exige motivo y queda registrado en bitácora.',
              why: 'Centraliza las herramientas del técnico en una sola ventana con control de seguridad.'
            },
            {
              x: 75, y: 95,
              title: 'Runbooks y Conocimiento Útil',
              route: 'POST /api/incidents/{id}/steps',
              what: 'Procedimientos paso a paso con casillas de verificación y artículos de ayuda vinculados al tipo de dispositivo.',
              how: 'El operador marca cada paso validado antes de resolver, garantizando que no se omita ninguna revisión.',
              why: 'Estandariza la calidad de atención sin importar qué técnico esté de guardia.'
            }
          ]
        },
        {
          id: 'devices_modal',
          label: 'Registro de Equipos',
          url: 'http://127.0.0.1:8440/app/devices',
          img: 'assets/screens/10_device_create_modal.png',
          apartados: [
            {
              x: 48, y: 29,
              title: 'Plantillas e Inventario Detallado',
              route: 'POST /api/devices · 15 tipos de activo',
              what: 'Registro de servidores, routers, switches, UPS, impresoras fiscales, cajas POS, cámaras y estaciones con código de activo y sede.',
              how: 'Admite carga unitaria con plantillas preconfiguradas o importación masiva mediante archivo CSV.',
              why: 'Mantiene un inventario vivo y actualizado de todo el parque tecnológico de Grupo San Juan.'
            },
            {
              x: 39, y: 49,
              title: 'Nodo Padre (Topología Anti-Tormentas)',
              route: 'parent_device_id · /app/topology',
              what: 'Define qué equipo depende de otro en la red (por ejemplo, cajas o impresoras conectadas a un switch o router principal).',
              how: 'El árbol topológico identifica dependencias y silencia alertas secundarias cuando cae el nodo superior.',
              why: 'Evita recibir treinta notificaciones falsas por un único corte de fibra o energía.'
            },
            {
              x: 48, y: 88,
              title: 'Sondas Multi-Protocolo y Agente Rust',
              route: 'ICMP · TCP · HTTP/TLS · SNMP · mon-red-agent',
              what: 'Configuración flexible por equipo: ping en ráfaga, puertos TCP, certificados SSL, SNMP v2c/v3 y agente interno.',
              how: 'El agente ligero envía CPU, memoria, discos y estado de servicios Windows/Linux con token mra_… fijado por IP.',
              why: 'Adapta la profundidad de vigilancia según la criticidad de cada activo.'
            }
          ]
        },
        {
          id: 'handoff',
          label: 'Pase de Turno (Handoff)',
          url: 'http://127.0.0.1:8440/app/handoff',
          img: 'assets/screens/16_handoff.png',
          apartados: [
            {
              x: 36, y: 17,
              title: 'Resumen Automático de Guardia',
              route: 'GET /api/handoff · duty_shifts',
              what: 'Vista diseñada para el relevo entre turnos: muestra incidentes abiertos, críticos, riesgos SLA y personal de guardia.',
              how: 'Se genera automáticamente combinando turnos programados, incidentes sin cerrar y cola de tickets.',
              why: 'Evita que casos urgentes queden olvidados cuando cambia el personal técnico.'
            }
          ]
        },
        {
          id: 'alerts',
          label: 'Alertas P1–P4 y Canales',
          url: 'http://127.0.0.1:8440/app/notifications',
          img: 'assets/screens/17_notifications.png',
          apartados: [
            {
              x: 89, y: 4,
              title: 'Canales, Plantillas y Historial de Envíos',
              route: 'Telegram · Email SMTP · WhatsApp · Webhook',
              what: 'Gestión de canales cifrados con AES-256-GCM, plantillas editables {{var}} y bitácora de reintentos (hasta 4 intentos).',
              how: 'Incluye soporte para puente local de WhatsApp con espaciado anti-bloqueo y envío de pruebas.',
              why: 'Asegura que las alertas lleguen por el canal correcto sin perder mensajes ante fallas temporales.'
            },
            {
              x: 42, y: 48,
              title: 'Políticas Escalonadas P1 a P4',
              route: 'alert_policies (P1 activa por defecto)',
              what: 'Filtro inteligente en 4 niveles: P1 (Crítico de negocio), P2 (Alto operativo), P3 (Seguridad) y P4 (Mesa/Mantenimiento).',
              how: 'Por defecto solo P1 notifica de forma inmediata para proteger la atención del equipo y evitar fatiga de alertas.',
              why: 'El teléfono suena únicamente cuando hay un impacto real en la continuidad operativa.'
            }
          ]
        }
      ]
    },

    /* Slide 11 (index 10): AUDITORÍA WORM, ESCÁNER, REPORTES Y RBAC */
    {
      kicker: 'RECORRIDO DEL SISTEMA · PARTE 5 DE 5',
      title: 'Auditoría WORM SHA-256, Reportes Ejecutivos, Escáner y RBAC',
      focusTag: null,
      tabs: [
        {
          id: 'audit_worm',
          label: 'Bitácora WORM SHA-256',
          url: 'http://127.0.0.1:8440/app/audit',
          img: 'assets/screens/24_audit_worm.png',
          apartados: [
            {
              x: 91, y: 28,
              title: 'Verificación Criptográfica de Integridad',
              route: 'GET /api/audit-logs/verify',
              what: 'Botón que recorre toda la bitácora recalculando cada huella SHA-256 en cadena (prev_hash → entry_hash).',
              how: 'Además, PostgreSQL tiene triggers (audit_logs_forbid_update/delete) que impiden borrar o alterar registros.',
              why: 'Garantía absoluta ante auditorías internas o gerencia: la historia registrada en B.U.H.O es inmutable.'
            },
            {
              x: 56, y: 55,
              title: 'Trazabilidad Completa con IP y Detalle',
              route: 'audit_logs (WORM)',
              what: 'Cada login, creación de usuario, cambio de rol, ticket público, evidencia subida o escaneo queda sellado con usuario, IP y hora.',
              how: 'Permite filtrar por actor, acción, equipo o mostrar únicamente sesiones remotas lanzadas.',
              why: 'Materializa la H (Historial) y B (Bitácora) con rigor forense.'
            }
          ]
        },
        {
          id: 'exec_report',
          label: 'Reporte Ejecutivo SLA',
          url: 'http://127.0.0.1:8440/app/audit (Reporte SLA)',
          img: 'assets/screens/25_audit_report.png',
          apartados: [
            {
              x: 88, y: 4,
              title: 'Exportación Excel (.xlsx), PDF/HTML y CSV',
              route: '/api/reports/executive.xlsx & .html',
              what: 'Genera informes gerenciales listos para entregar en directorio con marca Grupo San Juan y métricas de 7, 30 o 90 días.',
              how: 'También admite envíos automáticos diarios o semanales programados hacia canales configurados.',
              why: 'Convierte el trabajo técnico diario en indicadores claros para la toma de decisiones ejecutivas.'
            },
            {
              x: 56, y: 42,
              title: 'Disponibilidad, MTTR y Hallazgos',
              route: 'GET /api/reports/executive',
              what: 'Consolida equipos online/offline, porcentaje de SLA, tiempo medio de reparación (MTTR) y hallazgos de seguridad abiertos.',
              how: 'Calcula estadísticas reales desde daily_uptime_stats, incidents y network_findings.',
              why: 'Permite evaluar objetivamente la estabilidad tecnológica de la empresa mes a mes.'
            }
          ]
        },
        {
          id: 'scanner',
          label: 'Escáner de Red y Hallazgos',
          url: 'http://127.0.0.1:8440/app/scanner',
          img: 'assets/screens/22_scanner.png',
          apartados: [
            {
              x: 48, y: 48,
              title: 'Detección de Intrusos y Cambios (Diff)',
              route: 'POST /api/scanner/scan · máx. /22 (1024 IPs)',
              what: 'Escanea subredes locales y compara capturas (snapshots) para detectar equipos no autorizados, cambios de MAC o puertos nuevos.',
              how: 'Aplica tope estricto de 1024 direcciones por destino para no saturar la red corporativa y genera network_findings.',
              why: 'Protege la red interna de dispositivos desconocidos o exposiciones accidentales de servicios.'
            },
            {
              x: 88, y: 46,
              title: 'Gestión de Hallazgos y Syslog UDP',
              route: 'PATCH /api/findings/{id} · Syslog :5140',
              what: 'Permite reconocer, resolver o ignorar hallazgos, complementado por el receptor Syslog UDP para routers y servidores.',
              how: 'Las reglas regex en Syslog detectan caídas de enlace, intentos de login fallidos o discos llenos.',
              why: 'Suma seguridad preventiva activa sobre toda la red de Grupo San Juan.'
            }
          ]
        },
        {
          id: 'rbac',
          label: 'Roles, 31 Permisos y MFA',
          url: 'http://127.0.0.1:8440/app/settings (Roles)',
          img: 'assets/screens/26_roles_rbac.png',
          apartados: [
            {
              x: 38, y: 36,
              title: 'Roles Base y Roles Personalizados',
              route: 'Administrador · Técnico · Auditor · Reportero',
              what: 'Cuatro roles de sistema protegidos más capacidad de crear nuevos roles a medida según el organigrama.',
              how: 'Incluye bloqueo de seguridad para impedir dejar el sistema sin administradores activos.',
              why: 'Cada colaborador accede únicamente a lo que necesita para su función.'
            },
            {
              x: 68, y: 52,
              title: 'Matriz de 31 Permisos y MFA TOTP',
              route: 'user_permission_overrides + TOTP / LDAP',
              what: 'Control granular por acción (ver, operar, remoto, escanear, tickets, auditoría) más excepciones grant/deny por usuario y MFA 2FA.',
              how: 'Puede exigir autenticación de dos factores (TOTP) por rol o validar claves contra directorio LDAP corporativo.',
              why: 'Mantiene el equilibrio perfecto entre facilidad de uso para empleados y control estricto en cuentas privilegiadas.'
            }
          ]
        }
      ]
    }
  ];

  /* ─── Estado ─── */
  const state = {
    slide: 0,
    totalSlides: 12,
    cleanMode: false,
    darkMode: false,
    activeTabs: [0, 0, 0, 0, 0], // tab activo por cada screen-slide (0..4)
    modalCtx: null, // { screenIdx, tabIdx, apIdx }
    cinemaFillAnim: null,
    cinemaTimers: [],
    cinemaDone: false
  };

  /* ─── Referencias DOM ─── */
  const slides = Array.from(document.querySelectorAll('.slide'));
  const slideCounter = document.getElementById('slideCounter');
  const progressFill = document.getElementById('progressFill');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const fsLabel = document.getElementById('fsLabel');
  const btnTheme = document.getElementById('btnTheme');
  const themeLabel = document.getElementById('themeLabel');

  const apartadoModal = document.getElementById('apartadoModal');
  const indexModal = document.getElementById('indexModal');

  /* ─── Tema Unificado: Modo Claro / Modo Oscuro [T] ─── */
  function applyTheme(isDark, persist = true) {
    state.darkMode = Boolean(isDark);
    document.documentElement.classList.toggle('dark', state.darkMode);
    if (themeLabel) {
      themeLabel.textContent = state.darkMode ? 'Modo claro' : 'Modo oscuro';
    }
    if (btnTheme) {
      btnTheme.setAttribute('aria-pressed', String(state.darkMode));
    }
    if (persist) {
      try {
        localStorage.setItem('buho-pres-theme', state.darkMode ? 'dark' : 'light');
      } catch (_) {}
    }
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem('buho-pres-theme');
    } catch (_) {}
    applyTheme(saved === 'dark', false);
  }

  /* ─── Navegación de Láminas ─── */
  function updateNavHighlight(idx) {
    document.querySelectorAll('.topbar-center .nav-pill').forEach((btn) => {
      const jump = Number(btn.dataset.jump);
      let active = false;
      if (jump === 0 && idx === 0) active = true;
      else if (jump === 1 && (idx === 1 || idx === 2)) active = true;
      else if (jump === 3 && (idx === 3 || idx === 4)) active = true;
      else if (jump === 5 && (idx === 5 || idx === 6)) active = true;
      else if (jump === 7 && (idx === 7 || idx === 8)) active = true;
      else if (jump === 9 && idx >= 9) active = true;
      btn.classList.toggle('is-active', active);
    });
  }

  function goToSlide(idx) {
    const clamped = Math.max(0, Math.min(state.totalSlides - 1, idx));
    state.slide = clamped;
    slides.forEach((s, i) => s.classList.toggle('is-active', i === clamped));
    slideCounter.textContent = `${String(clamped + 1).padStart(2, '0')} / ${state.totalSlides}`;
    progressFill.style.width = `${((clamped + 1) / state.totalSlides) * 100}%`;
    btnPrev.disabled = clamped === 0;
    btnNext.disabled = clamped === state.totalSlides - 1;
    updateNavHighlight(clamped);

    if (clamped === 5) {
      runCinemaSequence();
    } else {
      stopCinemaSequence();
    }
  }

  /* ─── Acrónimos interactivos (Lámina 2) ─── */
  const acronymStack = document.getElementById('acronymStack');
  acronymStack.addEventListener('click', (e) => {
    const card = e.target.closest('.acronym-card');
    if (!card) return;
    acronymStack.querySelectorAll('.acronym-card').forEach((c) => c.classList.toggle('is-active', c === card));
  });

  /* ─── Secuencia Cinematográfica de Arranque (Compositor GPU 60fps · ~24s totales) ─── */
  function stopCinemaSequence() {
    if (state.cinemaFillAnim) {
      state.cinemaFillAnim.cancel();
      state.cinemaFillAnim = null;
    }
    while (state.cinemaTimers.length) {
      clearTimeout(state.cinemaTimers.pop());
    }
  }

  function runCinemaSequence() {
    stopCinemaSequence();
    const subline = document.getElementById('cinemaSubline');
    const fill = document.getElementById('cinemaProgressFill');
    const checks = Array.from(document.querySelectorAll('#bootChecks .boot-check'));

    checks.forEach((c) => c.classList.remove('is-ready'));
    if (subline) {
      subline.classList.remove('is-fading');
      subline.textContent = 'Inicializando entorno operativo…';
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fillDuration = reduced ? 1600 : 22000;
    const totalDuration = reduced ? 2400 : 24000;
    state.cinemaDone = false;

    if (fill) {
      fill.style.transform = 'scaleX(0)';
      if (typeof fill.animate === 'function') {
        state.cinemaFillAnim = fill.animate(
          [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
          {
            duration: fillDuration,
            easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
            fill: 'forwards'
          }
        );
      } else {
        fill.style.transition = `transform ${fillDuration}ms linear`;
        requestAnimationFrame(() => {
          fill.style.transform = 'scaleX(1)';
        });
      }
    }

    function setSublineSmooth(nextText) {
      if (!subline || subline.textContent === nextText) return;
      subline.classList.add('is-fading');
      const tSwap = setTimeout(() => {
        if (state.slide !== 5) return;
        subline.textContent = nextText;
        subline.classList.remove('is-fading');
      }, 240);
      state.cinemaTimers.push(tSwap);
    }

    const k = reduced ? 0.08 : 1;
    const scheduleStep = (ms, fn) => {
      state.cinemaTimers.push(
        setTimeout(() => {
          if (state.slide === 5) fn();
        }, Math.round(ms * k))
      );
    };

    scheduleStep(3800, () => {
      checks[0]?.classList.add('is-ready');
      setSublineSmooth('Verificando núcleo Rust y base de datos PostgreSQL 16…');
    });
    scheduleStep(8000, () => {
      checks[1]?.classList.add('is-ready');
    });
    scheduleStep(12200, () => {
      checks[2]?.classList.add('is-ready');
      setSublineSmooth('Cargando módulos de B.U.H.O · Bitácora, Usuario, Historial y Operación');
    });
    scheduleStep(16400, () => {
      checks[3]?.classList.add('is-ready');
    });
    scheduleStep(20200, () => {
      setSublineSmooth('Sistema listo · Bitácora, Tickets y Red en línea');
    });

    state.cinemaTimers.push(
      setTimeout(() => {
        state.cinemaDone = true;
        if (state.slide === 5) goToSlide(6);
      }, totalDuration)
    );
  }

  /* ─── Render de Láminas con Capturas Reales + Hotspots (Láminas 7–11) ─── */
  function renderScreenSlide(screenIdx) {
    const slideEl = document.querySelector(`.slide[data-screen-slide="${screenIdx}"]`);
    const cfg = SCREEN_SLIDES[screenIdx];
    const tabIdx = state.activeTabs[screenIdx] || 0;
    const tab = cfg.tabs[tabIdx];

    slideEl.innerHTML = `
      <div class="tour-shell">
        <div class="tour-top">
          <div>
            ${cfg.focusTag ? `<div class="focus-banner">★ ${cfg.focusTag}</div><br/>` : ''}
            <span class="kicker-red">${cfg.kicker}</span>
            <h2>${cfg.title}</h2>
          </div>
          <div class="screen-tabs">
            ${cfg.tabs
              .map(
                (t, i) => `<button type="button" class="screen-tab-btn ${i === tabIdx ? 'is-active' : ''}" data-tab-idx="${i}">${t.label}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="tour-workspace">
          <div class="browser-frame">
            <div class="browser-bar">
              <div class="browser-dots"><span></span><span></span><span></span></div>
              <span class="mono">${tab.url}</span>
              <span>Sistema Real B.U.H.O</span>
            </div>
            <div class="screen-stage">
              <img src="${tab.img}" alt="${tab.label}" />
              ${tab.apartados
                .map(
                  (ap, i) => `
                <button type="button" class="hotspot-pin" style="left:${ap.x}%; top:${ap.y}%;" data-ap-idx="${i}" title="${ap.title}">
                  ${i + 1}
                </button>`
                )
                .join('')}
            </div>
          </div>

          <aside class="apartados-rail">
            <div class="rail-title">Apartados en esta vista (${tab.apartados.length})</div>
            <p class="rail-hint">Haz clic sobre cualquier número de la pantalla o en la lista para abrir su explicación.</p>
            ${tab.apartados
              .map(
                (ap, i) => `
              <button type="button" class="apartado-btn" data-ap-idx="${i}">
                <span class="ap-num">${i + 1}</span>
                <div class="ap-info">
                  <strong>${ap.title}</strong>
                  <span>${ap.route}</span>
                </div>
              </button>`
              )
              .join('')}
          </aside>
        </div>
      </div>
    `;

    slideEl.querySelectorAll('.screen-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTabs[screenIdx] = Number(btn.dataset.tabIdx);
        renderScreenSlide(screenIdx);
      });
    });

    slideEl.querySelectorAll('[data-ap-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        openApartadoModal(screenIdx, tabIdx, Number(el.dataset.apIdx));
      });
    });
  }

  /* ─── Modal Explicativo de Apartado ─── */
  function openApartadoModal(screenIdx, tabIdx, apIdx) {
    state.modalCtx = { screenIdx, tabIdx, apIdx };
    const list = SCREEN_SLIDES[screenIdx].tabs[tabIdx].apartados;
    const ap = list[apIdx];

    document.getElementById('modalRoute').textContent = ap.route;
    document.getElementById('modalTitle').textContent = `${apIdx + 1}. ${ap.title}`;
    document.getElementById('modalWhat').textContent = ap.what;
    document.getElementById('modalHow').textContent = ap.how;
    document.getElementById('modalWhy').textContent = ap.why;
    document.getElementById('modalCount').textContent = `Apartado ${apIdx + 1} de ${list.length}`;

    document.getElementById('btnModalPrev').disabled = apIdx === 0;
    document.getElementById('btnModalNext').disabled = apIdx === list.length - 1;

    apartadoModal.classList.add('is-open');
    apartadoModal.setAttribute('aria-hidden', 'false');
  }

  function closeApartadoModal() {
    apartadoModal.classList.remove('is-open');
    apartadoModal.setAttribute('aria-hidden', 'true');
    state.modalCtx = null;
  }

  document.getElementById('btnCloseModal').addEventListener('click', closeApartadoModal);
  document.getElementById('apartadoBackdrop').addEventListener('click', closeApartadoModal);
  document.getElementById('btnModalPrev').addEventListener('click', () => {
    if (!state.modalCtx) return;
    const { screenIdx, tabIdx, apIdx } = state.modalCtx;
    if (apIdx > 0) openApartadoModal(screenIdx, tabIdx, apIdx - 1);
  });
  document.getElementById('btnModalNext').addEventListener('click', () => {
    if (!state.modalCtx) return;
    const { screenIdx, tabIdx, apIdx } = state.modalCtx;
    const max = SCREEN_SLIDES[screenIdx].tabs[tabIdx].apartados.length - 1;
    if (apIdx < max) openApartadoModal(screenIdx, tabIdx, apIdx + 1);
  });

  /* ─── Modal Índice de Láminas [O] ─── */
  function renderIndexGrid() {
    document.getElementById('indexGrid').innerHTML = SLIDE_INFO.map(
      (s, i) => `
      <button type="button" class="idx-item ${i === state.slide ? 'is-current' : ''}" data-idx-go="${i}">
        <span>${s.tag}</span>
        <strong>${s.title}</strong>
        <span>${s.desc}</span>
      </button>`
    ).join('');
  }
  function toggleIndex(force) {
    const open = typeof force === 'boolean' ? force : !indexModal.classList.contains('is-open');
    if (open) renderIndexGrid();
    indexModal.classList.toggle('is-open', open);
    indexModal.setAttribute('aria-hidden', String(!open));
  }
  document.getElementById('indexGrid').addEventListener('click', (e) => {
    const item = e.target.closest('[data-idx-go]');
    if (!item) return;
    goToSlide(Number(item.dataset.idxGo));
    toggleIndex(false);
  });
  document.getElementById('btnIndex').addEventListener('click', () => toggleIndex());
  document.getElementById('btnCloseIndex').addEventListener('click', () => toggleIndex(false));
  document.getElementById('indexBackdrop').addEventListener('click', () => toggleIndex(false));

  /* ─── Pantalla Completa [F] y Modo Limpio [H] ─── */
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
  document.addEventListener('fullscreenchange', () => {
    const active = !!document.fullscreenElement;
    fsLabel.textContent = active ? 'Salir pantalla completa' : 'Pantalla completa';
  });

  function toggleCleanMode(force) {
    state.cleanMode = typeof force === 'boolean' ? force : !state.cleanMode;
    document.body.classList.toggle('clean-mode', state.cleanMode);
  }

  if (btnTheme) {
    btnTheme.addEventListener('click', () => applyTheme(!state.darkMode));
  }
  document.getElementById('btnFullscreen').addEventListener('click', toggleFullscreen);
  document.getElementById('btnCleanMode').addEventListener('click', () => toggleCleanMode());
  document.getElementById('btnRestoreChrome').addEventListener('click', () => toggleCleanMode(false));

  /* ─── Controles Globales y Teclado ─── */
  document.getElementById('btnStartPres').addEventListener('click', () => goToSlide(1));
  btnPrev.addEventListener('click', () => goToSlide(state.slide - 1));
  btnNext.addEventListener('click', () => goToSlide(state.slide + 1));

  document.querySelectorAll('.topbar-center .nav-pill').forEach((btn) => {
    btn.addEventListener('click', () => goToSlide(Number(btn.dataset.jump)));
  });

  document.addEventListener('keydown', (e) => {
    const hasApartado = apartadoModal.classList.contains('is-open');
    const hasIndex = indexModal.classList.contains('is-open');

    if (e.key === 'Escape') {
      if (hasApartado) closeApartadoModal();
      else if (hasIndex) toggleIndex(false);
      else if (state.cleanMode) toggleCleanMode(false);
      return;
    }

    if (hasApartado) {
      if (e.key === 'ArrowRight') document.getElementById('btnModalNext').click();
      if (e.key === 'ArrowLeft') document.getElementById('btnModalPrev').click();
      return;
    }

    if (hasIndex) return;

    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && e.target.tagName !== 'BUTTON')) {
      e.preventDefault();
      goToSlide(state.slide + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      goToSlide(state.slide - 1);
    } else if (e.key === 'Home') {
      goToSlide(0);
    } else if (e.key === 'End') {
      goToSlide(state.totalSlides - 1);
    } else if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      applyTheme(!state.darkMode);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      toggleCleanMode();
    } else if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      toggleIndex();
    }
  });

  /* ─── Inicialización ─── */
  initTheme();
  for (let i = 0; i < SCREEN_SLIDES.length; i++) {
    renderScreenSlide(i);
  }
  goToSlide(0);
})();
