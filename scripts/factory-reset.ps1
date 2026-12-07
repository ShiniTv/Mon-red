# Factory reset para usar MON-RED en otra empresa / otra red.
# Conserva mon-red.exe y mon-red.toml. Borra DB, media y backups tras archivar data.
# REQUISITO: mon-red.exe DETENIDO.
#
# Uso:
#   .\scripts\factory-reset.ps1 -ConfirmYes
#   .\scripts\factory-reset.ps1 -ConfirmYes -DataDir "C:\ProgramData\MON-RED\data"
# Luego: cd dist; .\mon-red.exe  → asistente de setup

[CmdletBinding()]
param(
    [switch]$ConfirmYes,
    [string]$DataDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not $ConfirmYes) {
    Write-Host "Factory reset BORRA la base, media y backups (tras archivar)." -ForegroundColor Yellow
    Write-Host "Para continuar: .\scripts\factory-reset.ps1 -ConfirmYes" -ForegroundColor Cyan
    exit 1
}

$running = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if ($running) {
    throw "Detén mon-red.exe antes del factory reset (PIDs: $($running.Id -join ', '))."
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

# Wipe contenido operativo; conservar el archivo fuera
$toRemove = @(
    (Join-Path $DataDir "mon-red.db"),
    (Join-Path $DataDir "mon-red.db-wal"),
    (Join-Path $DataDir "mon-red.db-shm"),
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

# Limpiar otros .db residuales en data (excepto nada dentro de archive)
Get-ChildItem -LiteralPath $DataDir -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '\.db($|-wal$|-shm$)' -or $_.Name -eq 'preflight-last.json' } |
    ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
        Write-Host "  borrado $($_.Name)" -ForegroundColor Green
    }

Write-Host ""
Write-Host "Factory reset listo." -ForegroundColor Green
Write-Host "Archivo de seguridad: $archivePath" -ForegroundColor Cyan
Write-Host "Siguiente paso:" -ForegroundColor Cyan
Write-Host "  cd dist" -ForegroundColor White
Write-Host "  .\mon-red.exe" -ForegroundColor White
Write-Host "Abre http://127.0.0.1:8440 y completa el setup (organización + admin)." -ForegroundColor White
