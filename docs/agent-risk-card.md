# Agent Risk Card

> 一张卡说明一个 AI 编码 Agent 的执行边界：**门禁有多硬、崩了会怎样、哪些面没有证据、下一步补什么**。
> 本卡由 `packages/installer/compatibility.json` 自动生成，不手工维护结论。

## 它解决什么问题

兼容矩阵（[agent-security-matrix.md](generated/agent-security-matrix.md)）按字段平铺，适合查单个事实；
但「这个 Agent 现在能不能放心交给它跑长任务」需要把 `enforcement`、`hookFailureSemantics`、D 等级和
unknown 面放在一起看。Risk Card 就是这个汇总视图，供三处使用：

1. **接入前评估**：新 Agent 先看卡，D2 以下不接生产；fail-open 的先加外层再上。
2. **升级后复验**：Agent 升版后重跑生成器 + `riskguard-wiring-check.ps1`，卡片和接线一起对。
3. **对外说明**：不夸「绝对拦得住」，把 soft / fail-open / unknown 明确写出来。

## 卡片字段

| 字段 | 含义 |
| --- | --- |
| `agent` / `display` | 稳定 id 与展示名 |
| `integration` | 接在哪个入口（PreToolUse hook / 插件 / pre-execute） |
| `enforcement` | `hard`（执行前硬拒绝）/ `soft`（只覆盖部分入口）/ `mixed` / `none` |
| `failMode` | hook 崩溃、超时或输出不可解析时：`fail-closed` / `fail-open` / `warning-and-continue` / `unknown` |
| `verification` | Windows / macOS / Linux 的 D0–D4 等级；本项目实际证据以 Windows 为主 |
| `riskScore` / `grade` | 0–10 分与 A–D 档，越低越好，用于排序而不是概率 |
| `coveredSurfaces` | shell / filesystem / git / mcp / network 中已有证据的面 |
| `unknownSurfaces` | 没有证据的面（`unknown ≠ 不支持`） |
| `residualRisks` | 由字段推导的残余风险，逐条可核对 |
| `nextActions` | 把风险降到下一档的最小动作 |

## 评分规则

分数只由兼容性事实源推导，规则固定、可复算：

| 项 | 取值 |
| --- | --- |
| enforcement | hard `0` / soft `2` / mixed `2` / none `3` |
| fail mode | fail-closed `0` / warning-and-continue `1` / unknown `1` / fail-open `2` |
| Windows D 等级 | D4 `0` / D3 `0` / D2 `1` / D1 `2` / D0 `3` |
| unknown 面 | 每 2 个加 `1`，最多 `2` |
| 总分 | 截断到 `0–10` |
| 档位 | A `0–1` / B `2–3` / C `4–6` / D `7–10` |

一个 Agent 想从 C 升到 B，要先看分差来自哪一项：把 soft 换成 hard、把 fail-open 换成 fail-closed，或者把一个 D2 补成 D3，通常能减 2–3 分；只换其中一项不一定够。想升到 A，则要同时做到 hard + fail-closed + D3（0 分），并且 unknown 面不超过 3 个（每 2 个加 1 分，4 个起加 2 分）。

例：Grok 当前是 soft（2）+ fail-closed（0）+ D3（0）+ 4 个 unknown（2）= 4，仍是 C；把 soft 换成 hard 才降到 B。

## 生成与校验

```bash
node scripts/generate-agent-risk-card.ts          # 生成 md + json
node scripts/generate-agent-risk-card.ts --check  # CI：与事实源不一致即 exit 1
```

产物：

- `docs/generated/agent-risk-cards.md` —— 人读版（总览 + 逐 Agent 卡片）
- `docs/generated/agent-risk-cards.json` —— 机器读版（同一份数据，供看板/脚本消费）

`--check` 与 `generate-agent-security-matrix.ts --check` 同一模式：改 `compatibility.json` 后忘记重生成，
CI 直接红，不靠人记得。

## 边界

- **不是实时探测**。卡片描述兼容性事实源里的执行边界；本机是否真的接上、哈希是否漂移，跑
  `pwsh -File scripts/riskguard-wiring-check.ps1`。
- **不是概率**。分数是字段折算，不是「被绕过概率」；`unknown` 也不会被猜成 `supported`。
- **不替代 OS sandbox**。fail-open 的 Agent（Cursor / Kimi / MiniMax 等）即使卡面是 B/C，
  也应在 hook 外再叠一层 Agent 自带 deny 规则、沙箱或只读挂载。
- **不衡量“是否还需要人点确认”**。`bypassPermissions` / `always-approve` 与 `ask` 模式在卡面上同分；
  A 档只表示执行门禁硬、失败即拒、已有真实会话证据，不等于可以无人值守。

## 新增 Agent 时

1. 在 `compatibility.json` 补 `enforcement` / `verification` / `surfaces` / `hookFailureSemantics`；
2. 跑生成器，卡片自动出现；
3. 缺失字段的处理：`surfaces` 缺 → 记 `unknown` 并列入「无证据」；`verification` 缺 → 按 `D0` 保守计分（+3）；`enforcement` 非 `hard` → 按非 hard 加分。不会把未验证的面猜成 `supported`。
