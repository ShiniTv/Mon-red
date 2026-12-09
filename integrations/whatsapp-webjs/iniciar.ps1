# Arranca el puente WhatsApp (whatsapp-web.js) para MON-RED
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
Set-Location $here

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js no está instalado o no está en el PATH." -ForegroundColor Red
    exit 1
}

# Si ya hay un puente respondiendo, no duplicar
try {
    $st = Invoke-RestMethod -Uri "http://127.0.0.1:3001/status" -TimeoutSec 2
    Write-Host "El puente ya está en marcha (ready=$($st.ready))." -ForegroundColor Green
    Write-Host "Status: http://127.0.0.1:3001/status" -ForegroundColor Cyan
    if ($st.account) { Write-Host "Cuenta: $($st.account.pushname) $($st.account.user)" -ForegroundColor DarkGray }
    exit 0
} catch {
    # no corre aún
}

if (-not (Test-Path "$here\.env")) {
    if (Test-Path "$here\.env.example") {
        $apiKey = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
        @"
PORT=3001
AUTHENTICATION_API_KEY=$apiKey
HEADLESS=false
"@ | Set-Content "$here\.env" -Encoding UTF8
        Write-Host "Se creó .env con API key nueva." -ForegroundColor Yellow
    } else {
        throw "Falta .env"
    }
}

if (-not (Test-Path "$here\node_modules\whatsapp-web.js")) {
    Write-Host "Instalando dependencias npm (primera vez, puede tardar)..." -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$apiLine = (Get-Content "$here\.env" | Where-Object { $_ -match '^AUTHENTICATION_API_KEY=' } | Select-Object -First 1)
Write-Host "Arrancando whatsapp-web.js..." -ForegroundColor Cyan
Write-Host "Deja esta ventana abierta." -ForegroundColor Yellow
Write-Host "Status: http://127.0.0.1:3001/status" -ForegroundColor Green
Write-Host "URL MON-RED: http://127.0.0.1:3001/message/sendText/monred" -ForegroundColor Green
if ($apiLine) { Write-Host $apiLine -ForegroundColor DarkGray }
Write-Host ""

node server.js
