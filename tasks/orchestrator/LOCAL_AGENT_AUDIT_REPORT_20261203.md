# 本地 Agent 适配审计报告（2026-12-03）

> A 段只读审计的产出。**B 段（改代码）等这份报告被确认后才开始。**
> 工作流定义见 `LOCAL_AGENT_ADAPT_WORKFLOW_20261203.md`；轮次裁决见 `EVALUATION_RESULT_LA1..LA3.md`；
> 原始证据在 `rg-evidence-20261203/`。

## 1 结论摘要

接线层是好的：`doctor` 14 PASS、`status` 14 ACTIVE、巡检 exit 0、四对镜像哈希全一致、
两个核心闸门用反向证伪证明了灵敏度、4 端在新版本上 deny/allow 都成立。

**问题全部集中在"接上之后"**：

- **失败路径的默认方向反了**。共用桥把引擎 `exit 1/3`、脚本不存在、语法坏、超时、payload 解析失败
  一律当成"无输出 = 允许"。kimi 端的端到端故障注入已经证明：引擎一坏，`git branch -d` 真的执行、分支真的被删。
- **四条被判为 hard 的端，实际拦不拦取决于"工具叫什么名字"**。桥用工具名正则识别执行器，
  名字不匹配就 `exit 0`；字段换成 `command_line` 也不匹配。
- **说明书比产品慢一代**。`SKILL.md` 的扫描表缺 4 端、Windsurf 路径还是旧的、Pi 被写成"无脚本"、
  全文没有共用桥 —— 照它去适配 kimi/mcode/pi/omp 会漏装。
- **元数据有形状错且没有闸门**。`workbuddy.conditionalAvailability` 是字符串数组，
  生成物打印 `undefined:undefined@undefined`，四道闸门全绿。
- **本机 10 端版本已比 `compatibility.json` 记录的新**（4 天内漂移），D3 结论对应的不是当前版本。

## 2 本轮做了什么

| 阶段 | 产出 | 关键读数 |
|---|---|---|
| L0 基线 | `rg-evidence-20261203/L0-baseline.txt` | HEAD `565969c`、工作区干净、四闸门全绿 |
| L1 测绘 | `L1-inventory.md`、`_la_inventory.mjs` | 18 端注册表 × 本机实装 × 声明 × 故障语义 |
| L2 五轴 | `L2-axes.md`、`L2-mirror-hashes.txt`、`L2-wiring-check.txt` | 镜像 4/4 SAME；桥延迟 456–507 ms |
| R1 绕过 | `R1-bridge-exitcodes.txt`、`R1-engine-failure.txt` | 10 用例里 6 条 FAIL |
| R2 真实会话 | `R2-real-agents.txt`、`EVALUATION_RESULT_LA2.md` | 4 端 deny/allow 成立；故障注入证明 fail-open |
| R3 一致性 | `R3-falsify.txt`、`EVALUATION_RESULT_LA3.md` | 两个闸门反向证伪有效；元数据形状无闸门 |

生产单源（`assets/`、`packages/`）**全程未改**；破坏性验证都在 `tasks/.tmp/falsify` 的隔离副本里做。

## 3 Findings

### P0 — 丢拦截 / 静默放行

