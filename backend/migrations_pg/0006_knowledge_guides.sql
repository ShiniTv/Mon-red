-- Guías de procedimiento para técnicos. Idempotente: no pisa artículos ya editados.

INSERT INTO knowledge_articles (
    id, title, body, device_id, device_type, vendor, tags_json, is_enabled, created_by, created_at, updated_at
) VALUES
(
    'kb-seed-mikrotik-offline',
    'MikroTik sin respuesta',
    $kb$Cuándo usarla: el router MikroTik no responde ping, Winbox ni el monitoreo.

1) Confirma el alcance. ¿Cayó solo ese equipo o también el switch y los usuarios de la sede?
2) Revisa energía, fuente y luces del equipo. Si no hay luces, trata primero la alimentación o el UPS.
3) Desde MON-RED, mira el equipo padre (switch o router de la sede). Si el padre está caído, atiende primero ese padre.
4) Haz ping y, si puedes, entra por Winbox o SSH a un equipo vecino de la misma sede.
5) Si hay acceso: /system resource print, /interface print y /log print where topics~"critical".
6) Si usa SNMP, verifica IP, comunidad o usuario v3, y que el firewall no bloquee el monitoreo.
7) No reinicies de inmediato si hay usuarios trabajando. Anota hora, alcance y lo que viste.
8) Al recuperar, confirma que el equipo vuelve a verse en MON-RED y cierra el incidente con la causa.$kb$,
    NULL, 'router', 'MikroTik', '["mikrotik","offline","winbox","router"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-mikrotik-winbox',
    'MikroTik: no entra Winbox ni SSH',
    $kb$Cuándo usarla: el equipo responde ping, pero no abre Winbox, SSH o la web.

1) Confirma la IP correcta en la ficha del equipo. Un cambio de IP parece una caída de acceso.
2) Prueba desde la misma red local. Si solo falla desde fuera, revisa VPN, firewall o ruta.
3) En Winbox, prueba por IP y también por MAC si estás en la misma LAN.
4) Revisa si el servicio está apagado o limitado: /ip service print. No dejes Winbox abierto a internet.
5) Si hay muchos intentos fallidos, revisa /log y la lista de direcciones bloqueadas.
6) Si entraste antes con un usuario y ahora no, confirma que la cuenta no fue deshabilitada.
7) Documenta desde dónde probaste y el mensaje de error. No cambies contraseñas sin dejar constancia.$kb$,
    NULL, 'router', 'MikroTik', '["mikrotik","winbox","ssh","acceso"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-mikrotik-internet',
    'MikroTik en línea, pero la sede no tiene internet',
    $kb$Cuándo usarla: el router responde, y los usuarios reportan que no navegan.

1) Pregunta el alcance: un puesto, un área o toda la sede.
2) Desde un equipo de la sede, prueba puerta de enlace, luego una IP pública y después un nombre DNS.
3) En el MikroTik revisa la WAN: /interface print, /ip address print y /ip route print.
4) Confirma que la ruta por defecto está activa y que el proveedor tiene enlace.
5) Revisa DHCP y DNS de los clientes: /ip dhcp-server lease print y /ip dns print.
6) Si hay firewall o colas, confirma que no se aplicó un bloqueo reciente.
7) Si el proveedor está caído, abre el reporte con ellos y deja el ticket en seguimiento.
8) Cuando vuelva el servicio, pide a un usuario de la sede que confirme la navegación.$kb$,
    NULL, 'router', 'MikroTik', '["mikrotik","internet","wan","dns","dhcp"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-seed-switch-ifdown',
    'Puerto de switch caído',
    $kb$Cuándo usarla: un puerto o una interfaz del switch aparece caída.

1) Identifica el puerto, el equipo conectado y si es un puesto o un enlace entre switches.
2) Descarta puertos que no deben alarmar, como interfaces apagadas a propósito.
3) Revisa cable, patch panel, SFP y luces del puerto en ambos extremos.
4) Pregunta si alguien movió el cable o el equipo.
5) Si es un uplink o un enlace entre sedes, avisa antes de desconectar o reiniciar.
6) Prueba otro cable o otro puerto solo si el puesto puede quedar fuera unos minutos.
7) Cuando suba el enlace, confirma en el switch que el puerto quedó activo y estable.$kb$,
    NULL, 'switch', '', '["switch","puerto","cable","enlace"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-switch-offline',
    'Switch sin respuesta',
    $kb$Cuándo usarla: el switch no responde ping ni aparece en el monitoreo.

