const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'index.html');
const DATE = '4 dic 2026';

const shot = (file, cap) => `
<figure class="shot" tabindex="0" role="button" aria-label="Ampliar captura">
  <img src="img/${file}" alt="${cap}" loading="lazy" />
  <figcaption><span>${cap}</span><span class="zoom">ampliar</span></figcaption>
</figure>`;

const sec = (id, num, title, body) => `
<section class="section" id="${id}" data-search>
  <div class="section-head">
    <div>
      <p class="kicker">Capítulo ${num}</p>
      <h2>${title}</h2>
    </div>
    <div class="section-date">${DATE}</div>
  </div>
  ${body}
</section>`;

const toc = [
  ['cover', '00', 'Portada'],
  ['intro', '01', 'Qué es MON-RED'],
  ['install', '02', 'Instalación'],
  ['access', '03', 'Acceso y roles'],
  ['ui', '04', 'Interfaz general'],
  ['overview', '05', 'Resumen'],
  ['noc', '06', 'Modo NOC / TV'],
  ['devices', '07', 'Equipos'],
  ['topology', '08', 'Topología'],
  ['scanner', '09', 'Auditoría de red'],
  ['incidents', '10', 'Incidentes'],
  ['alerts', '11', 'Canales y reglas'],
  ['handoff', '12', 'Pase de turno'],
  ['syslog', '13', 'Syslog'],
  ['tickets', '14', 'Tickets / Helpdesk'],
  ['portal', '15', 'Portal reportero'],
  ['knowledge', '16', 'Conocimiento'],
  ['reports', '17', 'Reportes y auditoría'],
  ['settings', '18', 'Sistema'],
  ['disk', '18b', 'Disco y comandos'],
  ['daily', '19', 'Operación diaria'],
  ['annex', '20', 'Anexo'],
];

