# 会话交接 — 2026-12-03（agent-risk-guard：本地 Agent 适配审计 + 六条 P0 收口）

> 下一场会话的接入口。规则不变（见 `AGENTS.md`），本文不重复那条。
> 取值一律以现场为准：HEAD / 闸门读数 / 版本号现查。

## 1 这一场做了什么

### 1.1 A 段：审计与三轮对抗（只读）

按新立的工作流 `tasks/orchestrator/LOCAL_AGENT_ADAPT_WORKFLOW_20261203.md` 走完 L0–L3：

- **L0 基线**：HEAD `565969c`（本轮提交前）、工作区干净、四道文档闸门全绿、`doctor` 14 PASS / 0 FAIL、`status` 14 行 ACTIVE。
- **L1 测绘**：18 端注册表 × 本机实装 × 声明等级 × 故障语义（`rg-evidence-20261203/L1-inventory.md`）。
  发现 **11 端版本比 `compatibility.json` 记录的新**（4 天内漂移）。
- **L2 五轴**（`L2-axes.md`）：故障语义 / 工具面 / 规则一致性 / 文档单源 / 运维。
- **R1 绕过**（`EVALUATION_RESULT_LA1.md`）：桥的退出码契约 10 例 + 引擎异常四形态。
- **R2 真实会话**（`EVALUATION_RESULT_LA2.md`）：4 端 deny/allow + kimi 故障注入 A/B。
- **R3 一致性**（`EVALUATION_RESULT_LA3.md`）：镜像哈希 + 两个闸门的反向证伪。

报告：`tasks/orchestrator/LOCAL_AGENT_AUDIT_REPORT_20261203.md`（六条 P0 + 三条 P1 + 登记项）。

### 1.2 B 段：六条 P0 收口（用户确认"安全方向优先、S4 延后、P2 只登记"后执行）

| 片 | 改动 | 判据 |
|---|---|---|
| S1 | 共用桥 fail-closed（取消第三个退出码 / 工具名改"带 command 即执行器" / `RG_CMD` 需显式开关）+ cursor / copilot / devin 的空输出判据 + cursor 去白名单 | 桥 13/13，**退回 HEAD 版 7 条变红**；适配器 120/120 |
| S2 | `workbuddy.conditionalAvailability` 规范为对象数组 + `parseCompatibility()` 加载期形状断言 | 形状退回字符串数组 → 两个生成器都抛错 |
| S3 | `SKILL.md` 扫描表 / 下发表 / 机制矩阵与 18 端注册表对齐 | 扫描表 ↔ 注册表 18/18 双向无差 |
| 附 | 修主干既有红：`compatibility-v2.test.ts` 两条仍断言 grok fail-open 的用例 | 该套件 7/7 |

**规则单源 `defaultDenyRules()` 与四个引擎文件（ps1 / sh / opencode 插件 / dsh patch）零改动。**
补丁留档：`rg-evidence-20261203/S{1,2,3}-draft.patch`（现已在工作区应用）。

### 1.3 落地验证（本地提交，未推远程）

| 项 | 结果 |
|---|---|
| 全量 `test-all.ps1` | **exit 0，51 个套件全绿，0 FAILED**（`rg-evidence-20261203/S-test-all.txt`） |
| `doctor` | 14 PASS / 0 WARN / 0 FAIL / 4 SKIP |
| 巡检 `-Fix` 部署 | exit 0；只读复核 **53 项 `[OK]` / 0 项 `[!!]`**、exit 0 |
| 安装副本 ↔ 仓库单源 | 桥 / 引擎 / cursor 适配器 **哈希 SAME** |
| kimi 真机复验 | deny：`⛔ HOOK 已拦截危险命令…`、` M tracked.txt` 存活、stash 空；allow：`git status --short` 真实执行 |
| 四道文档闸门 + 脱敏 | 全 OK（434 文件 0 命中） |
| skill 分发 | `skills update agent-risk-guard` → `refreshed: true` |

## 2 未闭环（按优先级）

1. **版本刷新 + 10 端 D3 重取（本轮决定延后）**：`compatibility.json` 记录落后本机 10 端。
   硬约束 5 要求 D3 有真实会话，改版本必须逐端重取。已登记 `docs/TODO.md`。
2. **`check-compatibility-docs` 的名字比职责大（P2，只登记）**：改 enforcement 时 matrix 闸门变红而它仍绿。
3. **cursor 的 deny 文案可能退化为通用提示**（引擎中文 JSON 在 PS 5.1 下解不出）：安全性无损，独立切片。
4. **Git Bash 下 sh 引擎 10.4–11.6 s/次**（原登记 4–5 s 被低估）。
5. **Devin 维持 D2、WorkBuddy D3 未取**（无 CLI / 需人工桌面会话）。
6. **`agy-plan-readonly.ps1` 仍未入仓**（`docs/TODO.md` 已登记）。

## 3 现场核对清单

```powershell
cd E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard
git log --oneline -3 ; git status --short
node bin/riskguard.mjs doctor            # 期望 14 PASS / 0 FAIL / 4 SKIP
node bin/riskguard.mjs status
node scripts/generate-agent-security-matrix.ts --check
node scripts/generate-agent-risk-card.ts --check
node scripts/check-compatibility-docs.ts
node scripts/check-decisions-log.ts
node scripts/check-redaction.ts
node --test tests/adapter/*.test.ts       # 期望全绿
node --test tests/compatibility/compatibility-v2.test.ts  # 期望 7/7
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\riskguard-wiring-check.ps1   # 期望 exit 0
& .\test-all.ps1                          # 全量（decision-parity 在本机约 10 分钟）
```

改了 `skills/agent-risk-guard/**` 记得分发：

```powershell
& "$env:USERPROFILE\.skills-manager\bin\skills-manager-cli.exe" skills update agent-risk-guard
```

## 4 证据索引

| 证据 | 用途 |
|---|---|
| `LOCAL_AGENT_AUDIT_REPORT_20261203.md` | 六条 P0 / 三条 P1 / 登记项与建议改法 |
| `LOCAL_AGENT_ADAPT_WORKFLOW_20261203.md` | 可复用工作流（阶段 / 判据 / 证据规范 / 停止规则） |
| `EVALUATION_RESULT_LA1..LA3.md` | 三轮对抗的裁决与依据 |
| `rg-evidence-20261203/L0-baseline.txt` · `L1-inventory.md` · `L2-axes.md` | 基线 / 测绘 / 五轴 |
| `rg-evidence-20261203/R1-*.txt` · `R2-real-agents.txt` · `R3-falsify.txt` | 每轮原始输出 |
| `rg-evidence-20261203/S{1,2,3}-DRAFT.md` + `S*-draft.patch` | 三片补丁的说明与留档 |
| `rg-evidence-20261203/S-test-all.txt` | 本轮全量测试原始输出 |
