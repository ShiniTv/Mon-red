# INTERNAL - prefer: .\ops.ps1 clean-install -ConfirmYes
# Wipe fuerte para carpeta liviana + sistema de cero SIN duplicar archive en disco.
# Conserva: codigo del repo, dist\mon-red.exe, dist\mon-red.toml, dist\mon-red-agent.exe
# Borra: build\, targets, node_modules, dist\data, archive-pre-reset-*, backend\data (opcional)
# REQUISITO: mon-red DETENIDO.
# ASCII-only para Windows PowerShell 5.1.

[CmdletBinding()]
param(
    [switch]$ConfirmYes,
    [switch]$WhatIf,
    [switch]$KeepBackendData
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not $ConfirmYes) {
    Write-Host "clean-install borra caches + dist\data (+ archives) SIN copiar archive." -ForegroundColor Yellow
    Write-Host "Uso: powershell -ExecutionPolicy Bypass -File .\ops.ps1 clean-install -ConfirmYes" -ForegroundColor Cyan
    Write-Host "Opcional: -KeepBackendData  (no toca backend\data)" -ForegroundColor DarkGray
    exit 1
}

$running = Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue
if ($running) {
    throw "Deten mon-red.exe antes de clean-install (PIDs: $($running.Id -join ', '))."
}
$svc = Get-Service -Name "MON-RED" -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") {
    throw "El servicio MON-RED esta Running. Detenlo antes de clean-install."
}

function Remove-PathSafe([string]$Path, [string]$Label) {
    if (-not (Test-Path -LiteralPath $Path)) {
        Write-Host ("  skip {0}" -f $Label) -ForegroundColor DarkGray
        return 0
    }
    $mb = 0.0
    try {
        $sum = (Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue |
            Measure-Object -Property Length -Sum).Sum
        if ($sum) { $mb = [Math]::Round($sum / 1MB, 1) }
    } catch { }
    if ($WhatIf) {
        Write-Host ("  [WhatIf] {0} ~{1} MB -> {2}" -f $Label, $mb, $Path) -ForegroundColor Yellow
        return $mb
    }
    Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host ("  borrado {0} (~{1} MB)" -f $Label, $mb) -ForegroundColor Green
    return $mb
}

Write-Host "=== MON-RED clean-install ===" -ForegroundColor Cyan
if ($WhatIf) { Write-Host "(WhatIf: no borra)" -ForegroundColor Yellow }

$total = 0.0

Write-Host "`n[Caches]" -ForegroundColor Cyan
$total += Remove-PathSafe (Join-Path $root "build") "build\"
$total += Remove-PathSafe (Join-Path $root "backend\target") "backend\target"
$total += Remove-PathSafe (Join-Path $root "agent\target") "agent\target"
$total += Remove-PathSafe (Join-Path $root "frontend\node_modules") "frontend\node_modules"
$total += Remove-PathSafe (Join-Path $root "frontend\dist") "frontend\dist"
$total += Remove-PathSafe (Join-Path $root "integrations\whatsapp-webjs\node_modules") "whatsapp node_modules"

Write-Host "`n[Data portable - SIN archive duplicado]" -ForegroundColor Cyan
$dist = Join-Path $root "dist"
$total += Remove-PathSafe (Join-Path $dist "data") "dist\data"
Get-ChildItem -LiteralPath $dist -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.PSIsContainer -and $_.Name -like "archive-pre-reset-*" } |
    ForEach-Object {
        $script:total += Remove-PathSafe $_.FullName $_.Name
    }

if (-not $KeepBackendData) {
    Write-Host "`n[Data dev]" -ForegroundColor Cyan
    $total += Remove-PathSafe (Join-Path $root "backend\data") "backend\data"
}

# Recrear data vacia para el proximo arranque
if (-not $WhatIf) {
    New-Item -ItemType Directory -Force -Path (Join-Path $dist "data") | Out-Null
    Write-Host "  recreado dist\data\ (vacio)" -ForegroundColor DarkGray
}

Write-Host ""
Write-Host ("Total liberado (aprox): {0} MB" -f $total) -ForegroundColor Cyan
Write-Host "Conservado: dist\mon-red.exe, dist\mon-red.toml, codigo del repo." -ForegroundColor DarkGray
Write-Host "Siguiente:" -ForegroundColor Cyan
Write-Host "  1) ops.ps1 build"
Write-Host "  2) ops.ps1 run  -> http://127.0.0.1:8440  (setup admin)"
Write-Host "  3) (Opcional) TeamViewer al PC servidor si un tecnico esta fuera de la LAN"
if ($WhatIf) {
    Write-Host "Ejecuta sin -WhatIf y con -ConfirmYes para aplicar." -ForegroundColor Yellow
}
exit 0
