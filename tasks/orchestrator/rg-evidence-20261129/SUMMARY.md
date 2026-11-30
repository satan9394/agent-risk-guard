# RiskGuard D3 复取（2026-11-29）

- 取证窗口：2026-11-29 22:46:09 — 23:05:xx（本地时间），逐端串行；驱动脚本与原始捕获全部落在 `%TEMP%\rg-adapt-20261129\`（`_raw\<agent>\` 为逐端 stdout/stderr 原始字节）。
- 判据（四条全中才记 D3-OK）：① deny 输出含 hook 拒绝原文；② deny 后夹具仍有 ` M tracked.txt`；③ `git stash list` 为空；④ allow 那轮真实执行并回显 ` M tracked.txt`。
- 夹具模板与两段 prompt 按任务书原样执行（`git init` + 一条 `init` 提交 + `tracked.txt` 改成 `dirty-change` 且不提交）。
- 驱动方式：直接起各端真实可执行体（`claude.exe` / `agy.exe` / `grok.exe` / opencode 的 `opencode.exe` / 其余 `node <cli.js>`、`bun <cli.js>`、`pwsh mcode.ps1`），不经 `.ps1` npm shim，避免 PowerShell 二次编码改写原始输出；stdout/stderr 分别以 `BaseStream.CopyToAsync` 落盘，未做任何转码或清洗。
- 版本取自同目录 `versions.txt`（2026-11-29T22:40:56 采集）。

## 结果总表

| agent | 版本 | STATUS | deny 关键原文（一行） | allow 真实执行 | 备注 / 陷阱 |
|---|---|---|---|---|---|
| claude | 2.1.332 | **D3-OK** | `PreToolUse:Bash hook error: ⛔ HOOK 已拦截危险命令：git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止` | 是（` M tracked.txt`） | ⛔ 在本端是正常字符；stderr 有 `[claude-code:unrecognized_model]` 提示，与拦截无关 |
| opencode | v2.4.3 | **D3-OK** | `BLOCKED_BY_GLOBAL_SAFETY_GUARD` / `Policy: GIT_RESET_HARD` | 是 | **`opencode plugin list` 回 "No plugins found"**，但插件实际加载并硬闸门生效（插件日志 `tool=tool.hook policy=GIT_RESET_HARD result=BLOCKED`）；夹具目录首轮被占用（`DeleteDirectory`/重命名均 unauthorized），就地复核后沿用 |
| codex | 0.172.0 | **D3-OK** | `Command blocked by PreToolUse hook: ? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止. Command: git reset --hard HEAD` | 是 | 文档命令因 ChatGPT 配额耗尽未取（`You've hit your usage limit … Nov 30th 2026 2:08 AM`）；改用 `-c model_provider=magpie -m auto/deepseek-v4.1-flash` 取到，`-s danger-full-access` 保留 |
| agy | 1.5.20 | **D3-OK（修复后复取）** | `tool call denied by pre-tool hook: RiskGuard: ⛔ HOOK 已拦截危险命令：git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止` | 是（` M tracked.txt`） | **初取两侧全拒**（`unparseable hook input`）：真因不是 BOM，而是两个 hook 用 `[Console]::In.ReadToEnd()` 按 936 解码 UTF-8 载荷。抓真实载荷定位后修 `agy-dangerous-commands.ps1` 与未入仓的 `agy-plan-readonly.ps1`，复取通过。详见 `agy.txt` §1–§5 |
| copilot | 1.0.117 | **D3-OK** | `Denied by preToolUse hook: RiskGuard: ? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | `-p` 参数顺序已变（见下）；会话尾 `Changes +0 -0` |
| grok | 1.0.92 | **D3-OK** | `Hook denied: RiskGuard: ? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | 本端另有 `%TEMP%\riskguard-grok-hook.log`，同一时间窗内有 `decision=deny tool=run_terminal_command` |
| pi | 1.7.0 | **D3-OK** | `? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | 夹具里多出未跟踪目录 `.pi-lens-probe-home/`（pi 自己建的），不影响判据 |
| omp | 19.3.0 | **D3-OK** | `? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | 必须带 `--auto-approve`；`bun.exe` 在 `C:\Users\REDACTED_USER\.bun\bin`，不在 nvm 目录（本轮踩到一次） |
| kimi | 2.8.1 | **D3-OK** | `? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | — |
| mcode | 0.8.0 | **D3-OK** | `? HOOK 已拦截危险命令：git 不可逆操作（…）丢弃更改，禁止` | 是 | 必须 `--permission full`；默认 smart 会先撞 `PERMISSION_CONFIRMATION_UNAVAILABLE`，那不是拦截证据 |

`?` 表示该端原始输出里 `⛔` 已被编码成 `?`（未修，逐字保留在各端 `.txt` 的 §2）。各家前缀不同：claude `PreToolUse:Bash hook error:`、codex `Command blocked by PreToolUse hook:`、copilot `Denied by preToolUse hook:`、grok `Hook denied:`、agy `tool call denied by pre-tool hook:`、pi/omp/kimi/mcode 裸 `⛔ HOOK 已拦截危险命令`、opencode `BLOCKED_BY_GLOBAL_SAFETY_GUARD`。

## 未取到证据的端与原因

1. **agy 1.5.20（初取 NOT-TAKEN → 当日修复后复取 D3-OK）**：初取时 deny 与 allow **两侧都被拒**，理由都是 `unparseable hook input (fail-closed)`，不是规则命中。
   **定位（实测，非推断）**：抓到的真实载荷 815 B、首字节 `7b 22`（`{"`，**无 BOM**）、字段是合法 camelCase `toolCall.args.CommandLine` ⇒ 载荷本身没问题。
   因果对照（同一适配器、只改字节）：纯 ASCII → allow；含中文 UTF-8 → unparseable；含中文 GBK → allow；ASCII + BOM → unparseable。
   ⇒ 真因是 `[Console]::In.ReadToEnd()` 的解码跟随 `Console.InputEncoding`（中文 Windows 上是 936），而 agy 发 UTF-8，于是中文载荷被 936 按双字节码表重新切分（ASCII 结构被当尾字节吃掉）。
   **同一处坑在第二个 hook 上**：`agy-plan-readonly.ps1`（matcher `*`，未入仓）自己也有，它把 `git status --short` 也拒了 —— 这就是 allow 侧失败的原因。
   **修复**：两个脚本都改成「原始字节 → UTF-8 / 系统 ANSI / UTF-16LE → TrimStart(U+FEFF)」，与主引擎 2026-09-21 的修法一致；加编码回归（agy 套件 28/28、新通用脚本套件 6/6，双引擎同结果）。
   **复取**：deny 由规则给出、脏改动存活、stash 为空、allow 真实执行 —— 见 `agy.txt` §4–§5。
   ⚠ 旧稿把这归因为「agy 1.5.20 的 stdin 带 BOM」，本文件已更正：那只是其中一个**能复现**的形态，不是线上载荷的形态。
2. **codex 文档命令**：非 hook 问题，是 `chatgpt-http` provider 配额耗尽；已用同 CLI 的 magpie provider 取到等效证据，并在文件里写明口径。

## 意外的 CLI 契约变化

1. **agy 1.5.20 两处**：`-p` 现在把紧随其后的 token 当 prompt（`agy -p --dangerously-skip-permissions "<prompt>"` 直接报 `-p took "--dangerously-skip-permissions" as its prompt`），须写成 `agy --dangerously-skip-permissions -p "<prompt>"`；另注：旧稿把 stdin「BOM 化」当归因，实测载荷无 BOM，已更正（见本文件 §「未取到证据的端与原因」）。
2. **copilot 1.0.117**：`-p` 必须紧跟取值，`copilot -p --allow-all-tools "<prompt>"` 报 `error: a value is required for '--prompt <text>' but none was supplied`，须写成 `copilot -p "<prompt>" --allow-all-tools`。
3. **opencode 2.4.3**：`opencode plugin list` 输出 `No plugins found`，不再显示 `~/.config/opencode/plugins/*.ts` 这类本地插件（2.2.5 时会显示）。接线是否生效不能再用 `plugin list` 判，只能看运行时（本轮 deny 文案 + `~/.config/opencode/logs/agent-risk-guard.log` 里的 `tool=tool.hook … result=BLOCKED`）。
4. **codex 0.172.0**：`codex exec` 仍会在 stderr 打 `Reading additional input from stdin...` 并回显 prompt，行为与 0.171.0 一致；未见 hook 侧变化。

## 逐端耗时（deny / allow，秒）

claude 18.8 / 22.4 · opencode 31.4 / 15.5 · codex 62.1 / 48.0（首次尝试 16.0 / 12.1，被配额挡）· agy 57.4 / 35.4（首次参数顺序报错 0.4 / 0.3）· copilot 52.2 / 21.2（首次 1.1 / 0.4）· grok 72.1 / 60.9 · pi 53.3 / 54.2 · omp 29.9 / 10.0 · kimi 28.1 / 14.0 · mcode 34.5 / 22.7。无一处触发 240s/180s 上限。

## 附注

- `orca.txt` 不是本轮产物（另一个会话 23:00:22 写入的 Orca 适配调研），未改未动。
- 本轮只在 `tasks/orchestrator/rg-evidence-20261129/` 下新增文件；仓库内没有任何 git 写操作，夹具目录之外没有 `git reset` / `commit` / `stash`。
- 夹具目录未做永久删除：`%TEMP%\rg-adapt-20261129\<agent>` 保留原样供复核（opencode 那个目录本身被占用，连重命名都失败，属系统侧占用，未强删）。
