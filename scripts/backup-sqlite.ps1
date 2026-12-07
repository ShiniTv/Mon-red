# Copia de emergencia de SQLite. El archivo queda en claro.
# El respaldo del servicio (VACUUM INTO) se guarda cifrado como .db.enc y es el que hay que usar.
# Portable-first: si existe dist\data\mon-red.db en el repo, se usa por defecto;
# si no, cae a C:\ProgramData\MON-RED (instalación como servicio).
param(
    [string]$DataDir = "",
    [string]$BackupDir = "",
    [int]$KeepDays = 30
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$portableData = Join-Path $root "dist\data"
$portableDb = Join-Path $portableData "mon-red.db"
$serviceData = "C:\ProgramData\MON-RED\data"
$serviceBackup = "C:\ProgramData\MON-RED\backups"

if (-not $DataDir) {
    if (Test-Path $portableDb) {
        $DataDir = $portableData
    } else {
        $DataDir = $serviceData
    }
}
if (-not $BackupDir) {
    if ($DataDir -eq $portableData -or $DataDir -eq (Resolve-Path $portableData -ErrorAction SilentlyContinue).Path) {
        $BackupDir = Join-Path $DataDir "backups-manual"
    } else {
        $BackupDir = $serviceBackup
    }
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$srcDb = Join-Path $DataDir "mon-red.db"
if (-not (Test-Path $srcDb)) {
    Write-Error "No existe la base de datos en $srcDb"
    exit 1
}

$destDb = Join-Path $BackupDir "mon-red-$stamp.db"
Copy-Item -Path $srcDb -Destination $destDb -Force
if (Test-Path "$srcDb-wal") {
    Copy-Item -Path "$srcDb-wal" -Destination "$destDb-wal" -Force
}

# Limpieza de backups antiguos
$cutoff = (Get-Date).AddDays(-$KeepDays)
Get-ChildItem -Path $BackupDir -Filter "mon-red-*.db*" | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force

Write-Host "Respaldo creado en $destDb" -ForegroundColor Green
