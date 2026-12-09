# MON-RED — Compilar el sistema (comando principal)
#
# Uso (desde la raíz del proyecto):
#   powershell -ExecutionPolicy Bypass -File .\compilar.ps1
#
# Qué hace:
#   1) Compila frontend + backend + agente
#   2) Deja los .exe listos en dist\
#   3) La basura de compilación va a build\ (no ensucia el código fuente)
#
# Después de compilar, para probar:
#   powershell -ExecutionPolicy Bypass -File .\probar.ps1

$ErrorActionPreference = "Stop"
& "$PSScriptRoot\scripts\build-release.ps1"
if ($LASTEXITCODE -ne 0 -and $null -ne $LASTEXITCODE) {
    exit $LASTEXITCODE
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  COMPILACION LISTA" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host "  Sistema listo:  dist\mon-red.exe" -ForegroundColor White
Write-Host "  Agente:         dist\mon-red-agent.exe" -ForegroundColor White
Write-Host "  Cache build:    build\  (se puede borrar)" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  Para probar ahora:" -ForegroundColor Cyan
Write-Host "    powershell -ExecutionPolicy Bypass -File .\probar.ps1" -ForegroundColor Yellow
Write-Host "  O manualmente:" -ForegroundColor Cyan
Write-Host "    cd dist" -ForegroundColor Yellow
Write-Host "    .\mon-red.exe" -ForegroundColor Yellow
Write-Host "  Panel: http://127.0.0.1:8440" -ForegroundColor Cyan
Write-Host ""
