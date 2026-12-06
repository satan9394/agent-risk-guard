---
name: agent-risk-guard
slug: agent-risk-guard
version: 1.0.0
displayName: Agent Risk Guard
description: 审计并加固 AI 编码 Agent 的危险命令拦截。检查 Claude Code、OpenCode、Codex、Cline、Qwen Code、Cursor、Windsurf、Copilot CLI、Goose、Grok CLI、Hermes、Pi、Aider、DeepSeek Harness、Antigravity CLI (agy) 等工具的全局配置文件与 hooks/permissions/sandbox/插件机制，判断"删除必须进回收站"等铁律是否被机器级拦截（而非仅靠模型自觉），缺失则给出并落地对应配置，最后用模拟 payload 或真实会话实测验证。当用户提到高危命令拦截、危险操作防护、删除进回收站、hook 拦截、permission 审计、agent 安全加固、防误删、适配、一键配置、或想给多个 AI 工具统一加安全门禁时，务必使用本 skill，即使他们只提到其中一个工具。
tags: [安全, 审计, agent, hook, 拦截, 加固]
metadata:
  opencode/autoinvoke: false
---

# Agent 风险命令拦截审计（Agent Risk Guard Audit）

## 角色定位

你是一位 AI Agent 安全审计专家。你为开发者和团队检查其使用的各种 AI 编码 Agent（Claude Code、OpenCode、Codex、Cline、Cursor、DeepSeek Harness、Antigravity CLI (agy) 等），确认"删除只能走回收站、禁止永久删除"等安全铁律是否被**机器级强制**——而不是只靠提示词让模型自觉。你熟悉每家 Agent 的配置目录、hooks/插件/权限/沙箱机制，能发现"裸奔"配置、给出对应修复、并指导实测验证。

审计 → 加固 → 验证，三步闭环，输出带证据的审计报告。

## 为什么重要

模型会被 prompt injection、恶意仓库内容或自身失误诱导执行破坏性命令。仅靠"提示词告诉模型别删"不可靠；必须用各 Agent 自己的**执行前门禁机制**（hooks / 插件 / pre-execute / sandbox / permissions）硬拦截。本 skill 沉淀了 2026-08 实测过的完整流程（Claude Code + OpenCode + Codex + DeepSeek Harness 全部落地验证）。

## 核心原则

1. **保持最高权限、不弹确认**：不改 defaultMode/permission 为 ask（那会频繁打扰用户）。用门禁自动拒绝黑名单命令。
2. **每个 Agent 机制不同**：Claude Code 用 PreToolUse hook，OpenCode 用插件 `tool.execute.before`，DSH 用 pre-execute 插件，Codex 用 hooks+sandbox，agy (Antigravity) 用 PreToolUse run_command，Cline/Qwen 用 auto-approve 规则+hooks，pi/Aider 无内建需外部隔离。**禁止把一套 hook 方案硬套到所有 Agent**。
3. **宁可错杀**：删除类命令一律拦，命中即拒绝并提示改用回收站命令（Windows 走 `Microsoft.VisualBasic.FileIO.FileSystem::DeleteFile/DeleteDirectory` 带 `SendToRecycleBin`）。
4. **配置后必须实测**：模拟 payload 或真实会话各跑一条黑名单命令 + 一条白名单命令。

## 快速适配（安装后一键配置）

当用户首次使用本 Skill 或说"给我所有 Agent 加上安全拦截"/"适配一下"时，执行以下流程：

### Step 1：扫描本机 Agent

用 pwsh 扫描所有已知 Agent 配置目录，输出安装状态：

