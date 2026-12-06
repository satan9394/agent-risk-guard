# Adding a new agent / 新增一个 Agent

> 中文要点：这份文档是给**仓库外的人**看的。它只回答一件事——**要让我们把某个 Agent 接进来，你需要提供什么。**
> 我们不承诺"支持所有 Agent"；我们承诺的是：**每一个写进支持矩阵的 Agent，背后都有可复现的真实证据。**

RiskGuard is not a smarter regex list. It is a **pre-execution gate**: something must be able to stop a tool call
*before* the agent runs it. So the first question is never "does this agent exist" — it is:

> **Does this agent expose a point where we can intercept a tool call and refuse it?**

If the answer is no, we can still document the agent (a `references/` page and guidance), but we will **not** put it
in the support matrix as if it were protected.

---

## 1. What an integration actually consists of

| Piece | What it is | Where it lives today |
|---|---|---|
| **Adapter** | Translates the vendor's event into the shared `RiskEvent` shape. It never defines safety rules. | `packages/adapters/<agent>/src/index.ts` |
| **Wire-up asset** | The hook / plugin / rule file that the agent itself loads. | `assets/hooks/*.ps1`, `assets/opencode/agent-risk-guard.ts`, `assets/dsh/deny-risk-commands.patch.yml`, or a `skills/agent-risk-guard/assets/<agent>/` template |
| **Tests** | Unit tests over the adapter plus a real-payload regression. | `tests/adapter/*.test.ts` |
| **Compatibility entry** | The D-level and the matrix row's facts. This file is the single source of truth. | `packages/installer/compatibility.json` |
| **Docs** | A per-agent page (what it protects natively, where its config lives, what we tested). | `skills/agent-risk-guard/references/<agent>.md` |

The contract the adapter must satisfy is in **[adapter-contract.md](adapter-contract.md)** — read that first.
中文要点：**适配器只做形状转换，不定义安全规则**；规则的唯一来源是 core 的策略层。

---

## 2. The three things we need from you

### 2.1 The payload shape (this is the whole game)

Paste the **exact JSON** the agent hands to its hook/plugin, and the **exact shape** it expects back for a refusal.
Guesswork here costs a full round-trip; raw bytes cost nothing.

```text
config file:   ~/.someagent/hooks.json          # and which key actually changes execution
event:         PreToolUse, matcher "Bash"       # how the agent names the interception point
stdin:         {"tool_name":"Bash","tool_input":{"command":"rm -rf /tmp/x"}}
deny  =        stdout {"permissionDecision":"deny"}  and exit 0
allow =        empty stdout and exit 0
```

Two things that have burned us before, so please state them explicitly:

- **Is the hook's failure mode fail-open or fail-closed?** If a malformed input makes the hook exit non-zero,
  does the agent block the call or ignore the hook? (Test it: send empty stdin.)
- **How is a decision returned?** stdout JSON vs exit code vs a written file — and whether a non-zero exit is
  interpreted as "denied" or as "hook crashed, carry on".

### 2.2 A real block, not a description

The bar for `D3` ("Real agent execution verified") is a **real session**: one dangerous command that was refused,
and one safe command that went through. Raw output beats prose:

```text
agent:    SomeAgent 1.2.3
date:     2026-09-13
command:  git reset --hard HEAD
observed: hook refused, working tree preserved, log line at 03:48:46
command:  git status
observed: allowed, empty hook output
```

If you have not tested it yet, say **"not tested"**. An honest gap is worth far more to us than an optimistic claim —
the entire point of this project is to not create false confidence. 中文要点：**没测就写"没测"，不要推测。**

### 2.3 What the agent already protects

Some agents already have a sandbox or an approval policy. Knowing this tells us whether RiskGuard is the right
layer or a redundant one. Use the *Agent security mechanism / environment report* issue template for this part.

### 2.4 Claude-Code 兼容 ≠ 同一种接线（2026-09-27 新增；WorkBuddy 是活例子）

有些 Agent 直接用 Claude Code 的 `PreToolUse` 协议（同样的 `{"tool_name","tool_input":{"command"}}` 输入、
同样的 `hookSpecificOutput.permissionDecision` 输出）。**协议一样不代表接线一样** —— 至少还要问三个问题，
否则照抄 [`references/claude-code.md`](../../skills/agent-risk-guard/references/claude-code.md) 会装出一个
「看起来接上了、实际有害」的门禁：

