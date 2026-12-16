# Limpieza de disco y archivos basura

Guía paso a paso para liberar espacio **sin romper** el sistema ni la base de datos.

Índice general: [README.md](README.md). Comandos cortos: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).

---

## 1. Idea clave

| Pesado (basura regenerable) | Ligero / crítico (no borrar a ciegas) |
|-----------------------------|--------------------------------------|
| Caches Rust (`build\`, `backend\build\`, `backend\target`) | PostgreSQL (volumen Docker / servidor PG) |
| `frontend\node_modules`, `frontend\dist` | `data\mon-red.key` |
| Logs temporales | `data\backups\*.enc` (si quieres restore) |
| | `mon-red.toml` (config local) |

Si el proyecto pesa **~10–12 GB**, en la práctica casi siempre son **caches de compilación**, no la base.

---

## 2. Medir qué pesa (antes de borrar)

Desde PowerShell en la **raíz** del repo (`MON-RED`):

```powershell
Get-ChildItem -Directory | ForEach-Object {
  $sum = (Get-ChildItem $_.FullName -Recurse -File -ErrorAction SilentlyContinue |
    Measure-Object Length -Sum).Sum
  [PSCustomObject]@{
    Carpeta = $_.Name
    GB = [math]::Round(($sum / 1GB), 2)
  }
} | Sort-Object GB -Descending | Format-Table -AutoSize
```

Interpretación típica:

- `build` / `backend` grandes → cache Cargo  
- `data` ~0–unos MB → normal en lab limpio  
- Postgres **no** aparece aquí: vive en el volumen Docker `monred_pg_data`

---

## 3. Limpieza oficial (recomendada)

Puerta única: **`ops.ps1 prune`**.

### 3.1 Simular (no borra nada)

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
```

### 3.2 Liberar caches de compilación (lo que más pesa)

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts
```

**Qué borra:**

| Ruta | Efecto |
|------|--------|
| `build\` | Cache Cargo unificada |
| `backend\target\` | Target legado |
| `agent\target\` | Target agent (si existe) |
| `frontend\dist\` | Build Vite intermedio |

**Qué NO borra:** Postgres, `data\`, `mon-red.toml`, código fuente, `backend\build\cargo\release\` (el script histórico no siempre limpia `backend\build`; ver §4).

### 3.3 Otras opciones

```powershell
# Dependencias npm (luego: cd frontend; npm install)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -NodeModules

# Respaldos viejos en data (deja los N más recientes)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -OldBackups

# Media huérfana (legado SQLite; en Postgres preferir UI/API)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -OrphanMedia
```

Combinar flags es válido: `-BuildArtifacts -OldBackups`.

---

## 4. Cache extra: `backend\build\cargo`

En lab a menudo se usa:

```powershell
$env:CARGO_TARGET_DIR = "…\backend\build\cargo"
```

Esa carpeta **también** puede pesar varios GB y a veces **no** la elimina el prune de `build\` raíz.

### 4.1 Borrar solo debug (seguro si el servidor usa `release`)

Con el servidor **detenido** o sabiendo que el `.exe` en uso es `release`:

```powershell
# Detener mon-red si hace falta
Get-Process mon-red-server -ErrorAction SilentlyContinue | Stop-Process -Force

Remove-Item -Recurse -Force .\backend\build\cargo\debug -ErrorAction SilentlyContinue
```

### 4.2 Borrar todo el target lab (hay que recompilar después)

```powershell
Get-Process mon-red-server -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item -Recurse -Force .\backend\build -ErrorAction SilentlyContinue
```

Luego:

```powershell
cd frontend
npm run build
cd ..\backend
$env:CARGO_TARGET_DIR = "$PWD\build\cargo"
cargo build -p mon-red-server --release
powershell -ExecutionPolicy Bypass -File ..\scripts\start-lab.ps1
```

---

## 5. Qué NUNCA borrar “para limpiar”

| Elemento | Por qué |
|----------|---------|
| Volumen Docker `monred_pg_data` | Ahí está **toda** la BD |
| `data\mon-red.key` | Sin ella no descifras backups |
| `mon-red.toml` | URL Postgres, puerto, org |
| `data\backups\` recientes | Recuperación ante fallo |
| Código en `backend\src`, `frontend\src`, `docs\` | Es el producto |

Borrar el volumen Docker = **factory reset de la base** (usuarios, equipos, tickets). Solo a propósito.

```powershell
# PELIGROSO — solo si quieres BD vacía de lab
docker compose -f docker-compose.pg.yml down -v
```

---

## 6. Desde el panel (admin)

**Sistema → Instancia → Disco / mantenimiento → Podar ahora** (si está disponible en tu build): poda respaldos/retención según política.  
Las caches Rust **no** se borran desde el navegador: usa `ops.ps1 prune`.

---

## 7. Checklist post-limpieza

- [ ] `docker ps` → `monred-pg` healthy (si usas lab)  
- [ ] Panel abre en `http://127.0.0.1:8440`  
- [ ] Login OK  
- [ ] Si borraste `frontend\dist` / `backend\build`, recompilaste antes de depender del exe  
- [ ] Mediste de nuevo el tamaño (§2)

---

## 8. Relación con otros docs

- Estructura de carpetas: [ESTRUCTURA.md](ESTRUCTURA.md)  
- Base de datos (no confundir con `data/`): [BASE-DE-DATOS.md](BASE-DE-DATOS.md)  
- Reset admin / factory: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md)