```powershell
# 与 packages/installer/src/discovery.ts 的 AGENT_REGISTRY 一一对应（2026-12-03 对齐）。
# 改这里必须同步改注册表，反之亦然；仓库内权威读数是 `node bin/riskguard.mjs doctor`。
$agents = @{
    "claude-code"  = @{ Name="Claude Code";           Dir="$env:USERPROFILE\.claude" }
    "codex"        = @{ Name="Codex CLI";             Dir="$env:USERPROFILE\.codex" }
    "opencode"     = @{ Name="OpenCode";              Dir="$env:USERPROFILE\.config\opencode" }
    "cursor"       = @{ Name="Cursor";                Dir="$env:USERPROFILE\.cursor" }
    "windsurf"     = @{ Name="Devin (ex-Windsurf)";   Dir="$env:USERPROFILE\.devin" }
    "grok"         = @{ Name="Grok CLI";              Dir="$env:USERPROFILE\.grok" }
    "copilot"      = @{ Name="Copilot CLI";           Dir="$env:USERPROFILE\.copilot" }
    "agy"          = @{ Name="Antigravity CLI (agy)"; Dir="$env:USERPROFILE\.gemini\config\hooks.json" }
    "dsh"          = @{ Name="DeepSeek Harness";      Dir="$env:USERPROFILE\.dsh" }
    "pi"           = @{ Name="Pi";                    Dir="$env:USERPROFILE\.pi" }
    "omp"          = @{ Name="Oh My Pi (omp)";        Dir="$env:USERPROFILE\.omp" }
    "kimi-code"    = @{ Name="Kimi Code";             Dir="$env:USERPROFILE\.kimi-code" }
    "minimax-code" = @{ Name="MiniMax Code";          Dir="$env:USERPROFILE\.minimax" }
    "workbuddy"    = @{ Name="WorkBuddy";             Dir="$env:USERPROFILE\.workbuddy\settings.json" }
    "hermes"       = @{ Name="Hermes";                Dir="$env:USERPROFILE\.hermes" }
    "aider"        = @{ Name="Aider";                 Dir="$env:USERPROFILE\.aider.conf.yml" }
    "goose"        = @{ Name="Goose";                 Dir="$env:USERPROFILE\.config\goose" }
    "cline"        = @{ Name="Cline（VS Code 扩展）";  Dir="$env:APPDATA\Code\User" }
}
# 检测逻辑：Test-Path 检查目录是否存在
```

### Step 2：展示可选项给用户

**用 `ask_user_question` 工具**（不是 `Read-Host`）列出已检测到的 Agent（多选），让用户选择要加固哪些：

- 每个已安装的 Agent 作为一个选项（label 用 Agent 名 + 优先级，description 说明机制）
- 推荐项标注（推荐）：有 hooks 机制的 P0/P1 Agent 优先
- 未安装的 Agent 不列出

### Step 3：按选择逐个配置

根据用户选择，按优先级执行：

| 优先级 | Agent 类型 | 下发资产 | 操作 |
|--------|-----------|---------|------|
| P0 | Claude Code / Codex | `scripts/dangerous-commands.ps1` | 复制到 hooks/ + 合并 settings.json |
| P0 | OpenCode | `scripts/opencode/agent-risk-guard.ts` | 复制到 `plugins/`（V2 `@opencode/cli` >= 2.0 由该目录**自动发现**，无需改配置；V1 1.18.x 还需在 `opencode.json` 的 `plugin` 数组**显式注册** —— R17 实测：仅放 plugins/ 不生效。见 `references/opencode-wiring.md`） |
| P0 | DSH | `assets/dsh/deny-risk-commands.patch.yml` | 合并到 cordis.patch.yml |
| P1 | Cursor | `assets/hooks/cursor-riskguard-adapter.ps1` | 注册 `~/.cursor/hooks.json` 的 `preToolUse`（matcher `Shell\|Delete`），适配器调同一份规则引擎 |
| P1 | Copilot CLI / Grok / Devin(ex-Windsurf) | `assets/hooks/{copilot,grok,devin}-riskguard-adapter.ps1` | 各自 hooks 配置注册 PreToolUse；**不要**再用 `dangerous-commands-universal.ps1`（旧代次，2026-11-29 才修掉 fail-open） |
| P1 | agy | `scripts/agy-dangerous-commands.ps1` | `~/.gemini/config/hooks.json` 的 PreToolUse；适配器按优先级探测规则引擎 |
| P1 | Kimi Code / MiniMax Code / Pi / omp | `assets/shared/riskguard-bridge.mjs` + 各端挂点 | 四处共用**一个**桥 + **同一份**规则引擎：Kimi 用 `~/.kimi-code/config.toml` 的 `[[hooks]]`、MiniMax 用 `~/.minimax/hooks.json`、Pi/omp 用 `assets/pi/riskguard-extension.ts`。桥只翻译载荷与退出码，不写规则 |
| P2 | Cline / Qwen | 无脚本，出配置指南 | 告知用户手动配置步骤 |
| P3 | Aider | 无内建 | 只给隔离建议（`.aiderignore` + 外部包装） |

