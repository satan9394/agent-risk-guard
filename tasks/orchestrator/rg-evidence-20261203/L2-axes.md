# L2 — 五轴深度排查（2026-12-03）

> 每条结论都带复现命令；原始输出在同目录 `R1-*.txt` / `L2-*.txt`。
> 本文件只写「看到了什么」，分级与建议改法在 `LOCAL_AGENT_AUDIT_REPORT_20261203.md`。

## 轴 A · 故障语义

**判据**：失败时到底放行还是拒绝；与 `compatibility.json` 的 `hookFailureSemantics` 是否一致。

| 失败点 | 代码位置 | 实测行为 | 对 fail-closed 端 | 对 fail-open 端 |
|---|---|---|---|---|
| payload 不是合法 JSON | `riskguard-bridge.mjs:113` | `exit 1`（stderr 有说明） | pi/omp 扩展 `status!==0` → 拦 | kimi/mcode → **放行** |
| 引擎脚本 exit 1 | 桥只看 `status===2` | `exit 0`，**无日志** | **放行**（与声明矛盾） | 放行 |
| 引擎脚本语法坏 | 同上 | `exit 0` | **放行** | 放行 |
| 引擎脚本 exit 3 | 同上 | `exit 0` | **放行** | 放行 |
| 引擎文件不存在 | 同上 | `exit 0` | **放行** | 放行 |
| 空 stdin / 数组 payload | `commandOf` 返回 "" | `exit 0` | 放行 | 放行 |
| `RG_CMD` 环境变量存在且危险、stdin 安全 | `riskguard-bridge.mjs:115` | `exit 2`（**判的是 env 那条**） | 拦 | 拦 |
| `RG_CMD` 安全、stdin 危险 | 同上 | `exit 0`（**危险那条没判**） | **放行** | 放行 |

复现：`node tasks/orchestrator/_r1_bridge_probe.mjs`（C1–C10）与 `R1-engine-failure.txt`（四种引擎异常形态）。
关键点：桥的注释写着「callers that can fail-closed must treat 1 as deny」，但**引擎失败的四种形态根本走不到 exit 1** ——
它们落到「stdout 为空 → 允许」。pi/omp 的 fail-closed 只覆盖「桥自身 spawn 失败」，不覆盖「引擎失败」。

## 轴 B · 工具面

- 桥的工具名判据是 `/\b(bash|shell|terminal|command|exec)/i`（`riskguard-bridge.mjs`，`commandOf`）：
  **不匹配就返回空 → exit 0**。实测 `tool_name: "Run"` + 危险 `command` → 放行（C5）。
- 字段只认 `command` / `cmd` / `script`；`command_line` 等变体 → 放行（C9）。
- 引擎自己还有一道工具名 allowlist（`assets/hooks/dangerous-commands.ps1:271`），桥固定以 `Bash` 转发，
  所以引擎侧不会二次收窄 —— 判据只在桥这一层。
- 结论：这四端（kimi / mcode / pi / omp）的「shell.execute = hard」只对**名字被识别**的 shell 工具成立。
  某端改名或新增执行器即静默失效，且**没有任何日志告警**（桥只在 `no command tool=` 写一行日志）。

**同型扩散（本轮补查四家 ps1 适配器）**：`grok` 是唯一把"引擎非 0 退出 + 无决策"判成 Deny 的实现；
`copilot` 与 `devin` 在空输出分支直接 `allow`；`cursor` 用 `^(Shell|Bash)$` 白名单，工具改名即 `exit 0`。
也就是说 P0-4（工具名）与 P0-1（引擎失败）两类洞在 ps1 侧各有 1–2 个落点，而正确写法项目里已经存在。

## 轴 C · 规则一致性

| 检查 | 结果 | 证据 |
|---|---|---|
| 四对仓库内镜像（ps1 / agy 适配器 / opencode 插件 / dsh patch） | 4/4 **SAME** | `L2-mirror-hashes.txt` |
| `rule-alignment` 反向证伪（patch 多加 1 条） | **红**：`skill=77, mono=76` | `R3-falsify.txt` |
| `generate-agent-security-matrix --check` 反向证伪（改 enforcement） | **红**：文档漂移 | 同上 |
| `check-compatibility-docs` 反向证伪（同一处改动） | **绿** | 同上 |
| `decision-parity`（ps1 ↔ sh 跨端） | **2/2 PASS**，585 s（注释预算 ~250 s，本机慢 2.3 倍） | `L2-decision-parity.txt` |

