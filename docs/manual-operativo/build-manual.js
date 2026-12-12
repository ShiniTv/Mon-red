const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, 'manual-impresion.html');
const img = (f, cap) =>
  `<figure class="shot"><img src="img/${f}" alt="${cap}" /><figcaption>${cap}</figcaption></figure>`;

const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>MON-RED — Manual de Uso Operativo</title>
<style>
:root{--ink:#111;--muted:#555;--line:#ddd;--bg:#fff;--soft:#f6f6f7}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
.page{max-width:920px;margin:0 auto;padding:2rem 1.25rem 4rem}
.cover{min-height:85vh;display:flex;flex-direction:column;justify-content:center;border-bottom:1px solid var(--line);margin-bottom:2.5rem;padding-bottom:2rem}
.cover h1{font-size:2.35rem;letter-spacing:-.03em;margin:0 0 .5rem;line-height:1.15}
.cover .sub{font-size:1.08rem;color:var(--muted);max-width:40rem}
.meta{margin-top:2rem;font-size:.9rem;color:var(--muted)}
.meta strong{color:var(--ink)}
nav.toc{background:var(--soft);border:1px solid var(--line);border-radius:12px;padding:1.25rem 1.5rem;margin:1.5rem 0 2.5rem}
nav.toc h2{margin:0 0 .75rem;font-size:1rem}
nav.toc ol{margin:0;padding-left:1.2rem}
nav.toc a{color:var(--ink);text-decoration:none}
nav.toc a:hover{text-decoration:underline}
h2{font-size:1.5rem;letter-spacing:-.02em;margin:2.4rem 0 .75rem;padding-top:.6rem;border-top:1px solid var(--line)}
h3{font-size:1.12rem;margin:1.4rem 0 .45rem}
p,li{color:#222}
.muted{color:var(--muted)}
ul,ol{padding-left:1.25rem}
.box{border:1px solid var(--line);border-radius:10px;padding:1rem 1.1rem;margin:1rem 0;background:var(--soft)}
.box.warn{border-color:#f0c2c2;background:#fff7f7}
.box.tip{border-color:#c9e5d3;background:#f4fbf6}
table{width:100%;border-collapse:collapse;margin:1rem 0;font-size:.92rem}
th,td{border:1px solid var(--line);padding:.55rem .65rem;text-align:left;vertical-align:top}
th{background:var(--soft)}
.shot{margin:1.2rem 0;page-break-inside:avoid}
.shot img{width:100%;border:1px solid var(--line);border-radius:10px;display:block;background:#eee}
.shot figcaption{font-size:.82rem;color:var(--muted);margin-top:.4rem}
.k{font-family:ui-monospace,Consolas,monospace;font-size:.88em;background:#f0f0f2;padding:.05em .35em;border-radius:4px}
@media print{
  body{font-size:11.2pt}
  .page{max-width:none;padding:0}
  .cover{min-height:auto;page-break-after:always}
  h2{page-break-before:always}
  nav.toc{page-break-after:always}
  a{text-decoration:none;color:inherit}
  .shot img{max-height:400px;object-fit:contain;object-position:top}
}
</style>
</head>
<body>
<div class="page">
<section class="cover">
  <p class="muted" style="text-transform:uppercase;letter-spacing:.12em;font-size:.75rem;margin:0 0 1rem">Departamento de Informática</p>
  <h1>MON-RED<br/>Manual de Uso Operativo</h1>
  <p class="sub">Guía completa para técnicos y administradores: instalación, monitoreo NOC, incidentes, mesa de servicio (tickets), portal de reportes, alertas, SLA y administración del sistema.</p>
  <div class="meta">
    <div><strong>Producto:</strong> MON-RED 2.0 (on-premise)</div>
    <div><strong>Audiencia:</strong> Personal de Informática (admin / técnico / auditor)</div>
    <div><strong>Alcance:</strong> Operación en red local / VPN</div>
    <div><strong>Fecha del manual:</strong> diciembre 2026</div>
  </div>
</section>

<nav class="toc">
  <h2>Índice</h2>
  <ol>
    <li><a href="#c1">Introducción y propósito</a></li>
    <li><a href="#c2">Instalación y arranque</a></li>
    <li><a href="#c3">Acceso, roles y seguridad</a></li>
    <li><a href="#c4">Interfaz general</a></li>
    <li><a href="#c5">Resumen (Overview)</a></li>
    <li><a href="#c6">Modo NOC / TV</a></li>
    <li><a href="#c7">Equipos</a></li>
    <li><a href="#c8">Topología</a></li>
    <li><a href="#c9">Auditoría de red</a></li>
    <li><a href="#c10">Incidentes, canales y reglas</a></li>
    <li><a href="#c11">Turno / handoff</a></li>
    <li><a href="#c12">Syslog</a></li>
    <li><a href="#c13">Tickets / Servicios (helpdesk)</a></li>
    <li><a href="#c14">Portal del reportero</a></li>
    <li><a href="#c15">Conocimiento</a></li>
    <li><a href="#c16">Reportes / SLA / auditoría</a></li>
    <li><a href="#c17">Sistema (administración)</a></li>
    <li><a href="#c17b">Mantenimiento de disco y comandos</a></li>
    <li><a href="#c18">Operación diaria recomendada</a></li>
    <li><a href="#c19">Anexo</a></li>
  </ol>
</nav>

<section id="c1">
<h2>1. Introducción y propósito</h2>
<p><strong>MON-RED</strong> es la plataforma interna on-premise de la empresa para:</p>
<ul>
  <li>Monitorear equipos de red e infraestructura (ping, TCP/HTTP, SNMP, agente).</li>
  <li>Gestionar incidentes técnicos con plazos SLA y alertas externas.</li>
  <li>Operar una <strong>mesa de servicio / helpdesk</strong> donde toda la empresa reporta fallas (impresoras, cámaras, facturación, cajas, etc.).</li>
  <li>Auditar la red, conservar evidencia y bitácora de acciones.</li>
</ul>
<div class="box tip"><strong>Por qué existe:</strong> unifica NOC + tickets en un solo binario local (SQLite), sin depender de SaaS externo, operable 24/7 en LAN/VPN.</div>
<div class="box warn"><strong>Qué no hace (en esta etapa):</strong> no está diseñado para exposición pública a Internet; el acceso previsto es red interna o VPN. El portal de empleados no reemplaza correo ni chat corporativo: es el canal oficial de tickets de servicio.</div>
</section>

<section id="c2">
<h2>2. Instalación y arranque</h2>
<h3>2.1 Compilar / empaquetar</h3>
<ol>
  <li>En el repositorio: <span class="k">powershell -ExecutionPolicy Bypass -File .\\ops.ps1 build</span> y luego <span class="k">ops.ps1 run</span> (equivalente: <span class="k">compilar.ps1</span> / <span class="k">probar.ps1</span>).</li>
  <li>Resultado oficial: carpeta portable <span class="k">dist\\mon-red.exe</span> + <span class="k">mon-red.toml</span>. <strong>No hay Setup.exe</strong> — no uses instaladores legacy.</li>
</ol>
<h3>2.2 Arranque portable (recomendado)</h3>
<ol>
  <li>Desde la raíz: <span class="k">powershell -ExecutionPolicy Bypass -File .\\ops.ps1 run</span> (o <span class="k">cd dist</span> → <span class="k">.\\mon-red.exe</span>).</li>
  <li>Abrir <span class="k">http://127.0.0.1:8440</span> en el servidor; desde la LAN <span class="k">http://IP-DEL-SERVIDOR:8440</span>.</li>
  <li>Completar el setup de administrador solo en localhost. Verificar: <span class="k">ops.ps1 preflight</span>.</li>
</ol>
<h3>2.3 Servicio 24/7 (opcional)</h3>
<ol>
  <li>Opcional: copiar <span class="k">dist\\mon-red.exe</span> y <span class="k">mon-red.toml</span> a <span class="k">C:\\ProgramData\\MON-RED</span>.</li>
  <li>PowerShell Admin: <span class="k">.\\scripts\\install-windows-service.ps1 -Port 8440</span>.</li>
  <li>Resets contra esa data: <span class="k">ops.ps1 … -DataDir "C:\\ProgramData\\MON-RED\\data"</span>.</li>
</ol>
<h3>2.4 Configuración esencial (<span class="k">mon-red.toml</span>)</h3>
<table>
  <tr><th>Clave</th><th>Qué poner</th><th>Para qué</th></tr>
  <tr><td><span class="k">[server] host</span></td><td><span class="k">0.0.0.0</span> en servidor LAN</td><td>Permitir acceso desde otras PCs</td></tr>
  <tr><td><span class="k">port</span></td><td><span class="k">8440</span> (o el acordado)</td><td>Puerto del panel web</td></tr>
  <tr><td><span class="k">organization_name</span></td><td>Nombre de la empresa</td><td>Visible en panel y reportes</td></tr>
  <tr><td><span class="k">[database] path</span></td><td><span class="k">data/mon-red.db</span></td><td>Base SQLite</td></tr>
  <tr><td><span class="k">[media] directory</span></td><td><span class="k">data/media</span></td><td>Fotos de tickets/evidencias</td></tr>
</table>
<h3>2.5 Preflight</h3>
<p>Antes de confiar en producción: <span class="k">.\\mon-red.exe --preflight</span>. También desde <strong>Sistema → Instancia → Verificar ahora</strong>. Si falla, casi siempre es binario viejo o esquema atrasado.</p>
</section>

<section id="c3">
<h2>3. Acceso, roles y seguridad</h2>
${img('01-login.png', 'Pantalla de inicio de sesión')}
<h3>3.1 Primer acceso (setup)</h3>
<p>La primera vez el sistema pide crear el administrador. Elija usuario ≥3 caracteres y contraseña ≥8. Ese usuario queda con rol <strong>admin</strong>.</p>
<h3>3.2 Login diario</h3>
<ol>
  <li>Abrir la URL del servidor.</li>
  <li>Usuario y contraseña corporativos.</li>
  <li>Si MFA TOTP está activo, completar el código del autenticador.</li>
</ol>
<h3>3.3 Roles (RBAC)</h3>
<table>
  <tr><th>Rol</th><th>Ve</th><th>Puede</th><th>No puede</th></tr>
  <tr><td><strong>admin</strong></td><td>Todo</td><td>Usuarios, umbrales, SNMP, respaldos, operar</td><td>—</td></tr>
  <tr><td><strong>technician</strong></td><td>Panel NOC completo</td><td>Equipos, incidentes, tickets, evidencias</td><td>Cambiar usuarios/umbrales globales</td></tr>
  <tr><td><strong>auditor</strong></td><td>Lectura amplia</td><td>Consultar y reportar</td><td>Crear/editar operación</td></tr>
  <tr><td><strong>reporter</strong></td><td>Solo Centro de ayuda</td><td>Reportar y comentar sus tickets</td><td>Ver NOC, equipos, sistema</td></tr>
</table>
${img('14-usuarios.png', 'Sistema → Usuarios: alta de admin, técnico y reportero')}
<div class="box tip"><strong>Cómo crear un reportero:</strong> Sistema → Usuarios → Nuevo usuario → rol <em>Reportero (portal de tickets)</em>. Entregar URL + usuario/clave. Al entrar verá solo el portal.</div>
</section>

<section id="c4">
<h2>4. Interfaz general</h2>
${img('02-resumen.png', 'Panel principal con barra lateral y resumen')}
<ul>
  <li><strong>Barra lateral:</strong> módulos operativos. El activo se resalta.</li>
  <li><strong>Buscar (Ctrl+K):</strong> paleta de comandos para saltar a secciones/equipos.</li>
  <li><strong>Audio ON / Alertas PC:</strong> alarma sonora y notificaciones de escritorio.</li>
  <li><strong>Banner rojo superior:</strong> incidentes críticos activos; atajos a atender o abrir NOC.</li>
  <li><strong>Tema claro/oscuro:</strong> icono sol/luna junto al perfil.</li>
</ul>
</section>

<section id="c5">
<h2>5. Resumen (Overview)</h2>
<p><strong>Para qué:</strong> vista ejecutiva de salud de flota al iniciar el turno.</p>
<p><strong>Qué mirar:</strong> disponibilidad, offline, latencia, hallazgos de seguridad, infraestructura crítica e incidentes activos.</p>
<p><strong>Acciones rápidas:</strong> Verificar flota, Auditar subred, Registrar equipo.</p>
<div class="box warn"><strong>Importante:</strong> un equipo Offline en Resumen no siempre genera incidente formal al instante; confirme en Incidentes y NOC.</div>
</section>

<section id="c6">
<h2>6. Modo NOC / TV</h2>
${img('03-noc.png', 'Wallboard NOC con equipos en falla')}
<p><strong>Para qué:</strong> muro operativo de turno / TV. Muestra KPIs, equipos con falla e incidentes.</p>
<ol>
  <li>Menú → Modo NOC / TV.</li>
  <li>Opcional: Pantalla TV o F11 en el monitor del NOC.</li>
  <li>Mantener Audio ON en guardia.</li>
</ol>
<p><strong>Qué no hace:</strong> no sustituye el detalle forense del drawer de incidente; sirve para vigilancia continua.</p>
</section>

<section id="c7">
<h2>7. Equipos</h2>
${img('04-equipos.png', 'Inventario de equipos con estados')}
<h3>7.1 Para qué</h3>
<p>Inventario monitoreado: switches, routers, POS, cámaras, servidores, etc.</p>
<h3>7.2 Alta de equipo — qué colocar</h3>
<table>
  <tr><th>Campo</th><th>Qué escribir</th><th>Por qué</th></tr>
  <tr><td>Nombre visible</td><td>Ej. Switch Core</td><td>Cómo lo reconocen en el panel</td></tr>
  <tr><td>Hostname</td><td>Ej. core-sw01</td><td>Identificador técnico</td></tr>
  <tr><td>IP</td><td>IP de gestión</td><td>Destino de sondas</td></tr>
  <tr><td>Tipo</td><td>switch, pos, camera…</td><td>Plantillas y reglas</td></tr>
  <tr><td>Criticidad</td><td>critical / high / normal</td><td>Impacta SLA de incidentes</td></tr>
  <tr><td>Método</td><td>icmp, tcp, http, snmp, agent…</td><td>Cómo se verifica salud</td></tr>
  <tr><td>Área / ubicación</td><td>Caja, Lobby…</td><td>Filtros y topología por sede</td></tr>
  <tr><td>Nodo padre</td><td>Equipo upstream</td><td>Árbol de dependencias / anti-tormenta</td></tr>
</table>
<p>Desde el drawer se puede lanzar acceso remoto auditado (TeamViewer/AnyDesk/RustDesk/RDP/SSH).</p>
</section>

<section id="c8">
<h2>8. Topología</h2>
${img('05-topologia.png', 'Mapa de topología agrupado por sede/área')}
<p><strong>Para qué:</strong> ver dependencias y estado visual. Asigne <em>Nodo Padre</em> en Equipos (ej. POS → Switch → Router). Sin padres, se agrupa por sede/departamento.</p>
</section>

<section id="c9">
<h2>9. Auditoría de red</h2>
${img('06-auditoria.png', 'Escaneo manual CIDR / rango')}
<ol>
  <li>Indique CIDR (ej. <span class="k">10.10.1.0/24</span>), IP o rango.</li>
  <li>Pulse <em>Escanear</em>.</li>
  <li>Revise hallazgos (rogue, MAC drift, puertos).</li>
  <li>Adopte hosts desconocidos al inventario cuando corresponda.</li>
</ol>
</section>

<section id="c10">
<h2>10. Incidentes, canales y reglas</h2>
${img('07-incidentes.png', 'Cola de incidentes con plazos SLA')}
<h3>10.1 Diferencia incidente vs ticket</h3>
<table>
  <tr><th></th><th>Incidente</th><th>Ticket de servicio</th></tr>
  <tr><td>Origen</td><td>Monitoreo automático / correlación</td><td>Persona (o técnico) reporta</td></tr>
  <tr><td>Ejemplo</td><td>Switch sin respuesta</td><td>Impresora no imprime</td></tr>
  <tr><td>Módulo</td><td>Incidentes / NOC</td><td>Tickets / Servicios + Portal</td></tr>
</table>
<h3>10.2 Flujo de atención</h3>
<ol>
  <li><em>Me lo llevo</em> — asigna el incidente a usted.</li>
  <li><em>Acusar recibo</em> — registra que ya lo vio.</li>
  <li>Diagnosticar (drawer, runbooks, acceso remoto).</li>
  <li><em>Resolver</em> cuando el servicio esté restablecido.</li>
</ol>
${img('08-canales.png', 'Canales externos (Telegram/webhook/email)')}
${img('09-reglas.png', 'Regla service_ticket hacia canal de técnicos')}
<h3>10.3 Cómo configurar avisos de tickets</h3>
<ol>
  <li>Incidentes → Canales → Añadir canal (Telegram, email SMTP, WhatsApp, webhook).</li>
  <li>Incidentes → Reglas → Nueva regla.</li>
  <li>Evento: <strong>Tickets de servicio (helpdesk)</strong> / <span class="k">service_ticket</span>.</li>
  <li>Criticidad mínima adecuada (p. ej. Alerta+).</li>
  <li>Probar el canal con <em>Probar</em>.</li>
</ol>
</section>

<section id="c11">
<h2>11. Turno / handoff</h2>
<p>Módulo <strong>Turno</strong>: registra quién está de guardia y facilita el traspaso. Úselo al inicio/fin de jornada. Si no hay turno activo, el NOC lo indica.</p>
</section>

<section id="c12">
<h2>12. Syslog</h2>
<p>Receptor UDP integrado (configurable en <span class="k">mon-red.toml</span>). Sirve para logs de routers/firewall. En producción habilítelo solo con orígenes permitidos.</p>
</section>

<section id="c13">
<h2>13. Tickets / Servicios (helpdesk)</h2>
${img('10-tickets.png', 'Cola de tickets con chips de SLA')}
<p><strong>Para qué:</strong> mesa de servicio de toda la empresa. Es uno de los pilares operativos junto al NOC.</p>
${img('11-ticket-detalle.png', 'Detalle: metadatos, actividad, evidencias')}
${img('12-nuevo-ticket.png', 'Formulario Nuevo ticket de servicio')}
<h3>13.1 Cómo crear un ticket (técnico)</h3>
<ol>
  <li>Tickets / Servicios → <em>Nuevo ticket</em>.</li>
  <li>Complete campos según la tabla.</li>
  <li>Crear → abrir detalle → comentar y adjuntar fotos.</li>
</ol>
<table>
  <tr><th>Campo</th><th>Cómo redactarlo</th><th>Para qué</th></tr>
  <tr><td>Título</td><td>Corto y concreto: Impresora de caja no imprime tickets</td><td>Escaneo rápido en cola</td></tr>
  <tr><td>Descripción</td><td>Qué pasa, desde cuándo, impacto, pasos ya hechos</td><td>Contexto para el técnico</td></tr>
  <tr><td>Categoría</td><td>impresora, camara, facturacion, caja, software, red, hardware, otro</td><td>Filtros y enrutamiento</td></tr>
  <tr><td>Prioridad</td><td>low/medium/high/critical según negocio</td><td>Orden y SLA</td></tr>
  <tr><td>Área</td><td>Caja, Contabilidad, Gerencia…</td><td>Organización</td></tr>
  <tr><td>Ubicación</td><td>Lobby - Caja 2</td><td>Desplazamiento físico</td></tr>
  <tr><td>Equipo</td><td>Opcional: vincular POS/cámara del inventario</td><td>Correlación con monitoreo</td></tr>
  <tr><td>Asignar a</td><td>Técnico/admin activo</td><td>Responsable</td></tr>
</table>
<h3>13.2 Estados y SLA</h3>
<p>Flujo: scheduled → open → in_progress → closed (o cancelled). El chip SLA verde/ámbar/rojo usa plazos de Sistema → Umbrales / SLA → <strong>SLA de tickets</strong>. Use el filtro <em>SLA vencidos</em>.</p>
${img('15-sla.png', 'Configuración de plazos de incidentes y SLA de tickets')}
<p>Comentarios = bitácora de trabajo. Evidencias fotográficas Antes/Durante/Después recomendadas en cierres de campo.</p>
</section>

<section id="c14">
<h2>14. Portal del reportero</h2>
${img('16-portal-reporter.png', 'Centro de ayuda visto por personal no técnico')}
${img('17-portal-formulario.png', 'Formulario Reportar falla del portal')}
<p><strong>Quién lo usa:</strong> caja, contabilidad, gerencia, etc. (rol reporter). Solo ve “Reportar una falla” y “Mis reportes”.</p>
<p><strong>Cómo orientar al usuario final:</strong> título en una frase; detalle con síntomas; categoría y urgencia honestas; área + ubicación; foto recomendada.</p>
</section>

<section id="c15">
<h2>15. Conocimiento</h2>
<p>Base de artículos/procedimientos. Redacte títulos buscables y pasos numerados alineados a categorías de tickets.</p>
</section>

<section id="c16">
<h2>16. Reportes / SLA / auditoría</h2>
<p>Use para revisiones semanales: incidentes, tickets, accesos remotos. La auditoría registra acciones sensibles (quién hizo qué).</p>
</section>

<section id="c17">
<h2>17. Sistema (administración)</h2>
${img('13-sistema.png', 'Instancia: salud, respaldo y preflight')}
<ul>
  <li><strong>Instancia:</strong> salud, tamaño BD, preflight, descarga de respaldo SQLite.</li>
  <li><strong>Disco / mantenimiento:</strong> ver tamaños (BD, backups, media), <strong>Podar ahora</strong>, y <strong>Preparar para otra empresa</strong> (solo desde el servidor / localhost).</li>
  <li><strong>Reportes públicos:</strong> activar portal <span class="k">/?mode=report</span> con PIN para que el personal reporte sin crear usuario.</li>
  <li><strong>Umbrales / SLA:</strong> plazos de incidentes, SLA de tickets, umbrales de telemetría.</li>
  <li><strong>SNMP / Subredes / Seguridad / Usuarios:</strong> perfiles, CIDR, MFA, altas.</li>
</ul>
</section>

<section id="c17b">
<h2>17b. Mantenimiento de disco y comandos</h2>
<p>Tras compilar, <span class="k">build\\</span> puede sumar varios GB. Use el script de poda; en Windows prefiera siempre <strong>Bypass</strong> si la política bloquea scripts.</p>
<div class="box tip"><strong>Documentación detallada:</strong> orquestador <span class="k">ops.ps1</span> · cheatsheet <span class="k">docs/COMANDOS-Y-OPERACION.md</span> · guía <span class="k">docs/GUIA-INSTALACION.md</span>.</div>
<h3>PC de desarrollo (proyecto completo)</h3>
<ol>
  <li>Abra PowerShell en la raíz del proyecto (ej. <span class="k">C:\\Users\\...\\MON-RED</span>).</li>
  <li>Simule: <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia</span></li>
  <li>Aplique: <span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia</span></li>
</ol>
<h3>PC servidor (instalación con dist + scripts)</h3>
<p>Para limpiar solo backups viejos:</p>
<p><span class="k">powershell -ExecutionPolicy Bypass -File .\\scripts\\prune-disk.ps1 -OldBackups</span></p>
<p>O desde el panel: <strong>Sistema → Disco / mantenimiento → Podar ahora</strong>.</p>
<h3>Errores frecuentes</h3>
<table>
  <tr><th>Mensaje</th><th>Qué hacer</th></tr>
  <tr><td>Ejecución de scripts deshabilitada</td><td>Use la forma con <span class="k">-ExecutionPolicy Bypass -File</span></td></tr>
  <tr><td>NativeCommandError en cargo clean</td><td>Actualice el script y vuelva a ejecutar; a veces el backend ya quedó limpio</td></tr>
  <tr><td>ParserError / $Label:</td><td>Actualice <span class="k">scripts\\prune-disk.ps1</span> desde el repositorio</td></tr>
</table>
<div class="box warn"><strong>No borre</strong> <span class="k">dist\\mon-red.exe</span> ni <span class="k">dist\\data\\mon-red.db</span> al “limpiar”. Eso es wipe de producción. Para otra empresa: <span class="k">ops.ps1 factory-reset -ConfirmYes</span> (servidor detenido); luego edite <span class="k">organization_name</span> en el toml.</div>
</section>

<section id="c18">
<h2>18. Operación diaria recomendada</h2>
<h3>Inicio de turno</h3>
<ol>
  <li>Abrir NOC + Audio ON.</li>
  <li>Revisar banner de críticos e Incidentes activos.</li>
  <li>Abrir Tickets → Activos / SLA vencidos.</li>
  <li>Registrar o confirmar turno (handoff).</li>
</ol>
<h3>Durante el turno</h3>
<ul>
  <li>Incidentes de red: claim → diagnóstico → resolver.</li>
  <li>Tickets: asignar → comentar → evidencia → cerrar.</li>
  <li>No cierre un ticket de negocio solo porque el ping volvió: verifique con el área.</li>
</ul>
<h3>Fin de turno</h3>
<ol>
  <li>Comentarios claros en tickets abiertos.</li>
  <li>Traspasar incidentes sin dueño.</li>
  <li>Confirmar que MON-RED sigue arriba (preflight semanal).</li>
</ol>
</section>

<section id="c19">
<h2>19. Anexo</h2>
<table>
  <tr><th>Término</th><th>Significado</th></tr>
  <tr><td>NOC</td><td>Centro de operaciones de red (wallboard)</td></tr>
  <tr><td>SLA</td><td>Plazo máximo de atención según criticidad/prioridad</td></tr>
  <tr><td>Preflight</td><td>Autochequeo de migraciones e integridad SQLite</td></tr>
  <tr><td>Reporter</td><td>Usuario de portal solo para reportar fallas</td></tr>
  <tr><td>service_ticket</td><td>Evento de alerta al crear/actualizar tickets</td></tr>
</table>
<ul>
  <li>Panel web: TCP <strong>8440</strong> (configurable).</li>
  <li>Syslog UDP: 5140 (o 514 con privilegios).</li>
  <li>Datos: <span class="k">data/mon-red.db</span>, <span class="k">data/media</span>, <span class="k">data/backups</span>.</li>
</ul>
<table>
  <tr><th>Rol</th><th>Nombre</th><th>Contacto</th></tr>
  <tr><td>Admin MON-RED</td><td></td><td></td></tr>
  <tr><td>Guardia NOC</td><td></td><td></td></tr>
  <tr><td>Escalamiento gerencia</td><td></td><td></td></tr>
</table>
<p class="muted" style="margin-top:2.5rem">Fin del Manual de Uso Operativo — MON-RED 2.0. Documento interno para Informática. Capturas de instancia demo representativa.</p>
</section>
</div>
</body>
</html>`;

fs.writeFileSync(out, html, 'utf8');
console.log('Wrote', out, fs.statSync(out).size, 'bytes');
