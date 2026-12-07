# Estructura del proyecto MON-RED

Mapa de zonas: qué va a Git, qué se genera en local y qué es runtime.

## Zonas

| Zona | Rutas | ¿En Git? | Notas |
|------|-------|----------|--------|
| **Fuente** | `backend/src`, `backend/migrations`, `frontend/src`, `agent/src`, `scripts`, `docs`, `config.example.toml`, `README.md` | Sí | El sistema versionable |
| **Build** | `backend/target`, `agent/target`, `frontend/node_modules`, `frontend/dist` | No | Regenerable |
| **Runtime portable** | `dist/` (`mon-red.exe`, `mon-red.toml`, `data/`) | No | Datos vivos + secretos |
| **Herramientas locales** | `.tools/` (sqlite3, etc.) | No | Solo para scripts de mantenimiento |

### `frontend/dist` ≠ `dist/`

- `frontend/dist` — salida de Vite; el backend la embebe en el binario (`rust-embed`). Se regenera con `npm run build`.
- `dist/` (raíz) — paquete portable de producción: ejecutables + config + base SQLite. Se genera con `.\scripts\build-release.ps1`.

## Qué clonar y qué no copiar

1. Clona el repo (solo fuente).
2. Compila: `.\scripts\build-release.ps1`.
3. Ejecuta desde `dist\`: `.\mon-red.exe` → `http://127.0.0.1:8440`.

**No** subas ni copies a la nube/USB la carpeta completa del proyecto con `dist\data` (incluye `mon-red.db` y `mon-red.key`). Para desplegar en un servidor, copia solo el contenido necesario de `dist\` (exes + toml) y genera datos nuevos, o usa el flujo de servicio Windows.

## Liberar espacio de compilación

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Ver también [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md) y [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).

## Manual operativo

Tras editar fuentes del manual, regenera el HTML:

```powershell
cd docs\manual-operativo
node build-interactive.js
```

## Desarrollo local

- Backend: `cd backend; cargo run` → datos en `backend\data` (ignorado por Git).
- Frontend: `cd frontend; npm run dev` → proxy a `:8440`.
- Portable: `dist\data` es independiente de `backend\data`.