const html = `<!DOCTYPE html>
<html lang="es" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>MON-RED · Manual Interactivo · Grupo de Empresas San Juan</title>
<meta name="description" content="Manual operativo interactivo de MON-RED para Grupo de Empresas San Juan. Guía completa de NOC, incidentes, helpdesk, portal y administración." />
<link rel="icon" type="image/svg+xml" href="assets/logo-mon-red.svg" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=JetBrains+Mono:wght@400;500&family=Syne:wght@600;700;800&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="assets/manual.css" />
</head>
<body>
<div class="noise" aria-hidden="true"></div>
<div class="progress" aria-hidden="true"><span></span></div>

<div id="loader" aria-live="polite">
  <div class="loader-inner">
    <div class="loader-logos">
      <img src="assets/logo-grupo-san-juan.jpg" alt="Grupo San Juan" />
      <span class="plus">×</span>
      <img src="assets/logo-mon-red.svg" alt="MON-RED" />
    </div>
    <div class="loader-bar"><i></i></div>
    <p class="loader-copy">Preparando manual operativo…</p>
  </div>
</div>

<div class="backdrop" aria-hidden="true"></div>

<div class="shell">
  <aside class="nav" id="sidebar">
    <div class="brand-mini">
      <img src="assets/logo-mon-red.svg" alt="" />
      <div class="meta">
        <strong>Manual MON-RED</strong>
        <span>Grupo San Juan</span>
      </div>
    </div>
    <label class="search" for="manual-search">
      <span aria-hidden="true">⌕</span>
      <input id="manual-search" type="search" placeholder="Buscar en el manual…" autocomplete="off" />
      <kbd>Ctrl K</kbd>
    </label>
    <nav class="toc" aria-label="Índice">
      ${toc.map(([id, n, label]) => `<a href="#${id}"><span class="num">${n}</span><span>${label}</span></a>`).join('')}
    </nav>
    <div class="nav-tools">
      <button class="tool-btn" id="theme-toggle" type="button">Claro</button>
      <a class="tool-btn" href="#cover" style="text-align:center;text-decoration:none">↑ Portada</a>
    </div>
  </aside>

  <div class="main">
    <div class="topbar">
      <button class="icon-btn" id="menu-toggle" type="button" aria-label="Abrir menú">☰</button>
      <strong style="font-family:var(--font-display)">MON-RED · Manual</strong>
      <button class="icon-btn" type="button" onclick="document.getElementById('theme-toggle').click()" aria-label="Tema">◐</button>
    </div>

    <header class="cover" id="cover">
      <div class="cover-bg" aria-hidden="true">
        <div class="orb a"></div><div class="orb b"></div><div class="orb c"></div>
      </div>
      <div class="cover-inner">
        <div class="cover-logos">
          <div class="logo-card">
            <img src="assets/logo-grupo-san-juan.jpg" alt="Logo Grupo de Empresas San Juan" />
            <div>
              <span class="lbl">Cliente</span>
              <strong>Grupo de Empresas San Juan</strong>
            </div>
          </div>
          <div class="logo-sep" aria-hidden="true"></div>
          <div class="logo-card monred">
            <img src="assets/logo-mon-red.svg" alt="Logo MON-RED" />
            <div>
              <span class="lbl">Plataforma</span>
              <strong>MON-RED 2.0</strong>
            </div>
          </div>
        </div>
        <p class="eyebrow"><i></i> Manual de uso operativo · Edición interactiva</p>
        <h1>La guía que convierte a Informática en <em>centro de comando</em></h1>
        <p class="cover-lead">
          Documento vivo para operadores y administradores: cada módulo explicado con capturas reales,
          flujos paso a paso y la configuración exacta que necesita <strong>Grupo de Empresas San Juan</strong>
          para operar NOC + mesa de servicio en LAN/VPN.
        </p>
        <div class="cover-meta">
          <div class="meta-card"><span>Versión</span><strong>MON-RED 2.0</strong></div>
          <div class="meta-card"><span>Audiencia</span><strong>Admin · Técnico · Auditor · Reportero</strong></div>
          <div class="meta-card"><span>Alcance</span><strong>LAN / VPN on-premise</strong></div>
          <div class="meta-card"><span>Actualizado</span><strong>${DATE}</strong></div>
        </div>
        <div class="cover-cta">
          <a class="btn btn-primary" href="#intro">Empezar el recorrido</a>
          <a class="btn btn-ghost" href="#tickets">Ir a mesa de servicio</a>
          <a class="btn btn-ghost" href="#daily">Checklist diario</a>
        </div>
      </div>
    </header>

    <div class="content">
${sec('intro', '01', 'Qué es MON-RED y para qué sirve', `
<p class="lead">MON-RED es la plataforma interna on-premise que unifica <strong>monitoreo de red (NOC)</strong>,
<strong>incidentes con SLA</strong> y <strong>mesa de servicio / helpdesk</strong> en un solo binario con SQLite.
Para Grupo San Juan: un solo lugar donde se ve la salud de la red y donde el personal reporta fallas de caja, impresoras, cámaras o facturación.</p>
<div class="grid-3">
  <article class="card"><h3>NOC en vivo</h3><p>Ping/TCP/HTTP/SNMP/agente, wallboard TV, banner de críticos y audio de guardia.</p></article>
  <article class="card"><h3>Mesa de servicio</h3><p>Tickets con prioridad, SLA, evidencias fotográficas y portal para personal no técnico.</p></article>
  <article class="card"><h3>Evidencia auditable</h3><p>Bitácora SHA-256, accesos remotos registrados, respaldos SQLite y preflight de producción.</p></article>