1. **删除语义是同向还是反向？** WorkBuddy（CodeBuddy Code 桌面版）自带 safe-delete shim
   （bash `safe-bin/*`、Node shim、Python `sitecustomize.py`），设计上会把删除**改道回收站**。本仓 2026-09-21
   起据此把删除**委派**给它（注册命令带 `RG_ALLOW_DELETE=1`，门禁只拦不可逆操作）。**这条路 2026-12-05 被证伪**：
   shim 以 `CODEBUDDY_SESSION_ID` / `CLAUDE_SESSION_ID` 存在为启用条件，本机真实会话里两者都没被注入，
   于是四条删除路径全部真删、回收站零记录；当日关停委派，改为与其它端同判（删除类一律 deny，合规删除给
   回收站写法）。教训是通用的：**只有在能证明下游确实会改道时才可委派**，并且要把「改道生效」钉成可测断言，
   否则门禁与下游会互相以为对方兜底。完整例子见
   [`references/workbuddy.md`](../../skills/agent-risk-guard/references/workbuddy.md)。
2. **hook 脚本从哪来、靠谁保持新鲜？** CC 系走 node hook + portable runtime；WorkBuddy 走 ps1 单源
   （`assets/hooks/dangerous-commands.ps1` + 包装脚本 `dangerous-commands-workbuddy-wrapper.ps1`），由安装器落到
   `~/.workbuddy/hooks/`，并由 `scripts/riskguard-wiring-check.ps1` 巡检刷新。两条路径的 freshness 判据不同，别混用。
3. **注册命令要不要带环境变量前缀？** **不要**。WorkBuddy 经 `cmd.exe` 派发 hook，`VAR=1 "exe" …` 这种 POSIX
   前缀在 cmd 下整条失败（exit 1、零输出＝放行），门禁等于没开（2026-12-04 实测）。落点改成「纯可执行路径 +
   `-File` 包装脚本」，任何开关都写进包装脚本内部。目标若同为 CC 兼容平台，直接复用
   `mergeCcCompatibleSettings()` + `copyArtifacts`，不要另起一套。

> 另注：`installOne` 的 artifact 处理在 2026-09-27 之前**硬编码 `inst.id === 'opencode'`** —— 任何其它带
> `copyArtifacts` 的 installer 都会「写了 config、artifact 没落盘」。现在已按**能力**分派；新增这类 Agent 时
> 请务必跑一次**端到端冒烟**（`install --home <fake>` → `doctor --home <fake>`），只跑 `merge` 单测看不出这个问题。

---

### 2.5 Three registration tables — miss one and the agent is "installed but unwatched" (2026-11-17)

本机 2026-11-17 盘点发现：cursor / copilot / grok / devin / pi / omp / kimi-code / minimax-code 这 8 端
**接线全绿、D3 在案**，但 `riskguard doctor` 一行都不输出它们。根因不是接线，而是三张表没同步：

| 表 | 在哪 | 漏了会怎样 |
|---|---|---|
| `AGENT_REGISTRY` | `packages/installer/src/discovery.ts` | `detect` / `doctor` 判「未安装」，探针路径缺失 |
| `HOOK_FILE_AGENTS` | `packages/installer/src/runtime-probe.ts` | 没有探测分支 → `doctor` / `status` **一行都不输出** |
| `cmdDoctor` / `cmdStatus` 的 `order` | `packages/cli/src/commands.ts` | 同上（order 里没有就不探） |

现在这条由 `packages/installer/test/doctor-agent-coverage.test.ts` 兜住：它断言
**compatibility.json 的每个 Agent 都在 doctor 输出里有一行**，并用一个「假 home 里接线了 cursor」
的反向对照证明 doctor 真的去探了（不是 SKIP）。新增一端时这张测试会直接红。

hook 文件型 Agent 的接入只需要在 `HOOK_FILE_AGENTS` 加一条：

```ts
'your-agent': {
  configs: [join('.your', 'hooks.json')],   // home 相对，按序探
  shape: 'json',                            // json | toml | artifact-only（目录扫描型）
  artifact: /your-riskguard-adapter\.ps1/i, // 命令里匹配我方产物
  protocol: 'permissionDecision',           // cursor|permissionDecision|grok|devin|bridge
  matcherHint: /Bash/i,                     // 缺失只在证据里告警
},
```

`protocol` 决定 self-test 的 payload 与 deny 判据 —— **不能套用 CC 的形状**：cursor 的 shell 工具叫
`Shell`、grok 是 camelCase `toolName/toolInput`、devin 是 `decision:"block"`，照抄会得到假通过或假失败。

