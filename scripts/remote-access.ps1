# INTERNAL - prefer: .\ops.ps1 remote-access [-WhatIf] [-OpenFirewall] [-FixBind] [-InstallDir ...]
# Checklist operacional para que un tecnico fuera de la LAN abra el panel via Tailscale/VPN.
# ASCII-only para Windows PowerShell 5.1.

[CmdletBinding()]
param(
    [switch]$WhatIf,
    [switch]$OpenFirewall,
    [switch]$FixBind,
    [string]$InstallDir = "",
    [string]$DataDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$script:FailCount = 0
$script:WarnCount = 0

function Write-Step([string]$Id, [string]$Status, [string]$Detail) {
    $color = "White"
    if ($Status -eq "PASS") { $color = "Green" }
    elseif ($Status -eq "FAIL") { $color = "Red"; $script:FailCount++ }
    elseif ($Status -eq "WARN") { $color = "Yellow"; $script:WarnCount++ }
    elseif ($Status -eq "INFO") { $color = "Cyan" }
    Write-Host ("[{0}] {1,-5} {2}" -f $Id, $Status, $Detail) -ForegroundColor $color
}

function Test-IsAdmin {
    try {
        $id = [Security.Principal.WindowsIdentity]::GetCurrent()
        $p = New-Object Security.Principal.WindowsPrincipal($id)
        return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

function Get-TomlSimpleValue([string]$Text, [string]$Key) {
    # Lee clave = valor en TOML simple (sin tablas anidadas complejas).
    $pattern = '(?m)^\s*' + [regex]::Escape($Key) + '\s*=\s*(.+?)\s*$'
    $m = [regex]::Match($Text, $pattern)
    if (-not $m.Success) { return $null }
    $raw = $m.Groups[1].Value.Trim()
    if ($raw.StartsWith('"') -and $raw.EndsWith('"')) {
        return $raw.Substring(1, $raw.Length - 2)
    }
    if ($raw.StartsWith("'") -and $raw.EndsWith("'")) {
        return $raw.Substring(1, $raw.Length - 2)
    }
    # quitar comentario inline
    if ($raw -match '^([^#]+)') { return $Matches[1].Trim() }
    return $raw
}

function Test-TomlTruthy([string]$Value) {
    if (-not $Value) { return $false }
    $v = $Value.Trim().ToLowerInvariant()
    return ($v -eq "true" -or $v -eq "1")
}

function Resolve-MonRedInstance {
    $exe = $null
    $toml = $null
    $source = ""

    if ($InstallDir) {
        $candExe = Join-Path $InstallDir "mon-red.exe"
        $candToml = Join-Path $InstallDir "mon-red.toml"
        if (Test-Path $candExe) { $exe = $candExe }
        if (Test-Path $candToml) { $toml = $candToml }
        $source = "InstallDir"
    }

    if (-not $exe) {
        $svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
        if ($svc -and $svc.Status -eq "Running") {
            $prog = "C:\ProgramData\MON-RED\mon-red.exe"
            $pt = "C:\ProgramData\MON-RED\mon-red.toml"
            if (Test-Path $prog) {
                $exe = $prog
                if (Test-Path $pt) { $toml = $pt }
                $source = "servicio MON-RED (ProgramData)"
            }
        }
    }

    if (-not $exe) {
        $procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
        foreach ($p in @($procs)) {
            try {
                $path = $p.Path
                if ($path -and (Test-Path $path)) {
                    $exe = $path
                    $dir = Split-Path $path
                    $cand = Join-Path $dir "mon-red.toml"
                    if (Test-Path $cand) { $toml = $cand }
                    $source = "proceso en ejecucion"
                    break
                }
            } catch { }
        }
    }

    if (-not $exe) {
        $portable = Join-Path $root "dist\mon-red.exe"
        if (Test-Path $portable) {
            $exe = $portable
            $source = "portable dist\"
        }
        $pt = Join-Path $root "dist\mon-red.toml"
        if (-not $toml -and (Test-Path $pt)) { $toml = $pt }
        $ex = Join-Path $root "config.example.toml"
        if (-not $toml -and (Test-Path $ex)) { $toml = $ex; $source = "portable + config.example" }
    }

    if ($DataDir) {
        $parent = Split-Path -Parent $DataDir
        $beside = Join-Path $parent "mon-red.toml"
        if (Test-Path $beside) { $toml = $beside }
    }

    return [pscustomobject]@{
        Exe    = $exe
        Toml   = $toml
        Source = $source
        Dir    = if ($exe) { Split-Path $exe } else { $null }
    }
}

function Get-TailscaleExe {
    $cmd = Get-Command tailscale -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $known = @(
        "${env:ProgramFiles}\Tailscale\tailscale.exe",
        "${env:ProgramFiles(x86)}\Tailscale\tailscale.exe",
        "$env:LOCALAPPDATA\Tailscale\tailscale.exe"
    )
    foreach ($k in $known) {
        if ($k -and (Test-Path $k)) { return $k }
    }
    return $null
}

function Get-TailscaleIPv4 {
    param([string]$TailscaleExe)
    if ($TailscaleExe) {
        try {
            $out = & $TailscaleExe ip -4 2>$null
            if ($LASTEXITCODE -eq 0 -and $out) {
                $ip = ($out | Select-Object -First 1).ToString().Trim()
                if ($ip -match '^\d+\.\d+\.\d+\.\d+$') { return $ip }
            }
        } catch { }
        try {
            $st = & $TailscaleExe status --json 2>$null | Out-String
            if ($st -match '"TailscaleIPs"\s*:\s*\[\s*"(\d+\.\d+\.\d+\.\d+)"') {
                return $Matches[1]
            }
        } catch { }
    }
    # Fallback: interfaz Tailscale / rango CGNAT 100.64/10
    try {
        $addrs = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -match '^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\.' -or
                ($_.InterfaceAlias -match 'Tailscale')
            }
        $hit = @($addrs) | Select-Object -First 1
        if ($hit) { return $hit.IPAddress }
    } catch { }
    return $null
}

function Get-TailscaleDnsName {
    param([string]$TailscaleExe)
    if (-not $TailscaleExe) { return $null }
    try {
        $st = & $TailscaleExe status --json 2>$null | Out-String
        if ($st -match '"DNSName"\s*:\s*"([^"]+)"') {
            $name = $Matches[1].TrimEnd('.')
            if ($name) { return $name }
        }
    } catch { }
    return $null
}

function Test-HealthUrl([string]$Url) {
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
        if ($resp.StatusCode -ne 200) { return $false }
        $j = $resp.Content | ConvertFrom-Json
        return [bool]$j.ok
    } catch {
        return $false
    }
}

function Get-FirewallCoverage([int]$Port) {
    # Devuelve: None | Partial (sin Public) | Full
    try {
        $rules = Get-NetFirewallRule -Direction Inbound -Enabled True -ErrorAction SilentlyContinue |
            Where-Object { $_.Action -eq "Allow" }
        $matched = @()
        foreach ($r in @($rules)) {
            $ports = Get-NetFirewallPortFilter -AssociatedNetFirewallRule $r -ErrorAction SilentlyContinue
            foreach ($pf in @($ports)) {
                if ($pf.Protocol -ne "TCP") { continue }
                $lp = [string]$pf.LocalPort
                if ($lp -eq "Any" -or $lp -eq "$Port" -or ($lp -split ',' -contains "$Port")) {
                    $matched += $r
                }
            }
        }
        if ($matched.Count -eq 0) { return "None" }
        $profiles = @()
        foreach ($r in $matched) {
            $profiles += @($r.Profile.ToString() -split ',')
        }
        $profiles = $profiles | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        if ($profiles -contains "Any" -or $profiles -contains "Public") {
            return "Full"
        }
        return "Partial"
    } catch {
        return "Unknown"
    }
}

function Ensure-FirewallRule([int]$Port) {
    $ruleName = "MON-RED remote-access (TCP $Port)"
    if ($WhatIf) {
        Write-Host "  [WhatIf] crearia/actualizaria regla '$ruleName' perfiles Domain,Private,Public" -ForegroundColor Yellow
        return $true
    }
    if (-not (Test-IsAdmin)) {
        return $false
    }
    $existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    if ($existing) {
        Set-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Enabled True -Profile Domain,Private,Public -ErrorAction SilentlyContinue | Out-Null
    } else {
        New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private,Public | Out-Null
    }
    return $true
}

function Set-TomlHost([string]$TomlPath, [string]$NewHost) {
    if ($WhatIf) {
        Write-Host "  [WhatIf] pondria host = `"$NewHost`" en $TomlPath" -ForegroundColor Yellow
        return
    }
    $text = Get-Content -LiteralPath $TomlPath -Raw -Encoding UTF8
    if ($text -match '(?m)^\s*host\s*=') {
        $text = [regex]::Replace($text, '(?m)^(\s*host\s*=\s*).*$', ('$1"' + $NewHost + '"'), 1)
    } else {
        # insertar bajo [server] si existe
        if ($text -match '(?m)^\[server\]\s*$') {
            $text = [regex]::Replace($text, '(?m)^(\[server\]\s*\r?\n)', ('$1host = "' + $NewHost + '"' + "`r`n"), 1)
        } else {
            $text = "host = `"$NewHost`"`r`n" + $text
        }
    }
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($TomlPath, $text, $utf8NoBom)
}

