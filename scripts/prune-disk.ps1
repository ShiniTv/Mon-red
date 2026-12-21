# INTERNAL — preferir: .\ops.ps1 prune [-WhatIf] -BuildArtifacts -OldBackups ...
# Libera espacio de MON-RED sin borrar la base operativa ni el .exe.
# Uso (desde la raíz del repo):
#   powershell -ExecutionPolicy Bypass -File .\ops.ps1 prune -WhatIf -BuildArtifacts -OldBackups -OrphanMedia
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
    # Cache unificada (compilar.ps1 / build-release.ps1)
    $total += Remove-DirSafe (Join-Path $root "build") "build\ (cache de compilacion)"
    # Restos antiguos (antes de unificar en build\)
    $total += Remove-DirSafe (Join-Path $root "backend\target") "backend\target (legado)"
    $total += Remove-DirSafe (Join-Path $root "agent\target") "agent\target (legado)"
    $total += Remove-DirSafe (Join-Path $root "target") "target\ (legado)"
    $total += Remove-DirSafe (Join-Path $root "frontend\dist") "frontend\dist (intermedio Vite)"
    $total += Remove-DirSafe (Join-Path $root "frontend\.vite") "frontend\.vite (cache Vite)"
    $tsBuildInfo = Join-Path $root "frontend\tsconfig.tsbuildinfo"
    if (Test-Path -LiteralPath $tsBuildInfo) {
        $tsMb = [Math]::Round((Get-Item -LiteralPath $tsBuildInfo).Length / 1MB, 2)
        if ($WhatIf) {
            Write-Host "  [WhatIf] frontend\tsconfig.tsbuildinfo ~${tsMb} MB" -ForegroundColor Yellow
        } else {
            Remove-Item -LiteralPath $tsBuildInfo -Force -ErrorAction SilentlyContinue
            Write-Host "  OK frontend\tsconfig.tsbuildinfo elimino ~${tsMb} MB" -ForegroundColor Green
        }
        $total += $tsMb
    }
    # Lab CARGO_TARGET_DIR=backend\build\cargo — borra debug (suelen ser varios GB).
    # No toca release\ para no romper un mon-red-server.exe en marcha.
    $dbg = Join-Path $root "backend\build\cargo\debug"
    $total += Remove-DirSafe $dbg "backend\build\cargo\debug (cache lab)"
    Write-Host "  (nota) release-out\ y frontend\node_modules se conservan (usa -NodeModules para node_modules)." -ForegroundColor DarkGray
}

if ($NodeModules) {
    Write-Host "`n[NodeModules]" -ForegroundColor Cyan
    $total += Remove-DirSafe (Join-Path $root "frontend\node_modules") "frontend\node_modules"
}