</div>
<div class="card warn" style="margin-top:1rem"><h3>Qué no es</h3><p>No está pensado para exposición pública a Internet. El acceso esperado es red local o VPN corporativa. El portal de reporteros no reemplaza el correo: es el canal oficial de tickets de servicio.</p></div>
`)}

${sec('install', '02', 'Instalación y arranque perfecto', `
<p class="lead">Objetivo: dejar MON-RED escuchando en el puerto acordado (por defecto <span class="k">8440</span>), con firewall abierto y arranque automático.</p>
${shot('13-sistema.png', 'Sistema → Instancia: salud, BD, preflight y respaldo')}
<div class="accordion">
  <details open>
    <summary>A · Instalador Windows (recomendado)</summary>
    <div class="body">
      <ol class="steps">
        <li><strong>Compilar release:</strong> <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\build-release.ps1</span>. Genera <span class="k">dist\\mon-red.exe</span> y <span class="k">mon-red.toml</span>. Luego libere espacio con el capítulo Disco y comandos.</li>
        <li><strong>Instalar:</strong> ejecutar el Setup como Administrador. Aceptar tarea de arranque y regla de firewall TCP 8440.</li>
        <li><strong>Abrir panel:</strong> <span class="k">http://localhost:8440</span> o <span class="k">http://IP-DEL-SERVIDOR:8440</span> desde la LAN/VPN.</li>
        <li><strong>Setup admin:</strong> crear el primer administrador (≥3 caracteres usuario, ≥8 contraseña).</li>
        <li><strong>Preflight:</strong> Sistema → Instancia → Verificar ahora (o <span class="k">mon-red.exe --preflight</span>).</li>
      </ol>
    </div>
  </details>
  <details>
    <summary>B · Modo portable / servicio manual</summary>
    <div class="body">
      <ol class="steps">
        <li>Copiar <span class="k">mon-red.exe</span> + <span class="k">mon-red.toml</span> a p. ej. <span class="k">C:\\ProgramData\\MON-RED</span>.</li>
        <li>Arrancar: <span class="k">.\\mon-red.exe</span>.</li>
        <li>Servicio 24/7: <span class="k">.\\scripts\\install-windows-service.ps1 -Port 8440</span> (PowerShell Admin).</li>
      </ol>
    </div>
  </details>
  <details>
    <summary>C · mon-red.toml — claves que sí importan</summary>
    <div class="body">
      <table class="data">
        <tr><th>Clave</th><th>Valor típico San Juan</th><th>Para qué</th></tr>
        <tr><td><span class="k">[server] host</span></td><td><span class="k">0.0.0.0</span></td><td>Escuchar en toda la LAN (no solo localhost)</td></tr>
        <tr><td><span class="k">port</span></td><td><span class="k">8440</span></td><td>Puerto del panel web</td></tr>
        <tr><td><span class="k">organization_name</span></td><td><span class="k">Grupo de Empresas San Juan</span></td><td>Marca visible en login, NOC y reportes</td></tr>
        <tr><td><span class="k">[database] path</span></td><td><span class="k">data/mon-red.db</span></td><td>SQLite operativa</td></tr>
        <tr><td><span class="k">[media] directory</span></td><td><span class="k">data/media</span></td><td>Fotos de tickets / evidencias</td></tr>
        <tr><td><span class="k">[syslog] enabled</span></td><td><span class="k">true</span> cuando haya routers</td><td>Receptor UDP de logs</td></tr>
      </table>
      <p><button class="btn btn-ghost" type="button" data-copy="organization_name = &quot;Grupo de Empresas San Juan&quot;">Copiar organization_name</button></p>
    </div>
  </details>
</div>
`)}

${sec('access', '03', 'Acceso, roles y seguridad', `
${shot('01-login.png', 'Pantalla de inicio de sesión MON-RED')}
<p class="lead">Todo el personal entra por la misma URL. El rol decide qué ve: el reportero nunca ve el NOC; el técnico opera; el admin configura.</p>
<table class="data">
  <tr><th>Rol</th><th>Quién en San Juan</th><th>Puede</th><th>No puede</th></tr>
  <tr><td><strong>admin</strong></td><td>Jefe / líder Informática</td><td>Usuarios, SLA, SNMP, respaldos, todo lo operativo</td><td>—</td></tr>
  <tr><td><strong>technician</strong></td><td>Técnicos de mesa / campo</td><td>Equipos, incidentes, tickets, evidencias, remoto</td><td>Cambiar usuarios / umbrales globales</td></tr>
  <tr><td><strong>auditor</strong></td><td>Cumplimiento / gerencia TI</td><td>Consultar y exportar</td><td>Crear/editar operación</td></tr>
  <tr><td><strong>reporter</strong></td><td>Caja, contabilidad, gerencia, etc.</td><td>Portal: reportar y ver sus tickets</td><td>Ver NOC, equipos, sistema</td></tr>