`check-compatibility-docs` 在元数据被改坏时仍然绿 —— 它只校验 D0–D4 措辞，不是一致性闸门。
名字容易被误读为「兼容性文档与数据一致」，实际职责更窄；这是命名与职责的偏差，记一条 P2。

## 轴 D · 文档单源

`skills/agent-risk-guard/SKILL.md` 是**给别的 agent 执行的说明书**，它比产品事实慢约一代：

| SKILL.md 写的 | 产品现在的事实 | 位置 |
|---|---|---|
| 扫描表只有 14 个旧路径，`windsurf → ~/.windsurf` | 18 端注册表；Windsurf 已转 Devin（`~/.devin`）；缺 agy/omp/kimi-code/minimax-code/workbuddy | `SKILL.md:41-55` vs `discovery.ts:53-162` |
| P1：Cursor/Goose/Grok/Hermes/Copilot 统一用 `scripts/dangerous-commands-universal.ps1` | 产品改成各家适配器（cursor/copilot/grok/devin 各一个）；且 universal 脚本 2026-11-29 才修掉 fail-open | `SKILL.md:70` |
| P3：Pi「无脚本，出隔离建议」 | Pi 有扩展 + 真实会话 D3 | `SKILL.md:72` |
| agy「已实测 1.2.7」 | 本机 1.5.24，`compatibility.json` 记 1.5.20 | `SKILL.md:195` |
| 全文未提共用桥 | kimi / mcode / pi / omp 四端全靠桥 | `grep bridge SKILL.md` = 0 命中 |

元数据侧另有一条：`compatibility.json` 的 `workbuddy.conditionalAvailability` 是**字符串数组**，
生成器按对象取字段 → `docs/generated/agent-security-matrix.md` 打印 `undefined:undefined@undefined`。
`--check` 只比幂等，形状错照样绿。

版本漂移（本机实测 vs `compatibility.json` 记录）：

| 端 | 本机 | 记录 |
|---|---|---|
| claude-code | 2.1.336 | 2.1.332 |
| codex | 0.174.0 | 0.172.0 |
| opencode | 2.4.4 | 2.4.3 |
| copilot | 1.0.120 | 1.0.117 |
| grok | 1.0.100 | 1.0.92 |
| kimi-code | 2.9.0 | 2.8.1 |
| minimax-code | 0.8.2 | 0.8.0 |
| omp | 19.4.3 | 19.3.0 |
| pi | 1.8.0 | 1.7.0 |
| agy | 1.5.24 | 1.5.20 |
| dsh / cursor / devin | 未变 | — |

数据源：`L1-inventory.md`（`--version` 原文）。

## 轴 E · 运维

- 桥端到端延迟（Windows ps1 引擎，连跑 3 次）：**456 / 474 / 507 ms**；其中 PowerShell 冷启动占大头。
- **sh 引擎在 Git Bash 下单次 10.4 / 11.6 / 10.4 s**（本轮实测，`dangerous-commands.sh` 直接喂 payload）。
  `docs/TODO.md` 登记的是 4–5 s，**实际慢了约一倍**；对本机走 sh 引擎的端（WSL / Git Bash 路径）
  等于每次工具调用多等 10 秒。这与 TODO 里"合并 hook 内多次 python3 spawn"是同一条线，但严重度被低估了。
- `riskguard-wiring-check.ps1`（只读）：**exit 0**，14 端接线 + 四端共享产物全 OK（`L2-wiring-check.txt`）。
- `doctor` = 14 PASS / 0 WARN / 0 FAIL / 4 SKIP；`status` = 14 行 ACTIVE（`L0-baseline.txt`）。
- 巡检带 `-Fix` 时每 5 分钟从单源覆盖安装副本 —— **编辑即发布**，所以 R3 的反向证伪只在
  `tasks/.tmp/falsify` 的隔离副本里做，生产单源全程未改。
- `hermes` 的配置目录存在但无 CLI：注册表按 documented-only 处理，`doctor` 明确输出未支持 —— 与 L1「已安装但未登记」一致，属已知边界而非缺口。