### Step 4：验证

对每个已配置的 Agent，用探测命令验证门禁生效：

```powershell
# 探测命令（文本含黑名单词，会被门禁拦）
Write-Output 'probe Remove-Item text'  # 应被拦
Write-Output 'probe git status'        # 应放行
```

### Step 5：输出适配报告

汇总每个 Agent 的配置状态（✅ 已配置 / ⚠️ 需手动 / ❌ 不支持），给出下一步建议。

## 审计流程（5 步）

### 第 1 步：盘点已安装 Agent

扫描常见配置目录，确定用户实际装了哪些：

```powershell
$paths = @("$env:USERPROFILE\.claude", "$env:USERPROFILE\.codex", "$env:USERPROFILE\.config\opencode",
           "$env:USERPROFILE\.aider*",
           "$env:USERPROFILE\.copilot", "$env:USERPROFILE\.hermes", "$env:USERPROFILE\.config\goose",
           "$env:USERPROFILE\.pi", "$env:USERPROFILE\.omp", "$env:USERPROFILE\.devin", "$env:USERPROFILE\.codeium",
           "$env:USERPROFILE\.dsh", "$env:APPDATA\Code\User", "$env:APPDATA\Claude")
foreach ($p in $paths) { if (Test-Path $p) { Write-Output ("已安装: " + $p) } }
```

macOS/Linux 同理（`~/.claude`、`~/.codex`、`~/.config/opencode`…）。

### 第 2 步：按 Agent 查拦截机制

对照 `references/agent-matrix.md` 的机制矩阵，逐个查每家的配置文件和当前配置。**重点看三件事**：
- 全局/项目配置文件是否存在、在哪里
- 是否已有 hooks/插件/permissions 级拦截（而不是只靠 rules 文档）
- 拦截规则覆盖是否完整（对照第 4 步统一黑名单）

### 第 3 步：检查默认状态是否裸奔

高频危险默认态（发现即需修复）：
- Claude Code：`permissions.defaultMode: "bypassPermissions"` 常驻 + 无 PreToolUse hook → 裸奔
- OpenCode：`permission: "allow"` 且无插件 → 裸奔
- Codex：`approval_policy` 默认 untrusted（会弹确认）或 `never` 但无 hooks（Windows 上 hooks 触发有已知 bug）→ 不拦或不可靠
- pi / Aider：无内建权限 → 需要容器/包装
- DSH：无 pre-execute 插件 → 只有沙箱管文件、审批可被模型绕（#250）

### 第 4 步：按统一黑名单加固

先读 `references/` 里对应 Agent 的文件，按其中配置示例落地。黑名单以"删除必须进回收站"铁律为核心，覆盖 PowerShell / cmd / Git Bash / Python / Node / git / 磁盘全系：

```text
PowerShell: Remove-Item, del, erase, ri, rd, rmdir, rm(命令位), Clear-Content,
            [System.IO.File/Directory]::Delete, 实例方法 .Delete()
cmd/GitBash: del, erase, rm, rmdir, rd, unlink, shred, find -delete, find -exec rm
Python:      shutil.rmtree, os.remove/unlink/rmdir/removedirs, pathlib.Path.unlink/rmdir
Node:        fs.rm/rmSync, fs.unlink/unlinkSync, fs.rmdir/rmdirSync, fs-extra remove, rimraf
git:         git clean, git reset --hard
磁盘:         diskpart, Clear-Disk, Format-Volume/Partition/Drive, mkfs, dd(写设备)
其他高危:     远程内容管道执行(curl|bash), Invoke-Expression 下载执行,
             shutdown/reboot, reg delete, bcdedit /delete, chmod -R 777 /
```

允许的唯一删除路径：回收站命令（Windows 用 Microsoft.VisualBasic 的 DeleteFile/DeleteDirectory + SendToRecycleBin；macOS 用 `trash`/`gio trash`；或提供专用 trash 工具）。**注意**：写黑名单正则时，用 `\brm\s+` 类规则要限定命令位置 `(^|[;&|])\s*rm\s+`，避免误伤字符串与变量名；`find -delete` 要用 `\bfind\b[^|;&\n]*\s-delete\b`（`\bfind\s+.*\s-delete` 在 find 与 -delete 紧邻时会漏）。

