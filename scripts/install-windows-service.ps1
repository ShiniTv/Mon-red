# Instala MON-RED como servicio 24/7 en Windows (requiere PowerShell como Administrador)
param(
    [string]$InstallDir = "C:\ProgramData\MON-RED",
    [int]$Port = 8440,
    [string]$ServiceName = "MON-RED"
)

$ErrorActionPreference = "Stop"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Error "Ejecuta este script en PowerShell como Administrador para registrar el servicio y la regla de Firewall."
    exit 1
}

$root = Split-Path -Parent $PSScriptRoot
$exeSource = "$root\dist\mon-red.exe"
if (-not (Test-Path $exeSource)) {
    Write-Error "No se encontro $exeSource. Ejecuta primero .\scripts\build-release.ps1"
    exit 1
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path "$InstallDir\data" | Out-Null
Copy-Item -Path $exeSource -Destination "$InstallDir\mon-red.exe" -Force
if (Test-Path "$root\dist\mon-red-agent.exe") {
    Copy-Item -Path "$root\dist\mon-red-agent.exe" -Destination "$InstallDir\mon-red-agent.exe" -Force
}
if (-not (Test-Path "$InstallDir\mon-red.toml")) {
    Copy-Item -Path "$root\config.example.toml" -Destination "$InstallDir\mon-red.toml"
}

& "$PSScriptRoot\install-service.ps1" -InstallDir $InstallDir -Port $Port -ServiceName $ServiceName
