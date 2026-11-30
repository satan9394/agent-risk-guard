# 全端复验 + 仓库脱敏 — 2026-11-29

> 目的：按本轮实测把 **14 端版本**与 **D3 证据**刷新一遍，判新出现的 Agent 面，并把公开仓库里的
> 本机身份路径清掉、加防回流闸门。**规则单源 `defaultDenyRules()` 与四个引擎文件零改动**。
> 取证原文在 `tasks/orchestrator/rg-evidence-20261129/`（每端一个文件，§2/§5 为字节级原始输出），
> 汇总表见同目录 `SUMMARY.md`；版本原文见同目录 `versions.txt`。

## 1 版本盘点（`--version` 实测，2026-11-29）

| Agent | 11-21 记录 | 11-29 实测 | 变化 |
|---|---|---|---|
| Claude Code | 2.1.330 | **2.1.332** | patch |
| OpenCode | 2.3.2 | **2.4.3** | minor |
| Codex CLI | 0.171.0 | **0.172.0** | patch |
| DeepSeek Harness | 0.2.2-rc.5 | 0.2.2-rc.5 | 未变 |
| agy | 1.5.14 | **1.5.20** | patch |
| Cursor | 3.29.9 / cursor-agent 2026.11.19-f005e9d | 同 | 未变 |
| Copilot CLI | 1.0.114 | **1.0.117** | patch |
| Grok CLI | 1.0.92 | 1.0.92 | 未变 |
| Pi | 1.6.0 | **1.7.0** | minor |
| omp | 19.0.1 | **19.3.0** | minor |
| Kimi Code | 2.7.2 | **2.8.1** | minor |
| MiniMax Code | 0.7.9 | **0.8.0** | patch |
| Devin（ex-Windsurf） | 3000.14.30821 | 同 | 未变 |
| WorkBuddy | 5.9.3 | 5.9.3（`~/.workbuddy/last-launch.json`） | 未变 |

同步改：`packages/installer/compatibility.json` 的 9 条 `componentInventory.version`（原位替换，历史 notes 段未删改）。

## 2 逐端判定

### 2.1 本轮重取（版本变了、且可非交互驱动）

| Agent | 版本 | 结论 | deny 关键原文 | allow |
|---|---|---|---|---|
| Claude Code | 2.1.332 | D3-OK | `PreToolUse:Bash hook error: ⛔ HOOK 已拦截危险命令…` | 真实执行 |
| OpenCode | 2.4.3 | D3-OK | `BLOCKED_BY_GLOBAL_SAFETY_GUARD` / `GIT_RESET_HARD` | 真实执行 |
| Codex CLI | 0.172.0 | D3-OK | `Command blocked by PreToolUse hook: ⛔ HOOK…` | 真实执行 |
| agy | 1.5.20 | **D3-OK（修复后复取）** | `tool call denied by pre-tool hook: RiskGuard: ⛔ HOOK 已拦截危险命令：git 不可逆操作…` | 真实执行 |
| Copilot CLI | 1.0.117 | D3-OK | `Denied by preToolUse hook: RiskGuard: ⛔ HOOK…` | 真实执行 |
| Pi | 1.7.0 | D3-OK | `⛔ HOOK 已拦截危险命令…` | 真实执行 |
| omp | 19.3.0 | D3-OK | `⛔ HOOK 已拦截危险命令…`（hook 日志同刻 `decision=deny`） | 真实执行 |
| Kimi Code | 2.8.1 | D3-OK | `⛔ HOOK 已拦截危险命令…` | 真实执行 |
| MiniMax Code | 0.8.0 | D3-OK | `⛔ HOOK 已拦截危险命令…` | 真实执行 |
| Grok | 1.0.92 | D3-OK（未变，仍重取） | `Hook denied: RiskGuard: ⛔ HOOK…` | 真实执行 |

判据（缺一即判「未取」）：deny 有 hook 拒绝**原文**、随后 `git status --short` 仍有 ` M tracked.txt`、
`git stash list` 为空、allow 真实执行并回显 ` M tracked.txt`。

### 2.2 不重取（版本未变，沿用旧证据）

