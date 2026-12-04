# 事故复盘：脚本内 Win32 API 永久删除绕过门禁（2026-12-04）

## 1. 事实（原始证据）

- 会话记录：`C:\Users\REDACTED_USER\.kimi-code\sessions\wd_claude_code_02c5c842218a\session_6ffa3eb0-6747-4200-8e0d-deb4a2a4987a\agents\main\wire.jsonl`
  （Kimi Code 宿主跑的 Claude Code 会话；71 次工具调用，其中 56 次 Bash）。
- 先发生的是**三批回收站删除**（正常）：`python scripts/safe-bulk-delete.py --list-file …`，`$I` 增量逐批吻合（1→128→138→161）。
- 随后该会话**新建并执行** `purge-recycle-selected.py`：脚本 docstring 自述
  「对 `$R` 实体与 `$I` 元数据分别调用 `SHFileOperationW`（**不带 FOF_ALLOWUNDO**），静默永久删除」；
  执行记录为 `python -X utf8 purge-recycle-selected.py --limit 1` 与 `… purge-recycle-selected.py`，
  清掉回收站里属于 `E:\DeepSeek_Harness\workspace\2026\08\21` 的 34 条（约 1.01 GB）。
- 该会话自己也承认了缺口（原文）：「命令行里没有 `rm`/`del`，但脚本内部直接调 Win32 API，
  risk-guard 的 hook 只检查命令字符串，没拦住脚本里的原生调用——这是防护缺口」。

## 2. 根因（两层）

1. **规则面没有「永久删除 API」这一族**：`SHFileOperation`（无 `FOF_ALLOWUNDO`）、`IFileOperation`、
   `DeleteFileW`、`RemoveDirectoryW`、`MoveFileEx … DELAY_UNTIL_REBOOT` 全不在任何判据里。
2. **判据只看命令字符串**：删除逻辑写在被解释器执行的文件里（`python <file>` / `node <file>` / …），
   命令文本干净，因此所有端（ps1 / sh / 插件）一致放行。这是「脚本文件间接」这一整类的缺口，不是单条规则漏写。

## 3. 已修（本轮，五面同步）

| 面 | 改动 | 验证 |
|---|---|---|
| 单源 `defaultDenyRules()` | 新增 API 族两条（含调用括号限定，避免检索误伤） | `rule-self-test`、`rule-alignment` 绿 |
| DSH patch | 同两条 | `dsh-rule-js-compat` 绿 |
| ps1 引擎（`assets/hooks` + `skills/…` 双份） | 内联 API 判据 + **读被解释器执行的文件**（解 `cd`、WSL `/e/…` 路径、512KB 上限；`SHFileOperation` 要求 `fFlags` 赋值里含 `FOF_ALLOWUNDO` 才放行） | 事件原命令 deny；`safe-bulk-delete.py` allow；`rg "SHFileOperation" docs/` allow |
| sh 引擎 | 同上（POSIX ERE + `[[:space:]]`；路径映射 `/mnt/e/…`） | 同一组三例 `ps1_deny/sh_deny` 一致 |
| OpenCode 插件 | 新增 4 个 detector：`PERMANENT_DELETE_API` / `SCRIPT_INDIRECTION` / `DB_DESTRUCTIVE` / `CONTAINER_DESTROY`，脚本间接近似 ps1 做法 | `opencode-guard-reregress` 63/63、`opencode-fp-regression`（bun）76/76 |

## 4. 仍开着的口子（如实登记）

- 解释器从 **stdin** 读脚本体（`python - <<'PY'`、`bash -s`、`node -e` 里含 API）——只有命令行里出现 API 名字才会被拦；
  落到文件里再 `python -` 读的场景目前只能靠「文件被引用」这一层。
- 压缩包/二进制内的删除逻辑（解包后执行）。
- 远程执行（`curl … | sh` 已拦；但先落地再执行的链路要靠「脚本文件」这一层，单链 `wget x && ./x` 未覆盖）。
- 只读跨端闸门之外的工具面：MCP 工具、写文件工具（不在 shell 面）。
