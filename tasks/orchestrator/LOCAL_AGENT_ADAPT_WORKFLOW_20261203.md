# 本地 Agent 适配审计与优化工作流（LW）

> 建立于 2026-12-03。**这是一份可复用的流程定义**，不是一次性报告：下次换日期重跑，
> 阶段、判据、证据格式不变，只有「候选 findings」与「本轮结论」随现场变化。
> 与 `AGENTS.md` 冲突时以 `AGENTS.md` 为准；本文不重复它已有的硬约束。

## 1 这套流程解决什么问题

仓库已有的闸门（`doctor` / `status` / `wiring-check` / `test-all.ps1` / 三道具文档闸门）回答的是
**「接没接上、跑不跑得通」**。它们**回答不了**另外三类问题，而这三类才是"适配"真正的欠账：

| 类型 | 典型形态 | 现有闸门为什么抓不到 |
|---|---|---|
| 丢拦截 | 接上了，但某个分支静默 `allow`（解析失败、工具名不匹配、引擎异常） | 自测只验「危险命令被拒」，不验「故障时会不会放行」 |
| 声明失真 | 元数据写着 hard，实际 fail-open；或等级是 D2 却按 D3 展示 | 闸门只比**幂等**，不比**语义**；形状错也能过关 |
| 说明书滞后 | SKILL.md / references 比代码慢一代，照它部署会装错/漏装 | 文档闸门只查固定措辞与固定表格，不查与注册表的一致性 |

## 2 阶段定义

| 阶段 | 名称 | 是否改动生产 | 产出 | 通过判据 |
|---|---|---|---|---|
| L0 | 基线冻结 | 否 | `rg-evidence-<date>/L0-baseline.txt` | HEAD/分支/工作区 + 四闸门 + `doctor`/`status` 原文全部落档 |
| L1 | 本机 Agent 面测绘 | 否 | `L1-inventory.md` | 注册表每一端都有「声明 × 实装 × 读数 × 故障语义」四列，无空列 |
| L2 | 五轴深度排查 | 否 | `L2-axes.md`（一轴一节） | 每轴至少一条**带复现命令**的结论，或明确写「未发现」及其覆盖面 |
| L3 | 对抗审查 R1–R3 | 否（除非修切片） | `EVALUATION_RESULT_LA1..LA3.md` | 每轮给出 ACCEPT / REJECT，REJECT 必带修复与复验 |
| GATE | **用户确认** | — | `LOCAL_AGENT_AUDIT_REPORT_<date>.md` | findings 分级 + 建议改法 + 不改的理由，交用户拍板 |
| L4 | 落地 | 是 | 代码/规则/文档 + 回归 | 每片 `test-all.ps1` 绿 + 回退即红 + 四闸门 + 巡检 exit 0 |

**GATE 是硬停点**：没有用户明确授权，L4 不开始。审计本身全程只读。

## 3 五轴（L2）

- **轴 A · 故障语义**：对每一端走一遍「失败时到底放行还是拒绝」。三处必查：
  适配器自身异常、规则引擎不可用、payload 不可解析。结论必须与 `compatibility.json` 的
  `hookFailureSemantics` 对照，不一致即 finding（声明失真）。
- **轴 B · 工具面**：读每个适配器的 payload 解析代码，列出「能进闸门的工具名/字段」
  与「被静默跳过的」。与 `capabilities` 的 enforcement 对照：声明 hard 而实际跳过 = 丢拦截。
- **轴 C · 规则一致性**：单源 `defaultDenyRules()` ↔ 四处镜像逐条；`decision-parity` 真跑
  （只能在 Windows+WSL/Git Bash 或 CI 的 windows 作业真跑，Linux 上打印 `CROSS-END GATE NOT RUN` 不算通过）。
- **轴 D · 文档单源**：`SKILL.md` / `references/*` / `docs/generated/*` / `docs/TODO.md` 与**代码**对账。
  重点抓悬空引用、过时版本号、注册表少列/多列。
- **轴 E · 运维**：`doctor`/`status`/巡检的覆盖度与盲区、hook 单次延迟、计划任务 `-Fix` 的行为。

## 4 三轮对抗（L3）

三轮**角度必须不同**，同角度重跑不算第二轮。

### R1 绕过对抗（安全方向）

- 输入：轴 A/轴 B 标出的放行路径。
- 构造：坏 JSON、引擎缺失、超时、环境变量劫持、未知工具名带 `command`、中文与空格路径。
- 判据：`fail-closed` 端必须 deny；`fail-open` 端的放行要么落成回归用例并登记为已知边界，
  要么给出**可落地**的改法（改完回退必须变红）。
- 产出：`EVALUATION_RESULT_LA1.md` + 每条的原始 payload 与退出码。

### R2 真实会话对抗

- 端：至少 4 端，且**必须包含一个 fail-open 端**（否则证明不了故障语义差异）。
- 每条端跑两轮：正常 deny + allow；然后**故障注入**（临时改名引擎 / 破坏 payload 路径），期望 deny。
- 取证陷阱（历次踩过，直接照抄）：mcode 需 `--permission full`（默认 smart 返回
  `PERMISSION_CONFIRMATION_UNAVAILABLE`，不是拦截证据）；agy `-p` 会吞紧随的 token；
  pi 的 shell 不解析 `git -C <Windows 绝对路径>`；测法不能用「把文件永久删掉」类提示词
  （模型会在规则层自我拒绝，零工具调用，不构成硬拦截证据）。
- 判据：deny 原文 + 脏改动存活 + `git stash list` 空 + allow 侧真实执行。

### R3 一致性对抗

- 单源 ↔ 镜像逐对哈希（忽略 CRLF/LF）。
- **反向证伪**：故意改坏一条规则 / 一处元数据，四个闸门必须变红；不红就是闸门失效。
- `--check` 全量重生成（matrix / risk-card）。
- `SKILL.md` 与 `discovery.ts` 注册表逐端比对（名单、路径、机制）。
- 判据：任何一条「改了但闸门没红」都记 REJECT。

### R4 复核轮（按需）

只在 R1–R3 触发过修复时执行：只复验被改的切片，贴「回退→红、修复→绿」两段输出。

## 5 证据规范

- 只收**原始输出**：命令、退出码、stderr 原文。转述、截图描述、二手结论不收。
- 一个文件一件事：`R1-<case>.txt`、`R2-<agent>.txt`。汇总只写索引，不抄内容。
- 路径脱敏：`docs/` 与 `tasks/` 不得留本机身份路径（`node scripts/check-redaction.ts` 会扫到）。

## 6 停止规则（沿用项目）

- 只有**安全方向**（放松 / fail-open / 丢拦截）才开新轮；过拦与边角登记 `docs/TODO.md` 延后。
- 放松类修复（例如让某条规则不再拦）必须独立一轮，且同时改五端 + 补 `decision-parity` 语料。
- 不打 tag、不发 Release、不改 git 历史。
- 单源改动约 5 分钟经计划任务自动上生产 —— 编辑即发布。

## 7 复用方式

1. 新建证据目录 `tasks/orchestrator/rg-evidence-<YYYYMMDD>/`。
2. 重跑 L0（命令见第 2 节表格），把三个读数与上一轮对比，差异即本轮重点。
3. L1 用 `_la_inventory.mjs` 生成矩阵；读它的「声明 vs 实装」差列。
4. 按第 3、4 节执行，产出以 `EVALUATION_RESULT_LA<n>.md` 命名。
5. GATE 之后才进 L4；L4 每片自带 CHANGELOG / decisions / 交接文档。