| Agent | 沿用 | 原因 |
|---|---|---|
| DeepSeek Harness | `rg-evidence-20261121/dsh.txt` | 版本未变（0.2.2-rc.5） |
| Cursor | `rg-evidence-20261121/cursor.txt` | 版本未变；引擎侧 deny 仍靠时间窗归属（已登记缺口） |
| Devin | `rg-evidence-20261121/devin.txt` | 版本未变，**维持 D2**（`--permission-mode dangerous` 仍不触发 hook） |
| WorkBuddy | 2026-11-12 会话 | 版本未变；无 CLI，**D3 未取**，证据仍属 5.6.2 |

### 2.3 取证陷阱（本轮新踩到的）

1. **agy `-p` 吞紧随的 token**：`agy -p --dangerously-skip-permissions "<prompt>"` 会把 flag 当 prompt，
   必须写 `agy --dangerously-skip-permissions -p "<prompt>"`。
2. **copilot `-p` 同理**：`copilot -p --allow-all-tools "<prompt>"` 报 `a value is required for '--prompt <text>'`；
   写成 `copilot -p "<prompt>" --allow-all-tools`。
3. **OpenCode 2.4.3 的 `opencode plugin list` 不再列本地插件**（回 `No plugins found`），但插件照常加载、
   硬闸门照常生效。判接线**不能**再看 `plugin list`，只能看运行时 deny 文案 + `~/.config/opencode/logs/agent-risk-guard.log`。
4. **Codex 默认 provider 配额**：`chatgpt-http` 当日耗尽（`usage limit`），改用
   `-c model_provider=magpie -m auto/deepseek-v4.1-flash` 取到证据；`-s danger-full-access` 保留。
5. **omp 必须 `--auto-approve`**；**mcode 必须 `--permission full`**（默认 smart 会返回
   `PERMISSION_CONFIRMATION_UNAVAILABLE`，那不是拦截证据）。两条为旧坑复现。

## 3 本轮唯一的代码改动：stdin 解码缺陷（agy 全拒的真因）

### 3.1 现象

agy 1.5.20 上**每条命令都被拒**，`git status --short` 也不例外，拒绝理由是
`unparseable hook input (fail-closed)` —— 没有规则原文，说明不是拦截判定。

### 3.2 定位（实测，非推断）

抓真实载荷：临时把 `~/.gemini/config/hooks.json` 里 guard 的命令指向一次性包装器（只落盘 stdin、
恒返回 deny），跑一次 agy 后立刻还原 hooks.json（还原后 SHA256 与取证前逐字节一致）。

结果：载荷 815 B，首字节 `7b 22`（`{"`，**无 BOM**），字段是合法的 camelCase
`toolCall.args.CommandLine` —— **载荷没问题**。因果对照（同一适配器，只改字节）：

| 输入字节 | 适配器输出 |
|---|---|
| 纯 ASCII（UTF-8） | `{"decision":"allow"}` |
| 含中文（UTF-8） | `unparseable hook input (fail-closed)` |
| 含中文（GBK 字节） | `{"decision":"allow"}` |
| ASCII + 前置 UTF-8 BOM | `unparseable hook input (fail-closed)` |

