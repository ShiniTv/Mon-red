# Libera espacio de MON-RED sin borrar la base operativa ni el .exe.
# Uso (desde la raíz del repo):
#   .\scripts\prune-disk.ps1 -WhatIf
#   .\scripts\prune-disk.ps1 -BuildArtifacts
#   .\scripts\prune-disk.ps1 -BuildArtifacts -NodeModules
#   .\scripts\prune-disk.ps1 -OldBackups -ManualKeep 3
#   .\scripts\prune-disk.ps1 -OrphanMedia
#   .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia

[CmdletBinding()]
param(
    [switch]$BuildArtifacts,
    [switch]$NodeModules,
    [switch]$OldBackups,
    [switch]$OrphanMedia,
    [int]$ManualKeep = 3,
    [int]$AutoKeep = 14,
    [switch]$WhatIf
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

function Get-DirSizeMB([string]$Path) {
    if (-not (Test-Path $Path)) { return 0 }
    $bytes = (Get-ChildItem -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue |
        Measure-Object -Property Length -Sum).Sum
    if (-not $bytes) { return 0 }
    return [Math]::Round($bytes / 1MB, 2)
}

function Remove-DirSafe([string]$Path, [string]$Label) {
    if (-not (Test-Path $Path)) {
        Write-Host "  (omitido) $Label — no existe: $Path" -ForegroundColor DarkGray
        return 0
    }
    $mb = Get-DirSizeMB $Path
    if ($WhatIf) {
        Write-Host "  [WhatIf] $Label ~${mb} MB → $Path" -ForegroundColor Yellow
        return $mb
    }
    Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "  OK $Label liberó ~${mb} MB" -ForegroundColor Green
    return $mb
}

function Prune-KeepNewest([string]$Dir, [string]$Filter, [int]$Keep, [string]$Label) {
    if (-not (Test-Path $Dir)) {
        Write-Host "  (omitido) $Label — no existe: $Dir" -ForegroundColor DarkGray
        return 0
    }
    $files = Get-ChildItem -LiteralPath $Dir -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like $Filter } |
        Sort-Object LastWriteTime -Descending
    if ($files.Count -le $Keep) {
        Write-Host ("  {0}: {1} archivo(s), keep={2} - nada que borrar" -f $Label, $files.Count, $Keep) -ForegroundColor DarkGray
        return 0
    }
    $toRemove = $files | Select-Object -Skip $Keep
    $mb = [Math]::Round(($toRemove | Measure-Object Length -Sum).Sum / 1MB, 2)
    if ($WhatIf) {
        Write-Host "  [WhatIf] $Label eliminaría $($toRemove.Count) archivo(s) ~${mb} MB (keep=$Keep)" -ForegroundColor Yellow
        return $mb
    }
    foreach ($f in $toRemove) {
        Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue
    }
    Write-Host "  OK $Label eliminó $($toRemove.Count) archivo(s) ~${mb} MB" -ForegroundColor Green
    return $mb
}

if (-not ($BuildArtifacts -or $OldBackups -or $OrphanMedia -or $NodeModules)) {
    Write-Host "Indica al menos un modo: -BuildArtifacts, -OldBackups, -OrphanMedia (y opcional -NodeModules)." -ForegroundColor Cyan
    Write-Host "Ejemplo: .\scripts\prune-disk.ps1 -BuildArtifacts -WhatIf"
    exit 1
}

$total = 0.0
$modeLabel = if ($WhatIf) { 'MON-RED prune-disk (WhatIf)' } else { 'MON-RED prune-disk' }
Write-Host $modeLabel -ForegroundColor Cyan

if ($BuildArtifacts) {
    Write-Host "`n[BuildArtifacts]" -ForegroundColor Cyan
    Push-Location (Join-Path $root "backend")
    try {
        $before = Get-DirSizeMB (Join-Path $root "backend\target")
        if ($WhatIf) {
            Write-Host "  [WhatIf] cargo clean backend ~${before} MB" -ForegroundColor Yellow
            $total += $before
        } else {
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = "Continue"
            & cargo clean 2>&1 | Out-Null
            $ErrorActionPreference = $prevEap
            Write-Host "  OK backend\target (~${before} MB antes)" -ForegroundColor Green
            $total += $before
        }
    } finally { Pop-Location }

    Push-Location (Join-Path $root "agent")
    try {
        $before = Get-DirSizeMB (Join-Path $root "agent\target")
        if ($WhatIf) {
            Write-Host "  [WhatIf] cargo clean agent ~${before} MB" -ForegroundColor Yellow
            $total += $before
        } else {
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = "Continue"
            & cargo clean 2>&1 | Out-Null
            $ErrorActionPreference = $prevEap
            Write-Host "  OK agent\target (~${before} MB antes)" -ForegroundColor Green
            $total += $before
        }
    } finally { Pop-Location }
}

