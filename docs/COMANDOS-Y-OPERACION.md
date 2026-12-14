# MON-RED — Comandos y operación (cheatsheet)

**Puerta única:** [`ops.ps1`](../ops.ps1) en la raíz del repo.  
Guía no-dev: [GUIA-INSTALACION.md](GUIA-INSTALACION.md). Manual de uso: [manual-operativo/index.html](manual-operativo/index.html).

Puerto del panel: **8440**. Modelo: **un servidor** + clientes por navegador en la LAN (o Tailscale/VPN: [ACCESO-REMOTO.md](ACCESO-REMOTO.md)).

> **Windows:** si PowerShell bloquea scripts, usa siempre:
> `powershell -ExecutionPolicy Bypass -File .\ops.ps1 …`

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
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
powershell -ExecutionPolicy Bypass -File .\ops.ps1 preflight
powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes
powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes
powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes -DataDir "C:\ProgramData\MON-RED\data"
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access -OpenFirewall
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access -FixBind
powershell -ExecutionPolicy Bypass -File .\ops.ps1 clean-install -ConfirmYes
```

**clean-install** (carpeta liviana + sistema de cero): borra `build\`, `node_modules`, `dist\data` y `archive-pre-reset-*` **sin** copiar archive (no duplica disco). Conserva `dist\mon-red.exe` + `mon-red.toml` + código. Luego: `ops.ps1 build` → `ops.ps1 run` → setup admin en localhost.

Acceso fuera de la LAN (Tailscale/VPN): [ACCESO-REMOTO.md](ACCESO-REMOTO.md).

> **Postgres:** el backend actual es SQLite. Migración a PostgreSQL queda para una fase posterior si el volumen lo exige.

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

## Mantenimiento de disco (antes MANTENIMIENTO-DISCO)

| Ruta | Contenido | Acción |
|------|-----------|--------|
| `build\` | Cache de compilación Rust | `-BuildArtifacts` |
| `backend\target\` / `agent\target\` | Restos antiguos | `-BuildArtifacts` |
| `frontend\node_modules\` | Deps de frontend | `-NodeModules` |
| `dist\data\backups\` | Respaldos automáticos | `-OldBackups` / `backup.keep_count` en toml |
| `dist\data\backups-manual\` | Copias de reset-admin | `-OldBackups` |
| `dist\data\media\` | Evidencias | `-OrphanMedia` |
| `dist\data\mon-red.db` | Base viva | **No borrar**; usa backup o factory |

Retención en `mon-red.toml`: `raw_retention_days`, `syslog.retention_days`, `backup.keep_count`.

Desde el panel (admin): **Sistema → Instancia → Disco / mantenimiento → Podar ahora**.

Dev tip: `$env:CARGO_TARGET_DIR = "..\build\cargo"` al hacer `cargo run` evita recrear `backend\target`.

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

## Reportes públicos (PIN)

1. **Sistema → Instancia → Reportes públicos**: PIN + activar.  
2. URL: `http://IP:8440/?mode=report`.  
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

Icono → `/?mode=control`: panel, migraciones, widget, NOC, autostart, salir.
