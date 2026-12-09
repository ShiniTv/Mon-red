# Guía de instalación MON-RED (paso a paso)

Esta guía está pensada para alguien que **no conoce** Rust, Node ni Git. Solo necesitas Windows, una carpeta y un navegador.

## 1. Qué es MON-RED (en una frase)

MON-RED es un sistema interno de monitoreo, tickets e incidentes de red. Corre en **un solo PC servidor**; el resto del personal abre una **dirección web** en el navegador y trabaja ahí.

Modelo correcto:

- **1 servidor** (el PC donde vive `mon-red.exe` y la base de datos)
- **Muchos clientes** (cualquier PC de la LAN abre `http://IP-DEL-SERVIDOR:8440`)

## 2. Qué NO debes hacer

- **No** copies toda la carpeta del proyecto (puede pesar varios GB por archivos de compilación) a cada escritorio.
- **No** instales MON-RED en cada PC de usuario.
- **No** uses un instalador Setup.exe: el camino oficial es la carpeta `dist`.
- **No** uses el puerto **1860**. El puerto del panel es **8440**.
- **No** esperes que la contraseña de “modo desarrollo” (`cargo run`) sea la misma del portable: son **bases de datos distintas**.

## 3. Requisitos del PC servidor

- Windows 10/11 (o Server) en la red local.
- Una IP conocida (mejor si es fija o reserva DHCP).
- Navegador actualizado (Chrome, Edge, Firefox).
- Permisos de **Administrador** solo si vas a:
  - abrir el firewall, o
  - instalar el servicio para que arranque solo al encender el PC.

Los PCs de usuarios solo necesitan navegador y llegar por red al servidor.

## 4. Archivos que importan

| Archivo / carpeta | ¿Para qué sirve? | ¿Lo ejecutas? |
|-------------------|------------------|---------------|
| `dist\mon-red.exe` | El sistema completo (servidor + panel) | **Sí** (en el servidor) |
| `dist\mon-red.toml` | Configuración (puerto, host, respaldos) | No; solo se edita si hace falta |
| `dist\data\` | Base de datos y respaldos | **No borrar** a la ligera |
| `compilar.ps1` | Compila el sistema → deja `.exe` en `dist\` | Solo desarrolladores / si aún no tienes el `.exe` |
| `probar.ps1` | Arranca `dist\mon-red.exe` para probar | Desarrolladores |
| `scripts\build-release.ps1` | Motor interno de `compilar.ps1` | No hace falta usarlo a mano |
| `scripts\install-windows-service.ps1` | Deja MON-RED como servicio 24/7 + firewall | Opcional, solo servidor |
| `scripts\backup-sqlite.ps1` | Respaldo manual de la base | Opcional |
| `scripts\reset-admin-setup.ps1` | Borra usuarios para recrear el admin (conserva el resto de datos) | Solo si olvidaste la contraseña |
| `scripts\prune-disk.ps1` | Libera espacio (`build/`, backups viejos, media huérfana) | Tras compilar o si la carpeta crece mucho |
| `scripts\factory-reset.ps1` | Wipe de datos para usar en otra empresa (conserva el `.exe`) | Solo con el servidor detenido |
| `docs\COMANDOS-Y-OPERACION.md` | Cheatsheet de todos los comandos | Leer / copiar-pegar |
| `docs\manual-operativo\index.html` | Manual de uso del día a día | Abrir en el navegador |

> **No usamos instalador.** El camino oficial es la carpeta `dist` (portable).

## 5. Camino A (recomendado): ya tienes `dist\mon-red.exe`

### Paso 1 — Abrir PowerShell en la carpeta correcta

1. Abre el Explorador de archivos.
2. Entra a la carpeta del proyecto → carpeta **`dist`**.
3. En la barra de dirección escribe `powershell` y pulsa Enter  
   (o clic derecho en un espacio vacío → “Abrir en Terminal” / “Abrir ventana de PowerShell aquí”).

Debes ver algo como:

`...\MON-RED\dist>`

### Paso 2 — Arrancar el servidor

```powershell
.\mon-red.exe
```

Deja esa ventana abierta. Si la cierras, el sistema se apaga.

### Paso 3 — Abrir el panel en este mismo PC

En el navegador abre:

```text
http://127.0.0.1:8440
```

o

```text
http://localhost:8440
```

### Paso 4 — Primer administrador

- Si ves la pantalla de **crear administrador**: elige usuario (≥ 3 caracteres), nombre y contraseña (≥ 8). Guárdalos en un lugar seguro.
- Si ves el **login** normal: usa un usuario que ya exista en **esta** base (`dist\data`). Las credenciales de desarrollo no aplican aquí.
- Si olvidaste la contraseña y quieres recrear el admin **sin perder** equipos/tickets:

  1. Cierra `mon-red.exe`.
  2. Desde la raíz del proyecto, en PowerShell:

     ```powershell
     .\scripts\reset-admin-setup.ps1
     ```

  3. Vuelve a `cd dist` → `.\mon-red.exe` → abre `http://127.0.0.1:8440` y crea el admin de nuevo.

> El asistente de primer admin solo se puede completar desde **este PC** (`127.0.0.1` / `localhost`), no desde otra máquina de la red.

### Paso 5 — Saber la IP del servidor

En PowerShell:

```powershell
ipconfig
```

Busca la IPv4 de tu red (ejemplo: `10.10.7.20`). Esa es la IP que compartirás.

### Paso 6 — Probar desde otro PC

En el navegador de otro equipo de la misma red:

```text
http://IP-DEL-SERVIDOR:8440
```

