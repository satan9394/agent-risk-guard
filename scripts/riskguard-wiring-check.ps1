# riskguard-wiring-check.ps1 — RiskGuard 生产接线巡检 + 自愈
#
# 背景（real-agent-conformance-final-report 遗留第 1 条）：claude-code settings.json 的
# PreToolUse 曾多次被外部还原丢失（hooks 只剩 Setup、bypassPermissions），防护静默失效（fail-open）。
# 本脚本把「doctor 巡检 + 接线在位/hash 校验」立为日常治理动作：缺即报，-Fix 则从仓库单源恢复。
#
# 用法：
#   pwsh scripts/riskguard-wiring-check.ps1            # 只读巡检，缺失/漂移即非零退出
#   pwsh scripts/riskguard-wiring-check.ps1 -Fix       # 巡检并自动从单源恢复（备份进回收站目录）
#
# 检查点（单一规则源纪律，全部期望字节一致）：
#   ps1      : .claude/hooks + .codex/hooks + .gemini/config/hooks + .workbuddy/hooks + .cursor/hooks ← assets/hooks/dangerous-commands.ps1
#              （每个目标配自己的单源；agy 适配器用 assets/hooks/agy-dangerous-commands.ps1）
#   opencode : .config/opencode/plugins ← 仓库 assets/opencode/agent-risk-guard.ts
#   dsh      : profiles/*/cordis.patch.yml ← 仓库 assets/dsh/deny-risk-commands.patch.yml
#              （组合文件不整比 hash，改为**逐条正则文本比对**；缺任一条即失败，-Fix 按单源替换）
#   skill    : .claude/skills/custom/agent-risk-guard-audit ← 仓库 skills/agent-risk-guard/
#              （逐文件 SHA256 比对，忽略行尾；**另**校验 repo skill 内的生产镜像
#               —— scripts/{dangerous-commands,agy-dangerous-commands}.ps1、
#               scripts/opencode/agent-risk-guard.ts、assets/dsh/deny-risk-commands.patch.yml
#               —— 分别 == assets/ 下各自的单源；否则「repo skill ↔ 安装 skill」这对镜像
#               可以一起旧着，照 skill 部署即装回旧版）
#   接线     : cc settings.json PreToolUse 在位 / codex hooks.json（唯一表示；config.toml 内联已于 2026-09-30 去重） / agy hooks.json / dsh patch 注入
#
# 退出码：0 = 全部 OK；1 = 发现缺失或漂移（-Fix 后仍残留）；2 = 本机无法定位仓库单源

param([switch]$Fix)

$ErrorActionPreference = 'Stop'
# 2026-11-08：原硬编码 `...\workspace\2026_08_21\agent-risk-guard`（下划线）。仓库改为
# `workspace\2026\08\21\...` 后该路径不存在 → 计划任务从 00:40 起每 5 分钟 `exit=2`，
# 巡检与 `-Fix` 自愈长期空转（实测日志见 ~/.risk-guard-backup/wiring-check-task.log）。
# 改为由脚本自身位置推导仓库根；`RISKGUARD_REPO` 可显式覆盖（便于测试或搬移）。
$repo = if ($env:RISKGUARD_REPO) { $env:RISKGUARD_REPO } else { Split-Path -Parent $PSScriptRoot }
$userHome = $env:USERPROFILE
$backupRoot = Join-Path $userHome '.risk-guard-backup'
$issues = @()

function Write-Check([string]$name, [bool]$ok, [string]$detail) {
  if ($ok) { Write-Host ("  [OK]  {0}  {1}" -f $name, $detail) -ForegroundColor Green }
  else     { Write-Host ("  [!!]  {0}  {1}" -f $name, $detail) -ForegroundColor Red; $script:issues += $name }
}

