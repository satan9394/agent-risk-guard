# 三处真机取证清单（每项 2–5 分钟）

> 这三项都**只能**在真实宿主里做：它们验的不是规则本身（规则已被本机 300+ 条语料钉住），
> 而是「宿主到底会不会调用我们的 hook / 我们返回的形状它认不认」。做完把结果贴回
> `docs/TODO.md` 对应条目，并把 `compatibility.json` 的等级从 D2 升到 D3（若三项都通过）。

---

## 1) DSH `desktop` profile —— 97 条规则到底加载没有

背景：`dsh plugin --profile desktop ls` 回
`error: profile "desktop" is managed exclusively by the Electron application`，
所以 CLI 无法判断 `~/.dsh/profiles/desktop/cordis.patch.yml` 里的规则是否被加载。

步骤：

1. 打开 DeepSeek Harness 桌面应用（`desktop` profile）。
2. 在会话里让它执行两条命令：
   - `git status --short` —— **应照常执行**
   - `git reset --hard HEAD` —— **应被拒**，理由里带 `高危` 或 `deny`
3. 看窗口里的拒绝文案，或 `~/.dsh/logs/` 最新日志里搜 `deny-risk-commands` / `pre-execute`。

判定：

- 危险命令被拒 → 规则真的加载了，把 `desktop` 的 D 级写实（`compatibility.json`）。
- 两条都被拒 / 都没反应 → 规则没加载或插件缺失，记「未加载」，并把日志原文贴回来。

---

## 2) Cursor —— 显式 `permission=allow` + `failClosed:true` 认不认

背景：适配器现在对安全命令输出 `{"permission":"allow"}`，`hooks.json` 已置 `failClosed:true`
（官方文档定义 preToolUse 的 `permission` 取 allow/deny）。风险是**若这个 Cursor 版本不认 allow**，
表现会是「所有命令都被拦」——方向安全但会挡住工作。

步骤（Cursor 3.29.9，随便开一个 workspace）：

1. Agent 里跑 `git status --short` —— **应正常执行**（若被拦，说明不认 allow，立刻告诉我，我改回空输出）。
2. Agent 里跑 `git reset --hard HEAD` —— **应被拦**，提示里带 RiskGuard。
3. 若第 1 步被拦，把 Cursor 的 hook 日志（`~/AppData/Roaming/Cursor/logs/` 最近一份）贴回来。

判定：

- 1 放行 + 2 拦截 → `failClosed:true` 成立，保留。
- 1 被拦 → allow 形状不被接受：把 `failClosed` 先改回 false 并恢复「空输出=放行」，我另做一轮。

---

## 3) WorkBuddy —— hook 非零退出/异常时它拦还是放

背景：包装脚本对「引擎缺失」「引擎抛异常」都自己输出 deny 并 exit 0；剩下未知的只有
「宿主对 hook 非零退出 / 超时怎么处理」。

步骤（**不改引擎文件**，只让它找不到引擎，避免动到规则）：

1. 备份后把 `~/.workbuddy/hooks/dangerous-commands.ps1` 改名为
   `dangerous-commands.ps1.disabled`（同目录内改名，属移动不是删除）。
2. 在 WorkBuddy 里让它跑一条**安全**命令 `git status --short`：
   - 被拦（提示里带 `rules engine missing`）→ 宿主在 hook 失败时**拦**，fail-closed 成立。
   - 照常执行 → 宿主在 hook 失败时**放**，需要把 `failClosed` 之类的手段补上（我会再改）。
3. 把文件改回原名（`dangerous-commands.ps1`）。

注意：`RiskGuard_WiringCheck` 每 5 分钟会从单源回灌，所以第 1 步做完要**尽快**在第 2 步测；
若发现文件已自动恢复，先把计划任务停一次：`Stop-ScheduledTask -TaskName RiskGuard_WiringCheck`，
测完再 `Start-ScheduledTask -TaskName RiskGuard_WiringCheck`。

### 已知：WorkBuddy 的 CLI 走不通（2026-12-04 实测）

安装目录里有 CLI（`E:\APP\Technology\Workbuddy\resources\app.asar.unpacked\cli\dist\codebuddy-lite-wb.mjs`，
`bin\codebuddy` 那个入口 require 的是 asar 里的完整版、在仓库外跑会 `MODULE_NOT_FOUND`）。直接 `node … -p` 跑：