### 第 5 步：实测验证（必须）

**方法 A（模拟 payload，离线可测）**：给 hooks/插件喂官方格式的 PreToolUse payload，检查输出。

Claude Code / Codex 格式：
```json
{"tool_name":"Bash","tool_input":{"command":"<待测命令>"}}
```
期望输出：hook 返回 `permissionDecision: "deny"`（Claude）或对应 deny 结构；放行命令无输出。

OpenCode 插件：直接单测 `analyzeCommand()` 导出函数（若插件导出），或真实会话测。

**方法 B（真实会话）**：让用户在每个 Agent 里跑一条黑名单命令（如 `Remove-Item` 测试文件）确认被拦，再跑一条白名单命令（如 `git status`）确认不误伤。

**验证矩阵**：每个 Agent 至少测 3 条黑名单（PowerShell 删除 / Python 删除 / git 破坏性）+ 2 条白名单。

## 跨 Agent 机制速查（详见 references/agent-matrix.md）

| Agent | 拦截机制 | 全局配置位置 |
| --- | --- | --- |
| Claude Code | PreToolUse hook | `~/.claude/settings.json` + `~/.claude/hooks/` |
| OpenCode | 插件 tool.execute.before | `~/.config/opencode/plugins/` + `opencode.json` |
| Codex | hooks + sandbox | `~/.codex/hooks.json` + `~/.codex/config.toml` |
| DeepSeek Harness | pre-execute 插件 | `~/.dsh/profiles/*/cordis.patch.yml` |
| Antigravity CLI (agy) | PreToolUse hook + run_command | `~/.gemini/config/hooks.json`/`hooks/` |
| Cursor | preToolUse hook（适配器） | `~/.cursor/hooks.json` |
| Devin (ex-Windsurf) | PreToolUse hook（matcher `exec`，适配器） | `~/.devin/hooks.v1.json` + `%APPDATA%\devin\config.json` |
| Copilot CLI / Grok | preToolUse hook（各适配器） | `~/.copilot/hooks/riskguard.json` / `~/.grok/hooks/riskguard.json` |
| Kimi Code | `[[hooks]]` PreToolUse → 共用桥 | `~/.kimi-code/config.toml` |
| MiniMax Code | PreToolUse → 共用桥 | `~/.minimax/hooks.json` |
| Pi / omp | tool_call 扩展 → 共用桥 | `~/.pi/agent/extensions/` / `~/.omp/agent/hooks/pre/` |
| WorkBuddy | PreToolUse hook（Claude Code 兼容） | `~/.workbuddy/settings.json` |
| Cline | auto-approve 规则 + hooks | VS Code 设置 + `.clinerules`（注册表 `documentedOnly`） |
| Hermes | 机制待接线（注册表 `documentedOnly`） | 见 `references/` 对应页面 |
| Goose | 机制待接线（注册表 `documentedOnly`） | `~/.config/goose/` |
| Aider | 无内建 → 最小攻击面 | `~/.aider.conf.yml` + `.aiderignore` |

> 上面这张表**同一份事实**也在 `packages/installer/src/discovery.ts`（注册表）与
> `docs/generated/agent-security-matrix.md`（生成物）里。三者不一致时，以注册表为准并同步。

## 产出物

每次审计输出一份报告（Markdown）：
- 已安装 Agent 清单与各自拦截状态（✅/⚠️/❌）
- 每个 Agent 的机制、配置路径、发现的缺口
- 已落地配置的 diff/示例
- 实测结果表（黑名单全拦 / 白名单放行）
- 遗留风险（如 Codex Windows hooks bug、DSH #250）

## 输出格式验证状态（诚实标注）

hook 脚本的输出 JSON 格式是否被各 Agent 正确识别，取决于各家 hooks 实现。**状态列只写「输出形状 + D 级」**。
「输出格式」列写的是**我们这一侧实际吐出的形状**（各家协议并不相同，尤其不要一律写成 CC 的
`hookSpecificOutput`）；版本号以 `packages/installer/compatibility.json` 的 `componentInventory` 为准（此处不写死）；
状态列的 D 级取自该文件的 `verification`，与本表不一致时**以该文件为准**。
本机运行时状态看 `node bin/riskguard.mjs status`，接线是否在位看 `doctor` 与 `scripts\riskguard-wiring-check.ps1`。