</table>
${shot('14-usuarios.png', 'Sistema → Usuarios: admin, técnico y reportero')}
${shot('24-seguridad.png', 'Sistema → Seguridad: contraseña, MFA TOTP y sesiones')}
<div class="card tip"><h3>Alta correcta de un reportero</h3>
<ol class="steps">
  <li>Sistema → Usuarios → Nuevo usuario.</li>
  <li>Rol: <strong>Reportero (portal de tickets)</strong>.</li>
  <li>Entregar URL + usuario/clave. Al entrar verá solo el Centro de ayuda.</li>
  <li>Recomendado: forzar cambio de clave en el primer acceso (Seguridad → Cambiar mi contraseña).</li>
</ol></div>
`)}

${sec('ui', '04', 'Interfaz general — mapa mental', `
${shot('02-resumen.png', 'Panel con barra lateral, banner de críticos y resumen')}
<div class="grid-2">
  <article class="card">
    <h3>Elementos siempre visibles</h3>
    <ul>
      <li><strong>Barra lateral:</strong> módulos. El activo se resalta.</li>
      <li><strong>Buscar (Ctrl+K):</strong> paleta para saltar a secciones/equipos.</li>
      <li><strong>Audio ON / Alertas PC:</strong> sirena y notificaciones de escritorio en guardia.</li>
      <li><strong>Banner rojo:</strong> críticos activos → Atender ahora / Abrir NOC.</li>
      <li><strong>Tema claro/oscuro:</strong> sol/luna junto al perfil.</li>
    </ul>
  </article>
  <article class="card gold">
    <h3>Convención de colores</h3>
    <div class="pill-row">
      <span class="pill ok">Online / OK</span>
      <span class="pill warn">Degradado / Alto</span>
      <span class="pill danger">Offline / Crítico / SLA vencido</span>
    </div>
    <p>Si el banner está rojo, priorice causa raíz (switch padre) antes de cerrar tickets de caja aislados.</p>
  </article>
</div>
`)}

${sec('overview', '05', 'Resumen (Overview)', `
<p class="lead"><strong>Para qué:</strong> foto ejecutiva al iniciar el turno. Disponibilidad, offline, latencia, hallazgos e incidentes activos.</p>
${shot('02-resumen.png', 'KPIs de flota e infraestructura crítica')}
<ol class="steps">
  <li><strong>Leer KPIs:</strong> disponibilidad, offline, latencia, core.</li>
  <li><strong>Infraestructura crítica:</strong> abrir equipos Offline / Crítico.</li>
  <li><strong>Incidentes activos:</strong> claim o saltar a NOC.</li>
  <li><strong>Acciones rápidas:</strong> Verificar flota · Auditar subred · Registrar equipo.</li>
</ol>
<div class="card warn"><h3>Trampa frecuente</h3><p>Un equipo Offline en Resumen no siempre abre incidente al instante (histéresis). Confirme siempre en Incidentes y NOC.</p></div>
`)}

${sec('noc', '06', 'Modo NOC / TV', `
<p class="lead">Wallboard de guardia. Ideal para el monitor del área de Informática o TV del NOC.</p>
${shot('03-noc.png', 'Wallboard NOC con KPIs, fallas e incidentes con SLA')}
<ol class="steps">
  <li>Menú → Modo NOC / TV.</li>
  <li>Active <em>Pantalla TV</em> o F11 en el monitor dedicado.</li>
  <li>Mantenga Audio ON durante la guardia.</li>
  <li>Use <em>Me lo llevo</em> / <em>Acusar recibo</em> desde la cola derecha sin salir del muro.</li>
