# MON-RED - orquestador unico (Windows). Preferir esto frente a scripts internos.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 build
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 start   # Docker+PG+mon-red (recomendado)
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 run
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 preflight [-DataDir ...]
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes [-DataDir ...]
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes [-DataDir ...]
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune [-WhatIf] [-BuildArtifacts] ...
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 clean-install -ConfirmYes [-WhatIf] [-KeepBackendData]
#
# Doble clic (raiz): Iniciar-MON-RED.cmd | Detener-MON-RED.cmd | Limpiar-caches-MON-RED.cmd
# Guia: docs\ARRANQUE-Y-LIMPIEZA.md
#
# Rutas de data:
#   portable  -> dist\data
#   servicio  -> C:\ProgramData\MON-RED\data  (pasar -DataDir)
#   cargo run -> backend\data  (solo con -DataDir explicito)

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("doctor", "build", "start", "stop", "run", "preflight", "reset-admin", "factory-reset", "prune", "clean-install", "help", "")]
    [string]$Command = "",

    [switch]$ConfirmYes,
    [string]$DataDir = "",
    [switch]$WhatIf,
    [switch]$BuildArtifacts,
    [switch]$NodeModules,
    [switch]$OldBackups,
    [switch]$OrphanMedia,
    [switch]$KeepBackendData,
    [switch]$NoBrowser,
    [switch]$SkipDocker,
    [switch]$StopPostgres
)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
if (-not $Root) { $Root = (Get-Location).Path }

function Show-Help {
    Write-Host "MON-RED ops - puerta unica de operacion (Windows)"
    Write-Host ""
    Write-Host "  doctor          Diagnostico (exe, data, procesos, servicio, preflight)"
    Write-Host "  build           Compilar release -> dist\  (compilar.ps1)"
    Write-Host "  start           Arranque COMPLETO: Docker + Postgres + mon-red (+ navegador)"
    Write-Host "  stop            Detener mon-red (-StopPostgres para parar compose)"
    Write-Host "  run             Arrancar portable clasico (sin levantar Docker)"
    Write-Host "  preflight       mon-red.exe --preflight"
    Write-Host "  reset-admin     Nivel A: recrear admin (conserva inventario). Requiere -ConfirmYes"
    Write-Host "  factory-reset   Nivel B: wipe data + rota mon-red.key. Requiere -ConfirmYes"
    Write-Host "  prune           Nivel C: liberar disco (prune-disk.ps1)"
    Write-Host "  clean-install   Wipe fuerte: caches + dist\data SIN archive duplicado"
    Write-Host ""
    Write-Host "Ejemplos:"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 start"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 build"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes"
    Write-Host ""
    Write-Host "Doble clic: Iniciar-MON-RED.cmd | Detener-MON-RED.cmd | Limpiar-caches-MON-RED.cmd"
    Write-Host "Guia: docs\ARRANQUE-Y-LIMPIEZA.md"
    Write-Host "Data: dist\data (portable) != data\ (lab) != ProgramData (servicio)."
}

function Get-DefaultDataDir {
    if ($DataDir) { return $DataDir }
    return (Join-Path $Root "dist\data")
}

function Get-MonRedExe {
    $candidates = @(
        (Join-Path $Root "dist\mon-red.exe"),
        (Join-Path $Root "dist\mon-red-server.exe")
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }
    return $null
}

function Test-MonRedRunning {
    $procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
    return @($procs).Count -gt 0
}

function Test-MonRedService {
    $svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -eq "Running") { return $true }
    $task = Get-ScheduledTask -TaskName "MON-RED" -ErrorAction SilentlyContinue
    if ($task -and $task.State -eq "Running") { return $true }
    return $false
}

function Assert-Stopped {
    if (Test-MonRedRunning) {
        throw "Deten mon-red.exe antes de continuar (proceso activo)."
    }
    if (Test-MonRedService) {
        throw "El servicio/tarea MON-RED esta activo. Detenlo (services.msc / Task Scheduler) antes de reset."
    }
}