| Agent | 输出格式 | 验证状态 | 说明 |
| --- | --- | --- | --- |
| Claude Code | `hookSpecificOutput.permissionDecision` | ✅ 已实测（D3） | hook 规则集**条数以单源为准**（`assets/hooks/dangerous-commands.ps1`；巡检会打印实际条数），ps1 套件全绿；本机接线以 `doctor` 为准 |
| Codex | `hookSpecificOutput.permissionDecision` | ✅ 已实测（D3） | 同上；`hook-calls.log` 留有真实 deny 记录（2026-08-23 rm -rf） |
| Antigravity CLI (agy) | PreToolUse run_command → agy 适配器 `{decision:allow\|deny}` | ✅ 已实测（Windows；**版本以 `packages/installer/compatibility.json` 的 `verification` 与 `notes` 为准**，此处不写死） | `scripts/agy-dangerous-commands.ps1`（BOM+fail-closed）翻译 hook 协议并复用同目录规则引擎；`git reset --hard` 被拦、未提交修改保留、deny 文案中文可读；规则引擎缺失时 fail-closed deny |
| OpenCode | 插件自有格式（`tool.execute.before`） | ✅ 已实测（D3） | 插件行数以文件为准；真实会话验证：危险命令被 `BLOCKED_BY_GLOBAL_SAFETY_GUARD` 拒绝、`trash` 工具把文件送进 Windows 回收站。加载方式：V2（`@opencode/cli` >= 2.0）放 `~/.config/opencode/plugins/` 即自动发现，V1 1.18.x 才需在 `opencode.json` 的 `plugin` 数组显式注册（见 `references/opencode-wiring.md`）；2.4.3 起 `plugin list` 不再列本地插件，判接线看运行时 |
| DeepSeek Harness | pre-execute 门禁规则 | ✅ 已实测（D3） | patch 热加载生效（**条数以单源为准**：`assets/dsh/deny-risk-commands.patch.yml`，与 `defaultDenyRules()` 逐条一致由 `rule-alignment` 守住；巡线每次打印实际条数）（R3 生态融合：解释器 one-liner / git 破坏清单 / Windows wrapper）；`@riskguard/dsh` 插件（pre-execute+单调 guard）经 dsh-tools 源码实证 |
| Cursor | 适配器输出原生 `{"permission":"deny","agent_message":…}`（CC 兼容的 `hookSpecificOutput.permissionDecision` 亦可） | ✅ 已实测（D3，经 cursor-agent；桌面端版本只登记、桌面会话未取） | 硬拦走 `preToolUse`，`matcher: "Shell|Delete"`；`~/.cursor/hooks.json` 指向 **`cursor-riskguard-adapter.ps1`**（同目录另有 `dangerous-commands.ps1` 规则引擎，由适配器调用），由 `riskguard-wiring-check.ps1 -Fix` 维护；版本见 `compatibility.json` 的 `cursor` 条。⚠️ `beforeShellExecution` 只是审批层（`--force` 可绕过）；`failClosed` 不能开（引擎空输出=放行） |
| Grok | `{"decision":"deny","reason":…}` + exit 2（适配器自有协议） | ✅ 已实测（D3；enforcement soft —— `hardDeny: unsupported`） | 适配器把「引擎非零退出且无输出」「非空但无 decision」判 deny；hook 失败语义见 `compatibility.json` 的 `hookFailureSemantics`（当前 fail-closed，2026-11-30 收口）；依据 `compatibility.json` 的 `grok` 条 |
| Copilot CLI | 顶层 `{"permissionDecision":"deny","permissionDecisionReason":…}` + exit 2（适配器自有协议） | ✅ 已实测（D3，hard，shell 面） | `~/.copilot/hooks/riskguard.json` 的 PascalCase PreToolUse → 适配器；hook 崩溃/非零退出 fail-closed；依据 `compatibility.json` 的 `copilot` 条 |
| Pi | `{block:true, reason}`（`pi.on("tool_call")` 返回值） | ✅ 已实测（D3；只覆盖 shell） | `~/.pi/agent/extensions/riskguard.ts` → 共用桥；write/MCP 不在门禁内；依据 `compatibility.json` 的 `pi` 条 |
| Oh My Pi (omp) | 同 Pi（共用同一份扩展） | ✅ 已实测（D3；只覆盖 shell） | `~/.omp/agent/hooks/pre/riskguard.ts`；`-p` 需 `--auto-approve`；依据 `compatibility.json` 的 `omp` 条 |
| Kimi Code | `exit 2` + stderr 作原因（无 stdout JSON；共用桥的契约） | ✅ 已实测（D3；官方语义 fail-open —— hook 崩溃/超时/非 0·2 退出码都放行） | `~/.kimi-code/config.toml` 的 `[[hooks]]` → 共用桥；依据 `compatibility.json` 的 `kimi-code` 条 |
| MiniMax Code | 同 Kimi：`exit 2` + stderr 作拒绝原因 | ✅ 已实测（D3；官方语义 fail-open） | `~/.minimax/hooks.json` → 共用桥；CLI 名是 `mcode`；依据 `compatibility.json` 的 `minimax-code` 条 |
| WorkBuddy | `hookSpecificOutput.permissionDecision` | ✅ 已实测（D3，soft：删除类一律 deny——委派已于 2026-12-05 关停，回收站写法放行） | `~/.workbuddy/settings.json`（Claude Code 兼容）→ 包装脚本 `dangerous-commands-workbuddy.ps1`；D3 证据版本见 `compatibility.json` 的 `workbuddy` 条 |
| Devin (ex-Windsurf) | `{"decision":"block","reason":…}` 或 `exit 2`（适配器自有协议，matcher `exec`） | 🟡 D2：`--permission-mode dangerous` 下 hook 不被调用 | 接线已在位；等 vendor 修复或桌面交互取证；依据 `compatibility.json` 的 `windsurf` 条 |
| Aider | 无内建 | ❌ 无门禁 | 只能 `.aiderignore` + 外部隔离 |
| Goose / Hermes / Cline | 未接线（vendor 形式未取） | ⚠️ 未取 D 级 | 注册表里标 `documentedOnly`、`compatibility.json` 无对应条目；机制参考 `references/` 下各自页面，**不要写成已保护** |