function Restart-MonRedInstance {
    param($Instance)
    if ($WhatIf) {
        Write-Host "  [WhatIf] reiniciaria mon-red (servicio o proceso)" -ForegroundColor Yellow
        return
    }
    $svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
    if ($svc) {
        Restart-Service -Name "MON-RED" -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
        return
    }
    $procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
    foreach ($p in @($procs)) {
        try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
    Start-Sleep -Seconds 1
    if ($Instance.Exe -and (Test-Path $Instance.Exe)) {
        $dir = $Instance.Dir
        Start-Process -FilePath $Instance.Exe -WorkingDirectory $dir -WindowStyle Minimized
        Start-Sleep -Seconds 2
    }
}

# ---- main ----
Write-Host "=== MON-RED remote-access ===" -ForegroundColor Cyan
if ($WhatIf) { Write-Host "(modo WhatIf: no aplica cambios)" -ForegroundColor Yellow }

$inst = Resolve-MonRedInstance
if (-not $inst.Exe -and -not $inst.Toml) {
    Write-Step "1" "FAIL" "No se resolvio instancia (pasa -InstallDir o ejecuta ops.ps1 build / servicio)."
    exit 1
}
Write-Step "1" "PASS" ("Instancia: {0} | exe={1} | toml={2}" -f $inst.Source, $inst.Exe, $inst.Toml)

$hostVal = "0.0.0.0"
$portVal = 8440
$secureCookies = $false
$behindHttps = $false
$tlsCert = $null
$tlsKey = $null

if ($inst.Toml -and (Test-Path $inst.Toml)) {
    $tomlText = Get-Content -LiteralPath $inst.Toml -Raw -Encoding UTF8
    $h = Get-TomlSimpleValue $tomlText "host"
    $p = Get-TomlSimpleValue $tomlText "port"
    $sc = Get-TomlSimpleValue $tomlText "secure_cookies"
    $bh = Get-TomlSimpleValue $tomlText "behind_https"
    $tlsCert = Get-TomlSimpleValue $tomlText "tls_cert_path"
    $tlsKey = Get-TomlSimpleValue $tomlText "tls_key_path"
    if ($h) { $hostVal = $h }
    if ($p) {
        $tmp = 0
        if ([int]::TryParse($p, [ref]$tmp)) { $portVal = $tmp }
    }
    $secureCookies = Test-TomlTruthy $sc
    $behindHttps = Test-TomlTruthy $bh
} else {
    Write-Step "1b" "WARN" "Sin mon-red.toml; se asumen host=0.0.0.0 port=8440"
}

$loopbackOnly = ($hostVal -eq "127.0.0.1" -or $hostVal -eq "::1" -or $hostVal -eq "localhost")
if ($loopbackOnly) {
    if ($FixBind) {
        if (-not $inst.Toml) {
            Write-Step "2" "FAIL" "host es loopback pero no hay toml para -FixBind"
        } else {
            Set-TomlHost -TomlPath $inst.Toml -NewHost "0.0.0.0"
            $hostVal = "0.0.0.0"
            Write-Step "2" "PASS" "host corregido a 0.0.0.0; reiniciando..."
            Restart-MonRedInstance -Instance $inst
        }
    } else {
        Write-Step "2" "FAIL" ("host=$hostVal (solo localhost). Usa: ops.ps1 remote-access -FixBind")
    }
} else {
    Write-Step "2" "PASS" ("host=$hostVal (acepta red/VPN)")
}

Write-Step "3" "INFO" ("port=$portVal")

$tlsEffective = $false
if ($tlsCert -and $tlsKey -and $tlsCert.Trim() -ne "" -and $tlsKey.Trim() -ne "") {
    $certPath = $tlsCert
    $keyPath = $tlsKey
    if ($inst.Dir) {
        if (-not [System.IO.Path]::IsPathRooted($certPath)) { $certPath = Join-Path $inst.Dir $certPath }
        if (-not [System.IO.Path]::IsPathRooted($keyPath)) { $keyPath = Join-Path $inst.Dir $keyPath }
    }
    if ((Test-Path $certPath) -and (Test-Path $keyPath)) { $tlsEffective = $true }
}
$effectiveSecure = $secureCookies -or $behindHttps -or $tlsEffective
$scheme = if ($tlsEffective) { "https" } else { "http" }

if ($effectiveSecure -and $scheme -eq "http") {
    Write-Step "4" "FAIL" "Cookies Secure activas (secure_cookies/behind_https/TLS) pero URL sera http:// - el login remoto fallara. Pon secure_cookies=false y behind_https=false para Tailscale HTTP."
} elseif ($effectiveSecure) {
    Write-Step "4" "PASS" "Cookies Secure OK con HTTPS"
} else {
    Write-Step "4" "PASS" "Cookies no-Secure (adecuado para http:// via Tailscale)"
}

$running = $false
$procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if (@($procs).Count -gt 0) { $running = $true }
$svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") { $running = $true }
if ($running) {
    Write-Step "5" "PASS" "mon-red en ejecucion"
} else {
    Write-Step "5" "FAIL" "mon-red detenido. Arranca: ops.ps1 run  (o servicio MON-RED)"
}

# needs_setup via auth status (best-effort)
try {
    $stUrl = "http://127.0.0.1:$portVal/api/auth/status"
    $r = Invoke-WebRequest -Uri $stUrl -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
    $sj = $r.Content | ConvertFrom-Json
    if ($sj.needs_setup) {
        Write-Step "6" "WARN" "needs_setup=true: crea el admin SOLO en el servidor (http://127.0.0.1:$portVal). Remoto no puede completar setup."
    } else {
        Write-Step "6" "PASS" "Setup admin ya hecho (login remoto posible)"
    }
} catch {
    Write-Step "6" "WARN" "No se pudo leer /api/auth/status (servidor caido o puerto distinto)"
}

$fw = Get-FirewallCoverage -Port $portVal
if ($fw -eq "Full") {
    Write-Step "7" "PASS" "Firewall TCP $portVal incluye Public (o Any)"
} elseif ($fw -eq "Partial") {
    Write-Step "7" "WARN" "Hay regla TCP $portVal pero sin Public (Tailscale suele ser Public)"
    if ($OpenFirewall) {
        if (Ensure-FirewallRule -Port $portVal) {
            Write-Step "7b" "PASS" "Regla MON-RED remote-access creada/actualizada (Domain,Private,Public)"
        } else {
            Write-Step "7b" "FAIL" "Se necesita admin. Reabre PowerShell como Administrador y: ops.ps1 remote-access -OpenFirewall"
        }
    } else {
        Write-Host "       Siguiente: ops.ps1 remote-access -OpenFirewall (como Administrador)" -ForegroundColor Yellow
    }
} elseif ($fw -eq "None") {
    Write-Step "7" "FAIL" "Sin regla firewall inbound TCP $portVal"
    if ($OpenFirewall) {
        if (Ensure-FirewallRule -Port $portVal) {
            Write-Step "7b" "PASS" "Regla creada (Domain,Private,Public)"
        } else {
            Write-Step "7b" "FAIL" "Se necesita admin. PowerShell Administrador: ops.ps1 remote-access -OpenFirewall"
        }
    } else {
        Write-Host "       Siguiente: ops.ps1 remote-access -OpenFirewall (como Administrador)" -ForegroundColor Yellow
    }
} else {
    Write-Step "7" "WARN" "No se pudo inspeccionar firewall (permisos?). Verifica a mano TCP $portVal + Public"
}

$tsExe = Get-TailscaleExe
$tsIp = $null
if ($tsExe) {
    Write-Step "8" "PASS" "Tailscale CLI: $tsExe"
    $tsIp = Get-TailscaleIPv4 -TailscaleExe $tsExe
} else {
    $tsIp = Get-TailscaleIPv4 -TailscaleExe $null
    if ($tsIp) {
        Write-Step "8" "WARN" "Tailscale CLI no en PATH; se detecto IP mesh $tsIp"
    } else {
        Write-Step "8" "FAIL" "Tailscale no detectado. Instala https://tailscale.com/download e inicia sesion en este PC servidor."
    }
}

if ($tsIp) {
    Write-Step "9" "PASS" "IP Tailscale/VPN mesh: $tsIp"
} else {
    Write-Step "9" "FAIL" "Sin IP mesh. En el servidor: abre Tailscale y conecta (tailscale up)."
}

$loopHealth = "http://127.0.0.1:$portVal/health"
if (Test-HealthUrl $loopHealth) {
    Write-Step "10" "PASS" "GET $loopHealth -> ok"
} else {
    Write-Step "10" "FAIL" "GET $loopHealth fallo (arranca mon-red / revisa DB)"
}

if ($tsIp) {
    $meshHealth = "${scheme}://${tsIp}:$portVal/health"
    if (Test-HealthUrl $meshHealth) {
        Write-Step "11" "PASS" "GET $meshHealth -> ok"
    } else {
        Write-Step "11" "FAIL" "GET $meshHealth fallo (firewall Public / bind / TLS)"
    }
} else {
    Write-Step "11" "FAIL" "Sin IP mesh; no se puede probar alcance remoto"
}

$dns = Get-TailscaleDnsName -TailscaleExe $tsExe
$canonicalHost = $null
if ($dns) { $canonicalHost = $dns }
elseif ($tsIp) { $canonicalHost = $tsIp }

if ($canonicalHost) {
    $url = "${scheme}://${canonicalHost}:$portVal"
    Write-Step "12" "PASS" "URL para el tecnico: $url"
    Write-Host ""
    Write-Host "  >>> Copia esta URL y enviasela al tecnico (con Tailscale conectado):" -ForegroundColor Green
    Write-Host "  $url" -ForegroundColor Green
    Write-Host ""
    if ($dns -and $tsIp) {
        Write-Host "  Alternativa por IP: ${scheme}://${tsIp}:$portVal" -ForegroundColor DarkGray
        Write-Host "  No mezcles MagicDNS e IP a mitad de sesion (cookies por host)." -ForegroundColor DarkGray
    }
} else {
    Write-Step "12" "FAIL" "No hay URL para imprimir"
}

Write-Step "13" "INFO" "Limites: setup admin y /api/local solo en el servidor | no abras 8440 a Internet | IPv4 Tailscale | RDP a PCs solo si la mesh llega a esas IPs"
Write-Host "       Doc: docs\ACCESO-REMOTO.md | Distinto del 'remote' TeamViewer/RDP a equipos en el panel." -ForegroundColor DarkGray

Write-Host ""
if ($script:FailCount -gt 0) {
    Write-Host ("remote-access: {0} FAIL, {1} WARN - corrige y vuelve a ejecutar." -f $script:FailCount, $script:WarnCount) -ForegroundColor Red
    exit 1
}
Write-Host ("remote-access: OK ({0} WARN). Tecnico: Tailscale + URL de arriba + login panel." -f $script:WarnCount) -ForegroundColor Green
exit 0
