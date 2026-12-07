# MON-RED — Comandos y operación (cheatsheet)

Referencia rápida para arrancar, compilar, liberar espacio, resetear y usar reportes públicos.  
Guía paso a paso para no-desarrolladores: [GUIA-INSTALACION.md](GUIA-INSTALACION.md).  
Detalle de disco: [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md).

Puerto del panel: **8440**. Modelo: **un servidor** + clientes por navegador en la LAN.

---

## Arranque portable (producción)

```powershell
cd dist
.\mon-red.exe
```

- Local: `http://127.0.0.1:8440`
- LAN: `http://IP-DEL-SERVIDOR:8440`
- Panel de control (tray / utilidad): `http://127.0.0.1:8440/?mode=control`
- Widget de red: `http://127.0.0.1:8440/?mode=widget`
- Reportes públicos (si están en Ajustes): `http://IP-DEL-SERVIDOR:8440/?mode=report`

### Preflight (migraciones / salud de esquema)

```powershell
cd dist
.\mon-red.exe --preflight
```

Informe: `dist\data\preflight-last.json`.

### Servicio Windows 24/7 (opcional)

```powershell
.\scripts\install-windows-service.ps1 -Port 8440
```

Desinstalar: `.\scripts\uninstall-service.ps1` (ver script).

### Respaldo manual SQLite

```powershell
.\scripts\backup-sqlite.ps1
```

---

## Desarrollo local

Terminal 1 — backend:

```powershell
cd backend
cargo run
```

Terminal 2 — frontend (proxy `/api` → `:8440`):

```powershell
cd frontend
npm run dev
```

Bases distintas: `backend\data` (dev) ≠ `dist\data` (portable).

---

## Compilación release

```powershell
.\scripts\build-release.ps1
```

Genera:

- `dist\mon-red.exe`
- `dist\mon-red-agent.exe`
- `dist\mon-red.toml` (solo si no existía)

Requisitos: Rust (cargo), Node.js/npm, toolchain Windows para enlazar.

---

## Liberar espacio / poda de peso muerto

### Script recomendado

```powershell
# Solo ver qué se liberaría
.\scripts\prune-disk.ps1 -WhatIf

# Cachés de compilación Rust (suele ser lo más pesado)
.\scripts\prune-disk.ps1 -BuildArtifacts

# También node_modules del frontend
.\scripts\prune-disk.ps1 -BuildArtifacts -NodeModules

# Respaldos viejos (auto + manual) en dist\data
.\scripts\prune-disk.ps1 -OldBackups

# Media huérfana + backups + artefactos
.\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Equivalente manual de artefactos:

```powershell
cd backend; cargo clean; cd ..
cd agent; cargo clean; cd ..
```

En el panel (admin): **Sistema → Disco / mantenimiento** — ver uso y ejecutar retención / poda de backups manuales.

---

## Reset de acceso vs otra empresa

| Acción | Conserva datos operativos | Uso |
|--------|---------------------------|-----|
| `reset-admin-setup.ps1` | Sí (inventario, tickets, etc.) | Olvidaste el admin |
| `factory-reset.ps1` | No (wipe completo de `data`) | Llevar el sistema a **otra empresa / otra red** |

### Solo recrear administrador

Con `mon-red.exe` **detenido**:

```powershell
.\scripts\reset-admin-setup.ps1
cd dist
.\mon-red.exe
```

Abre `http://127.0.0.1:8440` y crea el admin de nuevo.

### Factory reset (otra empresa) — 2A

Con el servidor **detenido**:

```powershell
.\scripts\factory-reset.ps1 -ConfirmYes
cd dist
.\mon-red.exe
```

1. Copia `dist\data` → `archive-pre-reset-YYYYMMDD`
2. Borra DB, media, backups (deja el archivo)
3. Al arrancar aparece el **asistente de setup** (organización + admin)

Desde la app (solo desde el propio servidor / loopback): **Sistema → Preparar para otra empresa** escribe un flag, respalda y apaga; luego ejecuta el script con el proceso parado (o el arranque detecta el flag).

---

## Reportes públicos (PIN) — 1A

1. Admin → **Sistema** → **Reportes públicos**: activar + definir PIN.
2. Comparte: `http://IP-DEL-SERVIDOR:8440/?mode=report`
3. El personal ingresa el PIN y crea el ticket **sin cuenta de usuario**.
4. Queda registro de IP, navegador, nombre/PC indicado y, si hay match en inventario por IP, hostname/MAC del equipo monitoreado.

> El navegador **no** puede leer la MAC real del cliente; el cruce con inventario es la fuente de MAC cuando existe.

Cuentas `reporter` siguen disponibles para quien necesite historial de “mis tickets”.

---

## Panel de control (bandeja)

Clic en el icono de la bandeja → `/?mode=control`:

- Abrir panel web / widget / NOC
- Verificar migraciones
- Autostart con Windows
- Detener y salir

---

## Checklist rápido post-instalación

1. `.\mon-red.exe --preflight` → OK  
2. Crear admin (setup)  
3. Crear técnicos; opcional reporters  
4. Activar reportes públicos + PIN si aplica  
5. Tras compilar: `.\scripts\prune-disk.ps1 -BuildArtifacts`  
6. Configurar `[backup]` en `mon-red.toml` (`keep_count`)
