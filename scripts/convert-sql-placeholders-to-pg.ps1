# Convert SQLite ? / ?N placeholders to Postgres $N in SQL-looking strings under backend/src
$ErrorActionPreference = "Stop"
$root = Join-Path (Split-Path $PSScriptRoot -Parent) "backend\src"

function Convert-SqlPlaceholders([string]$sql) {
    $sql = [regex]::Replace($sql, '\?(\d+)', '$$$1')
    $sb = New-Object System.Text.StringBuilder
    $i = 0
    $next = 1
    while ($i -lt $sql.Length) {
        $ch = $sql[$i]
        if ($ch -eq '?') {
            [void]$sb.Append("`$next")
            # fix: use $next variable
            $null = $sb # placate
        }
        $i++
    }
    # Proper walk
    $sb = New-Object System.Text.StringBuilder
    $i = 0
    $next = 1
    while ($i -lt $sql.Length) {
        $ch = $sql[$i]
        if ($ch -eq [char]'?') {
            [void]$sb.Append('$' + $next)
            $next++
            $i++
            continue
        }
        if ($ch -eq [char]'$' -and ($i + 1) -lt $sql.Length -and [char]::IsDigit($sql[$i + 1])) {
            $j = $i + 1
            while ($j -lt $sql.Length -and [char]::IsDigit($sql[$j])) { $j++ }
            $num = [int]$sql.Substring($i + 1, $j - $i - 1)
            [void]$sb.Append('$' + $num)
            if ($num -ge $next) { $next = $num + 1 }
            $i = $j
            continue
        }
        [void]$sb.Append($ch)
        $i++
    }
    return $sb.ToString()
}

$hint = [regex]'SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP'
$changed = 0
Get-ChildItem $root -Recurse -Filter *.rs | ForEach-Object {
    $text = [IO.File]::ReadAllText($_.FullName)
    $orig = $text

    # r#"..."#
    $text = [regex]::Replace($text, 'r#"(.*?)"#', {
        param($m)
        $body = $m.Groups[1].Value
        if ($body -notmatch '\?' -or -not $hint.IsMatch($body)) { return $m.Value }
        return 'r#"' + (Convert-SqlPlaceholders $body) + '"#'
    }, 'Singleline')

    # Normal "..." strings containing ?
    $text = [regex]::Replace($text, '"((?:[^"\\]|\\.)*)"', {
        param($m)
        $body = $m.Groups[1].Value
        if ($body -notmatch '\?' -or -not $hint.IsMatch($body)) { return $m.Value }
        return '"' + (Convert-SqlPlaceholders $body) + '"'
    })

    if ($text -ne $orig) {
        [IO.File]::WriteAllText($_.FullName, $text)
        Write-Host "updated $($_.FullName)"
        $changed++
    }
}
Write-Host "done: $changed files"
