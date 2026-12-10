# 文档台账纠偏 2026-12-10（零规则 / 零引擎 / 零断言改动）

> 触发：`docs/TODO.md` 的「文档过期」待办（2026-12-04 登记）与「Codex 双注册未合并」旧账（2026-11-02 登记）。
> 做法：只读核对磁盘与源码 → 改注释/参考文档 → 台账与 CHANGELOG 同步。**未改任何正则、任何引擎、任何断言。**
> 验证：本会话先被权限拒绝、后拿到 shell 权限，全部闸门与全量回归**实跑通过**（见 §3，都是本机原始输出）。

## 1. 三处与磁盘事实相反的记载

### ① DSH 插件的失败语义（5 个文件同一句）

原句（`assets/dsh/deny-risk-commands.patch.yml` 第 7–9 行等）：

> 插件用 JS `new RegExp(re, 'i')` 编译，PCRE 内联标志（(?m)/(?s)/(?i)）会让整个 apply() 抛 SyntaxError、
> 插件整行不激活 → 门禁静默 fail-open（2026-11-12 实测）。

实读 `E:\DeepSeek_Harness\plugins\deny-risk-commands\index.js`：

- 第 27–36 行 `buildRegExp()`：把规则**开头**的 `(?ims)` 解析成 JS flag（`(?m)^x` 在插件里可用）；
- 第 67–77 行 `apply()`：`for (const rule of config.rules)` 里逐条 `try { rules.push(...) } catch { logger.warn('rule skipped (invalid pattern …)') }`
  —— 单条失败只丢该条，**不连坐整个插件**；
- 三个 profile 的 `package.json` 均为 `"deny-risk-commands": "link:E:/DeepSeek_Harness/plugins/deny-risk-commands"`
  （`~/.dsh/profiles/{web,headless,acp}/package.json`），改源码即生效，不存在「跑的是旧副本」。

改后口径：**闸门不变**（规则集仍须整体通过裸 `new RegExp(re,'i')`，因为被跳过的那条规则本身就是 fail-open）；
新增的两句事实是「开头的 `(?ims)` 会被转换」与「坏规则只跳过该条并告警」。改动文件：
`assets/dsh/deny-risk-commands.patch.yml`、`skills/agent-risk-guard/assets/dsh/deny-risk-commands.patch.yml`（逐字镜像）、
`skills/agent-risk-guard/references/dsh.md`、`packages/installer/src/deploy.ts`（注释）、
`tests/adversarial/dsh-rule-js-compat.test.ts`（头注释 + 断言文案）。

### ② Codex「hooks.json 双注册未合并」

实读 `~/.codex/hooks.json`（39 行）：`PreToolUse` 下 `Bash` 与 `apply_patch` 两个 matcher 各挂一条
`powershell.exe … -File "<home>\.codex\hooks\dangerous-commands.ps1"`，2026-11-02 复核时那条
`_riskguard` 的 `node … pre-tool-hook.ts` 已不存在。`~/.codex/config.toml` 里 `hooks` 的 21 处命中**全是
`[hooks.state]`** 运行态键，没有内联 `[[hooks.PreToolUse]]`。⇒ **单引擎（ps1）+ 单注册面（hooks.json）**，
「每次 Bash 跑两遍」不成立。

### ③ `ops_bash` 的覆盖面记少了（安全方向上更该改的一侧）

`skills/agent-risk-guard/references/dsh.md` 原表写 `ops_bash` = 「❌ 不生效（插件只匹配 `pwsh`/`bash`）」，
并称「唯一的缺口是 `ops_bash`」。而 `index.js` 第 47–65 行的 `argsOf()` / `isShellCall()` 是**结构性判据**：
只要 `arguments.command` 是字符串就按执行器处理，例外表 `DEFAULT_NON_SHELL_TOOLS` 默认只有 `str_replace_editor`。
即 2026-11-12 补齐后 `ops_bash` **已经过闸**（`docs/TODO.md` 同日条目也是这么写的，两份文档彼此矛盾）。
现改为 ✅ 生效，并注明本机 `dsh-ops` 的 `global.bash: false` 只是当前选择、不再是规避手段；
真的缺的是一次 `ops_bash` 实跑的拒/放原文（仍是 `docs/TODO.md` 里的待取证项，未伪造成已取）。

## 2. 没有做的事（以及为什么）

- **不改历史账本**：`docs/decisions.md` 2026-11-12 行、`CHANGELOG.md` 2026-11-12 / 09-30 条目照原样保留
  （当时插件确实是裸 `new RegExp`，历史陈述为真）。
- **不动 `packages/installer/compatibility.json`**：它 2026-11-12 那段 note 还写着「ops_bash 是缺口」，
  但该文件属包文件、`docs/TODO.md` 已有「随下次版本刷新同步」的登记，本轮不夹带（避免把包版本搅进纯文档切片）。
- **不加新测试**：新增测试必须在能跑的环境里证明「回退即红」（硬约束 7），本会话没有 shell，不写无法验证的测试。

## 3. 实测结果（2026-12-10 07:2x–07:5x，本机 pwsh 7）

