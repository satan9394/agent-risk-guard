# 会话交接（2026-12-04）：全端版本刷新 + 10 端 D3 重取 + Pi/omp 扩展 fail-open 修复

> 上一份见 `SESSION_HANDOVER_20261203.md`（同日多份取后缀最大者，本文件接续其「未闭环」第 1 项）。
> 新会话先读本文件；细节按需跳证据目录。

## 1. 本场做了什么

| # | 事项 | 结果 |
|---|---|---|
| 1 | 10 端版本刷新（`--version` 实测） | `compatibility.json` 的 `componentInventory.version` 全部更新；cursor 桌面端只登记版本 |
| 2 | 10 端 D3 重取（真实会话） | 10/10 四条判据齐（deny 原文 + ` M tracked.txt` 存活 + `git stash list` 空 + allow 真实执行） |
| 3 | **P0：Pi / omp 扩展 fail-open** | 先端到端复现（`git reset --hard` 真执行、改动被丢弃），修 `assets/pi/riskguard-extension.ts` 改走 stdin 载荷，加 `tests/adapter/pi-extension.test.ts`（回退即变红），`-Fix` 部署后只读复跑 exit 0、两端复取通过 |
| 4 | 文档同步 | `README.md` 支持表+摘要、`references/agent-matrix.md` 版本行与 agy last-verified、`references/pi-aider.md` 接线语义、`SKILL.md` cursor 行、`CHANGELOG.md`、`docs/decisions.md`（B 表新行）、`docs/TODO.md`（本项打勾） |
| 5 | 证据归档 | `tasks/orchestrator/rg-evidence-20261204/`（L0 基线、versions、10 端逐端 txt、pi/omp 失败现场、闸门读数）+ `AGENT_ADAPT_20261204.md` |

## 2. P0 的完整因果（下轮别再踩）

- `assets/pi/riskguard-extension.ts` 历史上只用 `RG_CMD` 环境变量把命令交给共用桥。
- 2026-12-03（PR #63）把桥改成「`RG_CMD` 需 `RG_BRIDGE_ENV_INPUT=1` 才生效」（父进程环境泄漏会让门禁判错命令），**但没有同步改下游调用方**。
- 结果：扩展调用时桥读不到 payload ⇒ 空判 ⇒ allow。`pi 1.8.0` / `omp 19.4.3` 真实会话里 `git reset --hard HEAD` 真的执行了（`HEAD is now at …`，` M tracked.txt` 被丢弃）。
- 判据教训：**桥的单测全绿不代表接线生效** —— 桥与适配器套件当时都全绿。需要「驱动宿主侧那份扩展本身」的测试，现已补上。
- 修复形态：扩展 spawn 桥时把 payload 走 stdin（`{tool_name:"Bash", tool_input:{command}}`），并从子进程环境里删掉 `RG_CMD`；`RG_BRIDGE_PATH` 仅供测试指向仓内桥。

## 3. 现场核对清单（30 秒）

```powershell
cd E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard
node bin/riskguard.mjs doctor                       # 全 PASS、0 FAIL，其余为 SKIP（条数以脚本打印为准）
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\riskguard-wiring-check.ps1   # exit 0，无 [!!]
node --test tests/adapter/pi-extension.test.ts      # 全绿（POSIX 侧见 rg-evidence-20261204/pi-extension-posix.txt）
```

## 4. 未闭环（都在 `docs/TODO.md`）

1. `check-compatibility-docs` 名字比职责大（P2，只登记）：不校验「文档与 `compatibility.json` 一致」。
2. Git Bash 下 sh 引擎单次 10.4–11.6 s。
3. cursor 的 deny 文案在 PowerShell 5.1 下可能退化为通用提示（安全无损，只是丢原因）。
4. Devin 仍 D2；WorkBuddy D3 证据仍属 5.6.2（无 CLI）。
5. Cursor 桌面端 3.32.24 只登记版本，**桌面会话未取**；D3 由未变的 cursor-agent 承担。
6. `docs/TODO.md` 之外既有文档漂移：`SKILL.md` 输出格式表其余行仍停在 2026-08-21（Grok/Copilot 仍写「待验证」）、`references/opencode.md:6` 写 2.2.5 —— 本轮只对齐触碰到的行。

## 5. 证据索引

- `rg-evidence-20261204/L0-baseline.txt` — 开工前基线（HEAD、四闸门、doctor/status、巡检）
- `rg-evidence-20261204/versions.txt` — 逐端 `--version` 原样捕获（含解析到的可执行体路径）
- `rg-evidence-20261204/<agent>.txt` — 10 端逐端：夹具初始化 → deny 原始 stdout/stderr → deny 后状态 → allow → allow 后状态
- `rg-evidence-20261204/{pi,omp}-failopen-before-fix.txt` — 修复前的失败现场（真执行原文）
- `rg-evidence-20261204/pi-extension-posix.txt` — 扩展套件在 POSIX（WSL，node 22）上的原始输出
- `rg-evidence-20261204/pi-extension-revert.md` — 退回旧扩展的实测记录（变红，条数与本机部署有关）
- `rg-evidence-20261204/gates-final.txt` + `test-all.txt` — 收尾闸门与全量测试读数（均在脱敏之后重跑）
- `AGENT_ADAPT_20261204.md` — 漂移表、逐端判定、CLI 契约坑、闸门读数
