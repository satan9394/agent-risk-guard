# @no-ci one-off evidence / manual tool - NOT part of the regression chain (see docs/SCRIPTS-NOT-IN-REGRESSION.md)
param(
    [double]$MaxAgeHours = 24,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
$now = Get-Date
$rows = @()

function Add-Row([string]$Name, [string]$Source, [bool]$Installed, $Last) {
    $age = $null
    if ($null -ne $Last) { $age = [math]::Round(($now - $Last).TotalHours, 2) }
    $stale = $Installed -and ($null -eq $Last -or $age -gt $MaxAgeHours)
    $script:rows += [PSCustomObject]@{
        name      = $Name
        source    = $Source
        installed = $Installed
        last      = if ($Last) { $Last.ToString('yyyy-MM-dd HH:mm:ss') } else { $null }
        ageHours  = $age
        stale     = $stale
    }
}

# 共享 ps1 引擎：Kimi / MiniMax / Pi / omp 都经 bridge 落到同一份引擎，
# 引擎每次判定都会写 %TEMP%\riskguard-hook-calls.log。
$sharedLog = Join-Path $env:TEMP 'riskguard-hook-calls.log'
$sharedLast = $null
if (Test-Path -LiteralPath $sharedLog) {
    $lastLine = Get-Content -LiteralPath $sharedLog -Tail 1 -ErrorAction SilentlyContinue
    if ($lastLine -match '^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})') {
        $sharedLast = [datetime]::ParseExact($matches[1], 'yyyy-MM-dd HH:mm:ss', $null)
    }
}
$kimi = Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.kimi-code\config.toml')
$minimax = Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.minimax\hooks.json')
Add-Row 'shared (Kimi/MiniMax/Pi/omp)' $sharedLog ($kimi -or $minimax) $sharedLast

# OpenCode 插件：logBlock 写 ~/.config/opencode/logs/agent-risk-guard.log；
# 该日志没有统一的逐行时间戳，用文件 mtime 作为最近活动时间。
$ocLog = Join-Path $env:USERPROFILE '.config\opencode\logs\agent-risk-guard.log'
$ocLast = $null
if (Test-Path -LiteralPath $ocLog) {
    $ocLast = (Get-Item -LiteralPath $ocLog).LastWriteTime
}
$ocInstalled = Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.config\opencode')
Add-Row 'opencode' $ocLog $ocInstalled $ocLast

$stale = @($rows | Where-Object { $_.stale })
if ($Json) {
    [PSCustomObject]@{ maxAgeHours = $MaxAgeHours; stale = ($stale.Count -gt 0); rows = $rows } |
        ConvertTo-Json -Depth 4
} else {
    foreach ($r in $rows) {
        if (-not $r.installed) { "SKIP  $($r.name)  (未安装/未接线)"; continue }
        if ($r.stale) {
            "[STALE] $($r.name)  最近一次 $($r.last)（$($r.ageHours)h 前）  source=$($r.source)"
        } else {
            "[OK]    $($r.name)  最近一次 $($r.last)（$($r.ageHours)h 前）"
        }
    }
}
if ($stale.Count -gt 0) { exit 1 }
exit 0
