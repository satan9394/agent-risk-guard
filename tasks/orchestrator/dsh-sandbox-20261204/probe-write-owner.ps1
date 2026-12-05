# 判定 Win32 5 的根因是不是「授权根缺 WRITE_OWNER」。
# 同机三个目录对照，只改一处：个人 ACE 的权限级别。
#  A) %TEMP%\rg-acl-F  : 显式 (F) FullControl（含 WRITE_OWNER/WRITE_DAC）
#  B) %TEMP%\rg-acl-M  : 显式 (M) Modify（无 WRITE_OWNER/WRITE_DAC）
#  C) 仓库目录         : 继承 Authenticated Users 的 (M)，无显式个人 ACE
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$runner = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs\v26.13.0\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-sandbox-windows-acl\lib\runner.js'
$me = "$env:USERDOMAIN\$env:USERNAME"
$rootF = Join-Path $env:TEMP 'rg-acl-F'
$rootM = Join-Path $env:TEMP 'rg-acl-M'
$temp  = Join-Path $env:TEMP 'rg-acl-temp'

foreach ($d in @($rootF, $rootM, $temp)) {
  if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

function Try-Grant([string]$label, [string]$workspace) {
  "--- $label : $workspace"
  $argv = @($runner, '--workspace', $workspace, '--temp', $temp, '--mode', 'workspace-write', '--', 'cmd.exe', '/c', 'echo ok')
  $out = & node @argv 2>&1
  "    exit=$LASTEXITCODE"
  foreach ($l in $out) { "    out| $l" }
}

# A：显式 FullControl（包含 WRITE_OWNER）
icacls $rootF /inheritance:d /grant "${me}:(F)" | Out-Null
Try-Grant 'A 显式 FullControl' $rootF

# B：显式 Modify（不含 WRITE_OWNER），去掉继承，避免被父目录的 (F) 兜住
icacls $rootM /inheritance:d /grant "${me}:(M)" | Out-Null
Try-Grant 'B 显式 Modify' $rootM

# C：仓库目录（只读观察，不改 ACL）
$repo = 'E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard'
Try-Grant 'C 仓库目录（原样）' $repo

"--- 复查 A/B 的有效 ACE"
icacls $rootF | Select-Object -First 4
icacls $rootM | Select-Object -First 4
