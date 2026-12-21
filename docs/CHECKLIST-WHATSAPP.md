# Checklist WhatsApp (whatsapp-webjs)

## 1. Arrancar puente

El puente arranca con MON-RED. Si hace falta vincular el teléfono:

```powershell
powershell -ExecutionPolicy Bypass -File .\integrations\whatsapp-webjs\iniciar.ps1
```

La sesión queda guardada. Cerrar la ventana de arranque no detiene el envío.

Anti-abuso del puente (defaults):
- `SEND_GAP_MS=4000` — pausa entre mensajes
- `RATE_LIMIT_MAX=20` / `RATE_LIMIT_WINDOW_MS=600000` — tope por destino

## 2. Canal MON-RED

| Campo | Valor |
|--------|--------|
| URL | `http://127.0.0.1:3001/message/sendText/monred` |
| API Key | `integrations\whatsapp-webjs\.env` |
| Destino | `58…` o `…@g.us` |
| Escalamiento | Nivel 1 |
| Criticidad | Todos (`normal`) |

## 3. Políticas P1–P4 (menú Notificaciones)

Por defecto **solo P1** envía a WhatsApp (protege el número). El resto se activa a mano.

| Nivel | Contenido | Default |
|-------|-----------|---------|
| **P1** | Gateway/servidores critical, saturación grave, UPS batería | **ON** |
| **P2** | Servicios, otras caídas high, recovery | OFF |
| **P3** | Hosts rogue / cambio MAC | OFF |
| **P4** | Tickets y mantenimiento | OFF |

Para volver a recibir tickets en el grupo: **Notificaciones → P4 → activar** (confirma el aviso de volumen).

Marca el router/firewall de Internet como criticidad **critical** para que P1 cubra bien la caída de enlace.

## 4. Probar con cuidado

Un smoke controlado. **No** ráfagas de pruebas: el número puede bloquearse.

Guía: [WHATSAPP-WEBJS.md](WHATSAPP-WEBJS.md)
