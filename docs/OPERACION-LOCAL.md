# Operación local de MON-RED (`Documents\Mon-red`)

Guía maestra de esta instalación en `C:\Users\usuario\Documents\Mon-red`. Esta carpeta reúne en un solo lugar todo lo necesario para **ejecutar, desarrollar, instalar y mantener** MON-RED.

---

## 1. Estructura de la carpeta

### Código versionado (Git → `https://github.com/ShiniTv/Mon-red.git`)
- `backend/` — Servidor Rust (Axum + SQLx + `RustEmbed` de `frontend/dist`).
- `backend/migrations_pg/` — Migraciones PostgreSQL (`0001_baseline.sql`, etc.).
- `frontend/` — Interfaz web React + TypeScript + Vite.
- `agent/` — Agente ligero de telemetría (`mon-red-agent`).
- `integrations/` — Integraciones opcionales (ej. WhatsApp).
- `scripts/` — Scripts internos de arranque, BD, desarrollo, empaquetado, servicio Windows y limpieza.
- `docs/` — Documentación segmentada por tema (ver [README.md](README.md)).
- `ops.ps1` — Orquestador único por consola.
- `*.cmd` — Accesos directos de doble clic en la raíz.
- `config.example.toml` y `docker-compose.pg.yml` — Plantillas limpias sin secretos.

### Runtime local (ignorado por Git — **NO borrar**)
- `dist\mon-red.exe` y `dist\mon-red-agent.exe` — Ejecutables compilados.
- `dist\mon-red.toml` — Configuración activa y URL de conexión a PostgreSQL.
- `dist\data.key` — **Clave de cifrado real** (AES-256-GCM) para credenciales y respaldos `.pg.dump.enc`.
- `dist\data\backups\` — Respaldos automáticos cifrados generados por el servidor.
- `dist\data\media\` — Logos (`company\logo.png`, `company\system-logo.png`) y evidencias de tickets (`_tickets\`).
- `dist\data\preflight-last.json` — Resultado del último preflight.

### Respaldos y paquetes (ignorados por Git)
- `backups-manual\` — Respaldos manuales `pg_dump -Fc` (`*.dump`).
- `release-out\` — Paquetes `.zip` portables limpios para instalar en otros equipos.

### Temporales y caches (ignorados por Git — **borrables**)
- `build\` — Cache de compilación Rust (`CARGO_TARGET_DIR = build\cargo`).
- `frontend\dist\`, `frontend\.vite\`, `frontend\tsconfig.tsbuildinfo` — Salida y caches de Vite/TypeScript.
- `frontend\node_modules\` — Dependencias Node (se conservan para desarrollar rápido; borrables con `-NodeModules`).

### Dónde vive la base de datos real
La base de datos **no** vive dentro de esta carpeta. Corre en **PostgreSQL 16 nativo** como servicio de Windows (`postgresql-x64-16`), base `monred`, usuario `monred`, en `127.0.0.1:5432`.

---

## 2. Reglas críticas de preservación

1. **Nunca borres ni sobrescribas `dist\data.key`.** Sin esa clave no se pueden descifrar las credenciales guardadas ni los respaldos automáticos `.pg.dump.enc`.
2. **Haz respaldo antes de cambios grandes:** ejecuta `Respaldar-BD-MON-RED.cmd` (o `.\ops.ps1 db-backup`).
3. **No subas a Git** `dist\`, `backups-manual\`, `release-out\`, `mon-red.toml` ni `*.key` (ya están en `.gitignore`).
4. **No ejecutes `mon-red.exe` ni `cargo run` desde la raíz o `backend\`** sin fijar el directorio de trabajo en `dist\`, porque crearías una `data.key` y una carpeta `data\` vacías en otro lugar. Usa siempre `Iniciar-MON-RED.cmd`, `ops.ps1 start` o `ops.ps1 dev`.
5. **Arranca solo desde `Documents\Mon-red`.** El acceso directo del escritorio y los `.cmd` de esta carpeta son la entrada unica. No uses copias antiguas ni abras `127.0.0.1` si el arranque aviso que localhost esta ocupado.

---

## 3. Ejecutar y usar (doble clic y consola)

| Acción | Doble clic (raíz) | Consola (`ops.ps1`) |
|--------|-------------------|---------------------|
| Arrancar sistema | `Iniciar-MON-RED.cmd` | `.\ops.ps1 start` |
| Detener sistema | `Detener-MON-RED.cmd` | `.\ops.ps1 stop` |
| Diagnóstico rápido | — | `.\ops.ps1 doctor` |
| Verificar BD y migraciones | `Verificar-BD-MON-RED.cmd` | `.\ops.ps1 db-check` |
| Respaldo manual BD | `Respaldar-BD-MON-RED.cmd` | `.\ops.ps1 db-backup` |
| Modo desarrollo | `Modo-Dev-MON-RED.cmd` | `.\ops.ps1 dev` |
| Compilar release | `Compilar-MON-RED.cmd` | `.\ops.ps1 build` |
| Empaquetar instalador ZIP | `Empaquetar-Instalador-MON-RED.cmd` | `.\ops.ps1 package` |
| Limpiar caches/backups viejos | `Limpiar-caches-MON-RED.cmd` | `.\ops.ps1 prune -BuildArtifacts -OldBackups` |

Panel web local: `http://127.0.0.1:8440` (en la LAN: `http://IP-DEL-SERVIDOR:8440`).

