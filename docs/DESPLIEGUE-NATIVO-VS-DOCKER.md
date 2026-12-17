# Despliegue en Windows: PostgreSQL nativo vs Docker

Guía de referencia para elegir arquitectura e instalar **MON-RED** en futuros equipos servidor.

Relacionado: [GUIA-INSTALACION.md](GUIA-INSTALACION.md) · [ARRANQUE-Y-LIMPIEZA.md](ARRANQUE-Y-LIMPIEZA.md) · [BASE-DE-DATOS.md](BASE-DE-DATOS.md).

---

## 1. Resumen rápido: ¿qué elegir?

| Escenario | Opción recomendada | Por qué |
|-----------|-------------------|---------|
| **Producción en PC servidor Windows (clientes / 24/7)** | **PostgreSQL nativo + carpeta `dist\`** | Menos RAM, sin WSL2/Docker Desktop, arranca como servicio antes de iniciar sesión. |
| **Desarrollo, pruebas rápidas o laboratorio** | **Docker Desktop + `Iniciar-MON-RED.cmd`** | Levanta/destruye una BD limpia en segundos sin instalar Postgres en el sistema. |
| **Servidor Linux** | **Docker Engine o PostgreSQL nativo** | Docker en Linux corre nativo sin capa de VM/WSL2. |

---

## 2. Comparativa técnica (Windows)

| Criterio | PostgreSQL nativo + `dist\` | Docker Desktop (`docker-compose.pg.yml`) |
|----------|----------------------------|------------------------------------------|
| **Consumo de recursos** | Bajo (solo servicio `postgresql-x64-*` + `mon-red.exe`) | Alto (VM WSL2 + Docker Desktop, ~1–2 GB RAM extra) |
| **Requisitos del SO** | Windows 10/11 o Server estándar | Requiere virtualización en BIOS y WSL2 habilitado |
| **Tras corte de luz / reinicio** | El servicio de PostgreSQL arranca **antes** del login de usuario | Docker Desktop suele esperar a que un usuario inicie sesión gráfica |
| **Respaldos (`pg_dump`)** | Usa `pg_dump.exe` nativo desde `PATH` (`C:\Program Files\PostgreSQL\16\bin`) | Usa wrappers en `scripts\pg-bin\` (`docker exec monred-pg`) |
| **Arranque recomendado** | `dist\mon-red.exe`, `ops.ps1 run` o servicio Windows 24/7 | Doble clic en `Iniciar-MON-RED.cmd` o `ops.ps1 start` |

> **Importante:** En instalaciones nativas **no uses** `Iniciar-MON-RED.cmd` ni `ops.ps1 start` sin `-SkipDocker` (exigen Docker Desktop). Además, `scripts\iniciar-sistema.ps1` asigna `MON_RED_PG_BIN` a `scripts\pg-bin\` (wrappers de Docker), por lo que en producción nativa es preferible ejecutar `dist\mon-red.exe` directamente o instalarlo como servicio Windows.

---

## 3. Flujo recomendado para futuras instalaciones (sin recompilar en el cliente)

En los equipos de clientes **no es necesario instalar Git, Node.js, Rust ni Visual Studio Build Tools**. Compilas una sola vez en tu PC de desarrollo y llevas únicamente el paquete portable.

### Paso 1 — Preparar el paquete portable (en tu PC de desarrollo)

1. Actualiza y compila desde la raíz del repositorio:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\compilar.ps1
   ```
2. Copia al equipo destino únicamente estos archivos de `dist\` (nunca copies `dist\data\` ni `mon-red.key` de otro cliente):
   - `mon-red.exe`
   - `mon-red-agent.exe` (si usarás agentes)
   - `config.example.toml` (renómbralo a `mon-red.toml` en el destino)

### Paso 2 — Instalar PostgreSQL nativo (en el PC servidor destino)

1. Instala **PostgreSQL 16** (con instalador oficial EDB o `winget install --id PostgreSQL.PostgreSQL.16 --exact`).
2. Agrega `C:\Program Files\PostgreSQL\16\bin` al `PATH` del sistema/usuario (necesario para que los respaldos automáticos encuentren `pg_dump.exe` y `pg_restore.exe`).
3. Crea el rol y la base de datos `monred` con una contraseña segura de producción:
   ```sql
   CREATE ROLE monred WITH LOGIN PASSWORD 'CAMBIA_ESTA_CLAVE';
   CREATE DATABASE monred OWNER monred;
   ```

### Paso 3 — Configurar y verificar

1. En la carpeta destino (junto a `mon-red.exe`), edita `mon-red.toml`:
   ```toml
   [server]
   host = "0.0.0.0"
   port = 8440
   organization_name = "Nombre de la Empresa"

   [database]
   url = "postgres://monred:CAMBIA_ESTA_CLAVE@127.0.0.1:5432/monred"
   path = "data"
   ```
2. Verifica migraciones y conexión SQL desde esa carpeta:
   ```powershell
   .\mon-red.exe --preflight
   ```
   Debe terminar con `Preflight OK` y crear `data\preflight-last.json`.

### Paso 4 — Arrancar

- **Modo manual / portable:** doble clic en `mon-red.exe` (o `.\mon-red.exe`).
  - *Nota:* `mon-red.exe` se compila en release con `windows_subsystem = "windows"`, por lo que **no abre ventana negra de consola**: corre en segundo plano con ícono en la bandeja del sistema (junto al reloj).
- **Modo servicio 24/7 (recomendado en servidor):** desde la raíz del repo en PowerShell **como Administrador**:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -Port 8440
  ```
- Abre **`http://127.0.0.1:8440`** en el navegador del propio servidor para crear el usuario administrador inicial (el setup inicial solo se permite desde `localhost`).
- Si clientes en la LAN van a conectarse, habilita el puerto TCP `8440` en el Firewall de Windows (ver [GUIA-INSTALACION.md](GUIA-INSTALACION.md)).

---

## 4. Si necesitas compilar desde cero en un equipo nuevo

Solo requerido en un PC de desarrollo/compilación:

1. **Requisitos:**
   - **Git** (`Git.Git`) — *nota: en redes con DNS IPv6 inestable para GitHub, usa `git clone -4 ...`.*
   - **Node.js LTS** (`OpenJS.NodeJS.LTS`)
   - **Rust** (`Rustlang.Rustup`)
   - **Visual Studio 2022 Build Tools** (`Microsoft.VisualStudio.2022.BuildTools`) con la carga **Desarrollo para el escritorio con C++** (`Microsoft.VisualStudio.Workload.VCTools`) y Windows SDK.
2. **Compilar:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\compilar.ps1
   ```
   Genera `dist\mon-red.exe` y `dist\mon-red-agent.exe` usando `build\` como caché (que luego puedes limpiar con `ops.ps1 prune -BuildArtifacts`).
