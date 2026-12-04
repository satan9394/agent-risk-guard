# S3 草稿（未落地）

> 状态：只在隔离副本 `tasks/.tmp/falsify` 里改过。补丁：`S3-draft.patch`（`skills/agent-risk-guard/SKILL.md`，+38/−23）。
> 这类文档改动**不涉及任何生产行为**，但会经 `skills-manager` 分发到各端 skill 目录，所以仍按切片走。

## 改了什么

1. **Step 1 扫描表换成本机真实 18 端**（原来 14 项，缺 agy/omp/kimi-code/minimax-code/workbuddy，
   `qwen` 则已不在注册表里）。表头写明"与 `discovery.ts` 的 `AGENT_REGISTRY` 一一对应"。
2. **Step 3 下发表纠正**：
   - Cursor 从"用 `dangerous-commands-universal.ps1`"改成专用适配器 + `~/.cursor/hooks.json`；
   - Copilot / Grok / Devin 同样改成各自适配器，并注明 universal 脚本是旧代次（2026-11-29 才修掉 fail-open）；
   - Pi 从"P3 无脚本、出隔离建议"改成"P1 共用桥"（它本来就有扩展且是 D3）；
   - 新增 Kimi Code / MiniMax Code / Pi / omp 四端共用桥的说明。
3. **机制速查矩阵补齐**：删掉"Windsurf = rules + ignore"，改成 Devin（适配器 + `~/.devin/hooks.v1.json`）；
   Cursor 改成 hook；补 Kimi / MiniMax / Pi·omp / WorkBuddy；末尾加一句"以注册表为准"。
4. **agy 行不再写死版本号**（原来停在 1.2.7），改为指向 `compatibility.json` 的 `verification`/`notes`。
5. 扫描路径里的 `~/.windsurf` 改为 `~/.devin`，并补 `~/.omp`。

## 验证

- 脚本比对：扫描表里的 18 个 id 与 `discovery.ts` 注册表 **18/18 一一对应**，两个方向都无差（无缺、无多）。
- `grep` 旧口径（`.windsurf` / `agy 1.2.7` / universal 当部署源）→ 仅剩"明确标注为旧代次、不要照它部署"的那处，
  以及 references 里的历史文件名（`cline-kilo-qwen.md` 是文件名，不改）。

## 落地时还要做的

1. `git apply S3-draft.patch`。
2. `& "$env:USERPROFILE\.skills-manager\bin\skills-manager-cli.exe" skills update agent-risk-guard`
   （改了 `skills/agent-risk-guard/**` 必须分发）。
3. `CHANGELOG.md [Unreleased]` 记一行；`docs/decisions.md` 也建议记（skill 是分发面）。
4. 若后续想防回归，可加一条"SKILL.md 扫描表 ↔ 注册表"的测试；本轮没加（避免为文档造闸门），
   如果要加，判据就是本文件 §验证 里那句脚本。