Si `127.0.0.1:8440` muestra una version antigua (“Mi Empresa”, sin logos), Cursor u otro programa esta ocupando **localhost**. El servidor real sigue en la IP LAN. `Iniciar-MON-RED.cmd` detecta ese choque y abre la URL correcta. Para liberar localhost: en Cursor, **Terminal → Ports**, clic derecho en `8440` y `5173` → **Stop Forwarding Port**.

---

## 4. Desarrollar y compilar

- **Modo desarrollo (hot reload):** doble clic en `Modo-Dev-MON-RED.cmd` o `.\ops.ps1 dev` (usa `-StopExisting` si `mon-red.exe` está corriendo, o `-NoBackend` / `-NoFrontend` para lanzar solo uno).
  - Verifica que PostgreSQL 16 esté activo.
  - Instala `frontend\node_modules` solo si falta.
  - Genera `frontend\dist` si está vacío (requerido por `RustEmbed` al compilar el backend).
  - Ejecuta `cargo run --manifest-path backend\Cargo.toml` con `WorkingDirectory = dist\` y `CARGO_TARGET_DIR = build\cargo`.
  - Ejecuta `npm run dev` en `frontend\`.
- **Compilar a `dist\`:** detén el servidor (`Detener-MON-RED.cmd`) y ejecuta `Compilar-MON-RED.cmd` o `.\ops.ps1 build`. No sobrescribe `dist\mon-red.toml`, `dist\data.key` ni `dist\data\`.
- **Flujo Git:** esta carpeta apunta directamente a `origin` (`https://github.com/ShiniTv/Mon-red.git`, rama `main`). Revisa siempre `git status` antes de hacer commit.

---

## 5. Instalar y desplegar

### En este equipo como servicio Windows 24/7
Ejecuta PowerShell como Administrador en esta carpeta:
```powershell
.\scripts\install-windows-service.ps1 -Port 8440
```
Para desinstalar: `.\scripts\uninstall-service.ps1`.

### En otro equipo (paquete portable limpio)
1. Si hiciste cambios, compila primero: `.\ops.ps1 build`.
2. Genera el paquete limpio: doble clic en `Empaquetar-Instalador-MON-RED.cmd` o `.\ops.ps1 package`.
3. Se creará `release-out\mon-red-portable-YYYYMMDD-HHMMSS.zip` con `mon-red.exe`, `mon-red-agent.exe`, `config.example.toml`, `docker-compose.pg.yml`, scripts de servicio Windows, guías y `README-INSTALACION.txt`. **Nunca** incluye `data.key`, `mon-red.toml` ni `data\` de este equipo.
4. En el equipo destino, sigue `README-INSTALACION.txt` (y [GUIA-INSTALACION.md](GUIA-INSTALACION.md) / [DESPLIEGUE-NATIVO-VS-DOCKER.md](DESPLIEGUE-NATIVO-VS-DOCKER.md)).

---

## 6. Base de datos, migraciones y restauración

- **Verificar estado y migraciones:** `.\ops.ps1 db-check` (o `Verificar-BD-MON-RED.cmd`). Comprueba servicio `postgresql-x64-16`, puerto `5432`, conteo de tablas clave, que todas las migraciones de `backend\migrations_pg\` estén aplicadas en `_sqlx_migrations`, y que no existan columnas `integer`/`smallint`/`numeric` en `public`.
- **Respaldo manual:** `.\ops.ps1 db-backup` (guarda un `.dump` en formato custom `pg_dump -Fc` dentro de `backups-manual\`).
- **Restaurar un `.dump` manual:**
  1. Detén MON-RED (`Detener-MON-RED.cmd`).
  2. Ejecuta (reemplazando el archivo y la contraseña):
     ```powershell
     $env:PGPASSWORD = "<contrasena>"
     & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U monred -d monred --clean --if-exists ".\backups-manual\ARCHIVO.dump"
     Remove-Item Env:PGPASSWORD
     ```
  3. Verifica con `.\ops.ps1 db-check` y arranca con `Iniciar-MON-RED.cmd`.
- **Nota de seguridad:** antes de exponer este servidor en producción, cambia la contraseña por defecto `monred_lab_change_me` tanto en PostgreSQL (`ALTER USER monred WITH PASSWORD '...';`) como en `[database].url` dentro de `dist\mon-red.toml`.

Más detalles en [BASE-DE-DATOS.md](BASE-DE-DATOS.md) y [DR-RUNBOOK.md](DR-RUNBOOK.md).

---

## 7. Limpieza y eliminación del respaldo anterior

- **Simular limpieza (recomendado antes de borrar):**
  ```powershell
  .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
  ```
- **Limpiar caches de compilación y backups antiguos:** doble clic en `Limpiar-caches-MON-RED.cmd` o `.\ops.ps1 prune -BuildArtifacts -OldBackups`.
  - Conserva `dist\mon-red.exe`, `dist\mon-red.toml`, `dist\data.key`, `dist\data\media\` (incluyendo `company\`), `release-out\` y `frontend\node_modules\`.
  - Para liberar también `frontend\node_modules\`, añade `-NodeModules`.
  - `-OrphanMedia` consulta `service_media` en PostgreSQL y **protege automáticamente `company\`** (logos). Si PostgreSQL no responde, no borra nada.
- **Carpeta anterior de Antigravity:** `C:\Users\usuario\.gemini\antigravity\scratch\Mon-red` queda solo como respaldo. Su `Iniciar-MON-RED.cmd` redirige a `Documents\Mon-red`. Cuando confirmes que ya no la necesitas, puedes eliminarla con:
  ```powershell
  Remove-Item -LiteralPath "C:\Users\usuario\.gemini\antigravity\scratch\Mon-red" -Recurse -Force
  ```
