# Arranque lab: Postgres Docker + PATH pg_* + mon-red release.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\start-lab.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root

$PgBin = Join-Path $Root "scripts\pg-bin"
$env:Path = "$PgBin;$env:Path"
$env:MON_RED_PG_BIN = $PgBin
$env:MON_RED_CONFIG = Join-Path $Root "mon-red.toml"

Write-Host "→ Postgres (docker compose)..."
docker compose -f docker-compose.pg.yml up -d | Out-Null
$deadline = (Get-Date).AddMinutes(2)
do {
    $h = docker inspect --format="{{.State.Health.Status}}" monred-pg 2>$null
    if ($h -eq "healthy") { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $deadline)
if ($h -ne "healthy") { throw "monred-pg no healthy ($h)" }
Write-Host "  monred-pg healthy"

$exe = Join-Path $Root "backend\build\cargo\release\mon-red-server.exe"
if (-not (Test-Path $exe)) {
    throw "No hay binario release: $exe (cargo build -p mon-red-server --release)"
}

Get-Process mon-red-server -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 1

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data\backups"), (Join-Path $Root "data\media") | Out-Null
# Sin RedirectStandard*: los hijos pg_dump/docker heredan mal los pipes y el proceso puede morir.
$p = Start-Process -FilePath $exe -WorkingDirectory $Root -PassThru -WindowStyle Hidden
Write-Host "→ mon-red pid=$($p.Id)  http://127.0.0.1:8440"
Write-Host "  MON_RED_PG_BIN=$PgBin (pg_dump via Docker)"
