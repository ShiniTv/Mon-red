# Portal público de tickets y gestión de usuarios

Guía operativa para administradores. Complementa [URLS.md](URLS.md), [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) y [GUIA-INSTALACION.md](GUIA-INSTALACION.md).

---

## 1. Dos cosas distintas (no confundir)

| Qué | URL / sitio en el panel | Para quién | Auth |
|-----|-------------------------|------------|------|
| **Portal público de tickets** | `http://<IP>:8440/report` | Personal / empleados sin cuenta staff | PIN compartido |
| **Reportes / SLA (internos)** | Menú **Reportes / SLA** → `/app/audit` | Técnicos y admin | Sesión de usuario |
| **Portal de reportero** | Login con rol `reporter` (sin `app.staff`) | Empleado con cuenta limitada | Usuario + contraseña |

El portal público **no** es la pestaña «Reportes» del menú lateral ni el PDF ejecutivo. Es una pantalla aparte con PIN + formulario para abrir tickets.

---

## 2. Activar el portal público

### 2.1 Requisitos

1. Servidor MON-RED en marcha (puerto **8440** por defecto).
2. Sesión de **Administrador**.
3. Frontend embebido actualizado (tras cambios de UI: `npm run build` en `frontend/` y rebuild del binario).

### 2.2 Pasos en la UI

1. Ir a **Sistema** → pestaña **Reportes** (configuración del portal).
2. Definir un **PIN de acceso** (obligatorio la primera vez).
3. Marcar **Portal público activo**.
4. Ajustar límites (opcionales):
   - **Críticos por IP** — tope de tickets críticos desde la misma IP en la ventana.
   - **Críticos por MAC** — igual, si la IP coincide con un equipo del inventario que tiene MAC.
   - **Ventana (horas)** — período de esos contadores (p. ej. 24).
   - Valor **0** = sin tope en ese límite. Sigue existiendo un máximo global de **20 reportes/hora por IP**.
5. Pulsar **Guardar**.
6. Comprobar badges: **Portal activo** + **PIN configurado**.

### 2.3 URL canónica (la única que debes compartir)

```text
http://<IP-o-hostname>:8440/report
```

Ejemplos:

- En el servidor: `http://127.0.0.1:8440/report`
- En la LAN: `http://192.168.1.50:8440/report` (usa la IP real del servidor)

**Botones en Sistema → Reportes:**

- **Copiar URL** — pone en el portapapeles `…/report`.
- **Abrir portal** — abre el portal en una ventana nueva (útil para probar sin salir del panel).

### 2.4 Legacy (no compartir)

| Legacy | Comportamiento correcto |
|--------|-------------------------|
| `http://…:8440/?mode=report` | El servidor redirige a `/report` |

Si al pegar una URL ves el **panel de administración** (Inicio, Equipos, Sistema…):

1. Verifica que la barra de direcciones sea exactamente `…/report` (no solo `/?mode=report` sin redirect, ni `/app/…`).
2. Prueba en **ventana privada** / otro navegador (sin sesión admin).
3. Usa **Abrir portal** desde Sistema → Reportes.
4. Si la UI aún muestra `/?mode=report` en el texto de ayuda, el frontend embebido está desactualizado: reconstruir frontend + binario y reiniciar.

### 2.5 Flujo del empleado

1. Abre `http://<servidor>:8440/report`.
2. Introduce el **PIN** que le dio TI.
3. Completa el formulario (categoría, urgencia, descripción, fotos opcionales).
4. Envía → se crea un ticket de mesa de servicio (visible en **Tickets** / servicios para el staff).

Si el portal está apagado: mensaje de que contacte a TI.

---

## 3. Crear y administrar usuarios

### 3.1 Dónde

**Sistema → Usuarios** (permiso `users.manage` / rol admin).

### 3.2 Crear usuario

1. **Nuevo usuario**.
2. Completar:
   - **Usuario** — login (≥ 3 caracteres), sin espacios raros; ej. `jperez`.
   - **Nombre completo**.
   - **Correo** (opcional).
   - **Rol** — ver tabla abajo.
   - **Contraseña temporal** (≥ 8 caracteres); el usuario debería cambiarla en **Seguridad**.
3. **Crear usuario**.

#### Roles habituales

| Rol | Uso típico |
|-----|------------|
| **Administrador** | Configuración, usuarios, respaldos, portal PIN |
| **Técnico** | Operación diaria de red / tickets |
| **Auditor** | Lectura / bitácora según permisos del rol |
| **Reportero** | Cuenta limitada: portal de tickets propios, sin panel de red (`app.staff`) |

Los permisos finos se ajustan en **Roles y permisos** o excepciones por usuario.

### 3.3 Buenas prácticas

- No compartas la cuenta admin; crea técnicos individuales.
- Para personal de piso que solo reporta fallos: o bien **PIN del portal público**, o cuenta **reportero**.
- Tras crear usuarios, verifica login en otra ventana / navegador.

### 3.4 Sesiones en varios equipos

Por defecto la misma cuenta puede estar abierta en PC + teléfono a la vez.  
En **Sistema → Seguridad** el admin puede activar: *«Al iniciar sesión, cerrar las demás sesiones del mismo usuario»*. Así, un login nuevo echa a las sesiones previas (útil si sospechas compartición de cuenta).

---

## 4. Checklist de puesta en marcha (tickets + acceso)

- [ ] Admin creado y login OK en localhost / LAN.
- [ ] Empresa / producto configurados (Sistema → Empresa).
- [ ] Portal: PIN definido, activo, URL `…/report` probada en ventana privada.
- [ ] Al menos un técnico creado.
- [ ] (Opcional) Rol reportero o difusión del PIN a áreas.
- [ ] Firewall/LAN: el puerto 8440 alcanzable desde los PCs que usarán el portal.
- [ ] Documentar el PIN en el gestor de secretos de TI (no en chats públicos).

---

## 5. Solución de problemas

| Síntoma | Causa probable | Qué hacer |
|---------|----------------|-----------|
| La URL «abre lo mismo» (panel staff) | URL incorrecta o frontend viejo con `?mode=report` mal interpretado | Usar `/report`, Abrir portal, rebuild frontend+servidor |
| «Portal desactivado» | `enabled=false` | Sistema → Reportes → activar + Guardar |
| Pide PIN pero no acepta | PIN mal guardado / distinto | Guardar de nuevo el PIN (campo «Nuevo PIN») |
| Rate limit / demasiados reportes | Límites IP/MAC o 20/h | Esperar ventana o subir límites (0 = sin tope de críticos) |
| Al crear usuario solo deja 1 letra | Bug de foco en modal (overlay) | Actualizar a build con fix de `useOverlayBehavior`; evitar extensiones de «correo oculto» en ese formulario |
| 401 en APIs de reportes internos | Sin sesión / sin `audit.view` | Login staff; no uses `/report` para PDF ejecutivo |

---

## 6. Referencias técnicas

- Rutas: [URLS.md](URLS.md)
- API pública: `GET /api/public/report-config`, `POST /api/public/tickets`
- Admin portal: APIs bajo `/api/…` de configuración pública de reportes (sesión admin)
- Auditoría de diseño: [AUDITORIA-SISTEMA.md](AUDITORIA-SISTEMA.md) (H5 PIN rate limit, L3 PIN compartido)
