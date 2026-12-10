# 密封测试：scripts/riskguard-wiring-check.ps1 的 DSH YAML 校验/自愈路径
# 用假 USERPROFILE 隔离，绝不碰生产面。只判 dsh 段（其余检查点在假 home 下必然 [!!]，属预期）。
# 断言一律用 ASCII 锚点或落盘文件状态：powershell 5.1 子进程按 GBK 误读无 BOM 的 UTF-8 脚本，
# 中文输出是乱码，断言中文字符串必假阴性（已踩过）。
$ErrorActionPreference = 'Stop'
# 2026-11-08：原先硬编码 `...\2026_08_21\...`，仓库改目录后测试整体跑不起来；
# 改为从脚本位置推导（tasks\orchestrator → 仓库根）。
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$src  = Join-Path $repo 'assets\dsh\deny-risk-commands.patch.yml'
$tmp  = Join-Path $repo 'tasks\.tmp'
# 2026-11-02：原为 Anaconda envs\claude\python.exe（已随 Anaconda 卸载而消失）。
# 与被测脚本同一套探测顺序，保证「本用例自己也真能校验 YAML」。
$py = if ($env:RISKGUARD_YAML_PY) { $env:RISKGUARD_YAML_PY }
      elseif (Test-Path 'D:\Python\Agents\Scripts\python.exe') { 'D:\Python\Agents\Scripts\python.exe' }
      elseif (Test-Path (Join-Path $repo '.venv\Scripts\python.exe')) { Join-Path $repo '.venv\Scripts\python.exe' }
      else { 'python' }

$srcLines = [IO.File]::ReadAllLines($src, [Text.Encoding]::UTF8)
$firstRuleIdx = -1
for ($i = 0; $i -lt $srcLines.Count; $i++) { if ($srcLines[$i] -match "re:\s*'") { $firstRuleIdx = $i; break } }
if ($firstRuleIdx -lt 0) { throw '单源里没找到规则行' }
$n3Tail = "`r`n`r`n# N3 预算闸门`r`n- insert:`r`n    - id: custom-note`r`n      name: 'sealed-test-tail'`r`n"

$script:pass = 0; $script:fail = 0
function Assert([string]$name, [bool]$cond) {
  if ($cond) { Write-Host "  [PASS] $name" -ForegroundColor Green; $script:pass++ }
  else { Write-Host "  [FAIL] $name" -ForegroundColor Red; $script:fail++ }
}
function New-FakeHome([string]$name) {
  $h = Join-Path $tmp $name
  # 预建 -Fix 路径上 Copy-Item 需要的父目录。**注意**：脚本自 2026-10-09 起已能自建父目录
  # （fresh-machine 场景见 T7），这里预建只是让 T1–T6 聚焦各自断言、不掺入父目录缺失因素。
  foreach ($d in @('.dsh\profiles\headless', '.claude\hooks', '.codex\hooks', '.gemini\config\hooks', '.workbuddy\hooks', '.config\opencode\plugins')) {
    New-Item -ItemType Directory -Force (Join-Path $h $d) | Out-Null
  }
  return @($h, (Join-Path $h '.dsh\profiles\headless\cordis.patch.yml'))
}
function Invoke-WC([string]$fakeHome, [string]$engine, [switch]$Fix, [string]$scriptPath) {
  if (-not $scriptPath) { $scriptPath = Join-Path $repo 'scripts\riskguard-wiring-check.ps1' }
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $scriptPath)
  if ($Fix) { $argList += '-Fix' }
  $prev = $env:USERPROFILE
  try { $env:USERPROFILE = $fakeHome; $out = (& $engine @argList 2>&1 | Out-String) }
  finally { $env:USERPROFILE = $prev }
  return $out
}
function Test-PyYaml([string]$path) {
  & $py -c "import yaml, sys; sys.excepthook = lambda *a: sys.exit(3); yaml.safe_load(open(sys.argv[1], 'r', encoding='utf-8'))" $path 2>$null
  return ($LASTEXITCODE -eq 0)
}