1) Mira si los equipos conectados a ese switch también cayeron. Eso indica corte de energía o de uplink.
2) Revisa alimentación, UPS y luces del switch.
3) Confirma el estado del equipo padre y del cable de uplink.
4) Si el switch tiene IP de gestión, prueba ping desde la misma sede.
5) Entra por consola o web solo si el acceso está documentado. No cambies VLAN ni IP de gestión durante la falla.
6) Si el switch está vivo pero MON-RED no lo ve, revisa IP, VLAN de gestión y SNMP.
7) Al recuperar, verifica que los puestos y cámaras de ese switch vuelvan a responder.$kb$,
    NULL, 'switch', '', '["switch","offline","uplink","gestion"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-switch-sede',
    'Varios equipos de una sede caen a la vez',
    $kb$Cuándo usarla: caen varios puestos, cámaras o el switch de una misma sede.

1) No atiendas cada equipo por separado al inicio. Busca la causa común.
2) Revisa en este orden: energía de la sede, router, switch principal y enlace hacia el resto de la red.
3) Compara qué equipos siguen en línea. Si el router responde y el switch no, el corte está después del router.
4) Pregunta si hubo corte eléctrico, obra o cambio de cableado.
5) Si la sede completa no tiene red, abre un solo incidente principal y relaciona los tickets de usuarios.
6) Avisa al responsable de la sede con el alcance y la hora.
7) Cuando vuelva el servicio, confirma router, switch y al menos un puesto de usuario.$kb$,
    NULL, 'switch', '', '["switch","sede","energia","alcance"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-seed-camera-rtsp',
    'Cámara con ping, pero sin video',
    $kb$Cuándo usarla: la cámara responde en red y no entrega imagen.

1) Verifica ping a la cámara y al NVR o DVR.
2) Prueba el puerto de video, normalmente 554, o la vista en el grabador.
3) Confirma canal, usuario y que el stream principal esté activo.
4) Revisa el puerto del switch y, si es PoE, que el puerto entregue energía.
5) Reinicia solo el canal o la cámara, no todo el grabador, salvo que fallen varios canales.
6) Si varias cámaras del mismo switch fallan, atiende el switch o el PoE antes que cada cámara.
7) Confirma imagen en vivo antes de cerrar el ticket.$kb$,
    NULL, 'camera', '', '["camara","rtsp","video","poe"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-seed-dvr-rtsp',
    'DVR o NVR sin grabación o sin stream',
    $kb$Cuándo usarla: el grabador no muestra canales o no entrega video.

1) Confirma IP, ping y acceso web o local al grabador.
2) Mira si el equipo enciende, si el disco está reconocido y si hay espacio.
3) Revisa el uplink del switch y la alimentación.
4) Si un solo canal falla, sigue la guía de cámara. Si fallan todos, atiende el grabador.
5) Si responde la web y no el video, reinicia el servicio de streaming o el equipo en una ventana acordada.
6) Después del reinicio, confirma hora, canales y grabación reciente.$kb$,
    NULL, 'dvr', '', '["dvr","nvr","grabacion","video"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-poe',
    'Equipo PoE apagado: cámara, teléfono o access point',
    $kb$Cuándo usarla: un equipo alimentado por red no enciende.

1) Identifica el puerto del switch y si ese puerto es PoE.
2) Revisa luces del equipo y del puerto.
3) Prueba otro cable corto y, si se puede, otro puerto PoE.
4) Confirma que el switch no superó su presupuesto de energía. Si hay varios equipos PoE caídos, esa es la primera sospecha.
5) No conectes una fuente externa si el equipo ya está en PoE, salvo que el manual lo permita.
6) Al recuperar, confirma que el equipo vuelve a verse en red.$kb$,
    NULL, 'switch', '', '["poe","camara","access-point","energia"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-agent-stale',
    'Agente de PC sin reportar',
    $kb$Cuándo usarla: MON-RED marca un equipo con agente vencido o sin reporte.

1) Confirma si la PC está encendida y si el usuario está trabajando.
2) Mira la última hora de reporte y si el resto de la sede sigue bien.
3) Si la PC está apagada fuera de horario, no la trates como falla de red.
4) Si está encendida, pide al usuario que confirme red, o revisa ping si el equipo responde.
5) En la PC, verifica que el agente esté instalado, en ejecución y apuntando al servidor correcto.
6) Si cambió la IP o el nombre del equipo, actualiza la ficha después de confirmar identidad.
7) Cuando vuelva a reportar, el aviso debe desaparecer en el siguiente ciclo.$kb$,
    NULL, 'server', '', '["agente","pc","reporte","stale"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-user-no-internet',
    'Usuario reporta que no tiene internet',
    $kb$Cuándo usarla: llega un ticket de un puesto sin navegación.

