# 仓库脱敏（身份路径）

本仓库是**公开仓库**，而 `docs/` 与 `tasks/orchestrator/` 里保存了大量真实会话原文与取证输出。
这些原文里出现过的本机路径（`C:\Users\<真名>\…`）属于要脱敏的内容：它不是假数据，是本机身份。

脱敏只处理**路径里的身份段**，不动证据本身——命令原文、拒绝文案、`M tracked.txt` 这些判据一个字都不改。

## 1. 替换 token

一共三种 token（`REDACTED_USER` / `REDACTED_USER~1` / `REDACTED_USER%7E1`），覆盖用户名与主机名；
只替换路径里的**名字段**，保留前置形态，证据仍然可读：

| 形态 | 场景 | 脱敏后 |
|---|---|---|
| `C:\Users\<name>\…` | Windows 反斜杠 | `C:\Users\REDACTED_USER\…` |
| `C:/Users/<name>/…` | Windows 正斜杠（hook 注册里常见） | `C:/Users/REDACTED_USER/…` |
| `/c/Users/<name>/…` | Git Bash | `/c/Users/REDACTED_USER/…` |
| `/mnt/c/Users/<name>/…` | WSL | `/mnt/c/Users/REDACTED_USER/…` |
| `C:Users<name>.claudehooks…` | **反斜杠被 POSIX shell 吃掉**的教学案例 | `C:UsersREDACTED_USER.claudehooks…` |
| `<name>`（裸） | 正文里直接点名 | `REDACTED_USER` |
| `USERN~1` / `USERN%7E1`（8.3 短名及其 URL 编码） | `$env:TEMP` 以短名展开 | `REDACTED_USER~1` / `REDACTED_USER%7E1`（**带后缀，不与长名收敛**） |
| `D:\<个人目录>\…` | 与仓库无关的个人路径 | 手工替换成 `REDACTED_PERSONAL`（**无闸门，见下方残余风险**） |

「反斜杠被吃掉」这一形态**必须保持被吃**：那是 2026-10-27 那轮 fail-open 的原始判据
（`-File` 收到 `C:Users…` → `exit 127` → 判定被丢弃 → 命令照跑）。把它「修好」等于改证据。

## 2. 明确不脱敏的东西

| 内容 | 位置 | 为什么不处理 |
|---|---|---|
| git 作者身份 | `.mailmap` | 那是 170+ 笔提交的归并键，改了会让同一作者裂成两个 |
| 公开安全联系邮箱 | `SECURITY.md` | 公开仓库的安全披露渠道，删了等于无法上报漏洞 |
| GitHub handle | 全仓 | `satan9394` 本来就是公开标识 |
| **git 历史** | 所有历史提交 | 历史里已有旧用户名。改写历史要 force push，本仓库禁止；要彻底干净只能新建仓库迁移，属破坏性操作，需单独决策（`docs/TODO.md` 有登记） |

## 3. 闸门：两层判据

`node scripts/check-redaction.ts`（CI 与本地都跑）：

- **形状层**（处处生效）：出现 `…/Users/<名字段>` 且名字段不是公认占位符 → 报错。
  这一层与「当前机器是谁」无关，所以 CI runner（user 恒为 `runner`）也能拦住
  「文档里又写进了别人的真实用户名」。
- **身份层**（仅本地，`CI` 环境变量为空时生效）：当前机器的用户名 / 主机名逐字节出现 → 报错。

> ⚠ 边界：**身份层在 CI 天然失效**。CI 上只有形状层在跑，别以为 CI 兜住了身份泄露。
> 本机跑 `node scripts/check-redaction.ts` 才是完整的两层。

公认占位符（不报）：`REDACTED_USER`、`Public`、`Default`、`me`、`x`、`test`、`fake`、`…`/`...`、
`<任意>`、`%VAR%`、`$VAR`、`{var}`、`~`。测试夹具里长期使用的 `C:\Users\x` / `C:\Users\fake`
属于这一类。

文件级白名单在 `scripts/check-redaction.ts` 的 `ALLOW_FILES`，**当前只有 1 条**：
`tests/product/redaction-gate.test.ts`（本闸门自己的负向用例，必须含一个非本机用户名；理由写在代码注释里）。
加白等于承认某个文件可以保留真实身份路径，必须同时写理由。

## 4. 用法

```powershell
node scripts/redact-paths.ts            # 只读：列出命中（规则名 + 次数，不打印身份值）
node scripts/redact-paths.ts --write    # 原地替换
node scripts/check-redaction.ts         # 闸门：0 = 干净，1 = 有未脱敏内容
```

**取证时先跑闸门**：新写的证据文件在提交前过一遍 `node scripts/check-redaction.ts`，
命中就 `node scripts/redact-paths.ts --write`。这样证据从落盘那一刻起就是脱敏形态。

## 5. 实现要点（改这个脚本前先读）

- **身份值不写进仓库**：`scripts/redaction-rules.ts` 在运行时从 `os.userInfo().username` /
  `os.hostname()` 现取，连 8.3 短名也是现算的。把用户名硬编码进脚本等于再泄露一次，
  规则名与日志里也刻意不带身份值。
- **字节安全**：读写都走 `latin1`（字节↔字符一一对应）。取证原文里的乱码（`⛔` 显示成 `�?`、
  非法 UTF-8、BOM）**一个字节都不会变**——改成「读 utf8 再写回」会把不可解码的字节洗成 U+FFFD，
  那就等于篡改证据。
- **一行一判**：检查器按行扫，命中报 `file:line`，与原文行号一致。
- **回退会被测试抓住**：`tests/product/redaction-gate.test.ts` 用 5 个用例覆盖 6 类断言
  （干净通过 / 别人名字必红 / 身份层独立 / 四形态替换 / 反斜杠被吃保持被吃 / 邮箱不误判）。
- **残余风险（诚实登记）**：① 与仓库无关的**个人目录**（`D:\<个人目录>\Documents\…`）只能靠人工判断，
  形状层只认 `…/Users/<名字段>`，闸门不会为它变红；② 只看 `TEXT_EXT` 白名单里的扩展名，
  用 `.log` / `.jsonl` / `.patch` 之类新后缀写证据会绕过闸门；③ 形状层对 Windows 路径已大小写不敏感，
  但 `REDACTED_PERSONAL` 这类手工 token 名字写错（如全小写）不会被认出来。
