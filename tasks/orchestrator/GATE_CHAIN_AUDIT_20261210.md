# 闸门「存在但不在执行链上」清点（2026-12-10）

> 触发：同日发现密封测试 `T9e` 自 2026-12-04 起一直是红的，根因不是断言写错，而是**这整套件不在任何执行入口**
> （既不在 CI，也不在 `test-all.ps1`）。于是把「哪些脚本被谁跑」整体清一遍。
> 判据：一个文件算「在执行链上」，当且仅当被 `.github/workflows/*.yml`、`test-all.ps1`、`package.json` scripts、
> `scripts/riskguard-wiring-check*.ps1`、或被上面这些链路里的脚本直接引用；或者被 `tests/`、`packages/*/test/` 引用。
> 方法：`git ls-files` 取候选 → 逐文件在链路文本 / 测试文本里按「文件名 + 无扩展名」双口径搜引用 → 人工分类。
> 本轮**不新增依赖、不改任何规则**；结论落进 `docs/TODO.md`。

## 1. 结果总览

候选 54 个（`*.ps1` / `*.sh` / `*.mjs`，不含 `tasks/` 下的一次性探针）+ `scripts/*.ts`、`bin/*.mjs`。

| 类别 | 数量 | 说明 |
|---|---|---|
| 在执行链上 | 40+ | 生产单源、hook 套件（ps1 七套 × 双引擎、sh 四套）、四个文档/账本闸门、巡检本身 |
| 只在证据/文档里被提到 | 6 | 见 §2 |
| 文档里被引用但无接线 | 2 | 见 §3 |
| 真孤儿（连测试都不引用） | 3 | 见 §4 |

## 2. 只在证据/文档里被提到（设计如此，**不需要接线**）

| 文件 | 性质 | 依据 |
|---|---|---|
| `scripts/agent-canary.mjs` | 开发期 12 端真机探针 | `docs/AGENT-CANARY.md` 写明「每端每轮手动跑，证据落 `tasks/orchestrator/canary-<date>/`」 |
| `scripts/oracle-diff.mjs` | 开发期三引擎 oracle | `docs/WORKFLOW-ORACLE-DIFF.md`，依赖两个固定版本外部工具，不进运行时 |
| `scripts/redos-probe.mjs` | CodeQL `js/polynomial-redos` 告警的实测证伪工具 | 文件头写明用途，一次性 |
| `scripts/riskguard-heartbeat.ps1` | 运维诊断（看 hook 日志新鲜度） | 手动工具；输出 `[STALE]` 时 exit 1，没有调度 |
| `scripts/check-delete-rights.ps1` | 运维诊断（只读报告 ACL 是否显式 Deny Delete） | 手动工具，配方在 `docs/CAPABILITY-BOUNDARY.md` |
| `skills/agent-risk-guard/sync-prod.ps1` | skill 侧部署助手 | 手动；仓库内的部署路径已由 `install` + 巡检承担 |

判断：这 6 个**不该进 CI**（要么需要真机多端、要么需要外部工具、要么是一次性证据）。
缺的不是接线，而是**标注**——仓库里没有一处统一说明「哪些脚本不参与回归」。建议在 `docs/` 加一张
「不参与回归的脚本」表（或在这 6 个文件头各加一行 `@no-ci 一次性证据/手动工具`），免得下一个人再查一遍。

## 3. 文档里被引用、但既无接线也无测试（本轮已处理 1 个，登记 1 个）

| 文件 | 状态 |
|---|---|
| `scripts/check-agent-coverage.ts` | **本轮已接入**：原先「装在机器上、却没登记进 `compatibility.json`」的扫描**没有任何入口跑它**，而且它以无条件 `exit 0` 收尾（永远绿的检查等于没检查）。现在「可疑未登记」非 0 即 `exit 1`，由 `test-all.ps1` 新增的一段兜住（本地机器才有信号；CI runner 的 `~/AppData/Local`、`~/.config` 里没有这些目录，恒 0）。实测：`登记 14 / 未找到落点 1 / 可疑未登记 0`，exit 0。 |
| `assets/hooks/devin-riskguard-adapter.ps1` | **登记未动**：devin 已于 2026-12-07 卸载，PR #91 只删了巡检里的 devin 目标，适配器文件与 `references/windsurf-zed-warp.md` 仍在仓库里 —— 现在是**没有接线对象的死代码**（只有文档引用它）。保留是为了 devin 若重装能直接用；要不要归档属产品决定，已登记 `docs/TODO.md` 待裁。 |

## 4. 真孤儿（连测试都不引用）

`scripts/agent-canary.mjs`、`scripts/oracle-diff.mjs`、`scripts/redos-probe.mjs` —— 与 §2 是同一批，
已在表里写明性质：**开发期工具，不进回归**。

## 5. 清点自己的判据边界（避免下一个「假绿」）

- 本清点只回答「有没有人跑」，**不回答「跑了有没有牙齿」**。后者要靠各自的回退验证
  （`T9e` 那种「断言与实现分叉」属于后者，靠回退即红才发现）。
- 「被执行链引用」是文本匹配，不是执行图：跨仓库调用（计划任务 `RiskGuard_WiringCheck` 的 Action 指向
  `scripts\riskguard-wiring-check-task.ps1`）已单独算进链路；仓库外的调度（个人脚本库）不在判据内。
