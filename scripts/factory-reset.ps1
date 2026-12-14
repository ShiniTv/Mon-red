# INTERNAL — preferir: .\ops.ps1 factory-reset -ConfirmYes
# Factory reset (nivel B) para otra empresa / otra red.
# Conserva mon-red.exe y mon-red.toml. Archiva data; borra DB, media, backups y mon-red.key.
# REQUISITO: mon-red.exe DETENIDO (y servicio MON-RED si aplica).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes
#   powershell -ExecutionPolicy Bypass -File .\scripts\factory-reset.ps1 -ConfirmYes
#   ... -ConfirmYes -DataDir "C:\ProgramData\MON-RED\data"

[CmdletBinding()]
param(
    [switch]$ConfirmYes,
    [string]$DataDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not $ConfirmYes) {
    Write-Host "Factory reset BORRA la base, media, backups y mon-red.key (tras archivar)." -ForegroundColor Yellow
    Write-Host "Preferido: powershell -ExecutionPolicy Bypass -File .\ops.ps1 factory-reset -ConfirmYes" -ForegroundColor Cyan
    exit 1
}

$running = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if ($running) {
    throw "Detén mon-red.exe antes del factory reset (PIDs: $($running.Id -join ', '))."
}
$svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") {
    throw "El servicio MON-RED está Running. Deténlo antes del factory reset."
}

if (-not $DataDir) {
    $DataDir = Join-Path $root "dist\data"
}

if (-not (Test-Path $DataDir)) {
    Write-Host "No hay data en $DataDir — nada que resetear. Arranca una vez para crear la carpeta o indica -DataDir." -ForegroundColor Yellow
    exit 0
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$parent = Split-Path -Parent $DataDir
$archiveName = "archive-pre-reset-$stamp"
$archivePath = Join-Path $parent $archiveName

Write-Host "Archivando $DataDir → $archivePath ..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $parent | Out-Null
Copy-Item -LiteralPath $DataDir -Destination $archivePath -Recurse -Force

$toRemove = @(
    (Join-Path $DataDir "mon-red.db"),
    (Join-Path $DataDir "mon-red.db-wal"),
    (Join-Path $DataDir "mon-red.db-shm"),
    (Join-Path $DataDir "mon-red.key"),
    (Join-Path $DataDir "preflight-last.json"),
    (Join-Path $DataDir ".factory-reset-pending")
)
foreach ($f in $toRemove) {
    if (Test-Path $f) {
        Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
        Write-Host "  borrado $(Split-Path -Leaf $f)" -ForegroundColor Green
    }
}

foreach ($dirName in @("media", "backups", "backups-manual")) {
    $d = Join-Path $DataDir $dirName
    if (Test-Path $d) {
        Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue
        Write-Host "  borrado $dirName\" -ForegroundColor Green
    }
}

Get-ChildItem -LiteralPath $DataDir -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '\.db($|-wal$|-shm$)' -or $_.Name -eq 'preflight-last.json' -or $_.Name -eq 'mon-red.key' } |
    ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
        Write-Host "  borrado $($_.Name)" -ForegroundColor Green
    }

Write-Host ""
Write-Host "Factory reset listo (nivel B)." -ForegroundColor Green
Write-Host "Archivo de seguridad: $archivePath" -ForegroundColor Cyan
Write-Host "Siguiente paso:" -ForegroundColor Cyan
Write-Host "  1) Edita organization_name en mon-red.toml si es otra empresa" -ForegroundColor White
Write-Host "  2) powershell -ExecutionPolicy Bypass -File .\ops.ps1 run" -ForegroundColor White
Write-Host "  3) http://127.0.0.1:8440 → setup admin" -ForegroundColor White
Write-Host "  4) ops.ps1 preflight" -ForegroundColor White