</ol>
`)}

${sec('devices', '07', 'Equipos — inventario y monitoreo', `
<p class="lead">Cada activo crítico de San Juan (switches, POS, cámaras, servidores) debe existir aquí con método de sondeo y criticidad correctos.</p>
${shot('04-equipos.png', 'Inventario de equipos con estados y filtros')}
${shot('18-equipo-formulario.png', 'Formulario Registrar nuevo equipo (completo)')}
<table class="data">
  <tr><th>Campo</th><th>Cómo llenarlo</th><th>Por qué importa</th></tr>
  <tr><td>Plantilla</td><td>MikroTik, switch, POS, cámara…</td><td>Precarga puertos y método</td></tr>
  <tr><td>Nombre visible</td><td>Switch Core · POS Caja 2</td><td>Lectura humana en NOC</td></tr>
  <tr><td>Hostname / IP</td><td>core-sw01 · 10.x.x.x</td><td>Destino de sondas</td></tr>
  <tr><td>Nodo padre</td><td>POS → Switch → Router</td><td>Anti-tormenta de alertas + topología</td></tr>
  <tr><td>Criticidad</td><td>critical / high / normal</td><td>Plazo SLA del incidente</td></tr>
  <tr><td>Método</td><td>ICMP, TCP, HTTP, SNMP, agent</td><td>Cómo se decide online/offline</td></tr>
  <tr><td>Acceso remoto</td><td>TV / AnyDesk / RustDesk / RDP / SSH</td><td>Sesión auditada desde la ficha</td></tr>
</table>
<div class="card tip"><h3>Receta San Juan — POS de caja</h3>
<p>Plantilla Caja/POS · método ICMP+TCP (puertos 3389/445 según Windows) · padre = switch del piso · criticidad Alta · área Caja · ubicación Lobby-Caja N · AnyDesk/RDP cargado.</p></div>
`)}

${sec('topology', '08', 'Topología', `
${shot('05-topologia.png', 'Mapa por sede/área con nodos offline marcados')}
<p>Sin <em>Nodo Padre</em> el mapa agrupa por sede/departamento. Con padres, muestra el árbol real y ayuda a ver si un corte es local o de uplink.</p>
<ol class="steps">
  <li>En Equipos, edite cada hijo y asigne Nodo Padre.</li>
  <li>Vuelva a Topología → Actualizar.</li>
  <li>Borde ámbar/naranja = offline / causa raíz probable.</li>
</ol>
`)}

${sec('scanner', '09', 'Auditoría y descubrimiento de red', `
${shot('06-auditoria.png', 'Escaneo manual CIDR / hallazgos / auditorías programadas')}
<ol class="steps">
  <li>Indique CIDR (<span class="k">10.10.1.0/24</span>), IP o rango.</li>
  <li>Escanear → revise OUI, banners, intrusos, MAC drift, puertos.</li>
  <li>Adopte hosts desconocidos al inventario.</li>
  <li>Programe auditorías periódicas en la pestaña correspondiente.</li>
</ol>
`)}

${sec('incidents', '10', 'Incidentes — atención con causa raíz', `
<p class="lead"><strong>Incidente</strong> = evento de monitoreo (device_down, flapping, umbral SNMP…). No confundir con ticket de helpdesk.</p>
${shot('07-incidentes.png', 'Cola de incidentes con plazos SLA')}
${shot('19-incidente-detalle.png', 'Consola de incidente: hipótesis, timeline y diagnósticos')}
<div class="flow">
  <div class="node"><strong>1. Ver</strong>Banner / NOC / cola</div>
  <div class="node"><strong>2. Claim</strong>Me lo llevo</div>
  <div class="node"><strong>3. Diagnosticar</strong>Ping · Trace · vecinos</div>
  <div class="node"><strong>4. Resolver</strong>Cuando estabilice</div>
</div>
<table class="data">
  <tr><th>Acción</th><th>Cuándo</th></tr>
  <tr><td>Me lo llevo</td><td>Usted asume el incidente</td></tr>
  <tr><td>Acusar recibo</td><td>Ya lo vio / está en diagnóstico</td></tr>
  <tr><td>Sondear / Ping / Traceroute</td><td>Validar alcance desde MON-RED</td></tr>
  <tr><td>Export forense</td><td>Evidencia para post-mortem</td></tr>
  <tr><td>Resolver</td><td>Servicio estable y rama hijos OK</td></tr>