function Invoke-Doctor {
    Write-Host "=== MON-RED doctor ===" -ForegroundColor Cyan
    Write-Host "Root: $Root"

    $node = Get-Command node -ErrorAction SilentlyContinue
    $cargo = Get-Command cargo -ErrorAction SilentlyContinue
    if ($node) {
        Write-Host ("Node:  " + $node.Source)
    } else {
        Write-Host "Node:  no encontrado (solo hace falta para build/dev)"
    }
    if ($cargo) {
        Write-Host ("Cargo: " + $cargo.Source)
    } else {
        Write-Host "Cargo: no encontrado (solo hace falta para build/dev)"
    }

    $exe = Get-MonRedExe
    if ($exe) {
        Write-Host "Exe:   $exe" -ForegroundColor Green
    } else {
        Write-Host "Exe:   no hay dist\mon-red.exe - ejecuta: ops.ps1 build" -ForegroundColor Yellow
    }

    $dd = Get-DefaultDataDir
    Write-Host "Data:  $dd"
    if (Test-Path (Join-Path $dd "mon-red.db")) {
        Write-Host "       mon-red.db presente" -ForegroundColor Green
    } else {
        Write-Host "       sin mon-red.db (arranque una vez para crearla)" -ForegroundColor DarkGray
    }
    if (Test-Path (Join-Path $dd "mon-red.key")) {
        Write-Host "       mon-red.key presente"
    }
    if (Test-Path (Join-Path $dd ".factory-reset-pending")) {
        Write-Host "       FLAG factory-reset pendiente - rearranca mon-red" -ForegroundColor Yellow
    }

    $backendDb = Join-Path $Root "backend\data\mon-red.db"
    if (Test-Path $backendDb) {
        Write-Host "Nota:  tambien existe backend\data (dev). Credenciales != portable." -ForegroundColor Yellow
    }

    if (Test-MonRedRunning) {
        Write-Host "Proc:  mon-red CORRIENDO" -ForegroundColor Yellow
    } else {
        Write-Host "Proc:  detenido"
    }
    if (Test-MonRedService) {
        Write-Host "Svc:   MON-RED activo" -ForegroundColor Yellow
    } else {
        Write-Host "Svc:   no activo / no instalado"
    }

    $pf = Join-Path $dd "preflight-last.json"
    if (Test-Path $pf) {
        try {
            $j = Get-Content $pf -Raw | ConvertFrom-Json
            if ($j.ok) {
                Write-Host "Preflight last: OK" -ForegroundColor Green
            } else {
                Write-Host "Preflight last: FAIL - revisa $pf" -ForegroundColor Red
            }
        } catch {
            Write-Host "Preflight last: no legible ($pf)"
        }
    } else {
        Write-Host "Preflight last: (ninguno)"
    }
    Write-Host "Doctor listo." -ForegroundColor Cyan
}

function Invoke-Build {
    $script = Join-Path $Root "compilar.ps1"
    if (-not (Test-Path $script)) { throw "No existe compilar.ps1" }
    & powershell -ExecutionPolicy Bypass -File $script
}

function Invoke-Run {
    $probar = Join-Path $Root "probar.ps1"
    if (Test-Path $probar) {
        & powershell -ExecutionPolicy Bypass -File $probar
        return
    }
    $exe = Get-MonRedExe
    if (-not $exe) { throw "No hay dist\mon-red.exe. Ejecuta ops.ps1 build primero." }
    Push-Location (Split-Path $exe)
    try {
        & $exe
    } finally {
        Pop-Location
    }
}

function Invoke-Start {
    $script = Join-Path $Root "scripts\iniciar-sistema.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\iniciar-sistema.ps1" }
    $scriptArgs = @()
    if ($NoBrowser) { $scriptArgs += "-NoBrowser" }
    if ($SkipDocker) { $scriptArgs += "-SkipDocker" }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Invoke-Stop {
    $script = Join-Path $Root "scripts\detener-sistema.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\detener-sistema.ps1" }
    $scriptArgs = @()
    if ($StopPostgres) { $scriptArgs += "-StopPostgres" }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Resolve-ExeForData {
    param([string]$Dir)
    $parent = Split-Path -Parent $Dir
    $beside = Join-Path $parent "mon-red.exe"
    if (Test-Path $beside) { return $beside }
    $exe = Get-MonRedExe
    if ($exe) { return $exe }
    throw "No se encontro mon-red.exe (dist\ o junto a DataDir)."
}

