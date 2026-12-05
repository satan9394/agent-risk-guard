# F2：E: 盘上的新目录，ACL 保持「纯继承」状态（不 grant），与仓库目录的权限情形一致。
# 目的：判断 Win32 5 是不是「授权根只有继承来的组权限、没有显式个人 FullControl」。
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$runner = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs\v26.13.0\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-sandbox-windows-acl\lib\runner.js'
$temp = Join-Path $env:TEMP 'rg-acl-temp'

function Try-Grant([string]$label, [string]$workspace) {
  "--- $label : $workspace"
  $argv = @($runner, '--workspace', $workspace, '--temp', $temp, '--mode', 'workspace-write', '--', 'cmd.exe', '/c', 'echo ok')
  $out = & node @argv 2>&1
  "    exit=$LASTEXITCODE"
  foreach ($l in $out) { "    out| $l" }
}

$f2 = 'E:\DeepSeek_Harness\.rg-acl-probe-F2'
if (-not (Test-Path $f2)) { New-Item -ItemType Directory -Path $f2 -Force | Out-Null }
"--- F2 现状（纯继承）"
icacls $f2
Try-Grant 'F2 E: 新目录（不 grant）' $f2

"--- B 目录的完整 ACL（复核上一步是否真的只有 M）"
icacls (Join-Path $env:TEMP 'rg-acl-M')

"--- 仓库目录的完整 ACL"
icacls 'E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard'

"--- 仓库目录 SDDL"
(Get-Acl 'E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard').Sddl
"--- D 目录 SDDL（成功过的）"
(Get-Acl 'E:\DeepSeek_Harness\.rg-acl-probe-D').Sddl
