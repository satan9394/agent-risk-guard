# 会话交接（2026-12-04 B）：DSH 沙箱「能不能收」定案 + PR #71 合并

> 上一份 `SESSION_HANDOVER_20261204.md`（记的是 10 端版本刷新与 Pi/omp fail-open）。
> 本文件接的是它之后那一场（会话 `ses_dbfdc5d75ffeQw7kvuxte8SrCo`）的收尾，同日多份取后缀最大者。
> 新会话先读本文件；细节按需跳证据文件。

## 1. 本场做了什么

| # | 事项 | 结果 |
|---|---|---|
| 1 | **PR #71 合并** | 十项检查全绿后 `--merge`，merge commit `0b3d747`。`ps1-hook` 耗时 26m32s 是**正常**的：其中的跨端 parity 闸门在 CI 上要真 spawn 上千次（工作流注释写的就是「~40 min of real spawns」），别当卡死 |
| 2 | **DSH 沙箱能不能收紧：引擎级实测** | `%TEMP%` 干净目录上 `workspace-write` 写工作区成功 / 写用户目录被拒 / `git status` 正常；本仓工作区 `grantWrite` 报 `SetNamedSecurityInfoW failed (Win32 5)` |
| 3 | **根因** | 不是机制坏，是**授权根缺调用者的显式 `FullControl` ACE**（写强制完整性标签要 `WRITE_OWNER`）。同盘新建空目录（只有继承的 `Authenticated Users:(M)`）同样 5，加显式 `(F)` 立刻成功；仓库 SDDL 里还留着 2026-11-12 那次的遗留能力 ACE，说明当时 DACL 成了、卡在写标签 |
| 4 | **端到端** | `dsh headless --patch` 换 `workspace-write`：沙箱初始化失败，四次 `pwsh` 调用 **0/4**。授权失败是「全停」，不是降级放行 |
| 5 | **裁决：不采用** | 三个日常 profile 维持 `danger-full-access` + `approval: never`；理由（额外根救不了子进程 / 常驻 ACL 撤不掉 / 失败即全停）与重开条件见 `docs/decisions.md` 与证据文件 §四 |
| 6 | **`RG_STRICT` 严格包** | ❌ REJECT，理由与既有「已知残余」同一条政策轴，写进 `docs/TODO.md` |
| 7 | **WorkBuddy hook 失败语义** | 四情形命令行取证（引擎缺失 / 引擎抛异常 / 安全命令 / 危险命令），前两种都由包装脚本自己转成 deny 且 `exit 0`；只剩「宿主对 hook 进程本身崩溃/超时」要 GUI 一次 |
| 8 | 文档同步 | `docs/TODO.md`、`docs/decisions.md`（两行 `❌ REJECT`）、`CHANGELOG.md`、`skills/agent-risk-guard/references/dsh.md`、`tasks/orchestrator/{DSH_SANDBOX_PROBE_20261204,HOST_EVIDENCE_20261204}.md` |

## 2. 现场核对（30 秒）

```powershell
cd E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard
git log --oneline -3                                  # 期望：包含 0b3d747（PR #71）与本场文档提交
node bin/riskguard.mjs doctor                         # 期望：全 PASS、0 FAIL（条数以脚本打印为准）
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\riskguard-wiring-check.ps1   # 期望：巡检通过，无 [!!]
node scripts/check-redaction.ts; node scripts/check-decisions-log.ts; node scripts/check-compatibility-docs.ts
node scripts/generate-agent-security-matrix.ts --check
```

全量回归：`.\test-all.ps1` → 本场收尾时 **全部测试通过**（ps1 108/108 在 powershell 与 pwsh 各一遍、
bypass 20/20、fp 27/27、audit 59/59、redact 119/119、agy 28/28、stdin-encoding 6/6；
sh 139/139 + 40/40 + 208/208 + 34/34；privacy 闸门 OK）。

## 3. 下轮别再踩的五个事实

1. **`workspace-write` 的前置条件是「授权根有调用者的显式 `FA`」**，不是「DSH 的沙箱在本机坏了」。
   继承来的 `Authenticated Users:(M)` 不够（`WRITE_OWNER` 只在 `FA` 里）。
2. **`additionalWritableRoots` 只对 Windows 文件工具生效，Windows 子进程忽略它们**
   （`@deepseek-ai/dsh-sandbox-policy` 的 `README.zh.md`「`workspace-write`」一节）。
   所以子进程里的 `git config --global`、包管理器缓存照样被拒——「登记额外根」救不了这一层。
3. **授权失败是「全停」**：会给 `pwsh`/`bash` 的**每一次**调用加一层失败，而不是降级放行。
4. **授权是常驻 ACL**，包 README 明确 `icacls` 撤不掉；本仓 SDDL 里已经有 2026-11-12 的遗留能力 ACE
   `S-1-4-723249691-664106342`（无害，但撤不掉，别试图手工清）。
5. 用 `--patch` 单独换 `sandbox-policy` 时，`permission` entry 会因「组合后的沙箱/审批默认值与任何预设都不匹配」
   而不激活（`dsh: warning: 1 entry did not activate`）——`workspace-write` + `never` 不命中任何预设，
   这是这套组合的固有后果。**不要**用 `defaultPreset: danger-full-access` 去消告警：那个预设会按 full access
   建新会话，等于把要测的边界重新打开。

## 4. 未闭环（都在 `docs/TODO.md`）

1. **Cursor 真机复验**（显式 `permission=allow` + `failClosed:true`）：额度耗尽，判据见
   `HOST_EVIDENCE_20261204.md` §2。`~/.cursor/hooks.json` 的两个入口现在都是 `failClosed: true`。
2. **WorkBuddy 的最后一格**：宿主对「hook 进程本身没跑起来/超时」怎么处理，只能 GUI 点一次
   （引擎缺失与引擎抛异常两条已命令行取证）。
3. **高危命令覆盖面缺口**（`docs/TODO.md`「待开一轮规则扩展」）：云与 IaC、系统服务、取证篡改、进程、
   取回即执行、发布类整族未覆盖——这是下一场的主菜。
4. 既有项：Git Bash 下 sh 引擎单次 10 s+、`check-compatibility-docs` 名不副实、cursor deny 文案在 PS 5.1 退化。

## 5. 证据索引

- `tasks/orchestrator/DSH_SANDBOX_PROBE_20261204.md` — 五组 ACL 对照（A/B/C/D/F2）、端到端原文、裁决与复现命令
- `tasks/orchestrator/HOST_EVIDENCE_20261204.md` §3 末 — WorkBuddy 四情形取证（原样 exit code 与输出）
- `tasks/orchestrator/dsh-sandbox-20261204/probe-{dsh-sandbox,write-owner,root-cause,inherited,workbuddy-hook}.ps1`
  — 本场全部探针脚本（已进仓、可重跑；`probe-dsh-sandbox.ps1` 每次重建 `%TEMP%` 下的工作区，所以
  `git status --short` 的输出稳定为 `?? in.txt`）
- `tasks/orchestrator/dsh-sandbox-20261204/ws-write-20261204.yml` — 一次性 `workspace-write` overlay
  （不改 profile，就靠 `dsh --patch`）
