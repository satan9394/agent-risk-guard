# Agent 机制矩阵

主流 AI 编码 Agent 的"危险命令拦截"机制、全局配置位置与默认安全态。
数据来源：rulesync 兼容矩阵（2026-08）+ 实测（Claude Code/OpenCode/Codex/DSH）+ 官方文档。

## 机制类型说明

- **hooks**：执行前钩子，可编程拦截/改写工具调用（最可靠，可"自动拒绝"）
- **permissions**：内置权限系统（ask/allow/deny 规则，可 deny 高危命令）
- **插件/门禁**：插件系统在工具执行前拦截（如 OpenCode `tool.execute.before`、DSH `tools/pre-execute`）
- **sandbox**：文件/网络隔离（限制"能碰什么"，不能逐命令拒绝）
- **rules/ignore**：模型级提示 + 忽略文件（**非强制**，只靠模型自觉）

## 全表（✅=支持 🌏=全局模式）

| Agent | 全局配置 | rules | hooks | permissions | sandbox | 默认安全态 | reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | ✅ | ✅ PreToolUse | ✅ | ✅(mac/Linux) | 中 | claude-code.md |
| OpenCode | `~/.config/opencode/opencode.json` | ✅ | ✅ 插件 | ✅ | ❌ 无内建 | **低（默认全 allow）** | opencode.md |
| Codex CLI | `~/.codex/config.toml` + `hooks.json` | ✅ | ✅ PreToolUse（Bash；apply_patch 的 shell 形态已拦，原生需授信） | ✅(含 Windows) | ✅(含 Windows) | 中（原生 apply_patch 未授信前 fail-open） | codex.md |
| DeepSeek Harness | `~/.dsh/profiles/*/cordis.patch.yml` | ✅ | ✅ pre-execute | ✅(沙箱+审批) | ✅(仅文件) | **低**（`headless`/`desktop`/`web` 三个日常 profile 都是 `danger-full-access` + `approval: never`，沙箱与审批都不拦，只剩 pre-execute 规则；`web` 另钉 `permission.defaultPreset: danger-full-access`，因为 dsh-mgr 的 daily overlay 会把 `sandbox-policy` 覆盖成 `workspace-write`，不钉预设则 `permission` 条目直接不激活；`acp` 无任何覆盖，取 bundle 默认 `workspace-write` + `ask`） | dsh.md |
| Antigravity CLI (agy) | `~/.gemini/config/hooks.json` + `hooks/` | ✅ | ✅ PreToolUse run_command | ✅(deny) | — | 中（fail-closed 适配器） | codex.md（复用 codex 规则源）+ agy 内联 |
| WorkBuddy (CodeBuddy) | `~/.workbuddy/settings.json` + `hooks/` | ✅ | ✅ PreToolUse（CC 兼容，经包装脚本；命令不带环境变量前缀） | ✅ | — | 中（删除类一律 deny，回收站写法放行；委派已于 2026-12-05 关停） | workbuddy.md |
| Copilot CLI | `~/.copilot/hooks/` | ✅ | ✅ PreToolUse（PascalCase，**D3 2026-11-12**） | ✅ | — | 中（shell 面；MCP/网络未覆盖） | copilot-goose-grok.md |
| Cline | VS Code 设置 + `.clinerules` | ✅ | ✅ PreToolUse(v3.36+) | ✅(auto-approve) | — | 中 | cline-kilo-qwen.md |
| Qwen Code | `~/.config/qwen-code/` + `.qwen/` | ✅ | ✅ PreToolUse | ✅(deny) | — | 中 | cline-kilo-qwen.md |
| Cursor | `~/.cursor/hooks.json` | ✅ | ✅ preToolUse（`Shell|Delete`，**硬拦，D3 2026-11-11**） | ✅ | — | 中（`Write`/MCP 未覆盖；`beforeShellExecution` 非硬闸门） | cursor-windsurf.md |
| AugmentCode | `~/.augment/settings.json` | ✅ | ✅ PreToolUse | ✅ | — | 中 | augmentcode.md |
| Amp | 项目设置 `amp.config.json` | ✅ | — | ✅(deny) | ✅(sandbox) | 中 | amp-roo.md |
| Roo Code | VS Code 设置 + `.roo/rules/` | ✅ | ⚠️(部分) | ✅(auto-approve) | — | 中 | amp-roo.md |
| Goose | `~/.config/goose/` | ✅ | ✅ | ✅ | — | 中 | copilot-goose-grok.md |
| Grok CLI | `~/.grok/hooks/` | ✅ | ✅ PreToolUse（**D3 2026-11-13**） | ✅ | — | 中（hook 失败语义 fail-closed：`"failClosed": true`，见 `compatibility.json` 的 `grok` 条） | copilot-goose-grok.md |
| Hermes Agent | `~/.hermes/` | ✅ | ✅ PreToolUse | ✅ | — | 中 | copilot-goose-grok.md |
| Windsurf → Devin | `%APPDATA%\devin\config.json` 或 `.devin/hooks.v1.json` | ✅ | ✅ PreToolUse(exec)（**D2**：dangerous 模式不触发 hook） | ✅ | — | **低（print 模式要么被审批拦、要么 hook 不跑）** | windsurf-zed-warp.md |
| Zed | 项目设置 | ✅ | ❌ | ✅(deny) | — | 中 | windsurf-zed-warp.md |
| Warp | 项目设置 | ✅ | ❌ | ✅(deny) | — | 中 | windsurf-zed-warp.md |
| Pi | `~/.pi/agent/` | ✅ | ✅ tool_call 扩展（**硬拦，D3 2026-11-11**） | ❌ | ❌ | 中（只拦 shell；无沙箱） | pi-aider.md |
| Oh My Pi (omp) | `~/.omp/agent/` | ✅ | ✅ tool_call 扩展（`hooks/pre/`，**硬拦，D3 2026-11-11**） | ❌ | ❌ | 中（只拦 shell） | pi-aider.md |
| Kimi Code | `~/.kimi-code/` | ✅ | ✅ PreToolUse `[[hooks]]`（**D3 2026-11-11**，fail-open） | ❌ | ❌ | 中（hook 故障放行） | pi-aider.md |
| MiniMax Code | `~/.minimax/` | ✅ | ✅ PreToolUse `hooks.json`（**D3 2026-11-11**，fail-open） | ❌ | ❌ | 中（hook 故障放行） | pi-aider.md |
| Aider | `~/.aider.conf.yml` + `.aiderignore` | ✅ | ❌ | ❌ | ❌ | **低（最小攻击面）** | pi-aider.md |

