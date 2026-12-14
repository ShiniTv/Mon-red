# INTERNAL — preferir: .\scripts\install-windows-service.ps1 (documentado en ops / GUIA).
# Registra MON-RED como servicio/tarea 24/7 (opcional; el uso normal es dist\mon-red.exe).
param(
    [Parameter(Mandatory = $true)]
    [string]$InstallDir,
    [int]$Port = 8440,
    [string]$ServiceName = "MON-RED"
)

$ErrorActionPreference = "Stop"

$exe = Join-Path $InstallDir "mon-red.exe"
if (-not (Test-Path $exe)) {
    Write-Error "No se encontro $exe"
    exit 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir "data") | Out-Null

$ruleName = "MON-RED Web Panel (TCP $Port)"
if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
    # Public incluido: Tailscale en Windows suele clasificar la interfaz como Public.
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private,Public | Out-Null
    Write-Host "Regla de Firewall creada para TCP $Port."
}

$nssm = Get-Command nssm -ErrorAction SilentlyContinue
if ($nssm) {
    & nssm stop $ServiceName 2>$null
    & nssm remove $ServiceName confirm 2>$null
    & nssm install $ServiceName $exe
    & nssm set $ServiceName AppDirectory $InstallDir
    & nssm set $ServiceName Description "MON-RED: monitoreo, auditoria y mesa de servicio"
    & nssm set $ServiceName Start SERVICE_AUTO_START
    & nssm start $ServiceName
    Write-Host "Servicio Windows '$ServiceName' instalado via NSSM."
} else {
    Unregister-ScheduledTask -TaskName $ServiceName -Confirm:$false -ErrorAction SilentlyContinue
    $action = New-ScheduledTaskAction -Execute $exe -WorkingDirectory $InstallDir
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\SYSTEM" -LogonType ServiceAccount -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
    Register-ScheduledTask -TaskName $ServiceName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $ServiceName
    Write-Host "Tarea de arranque '$ServiceName' registrada como SYSTEM."
}

Write-Host "Panel: http://localhost:$Port"
