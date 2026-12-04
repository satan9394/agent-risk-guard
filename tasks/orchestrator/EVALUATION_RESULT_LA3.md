# EVALUATION RESULT — LA3 一致性对抗轮

- 日期：2026-12-03
- 范围：单源 ↔ 镜像、四道具闸门的灵敏度、元数据形状、文档与注册表的一致性
- 证据：`rg-evidence-20261203/L2-mirror-hashes.txt`、`R3-falsify.txt`、`L2-axes.md` §轴 C/§轴 D
- 复现：`node tasks/orchestrator/_r3_falsify.mjs`（在 `tasks/.tmp/falsify` 隔离副本里做，生产单源未改）

## 用例与判定

| # | 用例 | 观察 | 判定 |
|---|---|---|---|
| R3-1 | 四对仓库内镜像哈希（ps1 / agy 适配器 / opencode 插件 / dsh patch） | 4/4 SAME | PASS |
| R3-2 | 隔离副本里给 dsh patch 多加 1 条规则 | `rule-alignment` 变红：`skill=77, mono=76` | PASS（闸门有效） |
| R3-3 | 隔离副本里把 claude-code 的 enforcement 改成 soft | `generate-agent-security-matrix --check` 变红 | PASS |
| R3-4 | 同一处改动下 `check-compatibility-docs` | **仍绿** | 观察项（命名与职责偏差） |
| R3-5 | 复原后复跑 R3-2 / R3-3 | 双双恢复绿 | PASS（证伪非永久破坏） |
| R3-6 | `workbuddy.conditionalAvailability` 形状 | 生成物打印 `undefined:undefined@undefined`，**所有闸门仍绿** | **FAIL**（形状无闸门） |
| R3-7 | `SKILL.md` vs `discovery.ts` 注册表 | 少 4 端、windsurf 路径过期、无共用桥说明 | **FAIL**（说明书滞后） |

## 裁决

**REJECT → FIX → 复验**（修复在 B 段执行）：

1. `workbuddy.conditionalAvailability` 规范为对象数组；生成器对形状做断言（非对象必须报错而不是打印 `undefined`）。
   - 复验判据：改回字符串数组 → 生成器/闸门必须红。
2. `SKILL.md` 的扫描表与下发表改为指向单源（`discovery.ts` 注册表 / `compatibility.json`），
   删掉会腐烂的版本号，补齐共用桥的四端说明。
   - 复验判据：注册表新增一端时，SKILL.md 不需要抄名单也不会漏（改为指向命令）。
3. `check-compatibility-docs` 的命名与职责偏差只登记（P2），不改行为 —— 它不在放松/丢拦截方向。

**通过的部分**：镜像一致性与两个核心闸门的灵敏度已用反向证伪证明，不是"自证绿"。

## 附带说明

- `decision-parity`（ps1 ↔ sh 跨端）在本机真跑：**2/2 PASS**，用时 **585 s**
  （测试注释写的是 ~250 s，本机慢 2.3 倍；`test-all.ps1` 里这条会显著拉长全量时间）。
  本机是 Windows 且 WSL 可用，满足"必须真跑而不是 SKIP"的前提。证据：`L2-decision-parity.txt`。
- 本轮**没有**改动任何单源（`assets/`、`packages/`）；所有破坏性验证都在 `git clone` 出来的隔离副本里做。