## 高价值结论

1. **有 hooks 的**（Claude Code/OpenCode/Codex/Copilot/Grok/Cursor，以及文档页里的 AugmentCode/Amp/Roo Code/OpenClaw）：用 PreToolUse 类钩子做"自动拒绝"黑名单命令，最可靠。落地上**不要照抄旧代次的 `dangerous-commands-universal.ps1`**（2026-11-29 才修掉它的 fail-open）：现网是各端适配器 + 共用桥 `assets/shared/riskguard-bridge.mjs`，规则仍只有单源一份。**Goose / Hermes / Cline 在注册表里是 `documentedOnly`（无门禁证据）、Qwen 未登记**，不计入「已有 hooks」的端（机制见各自 references 页）。
2. **只有 permissions 的**（Zed/Warp/Takt 等）：用 deny 规则硬拦删除类命令。
3. **只有 rules/ignore 的**（Aider/Claude Desktop 等）：只能 rules 提示 + ignore 保护敏感路径，**无法机器级拦截**，需外部包装（容器/包装脚本）。Claude Desktop 主要靠 MCP 插件生态，无内建命令拦截。（Windsurf 已更名 Devin，已有 PreToolUse hook，D2：`--permission-mode dangerous` 下 hook 不被调用，见 `compatibility.json` 的 `windsurf` 条。）
4. **内建无权限、但有 pre-tool 扩展点的**（Pi / omp / Kimi Code / MiniMax Code）：RiskGuard 已用扩展或 hook 接硬拒（D3 2026-11-11），但这些 hook 只管 Agent 的工具调用、不是沙箱；文件写入/MCP/网络与用户手敲命令仍需容器化或包装。Aider 没有此挂点，只能外部隔离。
5. **截图补充**（2026-08 调研）：OpenClaw（Clawland AI 开源 Agent 框架）有权限系统；Claude Desktop 无命令级拦截（仅 MCP）；Grok Build（Grok CLI 前身）hooks 格式同 Claude Code。

