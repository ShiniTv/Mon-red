# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary audiences weigh equally:

- **Operadores / técnicos de red** — controlan inventario, NOC, incidentes/SLA, escáner, syslog y auditoría, en escritorio (wallboard/TV) y en teléfono en campo o en turno nocturno.
- **Mesa de servicio (técnicos de tickets)** — atienden y resuelven tickets de helpdesk con la misma prioridad operativa que el NOC.
- **Reporteros (empleados)** — abren y comentan tickets solo desde el portal de ayuda; no ven el panel de red.

Admin configura usuarios, RBAC, umbrales y canales. Ambos ejes (red + tickets) son el trabajo principal del producto, no uno secundario al otro.

## Product Purpose

**MON-RED** es el motor/vendor (binario, licencias, rutas técnicas). Cada instalación define en **Configuración → Empresa** el **nombre del sistema** visible en UI e informes (p. ej. **B.U.H.O** para el Grupo San Juan) y los datos de la empresa cliente. Unifica monitoreo de red (ICMP/TCP/HTTP/SNMP + agente), incidentes/SLA, mesa de servicio (tickets), escáner, syslog, conocimiento y RBAC en un solo sistema operable 24/7 en LAN/VPN.

Éxito: el personal ve el estado de la red y la cola de atención en el mismo producto, sin depender de SaaS externo, y puede actuar (diagnosticar, asignar, reportar, cerrar) desde PC o móvil.

## Positioning

Un **binario portable Windows** (`mon-red.exe` / empaquetado en `dist`) con SQLite local que une **NOC + incidentes/SLA + helpdesk** sin suscripción cloud. El acceso previsto es red interna o VPN — no exposición pública a Internet como producto. Ningún monitor SaaS genérico ni un helpdesk aislado puede afirmar esa combinación on‑premise en un solo artefacto.

## Operating Context

- Servidor único en un PC Windows; el resto abre el panel en el navegador (`http://IP:8440`).
- Rituales: setup admin en localhost, preflight, turno/handoff, wallboard NOC/TV, portal de reporteros, alertas (incl. canales tipo WhatsApp cuando estén configurados).
- Documentación operativa en `docs/` (instalación, comandos, manual operativo).
- UI en **español**; densidad Operate (scanability, una acción primaria por vista).

## Licensing & data plane

- Licencias offline firmadas: `docs/LICENCIAS.md` (`license.lic`, Emisor `issue-license`).
- Appliance on‑prem = SQLite. PostgreSQL = SKU hosted futuro: `docs/POSTGRES-HOSTED.md`.

## Capabilities and Constraints

- Capacidades confirmadas: monitoreo multi-protocolo, incidentes/SLA, tickets/portal/PIN, escáner, syslog, topología, conocimiento, auditoría, RBAC, widget/control modes, perfil Empresa (incl. nombre del sistema), licencias `.lic`.
- **Motor / vendor:** MON-RED (siempre).
- **Nombre del sistema (instalación):** configurable en Empresa → `product_name` (ej. B.U.H.O). Vacío = se muestra MON-RED.
- **Empresa del cliente (licenciatario):** nombre, logo, datos fiscales, pie de informe en el mismo panel. No hardcodear un cliente en el binario comercial.
- Artefacto de despliegue y rutas técnicas usan `mon-red*` (`mon-red.exe`, `mon-red.toml`, claves `localStorage` `mon-red-*`).
- Sistema visual Operate vigente en `frontend/DESIGN.md`; el mark de búho/SJ es asset de la instalación San Juan, no marca universal del motor.

## Brand Commitments

- **Motor / vendor:** MON-RED.
- **Nombre del sistema (UI):** el de Empresa (`product_name`); para San Juan: **B.U.H.O**.
- **Cliente (licenciatario):** perfil Empresa editable; aparece en sidebar e informes. “Licenciado a” viene del `.lic`.
- **Voz:** operativa, clara, en español (verbos de acción unívocos; sin marketing florido).
- **Mark por defecto:** búho cibernético / SJ en `frontend/public/brand/` (personalizable vía logo de empresa en informes).
- **Personalidad:** vigilancia / auditoría, control técnico.

## Evidence on Hand

- Logo fuente (raster): `frontend/public/brand/buho-mark-source.jpg` → master `buho-mark.png`
- Mark SVG: `frontend/public/brand/buho-mark.svg`
- Favicon: `frontend/public/favicon.png` + `favicon.svg`
- Iconos: `frontend/public/brand/buho-icon-{32,64,180,512}.png`
- Manual y capturas: `docs/manual-operativo/`
- Design system Operate (incumbente): `frontend/DESIGN.md`
- Stub legacy de constraints: `frontend/PRODUCT.md` → apunta a este archivo

## Product Principles

1. **Paridad red ↔ tickets** — ambos ejes tienen la misma importancia en producto y prioridad de UX.
2. **On‑premise operable** — un servidor, LAN/VPN, sin dependencia SaaS para el núcleo.
3. **Scanability Operate** — densidad y una acción primaria; la marca de instancia no satura la superficie de trabajo.
4. **Español operativo** — copy y errores nombran el problema y la recuperación.
5. **Motor vs instancia vs cliente** — MON-RED es el motor; el nombre del sistema y el cliente viven en Empresa/informes.

## Accessibility & Inclusion

Orientación táctil/móvil para operadores en campo: objetivos ≥ 44×44 px bajo `md`, inputs ≥ 16 px en teléfono, viewports de QA 360 / 390 / 768 / 1280 (claro y oscuro). Contraste WCAG AA como piso práctico en superficies Operate. Sin estándar WCAG formal adicional confirmado más allá de eso.