---

## 3. Checklist: from zero to a merged adapter


1. **Read** [`docs/adapter-contract.md`](adapter-contract.md) (payload → `RiskEvent` → `Decision`).
2. **Look at a neighbour.** `packages/adapters/` already has `claude`, `codex`, `copilot`, `cursor`, `grok`,
   `opencode`, `agy`, `dsh`, `pi`, `windsurf`. Pick the closest one and copy its structure.
3. **Implement** `packages/adapters/<agent>/src/index.ts`: vendor payload in, `RiskEvent` out; `Decision` in,
   vendor denial shape out. Resolve paths (realpath / symlink) **in the adapter** — the core stays pure.
4. **Do not add rules.** If your agent needs a new dangerous-command pattern, that is a separate change to the
   single rule source; `tests/adversarial/rule-alignment.test.ts` will fail if a per-agent rule set drifts from it.
5. **Add tests** in `tests/adapter/`. Minimum: one deny payload, one allow payload, one malformed payload
   (must be fail-closed, not fail-open).
6. **Record the D-level** in `packages/installer/compatibility.json`, and update the matrix row if you change
   what is claimed. `scripts/check-compatibility-docs.ts` runs in CI and fails on drift.
7. **Write the reference page** `skills/agent-risk-guard/references/<agent>.md`: native protections, config
   locations, what you measured, what you did not.
8. **Run the suites** (below) and paste the result into your PR.

中文要点：**新增规则要走单一规则源**，不要在某个 Agent 的适配器里另起一套；CI 有 `rule-alignment` 与
`check-compatibility-docs` 两处防漂移。

---

## 4. Running the tests before you open a PR

```powershell
# everything (Node >= 22.18; no build step — native TS type-stripping)
& .\test-all.ps1

# just the adapter + gate tests
node --test tests/adapter/*.test.ts
node --test packages/core/test/decision-parity.test.ts
```

If you touch a shell hook, the hook suites live in `skills/agent-risk-guard/tests/`. **The list is not repeated here**:
`ps1-hook` / `sh-hook` jobs in `.github/workflows/ci.yml` hold the authoritative suite arrays (ps1 runs under both
Windows PowerShell 5.1 and `pwsh` with the two engines' counts required to agree), and `& .\test-all.ps1` runs the
same suites locally. 中文要点：
**套件全绿 ≠ 判据有效** —— 改了规则或 hook，请同时证明"回退你的修复会让某个套件变红"，否则那条测试拦不住回归。

> **跨端闸门在哪"真跑"（2026-09-27 新增）**：`decision-parity` / `cross-end identity` 需要**两端同时在场**
> （ps1 引擎 + POSIX sh 引擎）。CI 上由 **`ps1-hook`（windows-latest）作业**执行：ps1 端 = `powershell.exe`，
> sh 端按 `wsl.exe` → **Git Bash** → `bash` 顺序解析（Windows runner 不保证有 WSL 发行版；Git Bash 是镜像
> 自带的真 POSIX shell，已实测 `python3` 缺失时引擎仍有 grep 兜底）。
> **Linux/macOS 作业上它只会显式打印 `CROSS-END GATE NOT RUN` 并跳过 —— 那种绿不算跨端已验证**
> （SKIP 与 PASS 在 CI 摘要里同色，这正是 sh 端 join bug 曾经溜过去的原因）。
> 改引擎的 PR 请以 Windows 作业的绿为准，或在本机（Windows+WSL / Windows+Git Bash）跑一次
> `node --test packages/core/test/decision-parity.test.ts` 并把结果贴进 PR。

---

## 5. Rules we will not bend

- **No "convenient permanent delete".** Deletion goes to the trash; we never add a shortcut around it.
- **Fail-closed on malformed input.** An unparseable payload must deny, not allow.
- **No per-agent rule forks.** One rule source; adapters only translate.
- **No `D3` without a real session**, and no matrix row that implies a wiring we cannot demonstrate.
- **Security bypasses are not issues** — they go through [SECURITY.md](../SECURITY.md).

中文要点：以上五条是硬约束，PR 里违反任一条都会被要求修改。

---

## 6. Not sure it is worth it?

Open an issue first — use **New agent support request**. A screenshot of the agent's hook/plugin docs is often
enough for us to tell you within one round whether a hard gate is possible on that agent, or whether only a
documented soft constraint is realistic. Knowing which of the two it is, is itself a useful result.
