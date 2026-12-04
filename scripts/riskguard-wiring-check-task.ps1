# riskguard-wiring-check-task.ps1 — 计划任务入口：巡检 RiskGuard 生产接线，缺失即从单源恢复
#
# 为什么需要（2026-09-19 实测发现）：
#   本机装了 cc-switch（供应商/模型切换工具）。它把 Claude 的"公共配置"存在自己的 SQLite 库里，
#   切换时按自己的模型重写 ~/.claude/settings.json，而那份模型不含 RiskGuard 的 hooks.PreToolUse
#   —— 于是**每次切换供应商/模型，Claude Code 侧的护栏就被静默关掉**（只剩 hooks.Setup）。
#   实测：wiring-check 报 [!!]、doctor 从 4 PASS 掉到 3 PASS / 1 FAIL。
#
# 本任务周期性跑 riskguard-wiring-check.ps1 -Fix，把"暴露窗口"压到最小：
#   · 正常时无输出、不写日志（避免日志膨胀）
#   · 有修复或异常时才追加到 ~/.risk-guard-backup/wiring-check-task.log
#
# 2026-12-04 迁入本仓（原来在 E:\Code_file\Claude_code\scripts\ 下，是个指向本仓绝对路径的包装）：
#   计划任务的 Action 因此不再依赖另一个仓的文件，$repo 也从 $PSScriptRoot 推导 —— 仓库搬家不会
#   静默失效（旧包装写死绝对路径，搬家后只会 exit 2、没人看得见）。注册用同目录的
#   `register-wiring-check-task.ps1`（幂等，带 -Status / -Unregister）。
#
# 两个实现要点（都踩过）：
#   1. **必须用 pwsh（PowerShell 7）**：`scripts/riskguard-wiring-check.ps1` 目前**没有 BOM**，
#      用 Windows PowerShell 5.1（`powershell.exe`）跑，5.1 会按 ANSI/GBK 解析中文 → 字符串被
#      中文全角括号截断 → 解析报错、什么都修不了（实测 LastTaskResult=1）。
#   2. **不要设 `$ErrorActionPreference='Stop'`**：调用原生命令时，子进程写 stderr 会被当成
#      terminating error（NativeCommandError），把正常的诊断输出变成失败。

$repo  = Split-Path $PSScriptRoot -Parent
$check = Join-Path $repo 'scripts\riskguard-wiring-check.ps1'
$logDir = Join-Path $env:USERPROFILE '.risk-guard-backup'
$log = Join-Path $logDir 'wiring-check-task.log'

if (-not (Test-Path -LiteralPath $check)) { exit 2 }
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# 2026-11-02：日志轮转。本任务每 5 分钟跑一次、追加无上限（实测已 1 MB），
# 超过 2 MB 时只保留末 2000 行，避免长期无界增长。
if ((Test-Path -LiteralPath $log) -and ((Get-Item -LiteralPath $log).Length -gt 2MB)) {
    $tailLines = @(Get-Content -LiteralPath $log -Tail 2000 -Encoding UTF8)
    [System.IO.File]::WriteAllLines($log, $tailLines, (New-Object System.Text.UTF8Encoding($false)))
}

# 优先用 MSI 版 pwsh 的固定路径（2026-11-02：`Get-Command pwsh.exe` 在 5.1 会话里
# 可能命中 WindowsApps 的 APPEXECLINK 别名并抛 EACCES），其次 Get-Command，最后退回 5.1。
$shell = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
if (-not (Test-Path -LiteralPath $shell)) { $shell = (Get-Command pwsh.exe -ErrorAction SilentlyContinue).Source }
if (-not $shell) { $shell = (Get-Command powershell.exe -ErrorAction Stop).Source }

$out  = & $shell -NoProfile -ExecutionPolicy Bypass -File $check -Fix 2>&1
$code = $LASTEXITCODE
$text = ($out | Out-String)

$fixed  = ([regex]::Matches($text, '\[Fix\]')).Count
$issues = ([regex]::Matches($text, '\[!!\]')).Count

if ($fixed -gt 0 -or $code -ne 0) {
    $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Add-Content -LiteralPath $log -Value ("{0}  exit={1}  修复={2}  问题={3}  shell={4}" -f $stamp, $code, $fixed, $issues, (Split-Path $shell -Leaf)) -Encoding UTF8
    foreach ($line in ($out | Where-Object { $_ -match '\[Fix\]|\[!!\]' })) {
        Add-Content -LiteralPath $log -Value ("    " + $line.ToString().Trim()) -Encoding UTF8
    }
}

exit $code