if ($NodeModules) {
    Write-Host "`n[NodeModules]" -ForegroundColor Cyan
    $total += Remove-DirSafe (Join-Path $root "frontend\node_modules") "frontend\node_modules"
}

if ($OldBackups) {
    Write-Host "`n[OldBackups]" -ForegroundColor Cyan
    $dataCandidates = @(
        (Join-Path $root "dist\data"),
        (Join-Path $root "backend\data")
    )
    foreach ($data in $dataCandidates) {
        if (-not (Test-Path $data)) { continue }
        Write-Host "  data: $data" -ForegroundColor DarkGray
        $autoDir = Join-Path $data "backups"
        $manualDir = Join-Path $data "backups-manual"
        $total += Prune-KeepNewest $autoDir "mon-red-auto-*" $AutoKeep "backups auto"
        $total += Prune-KeepNewest $manualDir "*" $ManualKeep "backups-manual"
    }
}

if ($OrphanMedia) {
    Write-Host "`n[OrphanMedia]" -ForegroundColor Cyan
    $sqliteCandidates = @(
        (Join-Path $root ".tools\sqlite3.exe"),
        "sqlite3"
    )
    $sqlite = $null
    foreach ($c in $sqliteCandidates) {
        if ($c -eq "sqlite3") {
            $cmd = Get-Command sqlite3 -ErrorAction SilentlyContinue
            if ($cmd) { $sqlite = $cmd.Source; break }
        } elseif (Test-Path $c) {
            $sqlite = $c
            break
        }
    }

    $pairs = @(
        @{ Db = (Join-Path $root "dist\data\mon-red.db"); Media = (Join-Path $root "dist\data\media") },
        @{ Db = (Join-Path $root "backend\data\mon-red.db"); Media = (Join-Path $root "backend\data\media") }
    )

    foreach ($p in $pairs) {
        if (-not (Test-Path $p.Media)) { continue }
        if (-not (Test-Path $p.Db)) {
            Write-Host "  (omitido) media sin DB: $($p.Media)" -ForegroundColor DarkGray
            continue
        }
        if (-not $sqlite) {
            Write-Host "  (omitido) OrphanMedia requiere sqlite3.exe (.tools\ o PATH). Usa la UI admin o API." -ForegroundColor Yellow
            break
        }
        $listed = & $sqlite $p.Db "SELECT storage_path FROM service_media UNION SELECT thumb_path FROM service_media WHERE thumb_path IS NOT NULL AND thumb_path != '';"
        $known = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($line in $listed) {
            if ($line) { [void]$known.Add(($line -replace '\\', '/').Trim()) }
        }
        $files = Get-ChildItem -LiteralPath $p.Media -Recurse -File -ErrorAction SilentlyContinue
        $orphans = @()
        foreach ($f in $files) {
            $rel = $f.FullName.Substring($p.Media.Length).TrimStart('\', '/').Replace('\', '/')
            if (-not $known.Contains($rel)) { $orphans += $f }
        }
        $mb = if ($orphans.Count) { [Math]::Round(($orphans | Measure-Object Length -Sum).Sum / 1MB, 2) } else { 0 }
        if ($WhatIf) {
            Write-Host ("  [WhatIf] {0} - {1} huerfano(s) ~{2} MB" -f $p.Media, $orphans.Count, $mb) -ForegroundColor Yellow
            $total += $mb
        } else {
            foreach ($o in $orphans) { Remove-Item -LiteralPath $o.FullName -Force -ErrorAction SilentlyContinue }
            Write-Host ("  OK {0} - elimino {1} ~{2} MB" -f $p.Media, $orphans.Count, $mb) -ForegroundColor Green
            $total += $mb
        }
    }
}

Write-Host "`nTotal estimado liberable/liberado: ~$total MB" -ForegroundColor Cyan
if ($WhatIf) {
    Write-Host "Ejecuta sin -WhatIf para aplicar." -ForegroundColor Yellow
}