</table>
<div class="card warn"><h3>No reinicie a ciegas</h3><p>Si el switch core está caído y hay muchos hijos offline, confirme uplink/energía antes de reiniciar. El runbook del drawer lo indica.</p></div>
`)}

${sec('alerts', '11', 'Canales externos y reglas de enrutamiento', `
${shot('08-canales.png', 'Canal Telegram NOC (webhook) con Probar / Pausar')}
${shot('09-reglas.png', 'Regla Tickets helpdesk → evento service_ticket')}
<ol class="steps">
  <li>Incidentes → Canales → Añadir canal (Telegram, WhatsApp, webhook Slack/Teams, SMTP).</li>
  <li>Probar el canal con el botón <em>Probar</em>.</li>
  <li>Reglas → Nueva regla.</li>
  <li>Para tickets: evento <span class="k">service_ticket</span> · criticidad mínima adecuada · canal de técnicos.</li>
  <li>Para caídas de red: tipos device_down / criticidad high+ hacia el mismo u otro canal de guardia.</li>
</ol>
<div class="card tip"><h3>Checklist San Juan</h3><p>1 canal “Telegram NOC” para críticos de red + 1 regla de tickets helpdesk (warning+) al mismo grupo o a uno de mesa de servicio.</p></div>
`)}

${sec('handoff', '12', 'Pase de turno', `
${shot('20-turno.png', 'Resumen de relevo: abiertos, críticos, sin dueño, riesgo SLA')}
<p>Úselo al inicio y fin de jornada. Si dice “No hay turno activo”, registre la guardia desde Incidentes → Turnos. Priorice críticos sin dueño y SLA vencido antes de irse.</p>
`)}

${sec('syslog', '13', 'Receptor Syslog', `
${shot('22-syslog.png', 'Syslog con reglas MikroTik / Cisco / Windows')}
<ol class="steps">
  <li>En <span class="k">mon-red.toml</span>: <span class="k">[syslog] enabled = true</span>, puerto UDP 5140 (o 514).</li>
  <li>En MikroTik/firewall: Remote Logging → IP de MON-RED.</li>
  <li>Ajuste patrones de alerta (link down, auth failed, disco bajo).</li>
  <li>Restrinja <span class="k">allowed_sources</span> a IPs de equipos de red.</li>
</ol>
`)}

${sec('tickets', '14', 'Tickets / Servicios (helpdesk)', `
<p class="lead">Mesa de servicio de toda la empresa. Aquí viven impresoras, cámaras, facturación, cajas y solicitudes programadas.</p>
${shot('10-tickets.png', 'Cola de tickets con chips de SLA')}
${shot('11-ticket-detalle.png', 'Detalle: metadatos, actividad y evidencias')}
${shot('12-nuevo-ticket.png', 'Formulario Nuevo ticket de servicio')}
<table class="data">
  <tr><th>Campo</th><th>Cómo redactarlo</th></tr>
  <tr><td>Título</td><td>Una frase concreta: “Impresora de caja no imprime tickets”</td></tr>
  <tr><td>Descripción</td><td>Qué pasa, desde cuándo, impacto, qué ya probaron</td></tr>
  <tr><td>Categoría</td><td>impresora · camara · facturacion · caja · software · red · hardware · otro</td></tr>
  <tr><td>Prioridad</td><td>Según negocio (caja caída = high/critical)</td></tr>
  <tr><td>Área / Ubicación</td><td>Caja · Lobby - Caja 2</td></tr>
  <tr><td>Equipo</td><td>Vincular POS/cámara del inventario si existe</td></tr>
  <tr><td>Asignar a</td><td>Técnico responsable</td></tr>
</table>
<div class="flow">
  <div class="node"><strong>open</strong>Abierto</div>
  <div class="node"><strong>in_progress</strong>En progreso</div>
  <div class="node"><strong>evidencia</strong>Fotos</div>
  <div class="node"><strong>closed</strong>Cerrado</div>
