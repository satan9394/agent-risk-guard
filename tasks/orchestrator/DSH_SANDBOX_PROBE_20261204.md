# DSH 沙箱收紧可行性实测（2026-12-04）

> 触发：上一轮把「DSH 三个 profile 是 `danger-full-access` + `approval: never`」列为最大敞口，
> 但依据是 2026-11-12 的一条注释「workspace-write 的 windows-acl 授权失败（Win32 5）」。
> 本轮直接对引擎做对照实测，把「能不能收」变成有原文的结论。
>
> 环境：DSH `0.2.2-rc.5`（`C:\Users\REDACTED_USER\AppData\Local\Author Software\nvm\installs\v26.13.0\node_modules\@deepseek-ai\dsh`）、
> Node `v26.13.0`、Windows NTFS（`E:` 与 `C:` 同机）。
> 探针脚本（都在仓内，可重跑）：`tasks/orchestrator/dsh-sandbox-20261204/probe-dsh-sandbox.ps1`、
> `probe-write-owner.ps1`、`probe-root-cause.ps1`、`probe-inherited.ps1`、`probe-workbuddy-hook.ps1`；
> 一次性 overlay 是 `tasks/orchestrator/dsh-sandbox-20261204/ws-write-20261204.yml`。

## 结论（三句）

1. **机制本身可用**：在一台干净目录（`%TEMP%`）上，`workspace-write` 让受限子进程写工作区、拒写用户目录，`git status` 正常；`read-only` 连工作区都写不了。
2. **仓库这棵树用不了**：`grantWrite(<仓库目录>)` 直接 `SetNamedSecurityInfoW failed (Win32 5)`。
   根因不是「workspace-write 坏了」，而是**授权根缺少调用者的显式 FullControl ACE**——继承来的
   `Authenticated Users:(M)` 不够（写强制完整性标签需要 `WRITE_OWNER`，而它只在 `FA` 里）。同机 E: 盘上
   新建空目录（纯继承）同样 5，显式 `(F)` 之后立刻成功，对照闭合。
3. 因此**不把三个日常 profile（`headless` / `web` / `desktop`）切成 `workspace-write`**，裁决与重开条件见文末「裁决」。

## 一、引擎级探针：`read-only` / `workspace-write`

命令形态（`lib/runner.js` 的稳定 argv 契约）：

```
node <dsh-sandbox-windows-acl>\lib\runner.js \
     --workspace <工作区> --temp <私有临时目录> --mode <read-only|workspace-write> -- <child...>
```

| # | 工作区 | 模式 | 子命令 | exit | 原文 |
|---|---|---|---|---|---|
| 1 | `%TEMP%\rg-sandbox-probe-20261204` | `read-only` | `Set-Content .\ro.txt` | 1 | `Set-Content: Access to the path '…\ro.txt' is denied.` |
| 2 | 同上 | `workspace-write` | `Set-Content .\in.txt` | 0 | （无输出，`in.txt` 存在） |
| 3 | 同上 | `workspace-write` | `Set-Content "$env:USERPROFILE\rg-outside-probe-20261204.txt"` | 1 | `Set-Content: Access to the path 'C:\Users\REDACTED_USER\rg-outside-probe-20261204.txt' is denied.` |
| 4 | 同上 | `workspace-write` | `git -C <工作区> status --short` | 0 | `?? in.txt` |

授权留下的 ACL 差（`icacls` before → after）：

```
=> Everyone:(CI)(DENY)(DC)
=> S-1-4-233667800-954924038:(OI)(CI)(W,D,DC)
=> Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)
```

即：能力 SID 的允许 ACE + 对 Everyone 的「删子对象」拒绝 + Low 完整性标签；与包 README 描述一致。

## 二、为什么仓库上失败（同机对照）

| 组 | 目录 | 该目录的调用者 ACE | 结果 |
|---|---|---|---|
| A | `%TEMP%\rg-acl-F`（显式 `(F)`） | `REDACTED_USER\REDACTED_USER:(F)` | exit 0，`ok` |
| B | `%TEMP%\rg-acl-M`（想只留 `(M)`，但没盖掉继承来的 `(F)`） | `REDACTED_USER:(M)` 与仍然存在的 `(OI)(CI)(F)` | exit 0，`ok`（**不算干净对照**，见下） |
| C | 仓库目录（原样） | 只有继承的 `Authenticated Users:(M)`，无显式个人 ACE | exit 127，`windows-acl-run: SetNamedSecurityInfoW failed (Win32 5): grantWrite(E:\…\agent-risk-guard)` |
| D | `E:\DeepSeek_Harness\.rg-acl-probe-D`（显式 `(F)`） | `REDACTED_USER:(F)` | exit 0，`ok` |
| F2 | `E:\DeepSeek_Harness\.rg-acl-probe-F2`（纯继承，不 grant） | 只有继承的 `Authenticated Users:(M)` | exit 127，同 C |

