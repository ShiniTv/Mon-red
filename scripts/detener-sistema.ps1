# Detiene mon-red (no apaga Postgres/Docker por defecto).
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\detener-sistema.ps1
#      powershell -ExecutionPolicy Bypass -File .\scripts\detener-sistema.ps1 -StopPostgres

[CmdletBinding()]
param(
    [switch]$StopPostgres
)

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent

Write-Host "=== MON-RED — detener ===" -ForegroundColor Cyan
$procs = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if ($procs) {
    $procs | Stop-Process -Force
    Write-Host "  Detenido mon-red ($($procs.Count) proceso(s))" -ForegroundColor Green
} else {
    Write-Host "  mon-red no estaba en ejecución" -ForegroundColor DarkGray
}

if ($StopPostgres) {
    Set-Location $Root
    docker compose -f docker-compose.pg.yml stop 2>$null
    Write-Host "  Postgres (compose) detenido" -ForegroundColor Yellow
} else {
    Write-Host "  Postgres/Docker siguen activos (usa -StopPostgres para pararlos)" -ForegroundColor DarkGray
}
