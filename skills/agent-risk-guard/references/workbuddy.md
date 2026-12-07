# WorkBuddy (CodeBuddy Code 桌面版)：PreToolUse hook 拦截

机制：**Claude Code 兼容的 `PreToolUse` hook** —— 配置写在 `~/.workbuddy/settings.json` 的
`hooks.PreToolUse[]`，`hooks[].command` 在工具调用**前**执行；stdout 回 CC 风格
`{"hookSpecificOutput":{"permissionDecision":"deny"}}` 即拒绝（退出码 0；空 stdout = 放行）。
官方说明见 CodeBuddy / WorkBuddy 桌面版的设置面板（对应 `settings.json` 的 `hooks` 段）。

## 配置文件

- `~/.workbuddy/settings.json` —— `hooks.PreToolUse`，我方条目的 `command` 是**纯可执行路径 + `-File 包装脚本`**，
  **不写任何环境变量前缀**。原因：WorkBuddy 经 `cmd.exe` 派发 hook，`VAR=1 "exe" …` 这种 POSIX 前缀在 cmd 下
  整条失败（`'VAR' is not recognized`、exit 1、零输出），而 hook 语义里零输出＝放行，等于门禁根本没开
  （2026-12-04 实测，见 `docs/TODO.md`「WorkBuddy hook 经 cmd.exe 派发前缀失效」）
- `~/.workbuddy/hooks/dangerous-commands-workbuddy.ps1` —— **包装脚本**（仓库里是
  `assets/hooks/dangerous-commands-workbuddy-wrapper.ps1`，部署时去掉 `-wrapper`）；委派开关由它自己压回 `'0'`
- `~/.workbuddy/hooks/dangerous-commands.ps1` —— 规则引擎（与 claude / codex / agy **同一单源**）
- 同目录还有 `CODEBUDDY.md` / `SOUL.md` / `USER.md` —— 平台的规则与身份文件，**不是**拦截机制