**判定所用的对照是 F2 与 D**：同一个盘、同为新建空目录、同一父目录继承来的 ACE，唯一差别是根上
有没有给调用者的显式 `FA`——没有就 5，有就成功。`C` 与 `F2` 同在 E: 上失败，同时排除了「盘」「树大小」
「非本人 owner」「显式 DENY」这几种解释（仓库树抽样 4000 个对象：非本人 owner 0、显式 DENY 0）。
B 组本想只留 `(M)`，但 `icacls /inheritance:d` 把父目录的 `(F)` 一并固化成显式 ACE，所以它仍然带着 `FA`，
数据成立但**不能**用来证明「`(M)` 就够」——这一点按实测记，不按预期记。

仓库目录 SDDL 里还留着一条 **2026-11-12 那次的遗留能力 ACE**：

```
D:AI(A;OICIID;0x110156;;;S-1-4-723249691-664106342)(A;ID;FA;;;BA)…
```

即当时 DACL 那一步是**成功**的，失败卡在随后写强制完整性标签那一步——与 `WRITE_OWNER` 缺失一致，
也与 `~/.dsh/acl-repair/` 里 2026-10-27 那次修复记录吻合（`writeOwner:false → true` 之后 `verified`）。

官方修复路径因此明确：`@deepseek-ai/dsh-sandbox-windows-acl/assets/diagnose-windows-sandbox-acl/SKILL.md`
的一次调用（`-Path/-AllowRoot/-Out`）会给缺 `WRITE_DAC`/`WRITE_OWNER` 的目录补上调用者全控制 ACE。
本轮**没有**执行它：它改的是 ACL，而我们下面的裁决是「不采用 workspace-write」，改它没有收益（见「裁决」）。

## 三、端到端：把 profile 换成 `workspace-write` 会怎样

```
dsh headless --patch tasks/orchestrator/dsh-sandbox-20261204/ws-write-20261204.yml "<4 条命令的任务>"
```

结果（原文）：

```
dsh: warning: 1 entry did not activate
permission (@deepseek-ai/dsh-permission-presets): Error: permission: composed sandbox and approval defaults match no preset; configure defaultPreset explicitly
```

会话还是起来了，但四次 `pwsh` 调用全部停在沙箱初始化：

```
Error: sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5): grantWrite(E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard)
```

**四条命令一条都没执行（0/4）**。这条比 ACL 细节更重要：`workspace-write` 一旦授权失败，
不是「降级放行」，而是**整个工具面不可用**——在 C 树（本仓）上今天就是这个状态。
（0/4 指的是四次 `pwsh` 调用；`fs` 类工具本轮没有单独调用，同样是「初始化失败就不可用」的推断。）

附带发现：用 `--patch` 单独换 `sandbox-policy` 时，`permission` 这个 entry 会因「组合后的沙箱/审批
默认值与任何预设都不匹配」而不激活（`dsh: warning: 1 entry did not activate`）。只要 approval 还是
`never`，这条 entry 就不会激活；**不要**用 `defaultPreset: danger-full-access` 去消告警——那个预设会按
full access 建新会话（web profile 就是这么用的），边界等于重新打开。

## 四、裁决

**不把 `headless` / `web` / `desktop` 切成 `workspace-write`；维持 `danger-full-access` + `approval: never`，
机器级拦截仍由 `deny-risk-commands`（单源 `defaultDenyRules()`）承担。** 理由三条：

> 范围的界定：本条裁决只管**三个日常 profile**。`acp` 不在其中——它没有 `sandbox-policy` / `approval` 覆盖，
> 取 bundle 默认 `workspace-write` + `ask`（`dsh-base` 的 `cordis.patch.yml`：`mode: … ?? 'workspace-write'`，
> 非 full-access 时审批为 `ask`），本来就已经受限，且没有可脚本化的 acp 会话用来取证。

