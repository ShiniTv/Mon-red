# MON-RED — Monitoreo y auditoría de red (on‑premise)

Sistema **Windows portable**: un PC servidor corre `mon-red.exe`; el resto abre el panel en el navegador (`http://IP:8440`).

**Arranque en un clic (PC servidor):** doble clic en [`Iniciar-MON-RED.cmd`](Iniciar-MON-RED.cmd)  
(también: `Detener-MON-RED.cmd`, `Verificar-BD-MON-RED.cmd`, `Respaldar-BD-MON-RED.cmd`, `Modo-Dev-MON-RED.cmd`, `Compilar-MON-RED.cmd`, `Empaquetar-Instalador-MON-RED.cmd`, `Limpiar-caches-MON-RED.cmd`).

**Puerta única de operación → [`ops.ps1`](ops.ps1)** · **Docs → [`docs/README.md`](docs/README.md)** · **Arranque → [`docs/ARRANQUE-Y-LIMPIEZA.md`](docs/ARRANQUE-Y-LIMPIEZA.md)**

| Doc / archivo | Para qué |
|---------------|----------|
| [Iniciar-MON-RED.cmd](Iniciar-MON-RED.cmd) | Postgres nativo/Docker + mon-red + navegador |
| [docs/OPERACION-LOCAL.md](docs/OPERACION-LOCAL.md) | **Guía maestra:** ejecutar, desarrollar, instalar, BD y limpieza |
| [docs/ARRANQUE-Y-LIMPIEZA.md](docs/ARRANQUE-Y-LIMPIEZA.md) | Arrancar, detener, limpiar (detalle) |
| [docs/GUIA-INSTALACION.md](docs/GUIA-INSTALACION.md) | Instalar sin ser desarrollador |
| [docs/LIMPIEZA-DISCO.md](docs/LIMPIEZA-DISCO.md) | Qué borrar / qué no |
| [docs/BASE-DE-DATOS.md](docs/BASE-DE-DATOS.md) | Entrar a Postgres y ver tablas |

> **Postgres** es la base; `data/` es media + clave + backups. `mon-red.exe` no enciende Docker solo: usa el `.cmd` o `ops.ps1 start`.

---

## 1) Portable (ya tienes `dist\`)

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
# Panel: http://127.0.0.1:8440  → setup admin (solo localhost)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 preflight
```

LAN: `http://IP-DEL-SERVIDOR:8440`. **No hay Setup.exe** — solo la carpeta `dist`.

## 2) Compilar una vez (desarrolladores)

Requiere Rust + Node LTS.

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
```

Cache en `build\`. Liberar espacio: `ops.ps1 prune -BuildArtifacts -OldBackups`.

## 3) Desarrollo (hot reload)

```powershell
cd backend
$env:CARGO_TARGET_DIR = "..\build\cargo"   # opcional: evita backend\target
cargo run

cd frontend
npm install
npm run dev
```

## Reset (servidor detenido)

| Nivel | Qué hace | Comando |
|-------|----------|---------|
| A — Admin | Recrear admin; conserva inventario | `ops.ps1 reset-admin -ConfirmYes` |
| B — Factory | Wipe data + rota `mon-red.key` (archiva copia) | `ops.ps1 factory-reset -ConfirmYes` |
| C — Disco | Caches / backups viejos | `ops.ps1 prune -BuildArtifacts -OldBackups` |
| Clean install | Caches + `dist\data` **sin** archive duplicado | `ops.ps1 clean-install -ConfirmYes` |

Tras B: edita `organization_name` en `mon-red.toml` → `ops.ps1 run` → setup admin → `ops.ps1 preflight`.

Servicio 24/7 (opcional): `.\scripts\install-windows-service.ps1 -Port 8440`.

## Capacidades (resumen)

Monitoreo ICMP/TCP/HTTP/SNMP + agente, incidentes/SLA, tickets/helpdesk, escáner, syslog, RBAC, reportes públicos con PIN. Detalle: manual operativo y [docs/guia-telemetria.html](docs/guia-telemetria.html).