</div>
<div class="card tip"><h3>SLA de tickets</h3><p>El chip verde/ámbar/rojo usa plazos de Sistema → Umbrales / SLA → SLA de tickets. Filtro rápido: <em>SLA vencidos</em>.</p></div>
${shot('15-sla.png', 'Plazos de incidentes + SLA de tickets + umbrales de telemetría')}
`)}

${sec('portal', '15', 'Portal del reportero', `
<p class="lead">Vista minimalista para personal no técnico de Grupo San Juan. Solo “Reportar una falla” y “Mis reportes”.</p>
${shot('16-portal-reporter.png', 'Centro de ayuda — vista reportero')}
${shot('17-portal-formulario.png', 'Formulario Reportar falla')}
<ol class="steps">
  <li>Indique en una frase qué falla.</li>
  <li>Detalle: síntomas, desde cuándo, impacto.</li>
  <li>Categoría y urgencia honestas.</li>
  <li>Área + ubicación física.</li>
  <li>Foto opcional pero recomendada.</li>
  <li>Enviar → el técnico lo ve en Tickets / Servicios y puede llegar alerta <span class="k">service_ticket</span>.</li>
</ol>
`)}

${sec('knowledge', '16', 'Base de conocimiento', `
${shot('23-conocimiento.png', 'Artículos y procedimientos del NOC')}
<p>Redacte títulos buscables y pasos numerados alineados a categorías de tickets e incidentes. Los artículos aparecen como “Conocimiento útil” dentro del drawer de incidente.</p>
`)}

${sec('reports', '17', 'Reportes, SLA y bitácora', `
${shot('21-reportes-auditoria.png', 'Bitácora SHA-256 con exports CSV/Excel')}
<ul>
  <li><strong>Bitácora SHA-256:</strong> quién hizo qué, con IP y hash encadenado. Verificar integridad desde el botón verde.</li>
  <li><strong>Reporte ejecutivo SLA/MTTR:</strong> revisión semanal con gerencia.</li>
  <li><strong>Exports:</strong> Inventario CSV, Bitácora CSV, Excel ejecutivo.</li>
</ul>
`)}

${sec('settings', '18', 'Sistema — configuración completa', `
${shot('13-sistema.png', 'Instancia local: salud, preflight, respaldo')}
${shot('15-sla.png', 'Umbrales / SLA')}
${shot('14-usuarios.png', 'Usuarios y roles')}
${shot('24-seguridad.png', 'Seguridad de cuenta')}
<div class="accordion">
  <details open>
    <summary>Instancia</summary>
    <div class="body">Salud OK, tamaño BD, ciclo de monitor, cola de alertas, preflight, descarga de respaldo caliente. Sección <strong>Disco / mantenimiento</strong>: tamaños, Podar ahora, Preparar para otra empresa (localhost). <strong>Reportes públicos</strong>: PIN + URL <span class="k">/?mode=report</span>.</div>
  </details>
  <details>
    <summary>Umbrales / SLA — valores de partida</summary>
    <div class="body">
      <p>Incidentes: Crítico 15 · Alto 60 · Aviso 240 · Normal 480 (min).</p>
      <p>Tickets: Crítica 60 · Alta 240 · Media 480 · Baja 1440 (min).</p>
      <p>Telemetría: CPU/RAM/Disco aviso 85 / crítico 95 · Temperatura 75/85 · Tóner 15/5 · UPS 40/20.</p>
    </div>
  </details>
  <details>
    <summary>SNMP / Subredes / Widget TV</summary>
    <div class="body">Perfiles SNMP v2c/v3 cifrados para switches, UPS, tóner, MikroTik. Subredes sugeridas para escaneo. Widget/TV para embeber wallboard.</div>
  </details>
</div>
`)}

${sec('disk', '18b', 'Mantenimiento de disco y comandos', `
<div class="card tip"><h3>Documentación en el repo</h3><p>Cheatsheet: <span class="k">docs/COMANDOS-Y-OPERACION.md</span> · Disco: <span class="k">docs/MANTENIMIENTO-DISCO.md</span> · Instalación: <span class="k">docs/GUIA-INSTALACION.md</span>.</p></div>
<article class="card">
  <h3>Por qué crece la carpeta</h3>
  <p>Tras compilar, <span class="k">backend\\target</span> y <span class="k">agent\\target</span> pueden sumar 1–7+ GB. También crecen backups en <span class="k">dist\\data\\backups</span>.</p>
</article>
<article class="card">
  <h3>PC de desarrollo — comandos exactos</h3>
  <ol class="steps">
    <li><span class="k">cd</span> a la raíz del proyecto (ej. Documents\\MON-RED).</li>
    <li>Simular: <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia</span></li>
    <li>Aplicar: <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia</span></li>
  </ol>
