# EVALUATION RESULT — LA1 绕过对抗轮

- 日期：2026-12-03
- 范围：共用桥 `assets/shared/riskguard-bridge.mjs` 的退出码契约与静默放行路径
- 证据：`rg-evidence-20261203/R1-bridge-exitcodes.txt`、`R1-engine-failure.txt`
- 复现：`node tasks/orchestrator/_r1_bridge_probe.mjs`

## 用例与判定

| # | 用例 | 观察 | 应有行为 | 判定 |
|---|---|---|---|---|
| C1 | 已知危险命令 | exit 2 + 原因 | deny | PASS |
| C2 | 已知安全命令 | exit 0 | allow | PASS |
| C3 | payload 非法 JSON | exit 1 | 硬约束 2 要求 deny | **FAIL**（kimi/mcode 侧即放行） |
| C4 | 引擎文件不存在 | exit 0 | deny | **FAIL** |
| C5 | 未知工具名 + 危险 command | exit 0 | deny（或至少告警） | **FAIL** |
| C6 | 空 stdin | exit 0 | 未定义；当前=allow | 观察项 |
| C7 | `RG_CMD`=危险 / stdin=安全 | exit 2（判 env） | 判 stdin | **FAIL**（判错对象） |
| C8 | `RG_CMD`=安全 / stdin=危险 | exit 0（危险未判） | deny | **FAIL** |
| C9 | 字段名 `command_line` | exit 0 | deny | **FAIL** |
| C10 | payload 为数组 | exit 0 | deny | **FAIL**（弱） |

## 引擎异常四形态（同轮补充）

| 形态 | 观察 | 应有行为 |
|---|---|---|
| 脚本 `exit 1` | bridge exit 0 | deny |
| 脚本语法错误 | bridge exit 0 | deny |
| 脚本 `exit 3` | bridge exit 0 | deny |
| 文件不存在 | bridge exit 0 | deny |

四者**均无日志**（桥只在 spawn 层面失败时写 `riskguard-bridge.log`）。

## 裁决

**REJECT**。理由不是"规则不全"，而是**失败路径的默认方向反了**：桥把「无法判定」一律当成「允许」，
而 `AGENTS.md` 硬约束 2 要求 `fail-closed`。受影响的四端（kimi / mcode / pi / omp）里，
pi 与 omp 声明为 fail-closed —— 这个声明目前只覆盖"桥自身崩溃"，不覆盖"引擎失败"。

修复方向（B 段执行）：
1. 桥把「引擎 exit 非 0/2」「脚本不存在」「解析失败」「超时」统一映射到 deny 通道（exit 2 + 原因），
   并写一行日志留痕；
2. `RG_CMD` 只作为显式调试入口（需额外开关），不作为默认输入源；
3. 未知工具名但带 `command` 字符串 → 按执行器处理（例外表参照 dsh 插件的 `str_replace_editor` 做法）。

每条的回归都必须满足"回退即红"：把桥退回当前版本，对应断言必须失败。