# ---------- T1: 坏 YAML + N3 尾 → -Fix 重组 → 复验通过 → 规则一致 ----------
Write-Host "`n== T1: broken YAML + N3 tail, -Fix should rebuild + revalidate (powershell 5.1) ==" -ForegroundColor Cyan
($h1, $p1) = New-FakeHome 'fake-t1'
$broken = $srcLines.Clone()
$broken[$firstRuleIdx] = "  - { id: BROKEN-SEALED, re: 'unclosed"
[IO.File]::WriteAllText($p1, (($broken -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
Assert 'T1 pre: constructed file is indeed broken YAML' (-not (Test-PyYaml $p1))
$o1 = Invoke-WC $h1 'powershell' -Fix
Assert 'T1a YAML failure reported (YAMLException line)' ($o1.Contains('YAMLException'))
Assert 'T1b rebuild+revalidate success line ([Fix]...dsh headless...YAML)' ($o1 -match '\[Fix\][^\n]*dsh headless[^\n]*YAML')
Assert 'T1c final dsh check OK' ($o1 -match '\[OK\][^\n]*dsh headless')
Assert 'T1d healed file parses with PyYAML' (Test-PyYaml $p1)
$t1text = [IO.File]::ReadAllText($p1, [Text.Encoding]::UTF8)
Assert 'T1e user tail (N3 section) preserved' ($t1text.Contains('# N3 预算闸门') -and $t1text.Contains('sealed-test-tail'))
Assert 'T1f single-source rules present' ($t1text.Contains('deny-risk-commands') -and -not $t1text.Contains('BROKEN-SEALED'))

Write-Host "`n== T1b2: same fake home under pwsh 7 (already healed, should be consistent) ==" -ForegroundColor Cyan
$o1b = Invoke-WC $h1 'pwsh'
Assert 'T1g pwsh: dsh section consistent' ($o1b -match '\[OK\][^\n]*dsh headless')

# ---------- T2: 坏 YAML 且无 N3 标记 → 重组放弃，不得谎称修复 ----------
Write-Host "`n== T2: broken YAML without N3 tail, -Fix must not fake-fix ==" -ForegroundColor Cyan
($h2, $p2) = New-FakeHome 'fake-t2'
[IO.File]::WriteAllText($p2, ($broken -join "`r`n"), [Text.UTF8Encoding]::new($false))
$o2 = Invoke-WC $h2 'powershell' -Fix
Assert 'T2a YAML failure reported' ($o2.Contains('YAMLException'))
Assert 'T2b N3-missing reason printed' ($o2.Contains("'# N3"))
Assert 'T2c no fake rebuild success line' (-not ($o2 -match '\[Fix\][^\n]*dsh headless[^\n]*YAML'))
Assert 'T2d file left broken (unchanged)' (-not (Test-PyYaml $p2))

# ---------- T3: YAML 合法但一条规则被旧规则顶位 → 原位替换 + 复验 ----------
Write-Host "`n== T3: valid YAML with one stale rule, -Fix should replace in place ==" -ForegroundColor Cyan
($h3, $p3) = New-FakeHome 'fake-t3'
$drift = $srcLines.Clone()
$ruleIndent = [regex]::Match($srcLines[$firstRuleIdx], '^\s*').Value
$drift[$firstRuleIdx] = $ruleIndent + "- { re: 'old-fake-rule-zzz', reason: 'sealed drift' }"
[IO.File]::WriteAllText($p3, (($drift -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
Assert 'T3 pre: constructed file is valid YAML' (Test-PyYaml $p3)
$o3 = Invoke-WC $h3 'powershell' -Fix
Assert 'T3a replacement happened (file state)' (Test-PyYaml $p3)
$t3text = [IO.File]::ReadAllText($p3, [Text.Encoding]::UTF8)
Assert 'T3b stale rule removed' (-not $t3text.Contains('old-fake-rule-zzz'))
Assert 'T3c source rule restored' $t3text.Contains([regex]::Unescape('Remove-Item'))
Assert 'T3d user tail preserved' $t3text.Contains('sealed-test-tail')
Assert 'T3e final dsh check OK' ($o3 -match '\[OK\][^\n]*dsh headless')

# ---------- T4: python 缺失 → 警告一次且不静默 ----------
Write-Host "`n== T4: missing python should warn once and continue ==" -ForegroundColor Cyan
($h4, $p4) = New-FakeHome 'fake-t4'
[IO.File]::WriteAllText($p4, (($srcLines -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
# 2026-11-02：改用显式覆盖变量构造「python 缺失」。此前靠字符串替换脚本里的硬编码路径，
# 而硬编码路径已改成逐级探测，替换法不再成立；RISKGUARD_YAML_PY 一旦设置就只认它（见被测脚本）。
$prevYamlPy = $env:RISKGUARD_YAML_PY
try {
  $env:RISKGUARD_YAML_PY = 'D:\nonexistent\sealed-test\python.exe'
  $o4 = Invoke-WC $h4 'powershell' -Fix
} finally { $env:RISKGUARD_YAML_PY = $prevYamlPy }
$warnCount = ([regex]::Matches($o4, [regex]::Escape('D:\nonexistent\sealed-test\python.exe'))).Count
Assert 'T4a warn line with missing-python path appears exactly once' ($warnCount -eq 1)
Assert 'T4b rule comparison still ran and consistent' ($o4 -match '\[OK\][^\n]*dsh headless')

# ---------- T5: config.toml 的 hooks.state（Codex 信任账本）不得被当成内联注册误报 ----------
# 回归来源（2026-09-30 23:55 实测）：首版反转检查用 `^\s*\[\[?\s*hooks` 直接匹配，把 Codex 在 /hooks
# 勾选信任后写入的 `[hooks.state.'...']` 也算进去 → 用户一信任钩子，巡线就每 5 分钟假阳性 exit 1。
# 断言用 ASCII 锚点（输出行含 `.codex\config.toml` 路径），避开 PS 5.1 对中文的 GBK 误读。
Write-Host "`n== T5: [hooks.state] trust ledger must not be flagged; inline [[hooks.PreToolUse]] must be ==" -ForegroundColor Cyan
($h5, $p5) = New-FakeHome 'fake-t5'
$cfg5 = Join-Path $h5 '.codex\config.toml'
$stateOnly = "[hooks.state.'" + 'C:\fake\.codex\hooks.json:pre_tool_use:0:0' + "']`r`n" +
             'trusted_hash = "sha256:0000000000000000000000000000000000000000000000000000000000000000"' + "`r`n"
[IO.File]::WriteAllText($cfg5, $stateOnly, [Text.UTF8Encoding]::new($false))
$o5 = Invoke-WC $h5 'powershell'
Assert 'T5a trust-ledger-only config.toml is NOT [!!]' (-not ($o5 -match '\[!!\][^\n]*\.codex\\config\.toml'))
Assert 'T5b trust-ledger-only config.toml IS [OK]' ($o5 -match '\[OK\][^\n]*\.codex\\config\.toml')

$inline5 = $stateOnly + "`r`n" + '[[hooks.PreToolUse]]' + "`r`n" + 'matcher = "^Bash$"' + "`r`n"
[IO.File]::WriteAllText($cfg5, $inline5, [Text.UTF8Encoding]::new($false))
$o5b = Invoke-WC $h5 'powershell'
Assert 'T5c inline [[hooks.PreToolUse]] IS still [!!]' ($o5b -match '\[!!\][^\n]*\.codex\\config\.toml')
$o5c = Invoke-WC $h5 'pwsh'
Assert 'T5d same verdict under pwsh 7' ($o5c -match '\[!!\][^\n]*\.codex\\config\.toml')

# ---------- T6: 块式规则（re/reason 分行）不得被误判缺失；-Fix 需能整段原位替换 ----------
# 回归来源（2026-10-09）：dsh desktop profile 的规则是块式写法（`- {` / `re:` / `reason:` / `}`），
# 而旧检测器按「整行 Trim() 后文本」比对 → 恒报「规则缺失 43 条」，-Fix 也因只认单行而修不动，
# 计划任务每 5 分钟假阳性 exit 1（09-29 起累计 300+ 条）。本用例把它钉死。
function Convert-ToBlockForm([string[]]$lines) {
  $out = [System.Collections.Generic.List[string]]::new()
  foreach ($l in $lines) {
    $m = [regex]::Match($l, "^(\s*)- \{ re: '((?:[^']|'')*)', reason: '((?:[^']|'')*)' \}\s*$")
    if ($m.Success) {
      $ind = $m.Groups[1].Value
      $out.Add($ind + '- {')
      $out.Add($ind + "    re: '" + $m.Groups[2].Value + "',")
      $out.Add($ind + "    reason: '" + $m.Groups[3].Value + "'")
      $out.Add($ind + '  }')
    } else { $out.Add($l) }
  }
  return ,$out
}
Write-Host "`n== T6: block-form rules must be detected as consistent (and -Fix must replace in place) ==" -ForegroundColor Cyan
($h6, $p6) = New-FakeHome 'fake-t6'
$blockLines = Convert-ToBlockForm $srcLines
[IO.File]::WriteAllText($p6, (($blockLines -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
Assert 'T6 pre: block-form file is valid YAML' (Test-PyYaml $p6)
$o6 = Invoke-WC $h6 'powershell'
Assert 'T6a block-form detected CONSISTENT (no false missing)' ($o6 -match '\[OK\][^\n]*dsh headless')
Assert 'T6b no "rule missing" false positive for block-form' (-not ($o6 -match '\[!!\][^\n]*dsh headless[^\n]*'))
$o6b = Invoke-WC $h6 'pwsh'
Assert 'T6c same verdict under pwsh 7' ($o6b -match '\[OK\][^\n]*dsh headless')

# T6d: 块式文件里放一条陈旧块式规则 → -Fix 整段原位替换
($h6d, $p6d) = New-FakeHome 'fake-t6d'
$blockDrift = Convert-ToBlockForm $srcLines
# 在块式数组里定位**第一条规则块**的起始行（Convert-ToBlockForm 会把每条 inline 规则变成 4 行）
$bi = -1
for ($i = 0; $i -lt $blockDrift.Count; $i++) { if ($blockDrift[$i].TrimStart() -match '^-\s*\{') { $bi = $i; break } }
if ($bi -lt 0) { throw 'T6d: block-form 数组里没找到规则块起始行' }
$driftIndent = [regex]::Match($blockDrift[$bi], '^\s*').Value
$blkStale = @($driftIndent + '- {', $driftIndent + "    re: 'old-fake-rule-block-zzz',", $driftIndent + "    reason: 'sealed block drift'", $driftIndent + '  }')
$blockDrift2 = @($blockDrift[0..($bi-1)]) + @($blkStale) + @($blockDrift[($bi+4)..($blockDrift.Count-1)])
[IO.File]::WriteAllText($p6d, (($blockDrift2 -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
Assert 'T6d pre: drifted block-form file is valid YAML' (Test-PyYaml $p6d)
$o6d = Invoke-WC $h6d 'powershell' -Fix
$t6dtext = [IO.File]::ReadAllText($p6d, [Text.Encoding]::UTF8)
Assert 'T6e stale block rule removed' (-not $t6dtext.Contains('old-fake-rule-block-zzz'))
Assert 'T6f source rule restored' $t6dtext.Contains([regex]::Unescape('Remove-Item'))
Assert 'T6g user tail preserved' $t6dtext.Contains('sealed-test-tail')
Assert 'T6h final dsh check OK after block -Fix' ($o6d -match '\[OK\][^\n]*dsh headless')
Assert 'T6i healed block-form file still parses' (Test-PyYaml $p6d)

# ---------- T7: 全新机器（只有 dsh profile，其余 Agent 目录与 settings.json 全缺）—— -Fix 不得崩 ----------
# 回归来源（2026-09-28 密封测试发现，docs/TODO.md 已登记）：目标 home 缺 ~/.claude/hooks 等父目录时，
# Restore-Single-Source 的 Copy-Item 抛 DirectoryNotFoundException 撞脚本级 EAP=Stop，**终止整个巡检**
# （dsh 段都跑不到）；settings.json 段 node 读不到缺失文件也失败。本用例钉死「能跑到 dsh 段且建出父目录」。
Write-Host "`n== T7: fresh machine (missing parent dirs + missing settings.json), -Fix must not abort ==" -ForegroundColor Cyan
$h7 = Join-Path $tmp 'fake-t7-minimal'
# 2026-10-27：本段跑完会在夹具里留下 .claude/.codex 等目录；**复跑时** T7 pre 断言（要求全新机器）
# 会因旧残留恒红。先清掉旧夹具（进回收站，遵守删除铁律），保证本用例可重复执行。
if (Test-Path $h7) {
  Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction SilentlyContinue
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($h7, 'OnlyErrorDialogs', 'SendToRecycleBin')
}
New-Item -ItemType Directory -Force (Join-Path $h7 '.dsh\profiles\headless') | Out-Null
$p7 = Join-Path $h7 '.dsh\profiles\headless\cordis.patch.yml'
[IO.File]::WriteAllText($p7, (($srcLines -join "`r`n") + $n3Tail), [Text.UTF8Encoding]::new($false))
Assert 'T7 pre: no .claude dir yet' (-not (Test-Path (Join-Path $h7 '.claude')))
$o7 = Invoke-WC $h7 'powershell' -Fix
Assert 'T7a did NOT abort with DirectoryNotFound' (-not ($o7 -match 'DirectoryNotFoundException'))
Assert 'T7b reached the dsh section (dsh headless judged)' ($o7 -match 'dsh headless')
Assert 'T7c final dsh check OK on fresh machine' ($o7 -match '\[OK\][^\n]*dsh headless')
Assert 'T7d claude hook parent dir auto-created + file restored' (Test-Path (Join-Path $h7 '.claude\hooks\dangerous-commands.ps1'))
Assert 'T7e claude settings.json created (was missing)' (Test-Path (Join-Path $h7 '.claude\settings.json'))
# 2026-10-27：CC 2.1.311 的两种「注册了但拦不住」形态必须在 -Fix 产物里就排除：
#   matcher 不覆盖 PowerShell → PowerShell 工具调用不进 hook；命令里有反斜杠 → POSIX 派发下 exit 127。
$t7settings = Get-Content (Join-Path $h7 '.claude\settings.json') -Raw
Assert 'T7f generated hook matcher covers PowerShell' ($t7settings -match 'Bash\|PowerShell')
Assert 'T7g generated hook command has no backslash path' (-not ($t7settings -match '\\\\'))

# ---------- T8: profile 整个 deny-risk-commands 段缺失 → -Fix 追加注入（不是只报红） ----------
# 回归来源（2026-11-02）：dsh 0.2.1-rc.5 期间 ~/.dsh/profiles/desktop/cordis.patch.yml 只剩
# llm-pi-ai + agent-default-model，整段门禁没了；旧巡检对「整段缺失」只报 [!!]、-Fix 也修不动，
# 于是计划任务每轮都红、桌面端实际裸奔。本用例把「追加 + 保留原有内容 + YAML 仍合法」钉死。
Write-Host "`n== T8: profile without deny-risk-commands, -Fix must inject the block ==" -ForegroundColor Cyan
($h8, $p8) = New-FakeHome 'fake-t8'
$noGuard = @(
  '- insert:',
  '    - id: llm-pi-ai',
  "      name: 'sealed-user-provider'",
  '      config:',
  '        providers: {}',
  '- id: agent-default-model',
  '  config:',
  '    provider: sealed',
  "    model: 'x/y'"
)
[IO.File]::WriteAllText($p8, ($noGuard -join "`r`n"), [Text.UTF8Encoding]::new($false))
Assert 'T8 pre: file has no guard registration' (-not ([IO.File]::ReadAllText($p8, [Text.Encoding]::UTF8).Contains('deny-risk-commands')))
Assert 'T8 pre: file is valid YAML before fix' (Test-PyYaml $p8)
$o8 = Invoke-WC $h8 'powershell' -Fix
$t8 = [IO.File]::ReadAllText($p8, [Text.Encoding]::UTF8)
Assert 'T8a injection happened (file state)' ($t8.Contains('deny-risk-commands'))
Assert 'T8b pre-existing user content preserved' ($t8.Contains('sealed-user-provider') -and $t8.Contains('agent-default-model'))
Assert 'T8c injected file still parses with PyYAML' (Test-PyYaml $p8)
Assert 'T8d final dsh check OK after injection' ($o8 -match '\[OK\][^\n]*dsh headless')
Assert 'T8e all single-source rules injected' (([regex]::Matches($t8, "re:\s*'")).Count -eq ([regex]::Matches(($srcLines -join "`n"), "re:\s*'")).Count)

# ---------- T9/T10/T11: Cursor 接线（2026-11-08 新增）----------
# 回归背景：cursor 段把 ps1 副本 + ~/.cursor/hooks.json 纳入巡检；hooks.json 是用户共享文件，
# 必须**幂等合并**（保留用户已有事件/条目），解析失败时**拒绝覆盖**。
Write-Host "`n== T9: cursor hooks.json missing, -Fix must write preToolUse(matcher Shell) ==" -ForegroundColor Cyan
$tmp9 = New-FakeHome ('fake-t9-' + (Get-Date -Format 'HHmmssfff')); $h9 = $tmp9[0]
$o9 = Invoke-WC $h9 'powershell' -Fix
$c9 = Join-Path $h9 '.cursor\hooks.json'
Assert 'T9a pre-fix report flags cursor hooks.json' ($o9 -match '\[!!\][^\n]*cursor hooks.json')
Assert 'T9b hooks.json created' (Test-Path $c9)
$j9 = Get-Content $c9 -Raw -Encoding UTF8 | ConvertFrom-Json
$e9 = @($j9.hooks.preToolUse)[0]
Assert 'T9c schema version is 1' ($j9.version -eq 1)
Assert 'T9d matcher covers Shell + Delete' (($e9.matcher -match 'Shell') -and ($e9.matcher -match 'Delete'))
Assert 'T9e failClosed is true (adapter emits explicit allow since 2026-12-04)' ($e9.failClosed -eq $true)
Assert 'T9f timeout >= 10s' ([int]$e9.timeout -ge 10)
Assert 'T9g command points at the cursor adapter' ($e9.command -match 'cursor-riskguard-adapter\.ps1')
Assert 'T9h ps1 copy restored into cursor hooks dir' (Test-Path (Join-Path $h9 '.cursor\hooks\dangerous-commands.ps1'))
Assert 'T9h2 adapter copy restored into cursor hooks dir' (Test-Path (Join-Path $h9 '.cursor\hooks\cursor-riskguard-adapter.ps1'))
$o9b = Invoke-WC $h9 'powershell'
Assert 'T9i second run is clean for cursor' (($o9b -match '\[OK\][^\n]*cursor hooks.json') -and -not ($o9b -match '\[!!\][^\n]*cursor'))

Write-Host "`n== T10: user-authored cursor hooks preserved (merge, not overwrite) ==" -ForegroundColor Cyan
$tmp10 = New-FakeHome ('fake-t10-' + (Get-Date -Format 'HHmmssfff')); $h10 = $tmp10[0]
New-Item -ItemType Directory -Force (Join-Path $h10 '.cursor') | Out-Null
$userCfg = '{"version":1,"hooks":{"sessionStart":[{"command":"echo hi"}],"preToolUse":[{"command":"other-tool.exe","matcher":"Read"}]}}'
[IO.File]::WriteAllText((Join-Path $h10 '.cursor\hooks.json'), $userCfg, [Text.UTF8Encoding]::new($false))
$null = Invoke-WC $h10 'powershell' -Fix
$j10 = Get-Content (Join-Path $h10 '.cursor\hooks.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Assert 'T10a existing sessionStart hook preserved' (@($j10.hooks.sessionStart).Count -eq 1)
Assert 'T10b unrelated preToolUse entry preserved' (@($j10.hooks.preToolUse | Where-Object { $_.command -eq 'other-tool.exe' }).Count -eq 1)
Assert 'T10c cursor guard entry added' (@($j10.hooks.preToolUse | Where-Object { $_.command -match 'cursor-riskguard-adapter' }).Count -eq 1)

Write-Host "`n== T11: invalid cursor hooks.json, -Fix must not overwrite ==" -ForegroundColor Cyan
$tmp11 = New-FakeHome ('fake-t11-' + (Get-Date -Format 'HHmmssfff')); $h11 = $tmp11[0]
New-Item -ItemType Directory -Force (Join-Path $h11 '.cursor') | Out-Null
$badCfg = '{ broken-json'
$c11 = Join-Path $h11 '.cursor\hooks.json'
[IO.File]::WriteAllText($c11, $badCfg, [Text.UTF8Encoding]::new($false))
$null = Invoke-WC $h11 'powershell' -Fix
$bk11 = Join-Path $h11 '.risk-guard-backup\riskguard-wiring-check'
Assert 'T11a invalid config left byte-identical' ((Get-Content $c11 -Raw -Encoding UTF8) -eq $badCfg)
Assert 'T11b no cursor backup written (fix path not taken)' (-not (Test-Path $bk11) -or @(Get-ChildItem $bk11 -Filter '*cursor-hooks.json*' -ErrorAction SilentlyContinue).Count -eq 0)

# ---------- T12: ps1 副本只有行尾不同（LF vs CRLF）时不算漂移（2026-12-10）----------
# 回归背景：`.gitattributes` 把 `*.ps1` 规范成 CRLF（检出时改写），而 installer 写出的部署副本是 LF。
# 旧判据用字节哈希，于是每次新装/升级后巡检都报 `[!!] ps1: …`，直到 5 分钟后的 `-Fix` 覆盖回 CRLF 才转绿
# ——纯假警报。现改为忽略 CRLF/LF 的内容哈希；本用例同时钉住「真漂移仍然要报」。
Write-Host "`n== T12: LF-only ps1 copy is not drift; real content change still is ==" -ForegroundColor Cyan
$tmp12 = New-FakeHome ('fake-t12-' + (Get-Date -Format 'HHmmssfff')); $h12 = $tmp12[0]
$null = Invoke-WC $h12 'powershell' -Fix
$p12 = Join-Path $h12 '.claude\hooks\dangerous-commands.ps1'
Assert 'T12 pre: ps1 copy exists after -Fix' (Test-Path $p12)
$b12 = [IO.File]::ReadAllBytes($p12)
$lf12 = [System.Collections.Generic.List[byte]]::new()
for ($i = 0; $i -lt $b12.Length; $i++) {
  if ($b12[$i] -eq 0x0D -and ($i + 1) -lt $b12.Length -and $b12[$i + 1] -eq 0x0A) { continue }
  $lf12.Add($b12[$i])
}
[IO.File]::WriteAllBytes($p12, $lf12.ToArray())
Assert 'T12 pre: the rewritten copy really is smaller (LF only)' ($lf12.Count -lt $b12.Length)
$o12 = Invoke-WC $h12 'powershell'
Assert 'T12a LF-only copy not reported as drift' (($o12 -match '\[OK\][^\n]*ps1: claude hooks') -and -not ($o12 -match '\[!!\][^\n]*ps1: claude hooks'))
[IO.File]::AppendAllText($p12, "`n# drift-probe", [Text.UTF8Encoding]::new($false))
$o12b = Invoke-WC $h12 'powershell'
Assert 'T12b real content drift still reported' ($o12b -match '\[!!\][^\n]*ps1: claude hooks')
Assert 'T12c -Fix heals it back to the single source' ((Invoke-WC $h12 'powershell' -Fix) -and -not ((Invoke-WC $h12 'powershell') -match '\[!!\][^\n]*ps1: claude hooks'))

Write-Host "`n===== sealed test total: $($script:pass) pass / $($script:fail) fail =====" -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 }