1) Pregunta nombre del equipo, sede, si falla solo ese puesto y desde qué hora.
2) Asigna el ticket antes de empezar, con Tomarme o Asignar, para que no lo tomen dos personas.
3) Si varios usuarios de la misma sede reportan lo mismo, cambia a la guía de sede caída.
4) En el puesto: cable o Wi-Fi, IP recibida, puerta de enlace y prueba a una página conocida.
5) Si no tiene IP, revisa cable, puerto del switch y DHCP.
6) Si tiene IP y no navega, revisa DNS y la salida del router.
7) Deja en el ticket qué probaste y qué quedó pendiente.$kb$,
    NULL, '', '', '["usuario","internet","ticket","puesto"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-wifi',
    'Wi-Fi lento o sin conexión',
    $kb$Cuándo usarla: usuarios no se conectan al Wi-Fi o la red inalámbrica está inestable.

1) Confirma SSID, sede y si el problema es de un usuario o de varios.
2) Revisa que el access point esté encendido y visible en red.
3) Si el AP es PoE y está apagado, sigue la guía de PoE.
4) Pide al usuario olvidar la red y volver a conectar, solo después de confirmar que el AP está vivo.
5) Si hay cobertura débil, anota el lugar exacto. No cambies canales ni potencia sin acuerdo.
6) Cierra el ticket cuando un usuario de esa zona confirme la conexión.$kb$,
    NULL, '', '', '["wifi","access-point","usuario"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-printer',
    'Impresora o facturadora no imprime',
    $kb$Cuándo usarla: un ticket indica que no imprime la impresora o la facturadora.

1) Confirma equipo, sede, si el fallo es de un puesto o de todos los que imprimen ahí.
2) Revisa papel, atasco, tapa y que la impresora esté encendida y sin error en pantalla.
3) Prueba ping a la IP de la impresora.
4) Si no responde, revisa cable, Wi-Fi y el puerto del switch.
5) Si responde y no imprime, revisa cola de impresión y que el puesto apunte a esa impresora.
6) Imprime una página de prueba antes de cerrar.$kb$,
    NULL, '', '', '["impresora","facturadora","ticket"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-link-sedes',
    'Enlace entre sedes caído',
    $kb$Cuándo usarla: una sede deja de verse desde las demás, o cae el enlace principal.

1) Confirma si la sede tiene red interna. Puede haber internet local y aun así estar aislada.
2) Revisa ambos extremos del enlace: radio, fibra, router de borde y switch.
3) Mira energía y luces de los equipos de enlace.
4) No reinicies ambos extremos al mismo tiempo. Empieza por el lado que no responde.
5) Si el enlace es de un proveedor, abre el reporte y anota el número de caso.
6) Avisa a la sede afectada y deja un solo incidente principal.
7) Al recuperar, prueba acceso desde la sede hacia un servicio interno conocido.$kb$,
    NULL, 'router', '', '["enlace","sede","wan","fibra"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
),
(
    'kb-guide-ticket-atencion',
    'Cómo atender y asignar un ticket',
    $kb$Cuándo usarla: entra un ticket nuevo y hay que tomarlo sin perder tiempo.

1) En Tickets o en la Mesa de tickets, usa Tomarme para dejarlo a tu nombre. También puedes usar Asignar y elegir al técnico.
2) No hace falta abrir Editar solo para asignar. Editar queda para cambiar datos del ticket.
3) Lee descripción, sede, solicitante y equipo vinculado.
4) Busca en Conocimiento la guía que coincida: MikroTik, switch, cámara, Wi-Fi o usuario.
5) Escribe en el ticket lo que encontraste, aunque todavía no esté resuelto.
6) Si no puedes continuar, reasigna el ticket y deja el motivo.
7) Cierra solo cuando el usuario o la prueba técnica confirmen que el servicio volvió.$kb$,
    NULL, '', '', '["ticket","asignar","procedimiento"]', 1, NULL,
    '2026-12-21T00:00:00+00:00', '2026-12-21T00:00:00+00:00'
)
ON CONFLICT (id) DO NOTHING;