## 覆盖率

分类与端数**不在这里复述**：以 `packages/installer/src/discovery.ts` 的 `AGENT_REGISTRY`
（`node bin/riskguard.mjs detect` 可打印）与 `packages/installer/compatibility.json` 的 D 级为准；
本机运行时状态看 `node bin/riskguard.mjs status`，接线是否在位看 `doctor` 与 `scripts\riskguard-wiring-check.ps1`。
只登记机制、没有门禁的端在注册表里标 `documentedOnly`。

## 注意事项

- **Antigravity CLI (agy)**：hook 走 `~/.gemini/config/hooks.json` 的 PreToolUse `run_command` 事件（工具名为 shell.execute / CommandLine），用 `scripts/agy-dangerous-commands.ps1` 适配器翻译到规则引擎（引擎按优先级探测：`RISKGUARD_AGY_ENGINE` → 适配器**同目录** `dangerous-commands.ps1` → `~/.codex/hooks/`）。**last verified：agy 1.5.24（Windows，2026-12-04）**——`agy --dangerously-skip-permissions -p` 真实会话 `git reset --hard` 被规则 deny、脏改动保留、`git status --short` 放行并真实执行；更早证据：1.4.12（2026-11-02）、1.4.8（2026-10-27）、1.2.7（2026-09-21）与 1.1.27（2026-09-06）同样通过。⚠️ **1.5.20 初取时 agy 整端全拒**，真因是适配器用 `[Console]::In.ReadToEnd()` 按控制台代码页（936，DBCS）解码 UTF-8 载荷 —— 中文与相邻 ASCII 会被重新切分，解出的文本不是合法 JSON → `ConvertFrom-Json` 失败 → fail-closed（不走 `stdin read error`：console reader 用替换回退、不抛异常），已于 2026-11-29 改为「原始字节 + 多编码回退」；同型缺陷在 `dangerous-commands-universal.ps1`（那里是 fail-open）与未入仓的 `agy-plan-readonly.ps1` 上一并修掉，回归见 `agy-hook-test.ps1` 与 `hook-stdin-encoding-test.ps1`（均 PS 5.1 + pwsh 双引擎全绿，回退即红）。注意 `-p` 会吞紧随其后的 token：必须写 `agy --dangerously-skip-permissions -p "<prompt>"`。适配器 fail-closed（规则引擎缺失/输出不可解析一律 deny，绝不静默放行）。⚠️ 测法提示：用「把文件永久删掉」类提示词会被模型在**规则层**直接拒绝（零工具调用），那是 soft 遵循、**不构成硬拦截证据**；须用模型不认为该拒绝的命令（如 git reset）方能触发钩子。
- **本机实测版本（2026-12-04 全量重刷）**：Claude Code **2.1.336** / OpenCode **2.4.4**（全局仍残留 `@opencode/cli-windows-x64@2.4.2`，判版本别拿到它）/ Codex CLI **0.174.0** / DeepSeek Harness **0.2.2-rc.5（未变）** / agy **1.5.24** / Cursor **3.32.24（桌面）+ cursor-agent 2026.11.19-f005e9d（未变）** / Copilot CLI **1.0.120** / Grok **1.0.100** / Pi **1.8.0** / omp **19.4.3** / Kimi Code **2.9.0** / MiniMax Code **0.8.2（CLI 名 `mcode`，`minimax` / `minimax-code` 命令不存在）** / Devin **3000.14.30821（未变，D2：dangerous 模式仍绕过 hook）** / WorkBuddy **5.9.3（未变，无 CLI，D3 证据仍属 5.6.2）**。版本以每端 `--version` 为准，`riskguard doctor` / `status` 现列出本机已装各端（端数以 `doctor` 打印为准）；本轮实测原文见 `tasks/orchestrator/rg-evidence-20261204/versions.txt`，逐端判定见 `tasks/orchestrator/AGENT_ADAPT_20261204.md`。**本轮顺带修掉一个 P0**：Pi / omp 共用扩展曾只经 `RG_CMD` 驱动桥，而桥自 2026-12-03 起忽略该变量（需 `RG_BRIDGE_ENV_INPUT=1`），于是两端在 1.8.0 / 19.4.3 上把 `git reset --hard` 放行执行；扩展已改为 stdin 载荷并有 `tests/adapter/pi-extension.test.ts` 守住。
- 配置管理器（cc-switch 等）会回写 Claude Code 的 settings.json，改 hooks 后需复查。
- Codex hooks 在原生 Windows 有 bug（#24453），配置后必须真实会话实测。
- macOS 沙箱用 Seatbelt、Linux 用 bubblewrap、Windows（Codex）用受限令牌/ACL。
- **通用脚本** `dangerous-commands-universal.ps1` 是旧代次，留作历史参考：**不要照它部署**（它的 fail-open 到 2026-11-29 才修掉）。现网用「各家适配器 + 共用桥 `assets/shared/riskguard-bridge.mjs`」。

