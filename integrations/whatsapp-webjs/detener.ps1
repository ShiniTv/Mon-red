# Detiene el puente whatsapp-web.js (procesos node de este server)
$ErrorActionPreference = "SilentlyContinue"
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'whatsapp-webjs\\server\.js' -or $_.CommandLine -match 'whatsapp-webjs/server\.js' } |
  ForEach-Object {
    Write-Host "Deteniendo PID $($_.ProcessId)"
    Stop-Process -Id $_.ProcessId -Force
  }
Write-Host "Listo."
