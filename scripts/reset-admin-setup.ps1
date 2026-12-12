# INTERNAL — preferir: .\ops.ps1 reset-admin -ConfirmYes
# Nivel A: fuerza el asistente de primer administrador.
# Conserva inventario/tickets. Borra users, sessions, rate limits, overrides, duty_shifts.
# Sin sqlite3 externo: delega en mon-red.exe --reset-admin.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 reset-admin -ConfirmYes
#   powershell -ExecutionPolicy Bypass -File .\scripts\reset-admin-setup.ps1 [-DataDir ...]

[CmdletBinding()]
param(
    [string]$DataDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$ops = Join-Path $root "ops.ps1"
if (-not (Test-Path $ops)) {
    throw "No se encontró ops.ps1 en $root"
}

$args = @("reset-admin", "-ConfirmYes")
if ($DataDir) {
    $args += @("-DataDir", $DataDir)
}
& powershell -ExecutionPolicy Bypass -File $ops @args
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