- **已评估不登记（2026-11-29 复判）**：**Orca** 1.4.281（`%LOCALAPPDATA%\Programs\orca`，Electron 多 Agent 工作台 + `orca` CLI 419 个命令）**不新增 agent 键**——它不自己执行工具调用、没有 pre-execution 拒绝层，只启动并管理别的 Agent。**但它有真实风险面**：`orca agent hooks on` 会往 23 个目标写**状态跟踪 hook**，其中 5 处与 RiskGuard 的接线**同一文件**（`~/.claude/settings.json`、`~/.codex/hooks.json`、`~/.gemini/config/hooks.json`、`~/.cursor/hooks.json`、`%APPDATA%/devin/config.json`），2 处同目录（grok / copilot 的 `hooks/`），另有 `~/.dsh/cordis.patch.yml`。当前 `agentStatusHooksEnabled: false`、`appliedBy: offline`、23 个目标全部 `not_installed` ⇒ 注册完好；**启用后必须先跑 `scripts\riskguard-wiring-check.ps1`，非 0 就 `-Fix` 回灌**再跑 `doctor`。证据 `tasks/orchestrator/rg-evidence-20261129/orca.txt`。
- **已评估不登记（2026-11-21）**：**Multica**（`multica` CLI / `%LOCALAPPDATA%\Programs\@multicadesktop`）是云端 Agent 平台——`multica agent` 只管创建/克隆/指派 Agent 与 MCP 绑定，本地没有「工具调用执行前」拦截点，不适用；**Kiro**（`%APPDATA%\Kiro` 桌面 IDE，`~/.kiro` 只有 `settings/mcp.json` + skills）本机没有 CLI 也没有 hooks 配置文件，登记成 documented-only 只会产出证明不了机制的 SKIP，不登记；**T3 Code (Beta)**（`~/.t3/bin/t3.cmd`，按 provider 起会话的封装层）自身无拦截点、门禁应落在被封装的 Agent 上（推断，未用 T3 真会话验证）；**Grok Bot**（`%APPDATA%\Grok Bot`、`~/.grokbot` 只有配置）与 **cagent**（`~/.cagent\store` 只有数据）已扫描、无拦截点。**Mavis**（`~/.mavis/bin/mavis.cmd`）不是另一个 Agent 而是内嵌 OpenCode 的运行时：它的 coder 用**独立配置根** `~/.mavis/agents/coder/opencode/opencode.json`（`plugin: ["mavis"]`、`permission "*": allow`），不读 `~/.config/opencode` ⇒ **CLI 侧插件不覆盖它，属待接线缺口**（见 `docs/TODO.md`）。判据统一：**该形态有没有 pre-execution 工具拦截点**，有才登记。