| ID | 事实 | 证据 | 建议改法 |
|---|---|---|---|
| **P0-1** | 引擎 `exit 1` / `exit 3` / 脚本不存在 / 语法坏 → 桥 `exit 0`（允许），且**无日志** | `R1-engine-failure.txt`（四形态全 exit 0）；`R2` 故障注入：分支真被删 | 桥把「引擎退出码非 0/2」「脚本缺失」「超时」统一映射到 deny（exit 2 + 原因），并写日志留痕 |
| **P0-2** | payload 非法 JSON → 桥 `exit 1`；对 kimi/mcode 官方语义是 fail-open → 放行 | `R1-bridge-exitcodes.txt` C3 | 同上：解析失败改走 deny 通道（pi/omp 视觉上无变化，它们本就 `status!==0` → block） |
| **P0-3** | `RG_CMD` 环境变量优先于 stdin：env 安全 + stdin 危险 → 放行 | 同上 C7/C8 | `RG_CMD` 只在显式开关下生效，默认只读 stdin |
| **P0-4** | 桥：工具名不在 `bash\|shell\|terminal\|command\|exec` 正则内、或字段名不是 `command/cmd/script` → `exit 0` | 同上 C5/C9 | 按 dsh 插件已有做法：`arguments.command` 是字符串即按执行器处理，例外表默认只有编辑类工具 |
| **P0-5** | **copilot / devin / cursor 三个适配器同型**：引擎 `exit 1` 且无输出时放行（`'' \| ConvertFrom-Json` 不抛异常，空管道不调用 cmdlet）。只有 grok 显式查了 `$LASTEXITCODE` | 本轮用 `exit 1` 桩引擎实测：cursor/copilot/devin 全部 `allow`；grok 判 deny（见 §3.1） | 抄 grok 的写法：空输出先判 `$LASTEXITCODE`，非 0 → Deny |
| **P0-6** | **cursor 适配器同型**：`if ($tool -notmatch '^(Shell\|Bash)$') { exit 0 }`，工具改名即失守 | `cursor-riskguard-adapter.ps1:53-55` | 改为"有 `command` 即按执行器处理"，与 grok/devin 一致 |

四条都在**同一个文件**（`assets/shared/riskguard-bridge.mjs`）里，互相耦合，建议合成一个切片修。
**不涉及规则单源**（`defaultDenyRules()` 不动），因此没有五端同步与放松风险。

> **补查（P0-5 / P0-6）**：同一类"失败即放行"还分布在两个 ps1 适配器里，**正确写法项目里已有**（grok）：

| 适配器 | 引擎缺失 | 引擎抛异常 | 引擎 exit 1 + 空输出 | 未知工具带 `command` |
|---|---|---|---|---|
| grok | Deny | Deny | **Deny**（显式查 `$LASTEXITCODE`） | 按"有没有 command"判，无洞 |
| cursor | Deny | Deny | **allow**（`'' \| ConvertFrom-Json` 不抛异常） | **allow**（白名单 `^(Shell\|Bash)$`） |
| copilot | Deny | Deny | **allow** | 按 command 判，无洞 |
| devin | Deny | Deny | **allow** | 按 command 判，无洞 |
| bridge（kimi/mcode/pi/omp） | **allow** | **allow** | **allow** | **allow**（工具名正则） |

S1 的修法因此可以照抄自家实现：grok 的退出码判据 + dsh 的"有 command 即执行器"。
cursor 那一行是本轮**实测**结论（`exit 1` 桩引擎下三个适配器全部放行，grok 判 deny），
不是从代码推的。

### P1 — 声明失真 / 说明书滞后

| ID | 事实 | 证据 | 建议改法 |
|---|---|---|---|
| **P1-1** | 本机 10 端版本比 `compatibility.json` 记录的新（claude 2.1.336 / codex 0.174.0 / opencode 2.4.4 / copilot 1.0.120 / grok 1.0.100 / kimi 2.9.0 / mcode 0.8.2 / omp 19.4.3 / pi 1.8.0 / agy 1.5.24） | `L1-inventory.md` | 逐端重取 D3 后再改版本字段；在重取前不得只改版本号（硬约束 5） |
| **P1-2** | `SKILL.md` 扫描表缺 agy/omp/kimi/mcode/workbuddy，`windsurf → ~/.windsurf`（现为 `~/.devin`）；P1 让 Cursor/Copilot/Grok 用 `dangerous-commands-universal.ps1`（现为各家适配器）；Pi 被写成"无脚本"（实际有扩展 + D3）；agy 停在 1.2.7 | `L2-axes.md` §轴 D | 扫描表与下发表改为指向单源（注册表 / `compatibility.json`），删掉会腐烂的版本号，补共用桥四端 |
| **P1-3** | `workbuddy.conditionalAvailability` 是字符串数组，生成物打印 `undefined:undefined@undefined`；四道闸门全绿 | `R3-falsify.txt` R3-6 | 规范为对象数组；生成器加形状断言（非对象必须报错） |

