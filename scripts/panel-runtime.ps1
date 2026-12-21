# Helpers de runtime: URL real del panel, dueno del puerto y IP LAN.
# ASCII-only para Windows PowerShell 5.1.
# Dot-source: . (Join-Path $PSScriptRoot "panel-runtime.ps1")

function Get-MonRedLanIPv4 {
    $addrs = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike "127.*" -and
            $_.IPAddress -notlike "169.254.*" -and
            $_.IPAddress -ne "10.255.0.1" -and
            $_.PrefixOrigin -ne "WellKnown"
        })

    $preferred = $addrs | Where-Object { $_.IPAddress -like "192.168.*" } | Select-Object -First 1
    if ($preferred) { return $preferred.IPAddress }

    $ten = $addrs | Where-Object { $_.IPAddress -like "10.*" } | Select-Object -First 1
    if ($ten) { return $ten.IPAddress }

    if ($addrs.Count -gt 0) { return $addrs[0].IPAddress }
    return $null
}

function Get-PortListeners([int]$Port) {
    return @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Get-ProcessLabel([int]$ProcessId) {
    try {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop
        if ($p.ExecutablePath) { return "$($p.Name) pid=$ProcessId $($p.ExecutablePath)" }
        return "$($p.Name) pid=$ProcessId"
    } catch {
        return "pid=$ProcessId"
    }
}

function Test-LoopbackHijacked([int]$Port, [int]$ExpectedPid = 0) {
    $loop = @(Get-PortListeners -Port $Port | Where-Object {
        $_.LocalAddress -in @("127.0.0.1", "::1")
    })
    if ($loop.Count -eq 0) { return $false }

    foreach ($row in $loop) {
        if ($ExpectedPid -gt 0 -and $row.OwningProcess -eq $ExpectedPid) { continue }
        $name = ""
        try { $name = (Get-Process -Id $row.OwningProcess -ErrorAction Stop).ProcessName } catch { }
        if ($name -notin @("mon-red", "mon-red-server")) { return $true }
        if ($ExpectedPid -gt 0 -and $row.OwningProcess -ne $ExpectedPid) { return $true }
    }
    return $false
}

function Get-LoopbackOwnerLabel([int]$Port) {
    $loop = @(Get-PortListeners -Port $Port | Where-Object {
        $_.LocalAddress -in @("127.0.0.1", "::1")
    } | Select-Object -First 1)
    if ($loop.Count -eq 0) { return $null }
    return (Get-ProcessLabel -ProcessId $loop[0].OwningProcess)
}

function Test-MonRedAuthAt([string]$BaseUrl) {
    try {
        $res = Invoke-RestMethod -Uri ($BaseUrl.TrimEnd("/") + "/api/auth/status") -TimeoutSec 4
        # El backend actual publica product_name. Una instancia antigua o ajena no.
        return ($null -ne $res.product_name)
    } catch {
        return $false
    }
}

function Resolve-MonRedPanelUrl([int]$Port, [int]$ExpectedPid = 0) {
    $localUrl = "http://127.0.0.1:$Port"
    $lanIp = Get-MonRedLanIPv4
    $lanUrl = if ($lanIp) { "http://${lanIp}:$Port" } else { $null }

    $hijacked = Test-LoopbackHijacked -Port $Port -ExpectedPid $ExpectedPid
    $localOk = Test-MonRedAuthAt -BaseUrl $localUrl
    $lanOk = $false
    if ($lanUrl) { $lanOk = Test-MonRedAuthAt -BaseUrl $lanUrl }

    if (-not $hijacked -and $localOk) {
        return @{
            Url = $localUrl
            LocalUrl = $localUrl
            LanUrl = $lanUrl
            Hijacked = $false
            Reason = "localhost"
        }
    }

    if ($lanOk) {
        return @{
            Url = $lanUrl
            LocalUrl = $localUrl
            LanUrl = $lanUrl
            Hijacked = $true
            Reason = "lan-fallback"
        }
    }

    return @{
        Url = $localUrl
        LocalUrl = $localUrl
        LanUrl = $lanUrl
        Hijacked = $hijacked
        Reason = "unverified"
    }
}

function Write-PanelAccessReport($Panel, [int]$Port) {
    if ($Panel.Hijacked) {
        Write-Host "  AVISO: 127.0.0.1:$Port no es tu MON-RED local." -ForegroundColor Yellow
        $owner = Get-LoopbackOwnerLabel -Port $Port
        if ($owner) { Write-Host "  Quien ocupa localhost: $owner" -ForegroundColor Yellow }
        Write-Host "  En Cursor: Terminal > Ports, clic derecho en $Port y Stop Forwarding Port." -ForegroundColor Yellow
        if ($Panel.LanUrl) {
            Write-Host "  Abre el panel real en: $($Panel.LanUrl)" -ForegroundColor Green
        }
    }
}
