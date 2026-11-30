# 会话交接 — 2026-11-29（agent-risk-guard：全端复验 + 脱敏 + agy P0 修复）

> 下一场会话的接入口。规则不变（见 `AGENTS.md`），本文不重复那条。
> 取值一律以现场为准：HEAD / PR 号看 `git log` / `gh pr list`。

## 1 这一场做了什么

### 1.1 版本盘点 + 10 端重取 D3

本机版本漂移 9 端：Claude Code **2.1.332** / OpenCode **2.4.3** / Codex **0.172.0** / agy **1.5.20** /
Copilot **1.0.117** / Pi **1.7.0** / omp **19.3.0** / Kimi **2.8.1** / MiniMax Code（`mcode`）**0.8.0**；
未变 5 端：DSH 0.2.2-rc.5 / cursor-agent 2026.11.19 / Grok 1.0.92 / Devin 3000.14.30821 / WorkBuddy 5.9.3。

重取 10 端 D3（deny 原文 + ` M tracked.txt` 存活 + `git stash list` 空 + allow 真实执行）全部通过；
**Devin 维持 D2**、**WorkBuddy D3 未取**（无 CLI）。
证据：`tasks/orchestrator/rg-evidence-20261129/`（每端一文件 + `SUMMARY.md` + `versions.txt`），
逐端判定与取证陷阱见 `tasks/orchestrator/AGENT_ADAPT_20261129.md`。

### 1.2 agy 1.5.20 的 P0：中文会话整端全拒（已修）

- 现象：连 `git status --short` 都被拒，理由 `unparseable hook input (fail-closed)`，无规则原文。
- 定位：抓真实载荷（815 B、**无 BOM**、合法 camelCase）排除协议变更；因果对照把真因锁在
  `[Console]::In.ReadToEnd()` 按控制台代码页（936）解码 UTF-8 载荷 → `DecoderFallbackException`。
  主引擎 2026-09-21 已修过同一处，三个脚本漏跟。
- 修复：`assets/hooks/agy-dangerous-commands.ps1`（+ skills 同源副本）、`dangerous-commands-universal.ps1`
  （**原先是 fail-open**，中文载荷下危险命令被静默放行）、未入仓的 `~/.gemini/config/hooks/agy-plan-readonly.ps1`
  （现场修复，备份在 `%TEMP%`）。三处统一「原始字节 → UTF-8 / 系统 ANSI / UTF-16LE → TrimStart(U+FEFF)」。
- 回归：`agy-hook-test.ps1` 28/28（回退 25/28 红）、新建 `hook-stdin-encoding-test.ps1` 6/6（回退 2/6 红），
  双引擎同结果并进 CI。

### 1.3 新 Agent 面

- **Orca 1.4.281 不新增 agent 键**（无自有执行前拦截层），但登记风险面：`orca agent hooks on` 会写 23 个目标，
  5 处与 RiskGuard 同一文件（claude / codex / agy / cursor / devin）。当前 `agentStatusHooksEnabled: false`、全 `not_installed`。
- Multica 0.13.0 维持不登记；`mcode` 命名歧义（键 `minimax-code`）进注意事项。

### 1.4 仓库脱敏

- 工具：`scripts/redaction-rules.ts` + `redact-paths.ts` + `check-redaction.ts` + `tests/product/redaction-gate.test.ts`
  + `docs/redaction.md`。
- 已替换：用户名 / 8.3 短名（`~1` 与 `%7E1`）/ Windows 正反斜杠 / Git Bash / WSL / 「反斜杠被吃」形态 / 个人目录。
  被改文件**除名字段外逐字节一致**（含 BOM 与乱码字节）。
- 闸门：形状层（CI 也跑）+ 本机身份层（仅本地）。`.mailmap` 邮箱、`SECURITY.md` 安全联系、GitHub handle、
  **git 历史**为明确保留项。

### 1.5 没改什么

规则单源 `defaultDenyRules()` 与四个引擎文件（ps1 / sh / opencode 插件 / dsh patch）**零改动**；
没有打 tag、没有发 Release。

## 2 未闭环

1. WorkBuddy 5.9.3 的 D3：需一次人工桌面会话（`git reset --hard HEAD`，期望 `⛔ HOOK 已拦截…` 且 ` M tracked.txt` 存活）。
2. Devin 升 D3：`--permission-mode dangerous` 仍不触发 hook（版本未变）。
3. `agy-plan-readonly.ps1` 仍未入仓：现场修复没进版本库，入仓时必须带上这次的内存补丁。
4. Orca 启用后是「合并」还是「整段替换 PreToolUse」：需隔离 HOME 或先备份再实测。
5. OpenCode Desktop **窗口内**会话原文仍未直接取证（只证到随包 CLI 与 CLI 共用同一配置）。
6. git 历史仍含脱敏前旧值（改写需 force push，禁止）；要彻底干净需新仓迁移。
7. 全局旧包 `@opencode/cli-windows-x64@2.2.5` 与 2.4.3 并存，判版本有歧义。

## 3 现场核对清单

```powershell
cd E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard

git log --oneline -5 ; git status --short
node bin/riskguard.mjs doctor                     # 期望 14 PASS / 0 WARN / 0 FAIL / 4 SKIP
node bin/riskguard.mjs status                     # 期望 14 行 ACTIVE
node scripts/check-redaction.ts                   # 期望 OK（0 命中）
node scripts/generate-agent-security-matrix.ts --check
node scripts/check-compatibility-docs.ts
node scripts/check-decisions-log.ts
node --test tests/product/redaction-gate.test.ts  # 期望 5/5
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\riskguard-wiring-check.ps1        # 期望 exit 0
pwsh -NoProfile -ExecutionPolicy Bypass -File tasks\orchestrator\rg-wiring-check-sealed-test.ps1  # 期望 64/64
& .\test-all.ps1                                  # 期望 exit 0（含新的 stdin 编码套件）
```

改过 `skills/agent-risk-guard/**` 时不要忘记分发：

```powershell
& "$env:USERPROFILE\.skills-manager\bin\skills-manager-cli.exe" skills update agent-risk-guard
```

## 4 证据索引

| 证据 | 用途 |
|---|---|
| `tasks/orchestrator/AGENT_ADAPT_20261129.md` | 本轮版本表、逐端判定、取证陷阱、P0 复盘、新面判定 |
| `tasks/orchestrator/rg-evidence-20261129/*.txt` | 每端 deny / allow 原始输出 + 存活记录；`agy.txt` 含「初取失败→定位→修复→复取」全过程 |
| `tasks/orchestrator/rg-evidence-20261129/orca.txt` | Orca 判定：23 个目标文件、5 处同文件碰撞、当前未启用 |
| `tasks/orchestrator/rg-evidence-20261129/versions.txt` | 14 端 + orca/multica 的 `--version` 原始输出 |
| `packages/installer/compatibility.json` | 版本与 D 级的唯一事实源 |
| `docs/redaction.md` | 脱敏口径、两层闸门与边界 |
