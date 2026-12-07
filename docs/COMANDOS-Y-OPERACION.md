# MON-RED — Comandos y operación (cheatsheet)

Referencia rápida para arrancar, compilar, liberar espacio, resetear y usar reportes públicos.  
Guía paso a paso para no-desarrolladores: [GUIA-INSTALACION.md](GUIA-INSTALACION.md).  
Detalle de disco: [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md).  
Manual de uso: [manual-operativo/index.html](manual-operativo/index.html).

Puerto del panel: **8440**. Modelo: **un servidor** + clientes por navegador en la LAN.

> **Importante (Windows):** si al ejecutar un `.ps1` aparece *“la ejecución de scripts está deshabilitada”*, usa siempre la forma con **Bypass** (ver sección [Política de ejecución](#política-de-ejecución-powershell)).

---

## Política de ejecución PowerShell

En muchas PCs Windows los scripts están bloqueados. **No** hace falta cambiar la política del sistema de forma permanente. Prefija así:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\NOMBRE.ps1 [argumentos]
```

Ejemplos reales más abajo. Aplica en la PC de desarrollo y en el servidor donde esté instalado MON-RED (si tienes la carpeta `scripts`).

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
- Reportes públicos (si activos en Ajustes): `http://IP-DEL-SERVIDOR:8440/?mode=report`

### Preflight (migraciones / salud de esquema)

```powershell
cd dist
.\mon-red.exe --preflight
```

Informe: `dist\data\preflight-last.json`.

### Servicio Windows 24/7 (opcional)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -Port 8440
```

### Respaldo manual SQLite

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup-sqlite.ps1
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
cd C:\Users\USUARIO\Documents\MON-RED
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

(Ajusta la ruta `cd` a la carpeta real del proyecto en esa PC.)

Genera:

- `dist\mon-red.exe`
- `dist\mon-red-agent.exe`
- `dist\mon-red.toml` (solo si no existía)

Requisitos: Rust (cargo), Node.js/npm, toolchain Windows para enlazar.

---

## Liberar espacio / poda de peso muerto

### Qué limpia (y qué no)

| Flag | Qué hace | ¿Borra la BD / el .exe? |
|------|----------|-------------------------|
| `-BuildArtifacts` | `cargo clean` en `backend` y `agent` (suelen ser cientos de MB / varios GB) | No |
| `-NodeModules` | Borra `frontend\node_modules` | No |
| `-OldBackups` | Deja N backups recientes en `data\backups` y `backups-manual` | No |
| `-OrphanMedia` | Quita archivos en `data\media` sin fila en DB (pide `sqlite3`) | No |
| `-WhatIf` | Solo muestra tamaños; **no borra** | — |

**No borra** `mon-red.exe`, `mon-red.toml` ni `data\mon-red.db`.

### PC de desarrollo (carpeta del proyecto completa)

Sustituye la ruta si tu carpeta es otra:

```powershell
cd C:\Users\USUARIO\Documents\MON-RED

# 1) Simular (recomendado primero)
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia

# 2) Aplicar limpieza
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Con `node_modules` también:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -NodeModules -OldBackups -OrphanMedia
```

### PC servidor (solo instalación / `dist`)

Si en esa máquina tienes el repo con `scripts\` y `dist\`:

```powershell
cd RUTA\A\MON-RED
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -OldBackups
```

Si solo tienes `dist\` y creció mucho por backups, puedes borrar a mano archivos viejos en `dist\data\backups` y `dist\data\backups-manual` **dejando los más recientes**, o usar en el panel: **Sistema → Disco / mantenimiento → Podar ahora**.

### Desde el panel web (admin)

**Sistema → Instancia → Disco / mantenimiento**

- Ver tamaño de BD, backups y media  
- Botón **Podar ahora** (retención + backups)  
- **Preparar para otra empresa** (factory reset; solo desde localhost)

### Problemas frecuentes al limpiar

| Mensaje | Qué significa | Qué hacer |
|---------|---------------|-----------|
| *ejecución de scripts está deshabilitada* | ExecutionPolicy | Usar `powershell -ExecutionPolicy Bypass -File ...` |
| *`$Label:` / ParserError* | Script antiguo | Actualiza `scripts\prune-disk.ps1` desde el repo |
| *NativeCommandError* en `cargo clean` | PowerShell confunde stderr de cargo con error | Usa el `prune-disk.ps1` actualizado; o vuelve a ejecutar el mismo comando (a veces el backend ya quedó limpio y falta el agent) |
| *OrphanMedia omitido / sqlite3* | No hay `sqlite3` en PATH | Omite `-OrphanMedia` o coloca `.tools\sqlite3.exe` |

---

## Reset de acceso vs otra empresa

| Acción | Conserva datos operativos | Uso |
|--------|---------------------------|-----|
| `reset-admin-setup.ps1` | Sí (inventario, tickets, etc.) | Olvidaste el admin |
| `factory-reset.ps1` | No (wipe completo de `data`) | Llevar el sistema a **otra empresa / otra red** |

### Solo recrear administrador

Con `mon-red.exe` **detenido**:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\reset-admin-setup.ps1
cd dist
.\mon-red.exe
```

### Factory reset (otra empresa)

Con el servidor **detenido**:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\factory-reset.ps1 -ConfirmYes
cd dist
.\mon-red.exe
```

1. Copia `data` → `archive-pre-reset-YYYYMMDD`  
2. Borra DB, media, backups (deja el archivo)  
3. Al arrancar: asistente de setup (organización + admin)

---

## Reportes públicos (PIN)

1. Admin → **Sistema** → **Reportes públicos**: activar + definir PIN.  
2. Comparte: `http://IP-DEL-SERVIDOR:8440/?mode=report`  
3. El personal ingresa el PIN y crea el ticket **sin cuenta**.  
4. Queda IP, User-Agent, PC indicado y match de inventario (MAC si hay equipo con esa IP).

---

## Panel de control (bandeja)

Clic en el icono → `/?mode=control`: panel web, migraciones, widget, NOC, autostart, salir.

---

## Checklist post-instalación / post-compilación

1. `cd dist` → `.\mon-red.exe --preflight` → OK  
2. Crear admin (setup)  
3. Crear técnicos; opcional reporters / portal PIN  
4. Tras compilar: poda con Bypass + `-BuildArtifacts`  
5. Revisar `[backup] keep_count` en `mon-red.toml`