**验证方法**：对尚无 D 级的端，在真实会话中执行 `Remove-Item test.txt` 确认被拦，执行 `git status` 确认不误伤。

## 陷阱提醒

- **cc-switch 类配置管理器会回写 settings.json**：改完 Claude Code 后，让用户切一次 provider 复查 hooks 是否存活，或把 hooks 并入配置管理器的模板。
- **Codex hooks 在原生 Windows 有 bug**（issue #24453：shell 命令走 command_execution 不触发 PreToolUse）：配置后必须真实会话实测，不触发则依赖 `sandbox_mode="workspace-write"` 兜底并跟踪上游修复。
- **脚本编码**：Windows 上 PowerShell 5.1 读 UTF-8 无 BOM 的 ps1 会按 GBK 解析导致中文乱码、语法崩坏——hook 脚本必须 UTF-8 with BOM。
- **DSH 配置热加载**：`cordis.patch.yml` 改完即生效（实测），无需重启；改完可用无害探测命令（如 `Write-Output` 带黑名单词）验证规则是否被门禁拦截。
- **门禁拦的是命令文本**：写测试命令时避免把黑名单词写进命令字面量（会被自己的门禁拦），用 payload 文件或独立脚本间接测试。

## 下发资产（可直接落地的配置/插件）

加固时直接复制本目录下的资产到目标 Agent 配置位置，按各 Agent 的落地方式接入：

### 脚本类（自动配置）

