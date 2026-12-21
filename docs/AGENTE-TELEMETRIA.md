# Agente de telemetría (CPU / RAM / disco)

Guía corta para instalar y ejecutar `mon-red-agent` en un PC o servidor Windows.  
Guía visual paso a paso: [guia-telemetria.html](guia-telemetria.html).

## Qué hace

Envía CPU, RAM, disco (y servicios opcionales) a MON-RED cada N segundos.  
El intervalo se configura **por equipo** en el panel (editar dispositivo → *Intervalo agente*). El servidor lo confirma en cada respuesta de telemetría; el agente lo aplica en caliente.

## Requisitos

- MON-RED corriendo (panel, p. ej. `http://IP-SERVIDOR:8440`)
- Archivo: `dist\mon-red-agent.exe` (tras `ops.ps1 build`)
- En el panel: equipo creado → **Telemetría Interna → Generar token agente**
- Firewall: el PC del agente debe alcanzar el puerto **8440** del servidor

## PowerShell en el equipo monitoreado

1. Copia `mon-red-agent.exe` al PC (ej. `C:\Tools\`).
2. En el panel, genera el token y pulsa **Copiar comando**. El texto ya trae la carpeta del agente, la IP actual del servidor y el token.
3. Pega el comando en PowerShell y ejecútalo. No hace falta escribir la IP a mano.

Si la IP del servidor cambia, vuelve a copiar el comando: MON-RED detecta la IP de nuevo.

Si el agente corre en **otro** PC, copia también `mon-red-agent.exe` a ese equipo y ajusta solo la ruta de la carpeta. La IP del servidor ya viene en el comando.

| Parámetro | Obligatorio | Descripción |
|-----------|-------------|-------------|
| `--server` | Sí | URL del MON-RED (usa la IP LAN del servidor, no `localhost` si es otro PC) |
| `--token` | Sí | Bearer `mra_…` del panel |
| `--interval` | No | Segundos iniciales (10–600). Luego manda el valor del equipo en el panel |
| `--services` | No | Lista CSV de servicios Windows a vigilar, ej. `MSSQLSERVER,Spooler` |

Variables de entorno equivalentes: `MON_RED_SERVER`, `MON_RED_TOKEN`, `MON_RED_INTERVAL`, `MON_RED_SERVICES`.

### Ejemplo servidor crítico (~15 s)

```powershell
.\mon-red-agent.exe --server http://10.10.1.10:8440 --token mra_… --interval 15
```

### Ejemplo estación (~30 s)

```powershell
.\mon-red-agent.exe --server http://10.10.1.10:8440 --token mra_… --interval 30
```

Deja la ventana abierta (o crea una tarea programada / servicio). Deberías ver líneas de telemetría OK; en el drawer del equipo aparecen CPU / RAM / disco.

## Intervalo y umbrales en el panel

1. **Editar equipo** → *Intervalo agente (seg)* (10–600; servers suelen 15).
2. **Ajustes → Umbrales / SLA** → umbrales globales de CPU/RAM/disco (avisos e incidentes).
3. Tras cambiar el intervalo en el panel, el agente lo toma en el **siguiente** envío (no hace falta reinstalar).

Mínimo global del servidor: `[agent] telemetry_min_interval_ms` en `mon-red.toml` (por defecto 5000 ms).

## Problemas frecuentes

| Síntoma | Qué revisar |
|---------|-------------|
| No hay gráficas | Token, IP de `--server`, firewall 8440 |
| `HTTP 401/403` | Token rotado o caducado → regenerar en el panel |
| Agente muy lento / rechazos | Intervalo &lt; mínimo del servidor; sube a ≥ 10 s |
| Solo en el servidor MON-RED | En el PC remoto no uses `127.0.0.1`; usa la IP LAN |

## Relacionado

- [guia-telemetria.html](guia-telemetria.html) — recorrido visual
- [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) — `ops.ps1` / build
- [AUDITORIA-SISTEMA.md](AUDITORIA-SISTEMA.md) — API `/api/agent/telemetry`
