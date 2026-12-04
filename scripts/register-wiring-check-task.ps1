# register-wiring-check-task.ps1 — 幂等注册计划任务 RiskGuard_WiringCheck
#
# 用法：
#   pwsh -NoProfile -File scripts\register-wiring-check-task.ps1                 # 注册（默认 5 分钟）
#   pwsh -NoProfile -File scripts\register-wiring-check-task.ps1 -IntervalMinutes 30
#   pwsh -NoProfile -File scripts\register-wiring-check-task.ps1 -Status         # 只看现状，不改
#   pwsh -NoProfile -File scripts\register-wiring-check-task.ps1 -Unregister     # 取消注册
#
# 为什么放在本仓（2026-12-04）：
#   计划任务原来指向 `E:\Code_file\Claude_code\scripts\riskguard-wiring-check-task.ps1` —— 另一个仓的包装，
#   里面写死本仓绝对路径。仓库一搬家，那条链就只剩 exit 2，而没人会去看任务结果。
#   现在 Action 指向本仓 `scripts\riskguard-wiring-check-task.ps1`（$repo 由 $PSScriptRoot 推导），
#   注册脚本也入仓，任何人可以一条命令复现这台机器的接线。
#
# 权限：当前用户作用域（Principal = 当前用户、RunLevel = Limited），不需要管理员。

param(
    [int]$IntervalMinutes = 5,
    [switch]$Status,
    [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
$taskName = 'RiskGuard_WiringCheck'
$entry = Join-Path $PSScriptRoot 'riskguard-wiring-check-task.ps1'
if (-not (Test-Path -LiteralPath $entry)) { throw "入口脚本不存在：$entry" }

function Show-Status {
    $t = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if (-not $t) { Write-Host "$taskName 未注册" -ForegroundColor Yellow; return }
    Write-Host "$taskName  State=$($t.State)"
    foreach ($a in $t.Actions) { Write-Host "  Execute: $($a.Execute)"; Write-Host "  Arguments: $($a.Arguments)" }
    foreach ($tr in $t.Triggers) { Write-Host "  Repeat: $($tr.Repetition.Interval)" }
    Write-Host "  Principal: $($t.Principal.UserId) runlevel=$($t.Principal.RunLevel)"
    $i = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host "  LastRunTime=$($i.LastRunTime) LastResult=$($i.LastTaskResult) NextRun=$($i.NextRunTime)"
}

if ($Status) { Show-Status; exit 0 }
if ($Unregister) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "已取消注册 $taskName" -ForegroundColor Cyan
    exit 0
}

# 用 pwsh 7 显式执行入口脚本：5.1 会在读「没有 BOM 的中文脚本」时按 GBK 解析而报错（见入口脚本注释）。
$pwsh = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
if (-not (Test-Path -LiteralPath $pwsh)) { throw "找不到 pwsh 7：$pwsh（本任务必须用 PowerShell 7 跑）" }

$action = New-ScheduledTaskAction -Execute $pwsh -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $entry)
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Force | Out-Null

Write-Host "已注册 $taskName（每 $IntervalMinutes 分钟，指向 $entry）" -ForegroundColor Green
Show-Status
