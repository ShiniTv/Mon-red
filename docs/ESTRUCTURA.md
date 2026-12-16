# Estructura del proyecto MON-RED

Mapa de zonas: qué va a Git, qué se genera en local y qué es runtime.  
Índice de docs: [README.md](README.md).

---

## Las zonas que importan

| Zona | Qué es | ¿La tocas a mano? |
|------|--------|-------------------|
| **Código** (`backend/`, `frontend/`, `agent/`, `scripts/`, `docs/`) | Fuente del sistema | Solo al editar |
| **Caches** (`build/`, `backend/build/`, `frontend/node_modules`) | Basura regenerable (GB) | No; borrar con prune |
| **`data/`** | Media, clave AES, backups cifrados | Cuidado; no es la BD SQL |
| **PostgreSQL** | Motor de datos (Docker `monred-pg` o PG nativo) | Entrar con `psql` / GUI |
| **`dist/`** | Portable (exe + toml + data) | Runtime; **no** va a Git |

### Flujo lab típico

```text
Código → npm run build (frontend) → cargo build --release
      → start-lab.ps1 (Postgres + mon-red)
      → http://127.0.0.1:8440
```

Puerta única operativa: [`ops.ps1`](../ops.ps1).

---

## Tabla Git vs local

| Zona | Rutas | ¿En Git? | Notas |
|------|-------|----------|--------|
| Fuente | `backend/src`, `migrations_pg`, `frontend/src`, `docs`, `scripts`, `config.example.toml` | Sí | Versionable |
| Build | `build/`, `backend/build/`, `backend/target/`, `frontend/node_modules`, `frontend/dist` | No | [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md) |
| Runtime data | `data/`, `mon-red.toml`, `*.key` | No | Secretos / vivos |
| Portable | `dist/` | No | Rebuild con scripts de release |
| BD | Volumen Docker / instancia PG | No (externo) | [BASE-DE-DATOS.md](BASE-DE-DATOS.md) |

### Confusiones frecuentes

| Nombre | Realidad |
|--------|----------|
| `frontend/dist` | Salida Vite; se embebe en el binario |
| `dist/` (raíz) | Paquete portable para ejecutar |
| `build/` / `backend/build` | Cache Rust |
| `data/` | Ficheros locales, **no** el datadir de Postgres |
| “SQLite” en textos viejos | Legado; motor actual = **PostgreSQL** |

---

## Qué clonar y desplegar

1. Clona el repo (solo fuente + docs).  
2. Arranca Postgres (`docker-compose.pg.yml` o PG propio).  
3. Copia `config.example.toml` → `mon-red.toml` y ajusta `[database].url`.  
4. Compila frontend + backend release (o usa pipeline/`ops.ps1 build`).  
5. Ejecuta y abre `http://127.0.0.1:8440`.

**No** subas a la nube la carpeta completa con `data\`, `.key` o dumps.

---

## Liberar espacio

Ver guía completa: [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md).

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts
```

---

## Manual operativo (UI)

- [manual-operativo/index.html](manual-operativo/index.html)  
- [manual-operativo/README.md](manual-operativo/README.md)
