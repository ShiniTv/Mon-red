# Detiene y elimina el servicio/tarea MON-RED (conserva datos por defecto).
param(
    [string]$InstallDir = "C:\ProgramData\MON-RED",
    [string]$ServiceName = "MON-RED",
    [switch]$RemoveData
)

$ErrorActionPreference = "Continue"

$nssm = Get-Command nssm -ErrorAction SilentlyContinue
if ($nssm) {
    & nssm stop $ServiceName 2>$null
    & nssm remove $ServiceName confirm 2>$null
}

Unregister-ScheduledTask -TaskName $ServiceName -Confirm:$false -ErrorAction SilentlyContinue

Get-Process -Name "mon-red","mon-red-server" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

if ($RemoveData -and (Test-Path (Join-Path $InstallDir "data"))) {
    Remove-Item -Recurse -Force (Join-Path $InstallDir "data") -ErrorAction SilentlyContinue
    Write-Host "Datos eliminados en $InstallDir\data"
} else {
    Write-Host "Datos conservados en $InstallDir\data (usa -RemoveData para borrarlos)."
}