function Invoke-Preflight {
    $dd = Get-DefaultDataDir
    $exe = Resolve-ExeForData -Dir $dd
    $exeDir = Split-Path $exe
    Write-Host "Preflight con $exe (data=$dd)" -ForegroundColor Cyan
    Push-Location $exeDir
    try {
        if ($DataDir) {
            $env:MON_RED_DB_PATH = (Join-Path $DataDir "mon-red.db")
        }
        & $exe --preflight
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        if ($DataDir) { Remove-Item Env:MON_RED_DB_PATH -ErrorAction SilentlyContinue }
        Pop-Location
    }
}

function Invoke-ResetAdmin {
    if (-not $ConfirmYes) {
        Write-Host "Nivel A - borra users/sessions/overrides/shifts; conserva inventario." -ForegroundColor Yellow
        Write-Host "Uso: ops.ps1 reset-admin -ConfirmYes [-DataDir ...]" -ForegroundColor Cyan
        exit 1
    }
    Assert-Stopped
    $dd = Get-DefaultDataDir
    $exe = Resolve-ExeForData -Dir $dd
    $exeDir = Split-Path $exe
    Write-Host "reset-admin -> $dd" -ForegroundColor Cyan
    Push-Location $exeDir
    try {
        if ($DataDir) {
            $env:MON_RED_DB_PATH = (Join-Path $DataDir "mon-red.db")
        } elseif (-not (Test-Path (Join-Path $exeDir "data\mon-red.db"))) {
            $env:MON_RED_DB_PATH = (Join-Path $dd "mon-red.db")
        }
        & $exe --reset-admin
        if ($LASTEXITCODE -ne 0) { throw "reset-admin fallo (exit $LASTEXITCODE)" }
    } finally {
        Remove-Item Env:MON_RED_DB_PATH -ErrorAction SilentlyContinue
        Pop-Location
    }
    Write-Host "Listo. Arranca: ops.ps1 run  -> http://127.0.0.1:8440 (setup admin)." -ForegroundColor Green
}

function Invoke-FactoryReset {
    if (-not $ConfirmYes) {
        Write-Host "Nivel B - archiva y borra DB/media/backups/mon-red.key." -ForegroundColor Yellow
        Write-Host "Uso: ops.ps1 factory-reset -ConfirmYes [-DataDir ...]" -ForegroundColor Cyan
        exit 1
    }
    Assert-Stopped
    $script = Join-Path $Root "scripts\factory-reset.ps1"
    $scriptArgs = @("-ConfirmYes")
    if ($DataDir) { $scriptArgs += @("-DataDir", $DataDir) }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    Write-Host "Siguiente: edita organization_name en mon-red.toml, luego ops.ps1 run + setup admin." -ForegroundColor Cyan
}


function Invoke-CleanInstall {
    $script = Join-Path $Root "scripts\clean-install.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\clean-install.ps1" }
    $scriptArgs = @()
    if ($ConfirmYes) { $scriptArgs += "-ConfirmYes" }
    if ($WhatIf) { $scriptArgs += "-WhatIf" }
    if ($KeepBackendData) { $scriptArgs += "-KeepBackendData" }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Invoke-Prune {
    $script = Join-Path $Root "scripts\prune-disk.ps1"
    $scriptArgs = @()
    if ($WhatIf) { $scriptArgs += "-WhatIf" }
    if ($BuildArtifacts) { $scriptArgs += "-BuildArtifacts" }
    if ($NodeModules) { $scriptArgs += "-NodeModules" }
    if ($OldBackups) { $scriptArgs += "-OldBackups" }
    if ($OrphanMedia) { $scriptArgs += "-OrphanMedia" }
    if ($scriptArgs.Count -eq 0) {
        Write-Host "Indica al menos un modo: -BuildArtifacts -OldBackups -OrphanMedia -NodeModules (y/o -WhatIf)" -ForegroundColor Yellow
        exit 1
    }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
}

if (-not $Command -or $Command -eq "help") {
    Show-Help
    exit 0
}

switch ($Command) {
    "doctor" { Invoke-Doctor }
    "build" { Invoke-Build }
    "start" { Invoke-Start }
    "stop" { Invoke-Stop }
    "run" { Invoke-Run }
    "preflight" { Invoke-Preflight }
    "reset-admin" { Invoke-ResetAdmin }
    "factory-reset" { Invoke-FactoryReset }
    "prune" { Invoke-Prune }
    "clean-install" { Invoke-CleanInstall }
    default { Show-Help; exit 1 }
}