Ejemplo: `http://10.10.7.20:8440`

### Paso 7 — Si desde otra máquina no carga (firewall)

1. En el PC servidor, abre **PowerShell como Administrador**.
2. Ejecuta:

```powershell
New-NetFirewallRule -DisplayName "MON-RED Web Panel (TCP 8440)" -Direction Inbound -Protocol TCP -LocalPort 8440 -Action Allow -Profile Domain,Private
```

3. Confirma que en `dist\mon-red.toml` aparece:

```toml
[server]
host = "0.0.0.0"
port = 8440
```

`0.0.0.0` significa “escuchar en todas las interfaces de red” (necesario para la LAN).

## 6. Camino B (opcional): servicio 24/7

Úsalo cuando el servidor debe quedar encendido y MON-RED debe **arrancar solo** al reiniciar Windows.

1. Asegúrate de haber compilado o de tener `dist\mon-red.exe`.
2. Abre **PowerShell como Administrador**.
3. Ve a la raíz del proyecto (no a `dist`):

```powershell
cd C:\Users\USUARIO\Documents\MON-RED
.\scripts\install-windows-service.ps1 -Port 8440
```

Eso copia/configura el servicio, suele abrir el puerto 8440 y deja el panel en:

`http://localhost:8440` / `http://IP-DEL-SERVIDOR:8440`

Para quitar el servicio: `.\scripts\uninstall-service.ps1` (como Administrador).

## 7. Camino C (solo si compilas desde el código)

Necesitas instalados:

- [Node.js LTS](https://nodejs.org/) (incluye `npm`)
- [Rust](https://rustup.rs/) (`cargo`)

Luego, en PowerShell desde la raíz del proyecto (si Windows bloquea scripts, usa **Bypass**):

```powershell
powershell -ExecutionPolicy Bypass -File .\compilar.ps1
powershell -ExecutionPolicy Bypass -File .\probar.ps1
```

Al terminar encontrarás:

- `dist\mon-red.exe` — servidor
- `dist\mon-red-agent.exe` — agente opcional para equipos
- `dist\mon-red.toml` — solo se crea si no existía
- `build\` — cache de compilación (no es el sistema; se puede borrar)

Después sigue el **Camino A**. No se genera instalador.

### Liberar espacio después de compilar

La carpeta `build\` puede ocupar varios GB. Cuando ya tengas el `.exe` en `dist\` y no estés compilando, desde la **raíz** del proyecto:

```powershell
cd C:\Users\USUARIO\Documents\MON-RED

# Primero simula
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia

# Luego aplica
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

Si aparece *“la ejecución de scripts está deshabilitada”*, no uses `.\scripts\prune-disk.ps1` a pelo: usa siempre la línea con `Bypass` de arriba.

Detalle y otros escenarios (servidor solo con `dist`, factory reset): [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md) y [MANTENIMIENTO-DISCO.md](MANTENIMIENTO-DISCO.md).

## 8. Primer uso después de entrar

1. Entra como **admin**.
2. Ve a **Sistema → Usuarios** y crea:
   - rol **reporter** → personal que solo reporta fallas / tickets
   - rol **technician** → mesa de servicio / técnicos
3. Comparte la URL `http://IP-DEL-SERVIDOR:8440` y las cuentas correspondientes.
4. Manual de operación diaria: [`manual-operativo/index.html`](manual-operativo/index.html).

## 9. Problemas frecuentes

| Síntoma | Causa habitual | Qué hacer |
|---------|----------------|-----------|
| Login rechaza la clave de desarrollo | DB de `backend\data` ≠ DB de `dist\data` | Usa usuarios de la DB del portable, o `.\scripts\reset-admin-setup.ps1` |
| Abre otro puerto / no es 8440 | Config distinta o proceso viejo | Revisa `dist\mon-red.toml` → `port = 8440` y abre `http://127.0.0.1:8440` |
| El `.exe` “no guarda” usuarios / datos raros | Se ejecutó fuera de `dist` | Siempre: `cd dist` y luego `.\mon-red.exe` |
| No puedo crear el primer admin desde otro PC | Seguridad: setup solo en loopback | Haz el setup en el servidor con `localhost` |
| Otra PC no abre el panel | Firewall o `host` mal | `host = "0.0.0.0"` + regla TCP 8440 |
| Quiero verificar que la instalación está sana | — | `cd dist` → `.\mon-red.exe --preflight` (informe en `data\preflight-last.json`) |
| `.\scripts\....ps1` dice scripts deshabilitados | ExecutionPolicy de Windows | `powershell -ExecutionPolicy Bypass -File .\scripts\NOMBRE.ps1 ...` |
| La carpeta del proyecto pesa varios GB | Cache `build\` tras compilar | `prune-disk.ps1 -BuildArtifacts` con Bypass (ver §7) |

### Cómo detener el servidor (modo portable)

- Cierra la ventana de PowerShell donde corre, o
- En el icono de bandeja de MON-RED (si aparece), usa la opción de salir, o
- Administrador de tareas → finalizar `mon-red.exe`.

## 10. Checklist final

- [ ] `mon-red.exe` corre desde la carpeta `dist`
- [ ] Entras en `http://127.0.0.1:8440` y el login/admin funciona
- [ ] `mon-red.toml` tiene `host = "0.0.0.0"` y `port = 8440`
- [ ] Desde otro PC abre `http://IP-DEL-SERVIDOR:8440`
- [ ] Hay al menos un usuario `reporter` o `technician` creado
- [ ] Sabes dónde está `dist\data\` (respaldo importante)

Si marcas todo, la instalación quedó lista para uso en red.
