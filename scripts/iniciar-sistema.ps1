# Arranque completo MON-RED (lab/on-prem): Docker Desktop + Postgres + mon-red.
# Preferir: ops.ps1 start   o   doble clic en Iniciar-MON-RED.cmd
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

function Write-Step([string]$Msg) { Write-Host "→ $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg) { Write-Host "  $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "  $Msg" -ForegroundColor Yellow }

function Ensure-DockerDesktop {
    docker info 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { return }

    $exe = @(
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
        "${env:ProgramFiles(x86)}\Docker\Docker\Docker Desktop.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1

    if (-not $exe) {
        throw @"
Docker no responde y no se encontró Docker Desktop.
Instálalo, o usa Postgres nativo y SkipDocker, o edita mon-red.toml [database].url.
"@
    }

    Write-Step "Iniciando Docker Desktop..."
    Start-Process $exe | Out-Null
    $deadline = (Get-Date).AddMinutes(3)
    do {
        Start-Sleep -Seconds 4
        docker info 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Ok "Docker listo"
            return
        }
    } while ((Get-Date) -lt $deadline)
    throw "Docker Desktop no quedó listo a tiempo. Ábrelo a mano y reintenta."
}

function Ensure-Config {
    $toml = Join-Path $Root "mon-red.toml"
    $example = Join-Path $Root "config.example.toml"
    if (-not (Test-Path $toml)) {
        if (-not (Test-Path $example)) { throw "Falta config.example.toml" }
        Copy-Item $example $toml
        Write-Warn "Creado mon-red.toml desde config.example.toml — revisa [database].url"
    }
    $env:MON_RED_CONFIG = $toml
}

function Resolve-MonRedExe {
    # Preferir el más reciente entre dist/ y el release de cargo (evita arrancar un dist SQLite viejo).
    $candidates = @(
        (Join-Path $Root "dist\mon-red.exe"),
        (Join-Path $Root "dist\mon-red-server.exe"),
        (Join-Path $Root "backend\build\cargo\release\mon-red-server.exe"),
        (Join-Path $Root "target\release\mon-red-server.exe")
    ) | Where-Object { Test-Path $_ }

    if (-not $candidates -or $candidates.Count -eq 0) {
        throw @"
No hay binario MON-RED.
Compila primero:
  powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
o lab:
  cargo build -p mon-red-server --release
"@
    }

    return $candidates |
        ForEach-Object { Get-Item $_ } |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1 -ExpandProperty FullName
}

Write-Host "=== MON-RED — arranque del sistema ===" -ForegroundColor Cyan
Write-Host "Root: $Root"

Ensure-Config

$PgBin = Join-Path $Root "scripts\pg-bin"
if (Test-Path $PgBin) {
    $env:Path = "$PgBin;$env:Path"
    $env:MON_RED_PG_BIN = $PgBin
}

if (-not $SkipDocker) {
    Ensure-DockerDesktop
    Write-Step "Postgres (docker compose)..."
    docker compose -f (Join-Path $Root "docker-compose.pg.yml") up -d | Out-Null
    $deadline = (Get-Date).AddMinutes(2)
    $h = $null
    do {
        $h = docker inspect --format="{{.State.Health.Status}}" monred-pg 2>$null
        if ($h -eq "healthy") { break }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    if ($h -ne "healthy") { throw "monred-pg no healthy ($h). Revisa Docker." }
    Write-Ok "monred-pg healthy"
} else {
    Write-Warn "SkipDocker: se asume Postgres ya disponible en mon-red.toml"
}

$exe = Resolve-MonRedExe
Write-Ok "Binario: $exe"

if (-not $NoStopExisting) {
    Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data\backups"), (Join-Path $Root "data\media") | Out-Null

# Siempre raíz del repo + mon-red.toml con Postgres. No usar dist/ como CWD:
# dist\mon-red.toml viejo (SQLite) hacía caer el proceso al instante → ERR_CONNECTION_REFUSED.
$env:MON_RED_CONFIG = Join-Path $Root "mon-red.toml"
$p = Start-Process -FilePath $exe -WorkingDirectory $Root -PassThru -WindowStyle Hidden
Write-Ok "mon-red pid=$($p.Id)  config=$env:MON_RED_CONFIG"

Start-Sleep -Seconds 3
$still = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
if (-not $still) {
    throw @"
mon-red se cerró al arrancar (pid $($p.Id)).
Revisa mon-red.toml [database].url y que Postgres esté healthy.
Recompila si dist\mon-red.exe es antiguo: ops.ps1 build
"@
}

$listening = netstat -ano | Select-String ":8440\s+.*LISTENING"
if (-not $listening) {
    Write-Warn "Proceso vivo pero aún no escucha :8440 — espera 2–3 s y abre el panel."
} else {
    Write-Ok "Escuchando en :8440"
}

Write-Host "Panel: http://127.0.0.1:8440" -ForegroundColor Green

if (-not $NoBrowser) {
    Start-Process "http://127.0.0.1:8440"
}

Write-Host "Listo. Detener: ops.ps1 stop  o  Detener-MON-RED.cmd" -ForegroundColor DarkGray