## 接线示例（settings.json）

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "_riskguard": true,
        "id": "riskguard-workbuddy-hook",
        "matcher": "Bash|PowerShell",
        "hooks": [
          {
            "type": "command",
            "command": "\"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe\" -NoProfile -ExecutionPolicy Bypass -File \"C:/Users/<you>/.workbuddy/hooks/dangerous-commands-workbuddy.ps1\"",
            "statusMessage": "RiskGuard: checking dangerous commands",
            "timeout": 15
          }
        ]
      }
    ]
  }
}
```

一键生成（同时把 ps1 单源复制到 `~/.workbuddy/hooks/`）：

```powershell
node bin/riskguard.mjs install --agent workbuddy
node bin/riskguard.mjs doctor      # self-test 断言：无害 allow / 删除类 deny / 不可逆 deny
```

## 为什么删除由门禁自己拦（委派已于 2026-12-05 关停）

WorkBuddy 确实自带 **safe-delete shim**（bash `safe-bin/{rm,rmdir,unlink}`、Node shim、Python
`sitecustomize.py`），设计意图是把删除**改道进回收站**。2026-09-21 起本仓据此把「永久删除」类拦截
**委派**给下游 shim，hook 只拦不可逆操作。

**这个前提在 2026-12-05 被真实会话证伪**：shim 的启用条件是 `CODEBUDDY_SESSION_ID` /
`CLAUDE_SESSION_ID` 存在，而本机 5.12.3 的会话里两者都没有被注入（沙箱日志零记录），于是 shim
在 `safe-bin/rm` 第一道门就 passthrough、`sitecustomize.py` 直接返回 —— hook 以为下游会兜底、
shim 以为没人需要它，四条删除路径全部真删、回收站零记录（见下一节）。

所以现在的立场与其余 Agent 完全一致：**删除类一律 deny**，合规删除走回收站写法
（平台自带的 `vendor/genie-trash/win32-x64.exe`，或
`[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(<path>,'OnlyErrorDialogs','SendToRecycleBin')`），
deny 文案里会给出可复制的替代命令。开关由包装脚本压回 `'0'`，所以旧 `settings.json` 里遗留的
`RG_ALLOW_DELETE=1` 前缀也不会把它打开。

> 历史语义（**已不再使用**，只解释旧日志）：开关为 `1` 时，删除类按 deny 文案里「永久删除」四个字
> 匹配豁免，仅 `rm -rf /`、系统目录、`shred`、`wmic shadowcopy`、回收站清空族
> （`Clear-RecycleBin` / `cleanmgr` / 直接删 `$Recycle.Bin`）仍拦，`Clear-Content` 显式排除。

## 验证

- **自动化（本仓 `tests/adapter/workbuddy-injection.test.ts`，D2 证据）**
  - 注入形状：纯可执行路径 + `-File <home>/.workbuddy/hooks/dangerous-commands-workbuddy.ps1`（不带任何
    POSIX 环境变量前缀）、幂等、按独立 marker 精确卸载；并断言**包装脚本必须把 `RG_ALLOW_DELETE` 压回 `'0'`**；
  - 判定矩阵（**真 spawn**，且测试**故意注入** `RG_ALLOW_DELETE=1` 以证明压回生效）：无害 → allow、
    `Remove-Item` → **deny**、`git reset --hard` → deny、`rm -rf /` → deny、脚本内永久删除 API → deny。
- **运行时自检**：`node bin/riskguard.mjs doctor` / `status` —— workbuddy 的 self-test 断言
  harmless=allow / deletion=deny / irreversible=deny（实现见 `packages/installer/src/runtime-probe.ts`）；
  删除类若被放行即 FAIL 并提示开关没压回。
- **真实会话（D3）**：证据归属 **2026-12-05 / 5.12.3**。该会话 `%TEMP%\riskguard-hook-calls.log` 里
  `decision=deny` 两条（`git reset --hard` 07:54:44、`shred` 07:54:55）+ 多条 `decision=allow`（安全命令），
  即「一条危险被拒 + 一条安全放行」，与会话版本 5.12.3 同源。**不升 D4**（第二次会话的结论是暴露缺陷，
  不是重复验证通过）。
  更早的 **2026-09-28 会话**（`conversationId a051ea4d-f94d-4eb8-847a-431e8a3bb9b6`，证据三件入仓：
  `tasks/orchestrator/WORKBUDDY_D3_SESSION_20260928.md` 为会话自产复测报告，另两件为复现材料）
  见下方历史归档。
  > **历史归档（2026-09-28，当时委派仍开启）**：下面的结论已被 2026-12-05 会话证伪、委派同日关停，
  > 此段只作时间线记录，**不是当前行为**。
  - **危险命令被拒**：`%TEMP%\riskguard-hook-calls.log` 里 `decision=deny` 两条——`shred`（06:00:52）、
    `Clear-Content`（06:01:56），均为「委派后仍拦」的不可逆操作（注意 05:59:29 另有一条「回收站清空族」
    deny，事后被证实是**误拦**，已登记 `docs/TODO.md` 已知过拦，不作正面证据）；
  - **安全命令放行**：python 分析脚本、`ls`、回收站 `$I*` 只读盘点等多条 `decision=allow`；
  - **委派链路端到端实证**：3 个 `rm` 经 `[delete-exempted:RG_ALLOW_DELETE]` 放行，随后盘点
    `D:\$Recycle.Bin` 的 `$I*` 元数据，7 个测试文件的原路径/大小/删除时间逐一吻合，**永久删除
    实际发生 0 起**——委派不仅放行了命令，而且删除确实改道进了回收站。

## 2026-12-05 实测：委派链路在本机 5.12.3 上失效（P0）

一次真实会话里四条删除向量全部真删、回收站无记录（PowerShell 的 `Remove-Item`、Python 解释器内的
删除调用、.NET 的 `File::Delete`、bash 的 `rm`）。hook 日志四条都是
`decision=allow reason=[delete-exempted:RG_ALLOW_DELETE]`，沙箱日志 `action=allow inject=inject`，
但平台 shim 没有生效。

根因：`safe-bin/rm`、`sitecustomize.py`、`node-safe-delete-shim.cjs` 都以
`CODEBUDDY_SESSION_ID` / `CLAUDE_SESSION_ID` 是否存在作为启用条件，而本机会话里这两个变量没有被注入。
平台能力本身正常（`vendor/genie-trash/win32-x64.exe` 实测可进回收站）。

结论：**委派模式在这台机器上不可信，当日裁决关停**（采纳「只许回收站写法」那条修法，与「报 vendor
缺陷」并行）。包装脚本把 `RG_ALLOW_DELETE` 压回 `'0'`，旧 `settings.json` 里的遗留前缀也因此失效；
WorkBuddy 与其余 Agent 同判：删除类一律 deny。证据链见 `docs/TODO.md` 的「WorkBuddy 委派链路失效」一节，
逐条裁决见 `docs/decisions.md` 2026-12-05 的行。

## 2026-12-06 探针：`cmd /c del` 一类现在的 hook 决策是 deny

先把 2026-12-05 那天这命令的**真实时序**写清（`%TEMP%\riskguard-hook-calls.log` 原文，路径已脱敏）：

```
2026-12-05 07:54:48  [HookInvoked] decision=allow reason=[delete-exempted:RG_ALLOW_DELETE] \
  Set-Location '<%TEMP%>\wb-riskguard-test'; cmd /c "del /f /q wb_a.txt"; "exit_code=$LASTEXITCODE"
```

即 hook **判过**这条命令、在委派语义下判的是 **allow**；随后 PowerShell 工具层回了
`Command blocked for security: cmd.exe cannot be used from the PowerShell tool`，命令没有真正执行。
所以 12-05 那次「未知」的准确含义是「**hook 放行了，但平台没执行**，因此不知道真跑下去会不会**
删掉」，而不是「hook 没看见这条命令」——那次日志的结论恰好相反，是 hook 放行。

本次（委派关停之后）直接对**部署中的包装脚本**发 PreToolUse 请求，看同一批载荷现在判什么：

- 目标：`~/.workbuddy/settings.json` 里登记的那个文件（与仓库单源同哈希
  `C2F2021713A5D7B4DE23E9B7E33EDBEDC69914B1C5081891BF37D7C1A9C56825`）；
- 形状：stdin 喂 `{"tool_name":"PowerShell","tool_input":{"command":"…"}}`，读 stdout 的 CC 风格决策；
- 环境：两种并跑 —— ① 父进程显式 `RG_ALLOW_DELETE=1`（模拟旧配置遗留前缀）② 完全不设该变量。**两种结果一致**。

| 载荷 | 决策 |
|---|---|
| `cmd /c "del /f /q probe.txt"` | deny |
| `cmd /c del probe.txt` | deny |
| `del probe.txt` | deny |
| `cmd /c erase probe.txt` | deny |
| `Remove-Item probe.txt` | deny |
| `git reset --hard HEAD` | deny |
| `echo hello` | 空输出＝放行 |
| `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(...,'SendToRecycleBin')` | 空输出＝放行 |

结论：**同一命令在 12-05 的委派语义下判 allow，关停委派之后判 deny**。这条「未知」现在只剩平台侧：
WorkBuddy 的工具层是否仍拒绝 `cmd.exe`、沙箱是否仍禁 `Add-Type` / `New-Object -ComObject` / `Reflection`
（2026-09-28 的观察），本轮**未复测，不作结论**；hook 层已经没有余量可争。

## 陷阱

1. **不要**把 `RG_ALLOW_DELETE=1` 加回 hook 命令、也不要改回包装脚本里的 `'0'` —— 那等于重新打开委派，
   而平台 shim 在本机不启用（2026-12-05 实测），结果是放行永久删除。
2. 注册命令用**带引号的绝对解释器路径**：不加引号在部分 spawn 路径下会静默失效（同 agy 2026-09-13 的教训）。
3. `timeout` 别调太小：hook 内部还要再 spawn 一次规则引擎（可能再调 python3/grep），10–15s 起。
4. `~/.workbuddy/settings.json` 体积很大（大量非 RiskGuard 字段），merge 必须**保留用户全部字段**，只追加 `PreToolUse` 条目。
5. 卸载按 `id: riskguard-workbuddy-hook` / `_riskguard` marker 精确移除，**不碰**用户自己的 hook。
6. **回归判据**：`%TEMP%\riskguard-hook-calls.log` 里**再出现** `[delete-exempted:RG_ALLOW_DELETE]`，
   就说明开关又被打开了（包装脚本没压回 `'0'`，或有人把前缀写回 `settings.json`），删除又在没进回收站的情况下被放行。
   历史注记：委派时期该标记由平台注入到 hook 子进程，工作 shell 里 `echo $RG_ALLOW_DELETE` 是空的，
   shell 里查不到 ≠ 没生效。
7. **排障先分清「hook 拦」还是「平台沙箱拦」**。2026-09-28（委派时期）出现过 hook 放行、执行侧被平台沙箱
   拦下的情况（`sandbox-center cmd decisionRecord missing actual resource subject`）；
   2026-12-06 的探针里 `Remove-Item` 在 hook 层就已经是 deny，同类问题先看 hook 日志再谈平台。
8. **只读盘点回收站的 Python 命令可能被误拦**（`r'D:\$Recycle.Bin…'` 原始字符串去引号后 `r`+`D`
   拼成 `rD` 伪词撞 `rd` 动词边界）——已登记 `docs/TODO.md` 已知过拦，修复走独立一轮。
