# Guía de instalación MON-RED (paso a paso)

Para alguien que **no conoce** Rust, Node ni Git. Solo Windows, una carpeta y un navegador.

**Orquestador:** desde la raíz del proyecto usa siempre [`ops.ps1`](../ops.ps1).  
**Índice de toda la documentación:** [README.md](README.md). Cheatsheet: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).

## 1. Qué es MON-RED (en una frase)

MON-RED es un sistema interno de monitoreo, tickets e incidentes de red. Corre en **un solo PC servidor**; el resto abre una **dirección web** en el navegador.

- **1 servidor** (donde vive `mon-red.exe` y la base)
- **Muchos clientes** (`http://IP-DEL-SERVIDOR:8440`)

## 2. Qué NO debes hacer

- **No** copies toda la carpeta del proyecto a cada escritorio.
- **No** instales MON-RED en cada PC de usuario.
- **No** uses un instalador Setup.exe: el camino oficial es la carpeta `dist` (portable).
- **No** uses el puerto **1860**. El puerto del panel es **8440**.
- **No** mezcles bases: `dist\data` ≠ `backend\data` ≠ `C:\ProgramData\MON-RED\data`.

## 3. Requisitos del PC servidor

- Windows 10/11 (o Server) en la red local.
- IP conocida (fija o reserva DHCP).
- Navegador actualizado.
- Administrador solo para firewall o servicio 24/7.
- **PostgreSQL 14+** (obligatorio): lab con Docker (`docker-compose.pg.yml`) o instancia nativa. Ver [BASE-DE-DATOS.md](BASE-DE-DATOS.md) y [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md).
- Copiar `config.example.toml` → `mon-red.toml` y poner la URL real en `[database].url` (**nunca** subas `mon-red.toml` a Git).

## 4. Archivos que importan

| Archivo / carpeta | ¿Para qué? | ¿Lo ejecutas? |
|-------------------|------------|---------------|
| `ops.ps1` | **Puerta única** (doctor, run, reset, prune) | **Sí** |
| `dist\mon-red.exe` | Sistema completo | Sí (vía `ops.ps1 run` o directo) |
| `dist\mon-red.toml` | Config (puerto, org, respaldos) | Editar si hace falta |
| `dist\data\` | Base y respaldos | **No borrar** a la ligera |
| `scripts\install-windows-service.ps1` | Servicio 24/7 | Opcional |
| `docs\COMANDOS-Y-OPERACION.md` | Cheatsheet | Leer / copiar |
| `docs\manual-operativo\index.html` | Manual de uso | Abrir en navegador |

> **No usamos instalador.** El camino oficial es `dist` (portable).

## 5. Camino A (recomendado): arranque completo

Desde la **raíz** del proyecto (carpeta con `ops.ps1` / `Iniciar-MON-RED.cmd`):

**Más simple:** doble clic en **`Iniciar-MON-RED.cmd`** (levanta Docker + Postgres + mon-red y abre el navegador).  
Detalle: [ARRANQUE-Y-LIMPIEZA.md](ARRANQUE-Y-LIMPIEZA.md).

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor
powershell -ExecutionPolicy Bypass -File .\ops.ps1 start
# Alternativa solo portable (sin Docker auto): ops.ps1 run
```

Deja la ventana abierta. En el navegador de **este PC**:

```text
http://127.0.0.1:8440
```

### Primer administrador

- Pantalla de **crear administrador**: usuario (≥ 3), nombre, contraseña (≥ 8). Guárdalos.
- Si ves **login**: usa un usuario de **esta** base (`dist\data`).
- Si olvidaste la contraseña (conservar equipos/tickets):

```powershell
# mon-red DETENIDO
powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
```

> El setup de primer admin solo funciona desde **este PC** (localhost), no desde la LAN.

### IP del servidor y prueba LAN

```powershell
ipconfig
```

Desde otra PC: `http://IP-DEL-SERVIDOR:8440`.

### Firewall (si no carga desde otra máquina)

PowerShell **como Administrador**:

```powershell
New-NetFirewallRule -DisplayName "MON-RED Web Panel (TCP 8440)" -Direction Inbound -Protocol TCP -LocalPort 8440 -Action Allow -Profile Domain,Private
```

En `dist\mon-red.toml`:

```toml
[server]
host = "0.0.0.0"
port = 8440
```

### Verificar instalación

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 preflight
```

## 6. Camino B (opcional): servicio 24/7

```powershell
cd C:\Users\USUARIO\Documents\MON-RED
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows-service.ps1 -Port 8440
```

Quitar: `.\scripts\uninstall-service.ps1` (Administrador).  
Data del servicio: suele ser `C:\ProgramData\MON-RED\data` — usa `-DataDir` en resets.

## 7. Camino C: compilar desde el código (otro equipo / desde Git)

Necesitas [Node.js LTS](https://nodejs.org/), [Rust](https://rustup.rs/), Docker **o** PostgreSQL, y clonar el repo (sin `data/`, sin `.key`, sin `mon-red.toml` — se crean en el equipo).

```powershell
# 1) Postgres lab
docker compose -f docker-compose.pg.yml up -d

# 2) Config local (no versionada)
Copy-Item config.example.toml mon-red.toml
# Edita [database].url (lab: ver docker-compose.pg.yml)

# 3) Build + run
powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
# Lab completo: .\scripts\start-lab.ps1
```

Documentación de arranque: [docs/README.md](README.md).

Liberar espacio tras compilar:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts -OldBackups -OrphanMedia
```

## 8. Otra empresa / factory reset

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes
```

1. Edita `organization_name` en `mon-red.toml`.  
2. `ops.ps1 run` → setup admin.  
3. `ops.ps1 preflight`.

Detalle A/B/C: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).

## 9. Primer uso después de entrar

1. Entra como **admin**.
2. **Sistema → Usuarios**: crea al menos un `technician` (y opcionalmente `reporter`).
3. **Sistema → Reportes**: PIN del portal público + activar → compartir **`http://IP-DEL-SERVIDOR:8440/report`** (tickets con PIN; no es el menú Reportes/SLA).
4. Detalle: [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md). Manual: [`manual-operativo/index.html`](manual-operativo/index.html).

## 10. Problemas frecuentes

| Síntoma | Qué hacer |
|---------|-----------|
| Login de “desarrollo” no entra | Estás en otra DB — usa `dist\data` o `ops.ps1 reset-admin -ConfirmYes` |
| Puerto raro | `mon-red.toml` → `port = 8440` |
| Setup desde otra PC falla | Completa setup en el servidor (localhost) |
| LAN no abre | `host = "0.0.0.0"` + firewall TCP 8440 |
| Scripts deshabilitados | `powershell -ExecutionPolicy Bypass -File .\ops.ps1 …` |
| Carpeta pesa GB | `ops.ps1 prune -BuildArtifacts` |

## 11. Checklist final

- [ ] `ops.ps1 run` (o `dist\mon-red.exe`) funciona  
- [ ] `http://127.0.0.1:8440` OK  
- [ ] `host = "0.0.0.0"` y `port = 8440`  
- [ ] Otra PC abre el panel  
- [ ] Hay reporter/technician  
- [ ] Portal `/report` probado (PIN) en ventana privada  
- [ ] Sabes dónde está la carpeta `data` (respaldo)
