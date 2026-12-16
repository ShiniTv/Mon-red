# Añade wrappers pg_* (Docker monred-pg) al PATH de la sesión.
# Uso: . .\scripts\pg-tools-path.ps1
# Los .cmd viven en scripts/pg-bin/ (pg_dump → stdout; pg_restore ← stdin).
$bin = Join-Path $PSScriptRoot "pg-bin"
if (-not (Test-Path (Join-Path $bin "pg_dump.cmd"))) {
    throw "Falta $bin\pg_dump.cmd"
}
$env:Path = "$bin;$env:Path"
$env:MON_RED_PG_BIN = $bin
Write-Host "PATH += $bin ; MON_RED_PG_BIN=$bin"