```text
node --test tests/adversarial/dsh-rule-js-compat.test.ts   → pass 4 / fail 0   exit 0
node --test tests/adversarial/rule-alignment.test.ts      → pass 1 / fail 0   exit 0
node scripts/check-decisions-log.ts                       → OK: 覆盖全部 10 个已发布版本  exit 0
node scripts/check-decisions-row.mjs                      → OK（CHANGED_FILES 注入 7 个文件，其中代码 4 个）  exit 0
node scripts/generate-agent-security-matrix.ts --check    → OK: docs/generated/agent-security-matrix.md up to date  exit 0
node scripts/check-compatibility-docs.ts                  → OK（D0–D4 措辞，44 份文档无遗留术语）  exit 0
node scripts/check-redaction.ts                           → OK: 513 个文本文件，0 命中（形状层 + 本机身份层）  exit 0
pwsh -File scripts\riskguard-wiring-check.ps1             → 巡检通过：全部接线在位且哈希一致  exit 0
                                                            （acp/desktop/headless/web 四 profile 各 127 条逐条一致；
                                                             「skill 内 dsh patch == assets 单源」也 PASS）
& .\test-all.ps1                                          → 全部测试通过（末尾 exit 0）
```

`test-all.ps1` 明细：ps1 hook 七套在 powershell 与 pwsh 各一遍，148/148、20/20、32/32、59/59、119/119、28/28、6/6；
sh 四套 171/171、40/40、208/208、34/34；node 各套（policy-engine / normalize / junction / fuzz /
decision-parity / redact-parity / 适配器 / adversarial / compatibility / conformance / privacy）全 PASS。
`test-all.ps1` 第 131–136 行：`$fails -gt 0` 才 `exit 1`，末行打印「全部测试通过」即 `$fails = 0`。

## 4. 一个与改动无关的观察

`git status` 里 `scripts/register-wiring-check-task.ps1` 的改动**不是本轮做的**（本轮只动上面列的文件），
按「不动别人未完成的工作」保持原样。

## 5. 第二切片：巡检的换行假警报（`scripts/riskguard-wiring-check.ps1`）

### 5.1 改了什么

- `Get-NormHash`（原先只给 skill 镜像用、定义在 §4a 之前）上移到文件头；新增
  `Test-SameContent($source,$dest)`，替换四处比对点：ps1 目标表（14 个落点）、opencode 插件、shared 引擎
  （bridge / ps1 / sh）、pi-omp 扩展。只抹 `0x0D`（仅当后随 `0x0A`），其余字节不动。
- 删除重复的 `Get-NormHash` 定义（原 §4a 处改为一行指路注释），`Test-Hash` 随之退场（四处调用点已全部替换）。
- `tasks/orchestrator/rg-wiring-check-sealed-test.ps1`：`T9e` 断言 `failClosed` 由 `$false` 改 `$true`
  （并写清原因：2026-12-04 起适配器对 allow 也输出显式 `permission=allow`）；新增 **T12**（三个断言）。
- `test-all.ps1`：新增「wiring-check sealed test」一组，接在 sh hook 套件之后、汇总之前。

### 5.2 回退即红（同一假 home、同一 LF 副本，三次运行）

做法：把现版 `Test-SameContent` 的判据换回 `Get-FileHash` 原始字节（其余字节完全一致），另存为临时脚本；
假 home 里放一份「只抹 CR、其余字节不变」的 `~/.claude/hooks/dangerous-commands.ps1`（源 75,806 B / CRLF 987 行
→ 副本 74,819 B / CRLF 0 行）。

| 场景 | 脚本 | `ps1: claude hooks` 判定 |
|---|---|---|
| A | 回退版（原始字节哈希） | `[!!]` ← 假警报复现 |
| B | 现版（忽略 CRLF/LF） | `[OK]` |
| C | 现版 + 副本尾部追加 `# drift-probe` | `[!!]` ← 真漂移仍拦 |

（三个场景的 `exit` 都是 1，因为假 home 里其余目标本来就缺——判据只看那一行。）

### 5.3 密封测试与全量

- 改前：`sealed test total: 63 pass / 1 fail`（唯一红的是 `T9e failClosed is false …`）。
- 改后：`sealed test total: 69 pass / 0 fail`（新增 T12 pre×2 / a / b / c 共 5 条，exit 0）。
- `.\test-all.ps1`：末尾「全部测试通过」、`exit=0`；其中新接入的密封测试组打印 `69 pass / 0 fail`。
- 真实 home 巡检：`巡检通过：全部接线在位且哈希一致`、`exit=0`（14 个 ps1 目标全 `[OK]`；四个 dsh profile 各 127 条）。
- `scripts/check-decisions-log.ts` / `check-decisions-row.mjs` / `check-redaction.ts` / 矩阵 `--check` /
  `check-compatibility-docs.ts`：全部 `exit 0`。

### 5.4 顺带发现（登记在 `docs/TODO.md`，未在本轮做）

- 密封测试**不在 CI**：`ps1-hook`（windows-latest）没有 PyYAML，而 `Test-PyYaml` 缺 yaml 时恒假，
  会让 T3/T6 假红。要接先加 `python -m pip install pyyaml`。
- 「存在但不在执行链上」的闸门值得一次性清点——T9e 腐烂 6 天就是这么来的。

