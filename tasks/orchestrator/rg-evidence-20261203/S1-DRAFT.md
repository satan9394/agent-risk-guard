# S1 草稿（未落地）

> 状态：**只在隔离副本 `tasks/.tmp/falsify`（git clone，HEAD `565969c`）里实现并验证过，仓库单源与生产一个字节都没改。**
> 等你确认 P0 取向后再 `git apply` 到主工作区。
> 补丁：`S1-draft.patch`（5 文件，+167/−43）。验证输出：`S1-draft-cursor-cases.txt`、`S1-draft-adapter-probe.txt`。

## 改了什么

| 文件 | 改动 |
|---|---|
| `assets/shared/riskguard-bridge.mjs` | ① 取消"第三个退出码"：解析失败 / 引擎非 0·非 2 / 引擎缺失 / 超时 / 输出不可解析 → **一律 deny（exit 2 + 原因）**，并写日志；② 工具名不再靠正则：**带 `command` 字符串即按执行器处理**，非执行器名单默认只有编辑类工具（与 dsh 插件 `arguments.command` 判据一致）；③ 字段兼容 `command/cmd/script/commandLine/command_line`；④ `RG_CMD` 需 `RG_BRIDGE_ENV_INPUT=1` 才生效，堵住"父进程环境泄漏 → 判错命令" |
| `assets/hooks/copilot-riskguard-adapter.ps1` | 空输出在解析前判：`$LASTEXITCODE -ne 0` 且无决策 → Deny（原来 `'' \| ConvertFrom-Json` 不抛异常，直接落到放行） |
| `assets/hooks/devin-riskguard-adapter.ps1` | 同上 |
| `assets/hooks/cursor-riskguard-adapter.ps1` | ① 去掉 `^(Shell\|Bash)$` 白名单，改为"有 command 即执行器"（工具改名不再失守）；② 补 `$LASTEXITCODE` 空输出判据（exit 1 且无输出 → Deny） |
| `tests/adapter/riskguard-bridge.test.ts` | 契约注释改写；新增 6 条：坏 JSON / 非对象 payload / 引擎不可跑 / 引擎缺失 / 未知工具带 command / `command_line` / `RG_CMD` 三段式 |

## 验证（都在副本里跑的）

- `node --test tests/adapter/riskguard-bridge.test.ts` → **13/13 pass**
- **回退即红**：把桥换回 HEAD 版本 → **7 条 fail**（坏 JSON、非对象、引擎不可跑、引擎缺失、未知工具、`command_line`、`RG_CMD`）
- `tests/adapter/{adapters,adapters-m4,adapter-audit-reregress}.test.ts` → **27/27 pass**
- 适配器行为矩阵（powershell.exe 5.1）：
  - cursor：引擎 exit 1 → deny；健康引擎 + 安全命令 → allow；未知工具 `Run` + 危险命令 → deny（HEAD 上是 exit 0 放行）
  - copilot / devin：引擎不可跑 → deny；健康引擎 + 安全命令 → allow

## 落地时还要做的（不在草稿里）

1. `git apply` 后跑 `& .\test-all.ps1`（含 `decision-parity`，本机约 10 分钟）与 `doctor` / 巡检。
2. 巡检 `-Fix` 会在 5 分钟内把桥与三个适配器推送到 `~/.risk-guard` 与各端配置目录 —— 这就是"发布"，
   推完要抽 1–2 端真机复验（建议 claude-code + kimi：一次 deny、一次 allow）。
3. `docs/decisions.md` 增一行（改 `assets/` 必触发）、`CHANGELOG.md [Unreleased]` 记录、
   `skills/agent-risk-guard/references/*` 里凡写"桥失败 exit 1"的地方要改。
4. cursor 的 deny 文案在部分环境下会退化成通用提示（引擎中文 JSON 在 5.1 里可能解不出来）——
   这是既有现象，不是本片引入；如要修需单独处理编码，不在 S1 范围。