### P2 — 命名与职责偏差（只登记）

`check-compatibility-docs` 在元数据被改坏时仍然绿 —— 它只校验 D0–D4 措辞。名字容易被读成"兼容性数据一致性闸门"，
实际职责更窄。改名的收益低于改名的破坏面，建议只在文档里写清它管什么。

## 4 明确不改的（按项目规则）

- **过拦类**：`git restore --staged` 被拦、`rd`/`rD` 伪词误伤、"字面量检索当真实调用"。
  本轮我自己就撞了两次（探针命令里写 `git reset --hard`、`node -e` 里写 `fs.rmSync`）。
  按「只有安全方向才开新轮」登记延后。
- **`mcp.invoke` 全端 unknown**：没有统一可拦截点，不硬造门禁；维持登记。
- **Devin D2 / WorkBuddy D3 未取**：需要真实桌面会话，不在本轮范围。
- **Git Bash 侧 4–5 s 延迟**：本轮实测是 **10.4–11.6 s**（`dangerous-commands.sh` 直接喂 payload，连跑三次），
  比 TODO 登记值慢一倍。属性能与体验问题，不在安全方向；建议并入 TODO 的"合并 python3 spawn"那一条，
  并在 B 段之后单独评估。

## 5 B 段执行结果（2026-12-03 已执行）

用户确认"安全方向优先、S4 延后、P2 只登记"后按 S1 → S2 → S3 落地：

| 切片 | 状态 | 落地内容 | 验证 |
|---|---|---|---|
| **S1** | ✅ 已应用 | 桥 fail-closed（P0-1/2/3/4）+ cursor/copilot/devin 空输出判据（P0-5）+ cursor 去白名单（P0-6） | 桥 13/13、**回退 HEAD 版 7 条红**；适配器 120/120；仓库内 R1 探针 10 例全部符合预期 |
| **S2** | ✅ 已应用 | 元数据形状 + `parseCompatibility()` 加载期断言 | 形状退回字符串数组 → 两个生成器抛错；兼容性 7/7 |
| **S3** | ✅ 已应用 | `SKILL.md` 与 18 端注册表对齐 | 扫描表 ↔ 注册表 18/18 双向无差 |
| 附 | ✅ 已应用 | 主干既有红：`compatibility-v2.test.ts` 两条 grok 断言（`565969c` 漏改） | 该套件 7/7 |
| **S4** | ⏸ 延后（用户决定） | 版本刷新 + 10 端 D3 重取 | 已登记 `docs/TODO.md` |

每片收尾：`test-all.ps1` 绿、`doctor` 14 PASS、四闸门 OK、巡检 exit 0、`docs/decisions.md` 增行、
`CHANGELOG.md [Unreleased]` 记录、交接文档更新。**不打 tag、不发 Release。**

## 6 拍板结果（2026-12-03）

1. **S4 现在做还是延后** → **延后**。先落 P0；版本字段在重取 D3 前不动（硬约束 5），漂移清单进 `docs/TODO.md`。
2. **P0 取向** → **接受 fail-closed**：引擎不可用时桥端一律拒绝，安全命令也拒。
3. **P2** → **只登记**，不改 `check-compatibility-docs` 的行为。

执行顺序与每片判据见 §5；`docs/decisions.md` 已加 B 行，`CHANGELOG.md [Unreleased]` 已记，
交接文档 `tasks/orchestrator/SESSION_HANDOVER_20261203.md`。