if ($OldBackups) {
    Write-Host "`n[OldBackups]" -ForegroundColor Cyan
    $rootManual = Join-Path $root "backups-manual"
    if (Test-Path -LiteralPath $rootManual) {
        $total += Prune-KeepNewest $rootManual "*" $ManualKeep "backups-manual (raiz)"
    }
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
    $mediaDir = Join-Path $root "dist\data\media"
    if (-not (Test-Path -LiteralPath $mediaDir)) {
        Write-Host "  (omitido) no existe $mediaDir" -ForegroundColor DarkGray
    } else {
        $tomlPath = Join-Path $root "dist\mon-red.toml"
        if (-not (Test-Path -LiteralPath $tomlPath)) { $tomlPath = Join-Path $root "mon-red.toml" }
        $psql = $null
        $pgDirs = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue | Sort-Object FullName -Descending
        foreach ($d in $pgDirs) {
            $cand = Join-Path $d.FullName "psql.exe"
            if (Test-Path -LiteralPath $cand) { $psql = $cand; break }
        }
        if (-not $psql) {
            $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
            if ($cmd) { $psql = $cmd.Source }
        }
        if (-not $psql -or -not (Test-Path -LiteralPath $tomlPath)) {
            Write-Host "  (omitido) OrphanMedia requiere psql.exe y dist\mon-red.toml. No se borro nada." -ForegroundColor Yellow
        } else {
            $raw = Get-Content -LiteralPath $tomlPath -Raw
            if ($raw -notmatch '(?m)^\s*url\s*=\s*"postgres(?:ql)?://([^:@/]+)(?::([^@/]*))?@([^:/?#]+)(?::(\d+))?/([^?#]+)"') {
                Write-Host "  (omitido) No se pudo leer [database].url en $tomlPath. No se borro nada." -ForegroundColor Yellow
            } else {
                $dbUser = [System.Uri]::UnescapeDataString($Matches[1])
                $dbPass = if ($Matches[2]) { [System.Uri]::UnescapeDataString($Matches[2]) } else { "" }
                $dbHost = $Matches[3]
                $dbPort = if ($Matches[4]) { $Matches[4] } else { "5432" }
                $dbName = [System.Uri]::UnescapeDataString($Matches[5])
                $prevPass = $env:PGPASSWORD
                $hadPrev = Test-Path Env:PGPASSWORD
                if ($dbPass) { $env:PGPASSWORD = $dbPass }
                try {
                    $listed = & $psql -h $dbHost -p $dbPort -U $dbUser -d $dbName -X -v ON_ERROR_STOP=1 -t -A -c "SELECT storage_path FROM service_media WHERE storage_path IS NOT NULL AND storage_path != '' UNION SELECT thumb_path FROM service_media WHERE thumb_path IS NOT NULL AND thumb_path != '';" 2>&1
                    $exitCode = $LASTEXITCODE
                } finally {
                    if ($hadPrev) { $env:PGPASSWORD = $prevPass } else { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
                }
                if ($exitCode -ne 0) {
                    Write-Host "  (omitido) Error consultando service_media en PostgreSQL (exit $exitCode). No se borro nada." -ForegroundColor Yellow
                } else {
                    $known = New-Object 'System.Collections.Generic.HashSet[string]'
                    foreach ($line in $listed) {
                        if ($line) { [void]$known.Add(($line -replace '\\', '/').Trim()) }
                    }
                    $files = Get-ChildItem -LiteralPath $mediaDir -Recurse -File -ErrorAction SilentlyContinue
                    $orphans = @()
                    foreach ($f in $files) {
                        $rel = $f.FullName.Substring($mediaDir.Length).TrimStart('\', '/').Replace('\', '/')
                        # Proteger logos de empresa/sistema (no se registran en service_media)
                        if ($rel -like 'company/*') { continue }
                        if (-not $known.Contains($rel)) { $orphans += $f }
                    }
                    $mb = if ($orphans.Count) { [Math]::Round(($orphans | Measure-Object Length -Sum).Sum / 1MB, 2) } else { 0 }
                    if ($WhatIf) {
                        Write-Host ("  [WhatIf] {0} - {1} huerfano(s) ~{2} MB (company/ protegido)" -f $mediaDir, $orphans.Count, $mb) -ForegroundColor Yellow
                        foreach ($o in $orphans) { Write-Host ("    - " + $o.FullName.Substring($mediaDir.Length).TrimStart('\', '/')) -ForegroundColor DarkYellow }
                        $total += $mb
                    } else {
                        foreach ($o in $orphans) { Remove-Item -LiteralPath $o.FullName -Force -ErrorAction SilentlyContinue }
                        Write-Host ("  OK {0} - elimino {1} ~{2} MB (company/ protegido)" -f $mediaDir, $orphans.Count, $mb) -ForegroundColor Green
                        $total += $mb
                    }
                }
            }
        }
    }
}

Write-Host "`nTotal estimado liberable/liberado: ~$total MB" -ForegroundColor Cyan
if ($WhatIf) {
    Write-Host "Ejecuta sin -WhatIf para aplicar." -ForegroundColor Yellow
}
