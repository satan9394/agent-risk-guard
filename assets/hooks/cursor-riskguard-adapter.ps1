# Cursor preToolUse adapter (2026-11-11)
#
# Cursor's preToolUse speaks its own protocol, not Claude's:
#   deny -> stdout {"permission":"deny","agent_message":"..."} and exit 0
# Shell events carry { tool_name: "Shell", tool_input: { command } };
# the native Delete tool carries { tool_name: "Delete", tool_input: { file_path } }.
#
# Rules stay in the one shared engine (dangerous-commands.ps1 next to this file,
# or RG_ENGINE_PS1). This adapter only translates payloads and decisions:
#   - Delete: denied. A native tool cannot route to the recycle bin, and the
#     deletion rule says permanent deletion is forbidden.
#   - Shell: run the shared engine and translate its Claude-shaped deny.
# Anything unreadable is denied (fail-closed) instead of letting a tool run.

param([string]$Engine = '')

$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP 'riskguard-hook-calls.log'

function Write-GateLog([string]$decision, [string]$reason) {
    try {
        $line = '{0}  [HookInvoked] decision={1} reason={2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $decision, $reason
        Add-Content -LiteralPath $log -Value $line -Encoding UTF8
    } catch { }
}

function Deny([string]$message) {
    Write-GateLog 'deny' $message
    @{ permission = 'deny'; agent_message = "RiskGuard: $message" } | ConvertTo-Json -Compress
    exit 0
}

$ms = New-Object System.IO.MemoryStream
try {
    [Console]::OpenStandardInput().CopyTo($ms)
} catch {
    Deny 'cannot read hook input (fail-closed)'
}
$bytes = $ms.ToArray()
if ($bytes.Length -eq 0) { Deny 'empty hook input (fail-closed)' }
$text = [System.Text.Encoding]::UTF8.GetString($bytes)
# 2026-12-04：纯空白 body（`"   "`）不是 JSON，但 `ConvertFrom-Json` 对它**不抛异常**（返回 $null），
# 于是旧写法落到「无 tool_name → exit 0」= 放行。任何读不懂的输入一律 fail-closed。
if ([string]::IsNullOrWhiteSpace($text)) { Deny 'blank hook input (fail-closed)' }

try {
    $data = $text | ConvertFrom-Json -ErrorAction Stop
} catch {
    Deny 'hook input is not valid JSON (fail-closed)'
}
if ($null -eq $data) { Deny 'hook input is not an object (fail-closed)' }

$tool = [string]$data.tool_name
if ([string]::IsNullOrWhiteSpace($tool)) { Deny 'hook payload has no tool_name (fail-closed)' }
if ($tool -eq 'Delete') {
    Deny 'the native Delete tool cannot use the recycle bin; delete through a shell command that sends the file to the recycle bin'
}
# 2026-12-03：判定不再依赖工具名白名单。原来的 `^(Shell|Bash)$` 会让 Cursor 一改工具名
# 就 `exit 0`（静默失守）。改为「带 command 字符串即按执行器处理」，与 grok / devin 适配器
# 和 dsh 插件的 `arguments.command` 判据一致；已知 shell 工具名但缺 command 仍 deny。
$cmd = ''
$inputObj = $data.tool_input
if ($inputObj) {
    foreach ($field in @('command', 'cmd', 'script', 'commandLine', 'command_line')) {
        $value = $inputObj.$field
        if ($value -is [string] -and -not [string]::IsNullOrWhiteSpace($value)) { $cmd = [string]$value; break }
    }
}
if ([string]::IsNullOrWhiteSpace($cmd)) {
    if ($tool -match '^(?i)(shell|bash|powershell|pwsh|cmd|exec|terminal|command|sh|zsh)$') {
        Deny 'shell call has no command (fail-closed)'
    }
    # 非执行器工具（Read/Grep/Write…）不在本适配器的判定范围内 → 显式放行，
    # 这样 failClosed 打开后也不会因为「没输出」被当成失败。
    @{ permission = 'allow' } | ConvertTo-Json -Compress
    exit 0
}

if (-not $Engine) { $Engine = Join-Path $PSScriptRoot 'dangerous-commands.ps1' }
if (-not (Test-Path -LiteralPath $Engine)) {
    Deny "rules engine not found: $Engine"
}

# 2026-12-04：不能假定宿主是 Windows PowerShell。原来写死 `$PSHOME\powershell.exe`，
# 一旦 Cursor（或测试）用 pwsh 7 起这个适配器，$PSHOME 是 PowerShell 7 目录 → 那里没有
# powershell.exe → 引擎调不起来 → 每条 shell 命令都 deny（fail-closed 但等于把门焊死）。
# 先找 5.1 的固定路径，再退回当前宿主自己的可执行文件。
$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path -LiteralPath $psExe)) {
    try { $psExe = (Get-Process -Id $PID).Path } catch { $psExe = '' }
}
if ([string]::IsNullOrWhiteSpace($psExe) -or -not (Test-Path -LiteralPath $psExe)) {
    Deny 'cannot locate a PowerShell host to run the rules engine (fail-closed)'
}
$payload = @{ tool_name = 'Bash'; tool_input = @{ command = $cmd } } | ConvertTo-Json -Compress
$engineOut = $null
$engineExit = 0
try {
    $engineOut = $payload | & $psExe -NoProfile -ExecutionPolicy Bypass -File $Engine 2>$null
    $engineExit = $LASTEXITCODE
} catch {
    Deny 'rules engine failed (fail-closed)'
}

$decision = $null
$reason = 'blocked by RiskGuard'
# 2026-12-03：空输出要在解析前判 —— `'' | ConvertFrom-Json` 不抛异常（空管道不调用 cmdlet），
# 旧写法于是把"引擎 exit 1 且无输出"当成放行。引擎非 0 且无决策 = 崩溃，必须 deny。
if ([string]::IsNullOrWhiteSpace([string]($engineOut | Out-String))) {
    if ($engineExit -ne 0) { Deny "rules engine exited $engineExit with no decision (fail-closed)" }
    Write-GateLog 'allow' $cmd
    # 引擎以「空输出」表示放行；Cursor 需要显式 allow（否则只能靠 failClosed:false 兜着）
    @{ permission = 'allow' } | ConvertTo-Json -Compress
    exit 0
}
try {
    $parsed = ($engineOut | Out-String) | ConvertFrom-Json -ErrorAction Stop
    if ($parsed.hookSpecificOutput) {
        $decision = [string]$parsed.hookSpecificOutput.permissionDecision
        if ($parsed.hookSpecificOutput.permissionDecisionReason) {
            $reason = [string]$parsed.hookSpecificOutput.permissionDecisionReason
        }
    }
} catch {
    Deny 'rules engine returned no decision (fail-closed)'
}

if ($decision -eq 'deny') { Deny $reason }
Write-GateLog 'allow' $cmd
# 2026-12-04：显式返回 allow。Cursor 的 preToolUse 输出 schema 是
# `{"permission":"allow"|"deny", user_message?, agent_message?}`，而**空输出**只有靠
# `failClosed:false` 才不拦 —— 那正好是崩溃/超时 fail-open 的来源。
# 显式 allow 之后可以把 failClosed 置 true：崩溃/超时/非法输出一律拦，正常命令照常放行。
@{ permission = 'allow' } | ConvertTo-Json -Compress
exit 0