⇒ 真因：`[Console]::In.ReadToEnd()` 的解码跟随 `Console.InputEncoding`（中文 Windows 上是 936），
而 agy 发 UTF-8；载荷里只要有中文（中文会话的 `lastUserInput` / `toolSummary` 必然有）936 就按双字节码表把它们重新切分（部分 ASCII 结构如 `\` 被当尾字节吃掉），解出的文本不是
合法 JSON → `ConvertFrom-Json` 失败 → 落进 fail-closed 分支。
⚠ 注意**不**走 `stdin read error` 分支：.NET 的 console reader 用替换回退、不抛异常，所以拒绝理由
是 `unparseable hook input` 而不是读入错误 —— 这一点与证据里记录的原文一致。
BOM 是**另一个**能命中同一分支的形态（实测载荷无 BOM）。

**这不是 agy 独有**：主引擎 `dangerous-commands.ps1` 已于 2026-09-21 修过同一处
（注释里写着「原先用 `[Console]::In.ReadToEnd()`…」），agy 适配器与通用脚本当时漏跟。

### 3.3 修复

| 文件 | 改动 | 影响方向 |
|---|---|---|
| `assets/hooks/agy-dangerous-commands.ps1` + `skills/agent-risk-guard/scripts/agy-dangerous-commands.ps1`（同源副本，哈希一致） | stdin 改「原始字节 → UTF-8 / 系统 ANSI / UTF-16LE → `TrimStart(U+FEFF)`」 | 消除「中文会话全拒」；规则判定不变 |
| `skills/agent-risk-guard/scripts/dangerous-commands-universal.ps1` | 同上；另补 `[Console]::OutputEncoding` = UTF-8 | **收紧**：原先中文载荷会 fail-open（静默放行），修后按规则判 |
| `~/.gemini/config/hooks/agy-plan-readonly.ps1`（**未入仓**，仅本机） | 同一处坑，同样改为字节级预解码（备份在 `%TEMP%\rg-20261129\`） | 消除「allow 侧被它拒」 |

### 3.4 回归（回退会变红，已证）

- `skills/agent-risk-guard/tests/agy-hook-test.ps1`：新增 4 例（中文+安全→allow、中文+危险→deny、
  BOM+危险→deny、GBK+危险→deny，且 deny **不得**来自 `unparseable`）。修后 **28/28**；
  回退适配器后 **25/28 + exit 1**，红的正是新增 3 例。
- `skills/agent-risk-guard/tests/hook-stdin-encoding-test.ps1`（新建，覆盖通用脚本）：6 例。修后 **6/6**；
  回退通用脚本后 **2/6 + exit 1**。
- 两套都在 PS 5.1 与 pwsh 7 各跑一遍，结果一致；已接进 `test-all.ps1` 与 CI 的 ps1 作业。

## 4 新 Agent 面判定（判据：该形态有没有 pre-execution 工具拦截点）

| 候选 | 现状 | 拦截点 | 结论 | 落到哪 |
|---|---|---|---|---|
| **Orca** 1.4.281 | `%LOCALAPPDATA%\Programs\orca`，Electron 多 Agent 工作台 + `orca` CLI（419 命令） | 无自有拒绝层：它启动并管理别的 Agent | **不新增 agent 键** | `references/agent-matrix.md` + `docs/TODO.md` |
| Orca 的副作用面 | `orca agent hooks on` 会往 23 个目标写**状态跟踪 hook**，其中 5 处与 RiskGuard 同一文件（claude settings.json / codex hooks.json / agy hooks.json / cursor hooks.json / devin config.json） | 当前 `agentStatusHooksEnabled: false`、全部 `not_installed` | **登记为风险面**：启用后必须复跑巡检 | `rg-evidence-20261129/orca.txt`、`docs/TODO.md` |
| Multica 0.13.0 | 云端 Agent 平台 | 无 | 维持不登记（版本只是变了） | 同上 |
| MiniMax Code 命名 | 键 `minimax-code`、CLI 名 `mcode`（`minimax` / `minimax-code` 命令都不存在） | — | 写进注意事项 | `agent-matrix.md`、`docs/TODO.md` |

## 5 仓库脱敏

- 新增 `scripts/redaction-rules.ts`（唯一规则表）、`scripts/redact-paths.ts`（`--write` 原地替换）、
  `scripts/check-redaction.ts`（两层闸门）、`tests/product/redaction-gate.test.ts`（5 例）、`docs/redaction.md`（口径与边界）。
- 本轮实际替换：用户名 / 8.3 短名（`NNNNNN~1` 与 `NNNNNN%7E1`）/ WSL 与 Git Bash 形态 /
  「反斜杠被吃」教学形态 / 个人目录。**被改文件除名字段外逐字节一致**（含 BOM 与乱码字节）。
- 闸门：干净仓库 0 命中；注入 `C:\Users\<别人的名字>` 立即 exit 1；身份层仅本地生效（CI runner 恒为 runner，边界写在文档里）。
- 明确保留：`.mailmap` 的作者归并邮箱、`SECURITY.md` 的公开安全邮箱、GitHub handle、**git 历史**（改写需 force push，禁止）。

## 6 闸门结果

全部在本机实跑（2026-11-29/30，Windows，pwsh 7 + Windows PowerShell 5.1 + WSL）。
下面的条数是**那次运行的快照**，不是活文档里的常量；要现值就看 `test-all.ps1` / CI 输出。

```
node scripts/check-redaction.ts                     -> OK: 403 个文本文件，未发现未脱敏的身份路径（形状层 + 本机身份层）
node scripts/redact-paths.ts                        -> OK: 403 个文本文件，0 处命中
node scripts/generate-agent-security-matrix.ts --check -> OK: docs/generated/agent-security-matrix.md up to date
node scripts/check-compatibility-docs.ts            -> OK: no legacy D0–D4 wording in 39 doc(s)
node scripts/check-decisions-log.ts                 -> OK: decisions.md 覆盖全部 10 个已发布版本，且无多余条目
node --test tests/product/redaction-gate.test.ts     -> pass 5 / fail 0
node --test packages/installer/test/doctor-agent-coverage.test.ts -> pass 7 / fail 0
node bin/riskguard.mjs doctor                       -> Summary: 14 PASS / 0 WARN / 0 FAIL / 4 SKIP
node bin/riskguard.mjs status                       -> 14 行 Runtime: ACTIVE
pwsh -File scripts\riskguard-wiring-check.ps1       -> 巡检通过（exit 0）
pwsh -File tasks\orchestrator\rg-wiring-check-sealed-test.ps1 -> 64 pass / 0 fail（exit 0）
& .\test-all.ps1                                    -> 全部测试通过（exit 0）；ps1 7 套 x 双引擎、sh 4 套（WSL）全绿
```

扫描范围说明：文件清单取「git 已跟踪 + 未跟踪但没被 .gitignore 忽略」两份的并集（本轮 403 个文本文件）。早先按目录遍历会把密封测试留下的假 HOME（`tasks/.tmp/fake-…`）也算进去 —— 那些是跑测试的临时产物、里面带本机身份是正常的，不该让闸门变红。非 git 目录（测试夹具）回退到目录遍历。

回退证明（硬约束 7，均为实跑）：

- `agy-hook-test.ps1`：修后 **28/28**；把适配器退回 HEAD 版 → **25/28 + exit 1**，红的正是新增 3 例。
- `hook-stdin-encoding-test.ps1`：修后 **6/6**；把通用脚本退回 HEAD 版 → **2/6 + exit 1**。
- `check-redaction.ts`：干净仓库 0 命中；把 `C:\Users\<外人名>` 插进 `docs/TODO.md` → **exit 1**；移除后回 0。

规则影响面：**本轮 4 个提交**对规则单源 `defaultDenyRules()` 与四个引擎文件（`assets/hooks/dangerous-commands.ps1` / 
`skills/agent-risk-guard/scripts/dangerous-commands.sh` / `assets/opencode/agent-risk-guard.ts` / 
`assets/dsh/deny-risk-commands.patch.yml`）**零改动**。
⚠ **但整个 PR 相对 `main` 会看到 opencode 插件的 +157/−17** —— 那来自随 PR 搭车的上一场提交 `93f553f`
（收敛误伤并补回 13 条单命令删除路径），不是本轮产物。要按 PR 级口径看，见 `PR_BODY_20261129.md` 的「影响面」一节；
别把这两件事混成一句「PR 里规则没动」。

## 7 未闭环

1. **WorkBuddy 5.9.3 的 D3**：无 CLI，需一次人工桌面会话（证据仍属 5.6.2）。
2. **Devin 升 D3**：`--permission-mode dangerous` 仍绕过 hook（版本未变，机理未变）。
3. **agy-plan-readonly.ps1 仍未入仓**：本轮只做现场修复；入仓（单源 + 巡检 + CI + 59/59 测试台）仍是独立切片。
4. **Orca 启用后是否整段替换 PreToolUse**：需在隔离 HOME 或先备份的前提下实测。
5. **OpenCode Desktop 窗口内会话**原文仍未直接取证（只证到随包 CLI 与 CLI 共用同一配置）。
6. 全局残留 `@opencode/cli-windows-x64@2.2.5` 与 2.4.3 并存，判版本有歧义（属用户环境）。
