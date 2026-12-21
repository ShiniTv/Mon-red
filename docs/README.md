# Documentación MON-RED — índice maestro

Documentación **segmentada** por tema. Empieza por la fila que necesites; no hace falta leer todo de una vez.

---

## Cómo usar este índice

| Si necesitas… | Abre |
|---------------|------|
| **Guía maestra (ejecutar, dev, instalar, BD, limpieza)** | [OPERACION-LOCAL.md](OPERACION-LOCAL.md) |
| Instalar / primer arranque | [GUIA-INSTALACION.md](GUIA-INSTALACION.md) |
| **Producción nativa vs Docker (futuras instalaciones)** | [DESPLIEGUE-NATIVO-VS-DOCKER.md](DESPLIEGUE-NATIVO-VS-DOCKER.md) |
| **Arrancar / detener / limpiar (doble clic)** | [ARRANQUE-Y-LIMPIEZA.md](ARRANQUE-Y-LIMPIEZA.md) |
| Comandos diarios (`ops.ps1`) | [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) |
| **Limpiar basura / liberar GB** | [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md) |
| **Entrar a la base de datos y ver tablas** | [BASE-DE-DATOS.md](BASE-DE-DATOS.md) |
| Portal PIN + usuarios | [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md) |
| **Agente CPU/RAM (PowerShell)** | [AGENTE-TELEMETRIA.md](AGENTE-TELEMETRIA.md) · [guia-telemetria.html](guia-telemetria.html) |
| URLs (`/report`, `/app/…`) | [URLS.md](URLS.md) |
| Mapa de carpetas del repo | [ESTRUCTURA.md](ESTRUCTURA.md) |
| Disaster recovery / backups | [DR-RUNBOOK.md](DR-RUNBOOK.md) |
| Cutover Postgres | [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md) |
| Manual de uso (HTML) | [manual-operativo/index.html](manual-operativo/index.html) |

---

## 1. Puesta en marcha

| Doc | Contenido |
|------|-----------|
| [GUIA-INSTALACION.md](GUIA-INSTALACION.md) | Windows, `ops.ps1`, primer admin, checklist |
| [DESPLIEGUE-NATIVO-VS-DOCKER.md](DESPLIEGUE-NATIVO-VS-DOCKER.md) | Comparativa Postgres nativo vs Docker y despliegue en clientes |
| [ARRANQUE-Y-LIMPIEZA.md](ARRANQUE-Y-LIMPIEZA.md) | `Iniciar-MON-RED.cmd`, `ops.ps1 start/stop`, limpieza |
| [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) | Cheatsheet: doctor, start, reset, prune, servicio |
| [ESTRUCTURA.md](ESTRUCTURA.md) | Código vs `build/` vs `data/` vs Postgres |
| [URLS.md](URLS.md) | Rutas canónicas y legacy |

---

## 2. Datos y base de datos

| Doc | Contenido |
|------|-----------|
| [BASE-DE-DATOS.md](BASE-DE-DATOS.md) | Qué es Postgres, `data/`, **cómo conectar**, listar tablas, consultas útiles, GUI |
| [POSTGRES-CUTOVER.md](POSTGRES-CUTOVER.md) | Lab Docker, migraciones, backup/restore técnico |
| [POSTGRES-HOSTED.md](POSTGRES-HOSTED.md) | Opciones hosted / producción |
| [DR-RUNBOOK.md](DR-RUNBOOK.md) | RPO/RTO, restore drill, escrow de clave |

---

## 3. Limpieza y mantenimiento de disco

| Doc | Contenido |
|------|-----------|
| [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md) | Qué borrar, qué **no** tocar, comandos `prune`, tamaños típicos |
| [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md) | Stub → redirige a LIMPIEZA-DISCO / COMANDOS |

---

## 4. Operación del producto

| Doc | Contenido |
|------|-----------|
| [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md) | Portal `/report`, PIN, crear usuarios, roles |
| [MAPA-SISTEMA-PARA-REPORTES.md](MAPA-SISTEMA-PARA-REPORTES.md) | Visión de reportes / SLA |
| [INVENTARIO-DATOS-REPORTES.md](INVENTARIO-DATOS-REPORTES.md) | Campos disponibles para plantillas |
| [ESCANER-SUBREDES.md](ESCANER-SUBREDES.md) | Tope 1024 IPs, cómo partir la LAN |

---

## 5. Seguridad, auditoría e integraciones

| Doc | Contenido |
|------|-----------|
| [AUDITORIA-SISTEMA.md](AUDITORIA-SISTEMA.md) | Hallazgos, mitigaciones, fases |
| [LICENCIAS.md](LICENCIAS.md) | Estado del licenciamiento |
| [WHATSAPP-WEBJS.md](WHATSAPP-WEBJS.md) | Bridge WhatsApp |
| [CHECKLIST-WHATSAPP.md](CHECKLIST-WHATSAPP.md) | Checklist bridge |

---

## 6. Qué SÍ / NO va al repositorio Git

### Sí (necesario para instalar en otro equipo)

- Código `backend/`, `frontend/`, `agent/`, `scripts/`
- `migrations_pg/`, `config.example.toml`, `docker-compose.pg.yml`
- Documentación (`docs/`), CI (`.github/` si aplica)
- Clave **pública** de licencia `backend/license-keys/*.pub` (si el producto la usa)
- Ejemplos: `integrations/whatsapp-webjs/.env.example`

### No (política de seguridad — `.gitignore`)

- `mon-red.toml`, `data/`, `*.key`, `*.db`, `license.lic`
- Clave **privada** `backend/license-keys/*.sk`
- `build/`, `backend/build/`, `backend/target/`, `frontend/node_modules/`, `frontend/dist/`, `dist/`
- Secretos WhatsApp (`.env`, sesiones wwebjs)
- Dumps, backups cifrados, media de tickets

El repo = **código + docs + plantillas**. Secretos y datos vivos solo en el servidor destino.

---

## 7. Orden recomendado la primera vez

1. [GUIA-INSTALACION.md](GUIA-INSTALACION.md)  
2. [BASE-DE-DATOS.md](BASE-DE-DATOS.md) § conectar (verificar Postgres)  
3. [PORTAL-PUBLICO-Y-USUARIOS.md](PORTAL-PUBLICO-Y-USUARIOS.md)  
4. [ESCANER-SUBREDES.md](ESCANER-SUBREDES.md)  
5. Cuando la carpeta pese GB → [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md)
