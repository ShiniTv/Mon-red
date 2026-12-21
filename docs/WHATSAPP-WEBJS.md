# WhatsApp con whatsapp-web.js + MON-RED

Puente oficial de MON-RED para WhatsApp, basado en [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js).  
Solo necesitas **Node.js** y escanear un QR.

```text
MON-RED  →  http://127.0.0.1:3001/...  →  whatsapp-web.js  →  WhatsApp
```

> Nota: usa la sesión de WhatsApp Web (ToS de Meta). Pensado para **LAN / uso interno**. El celular debe poder vincular dispositivos.

---

## 1. Arrancar el puente

MON-RED arranca el puente solo al iniciar el sistema. No hace falta dejar una ventana abierta.

Si hay que vincular el teléfono la primera vez:

```powershell
cd C:\Users\USUARIO\Documents\MON-RED
powershell -ExecutionPolicy Bypass -File .\integrations\whatsapp-webjs\iniciar.ps1
```

- Primera vez instala `npm` (Chromium/Puppeteer puede tardar).
- Si pide QR, en el móvil: WhatsApp → **Dispositivos vinculados** → escanear.
- El registro queda en `integrations\whatsapp-webjs\bridge.log`.

API Key: `integrations\whatsapp-webjs\.env` → `AUTHENTICATION_API_KEY`

Detener:

```powershell
powershell -ExecutionPolicy Bypass -File .\integrations\whatsapp-webjs\detener.ps1
```

---

## 2. Canal en MON-RED

**Incidentes → Canales → Nuevo canal → WhatsApp:**

Con el puente en marcha, MON-RED rellena la URL y la clave local, y muestra la lista de grupos. Elige el grupo y guarda. Un canal por grupo.

Si el puente no está listo, arráncalo, escanea el QR y pulsa **Actualizar grupos**.

**Probar** con un solo mensaje. La política de envío vive en el menú **Notificaciones** (P1–P4).

Si `127.0.0.1` fallara por firewall, usa la IP LAN: `http://10.10.1.220:3001/message/sendText/monred`.

### Política anti-abuso (proteger el número)

WhatsApp es **canal de acción**, no espejo de todos los eventos:

- Por defecto **solo P1** (crítico de negocio) está activo; P2–P4 se encienden a mano.
- Cooldown `renotify_interval_min` por política (no reavisa el mismo incidente).
- Tickets (P4): solo creación; cambios internos solo high/critical (cuando P4 esté ON).
- Puente: `SEND_GAP_MS` (default 4s) y tope `RATE_LIMIT_MAX` por destino.
- No hagas pruebas en ráfaga contra el grupo real.

Detalle operativo: [CHECKLIST-WHATSAPP.md](CHECKLIST-WHATSAPP.md).

---

## 3. Grupo

Con el puente listo, el formulario de canal lista los grupos de WhatsApp. Elige el grupo por nombre. El ID manual solo hace falta si el grupo no aparece.

---

## 4. Problemas frecuentes

| Síntoma | Qué hacer |
|---------|-----------|
| QR no aparece | Mira la ventana de `iniciar.ps1`; `HEADLESS=false` en `.env` |
| `ready: false` | Escanea QR; no cierres Chromium; espera “LISTO” |
| Probar canal 401 | Misma API key que `.env` |
| Probar canal 503 | WhatsApp aún no conectado |
| Número no llega | Usa `58…` sin `0` inicial |
| Se desconecta | Vuelve a vincular; borra `.wwebjs_auth` solo si hace falta re-vincular |

---

## 5. Carpeta del proyecto

```text
integrations/whatsapp-webjs/
  server.js
  iniciar.ps1
  detener.ps1
  .env          (secretos, no git)
  .wwebjs_auth/ (sesión WhatsApp, no git)
```
