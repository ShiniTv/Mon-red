# Arranque completo MON-RED (Postgres nativo o Docker + servidor + navegador).
# Preferir: ops.ps1 start   o   doble clic en Iniciar-MON-RED.cmd
# ASCII-only para compatibilidad con Windows PowerShell 5.1 sin BOM.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\scripts\iniciar-sistema.ps1
#   powershell -ExecutionPolicy Bypass -File .\scripts\iniciar-sistema.ps1 -NoBrowser
#   powershell -ExecutionPolicy Bypass -File .\scripts\iniciar-sistema.ps1 -SkipDocker

[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [switch]$SkipDocker,
    [switch]$NoStopExisting
)

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
. (Join-Path $PSScriptRoot "panel-runtime.ps1")

function Write-Step([string]$Msg) { Write-Host "-> $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg) { Write-Host "  $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "  $Msg" -ForegroundColor Yellow }

function Add-PostgresToolsToPath {
    $added = $false
    $pgInstallBins = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending
    foreach ($dir in $pgInstallBins) {
        if ($env:Path -notlike "*$($dir.FullName)*") {
            $env:Path = "$($dir.FullName);$env:Path"
        }
        $added = $true
    }
    $pgBin = Join-Path $Root "scripts\pg-bin"
    if (Test-Path $pgBin) {
        if ($env:Path -notlike "*$pgBin*") {
            $env:Path = "$env:Path;$pgBin"
        }
        if (-not $added) {
            $env:MON_RED_PG_BIN = $pgBin
        }
        $added = $true
    }
    return $added
}

function Resolve-MonRedExe {
    $candidates = @(
        (Join-Path $Root "dist\mon-red.exe"),
        (Join-Path $Root "dist\mon-red-server.exe"),
        (Join-Path $Root "build\cargo\release\mon-red-server.exe"),
        (Join-Path $Root "backend\build\cargo\release\mon-red-server.exe"),
        (Join-Path $Root "target\release\mon-red-server.exe")
    ) | Where-Object { Test-Path $_ }

    if (-not $candidates -or $candidates.Count -eq 0) {
        throw @"
No hay binario MON-RED.
Compila primero:
  powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
"@
    }

    return $candidates |
        ForEach-Object { Get-Item $_ } |
        Sort-Object @{ Expression = { $_.LastWriteTime }; Descending = $true }, @{ Expression = { if ($_.DirectoryName -eq (Join-Path $Root "dist")) { 1 } else { 0 } }; Descending = $true } |
        Select-Object -First 1 -ExpandProperty FullName
}

function Resolve-RuntimeLayout([string]$ExePath) {
    $exeDir = Split-Path -Parent $ExePath
    $distDir = Join-Path $Root "dist"
    $distToml = Join-Path $distDir "mon-red.toml"
    $rootToml = Join-Path $Root "mon-red.toml"
    $exampleToml = Join-Path $Root "config.example.toml"

    # Si el ejecutable corre desde dist\ y tiene su propio mon-red.toml, usar dist\ como CWD
    # para conservar dist\data (logos, evidencias, preflight y respaldos).
    if ($exeDir -eq $distDir -and (Test-Path $distToml)) {
        return @{ WorkDir = $distDir; ConfigPath = $distToml }
    }
    if (-not (Test-Path $rootToml)) {
        if (-not (Test-Path $exampleToml)) { throw "Falta config.example.toml" }
        Copy-Item $exampleToml $rootToml
        Write-Warn "Creado mon-red.toml desde config.example.toml - revisa [database].url"
    }
    return @{ WorkDir = $Root; ConfigPath = $rootToml }
}

function Get-DatabaseTarget([string]$TomlPath) {
    $dbHost = "127.0.0.1"
    $dbPort = 5432
    if (Test-Path $TomlPath) {
        $raw = Get-Content -LiteralPath $TomlPath -Raw -ErrorAction SilentlyContinue
        if ($raw -match 'url\s*=\s*"postgres(?:ql)?://[^"@]+@([^:/"]+):(\d+)/') {
            $dbHost = $Matches[1]
            $dbPort = [int]$Matches[2]
        }
    }
    return @{ Host = $dbHost; Port = $dbPort }
}

function Test-TcpPort([string]$TargetHost, [int]$Port, [int]$TimeoutMs = 900) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($iar) | Out-Null
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Ensure-NativePostgresService([string]$TargetHost, [int]$Port) {
    if (Test-TcpPort -TargetHost $TargetHost -Port $Port) { return $true }

    if ($TargetHost -in @("127.0.0.1", "localhost")) {
        $svcs = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue
        foreach ($svc in $svcs) {
            if ($svc.Status -ne "Running") {
                try {
                    Write-Step "Iniciando servicio Windows $($svc.Name)..."
                    Start-Service -Name $svc.Name -ErrorAction Stop
                } catch {
                    Write-Warn "No se pudo iniciar $($svc.Name) sin permisos elevados: $($_.Exception.Message)"
                }
            }
        }
        $deadline = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadline) {
            if (Test-TcpPort -TargetHost $TargetHost -Port $Port) { return $true }
            Start-Sleep -Milliseconds 600
        }
    }
    return $false
}

