# Arranque del sistema y limpieza (guía práctica)

Índice: [README.md](README.md). Disco a fondo: [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md). BD: [BASE-DE-DATOS.md](BASE-DE-DATOS.md).

---

## 1. Idea clara

| Pieza | Quién la arranca |
|-------|------------------|
| **Docker + Postgres** | Tú / script de arranque / servicio Docker |
| **mon-red.exe** | Tú / script / bandeja / autostart Windows |

`mon-red.exe` **solo** se conecta a Postgres; **no** enciende Docker por sí solo.  
Por eso existe el arranque **completo** abajo (un clic).

---

## 2. Arrancar (lo más simple)

### Opción A — Doble clic (recomendado en el PC servidor)

En la raíz del repo:

| Archivo | Qué hace |
|---------|----------|
| **`Iniciar-MON-RED.cmd`** | Docker Desktop (si hace falta) → Postgres → mon-red → abre el navegador |
| **`Detener-MON-RED.cmd`** | Cierra mon-red (deja Postgres) |
| **`Limpiar-caches-MON-RED.cmd`** | Detiene mon-red + borra caches de compilación / backups viejos |

### Opción B — `ops.ps1` (misma lógica)

```powershell
# Arranque completo
powershell -ExecutionPolicy Bypass -File .\ops.ps1 start

# Sin abrir navegador
powershell -ExecutionPolicy Bypass -File .\ops.ps1 start -NoBrowser

# Solo app (Postgres ya debe estar arriba)
powershell -ExecutionPolicy Bypass -File .\ops.ps1 start -SkipDocker

# Detener mon-red
powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop

# Detener mon-red + Postgres compose
powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop -StopPostgres
```

### Opción C — Solo lab (desarrollador)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-lab.ps1
```

Equivale a arrancar con el binario en `backend\build\cargo\release\` (requiere haber compilado).

---

## 3. Primera vez en un PC nuevo

1. Clonar repo / copiar carpeta de código.  
2. Instalar **Docker Desktop** (lab) o PostgreSQL nativo.  
3. `Copy-Item config.example.toml mon-red.toml` y ajustar `[database].url` si hace falta.  
4. Compilar una vez: `ops.ps1 build` (o release lab).  
5. Doble clic **`Iniciar-MON-RED.cmd`**.  
6. Crear admin en la URL que imprime el arranque (`http://127.0.0.1:8440`, o la IP LAN si localhost esta ocupado).

Detalle instalación: [GUIA-INSTALACION.md](GUIA-INSTALACION.md).

---

## 4. Limpiar carpetas / liberar GB

### 4.1 Desde el panel (con el sistema ya en marcha)

**Sistema → Instancia → Disco / mantenimiento → Podar ahora**

- Limpia **respaldos viejos** y retención según política.  
- **No** borra caches Rust (`build\`, etc.).

### 4.2 Doble clic — caches de compilación

**`Limpiar-caches-MON-RED.cmd`**

- Detiene mon-red.  
- Ejecuta `ops.ps1 prune -BuildArtifacts -OldBackups`.  
- **No** toca el volumen de Postgres ni `mon-red.key`.

### 4.3 Comandos manuales

```powershell
# Simular
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia

# Aplicar
powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -BuildArtifacts -OldBackups
```

Guía completa (qué borrar / qué no): [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md).

---

## 5. Tabla de comandos `ops.ps1`

| Comando | Descripción |
|---------|-------------|
| `doctor` | Diagnóstico exe/data/procesos |
| `build` | Compilar release → `dist\` |
| `start` | **Arranque completo** (Docker+PG+mon-red) |
| `stop` | Detener mon-red (`-StopPostgres` opcional) |
| `run` | Arranque portable clásico (`dist\`, sin Docker automático) |
| `preflight` | Chequeo migraciones/salud |
| `prune` | Liberar disco (flags `-BuildArtifacts` etc.) |
| `reset-admin` | Recrear admin (`-ConfirmYes`) |
| `factory-reset` | Wipe datos (`-ConfirmYes`) |
| `clean-install` | Limpieza fuerte de caches + data portable |

Siempre:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 <comando>
```

---

## 6. Autostart con Windows

Con mon-red **ya corriendo**, en el panel de control local (`http://127.0.0.1:8440/control`, solo en ese PC):

- **Iniciar automáticamente con Windows** — registra mon-red al login.  
- **Importante:** si usas Postgres en Docker, Docker Desktop también debe iniciar con Windows (ajuste en Docker Desktop → Settings → General). Si no, mon-red arrancará y fallará al conectar a la BD.

Para un “todo en uno” al encender el PC: autostart de Docker + autostart de mon-red, o programar `Iniciar-MON-RED.cmd` en el Programador de tareas.

---

## 7. Problemas frecuentes

| Síntoma | Qué hacer |
|---------|-----------|
| “failed to connect to the docker API” | Abrir Docker Desktop; o `Iniciar-MON-RED.cmd` (lo intenta solo) |
| mon-red arranca y muere / error de BD | Postgres caído; `ops.ps1 start` o `docker compose -f docker-compose.pg.yml up -d` |
| Tras limpiar caches no hay .exe | `ops.ps1 build` y luego `Iniciar-MON-RED.cmd` |
| Doble clic .cmd se cierra al instante | Política de scripts: usa los `.cmd` de la raíz (ya llaman Bypass) |

---

## 8. Relacionado

- [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md)  
- [BASE-DE-DATOS.md](BASE-DE-DATOS.md) § Docker vs exe  
- [LIMPIEZA-DISCO.md](LIMPIEZA-DISCO.md)
