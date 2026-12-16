# MON-RED — Comandos y operación (cheatsheet)

**Arranque en un clic:** [`Iniciar-MON-RED.cmd`](../Iniciar-MON-RED.cmd) · Guía completa: [ARRANQUE-Y-LIMPIEZA.md](ARRANQUE-Y-LIMPIEZA.md).  
**Puerta única:** [`ops.ps1`](../ops.ps1). Índice docs: [README.md](README.md).  
Guía no-dev: [GUIA-INSTALACION.md](GUIA-INSTALACION.md). Manual: [manual-operativo/index.html](manual-operativo/index.html).

Puerto del panel: **8440**. Modelo: **un servidor** + clientes por navegador en la LAN.

> **Windows:** si PowerShell bloquea scripts, usa siempre:
> `powershell -ExecutionPolicy Bypass -File .\ops.ps1 …`
> o los `.cmd` de la raíz (ya llevan Bypass).

### Rutas de data (no mezclar)

| Modo | Data |
|------|------|
| Portable | `dist\data` |
| `cargo run` | `backend\data` |
| Servicio | `C:\ProgramData\MON-RED\data` (pasar `-DataDir`) |

---

## ops.ps1 — subcomandos

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor
powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
powershell -ExecutionPolicy Bypass -File .\ops.ps1 start    # Docker + Postgres + mon-red
powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run      # solo exe portable (sin Docker auto)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 preflight
powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes
powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes
powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes -DataDir "C:\ProgramData\MON-RED\data"
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\ops.ps1 clean-install -ConfirmYes
```

Doble clic: `Iniciar-MON-RED.cmd` · `Detener-MON-RED.cmd` · `Limpiar-caches-MON-RED.cmd`.

**clean-install** (carpeta liviana + sistema de cero): borra `build\`, `node_modules`, `dist\data` y `archive-pre-reset-*` **sin** copiar archive. Conserva exe/toml + codigo. Luego: `ops.ps1 build` → `ops.ps1 run` → setup admin en localhost.

---

## Agente de telemetría (en el PC monitoreado)

Guía completa: [AGENTE-TELEMETRIA.md](AGENTE-TELEMETRIA.md) · visual: [guia-telemetria.html](guia-telemetria.html).

```powershell
# 1) En el panel: equipo → Generar token agente (copia el comando)
# 2) En el PC remoto, con dist\mon-red-agent.exe:
cd C:\Tools
.\mon-red-agent.exe --server http://IP-SERVIDOR:8440 --token mra_… --interval 15
```

El intervalo fino se ajusta en **editar equipo → Intervalo agente**; el agente lo toma en la siguiente telemetría.


Equivalente binario (desde `dist\`):

```powershell
cd dist
.\mon-red.exe
.\mon-red.exe --preflight
.\mon-red.exe --reset-admin   # servidor DETENIDO
```

Informe preflight: `data\preflight-last.json`.

### Servicio Windows 24/7 (opcional)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -Port 8440
```

Respaldo manual:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup-sqlite.ps1
```

---

## Reset A / B / C

| Nivel | Conserva inventario | Qué borra | Entrypoint |
|-------|---------------------|-----------|------------|
| **A — Admin** | Sí | users, sessions, rate limits, permission overrides, duty_shifts | `ops.ps1 reset-admin -ConfirmYes` → `mon-red.exe --reset-admin` |
| **B — Factory** | No | DB, media, backups, **mon-red.key** (archivo previo en `archive-pre-reset-*`) | `ops.ps1 factory-reset -ConfirmYes` **o** panel “Preparar para otra empresa” + rearrancar |
| **C — Disco** | Sí | caches `build\`, targets, backups viejos, media huérfana | `ops.ps1 prune …` |

### Post factory (B) — checklist

1. Editar `organization_name` en `mon-red.toml` si es otra empresa.  
2. `ops.ps1 run` → setup **admin** en `http://127.0.0.1:8440` (solo localhost).  
3. `ops.ps1 preflight` → OK.

### Guardas

- Servidor o servicio MON-RED activo → el reset falla a propósito.  
- No uses sqlite3 a mano: el nivel A va por el binario.  
- Scripts bajo `scripts\` son **INTERNAL**; la puerta documentada es `ops.ps1`.

---

## Mantenimiento de disco

**Guía detallada (qué borrar / qué no):** [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md).  
Índice de toda la documentación: [README.md](README.md).

| Ruta | Contenido | Acción |
|------|-----------|--------|
| `build\` | Cache de compilación Rust | `-BuildArtifacts` |
| `backend\build\` | Target lab (`CARGO_TARGET_DIR`) | Ver LIMPIEZA-DISCO §4 |
| `backend\target\` / `agent\target\` | Restos antiguos | `-BuildArtifacts` |
| `frontend\node_modules\` | Deps de frontend | `-NodeModules` |
| `data\backups\` | Respaldos cifrados PG | `-OldBackups` / `backup.keep_count` |
| `data\media\` | Evidencias tickets | Cuidado; no borrar a ciegas |
| PostgreSQL (Docker/volumen) | **Base viva** | **No** es `prune`; ver [BASE-DE-DATOS.md](BASE-DE-DATOS.md) |

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts
```

Retención en `mon-red.toml`: `raw_retention_days`, `syslog.retention_days`, `backup.keep_count`.

Desde el panel (admin): **Sistema → Instancia → Disco / mantenimiento → Podar ahora** (backups/retención; no borra caches Rust).

---

## Desarrollo local

```powershell
cd backend
$env:CARGO_TARGET_DIR = "..\build\cargo"
cargo run

cd frontend
npm install
npm run dev
```

---

## Base de datos

**Cómo entrar y ver tablas:** [BASE-DE-DATOS.md](BASE-DE-DATOS.md) (sección E–G).  
Motor: **PostgreSQL** (`[database].url`). Lab rápido:

```powershell
docker exec -it monred-pg psql -U monred -d monred
\dt
```

Si el repo pesa ~GB → [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md), no la BD.

## Portal público de tickets (PIN)

Detalle completo: [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md).

1. **Sistema → Reportes**: definir PIN, activar portal, Guardar.  
2. URL a compartir: `http://IP:8440/report` (nunca el menú Reportes/SLA).  
3. Probar con **Abrir portal** o ventana privada. Legacy `/?mode=report` solo redirige.  
3. WhatsApp: [WHATSAPP-WEBJS.md](WHATSAPP-WEBJS.md) · [CHECKLIST-WHATSAPP.md](CHECKLIST-WHATSAPP.md).

```powershell
powershell -ExecutionPolicy Bypass -File .\integrations\whatsapp-webjs\iniciar.ps1
```

---

## Checklist de aceptación (Windows)

1. `ops.ps1 doctor` — sin errores bloqueantes.  
2. `ops.ps1 build` (si aplica) → `ops.ps1 run` → panel 8440.  
3. `ops.ps1 reset-admin -ConfirmYes` → setup UI en localhost; LAN no puede completar setup.  
4. `ops.ps1 factory-reset -ConfirmYes` → sin `mon-red.key` hasta rearranque; editar org; setup.  
5. `-DataDir` de ProgramData no toca `dist\data`.  
6. Con proceso en marcha, reset debe fallar limpio.  
7. Tras compilar: `ops.ps1 prune -BuildArtifacts`.

---

## Panel de control (bandeja)

Icono (click izquierdo) → panel web `/` → `/app/…`. Menú → «Abrir panel de control» (`/control`): migraciones, widget, NOC, autostart, salir. El licenciamiento quedó retirado del producto operativo (ver `docs/LICENCIAS.md`).