function Ensure-DockerDesktop {
    $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $dockerCmd) {
        throw @"
PostgreSQL no esta escuchando y Docker Desktop no esta instalado.
Inicia el servicio de PostgreSQL (postgresql-x64-16) o instala Docker Desktop.
"@
    }

    & docker info 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { return }

    $exe = @(
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
        "${env:ProgramFiles(x86)}\Docker\Docker\Docker Desktop.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1

    if (-not $exe) {
        throw @"
Docker no responde y no se encontro Docker Desktop.
Inicia PostgreSQL nativo o revisa [database].url en mon-red.toml.
"@
    }

    Write-Step "Iniciando Docker Desktop..."
    Start-Process $exe | Out-Null
    $deadline = (Get-Date).AddMinutes(3)
    do {
        Start-Sleep -Seconds 4
        & docker info 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Ok "Docker listo"
            return
        }
    } while ((Get-Date) -lt $deadline)
    throw "Docker Desktop no quedo listo a tiempo. Abrelo a mano y reintenta."
}

Write-Host "=== MON-RED - arranque del sistema ===" -ForegroundColor Cyan
Write-Host "Root: $Root"

Add-PostgresToolsToPath | Out-Null
$exe = Resolve-MonRedExe
$layout = Resolve-RuntimeLayout -ExePath $exe
$env:MON_RED_CONFIG = $layout.ConfigPath
$dbTarget = Get-DatabaseTarget -TomlPath $layout.ConfigPath

if ($SkipDocker) {
    Write-Warn "SkipDocker: se asume PostgreSQL disponible en $($dbTarget.Host):$($dbTarget.Port)"
} elseif (Ensure-NativePostgresService -TargetHost $dbTarget.Host -Port $dbTarget.Port) {
    Write-Ok "PostgreSQL nativo activo en $($dbTarget.Host):$($dbTarget.Port) (sin Docker)"
} else {
    Ensure-DockerDesktop
    Write-Step "Postgres (docker compose)..."
    & docker compose -f (Join-Path $Root "docker-compose.pg.yml") up -d | Out-Null
    $deadline = (Get-Date).AddMinutes(2)
    $h = $null
    do {
        $h = & docker inspect --format="{{.State.Health.Status}}" monred-pg 2>$null
        if ($h -eq "healthy") { break }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    if ($h -ne "healthy") { throw "monred-pg no healthy ($h). Revisa Docker o PostgreSQL." }
    Write-Ok "monred-pg healthy"
}

Write-Ok "Binario: $exe"
Write-Ok "Config:  $($layout.ConfigPath)"

if (-not $NoStopExisting) {
    Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $layout.WorkDir "data\backups"), (Join-Path $layout.WorkDir "data\media") | Out-Null

$p = Start-Process -FilePath $exe -WorkingDirectory $layout.WorkDir -PassThru
Write-Ok "mon-red pid=$($p.Id)  cwd=$($layout.WorkDir)"

$port = 8440
$tomlRaw = Get-Content -LiteralPath $layout.ConfigPath -Raw -ErrorAction SilentlyContinue
if ($tomlRaw -match '(?m)^port\s*=\s*(\d+)') {
    $port = [int]$Matches[1]
}

$ready = $false
$deadline = (Get-Date).AddSeconds(12)
while ((Get-Date) -lt $deadline) {
    if (-not (Get-Process -Id $p.Id -ErrorAction SilentlyContinue)) {
        throw @"
mon-red se cerro al arrancar (pid $($p.Id)).
Revisa $($layout.ConfigPath) [database].url y que PostgreSQL este activo en $($dbTarget.Host):$($dbTarget.Port).
"@
    }
    $ours = @(Get-PortListeners -Port $port | Where-Object { $_.OwningProcess -eq $p.Id })
    if ($ours.Count -gt 0) {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 500
}

if (-not $ready) {
    Write-Warn "Proceso vivo pero aun no responde :$port - espera 2-3 s y abre el panel."
} else {
    Write-Ok "Escuchando en :$port (pid $($p.Id))"
}

$waStart = Join-Path $Root "integrations\whatsapp-webjs\arrancar-fondo.ps1"
if (Test-Path -LiteralPath $waStart) {
    Write-Step "Puente WhatsApp..."
    try {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $waStart
    } catch {
        Write-Warn "No se pudo arrancar el puente WhatsApp: $($_.Exception.Message)"
    }
}

$panel = Resolve-MonRedPanelUrl -Port $port -ExpectedPid $p.Id
Write-PanelAccessReport -Panel $panel -Port $port
Write-Host "Panel: $($panel.Url)" -ForegroundColor Green
if ($panel.LanUrl -and $panel.Url -ne $panel.LanUrl) {
    Write-Host "LAN:   $($panel.LanUrl)" -ForegroundColor DarkGray
}

if (-not $NoBrowser) {
    Start-Process $panel.Url
}

Write-Host "Listo. Detener: ops.ps1 stop  o  Detener-MON-RED.cmd" -ForegroundColor DarkGray
