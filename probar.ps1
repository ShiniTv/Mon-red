# MON-RED — Arrancar el sistema portable para probar
#
# Uso (desde la raíz del proyecto):
#   powershell -ExecutionPolicy Bypass -File .\probar.ps1
#
# Requisito: haber compilado antes con .\compilar.ps1

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$exe = Join-Path $root "dist\mon-red.exe"

if (-not (Test-Path $exe)) {
    Write-Host "No existe dist\mon-red.exe" -ForegroundColor Red
    Write-Host "Primero compila:" -ForegroundColor Yellow
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\compilar.ps1" -ForegroundColor Yellow
    exit 1
}

Write-Host "Arrancando MON-RED desde dist\ ..." -ForegroundColor Cyan
Write-Host "Panel: http://127.0.0.1:8440" -ForegroundColor Green
Write-Host "Deja esta ventana abierta. Ctrl+C para detener." -ForegroundColor DarkGray
Write-Host ""

Set-Location (Join-Path $root "dist")
& .\mon-red.exe @args
