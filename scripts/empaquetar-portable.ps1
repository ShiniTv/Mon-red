# Genera un paquete ZIP portable y limpio para instalar MON-RED en otro equipo.
# NUNCA incluye data.key, mon-red.toml, data\, backups-manual\, .env ni .git.
# Preferir: ops.ps1 package | Empaquetar-Instalador-MON-RED.cmd
# Compatible con Windows PowerShell 5.1 sin BOM (ASCII-only).

[CmdletBinding()]
param(
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $Root "dist"
if (-not $OutDir) { $OutDir = Join-Path $Root "release-out" }

$serverExe = Join-Path $DistDir "mon-red.exe"
$agentExe = Join-Path $DistDir "mon-red-agent.exe"

if (-not (Test-Path -LiteralPath $serverExe) -or -not (Test-Path -LiteralPath $agentExe)) {
    throw "Faltan dist\mon-red.exe y/o dist\mon-red-agent.exe. Ejecuta primero: ops.ps1 build"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$stageName = "mon-red-portable-$ts"
$stageDir = Join-Path $OutDir $stageName
$zipPath = Join-Path $OutDir "$stageName.zip"

if (Test-Path -LiteralPath $stageDir) { Remove-Item -LiteralPath $stageDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stageDir, (Join-Path $stageDir "scripts"), (Join-Path $stageDir "docs") | Out-Null

Write-Host "=== MON-RED - empaquetar portable limpio ===" -ForegroundColor Cyan

Copy-Item -LiteralPath $serverExe -Destination (Join-Path $stageDir "mon-red.exe")
Copy-Item -LiteralPath $agentExe -Destination (Join-Path $stageDir "mon-red-agent.exe")

$optionalFiles = @(
    @{ Src = "config.example.toml"; Dst = "config.example.toml" },
    @{ Src = "docker-compose.pg.yml"; Dst = "docker-compose.pg.yml" },
    @{ Src = "scripts\install-windows-service.ps1"; Dst = "scripts\install-windows-service.ps1" },
    @{ Src = "scripts\uninstall-service.ps1"; Dst = "scripts\uninstall-service.ps1" },
    @{ Src = "docs\GUIA-INSTALACION.md"; Dst = "docs\GUIA-INSTALACION.md" },
    @{ Src = "docs\DESPLIEGUE-NATIVO-VS-DOCKER.md"; Dst = "docs\DESPLIEGUE-NATIVO-VS-DOCKER.md" }
)

foreach ($item in $optionalFiles) {
    $srcPath = Join-Path $Root $item.Src
    if (Test-Path -LiteralPath $srcPath) {
        Copy-Item -LiteralPath $srcPath -Destination (Join-Path $stageDir $item.Dst)
    }
}

$readmeText = @"
MON-RED - Paquete portable de instalacion
=========================================
Generado: $ts

Contenido incluido:
- mon-red.exe               Servidor principal (panel web embebido)
- mon-red-agent.exe         Agente ligero para equipos cliente
- config.example.toml       Plantilla de configuracion (SIN secretos)
- docker-compose.pg.yml     PostgreSQL opcional via Docker
- scripts\                  Instalacion/desinstalacion como servicio Windows
- docs\                     Guias de instalacion y despliegue

Pasos rapidos en un equipo nuevo:
1. Instala PostgreSQL 16 (nativo o Docker) y crea usuario/BD (ej. monred).
2. Copia config.example.toml a mon-red.toml en esta misma carpeta.
3. Edita [database].url en mon-red.toml con las credenciales reales del servidor.
   (Cambia la contrasena de ejemplo antes de usar en produccion.)
4. Ejecuta mon-red.exe desde esta carpeta (o instala el servicio Windows).
   Al primer arranque se crearan data.key, data\ y las migraciones en PostgreSQL.
5. Abre http://127.0.0.1:8440 para completar la configuracion del administrador.

IMPORTANTE: Este paquete NO contiene datos ni claves del equipo de origen.
"@
Set-Content -LiteralPath (Join-Path $stageDir "README-INSTALACION.txt") -Value $readmeText -Encoding ASCII

# Verificacion de seguridad: cero archivos sensibles
$forbidden = Get-ChildItem -LiteralPath $stageDir -Recurse -Force | Where-Object {
    $_.Name -like "*.key" -or
    $_.Name -eq "mon-red.toml" -or
    $_.Name -eq ".env" -or
    $_.Name -eq ".git" -or
    $_.Name -eq "data" -or
    $_.Name -eq "backups-manual"
}
if ($forbidden) {
    Remove-Item -LiteralPath $stageDir -Recurse -Force
    throw "Se detectaron archivos sensibles en staging. Empaquetado abortado."
}

if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item -LiteralPath $stageDir -Recurse -Force

$zipInfo = Get-Item -LiteralPath $zipPath
$mb = [Math]::Round($zipInfo.Length / 1MB, 2)
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash

Write-Host "  [OK] Paquete creado: $zipPath ($mb MB)" -ForegroundColor Green
Write-Host "  SHA-256: $hash" -ForegroundColor DarkGray