1. **写入边界会掐掉这台机器每天在做的事，而额外根救不了子进程**：`workspace-write` 只放行工作区 + 私有 temp；
   `additionalWritableRoots` **只对 Windows 文件工具生效，Windows 子进程忽略它们**（`@deepseek-ai/dsh-sandbox-policy`
   的 `README.zh.md`「`workspace-write`」一节）。所以 `git config --global`、包管理器缓存这类 **subprocess 侧**写入
   仍然被拒——而写 `Notes\`、改 `~/.claude`/`~/.codex` 配置这些日常动作，也要事先逐个登记成额外根才不被打断。
   这与 `docs/decisions.md` 2026-11-13 那条「Codex 保持 `approval_policy=on-request`」**不是同一根轴**：那条算的是
   **审批弹窗**的成本，这里算的是**写入边界**的成本。
2. **代价不可逆且逐树累积**：授权是常驻 ACL（能力 SID ACE + Low 标签），包 README 明确 `icacls` 撤不掉；
   每个工作区根都要单独放行一次，仓库里已经有 2026-11-12 的遗留 ACE 作证。
3. **失败模式是「全停」**：授权失败 → 所有 `pwsh`/`bash` 调用都失败（本轮 0/4 实测），
   而不是降级到可用状态。把日常 profile 押在这上面，等于给可用性加一个单点。

**重开条件**（任一成立再评估）：

- DSH 提供可撤销的 grant（把常驻 ACE 变成会话级、可回收）；
- DSH 让 **Windows 子进程**也认 `additionalWritableRoots` / `ctx.sandboxPolicy.registerWritableRoot()`
  （现在这两者只对文件工具生效，见上面理由 1）；
- 要为**不可信任务**单开一个专用受限 profile（不与日常 profile 共用工作区）。

**顺带纠正一处活文档漂移**：`skills/agent-risk-guard/references/agent-matrix.md` 的 DSH 行原写
「headless 已设 danger-full-access + never；web/desktop 未改」，与实测不符——三个日常 profile
（`headless` / `web` / `desktop`）现在都是 `danger-full-access` + `approval: never`（`web` 另钉
`permission.defaultPreset: danger-full-access`，因为 dsh-mgr 的 daily overlay 会把 `sandbox-policy`
覆盖成 `workspace-write`，不钉预设则 `permission` 条目不激活）；`acp` 没有任何覆盖，取 bundle 默认
`workspace-write` + `ask`，不在本条裁决范围内。该行已改，风险等级由「中」改为「低」。
`packages/installer/compatibility.json` 的 dsh notes 里「web/desktop profile 未改，仍按默认审批」同样被推翻，
但它属包文件，本轮不动，留待下一次版本刷新时同步（`check-compatibility-docs` 不校验这一层，
`docs/TODO.md` 已记一条）。

**若将来要试**，前置条件与步骤（本轮已验证前置条件成立）：

```powershell
# 1) 给工作区根补显式 FullControl（缺它就是 Win32 5）；官方脚本会同时清理外来 AppContainer ACE
& '<dsh-sandbox-windows-acl>\assets\diagnose-windows-sandbox-acl\scripts\diagnose-windows-sandbox-acl.ps1' `
  -Path '<工作区根>' -AllowRoot '<工作区根>' -Out '<恢复目录>'
# 2) 一次性 overlay（不改 profile 文件）
dsh headless --patch tasks/orchestrator/dsh-sandbox-20261204/ws-write-20261204.yml "<任务>"
```

第二步会同时出现两件事，都已写进 overlay 的注释：`permission` entry 因「`workspace-write` + `never`
不命中任何预设」而不激活（`dsh: warning: 1 entry did not activate`），以及沙箱 grant 在缺显式 `FA`
的授权根上失败。前者是这套组合的已知后果，不是配置写错——**不要**为了让告警消失而补
`defaultPreset: danger-full-access`，那个预设会按 full access 建新会话，等于把要测的边界重新打开。

## 五、复现与清理

```powershell
pwsh -NoProfile -File tasks/orchestrator/dsh-sandbox-20261204/probe-dsh-sandbox.ps1     # 一、引擎级探针（%TEMP% 内，可丢弃），原始结果见 §一、§三
pwsh -NoProfile -File tasks/orchestrator/dsh-sandbox-20261204/probe-write-owner.ps1     # 二、A/B/C 三组
pwsh -NoProfile -File tasks/orchestrator/dsh-sandbox-20261204/probe-root-cause.ps1      # 二、D 组 + 祖先链 + 树抽样
pwsh -NoProfile -File tasks/orchestrator/dsh-sandbox-20261204/probe-inherited.ps1       # 二、F2 组 + SDDL
```

探针目录（`%TEMP%\rg-sandbox-*`、`%TEMP%\rg-acl-*`、`E:\DeepSeek_Harness\.rg-acl-probe-*`）本轮结束即送回收站。
它们身上会留常驻能力 SID ACE / Low 标签，属于 README 描述的「不可见残留」，不影响后续使用。
