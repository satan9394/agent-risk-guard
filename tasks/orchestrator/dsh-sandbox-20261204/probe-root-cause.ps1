# 继续收敛 Win32 5 的根因：是磁盘（E:）还是这棵树的具体内容？
#  D) E:\DeepSeek_Harness\.rg-acl-probe-D  —— 同一个盘上的全新空目录（显式 FullControl）
#  E) E:\DeepSeek_Harness\.rg-acl-probe-E  —— 同目录，但复制一份 .git 进去（目录规模/内容对照）
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$runner = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs\v26.13.0\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-sandbox-windows-acl\lib\runner.js'
$me = "$env:USERDOMAIN\$env:USERNAME"
$temp = Join-Path $env:TEMP 'rg-acl-temp'
$repo = 'E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard'

function Try-Grant([string]$label, [string]$workspace) {
  "--- $label : $workspace"
  $argv = @($runner, '--workspace', $workspace, '--temp', $temp, '--mode', 'workspace-write', '--', 'cmd.exe', '/c', 'echo ok')
  $out = & node @argv 2>&1
  "    exit=$LASTEXITCODE"
  foreach ($l in $out) { "    out| $l" }
}

$d = 'E:\DeepSeek_Harness\.rg-acl-probe-D'
if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
icacls $d /grant "${me}:(F)" | Out-Null
Try-Grant 'D E: 盘全新空目录 (F)' $d

# 逐个祖先看 owner / 是否有 DENY
"--- 祖先链 owner 与 DENY"
$p = $repo
while ($p) {
  $a = Get-Acl -LiteralPath $p
  $deny = $a.Access | Where-Object { $_.AccessControlType -eq 'Deny' }
  "    $p  owner=$($a.Owner)  deny=$($deny.Count)  reparse=$((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)"
  $parent = Split-Path $p -Parent
  if (-not $parent -or $parent -eq $p) { break }
  $p = $parent
}

# 树里有没有「不属于当前用户」或「带显式 DENY」的对象（取样本，限 4000 个）
"--- 仓库树异常子对象抽样"
$bad = @()
$denyFiles = @()
$n = 0
Get-ChildItem -LiteralPath $repo -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object {
  $n++
  if ($n -gt 4000) { return }
  try {
    $acl = Get-Acl -LiteralPath $_.FullName
    if ($acl.Owner -notlike ('*' + $env:USERNAME + '*')) { $bad += "$($_.FullName)  owner=$($acl.Owner)" }
    if ($acl.Access | Where-Object { $_.AccessControlType -eq 'Deny' }) { $denyFiles += $_.FullName }
  } catch { }
}
"    扫描对象=$([math]::Min($n,4000))  非本人 owner=$($bad.Count)  带显式 DENY=$($denyFiles.Count)"
$bad | Select-Object -First 8 | ForEach-Object { "      OWNER| $_" }
$denyFiles | Select-Object -First 8 | ForEach-Object { "      DENY| $_" }

"--- E: 卷信息"
Get-Volume -DriveLetter E | Select-Object DriveLetter,FileSystem,FileSystemType,Size | Format-List