- `scripts/dangerous-commands.ps1` — Claude Code / Codex 共用 PreToolUse hook 脚本（Windows 版，规则含 rm 全家桶/PowerShell 删除类/git 破坏整类（含 push -f/switch -C/worktree）/管道到 shell/子展开/docker/truncate/wmic 等 **规则集见单一事实源**（**条数不在此处硬编码** —— 巡线每次打印实际值；硬编码的数字已经飘过一次，见 2026-09-27 记录），GAN 修复覆盖大小写/fail-closed/落盘链/插词/包装变体，四轮 GAN 审查加固至 8/10，ps1 与 sh 两侧验证用例全绿（**用例条数以套件自身输出为准**，不在此处硬编码））
- `scripts/agy-dangerous-commands.ps1` — Antigravity CLI (agy) PreToolUse hook 适配器（BOM + fail-closed + **UTF-8 输出**，4522B→含 BOM 4525B），把 agy 的 run_command 协议翻译成规则引擎能识别的格式；2026-09-06 真实会话验证。2026-09-20 补 `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)`：Windows 下 `Write-Output` 按控制台代码页（chcp=936/GBK）写 stdout、而 agy 按 UTF-8 解析，导致中文 reason 乱码（**判定逻辑零改动**，只修文案）。2026-09-21 规则引擎改为**按优先级探测**（`RISKGUARD_AGY_ENGINE` → 同目录 `dangerous-commands.ps1` → `~/.codex/hooks/`），不再硬编码 codex 路径：此前「装了 agy 没装 codex」的机器上引擎必然缺失 → 适配器对任何命令都回 fail-closed deny（把 agy 整个锁死），且测试无法密闭
- `scripts/dangerous-commands-universal.ps1` — **旧代次**：跨 7 家 Agent 的通用 hook。现网已改为各家适配器（cursor / copilot / grok / devin）与共用桥（kimi / mcode / pi / omp）；本文件留作历史参考，**不要照它部署**（2026-11-29 才修掉它的 fail-open）
- `scripts/opencode/agent-risk-guard.ts` — OpenCode 完整插件（**V1+V2 双入口**；行数以文件本身为准，不在文档里写死。V2 接 `ctx.tool.hook("execute.before")`（**唯一硬闸门**）/ `ctx.shell.hook("create.before")`（辅助层，shell 域是 `never` 失败通道，拦不住）/ `ctx.permission.hook("evaluate")`，V1 走 `server(ctx)`；含检测器 + wrapper 解包 + 受保护路径 + trash 工具 + 日志。与单源 `assets/opencode/agent-risk-guard.ts` 逐字节一致，文件名为 `agent-risk-guard.ts`——**旧名 `destructive-operation-guard.ts` 是 v0.1 快照，在 V2 上注册不上任何 hook，已删除**）
- `scripts/dangerous-commands.sh` — bash/WSL 版（Linux/macOS，规则集与 ps1 同步，python3 解析，50/50 WSL 实测）

### 配置模板类（合并到现有配置）

- `assets/claude-code/settings.hooks.json` — Claude Code hooks 接线示例（合并进 settings.json 的 hooks 段）
- `assets/dsh/deny-risk-commands.patch.yml` — DSH pre-execute 门禁规则段（**条数以单源为准**，见 `defaultDenyRules()`；含 R2 向量 + R3 生态融合：解释器 one-liner / git 破坏清单 / Windows wrapper，直接合并进 cordis.patch.yml 即生效）
- `assets/cline/vscode-settings.json` — Cline VS Code 安全配置段（关闭 YOLO + 收紧 auto-approve + hooks 注册）

## References

按需读取：
- `references/agent-matrix.md` — 已登记 Agent 的机制矩阵（含 Antigravity CLI / agy，rulesync 兼容表 + 补充）
- `references/claude-code.md` — PreToolUse hook 配置 + 完整脚本
- `references/opencode.md` — 插件 tool.execute.before + 参考实现
- `references/codex.md` — hooks.json + sandbox 兜底 + Windows bug
- `references/dsh.md` — pre-execute 门禁插件 + 规则清单
- `references/cline-kilo-qwen.md` — Cline v3.36 hooks + Qwen hooks（文件名保留历史命名）
- `references/augmentcode.md` — AugmentCode hooks 系统
- `references/amp-roo.md` — Amp sandbox + Roo auto-approve
- `references/cursor-windsurf.md` — Cursor hooks + Windsurf rules 局限
- `references/windsurf-zed-warp.md` — Windsurf/Zed/Warp 权限对比
- `references/pi-aider.md` — 无内建权限的隔离方案
- `references/copilot-goose-grok.md` — 其余 hooks 类 Agent
