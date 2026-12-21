# Arranca el puente WhatsApp en segundo plano. Cerrar esta ventana no lo detiene.
# ASCII-only para Windows PowerShell 5.1.
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
Set-Location $here

function Test-BridgeUp {
    try {
        $null = Invoke-WebRequest -Uri "http://127.0.0.1:3001/health" -UseBasicParsing -TimeoutSec 2
        return $true
    } catch {
        if ($_.Exception.Response) { return $true }
        return $false
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js no esta instalado o no esta en el PATH." -ForegroundColor Red
    exit 1
}

if (Test-BridgeUp) {
    Write-Host "Puente WhatsApp ya esta en marcha." -ForegroundColor Green
    exit 0
}

if (-not (Test-Path "$here\.env")) {
    if (Test-Path "$here\.env.example") {
        $apiKey = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
        @"
PORT=3001
AUTHENTICATION_API_KEY=$apiKey
HEADLESS=true
"@ | Set-Content "$here\.env" -Encoding UTF8
        Write-Host "Se creo .env del puente." -ForegroundColor Yellow
    } else {
        throw "Falta .env"
    }
}

if (-not (Test-Path "$here\node_modules\whatsapp-web.js")) {
    Write-Host "Instalando dependencias npm..." -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$log = Join-Path $here "bridge.log"
$hasSession = Test-Path "$here\.wwebjs_auth"
$headless = if ($hasSession) { "true" } else { "false" }
$cmd = "set HEADLESS=$headless&& node server.js >> `"$log`" 2>&1"
Start-Process -FilePath $env:ComSpec -ArgumentList @("/c", $cmd) -WorkingDirectory $here -WindowStyle Hidden

$deadline = (Get-Date).AddSeconds(25)
do {
    if (Test-BridgeUp) {
        Write-Host "Puente WhatsApp arrancado en segundo plano." -ForegroundColor Green
        exit 0
    }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

Write-Host "El puente se lanzo, pero aun no responde en el puerto 3001. Revisa bridge.log." -ForegroundColor Yellow
exit 0