function Backup-File([string]$src) {
  if (-not $Fix) { return }
  try {
    $stamp = Get-Date -f 'yyyyMMddHHmmss'
    $rel = $src.Substring($userHome.Length).TrimStart('\').Replace('\', '-')
    $dir = Join-Path $backupRoot 'riskguard-wiring-check'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Copy-Item $src (Join-Path $dir ("{0}.{1}.bak" -f $rel, $stamp)) -Force
  } catch { Write-Host "  备份失败(继续): $($_.Exception.Message)" -ForegroundColor Yellow }
}

function Restore-Single-Source([string]$dest, [string]$source, [string]$label) {
  if (-not $Fix) { return }
  if (Test-Path $source) {
    Backup-File $dest
    # 2026-10-09 修复「-Fix 不支持全新机器」：目标 home 缺父目录（如从没装过该 Agent 的机器上
    # 没有 ~/.claude/hooks）时，Copy-Item 会抛 DirectoryNotFoundException，撞脚本级 EAP=Stop
    # 直接终止整个巡检（dsh 段都跑不到）。restore 前先把父目录建出来。
    try {
      $parent = Split-Path -Parent $dest
      if ($parent -and -not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    } catch { Write-Host ("  建父目录失败(继续尝试写入): " + $_.Exception.Message) -ForegroundColor Yellow }
    Copy-Item $source $dest -Force
    Write-Host ("  [Fix] 已从单源恢复 {0}" -f $label) -ForegroundColor Cyan
  } else {
    Write-Host ("  [Fix] 单源缺失，无法恢复 {0}（来源: {1}）" -f $label, $source) -ForegroundColor Yellow
  }
}

Write-Host "RiskGuard 生产接线巡检（$(Get-Date -f 'yyyy-MM-dd HH:mm:ss')）" -ForegroundColor White
Write-Host "仓库单源: $repo"

if (-not (Test-Path $repo)) { Write-Host "单源仓库不存在: $repo" -ForegroundColor Red; exit 2 }

# ---- 0. 仓库单源自身存在性 ----
$srcPs1    = Join-Path $repo 'assets\hooks\dangerous-commands.ps1'
$srcPs1Agy = Join-Path $repo 'assets\hooks\agy-dangerous-commands.ps1'
$srcOc     = Join-Path $repo 'assets\opencode\agent-risk-guard.ts'
$srcDsh    = Join-Path $repo 'assets\dsh\deny-risk-commands.patch.yml'
$srcBridge = Join-Path $repo 'assets\shared\riskguard-bridge.mjs'
$srcPiExt  = Join-Path $repo 'assets\pi\riskguard-extension.ts'
$srcSh     = Join-Path $repo 'skills\agent-risk-guard\scripts\dangerous-commands.sh'
$srcCursorAdapter = Join-Path $repo 'assets\hooks\cursor-riskguard-adapter.ps1'
$srcCopilotAdapter = Join-Path $repo 'assets\hooks\copilot-riskguard-adapter.ps1'
$srcGrokAdapter = Join-Path $repo 'assets\hooks\grok-riskguard-adapter.ps1'
$srcDevinAdapter = Join-Path $repo 'assets\hooks\devin-riskguard-adapter.ps1'
$srcWorkbuddyWrapper = Join-Path $repo 'assets\hooks\dangerous-commands-workbuddy-wrapper.ps1'
$srcMcpAdapter = Join-Path $repo 'assets\hooks\mcp-riskguard-adapter.ps1'
Write-Check '单源 ps1 存在' (Test-Path $srcPs1) $srcPs1
Write-Check '单源 agy 适配器存在' (Test-Path $srcPs1Agy) $srcPs1Agy
Write-Check '单源 opencode 存在' (Test-Path $srcOc) $srcOc
Write-Check '单源 dsh patch 存在' (Test-Path $srcDsh) $srcDsh
Write-Check '单源 shared bridge 存在' (Test-Path $srcBridge) $srcBridge
Write-Check '单源 pi 扩展存在' (Test-Path $srcPiExt) $srcPiExt
Write-Check '单源 sh 引擎存在' (Test-Path $srcSh) $srcSh
Write-Check '单源 cursor 适配器存在' (Test-Path $srcCursorAdapter) $srcCursorAdapter
Write-Check '单源 copilot 适配器存在' (Test-Path $srcCopilotAdapter) $srcCopilotAdapter
Write-Check '单源 grok 适配器存在' (Test-Path $srcGrokAdapter) $srcGrokAdapter
Write-Check '单源 devin 适配器存在' (Test-Path $srcDevinAdapter) $srcDevinAdapter
if (-not (Test-Path $srcPs1) -or -not (Test-Path $srcPs1Agy) -or -not (Test-Path $srcOc) -or -not (Test-Path $srcDsh) -or -not (Test-Path $srcBridge) -or -not (Test-Path $srcPiExt) -or -not (Test-Path $srcSh) -or -not (Test-Path $srcCursorAdapter) -or -not (Test-Path $srcCopilotAdapter) -or -not (Test-Path $srcGrokAdapter) -or -not (Test-Path $srcDevinAdapter)) { exit 2 }

function Test-Hash([string]$expected, [string]$path) {
  if (-not (Test-Path $path)) { return $false }
  return ((Get-FileHash $path -Algorithm SHA256).Hash -eq $expected)
}

# ---- 1. ps1 生产 hook vs 各自的单源 ----
# 2026-09-21：此前这里硬编码 `dangerous-commands.ps1` 的三个落点，**漏了 agy 适配器** ——
# 于是 `~/.gemini/config/hooks/agy-dangerous-commands.ps1` 是唯一没有哈希纪律的生产脚本：
# 单源改了它不会报，`-Fix` 也不会回灌（实测漂移 3,400B vs 4,525B 而巡检仍 exit 0）。
# 注意：每个目标必须配**自己的单源** —— 用同一个源回灌会把 agy 适配器覆盖成规则引擎。
Write-Host "`n[ps1 危险命令 hook 与 agy 适配器]"
$ps1Targets = @(
  @{ dest = (Join-Path $userHome '.claude\hooks\dangerous-commands.ps1');             src = $srcPs1;    label = 'claude hooks' },
  @{ dest = (Join-Path $userHome '.codex\hooks\dangerous-commands.ps1');              src = $srcPs1;    label = 'codex hooks' },
  @{ dest = (Join-Path $userHome '.gemini\config\hooks\dangerous-commands.ps1');       src = $srcPs1;    label = 'gemini hooks' },
  @{ dest = (Join-Path $userHome '.gemini\config\hooks\agy-dangerous-commands.ps1');   src = $srcPs1Agy; label = 'agy adapter' },
  # 2026-09-21 新增：WorkBuddy（CodeBuddy Code 桌面版）的 hook 落点。此前完全不在巡检内，
  # 每次改单源都要靠人工记忆同步 —— 实测漏过两次（副本落后一版而巡检仍报 OK）。
  @{ dest = (Join-Path $userHome '.workbuddy\hooks\dangerous-commands.ps1');           src = $srcPs1;    label = 'workbuddy hooks' },
  # 2026-12-04：WorkBuddy 的 hook 命令原来是 POSIX 前缀（`RG_ALLOW_DELETE=1 "<exe>" …`），
  # cmd.exe 派发下直接失败（'RG_ALLOW_DELETE' is not recognized，exit 1 / 零输出＝放行）。
  # 现在命令只指向这个包装脚本，开关写在脚本里 —— 三种 shell 都能跑，且开关不再依赖 shell 语法。
  @{ dest = (Join-Path $userHome '.workbuddy\hooks\dangerous-commands-workbuddy.ps1');  src = $srcWorkbuddyWrapper; label = 'workbuddy wrapper' },
  # 2026-11-08 新增：Cursor（桌面 3.29.9 / cursor-agent 2026.11.05-86047df）。
  # 官方 hook 位置是 ~/.cursor/hooks.json + ~/.cursor/hooks/*；复用同一 ps1 规则引擎，
  # 只是事件名/返回格式由 hooks.json 适配（不新增任何规则）。
  @{ dest = (Join-Path $userHome '.cursor\hooks\dangerous-commands.ps1');             src = $srcPs1;    label = 'cursor hooks' },
  # 2026-11-11: Cursor preToolUse 的原生 Delete 工具无法走回收站，单独用适配器翻译
  # Cursor 的 {"permission":"deny"} 协议；Shell 仍转给上面的共享引擎判定。
  @{ dest = (Join-Path $userHome '.cursor\hooks\cursor-riskguard-adapter.ps1');      src = $srcCursorAdapter; label = 'cursor adapter' },
  # 2026-12-04：MCP 工具门禁（Claude 的 matcher mcp__.*、Cursor 的 beforeMCPExecution 都用它）
  @{ dest = (Join-Path $userHome '.claude\hooks\mcp-riskguard-adapter.ps1');           src = $srcMcpAdapter; label = 'claude mcp adapter' },
  @{ dest = (Join-Path $userHome '.cursor\hooks\mcp-riskguard-adapter.ps1');           src = $srcMcpAdapter; label = 'cursor mcp adapter' },
  # 2026-11-12: Copilot CLI 的 preToolUse 也是自家协议，适配层与引擎一起落到 ~/.copilot/hooks\。
  @{ dest = (Join-Path $userHome '.copilot\hooks\dangerous-commands.ps1');             src = $srcPs1;    label = 'copilot engine' },
  @{ dest = (Join-Path $userHome '.copilot\hooks\copilot-riskguard-adapter.ps1');     src = $srcCopilotAdapter; label = 'copilot adapter' },
  # 2026-11-13: Grok Build 的 PreToolUse 也是自家协议（{"decision":"deny"} + exit 2）。
  @{ dest = (Join-Path $userHome '.grok\hooks\dangerous-commands.ps1');                 src = $srcPs1;    label = 'grok engine' },
  @{ dest = (Join-Path $userHome '.grok\hooks\grok-riskguard-adapter.ps1');            src = $srcGrokAdapter; label = 'grok adapter' },
  # 2026-11-13: Devin（Windsurf 的继任者）CLI 已装，hook 契约换成 PreToolUse + matcher exec。
  @{ dest = (Join-Path $userHome '.devin\hooks\dangerous-commands.ps1');                src = $srcPs1;    label = 'devin engine' },
  @{ dest = (Join-Path $userHome '.devin\hooks\devin-riskguard-adapter.ps1');           src = $srcDevinAdapter; label = 'devin adapter' }
)
foreach ($t in $ps1Targets) {
  $ok = Test-Hash (Get-FileHash $t.src -Algorithm SHA256).Hash $t.dest
  Write-Check ("ps1: " + $t.label) $ok $t.dest
  if (-not $ok) { Restore-Single-Source $t.dest $t.src $t.label }
}

# ---- 2. opencode 生产插件 vs 单源 ----
Write-Host "`n[opencode 插件]"
$hashOc = (Get-FileHash $srcOc -Algorithm SHA256).Hash
$ocDest = Join-Path $userHome '.config\opencode\plugins\agent-risk-guard.ts'
$ok = Test-Hash $hashOc $ocDest
Write-Check 'opencode 插件 hash 一致' $ok $ocDest
if (-not $ok) { Restore-Single-Source $ocDest $srcOc 'opencode' }
# opencode.json 注册检查（V1/V2 形态分流）
# 2026-09-22：此前只认 V1 形态 —— 要求在 opencode.json 里能匹配到
# `agent-risk-guard|destructive-operation-guard`。V2（`@opencode/cli` >= 2.0）改为
# **本地插件由 `plugins/` 目录自动发现**，配置里本就不该出现该字符串（见 PR #25 的
# `detectOpencodeConfigMode` / `findOpencodeRiskGuardRef`），于是本项在 V2 机器上
# **每 30 分钟恒报一次且 -Fix 修不掉**（该项不写文件），形成永久噪音。
# 现按与 `packages/installer/src/merge.ts` 同一套判据分流：
#   v2 → wiring 由 `plugins/` 目录产物决定（上面第 2 段已做 hash 校验），此处只断言产物在位；
#        若配置里仍残留 V1 文件路径引用只记 note（V2 会忽略，merge 会清理），不算问题。
#   v1 → 保持原行为：必须在 `plugin` 数组里找到引用。
$ocJson    = Join-Path $userHome '.config\opencode\opencode.json'
$ocCliJson = Join-Path $userHome '.config\opencode\cli.json'
$ocCfg     = $null
if (Test-Path $ocJson) {
  try { $ocCfg = Get-Content $ocJson -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $ocCfg = $null }
}
# 与 merge.ts 同序：先看 plugins/plugin 两键，都没有时用 cli.json 作 V2 旁证。
$ocModeV2 = $false
if ($ocCfg -and $ocCfg.PSObject.Properties.Name -contains 'plugins') { $ocModeV2 = $true }
elseif ($ocCfg -and $ocCfg.PSObject.Properties.Name -contains 'plugin') { $ocModeV2 = $false }
elseif (Test-Path $ocCliJson) { $ocModeV2 = $true }

if ($ocModeV2) {
  # V2：自动发现，判定看产物（与第 2 段同源）；配置里不该有该字符串。
  $ocArtifact = Test-Path $ocDest
  Write-Check 'opencode.json 插件注册（V2 目录自动发现）' $ocArtifact $ocDest
  $legacyRef = ($ocCfg -and ((Get-Content $ocJson -Raw -Encoding UTF8) -match 'agent-risk-guard|destructive-operation-guard'))
  if ($legacyRef) { Write-Host "  [note] opencode.json 仍残留 V1 文件路径引用（V2 忽略，merge 会清理）" -ForegroundColor Yellow }
} else {
  $ocReg = (Test-Path $ocJson) -and ((Get-Content $ocJson -Raw -Encoding UTF8) -match 'agent-risk-guard|destructive-operation-guard')
  Write-Check 'opencode.json 插件注册（V1 plugin 数组）' $ocReg $ocJson
}

# ---- 3. dsh patch 生产 vs 单源（逐条正则比对）----
Write-Host "`n[dsh pre-execute 门禁]"
$hashDsh = (Get-FileHash $srcDsh -Algorithm SHA256).Hash
# 单源的「规则块」正文（从 `- insert:` 起，跳过文件头注释），供「profile 完全没有该注入」时追加。
# 2026-11-02：dsh desktop profile 在 0.2.1-rc.5 期间的改写中丢了整个 deny-risk-commands 段，
# 而本巡检此前对「整段缺失」只会报 [!!]（-Fix 也只修「有注入但规则漂移」）——
# 结果是每次报告都红、自愈却修不动，桌面端实际裸奔。现在 -Fix 会把该段追加到文件末尾
# （顶层是 YAML 序列，末尾追加一个 insert 项即可，与单源头部注释的用法说明一致）。
$srcDshText = [System.IO.File]::ReadAllText($srcDsh, [System.Text.Encoding]::UTF8)
$srcDshBlockIdx = $srcDshText.IndexOf('- insert:')
$srcDshBlock = if ($srcDshBlockIdx -ge 0) { $srcDshText.Substring($srcDshBlockIdx).Trim() } else { $null }

# 抽取规则条目：**格式无关** —— inline 写法（`- { re: '…', reason: '…' }` 单行）
# 与块式写法（`- {` / `re: '…'` / `reason: '…'` / `}` 各占一行）都识别为同一条规则。
# 返回对象数组，每个含：Key = "<re>|||<reason>"（比对用）、Raw（整条原文含缩进）、
#   Indent（条目起始行的前导空白）、Start/End（字符偏移，供 -Fix 做整条原位替换）。
# 2026-10-09 修复：旧实现按「整行 Trim() 后的文本」比对，块式写法（re/reason 分行）永远
#   对不上 inline 单源 → dsh desktop profile 恒报「规则缺失 43 条」且 -Fix 修不动，计划任务
#   每 5 分钟假阳性 exit 1（实测 09-29 起累计 300+ 条日志）。见 docs/decisions.md。
function Get-RuleEntries([string]$path) {
  $text = [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)

  # 行起始偏移 + 逐行文本（去尾部 CR/LF）
  $lineStarts = [System.Collections.Generic.List[int]]::new()
  $lineStarts.Add(0)
  for ($i = 0; $i -lt $text.Length; $i++) { if ($text[$i] -eq [char]10) { $lineStarts.Add($i + 1) } }
  $nLines = $lineStarts.Count
  $lineTxts = [System.Collections.Generic.List[string]]::new()
  for ($i = 0; $i -lt $nLines; $i++) {
    $s = $lineStarts[$i]
    $e = if ($i + 1 -lt $nLines) { $lineStarts[$i + 1] } else { $text.Length }
    $lineTxts.Add($text.Substring($s, $e - $s).TrimEnd("`r", "`n"))
  }

  # 规则条目始于一行「trim 后以 '-' 开头」的行；条目跨度 = 该行 → 下一条目前
  # （注释行以 # 开头、reason 续行不以 '-' 开头，故不会误切）
  $entryLineIdx = [System.Collections.Generic.List[int]]::new()
  for ($i = 0; $i -lt $nLines; $i++) { if ($lineTxts[$i].TrimStart() -match '^-\s') { $entryLineIdx.Add($i) } }

  # YAML 单引号标量的正确捕获：内部 '' 为转义的单引号（不能按「遇 ' 即止」，否则含 '' 的
  # 正则会被截断 —— 走查过 R4 的变量拼接规则确实含 ''）
  $reRx     = [regex]"re:\s*'((?:[^']|'')*)'"
  $reasonRx = [regex]"reason:\s*'((?:[^']|'')*)'"

  $out = [System.Collections.Generic.List[object]]::new()
  for ($j = 0; $j -lt $entryLineIdx.Count; $j++) {
    $esIdx = $entryLineIdx[$j]
    $esOff = $lineStarts[$esIdx]
    $endOff = if ($j + 1 -lt $entryLineIdx.Count) { $lineStarts[$entryLineIdx[$j + 1]] } else { $text.Length }
    $seg = $text.Substring($esOff, $endOff - $esOff)
    $mRe = $reRx.Match($seg)
    if (-not $mRe.Success) { continue }            # 非规则条目（如 - id: / - insert:）跳过
    $mReason = $reasonRx.Match($seg)
    $re = $mRe.Groups[1].Value
    $reason = if ($mReason.Success) { $mReason.Groups[1].Value } else { '' }
    # End 收在「条目最后一个内容字符」之后（不含其后的行结束符），这样 -Fix 原位替换
    # 不会破坏条目之间的换行结构。
    $rawSeg = $seg.TrimEnd("`r", "`n")
    # Inline：把该条规则渲染成单行 inline 形式（供 -Fix 原位替换写回；re/reason 里的单引号
    # 按 YAML 单引号标量规则翻倍为 ''）。
    $inlineRe = $re.Replace("'", "''")
    $inlineReason = $reason.Replace("'", "''")
    $out.Add([pscustomobject]@{
      Key    = ($re + '|||' + $reason)
      Raw    = $rawSeg
      Indent = [regex]::Match($rawSeg, '^\s*').Value
      Start  = $esOff
      End    = ($esOff + $rawSeg.Length)
      Inline = ("- { re: '" + $inlineRe + "', reason: '" + $inlineReason + "' }")
    })
  }
  return ,$out
}

# YAML 语法校验（PyYAML）。返回 $true/$false；python 缺失时返回 $null = 未校验（打一次警告，不静默跳过）
$script:YamlCheckWarned = $false
# 2026-11-02：原实现硬编码 Anaconda 的 envs\claude\python.exe。Anaconda 已于 2026-10-29 卸载，
# 该路径在本机不复存在 → 校验每次都走「跳过」分支（只打一次 Warn），等于长期不校验 YAML。
# 改为逐级探测：RISKGUARD_YAML_PY（显式覆盖，一旦设置就只认它，不回退）→ uv 全局环境 →
# 仓库 .venv → PATH 上的 python。探测到的解释器还要能 import yaml，否则同样按「未校验」处理。
function Resolve-YamlPy {
  if ($env:RISKGUARD_YAML_PY) { return $env:RISKGUARD_YAML_PY }
  $candidates = @(
    'D:\Python\Agents\Scripts\python.exe',
    (Join-Path $repo '.venv\Scripts\python.exe')
  )
  foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
  $cmd = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd -and $cmd.Source) { return $cmd.Source }
  return $candidates[0]
}
$script:YamlPy = Resolve-YamlPy
$script:YamlPyChecked = $false
$script:YamlPyUsable = $false
function Test-YamlPyUsable {
  if ($script:YamlPyChecked) { return $script:YamlPyUsable }
  $script:YamlPyChecked = $true
  if (-not (Test-Path $script:YamlPy)) { return $false }
  $ErrorActionPreference = 'Continue'
  & $script:YamlPy -c "import yaml" 2>$null
  $script:YamlPyUsable = ($LASTEXITCODE -eq 0)
  return $script:YamlPyUsable
}
function Test-YamlSyntax([string]$path) {
  if (-not (Test-YamlPyUsable)) {
    if (-not $script:YamlCheckWarned) {
      Write-Host ("  [Warn] 未找到可用 python（{0}，需能 import yaml），DSH patch 的 YAML 语法校验本次跳过" -f $script:YamlPy) -ForegroundColor Yellow
      $script:YamlCheckWarned = $true
    }
    return $null
  }
  # 双保险防 PS 5.1 的 NativeCommandError 陷阱（stderr 重定向会把 python traceback 包成
  # ErrorRecord，撞上脚本级 EAP=Stop 直接把整个巡检打死，而不是优雅报 [!!]）：
  # 1) python 侧 excepthook 吞掉 traceback，stderr 一个字都不写；
  # 2) 函数内局部放宽 EAP（偏好变量函数作用域，不影响脚本其余部分）。
  $ErrorActionPreference = 'Continue'
  # 2026-11-08：dsh web profile 里含 `!!js`（解析结果 tag 为 `tag:yaml.org,2002:js`）自定义标签，
  # PyYAML 的 SafeLoader 会报 “could not determine a constructor for the tag ...” —— 那是
  # **解析器不认标签**，不是语法损坏。给 `tag:yaml.org,2002:` 与本地 `!` 前缀各注册一个空构造器：
  # 标准标量标签仍走精确匹配（bool/int 不受影响），仍做完整语法校验，但不因未知标签误报。
  & $script:YamlPy -c "import yaml, sys; sys.excepthook = lambda *a: sys.exit(3); yaml.SafeLoader.add_multi_constructor('tag:yaml.org,2002:', lambda l, s, n: None); yaml.SafeLoader.add_multi_constructor('!', lambda l, s, n: None); yaml.load(open(sys.argv[1], 'r', encoding='utf-8'), Loader=yaml.SafeLoader)" $path 2>$null
  return ($LASTEXITCODE -eq 0)
}

# 用「单源全文 + 生产文件 '# N3 预算闸门' 标记以下的用户尾部」重组 patch。
# 返回 $true = 已写入且 YAML 复验通过；$false = 无 N3 标记或复验仍失败（需人工处理，不谎称已修复）。
# 2026-12-04：没有 N3 标记的 profile（acp / desktop / headless / web）暂时无法自动补齐 —— 试过按
#   rules 列表边界插入，实际会因块式条目（`- {` / re / reason / } 分行）与末尾注释段判错位置，
#   YAML 复验随即失败。宁可不写，也不留一个「报成功但没补上」的假修复；人工补齐的做法与缺口
#   见 docs/TODO.md。计划任务遇到这里会 exit 1 并在输出里点名 profile，属已知假红。
function Repair-DshPatchFromSource([string]$dest, [string]$source, [string]$curText) {
  $n3Idx = $curText.IndexOf('# N3 预算闸门')
  if ($n3Idx -lt 0) {
    Write-Host ("  [Fix] {0} 无 '# N3 预算闸门' 标记 → 无法安全重组，需人工补齐缺失规则（见 docs/TODO.md）" -f (Split-Path (Split-Path $dest -Parent) -Leaf)) -ForegroundColor Yellow
    return $false
  }
  $srcText = [System.IO.File]::ReadAllText($source, [System.Text.Encoding]::UTF8)
  $recovered = $srcText.Trim() + "`r`n`r`n" + $curText.Substring($n3Idx)
  [System.IO.File]::WriteAllText($dest, $recovered, [System.Text.UTF8Encoding]::new($false))
  if ((Test-YamlSyntax $dest) -eq $false) {
    Write-Host "  [Fix] 重组后 YAML 复验仍失败（N3 尾部自身可能损坏），需人工处理" -ForegroundColor Yellow
    return $false
  }
  return $true
}

$srcRules = Get-RuleEntries $srcDsh
$srcSet = @($srcRules | ForEach-Object { $_.Key })

$dshProfiles = Get-ChildItem (Join-Path $userHome '.dsh\profiles') -Directory -ErrorAction SilentlyContinue
foreach ($prof in $dshProfiles) {
  $patch = Join-Path $prof.FullName 'cordis.patch.yml'
  if (-not (Test-Path $patch)) { continue }
  $raw = Get-Content $patch -Raw -Encoding UTF8
  if ($raw -notmatch 'deny-risk-commands') {
    $injected = $false
    if ($Fix -and $srcDshBlock) {
      Backup-File $patch
      try {
        $curText0 = [System.IO.File]::ReadAllText($patch, [System.Text.Encoding]::UTF8)
        $sep = if ($curText0.EndsWith("`n")) { "" } else { "`r`n" }
        $newText = $curText0 + $sep + "`r`n" + $srcDshBlock + "`r`n"
        [System.IO.File]::WriteAllText($patch, $newText, [System.Text.UTF8Encoding]::new($false))
        if ((Test-YamlSyntax $patch) -eq $false) {
          # 追加后 YAML 反而坏了：回滚成原文，不谎称已修复
          [System.IO.File]::WriteAllText($patch, $curText0, [System.Text.UTF8Encoding]::new($false))
          Write-Host ("  [Fix] 追加 deny-risk-commands 后 YAML 校验失败，已回滚 {0}（需人工处理）" -f $prof.Name) -ForegroundColor Yellow
        } else {
          Write-Host ("  [Fix] 已向 dsh {0} 追加 deny-risk-commands 注入（备份到 ~/.risk-guard-backup/）" -f $prof.Name) -ForegroundColor Cyan
          $raw = Get-Content $patch -Raw -Encoding UTF8
          $injected = $true
        }
      } catch {
        Write-Host ("  [Fix] 追加失败: " + $_.Exception.Message) -ForegroundColor Yellow
      }
    }
    if (-not $injected) {
      Write-Check ("dsh {0} 缺 deny-risk-commands 注入" -f $prof.Name) $false $patch
      continue
    }
  }
  if ((Get-FileHash $patch -Algorithm SHA256).Hash -eq $hashDsh) {
    Write-Check ("dsh {0} patch hash 一致" -f $prof.Name) $true $patch
    continue
  }

  # profile 的 cordis.patch.yml 是用户组合文件（可能含 MCP 等其它 insert 段），
  # 整文件 hash 不一致属预期 —— 所以**逐条比对规则正则文本**。
  # 2026-09-19 教训：旧实现只比「规则条数」，规则被等量替换（1 条旧换 1 条新）时静默漏报，
  # 导致 R7 的 `--delete` 收紧长期没落到 DSH 生产面（见 tasks/orchestrator/EVALUATION_RESULT_R7.md §5）。
  # 先验证 YAML 语法有效性（防止破损语法隐蔽失效）；$null = python 缺失未校验（视同通过，已警告）
  $yamlValid = (Test-YamlSyntax $patch) -ne $false

  if (-not $yamlValid) {
    Write-Check ("dsh {0} YAML 语法解析" -f $prof.Name) $false ("YAMLException 语法格式损坏: " + $patch)
    if ($Fix) {
      Backup-File $patch
      try {
        $curText = [System.IO.File]::ReadAllText($patch, [System.Text.Encoding]::UTF8)
        if (Repair-DshPatchFromSource $patch $srcDsh $curText) {
          Write-Host ("  [Fix] 已按单源重组 dsh {0} patch 并通过 YAML 复验" -f $prof.Name) -ForegroundColor Cyan
          $yamlValid = $true
        }
      } catch {
        Write-Host ("  [Fix] 恢复失败: " + $_.Exception.Message) -ForegroundColor Yellow
      }
    }
    if (-not $yamlValid) { continue }
  }

  $liveRules = Get-RuleEntries $patch
  $liveSet = @($liveRules | ForEach-Object { $_.Key })
  $missing = @($srcSet | Where-Object { $liveSet -notcontains $_ })
  $extra   = @($liveSet | Where-Object { $srcSet -notcontains $_ })

  # 先自愈（-Fix），再据最终状态判定：
  #   ① 源里缺的条目 → 优先「原位替换」（把生产侧那条 custom/陈旧规则整条换成源单行写法，
  #      保持用户文件的顺序与其余内容；块式条目也能整段替换）；
  #   ② 仍缺（生产侧没有对应槽位）→ 回退到「单源全文 + N3 尾部重组」兜底。
  if ($Fix -and $missing.Count -gt 0) {
    Backup-File $patch
    $rawText = [System.IO.File]::ReadAllText($patch, [System.Text.Encoding]::UTF8)
    # 按字符偏移从后往前替换，避免前面的替换位移后面的偏移
    $edits = @()
    for ($k = 0; $k -lt $srcRules.Count; $k++) {
      if ($liveSet -contains $srcRules[$k].Key) { continue }
      if ($k -lt $liveRules.Count) {
        $lk = $liveRules[$k]
        # 同位次的生产条目是「源里没有的多余/陈旧规则」→ 用源条目整条原位替换
        if (($extra -contains $lk.Key) -and $lk.Start -ge 0 -and $lk.End -le $rawText.Length) {
          $edits += [pscustomobject]@{ Start = $lk.Start; End = $lk.End; New = ($lk.Indent + $srcRules[$k].Inline) }
        }
      }
    }
    foreach ($e in ($edits | Sort-Object Start -Descending)) {
      $rawText = $rawText.Substring(0, $e.Start) + $e.New + $rawText.Substring($e.End)
    }
    $changed = $edits.Count
    if ($changed -gt 0) {
      [System.IO.File]::WriteAllText($patch, $rawText, [System.Text.UTF8Encoding]::new($false))
      if ((Test-YamlSyntax $patch) -eq $false) {
        Write-Host "  [Fix] 替换后触发 YAML 异常，正在从单源重组恢复..." -ForegroundColor Yellow
        [void](Repair-DshPatchFromSource $patch $srcDsh $rawText)
      }
      Write-Host ("  [Fix] 已按单源替换 {0} 条规则（备份到 ~/.risk-guard-backup/）" -f $changed) -ForegroundColor Cyan
      $liveSet = @(Get-RuleEntries $patch | ForEach-Object { $_.Key })
      $missing = @($srcSet | Where-Object { $liveSet -notcontains $_ })
    }
    if ($missing.Count -gt 0) {
      # 仍有缺失（生产侧无同位槽位）→ 单源全文 + N3 尾部重组兜底
      $rawText2 = [System.IO.File]::ReadAllText($patch, [System.Text.Encoding]::UTF8)
      if (Repair-DshPatchFromSource $patch $srcDsh $rawText2) {
        Write-Host ("  [Fix] 已按单源安全重组 dsh {0} rules（并通过 YAML 复验）" -f $prof.Name) -ForegroundColor Cyan
        $liveSet = @(Get-RuleEntries $patch | ForEach-Object { $_.Key })
        $missing = @($srcSet | Where-Object { $liveSet -notcontains $_ })
      }
    }
  }

  if ($missing.Count -eq 0) {
    $note = if ($extra.Count -gt 0) { "，另有 {0} 条自定义规则" -f $extra.Count } else { "" }
    Write-Check ("dsh {0} 规则逐条一致（{1} 条{2}）" -f $prof.Name, $srcSet.Count, $note) $true $patch
  } else {
    Write-Check ("dsh {0} 规则缺失 {1} 条（与单源逐条比对）" -f $prof.Name, $missing.Count) $false $patch
    foreach ($m in $missing) { Write-Host ("     缺失: {0}" -f $m) -ForegroundColor Yellow }
    if (-not $Fix) { Write-Host "  注意: 加 -Fix 可从单源替换这些规则（备份到 ~/.risk-guard-backup/）" -ForegroundColor Yellow }
  }
}
if (-not $dshProfiles) {
  Write-Check 'dsh profiles 目录' $false (Join-Path $userHome '.dsh\profiles')
}

# ---- 4. skill 内脚本锚定（4a）+ 安装副本同步（4b）—— 顺序不可颠倒 ----
# 2026-09-19：该 skill 长期是「手工快照」，落后单源多个版本（缺 G3-FIX8、缺 R7 的
# `--delete`/组合短选项），却仍是 skill 部署流程的取源 —— 属「比单源弱」的旁路副本。
#
# 2026-09-21 新增 4a 并**置于 4b 之前**（实测教训）：4b 是「repo skill ↔ 安装 skill」互比，
# 盲区是两份镜像能**一致地一起旧着**（repo skills/ 的 ps1 不跟 assets/hooks 单源，巡检却报 OK ——
# 本轮两次改单源都命中：单源已 53,134 B 而镜像停在 52,755 B）。
# 但顺序反过来（先 4b 再 4a）会在 -Fix 时**把已污染的 repo 副本先灌进安装目录**、再单独修 repo，
# 安装目录因此留着污染（实测复验仍报 1 处漂移）。故必须**先锚定单源、再同步镜像**。
$srcSkill = Join-Path $repo 'skills\agent-risk-guard'
$liveSkill = Join-Path $userHome '.claude\skills\custom\agent-risk-guard-audit'
# skill 是**镜像**：按内容比对、忽略行尾差异。
# 理由：仓库工作区的 EOL 是 git 产物（`.gitattributes` 的 `eol=crlf` 会在 checkout 时重写），
# 要求镜像跟随它没有意义 —— 生产 hook 那几段才需要字节级严格比对。
function Get-NormHash([string]$path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $out = [System.Collections.Generic.List[byte]]::new()
  for ($i = 0; $i -lt $bytes.Length; $i++) {
    if ($bytes[$i] -eq 0x0D -and ($i + 1) -lt $bytes.Length -and $bytes[$i + 1] -eq 0x0A) { continue }
    $out.Add($bytes[$i])
  }
  $sha = [System.Security.Cryptography.SHA256]::Create()
  return [BitConverter]::ToString($sha.ComputeHash($out.ToArray())).Replace('-', '')
}
# ---- 4a. skill 内镜像 == assets 生产单源（必须先于 4b，见上方说明）----
# 2026-09-23：本段此前**只比 ps1 一个文件**，其余镜像全靠人工记忆，于是三处同型漂移并存
# 而巡检报绿：
#   · `scripts/opencode/destructive-operation-guard.ts` 停在 v0.1 旧版（28,131B / 527 行；
#     顶层 `import { tool } from "@opencode-ai/plugin"`、只导出 `{id, server}`、无 `setup`）
#     —— 在 OpenCode V2 上 `ctx.shell.hook` / `ctx.tool.hook` / `ctx.permission.hook` /
#     `create.before` **四项全缺**，照 SKILL.md 部署会装上一个「装得上但不拦任何东西」的门禁，
#     而巡检不报错（正是「表面绿、实际裸奔」）。单源 `assets/opencode/agent-risk-guard.ts`
#     为 V1+V2 双入口（38,925B / 735 行），文件名也统一为 `agent-risk-guard.ts`（消除同名不同代）。
#   · `assets/dsh/deny-risk-commands.patch.yml` 停在 R7b —— 缺 R7c 对
#     `git branch --force --delete` / `-fd` 的收紧（照 skill 部署会把已修的洞装回去）。
#   · `scripts/agy-dangerous-commands.ps1` 完全不在比对范围（当时恰好同哈希，属侥幸）。
# 现改为**一张表逐对锚定单源**，判据沿用同一 `Get-NormHash` 口径（忽略 CRLF/LF：仓库
# `.gitattributes` 的 `eol=crlf` 会在检出时改写行尾，镜像跟随它没有意义）。
Write-Host "`n[skill 内镜像 vs assets 生产单源]"
$skillMirrors = @(
  @{ rel = 'scripts\dangerous-commands.ps1';          src = $srcPs1;    label = 'ps1' },
  @{ rel = 'scripts\agy-dangerous-commands.ps1';      src = $srcPs1Agy; label = 'agy 适配器' },
  @{ rel = 'scripts\opencode\agent-risk-guard.ts';    src = $srcOc;     label = 'opencode 插件' },
  @{ rel = 'assets\dsh\deny-risk-commands.patch.yml'; src = $srcDsh;    label = 'dsh patch' }
)
foreach ($m in $skillMirrors) {
  $skillFile = Join-Path $srcSkill $m.rel
  if (-not (Test-Path $skillFile)) {
    Write-Check ("skill 内 {0} 存在" -f $m.label) $false $skillFile
    continue
  }
  $okMirror = ((Get-NormHash $skillFile) -eq (Get-NormHash $m.src))
  Write-Check ("skill 内 {0} == assets 生产单源" -f $m.label) $okMirror $skillFile
  if (-not $okMirror) { Restore-Single-Source $skillFile $m.src ("skill 内 {0} 镜像" -f $m.label) }
}
# 反向断言：skill 的 opencode 目录**不得**再出现旧文件名（防「同名不同代」回归）。
# 只报不改：删除须进回收站，属人工裁决动作，不由巡检静默执行。
$skillOldOc = Join-Path $srcSkill 'scripts\opencode\destructive-operation-guard.ts'
if (Test-Path $skillOldOc) {
  Write-Check 'skill 内 opencode 无旧代次副本' $false "$skillOldOc（应移入回收站后改用 agent-risk-guard.ts）"
} else {
  Write-Check 'skill 内 opencode 无旧代次副本' $true 'destructive-operation-guard.ts 已不存在'
}

# ---- 4b. 安装副本 ↔ 仓库 skill ----
# 2026-09-23：本段此前只做**单向**比对（遍历仓库 skill 的文件看安装侧缺没缺、变没变），
# **多出来的文件永远看不见**。于是「skill 内改名/删除」这类动作在安装侧静默留残——
# 本次改名的正是 opencode 插件：仓库把 `destructive-operation-guard.ts` 换成
# `agent-risk-guard.ts` 后，安装目录里的旧文件不会被删，巡检照样报 OK，而
# 「同名不同代」的隐患原样留在部署面上。现补**反向比对**（extras）：
# 安装目录里有、仓库 skill 里没有的文件即报出；`-Fix` 时按铁律**移入回收站**（非永久删除）。
Write-Host "`n[skill 副本]"
# 2026-10-27：`~/.claude/skills/custom/agent-risk-guard-audit` 是 skills-manager 接管前的**旧安装位置**。
# 2026-10-25 起技能目录只允许由 skills-manager 部署（agent 根里只放 junction，实体源在
# `~/.skills-manager/skills`），该目录已不存在。此处不再把它当必检项，否则计划任务每天恒 exit 1；
# 只有它**仍存在**时才做镜像比对（存在即说明有人手工放了一份未受管实体副本，需要收拢）。
if (-not (Test-Path $liveSkill)) {
  Write-Check 'skill 旧安装目录（已退役，本项应为空）' $true $liveSkill
} else {
  $skillMissing = [System.Collections.Generic.List[string]]::new()
  $skillDrifted = [System.Collections.Generic.List[string]]::new()
  $skillExtra   = [System.Collections.Generic.List[string]]::new()
  $srcSkillFiles = Get-ChildItem $srcSkill -Recurse -File
  $srcRelSet = @{}
  foreach ($f in $srcSkillFiles) {
    $rel = $f.FullName.Substring($srcSkill.Length).TrimStart('\')
    $srcRelSet[$rel] = $true
    $dest = Join-Path $liveSkill $rel
    if (-not (Test-Path $dest)) { $skillMissing.Add($rel); continue }
    if ((Get-NormHash $f.FullName) -ne (Get-NormHash $dest)) { $skillDrifted.Add($rel) }
  }
  # 反向：安装侧多出来的文件（仓库 skill 已改名/删除的残留）
  foreach ($f in (Get-ChildItem $liveSkill -Recurse -File)) {
    $rel = $f.FullName.Substring($liveSkill.Length).TrimStart('\')
    if (-not $srcRelSet.ContainsKey($rel)) { $skillExtra.Add($rel) }
  }
  $skillStale = $skillMissing.Count + $skillDrifted.Count + $skillExtra.Count
  Write-Check ("skill 副本与单源一致（{0} 个文件{1}）" -f $srcSkillFiles.Count, $(if ($skillStale -gt 0) { "，$skillStale 处漂移" } else { "" })) ($skillStale -eq 0) $liveSkill
  if ($skillStale -gt 0) {
    foreach ($r in ($skillMissing + $skillDrifted)) { Write-Host ("     漂移: {0}" -f $r) -ForegroundColor Yellow }
    foreach ($r in $skillExtra) { Write-Host ("     多余（仓库已删/改名）: {0}" -f $r) -ForegroundColor Yellow }
    if ($Fix) {
      foreach ($r in ($skillMissing + $skillDrifted)) {
        $dest = Join-Path $liveSkill $r
        New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
        if (Test-Path $dest) { Backup-File $dest }
        Copy-Item (Join-Path $srcSkill $r) $dest -Force
      }
      # 多余文件移入回收站（铁律：删除必须进回收站，禁止永久删除）
      $extraRemoved = 0
      foreach ($r in $skillExtra) {
        $dest = Join-Path $liveSkill $r
        Backup-File $dest
        try {
          Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction SilentlyContinue
          [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($dest, 'OnlyErrorDialogs', 'SendToRecycleBin')
          if (-not (Test-Path $dest)) { $extraRemoved++ }
        } catch {
          Write-Host ("  删除多余文件失败（需人工处理）: {0} — {1}" -f $r, $_.Exception.Message) -ForegroundColor Yellow
        }
      }
      Write-Host ("  [Fix] 已从单源回灌 {0} 个文件、移入回收站 {1} 个多余文件（均备份到 ~/.risk-guard-backup/）" -f ($skillMissing.Count + $skillDrifted.Count), $extraRemoved) -ForegroundColor Cyan
    } else {
      Write-Host "  注意: 加 -Fix 可从单源回灌、并把多余文件移入回收站（均备份到 ~/.risk-guard-backup/）" -ForegroundColor Yellow
    }
  }
}

# ---- 5. 接线在位（settings.json / hooks.json / config.toml 去重断言）----
Write-Host "`n[接线在位]"
$ccSettings = Join-Path $userHome '.claude\settings.json'
$ccRaw = if (Test-Path $ccSettings) { Get-Content $ccSettings -Raw -Encoding UTF8 } else { '' }
$ccOk = ($ccRaw -match 'PreToolUse') -and ($ccRaw -match 'dangerous-commands')
Write-Check 'claude-code settings.json PreToolUse' $ccOk $ccSettings

# 2026-10-27（Claude Code 2.1.311 实测）：两个「有注册但拦不住」的形态，都会静默 fail-open ——
#   1) Windows 上 shell 工具新增 `PowerShell`（与 `Bash` 并存）。只写 matcher=Bash 时，
#      PowerShell 工具调用根本不进 hook（debug 里一条 PreToolUse 都没有）。
#   2) hook 命令改由 POSIX shell 派发：`C:\Users\...` 的反斜杠被吃掉 → `-File` 收不到真实路径
#      → exit 127 → 判定被丢弃、命令照跑。
# 故判据从「有 PreToolUse」升级为「matcher 覆盖 PowerShell + 命令用正斜杠绝对路径」。
$ccMatcher = ''
$ccCommand = ''
try {
  $ccCfg = Get-Content $ccSettings -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($entry in @($ccCfg.hooks.PreToolUse)) {
    foreach ($h in @($entry.hooks)) {
      if ($h.command -and ([string]$h.command -match 'dangerous-commands')) {
        $ccMatcher = [string]$entry.matcher
        $ccCommand = [string]$h.command
      }
    }
  }
} catch { }
$ccMatcherOk = ($ccMatcher -match 'PowerShell')
Write-Check 'claude-code hook matcher 覆盖 PowerShell' $ccMatcherOk $ccSettings
$ccCmdOk = ($ccCommand -ne '') -and ($ccCommand -notmatch '\\')
Write-Check 'claude-code hook 命令为正斜杠路径' $ccCmdOk $ccSettings

if ((-not ($ccOk -and $ccMatcherOk -and $ccCmdOk)) -and $Fix) {
  Backup-File $ccSettings
  # 合并式添加/规范化 PreToolUse（node 处理 JSON，保留其他字段）
  $helper = Join-Path $env:TEMP 'riskguard-cc-pretooluse.js'
  @'
const fs = require('fs');
const p = process.argv[2];
const hook = process.argv[3];
// 2026-10-09：全新机器上 settings.json 可能根本不存在（此前 readFileSync 会抛错、-Fix 印失败）。
// 缺失时从空对象起步，等价于「新建 settings.json」。
const s = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
s.hooks = s.hooks || {};
if (!Array.isArray(s.hooks.PreToolUse)) s.hooks.PreToolUse = [];
// 2026-10-27：三处实测修复（Claude Code 2.1.311）
//   a) matcher 必含 PowerShell：Windows 上 shell 调用现在可能走 `PowerShell` 工具，只写 Bash 会漏。
//   b) 命令用正斜杠：hook 命令由 POSIX shell 派发，反斜杠会被吞掉导致 exit 127（fail-open）。
//   c) 显式绝对 powershell.exe：PATH 在 POSIX 派发下不保证含 System32。
const ps = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const scriptPosix = hook.split('\\').join('/');
const command = ps + ' -NoProfile -ExecutionPolicy Bypass -File ' + (/[\s"]/.test(scriptPosix) ? '"' + scriptPosix + '"' : scriptPosix);
const entry = s.hooks.PreToolUse.find(e => (e.hooks || []).some(h => h.command && /dangerous-commands/.test(h.command)));
if (entry) {
  if (!/PowerShell/.test(entry.matcher || '')) entry.matcher = ((entry.matcher || 'Bash') + '|PowerShell');
  for (const h of entry.hooks) { if (h.command && /dangerous-commands/.test(h.command)) h.command = command; }
} else {
  s.hooks.PreToolUse.push({ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command, timeout: 10 }] });
}
fs.writeFileSync(p, JSON.stringify(s, null, 2) + '\n', 'utf8');
'@ | Set-Content -Path $helper -Encoding UTF8
  $hookPath = Join-Path $userHome '.claude\hooks\dangerous-commands.ps1'
  node $helper $ccSettings $hookPath
  if ($LASTEXITCODE -eq 0) {
    Write-Host "  [Fix] claude-code settings.json 已合并式恢复 PreToolUse（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
  } else {
    Write-Host "  [Fix] settings.json 恢复失败（node 退出码 $LASTEXITCODE）" -ForegroundColor Red
  }
  $issues = @($issues | Where-Object { $_ -ne 'claude-code settings.json PreToolUse' -and $_ -ne 'claude-code hook matcher 覆盖 PowerShell' -and $_ -ne 'claude-code hook 命令为正斜杠路径' })
}

# ---- Claude Code：MCP 工具门禁 + hook 失败即拦（2026-12-04）----
# 两个洞：
#   ① MCP 工具调用（mcp__server__tool）根本不经过 shell hook —— 一个自带 run_command/delete 的
#      MCP 服务器等于绕过门禁。按官方文档，PreToolUse 的 matcher 可以是正则，`mcp__.*` 能匹配它们。
#   ② hook 崩溃/超时默认放行；Claude ≥2.1.295 支持 onFailure:"block"，把失败改判拦截。
#      本机 2.1.337，可用。
$ccMcpOk = ($ccRaw -match 'mcp-riskguard-adapter')
$ccFailClosedOk = ($ccRaw -match '"onFailure"\s*:\s*"block"')
Write-Check 'claude-code MCP 工具门禁（matcher mcp__.*）' $ccMcpOk $ccSettings
Write-Check 'claude-code hook 失败即拦（onFailure=block）' $ccFailClosedOk $ccSettings

if ((-not $ccMcpOk -or -not $ccFailClosedOk) -and $Fix) {
  Backup-File $ccSettings
  $mcpHelper = Join-Path $env:TEMP 'riskguard-cc-mcp.js'
  @'
const fs = require('fs');
const p = process.argv[2];
const adapter = process.argv[3];
const s = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
s.hooks = s.hooks || {};
if (!Array.isArray(s.hooks.PreToolUse)) s.hooks.PreToolUse = [];
const ps = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const aPosix = adapter.split('\\').join('/');
const command = ps + ' -NoProfile -ExecutionPolicy Bypass -File ' + (/[\s"]/.test(aPosix) ? '"' + aPosix + '"' : aPosix) + ' -Protocol claude';
let entry = s.hooks.PreToolUse.find(e => (e.hooks || []).some(h => h.command && /mcp-riskguard-adapter/.test(h.command)));
if (entry) {
  entry.matcher = 'mcp__.*';
  for (const h of entry.hooks) { if (h.command && /mcp-riskguard-adapter/.test(h.command)) h.command = command; }
} else {
  s.hooks.PreToolUse.push({ matcher: 'mcp__.*', hooks: [{ type: 'command', command, timeout: 10, onFailure: 'block' }] });
}
// 给所有 RiskGuard 的入口补 onFailure:block（含 shell 那条）
for (const e of s.hooks.PreToolUse) {
  for (const h of (e.hooks || [])) {
    if (h && typeof h.command === 'string' && /dangerous-commands|mcp-riskguard-adapter/.test(h.command)) {
      if (!h.onFailure) h.onFailure = 'block';
    }
  }
}
fs.writeFileSync(p, JSON.stringify(s, null, 2) + '\n', 'utf8');
'@ | Set-Content -Path $mcpHelper -Encoding UTF8
  node $mcpHelper $ccSettings (Join-Path $userHome '.claude\hooks\mcp-riskguard-adapter.ps1')
  if ($LASTEXITCODE -eq 0) {
    Write-Host "  [Fix] claude-code 已挂 MCP 门禁并开启 onFailure=block" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'claude-code MCP 工具门禁（matcher mcp__.*）' -and $_ -ne 'claude-code hook 失败即拦（onFailure=block）' })
  } else {
    Write-Host "  [Fix] claude-code MCP 接线失败（node 退出码 $LASTEXITCODE）" -ForegroundColor Red
  }
}

# ---- Cursor（2026-11-08 新增）----
# 官方位置：~/.cursor/hooks.json（schema version 1）。与 Claude 不同，事件数组是**扁平项**：
#   { "command": ..., "matcher": "Shell|Delete", "timeout": 20, "failClosed": true }
# 实测（Cursor 3.29.9 / cursor-agent 2026.11.05-86047df）：
#   · preToolUse 的 tool_name 为 "Shell"，tool_input.command 是真实命令；deny 用 stdout
#     {"permission":"deny",...} + exit 0，--force 下依然拦得住。
#   · beforeShellExecution 只接审批层，--force 下 deny 会被绕过 → 不作为硬闸门。
#   · 2026-12-04：适配器改为**allow 也输出** `{"permission":"allow"}`（Cursor 官方 schema：
#     preToolUse 的 permission 取 allow/deny，`ask` 被接受但不生效）。既然放行不再依赖「空输出」，
#     failClosed 可以打开 —— 崩溃 / 超时 / 非法输出一律拦，而不是静默放行。早先写 false 的理由
#     （引擎用空输出表示放行，设 true 会误拦）已经随适配器的显式 allow 消失。
$cursorHooks = Join-Path $userHome '.cursor\hooks.json'
$cursorHookPath = Join-Path $userHome '.cursor\hooks\cursor-riskguard-adapter.ps1'
$cursorCfgOk = $false
$cursorEntry = $null
if (Test-Path $cursorHooks) {
  try {
    $cursorCfg = Get-Content $cursorHooks -Raw -Encoding UTF8 | ConvertFrom-Json
    $cursorCfgOk = $true
    foreach ($e in @($cursorCfg.hooks.preToolUse)) {
      if ($e -and $e.command -and ([string]$e.command -match 'cursor-riskguard-adapter|dangerous-commands')) { $cursorEntry = $e }
    }
  } catch { $cursorCfgOk = $false }
}
$cursorMatcher = if ($cursorEntry) { [string]$cursorEntry.matcher } else { '' }
$cursorEntryOk = ($null -ne $cursorEntry) -and ($cursorMatcher -match 'Shell') -and ($cursorMatcher -match 'Delete') -and ([int]$cursorEntry.timeout -ge 10) -and ($cursorEntry.failClosed -eq $true)
Write-Check 'cursor hooks.json preToolUse（matcher 含 Shell/Delete，failClosed 已开）' ($cursorCfgOk -and $cursorEntryOk) $cursorHooks
# 2026-12-04：MCP 工具面（beforeMCPExecution）+ 失败即拦
$cursorMcpOk = $false
if ($cursorCfgOk) {
  try {
    $mcpEntry = @($cursorCfg.hooks.beforeMCPExecution) | Where-Object { $_ -and ([string]$_.command) -match 'mcp-riskguard-adapter' } | Select-Object -First 1
    $cursorMcpOk = ($null -ne $mcpEntry) -and ($mcpEntry.failClosed -eq $true)
  } catch { $cursorMcpOk = $false }
}
Write-Check 'cursor hooks.json beforeMCPExecution（MCP 门禁 + failClosed）' ($cursorCfgOk -and $cursorMcpOk) $cursorHooks

if ((-not $cursorCfgOk -or -not $cursorEntryOk -or -not $cursorMcpOk) -and $Fix) {
  if ((Test-Path $cursorHooks) -and (-not $cursorCfgOk)) {
    # 用户已有配置但解析失败：不覆盖，交给人工。宁可报红也不静默丢弃别人的 hook。
    Write-Host "  [Fix] cursor hooks.json 不是合法 JSON，拒绝覆盖（需人工处理）" -ForegroundColor Yellow
  } else {
    if (Test-Path $cursorHooks) { Backup-File $cursorHooks }
    $cursorHelper = Join-Path $env:TEMP 'riskguard-cursor-hooks.js'
    @'
const fs = require('fs');
const target = process.argv[2];
const hookPosix = process.argv[3].split('\\').join('/');
const timeout = Number(process.argv[4] || 20);
let cfg = {};
if (fs.existsSync(target)) {
  try { cfg = JSON.parse(fs.readFileSync(target, 'utf8')); }
  catch (e) { process.exit(3); }
}
if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) { process.exit(3); }
cfg.version = 1;
if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};
if (!Array.isArray(cfg.hooks.preToolUse)) cfg.hooks.preToolUse = [];
// 清掉侦察用的临时探针（_probe），只保留真实接线
cfg.hooks.preToolUse = cfg.hooks.preToolUse.filter(e => !(e && e._probe));
// 绝对 powershell.exe + 正斜杠路径：与 Claude 段同样避免 shell 吃掉反斜杠。
const ps = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const command = ps + ' -NoProfile -ExecutionPolicy Bypass -File ' + (/[\s"]/.test(hookPosix) ? '"' + hookPosix + '"' : hookPosix);
const entry = cfg.hooks.preToolUse.find(e => e && typeof e.command === 'string' && /cursor-riskguard-adapter|dangerous-commands/.test(e.command));
if (entry) {
  entry.command = command;
  entry.matcher = 'Shell|Delete';
  entry.timeout = timeout;
  // 2026-12-04：适配器现在对 allow 也输出显式 {"permission":"allow"}（Cursor 官方 schema），
  // 所以可以开 failClosed —— 崩溃/超时/非法输出会被拦，而不是静默放行。
  entry.failClosed = true;
} else {
  cfg.hooks.preToolUse.push({ command, matcher: 'Shell|Delete', timeout, failClosed: true });
}
// 2026-12-04：MCP 工具单独挂 beforeMCPExecution（preToolUse 的 matcher 对 MCP 是 MCP:<tool>，
// 且 preToolUse 不给出 mcp_server_name；beforeMCPExecution 才是官方给 MCP 的入口）。
const mcpPosix = process.argv[5] ? process.argv[5].split('\\').join('/') : '';
if (mcpPosix) {
  if (!Array.isArray(cfg.hooks.beforeMCPExecution)) cfg.hooks.beforeMCPExecution = [];
  const mcpCommand = ps + ' -NoProfile -ExecutionPolicy Bypass -File ' + (/[\s"]/.test(mcpPosix) ? '"' + mcpPosix + '"' : mcpPosix) + ' -Protocol cursor';
  const mcpEntry = cfg.hooks.beforeMCPExecution.find(e => e && typeof e.command === 'string' && /mcp-riskguard-adapter/.test(e.command));
  if (mcpEntry) {
    mcpEntry.command = mcpCommand;
    mcpEntry.timeout = timeout;
    mcpEntry.failClosed = true;
  } else {
    cfg.hooks.beforeMCPExecution.push({ command: mcpCommand, timeout, failClosed: true });
  }
}
fs.writeFileSync(target, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
'@ | Set-Content -Path $cursorHelper -Encoding UTF8
    node $cursorHelper $cursorHooks $cursorHookPath 20 (Join-Path $userHome '.cursor\hooks\mcp-riskguard-adapter.ps1')
    if ($LASTEXITCODE -eq 0) {
      Write-Host "  [Fix] cursor hooks.json 已合并式写入 preToolUse（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
      $issues = @($issues | Where-Object { $_ -ne 'cursor hooks.json preToolUse（matcher 含 Shell/Delete，failClosed 已开）' })
    } else {
      Write-Host "  [Fix] cursor hooks.json 恢复失败（node 退出码 $LASTEXITCODE）" -ForegroundColor Red
    }
  }
}

# ---- WorkBuddy（2026-12-04）----
# 问题：settings.json 的 hooks.PreToolUse 命令原来是 POSIX 前缀
#   `RG_ALLOW_DELETE=1 "C:/…/powershell.exe" -NoProfile … -File "…\dangerous-commands.ps1"`，
#   cmd.exe 派发时直接失败（实测 `'RG_ALLOW_DELETE' is not recognized`、exit 1、零输出＝放行）。
# 现在命令必须只指向包装脚本（开关在脚本里），且**不得**再出现 `RG_ALLOW_DELETE=` 前缀。
$wbSettings = Join-Path $userHome '.workbuddy\settings.json'
$wbWrapper = Join-Path $userHome '.workbuddy\hooks\dangerous-commands-workbuddy.ps1'
$wbCfgOk = $false; $wbEntryOk = $false
if (Test-Path $wbSettings) {
  try {
    $wbCfg = Get-Content $wbSettings -Raw -Encoding UTF8 | ConvertFrom-Json -ErrorAction Stop
    $wbCfgOk = $true
    $wbEntries = @($wbCfg.hooks.PreToolUse | ForEach-Object { $_.hooks } | ForEach-Object { $_ } | Where-Object { $_ -and $_.command })
    $wbEntry = $wbEntries | Where-Object { ([string]$_.command) -match 'dangerous-commands(-workbuddy)?\.ps1' } | Select-Object -First 1
    if ($wbEntry) {
      $wbCmd = [string]$wbEntry.command
      $wbEntryOk = ($wbCmd -notmatch 'RG_ALLOW_DELETE=') -and ($wbCmd -match 'dangerous-commands-workbuddy\.ps1')
    }
  } catch { $wbCfgOk = $false }
}
Write-Check 'workbuddy hooks 命令走包装脚本（无 POSIX 环境变量前缀）' ($wbCfgOk -and $wbEntryOk) $wbSettings
if ($wbCfgOk -and (-not $wbEntryOk) -and $Fix) {
  Backup-File $wbSettings
  $wbPs = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'
  $wbWrapperPosix = $wbWrapper.Replace('\', '/')
  $wbHelper = Join-Path $env:TEMP 'riskguard-workbuddy-hooks.js'
  @'
const fs = require('fs');
const target = process.argv[2];
const wrapper = process.argv[3];
const ps = process.argv[4];
let cfg;
try { cfg = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (e) { process.exit(3); }
if (!cfg || typeof cfg !== 'object') process.exit(3);
if (!cfg.hooks || typeof cfg.hooks !== 'object') process.exit(3);
if (!Array.isArray(cfg.hooks.PreToolUse)) process.exit(3);
const command = ps + ' -NoProfile -ExecutionPolicy Bypass -File ' + (/[\s"]/.test(wrapper) ? '"' + wrapper + '"' : wrapper);
let touched = 0;
for (const entry of cfg.hooks.PreToolUse) {
  if (!entry || !Array.isArray(entry.hooks)) continue;
  for (const h of entry.hooks) {
    if (h && typeof h.command === 'string' && /dangerous-commands(-workbuddy)?\.ps1/.test(h.command)) {
      h.command = command; touched++;
    }
  }
}
if (touched === 0) process.exit(4);
fs.writeFileSync(target, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
'@ | Set-Content -Path $wbHelper -Encoding UTF8
  node $wbHelper $wbSettings $wbWrapperPosix $wbPs
  if ($LASTEXITCODE -eq 0) {
    Write-Host "  [Fix] workbuddy hooks 命令已改为指向包装脚本（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'workbuddy hooks 命令走包装脚本（无 POSIX 环境变量前缀）' })
  } else {
    Write-Host "  [Fix] workbuddy hooks 改写失败（node 退出码 $LASTEXITCODE）" -ForegroundColor Red
  }
}

# ---- Copilot CLI（2026-11-12）----
# 官方用户级 hook：~/.copilot/hooks/*.json；事件名必须 PascalCase PreToolUse（camelCase 的 payload
# 是 toolName/toolArgs，现有引擎读不到）。deny 用顶层 permissionDecision + exit 2。
$copilotHooks = Join-Path $userHome '.copilot\hooks\riskguard.json'
$copilotAdapterPath = Join-Path $userHome '.copilot\hooks\copilot-riskguard-adapter.ps1'
$copilotRaw = if (Test-Path $copilotHooks) { Get-Content $copilotHooks -Raw -Encoding UTF8 } else { '' }
$copilotExpected = $copilotAdapterPath.Replace('\', '\\')
$copilotExpectedPosix = $copilotAdapterPath.Replace('\', '/')
$copilotOk = ($copilotRaw -match 'PreToolUse') -and ($copilotRaw.Contains($copilotExpected) -or $copilotRaw.Contains($copilotExpectedPosix))
Write-Check 'copilot hooks/riskguard.json PreToolUse' $copilotOk $copilotHooks
if (-not $copilotOk -and $Fix) {
  try {
    if (Test-Path $copilotHooks) { Backup-File $copilotHooks }
    $pwshExe = 'C:\Program Files\PowerShell\7\pwsh.exe'
    if (-not (Test-Path $pwshExe)) { $pwshExe = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' }
    $adapterPosix = $copilotAdapterPath.Replace('\', '/')
    $obj = @{
      version = 1
      hooks = @{
        PreToolUse = @(
          @{
            type = 'command'
            exec = $pwshExe
            args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $adapterPosix)
            timeoutSec = 30
          }
        )
      }
    }
    $parent = Split-Path -Parent $copilotHooks
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    [System.IO.File]::WriteAllText($copilotHooks, (($obj | ConvertTo-Json -Depth 8) + "`r`n"), [System.Text.UTF8Encoding]::new($false))
    Write-Host "  [Fix] copilot hooks/riskguard.json 已写入（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'copilot hooks/riskguard.json PreToolUse' })
  } catch { Write-Host ("  [Fix] copilot 接线失败: " + $_.Exception.Message) -ForegroundColor Yellow }
}

# ---- Grok Build（2026-11-13）----
# 官方用户级 hook：~/.grok/hooks/*.json；PreToolUse 无 matcher = 匹配全部工具。
# deny 用 stdout {"decision":"deny","reason":...} + exit 2；hook 条目设 "failClosed": true，
# 崩溃/超时/spawn 失败由 Grok 侧拒绝（vendor 默认是 fail-open，必须显式打开）。
$grokHooks = Join-Path $userHome '.grok\hooks\riskguard.json'
$grokAdapterPath = Join-Path $userHome '.grok\hooks\grok-riskguard-adapter.ps1'
$grokRaw = if (Test-Path $grokHooks) { Get-Content $grokHooks -Raw -Encoding UTF8 } else { '' }
$grokExpectedPosix = $grokAdapterPath.Replace('\', '/')
$grokOk = ($grokRaw -match 'PreToolUse') -and $grokRaw.Contains($grokExpectedPosix) -and ($grokRaw -match '"failClosed"\s*:\s*true')
Write-Check 'grok hooks/riskguard.json PreToolUse + failClosed' $grokOk $grokHooks
if (-not $grokOk -and $Fix) {
  try {
    if (Test-Path $grokHooks) { Backup-File $grokHooks }
    $obj = @{
      hooks = @{
        PreToolUse = @(
          @{
            hooks = @(
              @{
                type = 'command'
                command = "pwsh -NoProfile -ExecutionPolicy Bypass -File $grokExpectedPosix"
                timeout = 20
                failClosed = $true
              }
            )
          }
        )
      }
    }
    $parent = Split-Path -Parent $grokHooks
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    [System.IO.File]::WriteAllText($grokHooks, (($obj | ConvertTo-Json -Depth 8) + "`r`n"), [System.Text.UTF8Encoding]::new($false))
    Write-Host "  [Fix] grok hooks/riskguard.json 已写入（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'grok hooks/riskguard.json PreToolUse + failClosed' })
  } catch { Write-Host ("  [Fix] grok 接线失败: " + $_.Exception.Message) -ForegroundColor Yellow }
}

# ---- Devin（原 Windsurf，2026-11-13）----
# 用户级配置 %APPDATA%\devin\config.json 的 "hooks" 键；matcher 用正则 "exec"（shell 工具名）。
$devinCfg = Join-Path $userHome 'AppData\Roaming\devin\config.json'
$devinAdapterPath = Join-Path $userHome '.devin\hooks\devin-riskguard-adapter.ps1'
$devinRaw = if (Test-Path $devinCfg) { Get-Content $devinCfg -Raw -Encoding UTF8 } else { '' }
$devinExpected = $devinAdapterPath.Replace('\', '/')
$devinOk = ($devinRaw -match 'devin-riskguard-adapter') -and ($devinRaw -match '"exec"')
Write-Check 'devin config.json PreToolUse(exec)' $devinOk $devinCfg
if (-not $devinOk -and $Fix) {
  try {
    $obj = if ($devinRaw.Trim()) { $devinRaw | ConvertFrom-Json -ErrorAction Stop } else { [pscustomobject]@{ version = 1 } }
    if (-not $obj.PSObject.Properties.Name.Contains('hooks')) {
      $obj | Add-Member -NotePropertyName hooks -NotePropertyValue ([pscustomobject]@{}) -Force
    }
    $entry = @{
      matcher = 'exec'
      hooks = @(@{
        type = 'command'
        timeout = 20
        command = "pwsh -NoProfile -ExecutionPolicy Bypass -File $devinExpected"
      })
    }
    $obj.hooks | Add-Member -NotePropertyName PreToolUse -NotePropertyValue @($entry) -Force
    if (Test-Path $devinCfg) { Backup-File $devinCfg }
    $parent = Split-Path -Parent $devinCfg
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    [System.IO.File]::WriteAllText($devinCfg, (($obj | ConvertTo-Json -Depth 12) + "`r`n"), [System.Text.UTF8Encoding]::new($false))
    Write-Host "  [Fix] devin config.json 已写入 hooks.PreToolUse（备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'devin config.json PreToolUse(exec)' })
  } catch { Write-Host ("  [Fix] devin 接线失败（配置不是合法 JSON？）: " + $_.Exception.Message) -ForegroundColor Yellow }
}

$codexHooks = Join-Path $userHome '.codex\hooks.json'
$codexOk = (Test-Path $codexHooks) -and ((Get-Content $codexHooks -Raw -Encoding UTF8) -match 'PreToolUse') -and ((Get-Content $codexHooks -Raw -Encoding UTF8) -match 'dangerous-commands')
Write-Check 'codex hooks.json PreToolUse' $codexOk $codexHooks

$codexToml = Join-Path $userHome '.codex\config.toml'
$tomlRaw = if (Test-Path $codexToml) { Get-Content $codexToml -Raw -Encoding UTF8 } else { '' }
# 2026-09-30 去重：官方要求「同一层只用一种表示」（hooks.json 与内联 [hooks] 并存会被合并 + 启动告警）。
# 本检查由「config.toml 必须含 hooks」**反转为「不得再内联注册」**：原先为满足旧检查而补进去的那段，
# 让同一个 dangerous-commands.ps1 每次 Bash 并发跑两遍（实测见 Notes/2026/09/NOTES_20260930.md）。
# 只匹配内联 hooks 表形状（裸 [hooks]、[hooks.<事件>]、[[hooks.<事件>]]），不用裸词 'hooks'：
# 裸词会误伤合法设置（如 [features] hooks = false）与说明性注释。
# ⚠ 必须排除 `hooks.state`：`[hooks.state.'<hooks.json>:pre_tool_use:N:M']` 是 **Codex 自己在用户于
#   `/hooks` 里勾选信任后写下的信任账本**（内含 trusted_hash），不是内联注册。首版没排除它 ——
#   2026-09-30 23:55 起实测假阳性（用户一信任钩子，本检查每次跑都报 [!!]、计划任务 exit 1）。
#   故判据收紧为「`hooks` 之后要么直接收尾（`]`），要么跟一个**非 state** 的 `.子表`」。
$tomlOk = (Test-Path $codexToml) -and ($tomlRaw -notmatch '(?im)^\s*\[\[?\s*hooks\s*(?:\]|\.(?!state\b))')
Write-Check 'codex config.toml 无内联 hooks 重复注册' $tomlOk $codexToml

$agyHooks = Join-Path $userHome '.gemini\config\hooks.json'
$agyOk = (Test-Path $agyHooks) -and ((Get-Content $agyHooks -Raw -Encoding UTF8) -match 'dangerous-commands')
Write-Check 'agy hooks.json' $agyOk $agyHooks

# ---- 7. Pi / omp / Kimi Code / MiniMax Code（2026-11-11）----
# 四个 Node 系 agent 共用一套「扩展/钩子 → ~/.risk-guard/riskguard-bridge.mjs →
# 同一份 assets/hooks/dangerous-commands.ps1」链路。规则仍只在 ps1 单源里；
# 这一节只负责把桥、引擎副本和各自的接线装到位，且全部幂等。
Write-Host "`n[Pi / omp / Kimi Code / MiniMax Code]"

$rgHome = Join-Path $userHome '.risk-guard'
$rgTargets = @(
  @{ dest = (Join-Path $rgHome 'riskguard-bridge.mjs');   src = $srcBridge; label = 'shared bridge' },
  @{ dest = (Join-Path $rgHome 'dangerous-commands.ps1'); src = $srcPs1;    label = 'shared ps1 engine' },
  @{ dest = (Join-Path $rgHome 'dangerous-commands.sh');  src = $srcSh;     label = 'shared sh engine' }
)
foreach ($t in $rgTargets) {
  $ok = Test-Hash (Get-FileHash $t.src -Algorithm SHA256).Hash $t.dest
  Write-Check ("shared: " + $t.label) $ok $t.dest
  if (-not $ok) { Restore-Single-Source $t.dest $t.src $t.label }
}

$piDest  = Join-Path $userHome '.pi\agent\extensions\riskguard.ts'
$ompDest = Join-Path $userHome '.omp\agent\hooks\pre\riskguard.ts'
$extTargets = @(
  @{ dest = $piDest;  label = 'pi extension' },
  @{ dest = $ompDest; label = 'omp extension' }
)
foreach ($t in $extTargets) {
  $ok = Test-Hash (Get-FileHash $srcPiExt -Algorithm SHA256).Hash $t.dest
  Write-Check ("extension: " + $t.label) $ok $t.dest
  if (-not $ok) { Restore-Single-Source $t.dest $srcPiExt $t.label }
}

# 稳定入口优先：nvm 的 .nodejs 是 junction，换 Node 版本不会失效；找不到再退回 PATH 上的 node
$nodeExe = Join-Path $userHome 'AppData\Local\Author Software\nvm\.nodejs\node.exe'
if (-not (Test-Path $nodeExe)) {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($nodeCmd -and $nodeCmd.Source) { $nodeExe = $nodeCmd.Source } else { $nodeExe = 'node' }
}
$nodePosix   = $nodeExe.Replace('\', '/')
$bridgePosix = (Join-Path $rgHome 'riskguard-bridge.mjs').Replace('\', '/')

# Kimi Code：config.toml 的 [[hooks]] PreToolUse（TOML 字面量字符串，路径用正斜杠交给 Git Bash）
$kimiCfg = Join-Path $userHome '.kimi-code\config.toml'
$kimiRaw = if (Test-Path $kimiCfg) { Get-Content $kimiCfg -Raw -Encoding UTF8 } else { '' }
$kimiOk = ($kimiRaw -match [regex]::Escape($bridgePosix))
Write-Check 'kimi config.toml PreToolUse hook' $kimiOk $kimiCfg
if (-not $kimiOk -and $Fix) {
  try {
    if (-not (Test-Path (Split-Path -Parent $kimiCfg))) { New-Item -ItemType Directory -Force -Path (Split-Path -Parent $kimiCfg) | Out-Null }
    if (Test-Path $kimiCfg) { Backup-File $kimiCfg }
    $kimiLine = "command = '""$nodePosix"" ""$bridgePosix""'"
    if ($kimiRaw -match 'riskguard-bridge\.mjs') {
      # 已有一条但指向旧位置（例如任务目录）：只改 command 行，保留其余 hook 配置
      $kimiNew = [regex]::Replace($kimiRaw, "(?m)^command = '.*riskguard-bridge\.mjs.*'$", $kimiLine)
      [System.IO.File]::WriteAllText($kimiCfg, $kimiNew, [System.Text.UTF8Encoding]::new($false))
      Write-Host "  [Fix] kimi config.toml 的 PreToolUse command 已改指 ~/.risk-guard/" -ForegroundColor Cyan
    } else {
      $kimiBlock = "`r`n[[hooks]]`r`nevent = ""PreToolUse""`r`n$kimiLine`r`ntimeout = 10`r`n"
      Add-Content -LiteralPath $kimiCfg -Value $kimiBlock -Encoding UTF8 -NoNewline
      Write-Host "  [Fix] kimi config.toml 已追加 PreToolUse hook" -ForegroundColor Cyan
    }
    $issues = @($issues | Where-Object { $_ -ne 'kimi config.toml PreToolUse hook' })
  } catch { Write-Host ("  [Fix] kimi 接线失败: " + $_.Exception.Message) -ForegroundColor Yellow }
}

# MiniMax Code：用户级 hooks.json（Claude 兼容 PreToolUse，原生工具名 bash）
$mmHooks = Join-Path $userHome '.minimax\hooks.json'
$mmRaw = if (Test-Path $mmHooks) { Get-Content $mmHooks -Raw -Encoding UTF8 } else { '' }
$mmOk = ($mmRaw -match [regex]::Escape($bridgePosix))
Write-Check 'minimax hooks.json PreToolUse hook' $mmOk $mmHooks
if (-not $mmOk -and $Fix) {
  $mmHelper = Join-Path $env:TEMP 'riskguard-minimax-hooks.cjs'
  @'
const fs = require('fs');
const target = process.argv[2];
const node = process.argv[3];
const bridge = process.argv[4];
let cfg = {};
if (fs.existsSync(target)) {
  try { cfg = JSON.parse(fs.readFileSync(target, 'utf8')); }
  catch (e) { process.exit(3); }
}
if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) process.exit(3);
cfg.enabled = true;
if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};
if (!Array.isArray(cfg.hooks.PreToolUse)) cfg.hooks.PreToolUse = [];
const cmd = '"' + node + '" "' + bridge + '"';
let updated = 0;
for (const g of cfg.hooks.PreToolUse) {
  if (!g || !Array.isArray(g.hooks)) continue;
  for (const h of g.hooks) {
    if (h && typeof h.command === 'string' && /riskguard-bridge/.test(h.command)) {
      h.command = cmd;
      h.commandWindows = cmd;
      h.type = 'command';
      h.timeout = 10;
      updated++;
    }
  }
}
if (updated === 0) {
  cfg.hooks.PreToolUse.push({ matcher: 'bash|shell|terminal', hooks: [{ type: 'command', name: 'RiskGuard', command: cmd, commandWindows: cmd, timeout: 10 }] });
}
fs.writeFileSync(target, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
'@ | Set-Content -Path $mmHelper -Encoding UTF8
  if (Test-Path $mmHooks) { Backup-File $mmHooks }
  $mmParent = Split-Path -Parent $mmHooks
  if (-not (Test-Path $mmParent)) { New-Item -ItemType Directory -Force -Path $mmParent | Out-Null }
  node $mmHelper $mmHooks $nodePosix $bridgePosix
  if ($LASTEXITCODE -eq 0) {
    Write-Host "  [Fix] minimax hooks.json 已合并 PreToolUse（原文备份到 ~/.risk-guard-backup/）" -ForegroundColor Cyan
    $issues = @($issues | Where-Object { $_ -ne 'minimax hooks.json PreToolUse hook' })
  } else {
    Write-Host "  [Fix] minimax hooks.json 合并失败（node 退出码 $LASTEXITCODE，原文件可能不是合法 JSON）" -ForegroundColor Red
  }
}

# ---- 汇总 ----
Write-Host ""
if ($issues.Count -eq 0) {
  Write-Host "巡检通过：全部接线在位且哈希一致。`n（日常建议：每周跑一次；或接入计划任务）" -ForegroundColor Green
  exit 0
} else {
  Write-Host ("发现 {0} 项问题：{1}" -f $issues.Count, ($issues -join ' / ')) -ForegroundColor Red
  if ($Fix) { Write-Host "已尝试自动恢复（见上方 [Fix] 行），请复跑确认；仍残留项需人工处理。" -ForegroundColor Yellow }
  else { Write-Host "使用 -Fix 可从仓库单源自动恢复（恢复前自动备份到 ~/.risk-guard-backup/）。" -ForegroundColor Yellow }
  exit 1
}