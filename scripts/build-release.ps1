# Compila frontend + backend + agente ligero en ejecutables standalone (dist/mon-red.exe y dist/mon-red-agent.exe)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "[1/4] Compilando frontend React + TypeScript..." -ForegroundColor Cyan
Push-Location "$root\frontend"
try {
    if (-not (Test-Path "node_modules")) { npm install }
    npm run build
} finally {
    Pop-Location
}

Write-Host "[2/4] Compilando backend Rust (release con frontend embebido via rust-embed)..." -ForegroundColor Cyan
Push-Location "$root\backend"
try {
    cargo build --release
} finally {
    Pop-Location
}

Write-Host "[3/4] Compilando agente ligero mon-red-agent (release)..." -ForegroundColor Cyan
Push-Location "$root\agent"
try {
    cargo build --release
} finally {
    Pop-Location
}

Write-Host "[4/4] Generando paquete portable en dist/..." -ForegroundColor Cyan
$distDir = "$root\dist"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

# Locate compiled binaries (supports custom CARGO_TARGET_DIR or default target/)
$backendTarget = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "$root\backend\target" }
$agentTarget = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "$root\agent\target" }

Copy-Item -Path "$backendTarget\release\mon-red-server.exe" -Destination "$distDir\mon-red.exe" -Force
Copy-Item -Path "$agentTarget\release\mon-red-agent.exe" -Destination "$distDir\mon-red-agent.exe" -Force
if (-not (Test-Path "$distDir\mon-red.toml")) {
    Copy-Item -Path "$root\config.example.toml" -Destination "$distDir\mon-red.toml"
}

$serverMb = [Math]::Round((Get-Item "$distDir\mon-red.exe").Length / 1MB, 2)
$agentMb = [Math]::Round((Get-Item "$distDir\mon-red-agent.exe").Length / 1MB, 2)
Write-Host "Listo: $distDir\mon-red.exe ($serverMb MB) y $distDir\mon-red-agent.exe ($agentMb MB)" -ForegroundColor Green
Write-Host "Uso: cd dist; .\mon-red.exe  →  http://127.0.0.1:8440 (LAN: http://IP-DEL-SERVIDOR:8440)" -ForegroundColor Green
# Sin instalador: el camino oficial es la carpeta portable dist\
