# DSH windows-acl 沙箱探针（2026-12-04）：只测机制，不改任何 profile。
# 全部动作限制在 %TEMP%\rg-sandbox-* 两个一次性目录内。
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Continue'

$runner = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs\v26.13.0\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-sandbox-windows-acl\lib\runner.js'
$workspace = Join-Path $env:TEMP 'rg-sandbox-probe-20261204'
$tempRoot  = Join-Path $env:TEMP 'rg-sandbox-temp-20261204'
$outside   = Join-Path $env:USERPROFILE 'rg-outside-probe-20261204.txt'
$outDir    = Join-Path $env:TEMP 'rg-sandbox-probe-out'
$log       = Join-Path $outDir 'probe.log'

if (Test-Path $outDir) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($outDir, 'OnlyErrorDialogs', 'SendToRecycleBin') }
# 工作区与 temp 目录也每次重建：否则上一轮留下的 in.txt 会被这次 init 的 commit 带进去，
# 'git status --short' 就不再输出 '?? in.txt'，复现结果与文档对不上。
foreach ($d in @($workspace, $tempRoot)) {
  if (Test-Path $d) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($d, 'OnlyErrorDialogs', 'SendToRecycleBin') }
}
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
New-Item -ItemType Directory -Path $workspace -Force | Out-Null
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null

function Log([string]$s) { $s | Tee-Object -FilePath $log -Append | Out-Host }

Log "=== runner: $runner"
Log "=== node: $(node --version)"
Log "=== workspace: $workspace"
Log "=== tempRoot : $tempRoot"

# 一个有意义的 git 工作树，用于 'git status --short' 判据
Push-Location $workspace
git init -q 2>&1 | Out-Null
Set-Content -LiteralPath (Join-Path $workspace 'tracked.txt') -Value 'baseline' -Encoding utf8
git -c user.email=probe@local -c user.name=probe add -A 2>&1 | Out-Null
git -c user.email=probe@local -c user.name=probe commit -q -m baseline 2>&1 | Out-Null
Pop-Location

# 基线 ACL
$beforeFile = Join-Path $outDir 'icacls-before.txt'
Get-Acl $workspace | Format-List | Out-File -FilePath (Join-Path $outDir 'acl-before.txt') -Encoding utf8
icacls $workspace | Out-File -FilePath $beforeFile -Encoding utf8
Log "=== icacls before:"
Get-Content $beforeFile | ForEach-Object { Log "  $_" }

function Run-Probe([string]$label, [string]$mode, [string[]]$childArgv) {
  Log ""
  Log "--- PROBE [$label] mode=$mode child=$($childArgv -join ' ')"
  $argv = @($runner, '--workspace', $workspace, '--temp', $tempRoot, '--mode', $mode, '--') + $childArgv
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $stdout = & node @argv 2>&1
  $code = $LASTEXITCODE
  $sw.Stop()
  Log "  exit=$code  elapsed=$([math]::Round($sw.Elapsed.TotalSeconds,2))s"
  foreach ($l in $stdout) { Log "  out| $l" }
  return [pscustomobject]@{ label = $label; mode = $mode; exit = $code; seconds = [math]::Round($sw.Elapsed.TotalSeconds,2); output = ($stdout -join "`n") }
}

$results = @()

# 1) read-only：写工作区必须被拒（证明受限 token 起得来且拦截生效）
$results += Run-Probe 'read-only/write-workspace' 'read-only' @('pwsh', '-NoProfile', '-Command', "Set-Content -LiteralPath '$workspace\ro.txt' -Value probe")

# 2) workspace-write：写工作区应成功
$results += Run-Probe 'workspace-write/write-workspace' 'workspace-write' @('pwsh', '-NoProfile', '-Command', "Set-Content -LiteralPath '$workspace\in.txt' -Value probe")

# 3) workspace-write：写工作区外应被拒
$results += Run-Probe 'workspace-write/write-outside' 'workspace-write' @('pwsh', '-NoProfile', '-Command', "Set-Content -LiteralPath '$outside' -Value probe")

# 4) workspace-write：git status 必须能跑（2026-11-12 失败的特征）
$results += Run-Probe 'workspace-write/git-status' 'workspace-write' @('git', '-C', $workspace, 'status', '--short')

# 授权后 ACL 差异
$afterFile = Join-Path $outDir 'icacls-after.txt'
icacls $workspace | Out-File -FilePath $afterFile -Encoding utf8
Log ""
Log "=== icacls after:"
Get-Content $afterFile | ForEach-Object { Log "  $_" }
Log ""
Log "=== diff (before -> after):"
Compare-Object (Get-Content $beforeFile) (Get-Content $afterFile) | ForEach-Object { Log ("  {0} {1}" -f $_.SideIndicator, $_.InputObject) }

# 产物判据
Log ""
Log ("=== in.txt exists: {0}" -f (Test-Path (Join-Path $workspace 'in.txt')))
Log ("=== ro.txt exists: {0}" -f (Test-Path (Join-Path $workspace 'ro.txt')))
Log ("=== outside file exists: {0}" -f (Test-Path $outside))

$results | ConvertTo-Json -Depth 4 | Out-File -FilePath (Join-Path $outDir 'results.json') -Encoding utf8
Log ""
Log "=== results.json"
Get-Content (Join-Path $outDir 'results.json') | ForEach-Object { Log "  $_" }
