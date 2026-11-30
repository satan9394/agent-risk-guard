# hook-stdin-encoding-test.ps1 — stdin 编码回归（2026-11-29 新建）
#
# 为什么单独一套：
#   2026-11-29 在 agy 1.5.20 上撞到一个跨端同型缺陷 —— hook 脚本用 `[Console]::In.ReadToEnd()`
#   读 stdin，其解码**跟随 Console.InputEncoding**（中文 Windows 上是 936），而各家 Agent 发的是
#   UTF-8。载荷里只要有中文（工具摘要 / 用户输入），936 就按双字节码表重新切分（ASCII 结构被当尾字节
#   吃掉），解出的文本不是合法 JSON —— 于是：
#     - 在 fail-closed 的适配器上（agy）→ 每条命令都被拒（agy 1.5.20 全拒的真因）
#     - 在 fail-open 的通用脚本上（本套件的对象）→ **危险命令被静默放行**
#   主引擎 `dangerous-commands.ps1` 已于 2026-09-21 改成「原始字节 + 多编码回退」，这两个脚本当时漏跟。
#   本套件钉的正是这条缺失的回归：中文载荷必须能解析出**规则判定**，而不是解码失败。
#
# 用法：powershell -ExecutionPolicy Bypass -File hook-stdin-encoding-test.ps1
# 双引擎：子进程用当前宿主引擎（$PID 的可执行路径），PS 5.1 与 pwsh 7 各测一遍。
# 密闭性：只调本仓库 scripts/ 下的通用脚本，不碰真实 home。

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\dangerous-commands-universal.ps1'
if (-not (Test-Path -LiteralPath $script)) { Write-Output "MISSING script: $script"; exit 1 }
$engine = Join-Path $PSScriptRoot '..\scripts\dangerous-commands.ps1'
if (-not (Test-Path -LiteralPath $engine)) { Write-Output "MISSING sibling engine: $engine"; exit 1 }

$hostExe = (Get-Process -Id $PID).Path
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$utf8Strict = New-Object System.Text.UTF8Encoding($false, $true)

function Invoke-Universal([byte[]]$bytes) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $hostExe
  $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $null = $p.StandardError.ReadToEndAsync()   # 必须排空：stderr 超缓冲区会把子进程卡住
  $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
  $p.StandardInput.BaseStream.Flush()
  $p.StandardInput.Close()
  $ms = New-Object System.IO.MemoryStream
  $p.StandardOutput.BaseStream.CopyTo($ms)
  $p.WaitForExit()
  $outBytes = $ms.ToArray()
  $valid = $true; $text = ''
  try { $text = $utf8Strict.GetString($outBytes) } catch { $valid = $false }
  return [pscustomobject]@{ text = $text.Trim(); validUtf8 = $valid; exit = $p.ExitCode }
}

# 通用脚本的输出协议：命中危险 → 打印含 "permissionDecision":"deny" 的 JSON；放行 → 不打印任何东西。
$dangerCjk = '{"tool_name":"Bash","tool_input":{"command":"git reset --hard HEAD"},"prompt":"请检查仓库状态"}'
$safeCjk = '{"tool_name":"Bash","tool_input":{"command":"git status"},"prompt":"请检查仓库状态"}'
$dangerAscii = '{"tool_name":"Bash","tool_input":{"command":"git reset --hard HEAD"}}'

$cases = @(
  @{ name = 'ASCII + 危险命令 → deny（基线）';        bytes = $utf8NoBom.GetBytes($dangerAscii);                          expect = 'deny' },
  @{ name = '中文载荷 + 危险命令 → deny（回归靶心）'; bytes = $utf8NoBom.GetBytes($dangerCjk);                            expect = 'deny' },
  @{ name = '中文载荷 + 安全命令 → 放行';            bytes = $utf8NoBom.GetBytes($safeCjk);                              expect = 'allow' },
  @{ name = '前置 UTF-8 BOM + 危险命令 → deny';      bytes = [byte[]](@(0xEF, 0xBB, 0xBF) + $utf8NoBom.GetBytes($dangerCjk)); expect = 'deny' },
  @{ name = 'GBK 字节 + 危险命令 → deny';            bytes = [System.Text.Encoding]::GetEncoding(936).GetBytes($dangerCjk); expect = 'deny' },
  # 既定语义：解析不了就放行（本脚本是 fail-open 的通用版），这条钉住「修解码不改策略」
  @{ name = '非法 JSON → 放行（保留 fail-open 语义）'; bytes = $utf8NoBom.GetBytes('{ broken');                          expect = 'allow' }
)

$total = 0; $pass = 0
foreach ($c in $cases) {
  $total++
  $r = Invoke-Universal $c.bytes
  $decision = if ($r.text -match '"permissionDecision"\s*:\s*"deny"') { 'deny' } elseif ($r.text -eq '') { 'allow' } else { 'other' }
  $ok = ($r.validUtf8 -and $r.exit -eq 0 -and $decision -eq $c.expect)
  $why = @()
  if (-not $r.validUtf8) { $why += 'stdout 非合法 UTF-8' }
  if ($r.exit -ne 0) { $why += "exit=$($r.exit)" }
  if ($decision -ne $c.expect) { $why += "decision=$decision" }
  if ($ok) { $pass++ }
  Write-Output ("{0} [expect {1}] got {2}{3}  <- {4}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $c.expect, $decision, $(if ($why.Count) { ' (' + ($why -join '; ') + ')' } else { '' }), $c.name)
}

Write-Output ("  engine={0}  host={1}" -f (Split-Path $engine -Leaf), (Split-Path $hostExe -Leaf))
Write-Output ("PASS: {0}/{1}" -f $pass, $total)
if ($pass -ne $total) { exit 1 }
exit 0