</article>
<article class="card">
  <h3>PC servidor (solo dist)</h3>
  <p>Backups: <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -OldBackups</span> o en el panel <strong>Sistema → Disco / mantenimiento → Podar ahora</strong>.</p>
</article>
<div class="accordion">
  <details open>
    <summary>Error: scripts deshabilitados</summary>
    <div class="body">No ejecute <span class="k">.\\scripts\\prune-disk.ps1</span> solo. Use siempre <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\...</span>.</div>
  </details>
  <details>
    <summary>Error NativeCommandError en cargo clean</summary>
    <div class="body">A veces el backend ya se limpió y el script se cortó. Vuelva a lanzar el mismo comando con el script actualizado para completar agent/backups.</div>
  </details>
  <details>
    <summary>Qué NO borrar</summary>
    <div class="body"><span class="k">mon-red.exe</span>, <span class="k">mon-red.toml</span>, <span class="k">data\\mon-red.db</span>. Para otra empresa: <span class="k">factory-reset.ps1 -ConfirmYes</span> con el servidor detenido.</div>
  </details>
</div>
`)}

${sec('daily', '19', 'Operación diaria recomendada', `
<div class="grid-2">
  <article class="card">
    <h3>Inicio de turno</h3>
    <ol class="steps">
      <li>Abrir NOC + Audio ON.</li>
      <li>Leer banner de críticos.</li>
      <li>Tickets → Activos / SLA vencidos.</li>
      <li>Confirmar o registrar turno.</li>
    </ol>
  </article>
  <article class="card">
    <h3>Durante / cierre</h3>
    <ol class="steps">
      <li>Incidentes: claim → diagnóstico → resolver.</li>
      <li>Tickets: asignar → comentar → evidencia → cerrar.</li>
      <li>No cierre ticket de negocio solo porque el ping volvió: confirme con el área.</li>
      <li>Deje comentarios claros y dueños asignados antes del relevo.</li>
    </ol>
  </article>
</div>
`)}

${sec('annex', '20', 'Anexo — glosario y contactos', `
<table class="data">
  <tr><th>Término</th><th>Significado</th></tr>
  <tr><td>NOC</td><td>Centro de operaciones de red (wallboard)</td></tr>
  <tr><td>SLA</td><td>Plazo máximo de atención según criticidad/prioridad</td></tr>
  <tr><td>Preflight</td><td>Autochequeo de migraciones e integridad SQLite</td></tr>
  <tr><td>Reporter</td><td>Usuario de portal solo para reportar fallas</td></tr>
  <tr><td>service_ticket</td><td>Evento de alerta al crear/actualizar tickets</td></tr>
  <tr><td>Anti-tormenta</td><td>Correlación padre-hijo para no alertar toda la rama</td></tr>
</table>
<table class="data">
  <tr><th>Rol</th><th>Nombre</th><th>Contacto</th></tr>
  <tr><td>Admin MON-RED</td><td></td><td></td></tr>
  <tr><td>Guardia NOC</td><td></td><td></td></tr>
  <tr><td>Escalamiento gerencia</td><td></td><td></td></tr>
</table>
<div class="footer-manual">
  <div class="pair">
    <img src="assets/logo-grupo-san-juan.jpg" alt="Grupo San Juan" />
    <img src="assets/logo-mon-red.svg" alt="MON-RED" />
  </div>
  <p><strong>Grupo de Empresas San Juan</strong> · Departamento de Informática<br/>
  Manual interactivo MON-RED 2.0 · Actualizado ${DATE}<br/>
  Documento interno. Capturas de instancia demo representativa.</p>
</div>
`)}
    </div>
  </div>
</div>

<div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Vista ampliada">
  <button type="button" id="lightbox-close" aria-label="Cerrar">✕</button>
  <img alt="" />
</div>

<script src="assets/manual.js"></script>
</body>
</html>`;

fs.writeFileSync(out, html, 'utf8');
console.log('Wrote', out, (fs.statSync(out).size / 1024).toFixed(1) + ' KB');
