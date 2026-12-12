# Estructura del proyecto MON-RED

Mapa de zonas: qué va a Git, qué se genera en local y qué es runtime.

## Las 3 carpetas que importan

| Carpeta | ¿Qué es? | ¿La tocas a mano? |
|---------|----------|-------------------|
| **Código** (`backend/`, `frontend/`, `agent/`, `scripts/`, `docs/`) | Fuente del sistema | Solo al editar código |
| **`build/`** | Basura/cache de compilación (varios GB) | No. Se regenera; se puede borrar |
| **`dist/`** | Sistema listo para usar (`.exe` + config + datos) | Aquí ejecutas y pruebas |

### Flujo diario (desarrollador)

```text
Hice cambios en el código
        ↓
powershell -ExecutionPolicy Bypass -File .\compilar.ps1
        ↓
powershell -ExecutionPolicy Bypass -File .\probar.ps1
        ↓
Abro http://127.0.0.1:8440 y pruebo
```

## Zonas detalladas

| Zona | Rutas | ¿En Git? | Notas |
|------|-------|----------|--------|
| **Fuente** | `backend/src`, `backend/migrations`, `frontend/src`, `agent/src`, `scripts`, `docs`, `config.example.toml`, `README.md`, `compilar.ps1`, `probar.ps1` | Sí | El sistema versionable |
| **Build** | `build/` (cargo), `frontend/node_modules`, `frontend/dist` | No | Regenerable; no es el sistema |
| **Runtime portable** | `dist/` (`mon-red.exe`, `mon-red.toml`, `data/`) | No | Datos vivos + secretos |
| **Herramientas locales** | `.tools/` (sqlite3, etc.) | No | Solo para scripts de mantenimiento |

### `frontend/dist` ≠ `dist/` ≠ `build/`

- `frontend/dist` — salida intermedia de Vite; el backend la embebe en el binario. Temporal.
- `build/` — cache de Rust (`cargo`). Pesada; borrar con `prune-disk -BuildArtifacts`.
- `dist/` (raíz) — **el sistema portable**: ejecutables + config + SQLite. Es lo que corres en producción.

## Qué clonar y qué no copiar

1. Clona el repo (solo fuente).
2. Compila: `.\compilar.ps1`.
3. Ejecuta: `.\probar.ps1` (o `cd dist; .\mon-red.exe`) → `http://127.0.0.1:8440`.

**No** subas ni copies a la nube/USB la carpeta completa del proyecto con `dist\data` (incluye `mon-red.db` y `mon-red.key`). Para desplegar en un servidor, copia solo el contenido necesario de `dist\` (exes + toml) y genera datos nuevos, o usa el flujo de servicio Windows.

## Liberar espacio de compilación

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Eso borra `build\`, restos viejos `backend\target` / `agent\target`, etc. **No** borra `dist\mon-red.exe` ni la base de datos.

Ver también [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) (incluye disco / `ops.ps1 prune`). Stub histórico: [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md).

## Manual operativo

Tras editar fuentes del manual, regenera el HTML:

```powershell
cd docs\manual-operativo
node build-interactive.js
```

## Desarrollo local (sin empaquetar)

- Backend: `cd backend; cargo run` → datos en `backend\data` (ignorado por Git).  
  Nota: sin `compilar.ps1`, cargo puede crear `backend\target` local; el flujo oficial unificado usa `build\`.
- Frontend: `cd frontend; npm run dev` → proxy a `:8440`.
- Portable: `dist\data` es independiente de `backend\data`.
