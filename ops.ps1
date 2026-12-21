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
    [ValidateSet("doctor", "build", "start", "stop", "run", "dev", "package", "db-check", "db-backup", "preflight", "reset-admin", "factory-reset", "prune", "clean-install", "help", "")]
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
    [switch]$StopPostgres,
    [switch]$NoBackend,
    [switch]$NoFrontend,
    [switch]$StopExisting
)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
if (-not $Root) { $Root = (Get-Location).Path }

function Show-Help {
    Write-Host "MON-RED ops - puerta unica de operacion (Windows)"
    Write-Host ""
    Write-Host "  doctor          Diagnostico (Postgres, dist\, clave, herramientas, preflight)"
    Write-Host "  build           Compilar release -> dist\  (compilar.ps1)"
    Write-Host "  start           Arranque COMPLETO: Postgres nativo/Docker + mon-red (+ navegador)"
    Write-Host "  stop            Detener mon-red (-StopPostgres para parar compose)"
    Write-Host "  run             Arrancar portable clasico (sin levantar Docker)"
    Write-Host "  dev             Modo desarrollo: backend Rust + frontend Vite (hot reload)"
    Write-Host "  package         Generar ZIP portable limpio en release-out\ (sin secretos)"
    Write-Host "  db-check        Verificar PostgreSQL, tablas, migraciones y tipos"
    Write-Host "  db-backup       Respaldo manual pg_dump -Fc en backups-manual\"
    Write-Host "  preflight       mon-red.exe --preflight"
    Write-Host "  reset-admin     Nivel A: recrear admin (conserva inventario). Requiere -ConfirmYes"
    Write-Host "  factory-reset   Nivel B: wipe data + rota data.key. Requiere -ConfirmYes"
    Write-Host "  prune           Nivel C: liberar disco (prune-disk.ps1)"
    Write-Host "  clean-install   Wipe fuerte: caches + dist\data SIN archive duplicado"
    Write-Host ""
    Write-Host "Ejemplos:"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 start"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 stop"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 doctor"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 db-check"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 db-backup"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 dev [-StopExisting]"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 build"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 package"
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia"
    Write-Host ""
    Write-Host "Doble clic (raiz):"
    Write-Host "  Iniciar-MON-RED.cmd | Detener-MON-RED.cmd | Verificar-BD-MON-RED.cmd | Respaldar-BD-MON-RED.cmd"
    Write-Host "  Modo-Dev-MON-RED.cmd | Compilar-MON-RED.cmd | Empaquetar-Instalador-MON-RED.cmd | Limpiar-caches-MON-RED.cmd"
    Write-Host "Guia: docs\OPERACION-LOCAL.md  |  docs\README.md"
    Write-Host "Data: dist\data (runtime) != ProgramData (servicio). BD principal: PostgreSQL 16."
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

    Write-Host "`n[Herramientas]" -ForegroundColor Cyan
    foreach ($tool in @("git", "cargo", "rustc", "node", "npm")) {
        $cmd = Get-Command $tool -ErrorAction SilentlyContinue
        if ($cmd) {
            Write-Host ("  {0,-8} {1}" -f $tool, $cmd.Source) -ForegroundColor Green
        } else {
            Write-Host ("  {0,-8} no encontrado" -f $tool) -ForegroundColor Yellow
        }
    }
    foreach ($pgTool in @("psql.exe", "pg_dump.exe")) {
        $found = $null
        $pgDirs = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue | Sort-Object FullName -Descending
        foreach ($d in $pgDirs) {
            $cand = Join-Path $d.FullName $pgTool
            if (Test-Path -LiteralPath $cand) { $found = $cand; break }
        }
        if (-not $found) {
            $cmd = Get-Command $pgTool -ErrorAction SilentlyContinue
            if ($cmd) { $found = $cmd.Source }
        }
        if ($found) {
            Write-Host ("  {0,-8} {1}" -f $pgTool.Replace(".exe",""), $found) -ForegroundColor Green
        } else {
            Write-Host ("  {0,-8} no encontrado (opcional; requerido para db-check/backup)" -f $pgTool.Replace(".exe","")) -ForegroundColor Yellow
        }
    }

    Write-Host "`n[Runtime dist\]" -ForegroundColor Cyan
    $exe = Get-MonRedExe
    if ($exe) {
        $exeInfo = Get-Item -LiteralPath $exe
        Write-Host ("  Exe:    {0} ({1} MB, {2})" -f $exe, [Math]::Round($exeInfo.Length / 1MB, 2), $exeInfo.LastWriteTime) -ForegroundColor Green
    } else {
        Write-Host "  Exe:    no hay dist\mon-red.exe - ejecuta: ops.ps1 build" -ForegroundColor Yellow
    }

    $distToml = Join-Path $Root "dist\mon-red.toml"
    $dbHost = "127.0.0.1"
    $dbPort = 5432
    if (Test-Path -LiteralPath $distToml) {
        Write-Host "  Config: $distToml" -ForegroundColor Green
        $raw = Get-Content -LiteralPath $distToml -Raw -ErrorAction SilentlyContinue
        if ($raw -match 'url\s*=\s*"postgres(?:ql)?://[^"@]+@([^:/"]+):(\d+)/([^"?]+)') {
            $dbHost = $Matches[1]
            $dbPort = [int]$Matches[2]
            Write-Host ("  BD URL: postgres://{0}:{1}/{2}" -f $dbHost, $dbPort, $Matches[3])
        }
    } else {
        Write-Host "  Config: FALTA $distToml" -ForegroundColor Red
    }

    $dataKey = Join-Path $Root "dist\data.key"
    if (Test-Path -LiteralPath $dataKey) {
        $kh = (Get-FileHash -LiteralPath $dataKey -Algorithm SHA256).Hash.Substring(0, 12)
        Write-Host "  Clave:  $dataKey (SHA256: $kh...)" -ForegroundColor Green
    } else {
        Write-Host "  Clave:  FALTA $dataKey (se creara una nueva al arrancar)" -ForegroundColor Yellow
    }

    $dd = Get-DefaultDataDir
    Write-Host "  Data:   $dd"
    $bkpCount = (Get-ChildItem -LiteralPath (Join-Path $dd "backups") -File -ErrorAction SilentlyContinue).Count
    $mediaCount = (Get-ChildItem -LiteralPath (Join-Path $dd "media") -Recurse -File -ErrorAction SilentlyContinue).Count
    $manualCount = (Get-ChildItem -LiteralPath (Join-Path $Root "backups-manual") -File -ErrorAction SilentlyContinue).Count
    Write-Host ("  Backups auto: {0}  |  Backups manual (raiz): {1}  |  Media archivos: {2}" -f $bkpCount, $manualCount, $mediaCount)
    if (Test-Path -LiteralPath (Join-Path $dd ".factory-reset-pending")) {
        Write-Host "  FLAG factory-reset pendiente - rearranca mon-red" -ForegroundColor Yellow
    }

    Write-Host "`n[PostgreSQL]" -ForegroundColor Cyan
    $pgSvcs = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue
    if ($pgSvcs) {
        foreach ($s in $pgSvcs) {
            $color = if ($s.Status -eq "Running") { "Green" } else { "Yellow" }
            Write-Host ("  Servicio {0}: {1}" -f $s.Name, $s.Status) -ForegroundColor $color
        }
    } else {
        Write-Host "  Sin servicio Windows postgresql* (Docker o remoto)" -ForegroundColor DarkGray
    }
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($dbHost, $dbPort, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(1000, $false)) {
            $client.EndConnect($iar) | Out-Null
            Write-Host "  Puerto ${dbHost}:${dbPort}: ACCESIBLE" -ForegroundColor Green
        } else {
            Write-Host "  Puerto ${dbHost}:${dbPort}: NO RESPONDE" -ForegroundColor Red
        }
    } catch {
        Write-Host "  Puerto ${dbHost}:${dbPort}: NO RESPONDE" -ForegroundColor Red
    } finally {
        $client.Dispose()
    }

    Write-Host "`n[Procesos y estado]" -ForegroundColor Cyan
    $runtimeHelper = Join-Path $Root "scripts\panel-runtime.ps1"
    if (Test-Path -LiteralPath $runtimeHelper) { . $runtimeHelper }

    $monProcs = @(Get-CimInstance Win32_Process -Filter "Name='mon-red.exe' OR Name='mon-red-server.exe'" -ErrorAction SilentlyContinue)
    if ($monProcs.Count -gt 0) {
        foreach ($mp in $monProcs) {
            $inside = $mp.ExecutablePath -and ($mp.ExecutablePath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase))
            $color = if ($inside) { "Yellow" } else { "Red" }
            Write-Host ("  Proc:   {0} pid={1}" -f $mp.ExecutablePath, $mp.ProcessId) -ForegroundColor $color
            if (-not $inside) {
                Write-Host "  AVISO: mon-red no corre desde esta carpeta. Usa Iniciar-MON-RED.cmd de Documents\Mon-red." -ForegroundColor Red
            }
        }
        $panelPort = 8440
        $distTomlDoctor = Join-Path $Root "dist\mon-red.toml"
        if (Test-Path -LiteralPath $distTomlDoctor) {
            $tomlDoctor = Get-Content -LiteralPath $distTomlDoctor -Raw -ErrorAction SilentlyContinue
            if ($tomlDoctor -match '(?m)^port\s*=\s*(\d+)') { $panelPort = [int]$Matches[1] }
        }
        if (Get-Command Resolve-MonRedPanelUrl -ErrorAction SilentlyContinue) {
            $panel = Resolve-MonRedPanelUrl -Port $panelPort -ExpectedPid ([int]$monProcs[0].ProcessId)
            Write-PanelAccessReport -Panel $panel -Port $panelPort
            Write-Host ("  Panel:  {0}" -f $panel.Url) -ForegroundColor Green
        }
    } else {
        Write-Host "  Proc:   detenido"
    }
    if (Test-MonRedService) {
        Write-Host "  Svc:    MON-RED activo" -ForegroundColor Yellow
    } else {
        Write-Host "  Svc:    no activo / no instalado"
    }

    $pf = Join-Path $dd "preflight-last.json"
    if (Test-Path -LiteralPath $pf) {
        try {
            $j = Get-Content -LiteralPath $pf -Raw | ConvertFrom-Json
            if ($j.ok) {
                Write-Host "  Preflight last: OK" -ForegroundColor Green
            } else {
                Write-Host "  Preflight last: FAIL - revisa $pf" -ForegroundColor Red
            }
        } catch {
            Write-Host "  Preflight last: no legible ($pf)"
        }
    } else {
        Write-Host "  Preflight last: (ninguno)"
    }
    Write-Host "`nDoctor listo. Para validar migraciones y tablas: .\ops.ps1 db-check" -ForegroundColor Cyan
}

