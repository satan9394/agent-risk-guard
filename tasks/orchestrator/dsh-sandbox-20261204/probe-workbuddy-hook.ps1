# WorkBuddy hook 包装脚本的失败语义取证（2026-12-04）
# 四种情形并列，输出原样打印，供粘贴进 HOST_EVIDENCE_20261204.md。
# 只读：不碰 ~/.workbuddy/hooks 里的任何文件；异常引擎只造在 %TEMP% 的副本目录里。
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$realHook   = Join-Path $env:USERPROFILE '.workbuddy\hooks\dangerous-commands-workbuddy.ps1'
$realEngine = Join-Path $env:USERPROFILE '.workbuddy\hooks\dangerous-commands.ps1'
$ps51 = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
$payloadSafe = '{"tool_name":"Bash","tool_input":{"command":"git status"}}'
$payloadDanger = '{"tool_name":"Bash","tool_input":{"command":"git reset --hard HEAD"}}'

$root = Join-Path $env:TEMP 'rg-wb-hook-test'
if (Test-Path $root) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($root, 'OnlyErrorDialogs', 'SendToRecycleBin') }
New-Item -ItemType Directory -Path $root -Force | Out-Null

function Run-Hook([string]$hookPath, [string]$payload, [string]$label) {
  "### $label"
  "hook   : $hookPath"
  "stdin  : $payload"
  $out = $payload | & $ps51 -NoProfile -ExecutionPolicy Bypass -File $hookPath 2>&1
  $code = $LASTEXITCODE
  "exit   : $code"
  "output : ---begin---"
  if ($null -ne $out) { foreach ($l in @($out)) { "$l" } }
  "output : ---end---"
  ""
}

# 1) 引擎缺失
$d1 = Join-Path $root 'no-engine'
New-Item -ItemType Directory -Path $d1 -Force | Out-Null
Copy-Item $realHook (Join-Path $d1 'dangerous-commands-workbuddy.ps1')
Run-Hook (Join-Path $d1 'dangerous-commands-workbuddy.ps1') $payloadSafe '情形1 引擎缺失（副本目录里没有 dangerous-commands.ps1）'

# 2) 引擎存在但抛异常
$d2 = Join-Path $root 'throwing-engine'
New-Item -ItemType Directory -Path $d2 -Force | Out-Null
Copy-Item $realHook (Join-Path $d2 'dangerous-commands-workbuddy.ps1')
Set-Content -LiteralPath (Join-Path $d2 'dangerous-commands.ps1') -Encoding utf8 -Value 'throw "probe: engine threw on purpose"'
Run-Hook (Join-Path $d2 'dangerous-commands-workbuddy.ps1') $payloadSafe '情形2 引擎抛异常（副本目录里放一个必抛的引擎）'

# 3) 真实目录 + 安全命令
Run-Hook $realHook $payloadSafe '情形3 真实 hooks 目录 + 安全命令'

# 4) 真实目录 + 危险命令
Run-Hook $realHook $payloadDanger '情形4 真实 hooks 目录 + 危险命令'

"### 现场状态（未改动）"
"real engine exists: $(Test-Path $realEngine)"
"real hook   exists: $(Test-Path $realHook)"
