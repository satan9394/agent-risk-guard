# 不参与回归的脚本（`@no-ci` 清单）

> 有些脚本**故意不进 CI、也不进 `test-all.ps1`**：要么需要真机多端、要么依赖仓库外的工具、要么本身就是一次性证据。
> 它们此前没有任何标注，于是 `scripts/check-agent-coverage.ts` 这类「该有入口却没有」的脚本很容易被同一片绿色掩盖
> （2026-12-10 由密封测试 `T9e` 腐烂 6 天反推出来，清点报告见
> [`../tasks/orchestrator/GATE_CHAIN_AUDIT_20261210.md`](../tasks/orchestrator/GATE_CHAIN_AUDIT_20261210.md)）。
>
> **约定**：本表里的文件头第一行带 `@no-ci` 注释。新增「只给人工跑」的脚本时，在这里加一行、并在文件头加同一行标记；
> 反过来，**表里没有的脚本必须有一个入口跑它**（CI / `test-all.ps1` / 计划任务 / 巡检）。

| 文件 | 性质 | 为什么不进自动化 | 怎么用 |
|---|---|---|---|
| `scripts/agent-canary.mjs` | 12 端真机探针驱动 | 依赖本机已安装的 12 个 AI CLI 与它们的额度；每轮结果要落 `tasks/orchestrator/canary-<date>/` 供人判读 | `node scripts/agent-canary.mjs`（见 [`AGENT-CANARY.md`](AGENT-CANARY.md)） |
| `scripts/oracle-diff.mjs` | 开发期三引擎差分 | 依赖两个**固定版本**的外部工具（cc-safety-net 2.9.1 / dcg 0.17.2），CI 不装 | `node scripts/oracle-diff.mjs --out …`（见 [`WORKFLOW-ORACLE-DIFF.md`](WORKFLOW-ORACLE-DIFF.md)） |
| `scripts/redos-probe.mjs` | CodeQL `js/polynomial-redos` 告警的实测证伪 | 一次性证据工具，跑一次就够；进 CI 只会重复证明同一件事 | `node scripts/redos-probe.mjs` |
| `scripts/riskguard-heartbeat.ps1` | 运维诊断：hook 日志新鲜度 | 判据取决于「本机多久没被拦截过」，没有跨机器通用阈值；输出 `[STALE]` 时 exit 1 | `pwsh -File scripts/riskguard-heartbeat.ps1 [-MaxAgeHours 24] [-Json]` |
| `scripts/check-delete-rights.ps1` | 运维诊断：只读报告 ACL 是否显式 Deny Delete | 只读检查、无断言性质；配方见 [`CAPABILITY-BOUNDARY.md`](CAPABILITY-BOUNDARY.md) | `pwsh -File scripts/check-delete-rights.ps1 [-Paths …]` |
| `skills/agent-risk-guard/sync-prod.ps1` | skill 侧部署薄封装 | 部署动作需要真机 home，CI 里没有目标可写 | `pwsh -File skills/agent-risk-guard/sync-prod.ps1 [-Fix]` |

## 这些「不进回归」的东西靠什么兜

- 部署正确性：`scripts/riskguard-wiring-check.ps1`（每 5 分钟计划任务 + 手动跑），以及它的密封测试
  `tasks/orchestrator/rg-wiring-check-sealed-test.ps1`（T1–T12，已进 CI 与 `test-all.ps1`）。
- 判定正确性：`skills/agent-risk-guard/tests/` 的 ps1 七套 × 双引擎、sh 四套（CI 与 `test-all.ps1` 都跑）。
- 探针类结论：结论本身写在 `docs/` 与 `tasks/orchestrator/`，文件只是**可复现的入口**——
  换机器复现不了不代表结论失效，但换机器跑一次发现结论变了，要以重跑结果为准。

## 自查（新增脚本时）

```powershell
# 1) 这个脚本有没有入口？—— 在链路文本里搜它的文件名 / 无扩展名
git grep -n -F '<文件名>' -- .github/workflows test-all.ps1 package.json scripts
# 2) 没有入口，就二选一：接进某条链；或在上表加一行并在文件头加 @no-ci
```