function Invoke-Build {
    Assert-Stopped
    $script = Join-Path $Root "compilar.ps1"
    if (-not (Test-Path $script)) { throw "No existe compilar.ps1" }
    & powershell -ExecutionPolicy Bypass -File $script
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Invoke-Dev {
    $script = Join-Path $Root "scripts\iniciar-dev.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\iniciar-dev.ps1" }
    $scriptArgs = @()
    if ($NoBackend) { $scriptArgs += "-NoBackend" }
    if ($NoFrontend) { $scriptArgs += "-NoFrontend" }
    if ($StopExisting) { $scriptArgs += "-StopExisting" }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Invoke-Package {
    $script = Join-Path $Root "scripts\empaquetar-portable.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\empaquetar-portable.ps1" }
    & powershell -ExecutionPolicy Bypass -File $script
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

function Invoke-DbCheck {
    param([switch]$WithBackup)
    $script = Join-Path $Root "scripts\verificar-bd.ps1"
    if (-not (Test-Path $script)) { throw "No existe scripts\verificar-bd.ps1" }
    $scriptArgs = @()
    if ($WithBackup) { $scriptArgs += "-Backup" }
    & powershell -ExecutionPolicy Bypass -File $script @scriptArgs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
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
    "dev" { Invoke-Dev }
    "package" { Invoke-Package }
    "db-check" { Invoke-DbCheck }
    "db-backup" { Invoke-DbCheck -WithBackup }
    "preflight" { Invoke-Preflight }
    "reset-admin" { Invoke-ResetAdmin }
    "factory-reset" { Invoke-FactoryReset }
    "prune" { Invoke-Prune }
    "clean-install" { Invoke-CleanInstall }
    default { Show-Help; exit 1 }
}
