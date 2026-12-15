# Compila frontend + backend + agente y genera el paquete portable en dist/
# Preferible: usar .\compilar.ps1 desde la raíz (mismo flujo, mensajes más claros).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

# Toda la cache de Rust va a build\cargo (fuente queda limpia).
# Se puede sobrescribir con la variable de entorno CARGO_TARGET_DIR.
if (-not $env:CARGO_TARGET_DIR) {
    $env:CARGO_TARGET_DIR = Join-Path $root "build\cargo"
}
$cargoTarget = $env:CARGO_TARGET_DIR
New-Item -ItemType Directory -Force -Path $cargoTarget | Out-Null

Write-Host "[1/4] Compilando frontend React + TypeScript..." -ForegroundColor Cyan
Push-Location "$root\frontend"
try {
    # Siempre sincronizar deps: un node_modules viejo puede faltar paquetes nuevos
    # (p. ej. lucide / morphicons) y el build falla con TS2307.
    Write-Host "      npm install (sincronizar dependencias)..." -ForegroundColor DarkGray
    npm install
    if ($LASTEXITCODE -ne 0) { throw "Falló npm install (código $LASTEXITCODE)" }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Falló npm run build (código $LASTEXITCODE)" }
} finally {
    Pop-Location
}

Write-Host "[2/4] Compilando backend Rust (release con frontend embebido)..." -ForegroundColor Cyan
Write-Host "      Cache cargo: $cargoTarget" -ForegroundColor DarkGray
Push-Location "$root\backend"
try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) { throw "Falló cargo build backend (código $LASTEXITCODE)" }
} finally {
    Pop-Location
}

Write-Host "[3/4] Compilando agente ligero mon-red-agent (release)..." -ForegroundColor Cyan
Push-Location "$root\agent"
try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) { throw "Falló cargo build agent (código $LASTEXITCODE)" }
} finally {
    Pop-Location
}

Write-Host "[4/4] Generando paquete portable en dist/..." -ForegroundColor Cyan
$distDir = "$root\dist"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$serverSrc = Join-Path $cargoTarget "release\mon-red-server.exe"
$agentSrc = Join-Path $cargoTarget "release\mon-red-agent.exe"

if (-not (Test-Path $serverSrc)) {
    throw "No se generó mon-red-server.exe en $serverSrc"
}
if (-not (Test-Path $agentSrc)) {
    throw "No se generó mon-red-agent.exe en $agentSrc"
}

Copy-Item -Path $serverSrc -Destination "$distDir\mon-red.exe" -Force
Copy-Item -Path $agentSrc -Destination "$distDir\mon-red-agent.exe" -Force
if (-not (Test-Path "$distDir\mon-red.toml")) {
    Copy-Item -Path "$root\config.example.toml" -Destination "$distDir\mon-red.toml"
}
# Licencia de desarrollo/entrega si existe en la raíz del repo
$rootLic = Join-Path $root "license.lic"
if (Test-Path $rootLic) {
    Copy-Item -Path $rootLic -Destination "$distDir\license.lic" -Force
    Write-Host "      license.lic -> dist\" -ForegroundColor DarkGray
}

$serverMb = [Math]::Round((Get-Item "$distDir\mon-red.exe").Length / 1MB, 2)
$agentMb = [Math]::Round((Get-Item "$distDir\mon-red-agent.exe").Length / 1MB, 2)
Write-Host "Listo: $distDir\mon-red.exe ($serverMb MB) y $distDir\mon-red-agent.exe ($agentMb MB)" -ForegroundColor Green
Write-Host "Uso: cd dist; .\mon-red.exe  →  http://127.0.0.1:8440" -ForegroundColor Green