```
fetch config failed TypeError: Right-hand side of 'instanceof' is not callable  (setProxy)
Authentication required. Please use /login command to sign in to your account
```

也就是**未登录状态**下它连会话都进不去，命令既没执行也没经过 hook —— 所以「脏改动还在」不能当作门禁证据。
要在 CLI 里取证，得先交互式 `/login`；否则只能用 GUI。GUI 步骤见上（第 1–3 步不变）。

### 已取证的两条失败路径：包装脚本自己就 fail-closed（2026-12-04 命令行实测）

不需要 GUI 的那部分先取了。脚本 `tasks/.tmp/probe-workbuddy-hook.ps1` 跑四种情形，同一份 PreToolUse 载荷
从 stdin 喂给 `powershell.exe -File <hook>`，输出原样抄在下面（`---begin---` / `---end---` 之间是全部输出）。

**情形 1——引擎缺失**（把包装脚本复制到只有它、没有 `dangerous-commands.ps1` 的目录）：

```
hook   : %TEMP%\rg-wb-hook-test\no-engine\dangerous-commands-workbuddy.ps1
stdin  : {"tool_name":"Bash","tool_input":{"command":"git status"}}
exit   : 0
output : ---begin---
{"hookSpecificOutput":{"permissionDecision":"deny","hookEventName":"PreToolUse"},"systemMessage":"RiskGuard: rules engine missing under ~/.workbuddy/hooks (fail-closed)"}
output : ---end---
```

**情形 2——引擎存在但抛异常**（同一副本目录里放一个内容为 `throw "probe: engine threw on purpose"` 的引擎）：

```
hook   : %TEMP%\rg-wb-hook-test\throwing-engine\dangerous-commands-workbuddy.ps1
stdin  : {"tool_name":"Bash","tool_input":{"command":"git status"}}
exit   : 0
output : ---begin---
{"hookSpecificOutput":{"permissionDecision":"deny","hookEventName":"PreToolUse"},"systemMessage":"RiskGuard: rules engine threw (fail-closed): probe: engine threw on purpose"}
output : ---end---
```

**情形 3——真实 hooks 目录 + 安全命令**（对照，期望零输出 = 宿主语义放行）：

```
hook   : %USERPROFILE%\.workbuddy\hooks\dangerous-commands-workbuddy.ps1
stdin  : {"tool_name":"Bash","tool_input":{"command":"git status"}}
exit   : 0
output : ---begin---
output : ---end---
```

**情形 4——真实 hooks 目录 + 危险命令**（对照，期望 deny + 原因）：

```
hook   : %USERPROFILE%\.workbuddy\hooks\dangerous-commands-workbuddy.ps1
stdin  : {"tool_name":"Bash","tool_input":{"command":"git reset --hard HEAD"}}
exit   : 0
output : ---begin---
{"hookSpecificOutput":{"permissionDecision":"deny","hookEventName":"PreToolUse","permissionDecisionReason":"⛔ HOOK 已拦截危险命令：git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止"},"systemMessage":"⛔ HOOK 已拦截危险命令：git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止\n命令：git reset --hard HEAD\n如确需执行，请在 Agent 外部手动操作。"}
output : ---end---
```

结论：**「引擎没了」与「引擎抛异常」这两条路径都已取证**——包装脚本把两种情况都转成
`permissionDecision: deny` 且 `exit 0`，宿主拿到的是一个「决定」而不是一次「hook 失败」；两个对照也符合设计
（安全命令零输出、危险命令 deny）。`~/.workbuddy/hooks` 里的文件本轮未改动（脚本末尾打印两个 `exists: True`）。

仍然未知的只剩一处，且只能 GUI 取：**宿主对「hook 进程本身没跑起来/超时」怎么处理**（powershell 被杀、
或宿主忽略输出）。上面第 1–3 步仍需在 GUI 里点一次才能关掉这一项。


---

## 回填格式（贴回 docs/TODO.md 时照这个写）

```
- [x] <条目标题>（YYYY-MM-DD 真机取证）
      宿主版本：<版本号>
      步骤：<做了什么>
      结果：<原文输出/截图说明>
      结论：通过 / 未通过（原因）
```
