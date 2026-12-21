# Arranque en modo desarrollo (hot reload backend Rust + frontend Vite).
# Preferir: ops.ps1 dev | Modo-Dev-MON-RED.cmd
# Compatible con Windows PowerShell 5.1 sin BOM (ASCII-only).
#
# Notas criticas:
# - Backend corre con WorkingDirectory = dist\ y --manifest-path backend\Cargo.toml
#   para que las rutas relativas data\ y data.key de dist\mon-red.toml se resuelvan
#   en dist\ y NO creen una backend\data.key nueva.
# - CARGO_TARGET_DIR se fija en build\cargo para no ensuciar backend\target.
# - Si falta frontend\dist, se compila una vez porque backend usa RustEmbed.

[CmdletBinding()]
param(
    [switch]$NoBackend,
    [switch]$NoFrontend,
    [switch]$StopExisting
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "panel-runtime.ps1")
$DistDir = Join-Path $Root "dist"
$DistToml = Join-Path $DistDir "mon-red.toml"
$BackendManifest = Join-Path $Root "backend\Cargo.toml"
$FrontendDir = Join-Path $Root "frontend"
$FrontendDist = Join-Path $FrontendDir "dist"
$CargoTarget = Join-Path $Root "build\cargo"

function Write-Step([string]$Msg) { Write-Host "-> $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg) { Write-Host "  [OK] $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "  [WARN] $Msg" -ForegroundColor Yellow }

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

Write-Host "=== MON-RED - modo desarrollo ===" -ForegroundColor Cyan
Write-Host "Root: $Root"

if (-not (Test-Path -LiteralPath $DistToml)) {
    throw "Falta $DistToml. Copia config.example.toml a dist\mon-red.toml primero."
}

if (-not $NoBackend) {
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        throw "No se encontro cargo en PATH."
    }
    if (-not (Test-Path -LiteralPath $BackendManifest)) {
        throw "No se encontro $BackendManifest"
    }
    $procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
    if ($procs) {
        if ($StopExisting) {
            Write-Warn "Deteniendo instancia previa de mon-red..."
            $procs | Stop-Process -Force
            Start-Sleep -Seconds 1
        } else {
            throw "mon-red ya esta corriendo. Detenlo con Detener-MON-RED.cmd o pasa -StopExisting."
        }
    }

    # Verificar PostgreSQL
    $dbHost = "127.0.0.1"
    $dbPort = 5432
    $raw = Get-Content -LiteralPath $DistToml -Raw
    if ($raw -match 'url\s*=\s*"postgres(?:ql)?://[^"@]+@([^:/"]+):(\d+)/') {
        $dbHost = $Matches[1]
        $dbPort = [int]$Matches[2]
    }
    if (-not (Test-TcpPort -TargetHost $dbHost -Port $dbPort)) {
        if ($dbHost -in @("127.0.0.1", "localhost")) {
            $svcs = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue
            foreach ($s in $svcs) {
                if ($s.Status -ne "Running") {
                    try {
                        Write-Step "Iniciando servicio $($s.Name)..."
                        Start-Service -Name $s.Name -ErrorAction Stop
                    } catch {
                        Write-Warn "No se pudo iniciar $($s.Name) sin permisos elevados."
                    }
                }
            }
            Start-Sleep -Seconds 2
        }
        if (-not (Test-TcpPort -TargetHost $dbHost -Port $dbPort)) {
            throw "PostgreSQL no responde en ${dbHost}:${dbPort}. Inicia postgresql-x64-16 primero."
        }
    }
    Write-Ok "PostgreSQL accesible en ${dbHost}:${dbPort}"
}

if ((-not $NoFrontend) -or (-not $NoBackend)) {
    $needNodeModules = -not (Test-Path -LiteralPath (Join-Path $FrontendDir "node_modules"))
    $needFrontendDist = (-not $NoBackend) -and (-not (Test-Path -LiteralPath $FrontendDist) -or ((Get-ChildItem -LiteralPath $FrontendDist -Force -ErrorAction SilentlyContinue).Count -eq 0))

    if ($needNodeModules -or $needFrontendDist -or (-not $NoFrontend)) {
        if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
            throw "No se encontro npm en PATH."
        }
    }

    if ($needNodeModules) {
        Write-Step "Instalando dependencias de frontend (npm install)..."
        Push-Location $FrontendDir
        try {
            npm install
            if ($LASTEXITCODE -ne 0) { throw "npm install fallo ($LASTEXITCODE)" }
        } finally {
            Pop-Location
        }
        Write-Ok "frontend\node_modules listo"
    }

    if ($needFrontendDist) {
        Write-Step "Generando frontend\dist inicial (requerido por RustEmbed)..."
        Push-Location $FrontendDir
        try {
            npm run build
            if ($LASTEXITCODE -ne 0) { throw "npm run build fallo ($LASTEXITCODE)" }
        } finally {
            Pop-Location
        }
        Write-Ok "frontend\dist listo"
    }
}

$pgBins = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -ExpandProperty FullName
$pgPathPrefix = if ($pgBins) { ($pgBins -join ";") + ";" } else { "" }

if (-not $NoBackend) {
    New-Item -ItemType Directory -Force -Path $CargoTarget | Out-Null
    $backendCmd = @"
`$Host.UI.RawUI.WindowTitle = 'MON-RED DEV - Backend (Rust)'
`$env:CARGO_TARGET_DIR = '$CargoTarget'
`$env:MON_RED_CONFIG = '$DistToml'
`$env:Path = '$pgPathPrefix' + `$env:Path
Write-Host 'Backend DEV - CWD: $DistDir' -ForegroundColor Cyan
Write-Host 'Config: $DistToml' -ForegroundColor DarkGray
cargo run --manifest-path '$BackendManifest'
"@
    Start-Process powershell -WorkingDirectory $DistDir -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $backendCmd)
    Write-Ok "Ventana de backend iniciada (CWD=$DistDir)"
}

if (-not $NoFrontend) {
    $frontendCmd = @"
`$Host.UI.RawUI.WindowTitle = 'MON-RED DEV - Frontend (Vite)'
Write-Host 'Frontend DEV - CWD: $FrontendDir' -ForegroundColor Cyan
npm run dev
"@
    Start-Process powershell -WorkingDirectory $FrontendDir -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $frontendCmd)
    Write-Ok "Ventana de frontend iniciada (npm run dev)"
}

if (Test-LoopbackHijacked -Port 5173) {
    Write-Warn "127.0.0.1:5173 esta ocupado por otro proceso. Vite puede no verse en localhost."
    $owner5173 = Get-LoopbackOwnerLabel -Port 5173
    if ($owner5173) { Write-Warn "Quien ocupa 5173: $owner5173" }
    Write-Warn "En Cursor: Terminal > Ports > Stop Forwarding Port en 5173."
}
if (Test-LoopbackHijacked -Port 8440) {
    Write-Warn "127.0.0.1:8440 esta ocupado por otro proceso. El panel local puede mostrar otra version."
    $lan = Get-MonRedLanIPv4
    if ($lan) { Write-Warn "Usa http://${lan}:8440 para el backend real." }
}

Write-Host ""
Write-Host "Modo dev iniciado. Cierra las ventanas abiertas para detenerlo." -ForegroundColor Green
