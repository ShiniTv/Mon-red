# Acceso remoto de técnicos a MON-RED

Objetivo: un técnico **fuera del Wi‑Fi de la empresa** abre el panel desde su celular o laptop, inicia sesión y revisa el sistema.

MON-RED sigue en el PC de la empresa. No se publica el puerto a Internet. Se usa un camino privado (**Tailscale** o la VPN corporativa).

**Puerta única:** `ops.ps1 remote-access` (checklist paso a paso).

> Esto **no** es el botón “remoto” del panel (TeamViewer / RDP / SSH a un equipo inventariado).  
> Aquí hablamos de **entrar al panel MON-RED** desde fuera de la LAN.

---

## Resumen en 4 pasos

1. En el **servidor**: MON-RED corriendo + Tailscale instalado y conectado.  
2. Ejecutar: `powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access`  
3. Si pide firewall: PowerShell **como Administrador** → `ops.ps1 remote-access -OpenFirewall`  
4. Copiar la **URL** que imprime el orquestador y enviársela al técnico.

El técnico: instala Tailscale → misma red / invitación → abre la URL → login MON-RED.

---

## Panel completo vs reporte con PIN

| | Panel completo | Reporte público |
|--|----------------|-----------------|
| URL | la de `remote-access` | `http://IP:8440/?mode=report` |
| Acceso | usuario + contraseña (+ MFA si aplica) | PIN de reportes |
| Para qué | operar / revisar el sistema | vista limitada de reportes |
| Requiere Tailscale/VPN desde fuera | **Sí** (recomendado) | igual: no abras 8440 a Internet |

---

## Servidor (admin)

### 1) MON-RED listo

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor
powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
```

El **primer admin** se crea solo en el servidor: `http://127.0.0.1:8440` (localhost).  
Si acabas de hacer `reset-admin` / factory, completa el setup **antes** de invitar técnicos remotos.

Config típica en `mon-red.toml` para Tailscale por HTTP:

```toml
[server]
host = "0.0.0.0"
port = 8440
secure_cookies = false
behind_https = false
```

Si `host` quedó en `127.0.0.1`:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access -FixBind
```

### 2) Tailscale en el servidor

1. Instalar: https://tailscale.com/download  
2. Iniciar sesión (cuenta de la empresa / tailnet).  
3. Dejar el icono conectado.

### 3) Orquestador

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access
```

Corrige FAIL hasta ver la URL en verde. Servicio en ProgramData:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access -InstallDir "C:\ProgramData\MON-RED"
```

### 4) Firewall (perfil Public)

Tailscale en Windows suele usar el perfil **Public**. Las reglas viejas “Domain,Private” no bastan.

```powershell
# PowerShell Administrador
powershell -ExecutionPolicy Bypass -File .\ops.ps1 remote-access -OpenFirewall
```

### 5) Invitar al técnico (seguridad)

- Crea un usuario **technician** en MON-RED (no compartas la cuenta admin).  
- En Tailscale: invita solo ese dispositivo / usuario; usa ACL si puedes limitar al puerto del panel.  
- Al terminar el trabajo: revoca el dispositivo en Tailscale y, si aplica, cierra sesiones en el panel.  
- **No** hagas port-forward del 8440 en el router hacia Internet.

---

## Técnico (dispositivo fuera de la oficina)

1. Instalar Tailscale (PC, Android o iPhone) e iniciar sesión / aceptar invitación.  
2. Conectar Tailscale (candado / VPN activa).  
3. Abrir en el navegador la URL que te pasó el admin (ej. `http://100.x.x.x:8440`).  
4. Login MON-RED (usuario + contraseña; si hay MFA, usa tu app TOTP).  

Sin Tailscale conectado, la URL **no** debe abrir (eso es correcto).

No uses `npm run dev` / Vite desde remoto: solo la URL del orquestador (mismo origen = cookies OK).

---

## VPN corporativa (sin Tailscale)

Si ya hay VPN de la empresa:

1. El técnico se conecta a la VPN.  
2. Abre `http://IP-INTERNA-DEL-SERVIDOR:8440`.  
3. `ops.ps1 remote-access` igual sirve para bind, firewall, cookies y `/health`; el paso Tailscale puede marcar FAIL y se ignora si usas solo VPN.

---

## HTTPS / proxy (avanzado)

Si pones nginx/Caddy/IIS con HTTPS **solo alcanzable por VPN/Tailscale**:

```toml
behind_https = true
secure_cookies = true
trust_proxy = true   # solo si el proxy envia X-Forwarded-For
```

Si mezclas cookies Secure con URL `http://`, el login “no guarda sesión”. El orquestador avisa.

---

## Límites (importante)

- El monitoreo (ping/SNMP/escáner) corre **en el servidor**, no en el celular del técnico.  
- Setup del primer admin y `/api/local/*` (apagado, factory, etc.) = **solo localhost en el servidor**.  
- RDP/SSH a PCs de la inventarios desde el panel solo funciona si la mesh/VPN del técnico también llega a esas IPs (o usa TeamViewer/AnyDesk del hub).  
- Bind por defecto `0.0.0.0` = IPv4; se asume IPv4 en Tailscale.  
- LDAP: el **servidor** debe alcanzar el controlador de dominio; el navegador del técnico no.

---

## Checklist rápido

- [ ] Admin creado en localhost  
- [ ] `ops.ps1 remote-access` sin FAIL  
- [ ] Firewall con Public (`-OpenFirewall` si hace falta)  
- [ ] Técnico con Tailscale + URL + usuario technician  
- [ ] Sin port-forward a Internet  
