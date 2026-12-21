# Verifica estado de PostgreSQL 16, migraciones (_sqlx_migrations vs backend\migrations_pg)
# y realiza respaldo manual opcional con pg_dump -Fc.
# Preferir: ops.ps1 db-check | ops.ps1 db-backup | Verificar-BD-MON-RED.cmd
# Compatible con Windows PowerShell 5.1 sin BOM (ASCII-only).

[CmdletBinding()]
param(
    [switch]$Backup,
    [string]$ConfigPath = ""
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

function Write-Step([string]$Msg) { Write-Host "-> $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg) { Write-Host "  [OK] $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "  [WARN] $Msg" -ForegroundColor Yellow }
function Write-Err([string]$Msg) { Write-Host "  [ERROR] $Msg" -ForegroundColor Red }

function Resolve-ConfigFile {
    if ($ConfigPath) {
        if (-not (Test-Path -LiteralPath $ConfigPath)) { throw "No existe ConfigPath: $ConfigPath" }
        return (Resolve-Path -LiteralPath $ConfigPath).Path
    }
    $distToml = Join-Path $Root "dist\mon-red.toml"
    if (Test-Path -LiteralPath $distToml) { return $distToml }
    $rootToml = Join-Path $Root "mon-red.toml"
    if (Test-Path -LiteralPath $rootToml) { return $rootToml }
    throw "No se encontro dist\mon-red.toml ni mon-red.toml."
}

function Parse-DatabaseUrl([string]$TomlPath) {
    $raw = Get-Content -LiteralPath $TomlPath -Raw
    if ($raw -notmatch '(?m)^\s*url\s*=\s*"([^"]+)"') {
        throw "No se encontro [database].url en $TomlPath"
    }
    $url = $Matches[1].Trim()
    if ($url -notmatch '^postgres(?:ql)?://([^:@/]+)(?::([^@/]*))?@([^:/?#]+)(?::(\d+))?/([^?#]+)') {
        throw "Formato de URL PostgreSQL no reconocido en $TomlPath"
    }
    $user = [System.Uri]::UnescapeDataString($Matches[1])
    $pass = if ($Matches[2]) { [System.Uri]::UnescapeDataString($Matches[2]) } else { "" }
    $dbHost = $Matches[3]
    $dbPort = if ($Matches[4]) { [int]$Matches[4] } else { 5432 }
    $dbName = [System.Uri]::UnescapeDataString($Matches[5])
    return @{
        User = $user
        Password = $pass
        Host = $dbHost
        Port = $dbPort
        Database = $dbName
    }
}

function Resolve-PgTool([string]$ToolName) {
    $exeName = "$ToolName.exe"
    $pgDirs = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" -Directory -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending
    foreach ($d in $pgDirs) {
        $candidate = Join-Path $d.FullName $exeName
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    $wrapperDir = (Join-Path $Root "scripts\pg-bin").ToLowerInvariant()
    $cmds = Get-Command $exeName -All -ErrorAction SilentlyContinue
    foreach ($c in $cmds) {
        if ($c.Source -and (-not $c.Source.ToLowerInvariant().StartsWith($wrapperDir))) {
            return $c.Source
        }
    }
    $fallbackCmd = Join-Path $Root "scripts\pg-bin\$ToolName.cmd"
    if (Test-Path -LiteralPath $fallbackCmd) {
        Write-Warn "Usando wrapper Docker $fallbackCmd (no se encontro $exeName nativo)"
        return $fallbackCmd
    }
    throw "No se encontro $exeName. Instala PostgreSQL o agrega su carpeta bin al PATH."
}

function Test-TcpPort([string]$TargetHost, [int]$Port, [int]$TimeoutMs = 1500) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($TargetHost, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) { return $false }
        $client.EndConnect($iar) | Out-Null
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

Write-Host "=== MON-RED - verificacion de base de datos ===" -ForegroundColor Cyan
$cfg = Resolve-ConfigFile
Write-Host "Config: $cfg"
$db = Parse-DatabaseUrl -TomlPath $cfg
Write-Host ("Destino: postgres://{0}@{1}:{2}/{3}" -f $db.User, $db.Host, $db.Port, $db.Database)

$hasErrors = $false

# 1. Servicio Windows y puerto TCP
Write-Step "Comprobando servicio y puerto PostgreSQL..."
if ($db.Host -in @("127.0.0.1", "localhost")) {
    $svcs = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue
    if ($svcs) {
        foreach ($s in $svcs) {
            if ($s.Status -eq "Running") {
                Write-Ok "Servicio $($s.Name): Running"
            } else {
                Write-Warn "Servicio $($s.Name): $($s.Status)"
            }
        }
    } else {
        Write-Warn "No se detecto servicio Windows postgresql* (puede correr en Docker o remoto)"
    }
}

if (-not (Test-TcpPort -TargetHost $db.Host -Port $db.Port)) {
    Write-Err "Puerto $($db.Host):$($db.Port) no responde."
    exit 1
}
Write-Ok "Puerto TCP $($db.Host):$($db.Port) accesible"

$psql = Resolve-PgTool -ToolName "psql"
Write-Host "psql:    $psql"

$prevPgPass = $env:PGPASSWORD
$hadPrevPgPass = Test-Path Env:PGPASSWORD
if ($db.Password) { $env:PGPASSWORD = $db.Password }

try {
    $commonArgs = @("-h", $db.Host, "-p", "$($db.Port)", "-U", $db.User, "-d", $db.Database, "-X", "-v", "ON_ERROR_STOP=1", "-t", "-A")

    # 2. Version y conteo de tablas
    Write-Step "Consultando version y tablas..."
    $ver = (& $psql @commonArgs -c "SELECT version();" 2>&1)
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Fallo al conectar con psql: $ver"
        exit 1
    }
    Write-Ok ($ver | Select-Object -First 1)

    $tableCount = (& $psql @commonArgs -c "SELECT count(*) FROM pg_tables WHERE schemaname='public';" 2>&1)
    if ($LASTEXITCODE -ne 0) { throw "Error consultando pg_tables: $tableCount" }
    Write-Ok "Tablas en esquema public: $($tableCount.Trim())"

    Write-Step "Conteo de registros clave..."
    $countsSql = @"
SELECT 'users|' || count(*) FROM users
UNION ALL SELECT 'devices|' || count(*) FROM devices
UNION ALL SELECT 'incidents|' || count(*) FROM incidents
UNION ALL SELECT 'service_records|' || count(*) FROM service_records
UNION ALL SELECT 'service_media|' || count(*) FROM service_media;
"@
    $countLines = (& $psql @commonArgs -c $countsSql 2>&1)
    if ($LASTEXITCODE -eq 0) {
        foreach ($line in $countLines) {
            if ($line -match '^([^|]+)\|(.+)$') {
                Write-Host ("  {0,-18} {1}" -f $Matches[1], $Matches[2])
            }
        }
    } else {
        Write-Warn "No se pudieron contar todas las tablas clave: $countLines"
        $hasErrors = $true
    }

    # 3. Migraciones (_sqlx_migrations vs backend\migrations_pg)
    Write-Step "Verificando migraciones (backend\migrations_pg vs _sqlx_migrations)..."
    $migDir = Join-Path $Root "backend\migrations_pg"
    $expected = @{}
    if (Test-Path -LiteralPath $migDir) {
        Get-ChildItem -LiteralPath $migDir -Filter "*.sql" -File | Sort-Object Name | ForEach-Object {
            if ($_.Name -match '^(\d+)_') {
                $expected[[int64]$Matches[1]] = $_.Name
            }
        }
    } else {
        Write-Warn "No existe $migDir"
    }

    $applied = @{}
    $migRows = (& $psql @commonArgs -c "SELECT version || '|' || description || '|' || CASE WHEN success THEN 't' ELSE 'f' END || '|' || encode(checksum, 'hex') FROM _sqlx_migrations ORDER BY version;" 2>&1)
    if ($LASTEXITCODE -ne 0) {
        Write-Err "No se pudo leer _sqlx_migrations: $migRows"
        $hasErrors = $true
    } else {
        foreach ($line in $migRows) {
            if ($line -match '^(\d+)\|(.*)\|(t|f)\|([0-9a-fA-F]+)$') {
                $v = [int64]$Matches[1]
                $applied[$v] = @{ Description = $Matches[2]; Success = ($Matches[3] -eq "t"); Checksum = $Matches[4].ToLowerInvariant() }
            }
        }

        $sha384 = [System.Security.Cryptography.SHA384]::Create()
        $missing = @()
        $failed = @()
        $modified = @()
        foreach ($v in ($expected.Keys | Sort-Object)) {
            if (-not $applied.ContainsKey($v)) {
                $missing += "$v ($($expected[$v]))"
            } elseif (-not $applied[$v].Success) {
                $failed += "$v ($($expected[$v]))"
            } else {
                $bytes = [System.IO.File]::ReadAllBytes((Join-Path $migDir $expected[$v]))
                $fileHash = (($sha384.ComputeHash($bytes) | ForEach-Object { $_.ToString("x2") }) -join "").ToLowerInvariant()
                if ($applied[$v].Checksum -and ($fileHash -ne $applied[$v].Checksum)) {
                    $modified += "$v ($($expected[$v]) - revisar CRLF/LF)"
                    Write-Err ("v{0:D4} MODIFICADA (checksum distinto) - {1}" -f $v, $expected[$v])
                } else {
                    Write-Ok ("v{0:D4} aplicada y verificada - {1}" -f $v, $expected[$v])
                }
            }
        }
        $sha384.Dispose()

        $unknown = @()
        foreach ($v in ($applied.Keys | Sort-Object)) {
            if (-not $expected.ContainsKey($v)) {
                $unknown += "$v ($($applied[$v].Description))"
            }
        }

        if ($missing.Count -gt 0) {
            Write-Err "Migraciones FALTANTES: $($missing -join ', ')"
            $hasErrors = $true
        }
        if ($failed.Count -gt 0) {
            Write-Err "Migraciones FALLIDAS: $($failed -join ', ')"
            $hasErrors = $true
        }
        if ($modified.Count -gt 0) {
            Write-Err "Migraciones con checksum distinto: $($modified -join ', ')"
            $hasErrors = $true
        }
        if ($unknown.Count -gt 0) {
            Write-Warn "Migraciones en BD sin archivo local: $($unknown -join ', ')"
        }
    }

    # 4. Prevencion de tipos incompatibles INT4/SMALLINT/NUMERIC vs i64 en sqlx
    Write-Step "Verificando tipos de columna (sin integer/smallint/numeric)..."
    $badCols = (& $psql @commonArgs -c "SELECT table_name || '.' || column_name || ' (' || data_type || ')' FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('integer','smallint','numeric') ORDER BY table_name, column_name;" 2>&1)
    if ($LASTEXITCODE -ne 0) {
        Write-Warn "No se pudo verificar information_schema.columns: $badCols"
        $hasErrors = $true
    } else {
        $badList = @($badCols | Where-Object { $_ -and $_.Trim().Length -gt 0 })
        if ($badList.Count -eq 0) {
            Write-Ok "Sin columnas integer/smallint/numeric en public"
        } else {
            Write-Err "Columnas potencialmente incompatibles con i64/f64 en sqlx:"
            foreach ($b in $badList) { Write-Host "    - $b" -ForegroundColor Red }
            $hasErrors = $true
        }
    }

    # 5. Respaldo manual opcional
    if ($Backup) {
        Write-Step "Generando respaldo manual (pg_dump -Fc)..."
        $pgDump = Resolve-PgTool -ToolName "pg_dump"
        $backupDir = Join-Path $Root "backups-manual"
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
        $ts = Get-Date -Format "yyyyMMdd-HHmmss"
        $dumpFile = Join-Path $backupDir "monred-manual-$ts.dump"
        & $pgDump -h $db.Host -p "$($db.Port)" -U $db.User -d $db.Database -Fc -f $dumpFile
        if ($LASTEXITCODE -ne 0) {
            Write-Err "pg_dump fallo con codigo $LASTEXITCODE"
            $hasErrors = $true
        } else {
            $mb = [Math]::Round((Get-Item -LiteralPath $dumpFile).Length / 1MB, 2)
            Write-Ok "Respaldo creado: $dumpFile ($mb MB)"
        }
    }
} finally {
    if ($hadPrevPgPass) {
        $env:PGPASSWORD = $prevPgPass
    } else {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    }
}

Write-Host ""
if ($hasErrors) {
    Write-Host "Resultado: CON ERRORES. Revisa los mensajes anteriores." -ForegroundColor Red
    exit 1
}
Write-Host "Resultado: OK (base de datos y migraciones verificadas)." -ForegroundColor Green
exit 0
