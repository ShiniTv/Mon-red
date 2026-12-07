# Fuerza el asistente de primer administrador en la DB del portable (dist/data).
# Conserva inventario, tickets e incidentes. Solo borra users / sessions / rate limits.
# Uso (con mon-red.exe DETENIDO):
#   .\scripts\reset-admin-setup.ps1
# Luego: cd dist; .\mon-red.exe  y abre http://127.0.0.1:8440

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$db = Join-Path $root "dist\data\mon-red.db"
$sqliteCandidates = @(
    (Join-Path $root ".tools\sqlite3.exe"),
    "sqlite3"
)

if (-not (Test-Path $db)) {
    throw "No existe $db. Ejecuta primero el portable desde dist\ para crear la base."
}

$running = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if ($running) {
    throw "Deten mon-red.exe antes de resetear el admin (procesos: $($running.Id -join ', '))."
}

$sqlite = $null
foreach ($c in $sqliteCandidates) {
    if ($c -eq "sqlite3") {
        $cmd = Get-Command sqlite3 -ErrorAction SilentlyContinue
        if ($cmd) { $sqlite = $cmd.Source; break }
    } elseif (Test-Path $c) {
        $sqlite = $c
        break
    }
}
if (-not $sqlite) {
    throw "No se encontro sqlite3.exe. Coloca uno en .tools\sqlite3.exe o en el PATH."
}

$manualDir = Join-Path $root "dist\data\backups-manual"
New-Item -ItemType Directory -Force -Path $manualDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$bak = Join-Path $manualDir "mon-red-before-admin-reset-$stamp.db"
Copy-Item $db $bak -Force
Write-Host "Respaldo: $bak" -ForegroundColor Cyan

# Tope de backups-manual (keep 3 más recientes)
$manualKeep = 3
$manualFiles = Get-ChildItem -LiteralPath $manualDir -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending
if ($manualFiles.Count -gt $manualKeep) {
    $manualFiles | Select-Object -Skip $manualKeep | ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
        Write-Host "Poda backups-manual: $($_.Name)" -ForegroundColor DarkGray
    }
}

& $sqlite $db @"
BEGIN;
DELETE FROM sessions;
DELETE FROM login_rate_limits;
DELETE FROM users;
COMMIT;
"@
if ($LASTEXITCODE -ne 0) { throw "sqlite3 fallo al resetear usuarios." }

Write-Host "Listo: users vacio. Arranca desde dist\ y crea el admin en http://127.0.0.1:8440" -ForegroundColor Green
