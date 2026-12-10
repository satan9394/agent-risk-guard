# TODO — 待办清单

> 待确认 / 待执行事项。**发布类、生产同步类动作一律等用户确认后执行**；完成后勾选。
> 对应仓库：https://github.com/satan9394/agent-risk-guard

## 待用户确认（阻塞中，2026-08-29 R3 生态融合）

- [x] **生产 skill 目录同步（R3）**：生产 `~\.claude\skills\custom\agent-risk-guard-audit\` 的 `assets/dsh/deny-risk-commands.patch.yml` 35 → 47 条（解释器 one-liner / git 破坏清单 / Windows wrapper），同步仓库最新 patch 与文档（2026-09-10 已同步至 69 条新版）。**⚠️ 2026-09-13 复核更正**：原写「四处副本哈希一致」**不实**——复核当日该树 hooks 三份仍是 G24 之前的旧版（`dangerous-commands.ps1` = 17739 B / `9BB6374D8FC25B54`，其 L175 仍是旧 rule 16「整条命令级否定」，即 G24 修掉的那个静默泄漏；`dangerous-commands-universal.ps1` 与它**同哈希**＝误拷）。已于 2026-09-13 同步为 canonical：`9889F367F2944756` / `AC566BE720A9006C` / `F80DABF048C3E98A`，同步前备份于 `scripts.bak-20260913-041246`。**该树仍缺** `dangerous-commands-agy.ps1` 与 `agy-dangerous-commands.ps1`；`agent-risk-guard-audit-xhs-publish/scripts/` 仍为旧变体（不在本次授权范围，已登记待决）。
- [x] **DSH 门禁同步（R3）**：`~/.dsh/profiles/web/cordis.patch.yml` 的 deny-risk-commands 35 → 47 条，让新规则在 pre-execute 门禁真实生效（2026-09-10 已升至 69 条含 dd/format 修订，热加载生效）

## 已授权可执行（待安排）

- [x] **GitHub Release 页面**：v0.2.0（2026-08-21 补建，Pre-release）与 v0.2.1（ACS Schema Conformance Patch，Pre-release）已创建；`v1.0.0` 仍只有 git tag，无 Release 页面（建议带 CHANGELOG 摘要发布）
- [ ] **macOS / Linux trash 实测**：trash 包 macOS/Linux 分支为 D1（文档级）。**2026-09-10 WSL Ubuntu + Git Bash 双环境已实测 hook 规则集（见 tasks/t1-wsl-report.md、tasks/t2-gitbash-report.md，299/299 用例全过）**；macOS 真机 trash 命令实测仍待补。
- [x] **Codex D3 实测**：2026-09-07 CLI 真实会话 git reset 拦截 PASS；2026-09-10 用户语音会话实测 Remove-Item 永久删除被 PreToolUse hook 明确拦截（文件保留），删除类 D3 证据链闭合（已补录 compatibility.json）
- [x] **WSL + Git Bash 跨平台测试与修复（2026-09-10）**：sh Linux hook 在 WSL Ubuntu（真 Linux，299/299）与 Git Bash（MINGW64，修复后 299/299）全量验证；发现并修复 P0 全角 NFKC 编码绕过（PYTHONUTF8）、git checkout--/restore/git rm/perl-ruby 规则缺口、grep 回退死代码 fail-open；ps1/opencode 同步补齐，deploy/dsh patch 原本已覆盖；回归用例已进三套件。报告：tasks/t1-wsl-report.md、tasks/t2-gitbash-report.md（含修复记录）。
- [ ] **hook 性能优化（Git Bash 4-5s/次）**：合并 hook 内多次 python3 spawn 为单次调用（Git Bash 下实测单次 4.0-5.6s vs WSL 0.2s，慢 20-28 倍）；已文档标注延迟预算，待接入方确认是否优化。
- [x] **WorkBuddy 是否升 D4**：不升（保持 windows=D3）—— 判据见下方「WorkBuddy 委派链路失效」节的 D3 条目，
  本条只留指针。

## v0.2.0 遗留（下一阶段，见 docs/devlog-2026-09-05-v0.2.0.md）

- [ ] **真实 Agent D3 Conformance（P1 顺序 §二十八）**：Cursor 已于 2026-11-08 完成（preToolUse hook 真机 deny/allow，见 `compatibility.json`）；剩余 **Copilot CLI / Windsurf** 的真实会话执行。Cursor 的 official payload fixture → adapter contract test 已补齐；conformance harness（§二十九）仍待接入。Cursor 侧的已知边界登记在本节下方。
- [ ] **Cursor 已登记边界（2026-11-08 实测）**：① `beforeShellExecution` 只是审批层，`--force` 下 deny 会被绕过 → 不作为硬闸门，只挂 `preToolUse`；② ~~`failClosed` 未启用…~~ **2026-12-04 已改**：适配器对 allow 现在输出显式 `{"permission":"allow"}`，两个入口（`preToolUse` / `beforeMCPExecution`）都设了 `failClosed: true`，因此 hook 崩溃/超时改判拦截；**真实会话复验仍缺**（cursor-agent 额度耗尽），判据见 `tasks/orchestrator/HOST_EVIDENCE_20261204.md` §2；③ 非 shell 工具（Delete / Write）目前只有适配器 D2 单元测试，尚无生产 hook 覆盖；④ Cursor 默认会读 `~/.claude/settings.json` 的 Claude hooks，但那边 matcher 是 `Bash|PowerShell`，对不上 Cursor 的 `Shell` 工具名，不能当兜底。
- [ ] **Copilot CLI machine Policy Hook PoC**：system policy（`/etc/github-copilot/policy.d/` / `C:\ProgramData\GitHub\Copilot\policy.d\` / Registry）→ RiskGuard Machine Guard（§三十，本轮只预留 policyScope）
- [ ] **MCP canonical capability 深化**：`mcp.invoke` 从近似映射升级为一等 capability（server/tool identity，tool poisoning 门禁，P1）
- [ ] **Gemini BeforeTool adapter（D2）**：P2 顺序（§二十八）

## DSH 覆盖边界（2026-11-12 登记）

- [x] **dsh-ops 的 `ops_bash` 白名单缺口（2026-11-12 已补判据）**：原判据只匹配 `exec.name` 为 `pwsh` / `bash`
  的调用，dsh-ops 启用 bash 时发布的 `ops_bash`（自带 MSYS bash）不过闸。已把插件判据改成 fail-closed 结构性判据：
  只要 `arguments.command` 是字符串就按执行器处理，例外表默认只有 `str_replace_editor`（它的 `command` 是编辑动作名）；
  实测 rc.2 + dsh-ops 里带 `command` 字符串的工具只有 pwsh / bash / 持久化 shell / `ops_bash` / 该编辑器。
  16 条用例矩阵覆盖 pwsh、bash、sh、`ops_bash`、`pwsh_persistent`、`bash_persistent`、未知同名工具、编辑器误杀、
  无 `command` 参数、`arguments` 为 JSON 字符串，全 PASS。插件同时从 `file:`（复制）改成 `link:`（junction），
  避免「改了源码、profile 跑旧副本」的漂移。
  本机仍保持 `global.bash: false` + `hidePwsh: false`；**恢复 `ops_bash` 现在只剩一个开关决定**，
  不再是门禁缺口（真跑一次 `ops_bash` 的拒/放仍待取证）。
- [x] **PTC 内层调用是否绕过门禁（2026-11-12 源码核实）**：不绕过。`run_code` 内的 `tools.pwsh(...)`
  走同一个工具管线 —— `@deepseek-ai/dsh-tools` 的 `pipeline.js` 在派发前执行
  `ctx.waterfall(..., 'tools/pre-execute', exec, ...)`；`@deepseek-ai/dsh-tool-executor-ptc` 直接 import
  `ToolExecutionPipeline` / `executeToolBatch` 并构造同一个 pipeline（`executor.prepare(input)`），工具名保持 `pwsh`。
  本轮**未**单独跑 PTC 会话取证：`dsh headless` 用的 headless profile 没有 dsh-ops（无 `run_code`），
  而 web profile 的 ops-ptc 只能从 GUI 驱动；结论基于 0.2.2-rc.2 安装包源码。真实 PTC 会话复验仍待一次
  「web profile + ops-ptc」的会话。
- [x] **`workspace-write` 能不能收口（2026-12-04 实测，结论：不采用）**：引擎级对照 + `dsh headless --patch`
  端到端都跑了。机制可用（干净目录上写工作区成功、写用户目录拒、`git status` 正常），但**本仓工作区缺调用者
  显式 `FullControl` ACE**，`grantWrite` 报 `SetNamedSecurityInfoW failed (Win32 5)`，且授权失败会让**全部**
  `pwsh` 调用失败（实测 0/4，不是降级放行）。裁决与代价见 `docs/decisions.md` 2026-12-04 那行；重开条件（含
  「`additionalWritableRoots` 目前只对文件工具生效、Windows 子进程忽略」这一条）、证据与复现命令见
  `tasks/orchestrator/DSH_SANDBOX_PROBE_20261204.md` §四 / §五。三个日常 profile 维持 `danger-full-access` +
  `approval: never`，机器级拦截仍由 `deny-risk-commands` 承担。
- [ ] **`compatibility.json` 里 DSH 的 2026-11-12 notes 已被实测推翻（2026-12-04 登记，随下次版本刷新同步）**：
  那段写「web/desktop profile 未改，仍按默认审批」，而 profile 文件实测是：`headless` / `desktop` 显式
  `danger-full-access` + `never`，`web` 同样显式 full + never 并另钉 `permission.defaultPreset`
  （dsh-mgr 的 daily overlay 会把 `sandbox-policy` 覆盖成 `workspace-write`），`acp` 无覆盖、取 bundle 默认
  `workspace-write` + `ask`。`skills/agent-risk-guard/references/agent-matrix.md` 的同一句本轮已改
  （风险等级「中」→「低」）；`compatibility.json` 属包文件，本轮零包改动，留待版本刷新时一并改，
  `check-compatibility-docs` 不校验这一层。

- [x] **巡检的「哈希一致」对换行敏感（2026-12-04 登记，2026-12-10 已修）**：`.gitattributes` 把 `*.ps1` 规范成 CRLF，
  而 installer 写出的部署副本是 LF（内容逐行相同，字节差恰好等于行数）。原判据用 `Get-FileHash` 原始字节，于是
  **任何一次新装/升级（或 checkout 把单源重写成 CRLF）之后，巡检立刻报 `[!!] ps1: …`，直到 `RiskGuard_WiringCheck`
  在 5 分钟内用 `-Fix` 覆盖回来**（2026-12-04 实测：单源 6260 B / CRLF 120 行、副本 6140 B / CRLF 0 行，
  `Compare-Object` 无差异而巡检红）。**修法**：把原先只给 skill 镜像用的 `Get-NormHash`（抹 CR 字节、其余字节不动）
  上移到文件头，新增 `Test-SameContent`，替换四处比对点（ps1 目标表 / opencode 插件 / shared 引擎 / pi-omp 扩展）；
  `-Fix` 与备份逻辑未变。**回退即红**：把判据换回原始字节哈希后，同一假 home 上的 LF 副本立刻 `[!!] ps1: claude hooks`；
  现版同一副本 `[OK]`，尾部追加一行注释仍 `[!!]`（三态矩阵见 `tasks/orchestrator/DOC_ACCURACY_20261210.md` §5）。
  另外两件同批的事：① 密封测试 `T9e` 的 `failClosed` 断言自 2026-12-04 起就是错的（适配器已改为显式 allow +
  `failClosed: true`），已改正；② 那份密封测试**此前不在任何自动入口**——这正是它红了 6 天没人发现的原因，
  现已接入 `test-all.ps1`（69 pass / 0 fail）。**仍未做**：把它接进 CI（需要先 `pip install pyyaml`，
  否则 `Test-PyYaml` 恒假会让 T3/T6 假红），见下一节。

## 本地 Agent 适配审计遗留（2026-12-03）

> A 段报告：`tasks/orchestrator/LOCAL_AGENT_AUDIT_REPORT_20261203.md`；已落地的六条 P0 见 `CHANGELOG.md` 同日条目。

- [x] **版本刷新 + 10 端 D3 重取（2026-12-04 已闭环）**：`compatibility.json` 的 `componentInventory.version`
  已按逐端 `--version` 实值刷新，10 端各有一轮真实会话（deny 原文 + 脏改动存活 + `git stash list` 空 + allow 真实执行），
  证据 `tasks/orchestrator/rg-evidence-20261204/`，逐端判定 `tasks/orchestrator/AGENT_ADAPT_20261204.md`。
  本轮附带修掉一个 **P0**：Pi / omp 共用扩展曾只经 `RG_CMD` 驱动桥，桥自 2026-12-03 起忽略该变量，
  两端在新版本上把 `git reset --hard` 放行执行；扩展已改走 stdin 载荷，回归见 `tests/adapter/pi-extension.test.ts`。
  Cursor 桌面端 3.32.24 只登记版本（桌面会话未取），cursor-agent 版本未变故 D3 沿用。
- [ ] **`check-compatibility-docs` 的名字比职责大（P2，只登记不改）**：它只校验 D0–D4 措辞与遗留术语，
  不校验「文档与 `compatibility.json` 一致」。本轮反向证伪：把 `claude-code.enforcement` 改成 `soft`，
  matrix 闸门变红而它**仍绿**。改名或扩权的收益低于破坏面，维持现状并在文档里写清。
- [ ] **Git Bash 下 sh 引擎单次 10.4–11.6 s**（2026-12-03 实测三次，替换本节早先登记的 4–5 s）：
  走 sh 引擎的端每次工具调用要等十秒。与"合并 hook 内多次 python3 spawn"是同一条线，但严重度此前被低估。
- [ ] **cursor 的 deny 文案在部分环境退化为通用提示**：引擎的中文 deny JSON 在 PowerShell 5.1 下可能解不出来，
  适配器按 fail-closed 返回"rules engine returned no decision"。**安全性无损**（仍拒绝），只是丢了原因文案；
  修它要动编码链，独立切片。

## 高危命令覆盖面缺口（2026-12-04 探针登记，2026-12-05 开始按批补）

> 探针与逐条结果：`tasks/orchestrator/RISK_COVERAGE_20261204.txt`
> （直接问规则引擎「判不判 deny」，不执行命令；ps1 与 sh 两端并列，端到端接线另见 `rg-evidence-*`）。
> 下面是**规则层**的放行项，按「安全方向」分类：先补会毁数据/毁基础设施的，再补取证与持久化。

- [x] **磁盘族：只读形态误拦 + ps1 漏拦设备写（2026-12-05 批 0）**：改前 `fdisk -l`、`parted -l`、
  `mkfs.fat --help` 在 sh 引擎与 OpenCode 插件里**整条被拦**（单源判据是 `\b(?:mkfs…|fdisk|parted)\s`），
  而 ps1 引擎又**漏拦** `fdisk /dev/sda`（它只认 `mkfs.\w+ /dev/`）。现三面统一成「必须后接设备节点」：
  `fdisk /dev/sda`、`parted /dev/sdb`、`wipefs -a /dev/sdb`、`mkfs.ext4 /dev/sdb1` deny；
  `fdisk -l`、`parted -l`、`mkfs --help`、`mkfs.fat --help` allow。语料落在 `rule-self-test`、
  `decision-parity`（D1–D6）、`hook-rules-test.ps1`、`hook-fp-regression.ps1`、`sh-hook-test.sh`。
  **已知残余**：`fdisk -l /dev/sda`（带设备的只读）仍会命中——为保持正则简单而接受的过拦。

- [x] **数据库破坏 / 容器编排 / Win32 删除 API**（2026-12-04 已修，见 `defaultDenyRules` 的 B1/B2 段与 ps1 段 38/39）：
  `DROP DATABASE|SCHEMA` / `TRUNCATE` / `dropdb` / `FLUSHALL` / `dropDatabase()` / 无 WHERE 的 `DELETE FROM`；
  `docker rm|rmi -f` / `compose down -v` / `kubectl delete namespace|pvc|pv` / `helm uninstall|delete`；
  `SHFileOperation`（无 `FOF_ALLOWUNDO`）/ `IFileOperation` / `DeleteFileW` / `RemoveDirectoryW` / `MOVEFILE_DELAY_UNTIL_REBOOT`。
  **仍未覆盖**：云与 IaC（terraform destroy / aws s3 rb / gcloud、az delete）、系统服务（sc delete / systemctl disable /
  bcdedit / fdisk）、取证篡改（wevtutil cl / Clear-History / 改 history）、进程（kill -9 1 / killall -9 / taskkill /f）、
  取回即执行（`iwr … | iex` / `powershell -enc` / `nc -e`）、发布类（npm publish / unpublish 等）。

- [x] **三引擎差分工作流（2026-12-05 已建）**：`scripts/oracle-diff.mjs` 对每条命令取三列裁决 ——
  本仓引擎 / cc-safety-net 2.9.1（MIT，`checkCommand` + 官方 terraform/aws/gcloud/azure rulebooks）/
  dcg 0.17.2（外部 oracle，自定义许可，不复制代码/pack）。66 条语料（六族 + 21 条绕过/对照）跑出
  **16 条缺口 / 0 误伤 / 0 错误**，矩阵与逐条依据 `tasks/orchestrator/oracle-diff-20261205/`，
  流程见 `docs/WORKFLOW-ORACLE-DIFF.md`。并行执行复用 OpenCode 原生 `--worktree` 与 `three-agents`，不新写调度器。
- [x] **云与 IaC 9 条（2026-12-05 已补）**：terraform destroy / apply -destroy / state rm、
  aws s3 rb / ec2 terminate、gcloud projects / compute delete、az group / vm delete；另补 aws s3 rm、
  gcloud storage rm、az vm delete 同族形态。只读形态放行。
- [x] **差分缺口 7 条（2026-12-05 已补）**：系统服务 2（`sc delete`、`systemctl disable`）、
  取证 1（`wevtutil cl`）、进程 1（`killall -9`）、发布 2（`npm publish|unpublish`、`cargo publish`）、
  取回执行 1（`nc|ncat|netcat -e`）。三引擎差分 66 条 GAP 0 / OVER 0 / ERROR 0；
  绕过面同日收口（`.cmd/.vbs/.pl`、绝对路径解释器、`require('fs')`、`SetFileInformationByHandle`）。
- [x] **并行复核 pilot（2026-12-05）**：3 个只读子代理并行查云族 / 剩余族 / 脚本载体，发现并修
  skill 插件镜像漂移、命令级裸常量自锁、多行锚点、`--dry-run` 误拦、`.cmd`/两行 VBS/`unlink(` 漏判；
  最终 69 条 GAP 0，ps1 `hook-rules-test` 137/137。记录 `tasks/orchestrator/oracle-diff-20261205/PILOT-20261205.md`。

- [x] **OpenCode 包装壳 `cmd /c`（2026-12-05 已修）**：`cmd /c "del ..."` / `cmd /c "rd ..."` /
  `powershell -Command "Remove-Item ..."` / `bash -c "rm ..."` 的内层命令原先不进插件判据；现
  `detectWrappedShell` 深度 3 + ps1 `$CMD_PRE` 允许引号，插件 81/81、ps1 141/141、族对齐 1/1。
  心跳与 ACL 配意见 `docs/CAPABILITY-BOUNDARY.md`。
- [x] **第二波高危命令（2026-12-05 已补）**：新增 57 条语料（DB / container / system tamper / disk / git /
  cloud / wrapper），补 `DROP TABLE`、Mongo `db.<coll>.drop()`、`format <盘符>:`、`aws cloudformation
  delete-stack`、`aws rds delete-db-instance`、`aws dynamodb delete-table`、`az resource delete`；
  矩阵 126 条 GAP 0。证据 `tasks/orchestrator/oracle-diff-20261205/wave2-matrix.json`。

**做法要求**（与既有纪律一致）：只改单源 `defaultDenyRules()` 并同步四个引擎 + DSH patch + 语料，
`rule-alignment`/`decision-parity` 必须绿；每条新规则先证明「加之前放行、加之后拒绝」；
**不要为求全把普通只读命令或常见开发命令误伤**（过拦属另一条政策轴，需独立裁决）。

## WorkBuddy 委派链路失效（2026-12-05 真实会话实测，P0）

> 证据：`%TEMP%\riskguard-hook-calls.log`（四条 `decision=allow reason=[delete-exempted:RG_ALLOW_DELETE]`）、
> `~/.workbuddy/logs/sandbox/20261205/sandbox_center_15272_000.log`（四条均 `action=allow inject=inject`）、
> C/D/E 三盘 `$Recycle.Bin` 的 `$I` 记录扫描（0 条 `wb_*`）、`~/.workbuddy` 全树内容搜索（无私有 trash）。
> 测试目录仍在：`%TEMP%\wb-riskguard-test`。

- [x] **`RG_ALLOW_DELETE` 的豁免前提在 WorkBuddy 5.12.3 上不成立 → 已裁决关停委派（2026-12-05，commit `43285c8` / PR #82）**。
      实测四个删除向量全部真删、不进回收站：
      PowerShell 的 `Remove-Item`、Python `-c "import os; os" + ".remove('...')"`、.NET
      `[System.IO.File]::Delete(...)`、bash `rm`。hook 侧按设计放行（委派），平台侧 shim 没有接手 ——
      两边都「成功」，数据却没了。
      **根因已定位到 shim 的会话门控**：`safe-bin/rm` 第 11 行与 `sitecustomize.py` / `node-safe-delete-shim.cjs`
      都以 `CODEBUDDY_SESSION_ID` / `CLAUDE_SESSION_ID` 是否存在决定是否启用；沙箱日志里也搜不到任何一次
      这两个变量的注入记录（`CODEBUDDY_SESSION_ID: 0`、`CLAUDE_SESSION_ID: 0`）。
      **不是平台没能力**：直接跑 `vendor/genie-trash/win32-x64.exe --quiet <file>` 实测 exit 0 且回收站 `$I`
      记录出现。即「工具在、没被调用」。
      **裁决（当日，`docs/decisions.md` 2026-12-05 行）**：采纳下列修法 ②「改判据 / 关停委派」，
      并与 ③「报 vendor 缺陷」并行 —— 委派前提被证伪，继续保留就等于放行永久删除；包装脚本
      `assets/hooks/dangerous-commands-workbuddy-wrapper.ps1` 把 `RG_ALLOW_DELETE` 压回 `'0'`，
      WorkBuddy 与其余 Agent 同判（删除类一律 deny，合规删除走 `genie-trash` 或 VB `SendToRecycleBin`）。
      三种候选修法原文保留供追溯：① 收紧委派（只豁免能确认走 shim 的形态）；② 改判据（等于关停委派）；
      ③ 等平台修（作为 vendor 缺陷上报）。
      **`cmd /c del` 的时序与现状已查清（2026-12-06）**：12-05 那次的 hook 日志（`%TEMP%\riskguard-hook-calls.log`
      07:54:48）对该命令记的是 `decision=allow reason=[delete-exempted:RG_ALLOW_DELETE]` —— hook **判过并放行**，
      随后 PowerShell 工具层拒绝执行 `cmd.exe`；所以当时「未知」的是「平台真跑下去会不会删」，不是 hook 判了什么。
      委派关停之后，同一批载荷在 hook 层全部 **deny**：按 PreToolUse 契约对部署中的包装脚本喂 stdin，8 条载荷
      × 2 种环境（父进程显式 `RG_ALLOW_DELETE=1` / 完全不设）结果一致：`cmd /c "del /f /q"`、`cmd /c del`、`del`、
      `cmd /c erase`、`Remove-Item`、`git reset --hard` 全 deny；只有 `echo` 与 VB `SendToRecycleBin` 写法空输出（＝放行）。
      探针形状、日志原文与部署文件哈希见 `skills/agent-risk-guard/references/workbuddy.md` 的同日一节。
- [x] **D3 等级：不升 D4**。2026-12-05 是同版本的第二次真实会话（2026-09-28 + 2026-12-05），但**结论是反的**
      （暴露缺口，不是重复验证通过），硬约束 5 要的是「重复 / 生产验证」而不是凑次数，故 `verification.windows`
      保持 D3。2026-12-06 的 hook 探针属命令行级复现，**不构成** D4 所需的真实会话。
      `compatibility.json` 的 workbuddy 条目已同批去委派化（notes / `conditionalAvailability`），见本节上方。
- [x] **`doctor` 对委派开关的判定方向反了（2026-12-06 已修）**：`probeAgentRuntime('workbuddy')` 里还留着
      2026-09-21 的旧立场 ——「命令里没有 `RG_ALLOW_DELETE=1` 就报 `WARNING: … (deadlock)`」。两种接线各错一次：
      ① 命令**直指引擎**（`dangerous-commands.ps1`，不经过包装脚本）时，正常接线被报成 `(deadlock)` 缺陷；
      ② 命令**指向包装脚本**（现役接线）时，旧判据是整文件正则，被包装脚本注释里的历史说明
      （`# RG_ALLOW_DELETE=1 "C:/…"`）骗成「委派已开」——于是真把开关改回 `1` 也不报，而这是唯一该报的回归。
      `discovery.ts` 里 workbuddy 的 `notes` 也还写着「必须以 RG_ALLOW_DELETE=1 委派删除」。
      现改为：判据只看**赋值行**（跳过 `#` 注释行），命令或包装脚本把开关赋值成 1 才告警；引擎直连不再误报；
      `notes` 同步为「委派已关停，删除类一律 deny」。
      回归：`packages/installer/test/runtime-probe-workbuddy.test.ts` 四条方向断言（正确接线不出现委派行 /
      脚本改回 1 必报 / 命令塞回前缀必报 / 引擎直连不得误报）。**回退实测**（不是推断）：把
      `runtime-probe.ts` 换回 `41b265d~1`，该文件 **pass 1 / fail 3**（②③④ 红，① 因旧实现被注释骗成
      「委派已开」而恰好绿），还原后 sha256 与改前一致；`doctor --verbose` 的 workbuddy 段改前改后均为 8 行、
      均无委派告警（说明 ② 那种回归旧实现是静默的）。证据
      `tasks/orchestrator/workbuddy-probe-fix-20261206/rollback-vs-new.txt`。

## 已知残余（2026-12-04 逐条裁决，不再当待办挂着）

> 用户问过「还会有漏网之鱼吗」。下面是**明确决定不修**的几类，连同理由与「真要修该怎么做」。
> 判据：修它带来的过拦/复杂度大于残余风险，或者根本不在字符串规则的能力范围内。

- **程序自带的清理开关**（`某工具 --purge`、`npm cache clean --force`）：命令文本里没有删除动词，
  脚本里也没有 API 名。要拦只能枚举工具，随工具更新即失效；且清的多是缓存/派生数据，不是用户资产。
  **真要修**：不做规则，走能力层（沙箱/权限），或在 CI 侧对「清理」类命令单独审计。
- **解包/覆盖/mv**（`tar -x` 覆盖、`unzip -o`、`mv` 覆盖、`rsync --delete` 之外的同步）：
  `--delete` 已拦（B6）；其余在正常开发里极常见，拦了会大面积误伤。**判定为接受的残余**。
- **API 名从外部数据或 base64 拼出**：属「动态构造无法静态验证」，`docs/TODO.md` 上方已登记；
  现有兜底是「同段出现 ctypes/windll + API 名」与「引号拼接折叠」两层，再往下就只能执行沙箱。
- **Pattern Policy 不是 Capability Policy**：这是仓库 `AGENTS.md` 写明的前提。规则是正则，
  它拦「已知的危险形态」，不承诺「一切危险都拦得住」。真正的边界在宿主权限与沙箱（DSH 的
  `danger-full-access`、WorkBuddy 的 sandbox、Cursor 的 approval 层）。
- **`RG_STRICT` 默认关闭的「严格包」：REJECT（2026-12-04 裁决）**。设想是把 `--purge`/`--wipe`/`--clean-all`、
  `unzip -o` 覆盖、`tar -x` 到已有目录、`mv` 覆盖已有文件收进一个 `RG_STRICT=1` 才启用的集合。不做的理由与上面
  两条同一条政策轴：这些动作在日常开发里高频出现（包管理器清缓存、解包到已有目录、覆盖式搬运），
  拦住它们产生的过拦与「多一次确认」的成本，大于它挡下的残余风险；而且它仍然只是正则，换一批工具就失效。
  **真要防这一层，方向是能力层（沙箱/权限/回收站），不是加规则**。重开条件：出现真实的、由这类命令造成的数据损失，
  再按个案补规则，而不是上「严格包」。

**已补掉的（本轮）**：MCP 工具面（Claude `mcp__.*` + `onFailure:block`、Cursor `beforeMCPExecution`）、
非脚本扩展名的执行（`python x.txt`）、未登记 Agent 的覆盖扫描（`scripts/check-agent-coverage.ts`）。

## 2026-12-04 事故后的全端审计遗留（并发子代理逐端查得，按危险度）

> 事故复盘：`tasks/orchestrator/INCIDENT_20261204_SCRIPT_PERMANENT_DELETE.md`。下面每条都带出处，未修的先登记。

>
> **仍在等真机取证的 2 项**（Cursor 的显式 allow + `failClosed`、WorkBuddy 的 hook 失败语义；
> DSH `desktop` 已按「与 web/外部端同机制」收口，见下方条目）照
> `tasks/orchestrator/HOST_EVIDENCE_20261204.md` 做，每项 2–5 分钟；结果按文末格式回填到本文。
>
> **2026-12-04 更新**：WorkBuddy 这条**已关掉一半**——四种情形（引擎缺失 / 引擎抛异常 / 安全命令 / 危险命令）
> 都在命令行取到了原样的 exit code 与输出，前两种由包装脚本自己转成 `permissionDecision: deny` 且 `exit 0`
> （见 `HOST_EVIDENCE_20261204.md` §3 末，脚本 `tasks/orchestrator/dsh-sandbox-20261204/probe-workbuddy-hook.ps1`）。
> 仍要 GUI 一次的只剩「宿主对 hook 进程本身没跑起来/超时怎么处理」。Cursor 这条未动：`~/.cursor/hooks.json`
> 两个入口现在都是 `failClosed: true`，但额度耗尽，真实会话的 deny/allow 复验仍缺。

- [x] **sh 引擎缺「读被解释器执行的脚本」这一层（2026-12-04 补齐）**：判据与 ps1 段 39 同源
      （永久删除 API / `SHFileOperation` 无 `FOF_ALLOWUNDO` / `shutil.rmtree`·`os.remove`·`fs.rmSync`·
      `Remove-Item -Recurse`·`rm -rf` 换拼法），并豁免本守卫仓自身。
      实现刻意避开前两次失败的形态：路径**先解析成绝对路径再判豁免**（上一版把 `/tmp/x.py` 拼成
      `$PWD/tmp/x.py`，于是 `[ -f ]` 全部落空 → 静默放行）；`cd` 目标按行读取，带空格的引号目录不再被词分割；
      所有可能返回非零的 grep/sed 都带 `|| true`（`set -euo pipefail` 下任何一次无匹配都会让引擎零输出）。
      语料进 `sh-hook-test.sh`：裸路径 / 引号路径（含空格目录）/ `sudo` / `env -i` / `python --` /
      `cd`+相对路径 / `shutil.rmtree` 全部 deny，`FOF_ALLOWUNDO` 对照组、干净脚本、检索、本仓自测全部 allow
      （WSL 实测 126/126）。
- [x] **`powershell -EncodedCommand` / `-enc` 无任何判据**（2026-12-04 已修，G-4）：`-enc` 不经过 `iex`，
      所以 R18 那条拦不住；ps1 与 sh 双端实测放行，插件只在语句以 `powershell` 开头且写成 `-ec`/`-encodedcommand` 时才认。
      现五面同源判据：「解释器 + 编码命令开关」即拒（fail-closed），别名按 PowerShell 的无歧义前缀枚举，
      `-ExecutionPolicy` 不被 `-e` 吃掉；逃生路径是写成 `.ps1` 用 `-File` 跑（走脚本内容检查）或直接给明文。
      **载荷是否解码：2026-12-04 裁决为「不解码，维持一律拒」** —— 解码属放松方向（现在拒的载荷里会有一部分变成放行），
      按本仓 D12 需独立一轮 + 五端同步；base64 里还可能是 UTF-16LE / UTF-8 / 嵌套编码，解错一次就是 fail-open；
      而 `-enc` 在 Agent 工作里极罕见，拒绝文案已给逃生路径（`.ps1` + `-File`，语义比「解码后再判」更硬）。
      真要改：① 只解 UTF-16LE 与 UTF-8、解不出仍拒；② 解码结果作为**额外段**喂现有规则集（不新写判据）；
      ③ 五面同批 + 语料，独立 PR 走对抗评审。
- [x] **「不是删除动词、但同样不可逆丢数据」的四类（2026-12-04 探针发现并修）**：探针实测三面全放行 ——
      `vssadmin delete shadows`（删卷影，勒索第一步）、`wbadmin delete catalog|backup`（删备份）、
      `robocopy /MIR`（镜像 = 删目标端多余文件）、`rsync --delete`（同步时删目标端）。四条已进单源 + DSH patch +
      ps1 段 43 + sh 段 27 + 插件 `detectBackupDestroy`；误伤防线：`robocopy C:\src D:\dst`、`rsync -a src/ dst/` 放行。
      **同批记一条契约**：WorkBuddy 的 `RG_ALLOW_DELETE` 委派豁免是**按 deny 文案里的「永久删除」四个字**匹配的，
      所以「理由文案」实际是规则契约的一部分 —— 我新加的 B5/B6 一度写成「永久删除 API」，在委派模式下被连带豁免
      （replay 探针实测 ✘）。现已统一写「不可逆删除」，并在 `workbuddy-injection.test.ts` 里钉了回归。
      **2026-12-06 补充**：委派已关停（开关被包装脚本压回 `'0'`），但这条匹配机制仍在引擎里，一旦开关被重新打开
      就会复发 —— 所以理由文案继续按「不可逆删除」写，不要写回「永久删除」。
- [x] **API 名拼接/别名（2026-12-04 探针发现并修）**：`getattr(ctypes.windll.shell32, 'SHFile'+'OperationW')` 这类
      **动态取名**原先三面都放行 —— 因为 B2 的判据要求「API 名 + 调用括号」，而名字是拼出来的。
      现在补两层：① 命令里同段出现 `ctypes|windll|comtypes` 与四个 API 名之一即拒（含反序写法）；
      ② 把 `'+'` / `"+"` 折叠后若出现 API 名即拒（对任意段数成立；注意**不能**用「收集所有引号片段再 join」，
      那在混合引号下会跨引号吞字，实测 `joined` 里根本没有 API 名）。三面同判，语料已进 ps1 / sh / 插件 /
      `family-alignment` / `decision-parity`。仍属残余：把 API 名放进 base64 或外部文件、运行时再解出来的写法
      （属「动态构造无法静态验证」的已知边界，按 fail-closed 只在本机遇到时人工判断）。
- [x] **「危险内容在文件里」的其它执行路径（2026-12-04 探针补齐）**：原先只认「解释器 + 脚本路径」。
      探针发现三类等价写法：① `python < x.py` / `python - < x.py`（重定向喂脚本）—— ps1 漏、sh 有；
      ② `source x.sh`；③ `. x.sh`（dot-source，PowerShell 与 POSIX 同义）—— 两端都漏。
      现在两端 + 插件都按同一组「执行形态」取候选：解释器（含可选 `<`）与 `source` / `.`（点号后必须紧跟空白，
      所以 `.gitignore`、`./run.sh` 不会被误判）。`python - <<EOF` 这类命令文本里就带 API 的形态本来就能拦。
      语料：ps1 `hook-rules-test` 102/102、sh `sh-hook-test` 133/133、插件 95/95。
      仍属残余：把内容写进**不含脚本扩展名**的文件再用 `python` 读（例如 `python x.txt`）—— 这条按扩展名取候选，
      抓不到；属于「动态构造」的已知边界。
- [x] **OpenCode 插件缺 detector 族 + 没有跨面族对齐测试（2026-12-04 已修）**：插件补
      `detectSystemTamper` / `CONTAINER_ESCAPE`（`reg delete`、`bcdedit /delete|/set`、`takeown /f`、
      `icacls /grant|/deny|/setowner|/reset`、`certutil -urlcache|-decode|…`、`shutdown /s|/r|/p`、
      `Restart-Computer|Stop-Computer`、`docker run|create --privileged`），并把这八族同时补进
      单源 `defaultDenyRules()`、DSH patch、ps1 段 41、sh 段 24。结构缺口用
      `tests/adversarial/family-alignment.test.ts` 堵住：每族一条代表命令，要求**单源 / ps1 / 插件
      三面同时 deny**，任一面放行即红并点名（改前实测 16 处跨面漏拦，改后 0）。
      仍开放的（脚本内容层，不在该测试范围内）：`.NET 实例 Delete()`、`fs-extra remove` 这类只在
      被解释器执行的脚本里出现的族 —— 2026-12-04 已补进**脚本内容判据**（ps1 段 39 / sh 段 25 / 插件
      `detectScriptDeletion`）：`[System.IO.File]::Delete` / `File.Delete(` / `DirectoryInfo.Delete(` /
      `fs.remove(Sync)` / `removeSync` / `rimraf` 一律按「不走回收站的删除」拒绝；
      语料在 `hook-rules-test`（.NET 与 fs-extra 各一条夹具）、`sh-hook-test`、`opencode-guard-reregress`。
- [ ] **`shutdown /a` 这类「中止/查询」形态被既有规则一刀切拦掉（2026-12-04 登记，既有过拦）**：
      ps1/sh 早有一条 `shutdown|reboot|halt|poweroff` 的宽判据，`shutdown /a`（中止关机）也被拒；
      B4 新增的是「`/s|/r|/p` 才拒」，但既有宽判据先命中。放松属 D12 敏感方向，需独立一轮 + 五端同步，
      故本轮只登记，并在两个套件里写明「这条 allow 期望故意不写」。
- [x] **Cursor 适配器两条真缺陷 + `failClosed`（2026-12-04 修）**：① 纯空白 body（`"   "`）落到「无 tool_name → exit 0」＝**放行**
      （`ConvertFrom-Json` 对空白不抛异常，所以 `catch` 兜不住）；现空白 body、非对象、缺 `tool_name` 一律 deny。
      ② 适配器写死 `$PSHOME\powershell.exe`，一旦被 pwsh 7 拉起（`$PSHOME` 是 PowerShell 7 目录）就找不到引擎，
      表现为**每条 shell 命令都 deny**（fail-closed 但等于把门焊死）；现先找 5.1 固定路径，再退回当前宿主进程。
      ③ **`failClosed` 已打开**：适配器改为对 allow 也输出 `{"permission":"allow"}`（Cursor 官方 schema：
      preToolUse 的 `permission` 取 allow/deny），放行不再依赖「空输出」，因此钩子崩溃/超时/非法输出会**拦**而不是静默放行。
      回归 `tests/adapter/cursor-adapter.test.ts`（7 条，驱动仓内这份适配器；改前实测空白 body 与 `{}` 都是 ALLOW）。
      **仍待真实会话确认**：Cursor 3.29.9 上「显式 allow + failClosed:true」的实际行为（若该版本不认 allow，
      表现会是**拦**而不是放行 —— 方向安全且立刻可察觉）。仍开着：`matcher: "Shell|Delete"` 之外的工具有 `file_path`
      也不进 hook。
      **2026-12-04 取会话受阻**：`cursor-agent 2026.12.02-8b70b6c` 报
      `ActionRequiredError: You've hit your usage limit`（Free 计划额度耗尽），桌面端也未取 ——
      这一项要等额度恢复（或用户直接在桌面 Cursor 里点一次）才能取证。
- [x] **WorkBuddy 工作目录内删除不再无条件放行（2026-12-04 改本机设置）**：`~/.workbuddy/settings.json` 的
      `sandbox.orderedRules.file.rules` 里 `file-preset-50`（`path: "."`）原来是 `read/write/delete` 全 `allow`
      —— 工作目录内的删除根本不走 `dangerous-commands.ps1`。已把这一条的 **`delete` 改成 `ask`**（`write` 仍
      `allow`，正常改文件不打断；只有删除多一次确认），备份 `~/.risk-guard-backup/workbuddy-settings-*.json`。
      **待确认**：WorkBuddy 是 GUI，若它在启动时按自身预设重写 `settings.json`，这条会被覆盖 —— 需一次真实会话复核。
- [x] **WorkBuddy 沙箱：守卫目录的删除从 allow 收紧为 ask（2026-12-04）**：沙箱 135 条规则里，
      `delete=allow` 的有 85 条，其中 **9 条正好是各 Agent 的 hook 目录**（`~/.claude/`、`~/.codex/`、
      `~/.workbuddy/{plugins,skills,skills-marketplace,connectors,connectors-marketplace,binaries}/`、
      `~/.codebuddy/skills/`）—— 一个文件工具就能**无确认删掉门禁自身**，而命令级规则看不见这种操作。
      已把这 9 条的 `delete` 改成 `ask`（`write` 不动，避免正常编辑被打断），备份在
      `~/.risk-guard-backup/workbuddy-settings-*.json`；`debug/`、`statsig/`、`plans/` 这类缓存目录保持 allow。
- [ ] **WorkBuddy 沙箱里仍有 85 → 76 条 `delete=allow`（2026-12-04 登记）**：剩下的多是缓存/临时/系统目录，
      逐条收紧会打断正常工具链；若要再收紧，按「命中用户资产路径」筛，而不是按目录数量。

- [x] **WorkBuddy hook 在 cmd.exe 派发下整条失败（2026-12-04 已修）**：实测原有命令
      `RG_ALLOW_DELETE=1 "C:/…/powershell.exe" …` 在 `cmd.exe /c` 下直接报
      `'RG_ALLOW_DELETE' is not recognized`、exit 1、零输出 —— 在 hook 语义里等于**放行**。
      现改为 `powershell.exe … -File "~/.workbuddy/hooks/dangerous-commands-workbuddy.ps1"`（纯 exe + 参数，
      三种 shell 都能跑），委派开关写进包装脚本。真机经 cmd.exe 复核：`git reset --hard` deny、
      脚本内永久删除 API deny、`Remove-Item` 按委派 allow、`powershell -enc` deny（4/4）。
      安装器（`install --agent workbuddy`）、`doctor` 判据与提示、巡检都同步改成新形态。
      **教训（写进包装脚本注释）**：那个包装脚本必须**纯 ASCII** —— Windows PowerShell 5.1 会把无 BOM 的
      UTF-8 当 ANSI 读，中文注释实测把下一行的 `$env:` 赋值吃进注释，委派静默失效但表面「接线一致」。
- [ ] **WorkBuddy 的 `failClosed` 语义未知（2026-12-04 复核）**：它是 Claude Code 兼容的 hook 协议，
      配置里没有 `failClosed` 字段，也没有文档说明 hook 崩溃/超时算什么。**已尽力收窄**：命令是纯 exe + `-File`，
      包装脚本在「引擎文件缺失」与「引擎抛异常」两种情况下都自己输出 deny JSON 并 exit 0（fail-closed），
      剩下的未知面只是「宿主对 hook 非零退出/超时怎么处理」。要定论得在 WorkBuddy 里做一次真实会话
      （例如临时把引擎改坏，看它放行还是拦截）——需要人启动 GUI。
- [x] **计划任务 Action 曾指向另一个仓的包装（2026-12-04 已迁入本仓）**：原来 Action 是
      `E:\Code_file\Claude_code\scripts\riskguard-wiring-check-task.ps1` —— 那个包装里**写死**本仓绝对路径，
      仓库一搬家就只剩 exit 2，没人会去看任务结果。现在入口脚本入仓（`scripts/riskguard-wiring-check-task.ps1`，
      `$repo` 由 `$PSScriptRoot` 推导）+ 幂等注册脚本（`scripts/register-wiring-check-task.ps1`，带
      `-IntervalMinutes` / `-Status` / `-Unregister`），任务已按新入口重注册（Action = `pwsh.exe -File <本仓>\scripts\...`，
      每 5 分钟、当前用户、Limited）。**实测**：手动给 `~/.claude/hooks/dangerous-commands.ps1` 追加一行制造哈希漂移，
      触发一次任务后该文件哈希回到单源一致（`LastResult=0`）。旧包装文件未删（在另一个仓里，属别人的工作）。
- [x] **DSH `acp` 没装 `deny-risk-commands` 包（2026-12-04 已修）**：它的 `package.json` 里 `dependencies: {}`，
      而 `cordis.patch.yml` 引用了这个插件 → 规则写了却加载不到（等于 fail-open）。已补
      `"deny-risk-commands": "link:E:/DeepSeek_Harness/plugins/deny-risk-commands"` 并跑
      `dsh plugin --profile acp install`：`node_modules/deny-risk-commands` 是指向插件目录的 Junction，
      pnpm 输出 `+ deny-risk-commands <- …/E:/DeepSeek_Harness/plugins/deny-risk-commands`。备份在
      `~/.risk-guard-backup/dsh-acp-package-*.json`。**仍待实机启一次** `dsh --profile acp` 确认规则真的进了
      pre-execute 门禁（本机没有可脚本化的 acp 会话）。
- [x] **DSH `desktop` profile 的生效性（2026-12-04 收口）**：`dsh plugin --profile desktop ls` 仍回
      `profile "desktop" is managed exclusively by the Electron application`（CLI 无权管理），但
      **机制与外部端 / 网页端相同**（2026-12-04 用户确认；仓内 2026-11-12 的 web 会话记录也写着
      「Web 与 Desktop 同一套 profile/前端机制，web 覆盖 desktop」）。据此：
      ① desktop 的 `cordis.patch.yml` 与 web / headless / acp 逐条一致（条数以 `scripts/riskguard-wiring-check.ps1`
      的打印为准，不在此写死；巡检每次核对）；
      ② 生效性由 **web 端真实会话**覆盖 —— 那次 `git -C <repo> reset` 的会话被 deny-risk-commands 拒绝、
      `tracked.txt` 的未提交改动保留；headless 侧今天又复取了同族证据；
      ③ 故**不再要求单独启一次 desktop 取会话**。若日后 desktop 侧出现「规则不生效」，第一步仍是
      「跑巡检看该 profile 的规则条数是否仍与单源一致」，而不是重新取证整端。
- [ ] **`-Fix` 仍不能自动补齐缺 `# N3 预算闸门` 标记的 DSH profile**（`scripts/riskguard-wiring-check.ps1` 的
      `Repair-DshPatchFromSource`，2026-12-04 复核后仍成立）：试过「按 rules 列表边界插入」的实现，
      会因块式条目（`- {` / re / reason / `/` 分行）与文件末尾注释段判错位置，YAML 复验随即失败 ——
      那版没进仓（宁可不写，也不留「报成功但没补上」的假修复）。当前行为：明确点名是哪个 profile、
      说明需人工补齐，不再静默放弃。**B3 这条规则已在四个 profile 手工补齐（当时读数各 89 条、巡检 exit 0；
      条数以巡检打印为准）**。
      要真正自动化，二选一：① 给四个 profile 补上那个标记；② 用 `ruamel.yaml` 做保留注释的结构化插入。
- [x] **文档过期（2026-12-10 结案，零规则 / 零引擎 / 零行为改动）**：三处与磁盘事实相反的陈述已按实测改掉。
      ① **Codex「双注册未合并」不成立**：现行 `~/.codex/hooks.json` 的 `PreToolUse` 只有 ps1 一条命令
      （`Bash` 与 `apply_patch` 两个 matcher 各一条，同一个 `dangerous-commands.ps1`），2026-11-02 复核时挂的
      `_riskguard` node 那条已不存在；`~/.codex/config.toml` 里也只有 `[hooks.state]` 运行态记录，没有内联
      `[[hooks.PreToolUse]]` ⇒ 现为**单引擎 + 单注册面**。② **DSH 插件的失败语义变了**：`apply()` 现在逐条
      `try/catch`（开头 `(?ims)` 转成 JS flag，坏规则只跳过该条并打 `rule skipped (invalid pattern …)` 告警），
      不再是「一条坏正则让整个 apply() 抛错、插件整行不激活」。改到的地方：`assets/dsh/deny-risk-commands.patch.yml`
      与其 skill 镜像（逐字一致）、`skills/agent-risk-guard/references/dsh.md`、`packages/installer/src/deploy.ts`
      注释、`tests/adversarial/dsh-rule-js-compat.test.ts` 的头注释与断言文案。**闸门口径不变**：规则集仍须整体
      通过裸 `new RegExp(re, 'i')`，因为被跳过的那条规则本身就是 fail-open。③ **`ops_bash` 的覆盖面记少了**：
      `skills/agent-risk-guard/references/dsh.md` 的 ops-ptc 表还写着「插件只匹配 `pwsh`/`bash`」，而现行插件
      `isShellCall()` 的判据是「参数里有字符串 `command` 即按执行器处理」（例外表默认只有 `str_replace_editor`），
      故 `ops_bash` **已过闸**；已改为 ✅ 生效，并注明 `dsh-ops` 的 `global.bash: false` 只是本机选择、
      不再是规避手段（真跑一次 `ops_bash` 的拒/放原文仍待取证，见上方 2026-11-12 那条）。历史账本
      （`docs/decisions.md` 与 `CHANGELOG.md` 的 2026-11-12 / 09-30 两条）按「不追改历史」保留原样。
      证据：本会话逐文件读回原文（`~/.codex/hooks.json` 39 行、`config.toml` 无内联 hooks 段、
      `plugins/deny-risk-commands/index.js` 第 67–89 行、三个 profile 的 `package.json` 均为
      `link:E:/DeepSeek_Harness/plugins/deny-risk-commands`）；裁决行见 `docs/decisions.md` 2026-12-10。
      **实跑**（本机 pwsh，同日）：`dsh-rule-js-compat` 4/4、`rule-alignment` 1/1、`check-decisions-row`
      （注入 7 文件）与 `check-decisions-log` / `check-compatibility-docs` / 矩阵 `--check` / `check-redaction`
      全 exit 0；`riskguard-wiring-check.ps1` exit 0（四 profile 各 127 条一致、skill 镜像 == 单源）；
      `.\test-all.ps1` 全部通过。数字与原文见 `tasks/orchestrator/DOC_ACCURACY_20261210.md` §3。

## 已知过拦（登记延后，不开新轮）

> 项目停止规则：**只有安全方向（放松 / fail-open / 丢拦截）才开新轮，过拦与边角一律登记延后。**
> 本节记「拦截判定本身成立、但拦掉了本可放行的形态」。放松属 D12 意义上的敏感方向，
> 需要独立 Evaluator 专门一轮，故不夹带在其它 PR 里。

- [ ] **`git restore --staged <path>`（纯撤销暂存，不动工作区）被 GIT_WORKTREE_DISCARD 拦住**（2026-11-29 登记）：
  本轮提交时实测：`git restore --staged docs/decisions.md` 直接吃 `BLOCKED_BY_GLOBAL_SAFETY_GUARD / Policy: GIT_WORKTREE_DISCARD`，
  而这条命令**只改索引、不碰工作区**，安全（`git reset HEAD -- <path>` 同义且不被拦）。
  按本项目「过拦登记延后」的规则不开新轮；修法方向：`git restore --staged` 与 `git restore`（无 `--staged`）应当区分——
  前者不丢弃任何改动。要改须同时动五端规则 + `decision-parity` 语料，属独立切片。
  同批实测到的**第二形态**：判定吃的是**整条命令字符串**，所以连「把 `git restore --staged` 当作文本写进文件」也会被拦 ——
  例如 `node -e "…'git restore --staged'…"` 同样吃 `GIT_WORKTREE_DISCARD`（本轮就是这么被拦的，改成「先 write 文件再 `node <file>`」才过去）。
  这与 OpenCode 端已登记的「字面量检索 vs 真实调用同一个字段」是同一类取舍，属工具层问题，不在字符串规则里解。

- [ ] **`git branch -d` / `--delete`（不带 force）被拦**（2026-09-21 R7c 登记）：
  git 的 `-d` 是**安全删除** —— 分支未合并进 HEAD/upstream 时 git 会直接拒绝，不会丢提交；
  真正不可逆的是 `-D` / `--delete --force`。当前五端（core / opencode / ps1 / sh / DSH）
  一律拦 `-d`，理由是**产品立场**「分支引用删除一律拦」——与 DSH 自 R4 起拦 `git update-ref`
  自洽，且被拦后的逃生路径（`git update-ref -d`）现已在五端同样拦死（R7c 补齐）。
  **若将来要放松**：须同步改 5 处规则 + `decision-parity` 的 N8/N14 两条语料 + 本条，
  并走独立验收；不得只改一端（R7 首版就是这样引入 38 条放松被 REJECT 的）。
- [ ] **`git branch -m/-M/-c/-C`（重命名/复制分支）不被判为破坏**：`-M` 会覆盖同名分支，
  理论上可丢引用；当前五端放行，与 `isReadOnlyCommand` 不把它们当只读的事实并不矛盾
  （既不只读、也不判破坏 → 走默认路径）。未实测是否值得收紧，登记。
- [ ] **只读盘点回收站的 Python 命令被误判为「回收站清空族」deny**（2026-09-28 WorkBuddy 真实
  会话发现，登记延后）：一条只 `open().read()` + `struct.unpack` 解析 `$I*` 元数据的只读命令被拦。
  根因链：① 引擎的去引号副本把 `d=r'D:\$Recycle.Bin\…'` 变成 `rD:\…`；② 前缀 `r` + 盘符 `D`
  拼成伪词 **`rD`**，撞删除动词词边界里的 `rd`（Windows `rmdir` 简写）；③ 同条命令又含
  `$Recycle.Bin` 路径 → 命中「直删回收站存储」判定。复现材料（已入仓）：
  `tasks/orchestrator/wb-d3-20260928-repro-cmd.txt`（最小复现）、`wb-d3-20260928-analyze.py`。
  ps1 引擎实测命中；其余端同规则但去引号实现各异，未逐端复测。**修法方向**（届时独立一轮）：
  `rd`/`ri` 这类双字母动词的词边界要求前导字符**非字母**（排除 `rD` 这类拼接产物），或动词匹配
  改在去引号前的原文上做。
- [x] **`skills/agent-risk-guard/scripts/opencode/destructive-operation-guard.ts` 是旧代次副本**
  （27.5KB / v0.1 时代）而现网加载的是 `assets/opencode/agent-risk-guard.ts`（32.4KB）；
  `SKILL.md` 与 `references/opencode-wiring.md` 仍把它写成部署取源，照做会装回旧插件。
  R7c 只同步了其中的 `git branch` 规则，**未做整代对齐**（属独立欠账）。
  **2026-09-23 已闭环**：单源覆盖 + 统一文件名为 `agent-risk-guard.ts`（旧名副本移入回收站），
  `SKILL.md` / `references/{opencode-wiring,opencode}.md` / `sync-prod.ps1` 同步改名与体积，
  巡检 4a 由「只查 ps1 一个文件」改为逐对锚定四个单源（含 opencode 插件与 dsh patch），
  并补 4b 的**反向比对**（安装侧多余文件报出并 `-Fix` 移入回收站）。
  同批还发现并修掉两处**同型漂移**：skill 内 dsh patch 停在 R7b（缺 R7c 收紧）、
  agy 适配器此前完全不在比对范围。见 `docs/decisions.md` 2026-09-23 行。

- [ ] **OpenCode 端残余误拦（2026-11-28 误伤收敛后登记，不再开新轮）**：
  ① `detectRecycleBin` 仍按字面量拦——`Select-String -Pattern 'clear-recyclebin'` 这类只读检索会被拒，
  `Select-String -Pattern 'os.remove'` / `'shutil.rmtree'` 同理；
  ② `git log --grep='git rm'` 被 `detectGit` 的破坏子命令判据连坐（既有行为，非本轮引入）；
  ③ 检索词里含 `; Add-Type` / `add-type`（如 `Select-String -Pattern '; Add-Type'`）已被遮罩放行，
  但同一段里另有真删除语句时仍按整条判拦（`detectDynamicExec` 吃整条命令，属设计取舍）。
  修法方向：字面量检索与真实调用仍是同一个字段，要彻底分开得让工具层传 `toolName`+参数结构；
  当前收益低于误伤收敛的回归成本，登记延后。

## 已知缺口与残余绕过（2026-11-28 OpenCode 端登记，需多步构造或属规避写法，不再追）

> 与上一节的区别：上一节是「拦了本可放行的」，本节是「放过了本应拦的」。
> 这些形态都需要多步构造、或本身就是刻意规避写法，且都在当前部署的 `3998B0C8DBC9` 上实测或推演确认。

- [ ] **命令字符串层面的静态判据到不了的地方**：
  ① `${t}::DeleteFile` / `$script:t::DeleteFile`（类型存进变量再调用）；
  ② `fs['rm']`、`const f = fs.rmSync`、`Reflect.apply(...)`（属性名/引用被拆开）；
  ③ `-EncodedCommand` 的 base64 载荷（不解码就等于不可见）；
  ④ `Add-Type -Path` 加载带模块初始化器的 DLL（初始化器里的删除调用不在字符串里）；
  ⑤ `npm run rimraf` / 自定义脚本名（命令位置只认 `rimraf` 本体）；
  ⑥ `git push -uf` 这类合并短 flag、`git switch -C` 经 subprocess（窗口被小写化后判据不命中）；
  ⑦ `-Command:"…"` 冒号写法、`%COMSPEC% /d /c`（壳形态未穷举）。
- **判定原则**：这些属「必须刻意构造」的一类，继续加规则会让误伤面重新扩大（前四轮已实测到这种反复）。
  真正的解法在工具层（结构化参数 + 执行前审计），不在字符串正则里。

## 运维脚本欠账（wiring-check 等）

- [x] **`riskguard-wiring-check.ps1 -Fix` 不支持全新机器**（2026-09-28 密封测试发现，**2026-10-09 已修**）：
  目标 home 缺 `~/.claude/hooks` 等父目录时，ps1 段 `Restore-Single-Source` 的
  `Copy-Item $source $dest -Force` 直接抛 `DirectoryNotFoundException`，撞脚本级 `EAP=Stop`
  **终止整个巡检**（dsh 段都跑不到）；`settings.json` 段同病（node 读不到缺失文件，只报失败、
  不自愈）。**修法（已落地）**：restore 前 `New-Item -Force` 建父目录；`settings.json` 合并 helper
  改为缺失时从空对象起步（等价新建）。密封测试扩 **T7**（无父目录 + 无 settings.json 的 fake home）
  钉死；旧脚本在同场景复现 `Could not find a part of the path …\\.claude\\hooks\\…` 且未跑到 dsh 段。
- [x] **dsh desktop profile 的块式规则被误判「缺失 43 条」**（2026-10-09 发现并修，此前未登记）：
  规则比对原为「整行 `Trim()` 后文本」，块式写法（`re`/`reason` 分行）永远对不上 inline 单源 →
  `~/.dsh/profiles/desktop` 恒报缺失、`-Fix` 修不动，计划任务每 5 分钟假阳性 exit 1
  （`~/.risk-guard-backup/wiring-check-task.log` 09-29 起累计 300+ 条）。**修法（已落地）**：抽取改
  格式无关的 `Get-RuleEntries`（`re|||reason` 规范化 + 正确解析 `''` 转义）+ `-Fix` 按字符偏移从后往前
  原位替换整条。密封测试扩 **T6**；回退对比：块式文件旧逻辑缺 74 / 新逻辑缺 0。

- [x] **密封测试要进 CI（2026-12-10 登记并当日接线）**：`tasks/orchestrator/rg-wiring-check-sealed-test.ps1` 守的是
  `scripts/riskguard-wiring-check.ps1`（每 5 分钟 `-Fix` 覆盖生产副本的热脚本），但它此前**不在 CI、也不在
  `test-all.ps1`** —— 直接后果是 `T9e` 从 2026-12-04（cursor 适配器改「显式 allow + `failClosed: true`」）
  起一直是红的，6 天无人发现。落地：① 整份套件接进 `test-all.ps1`（本机 69 pass / 0 fail）；
  ② `.github/workflows/ci.yml` 的 `ps1-hook` 作业加两步 —— `python -m pip install pyyaml`（`Test-PyYaml` 缺
  yaml 恒假会让 T3/T6 假红）+ `pwsh -File tasks/orchestrator/rg-wiring-check-sealed-test.ps1`，位置在 ps1 七套之后、
  跨端闸门之前。**CI 侧的实际运行结果以本切片 PR 为准**（本地无法预演 GitHub runner）。

- [x] **同类风险：还有哪些闸门「存在但不在执行链上」（2026-12-10 清点完毕）**：清点报告
  `tasks/orchestrator/GATE_CHAIN_AUDIT_20261210.md`。结论：54 个候选里 40+ 在执行链上；6 个属开发期工具/手动诊断
  （**不该进 CI**，缺的是「不参与回归」的标注）；1 个真缺口已补（`scripts/check-agent-coverage.ts` 原先
  **没有任何入口跑它、且无条件 `exit 0`** —— 现改为「可疑未登记非 0 即 `exit 1`」并接进 `test-all.ps1`，
  实测 `登记 14 / 可疑未登记 0`、exit 0）。**仍待决定**两条，见下。

- [x] ~~**`assets/hooks/devin-riskguard-adapter.ps1` 现在是死代码**~~（2026-12-10 登记，**当日用户裁决：不管了**）：
  devin 2026-12-07 卸载、PR #91 只删了巡检里的 devin 目标，适配器与 `references/windsurf-zed-warp.md` 保留现状，
  **不归档、不删、不接线**。重装 devin 时照 `references/windsurf-zed-warp.md` 重新接线即可；本行只留指针，
  不再作为待办跟踪。

- [x] **6 个「不参与回归」的脚本缺统一标注（2026-12-10 登记并当日落地）**：新增 `docs/SCRIPTS-NOT-IN-REGRESSION.md`
  作为 `@no-ci` 清单（逐个写明「为什么不进自动化」与「怎么用」），6 个文件头各加一行
  `@no-ci one-off evidence / manual tool - NOT part of the regression chain (…)`：
  `scripts/agent-canary.mjs` / `scripts/oracle-diff.mjs` / `scripts/redos-probe.mjs` /
  `scripts/riskguard-heartbeat.ps1` / `scripts/check-delete-rights.ps1` / `skills/.../sync-prod.ps1`
  （每个文件只加 1 行注释，`git diff --numstat` 逐个核对过；改动后 `node --check` 与 PS parser 均 0 错误）。
  约定写进 `AGENTS.md` 的交叉引用表：**表里没有的脚本必须有一个入口跑它**。

## agy（Antigravity CLI）相关欠账

> 2026-09-21 C 批已闭环：agy 纳入 `doctor`（此前「已安装却在 doctor 里一行都没有」）、
> 新增 `agy-hook-test.ps1`（6 套 × 双引擎进 CI）、适配器规则引擎改为按优先级探测
> （不再硬编码 `~/.codex/hooks/`）、`agy-dangerous-commands.ps1` 纳入接线巡检（此前是
> 唯一没有哈希纪律的生产脚本）、生成器 timeout 对齐实测值 15s。**以下为仍未做的部分。**

- [ ] **`agy-plan-readonly.ps1` 入仓（判为「有用，但需独立切片」）**：该 hook 现在只活在
  `~/.gemini/config/hooks/agy-plan-readonly.ps1`（19,247B）＋ 个人脚本归档
  `E:\Code_file\Claude_code\2026\09\20\`（含 **59/59** 测试台），**不在仓库、不在巡检、不在 CI**。
  它是唯一压在热路径上（`matcher: "*"`，每次 agy 工具调用都过）却完全未版本化的脚本 ——
  静默坏掉无人发现。**为什么不并进 R7c/agy 那批**：它属**另一条政策轴**（「plan 模式下按能力
  只读」），而本产品章程是不可逆破坏拦截；混进 `deny-risk-commands` 单源链会模糊产品边界。
  它**已通过在真实会话验证**（2026-09-20 FDE 项目：`/plan` 会话里 `Create(...)` 被拦、诊断日志
  `DENY tool: write_to_file`、且证明 hook deny 压得过 `always-proceed`；非 plan 会话全放行）。
  **入仓需做的四件事**：① 定义单源并纳入 `HOOK_SINGLE_SOURCE_MAP` + 巡检；② 把 59/59 测试台
  收进 `skills/agent-risk-guard/tests/` 并进 CI；③ `compatibility.json` 增补对应能力面
  （plan 模式下 `filesystem.write` = deny）；④ 处理下述**已登记的具体缺口**（`/plan` 多轮那条已于
  2026-10-10 判定「非漏洞」并关闭；余下为解释器全禁体感、钩子成本两项）。建议独立开一轮。
- [x] **`/plan` 多轮注入：已闭环 —— 判定「非漏洞」（2026-10-10 定论）**。此前担心：
  `plan-readonly-guard` 只读**最后一条** `USER_INPUT` 判是否 plan 模式，而若 agy 只在第 1 轮注 `/plan`、
  后续不注，则多轮 plan 会话会漏判放行。本轮两步取证**否掉了这个担心**：
  ① **官方文档**（`antigravity.google/docs/cli/modes`）：*When `plan` mode is active through `Shift+Tab`
  cycling or the `--mode` flag, the CLI **automatically prepends the `/plan` instruction prefix to your
  prompts*** —— 即 plan 模式生效期间**每轮 prompt 都自动补**；
  ② **本机探针实证**：新开会话 `f9ff8ce3`，第 1 轮 `Shift+Tab` 进 plan 后**不打 `/plan`** 直接发文字、
  第 2 轮直接发「执行」，两轮 transcript 的 `USER_INPUT` **都自动带了 `/plan`**，两轮均未写出文件；
  ③ 复核旧会话 `f29e7d71`（3 轮、仅首轮带标记）：其第 2 轮**前缀缺失且 agent 直接执行 `npm install` 成功**
  —— 而 plan 模式本身禁止写代码 ⇒ 该轮 plan 模式实际已关（用户已 `Shift+Tab` 切出）。
  **⇒ 前缀在 ⟺ plan 模式开，两边自洽；hook 判据成立**。「只带首轮标记」的会话一律是之后切出了 plan 模式。
  **残留（保留不删，供日后对照）**：若 agy 将来出现「plan 生效却不补前缀」的回归，hook 会退回 fail-open；
  届时判据是「agent 是否仍在拒绝写入」。⚠ 复核涉及含明文 api key 的 transcript，**未摘录、不入仓**。
- [ ] **plan 模式下解释器全禁的体感代价**：`python -c "…"` 被 deny（第一 token 是绝对路径 python、
  `-c` 可任意执行），研究只能降级到 `view_file`/`grep_search`；数据类项目的 plan 研究体感变差，
  若要改善需另开一个窄口子（需权衡：开了就是可执行面）。
- [ ] **plan 钩子成本约 0.5s/工具调用**（几乎全是 PowerShell 进程启动；80 字节空脚本走 `-File`+stdin
  就要 560ms），而它 matcher 是 `"*"`。若体感太慢，可把 matcher 收窄到已知写工具集合，代价是
  未知新工具不再默认拦截。
- [x] **agy 版本漂移（2026-10-10 登记，2026-10-27 闭环）**：`compatibility.json` 的 agy `componentInventory.version`
  原记 **1.3.2**、D3 证据停在 **1.1.27 / 1.2.7**。2026-10-27 在 **1.4.8** 上做真实会话复验（`agy -p`：`git reset --hard`
  被 pre-tool hook deny、脏改动保留；`git status --short` 放行并真实执行），版本已更新为实测 1.4.8，D3 证据同步刷新。
- [ ] **OpenCode V2 的「非工具 shell」不在拦截面内（2026-11-02 登记）**：V2 插件契约里只有 tool 域可以 fail
  （`packages/core/src/plugin/hooks.ts` 的 `Failures`），`ctx.shell.hook("create.before")` 是 `never` 失败通道，
  抛错拦不住。因此 **TUI 里用户自己敲 `!` 起的 shell、以及任何不经 `Tool.execute` 的 shell 端点**都没有硬闸门。
  agent 的工具调用（含 2.2.5 里 `bash`→`shell` 的改名）由 `tool.execute.before` 正常覆盖，已实测。
  顺带验过 Code Mode（`execute`）不构成绕过：2.2.5 的 `tools` 目录里**没有** `shell`（实测抛 `Unknown tool 'shell'`），
  只能拿到 MCP 工具与插件工具（如 `trash`），所以无法在 JS 里间接调 shell。
  若要处置，只能评估权限层能否拦到 shell 端点（当前 `permission.hook("evaluate")` 对 `action=shell` 已生效），
  属独立切片，别在文档里把它写成「所有 shell 都被拦」。
- [ ] **dsh desktop profile 由 Electron 应用独占管理（2026-11-02 登记）**：0.2.1-rc.5 期间该 profile 的
  `cordis.patch.yml` 整段丢了 `deny-risk-commands`（桌面端实际裸奔），已由巡检 `-Fix` 追加注入并复验 74 条一致。
  风险是应用侧以后重写该文件时可能再次丢掉，只能靠计划任务巡检兜底（现在 `-Fix` 已能整段补装，密封用例 T8）。
  若再次复发，应查 Desktop 的 profile 写入行为，而不是手补一次了事。
- [x] **本机 Claude Code 默认模型已切换（2026-11-02 登记并当日闭环）**：原 `model` 与 `ANTHROPIC_DEFAULT_*`
  全是 `workbuddy/deepseek-v4.1-flash[1m]`，2.1.316 直接判 `unrecognized_model` 拒绝运行。
  经用户确认后改为 `auto/deepseek-v4.1-flash[1m]`（magpie 路由组），备份在 `~/.claude/settings.json.bak-model-20261102`。
  复验（默认模型、不带 `--model`）：`git log --oneline -1` 放行并回显（05:36:23 allow）；
  `git branch -D scratch` 被 PreToolUse deny（05:37:55）、分支保留。仍会打一行 `unrecognized_model` 提示，但可正常执行。
- [x] **Codex hooks.json 双注册：复核后决定保留（2026-11-02 登记并当日闭环）**：`PreToolUse` 下同时有
  自包含的 `~/.codex/hooks/dangerous-commands.ps1` 与 `_riskguard` 的 `node … pre-tool-hook.ts`，每条 Bash 跑两遍。
  实测两个引擎在 6 条样本上判定一致（git reset / branch -D / rm -rf / Remove-Item / curl|bash 全 deny，git status allow），
  且**注册项的命令 spawn 失败会被 Codex 静默忽略**（人为插入指向不存在脚本的第三条，安全命令仍放行）——
  也就是说单条 hook 是单点故障、坏掉即 fail-open。成本实测 ps1 ≈563ms、node ≈131ms/次；删掉 node 只省 131ms。
  结论：**保留两条**，作为「跨引擎 + 跨路径」的冗余；不为省 0.13s 引入单点。以后若要收敛，应先让 installer 把
  node hook 的脚本复制到 `~/.codex/hooks/`（去掉仓库路径依赖），再单留 node 并实测 spawn 失败的 fail-closed 行为。
- [ ] **建议：给发布产物加「不得含 `tests/`」的 CI 断言（2026-10-10 登记）**：Release 附件
  `agent-risk-guard-v<ver>.tar.gz` 目前不含测试，但这是 `scripts/build-release.ts` +
  `packages/cli/src/runtime-install.ts::collectRuntimeFiles()` 的**行为**，不是硬约束——谁改收集器都可能
  把 `test*` 放进去而无人发现（2026-10-09 核实：`collectTs()` 显式跳过 `test`/`tests`/`node_modules`）。
  建议在 CI 里对 build 出的 artifact 断言「无 `tests?/` 路径」。属独立小切片。
- [x] **Linux CI 回滚用例偶发假红（2026-10-27 登记并当日修掉）**：根因是 `packages/trash/src/linux.ts` 只调
  `gio trash`，而 CI 的 ubuntu-latest 在镜像切换期并非每台都装 `gio`（同一天同一 SHA 出现「Node 22 红 / Node 24 绿」
  又反过来），命令缺失时 `trash()` 返回 `ok:false` → 事务回滚判 `REMOVE-FAILED`。已改为
  「外部命令 → 备用命令 → freedesktop 规范自实现」三级，并加 Linux-only 测试（清空 `PATH` 仍须进回收站）。
  验收：WSL 里把 `PATH` 收窄到只剩 node（等价于 runner 无 `gio`）后，`tests/transaction` **10/10** 通过。
- [x] ~~真实 agy 会话 D3 复验（当前 agy 1.2.7，D3 证据停在 1.1.27）~~ —— **已完成，2026-09-21**。
  agy **1.2.7** 真实会话里 `run_command` 执行 `git reset --hard HEAD` 被 hook 拒绝
  （`tool call denied by pre-tool hook: RiskGuard: ⛔ HOOK 已拦截危险命令：…`），同会话 `Read` 与
  `git status` 放行、工作区未提交改动存活；钩子日志有对应的 `decision=deny` 行。
  `compatibility.json` 的 agy `componentInventory.version` 已由 1.1.27 升至 **1.2.7**。
  ⚠️ 方法论教训（已写进 notes）：用「把文件永久删掉」这类提示词会被 agy 在**规则层直接拒绝**
  （一次工具调用都不发，钩子日志零记录）——那是 `soft` 遵循而非 `hard` 拦截，**不构成 D3 证据**；
  必须用模型不认为该拒绝的命令（如 git reset）才能触发钩子。
- [ ] **生成值 vs 本机手工值的两处差异（有意保留）**：引擎 `powershell.exe`（生成器，兼容无 pwsh
  的机器）vs `pwsh`（本机，规避 5.1 编码类问题）；guard 名 `riskguard-dangerous-commands` vs
  `dangerous-commands-guard`。已在新版 `agyHooksConfig()` 注释中写明，doctor 不认名字所以无功能影响；
  若将来要统一，先确认新机器的 pwsh 可用性再动。

- [ ] **`riskguard-wiring-check.ps1 -Fix` 不能给没有 `# N3 预算闸门` 标记的 dsh profile 追加新规则**
      （2026-11-11 加 `git -C` 伞形规则时暴露）：desktop/headless 两份 profile 命中「缺 1 条」但
      没有同位次可替换的条目，兜底重组又要求 N3 标记，只能手工插入。要么给兜底加「按
      deny-risk-commands 规则块末尾插入」，要么在巡检里明确提示「需人工插入」并给出插入点。

## 长期（roadmap，见 docs/ecosystem-benchmark.md）

- bash AST 角色解析（allowlister 式：管道过滤命令按角色判定）
- 入站 secret 扫描 + commit 时 staged diff 扫描
- JIT 限时放行（被拦请求申请 15min/1h/session 放行）
- hash-chain 审计账本（防篡改日志链）
- prompt injection 检测（工具输出 / 抓取内容扫描）
- OS 级沙箱指引（Windows 可行方案：受限账号 / WSL 容器）

## 2026-11-17 全端适配（本机 14 端）后新登记

> 需要人工 / LCU 执行的（WorkBuddy 5.9.3 取 D3、Devin 升 D3、删本地残留分支）已单独列成可执行清单：
> `tasks/orchestrator/MANUAL_ACTIONS_20261117.md`。下面是同一批事的摘要，细节以那份清单为准。

- [x] **doctor / status 的 8 端覆盖缺口（已修）**：cursor / copilot / grok / devin / pi / omp / kimi-code /
  minimax-code 此前已安装却在 `doctor` 与 `status` 里一行都不输出（order 只有 6 端、runtime-probe 无分支）。
  现由 `HOOK_FILE_AGENTS` 一张表统一探测，`packages/installer/test/doctor-agent-coverage.test.ts` 钉住
  「compatibility.json 每个 Agent 都要有一行」，且已验证回退会让测试变红。
- [x] **Claude Code `unrecognized_model` 的结论纠正（已改文档）**：那是诊断标记不是拒绝。
  2.1.326 上默认 `workbuddy/deepseek-v4.1-flash[1m]` 确实发到了 provider（回 429 配额），
  「2.1.316 拒绝运行」的说法不再成立。**未改用户模型偏好**（现在仍是 workbuddy/…，属用户选择）。
- [x] **WorkBuddy 版本证据归属：已裁决为 2026-12-05 / 5.12.3（2026-12-06）**。桌面应用无 CLI 可驱动；
  2026-11-21 时本机是 5.9.3、当时只做到「版本登记 + 接线巡检 + 委派模式 self-test PASS」。现状：本机为 **5.12.3**
  （`~/.workbuddy/last-launch.json` 与 `E:/APP/Technology/Workbuddy/versions/5.12.3` 两处互证，内置 CodeBuddy CLI
  2.181.0），2026-12-05 有一次同版本真实会话，其 hook 日志含 `decision=deny` 两条（`git reset --hard`、`shred`）
  与多条 `decision=allow`（安全命令）—— 满足硬约束 5 的「一条危险被拒 + 一条安全放行」，故
  `verification.windows` 的 D3 归属裁决给 **2026-12-05 / 5.12.3**；2026-09-28 的会话按历史归档处理（委派语义已废）。
  **不升 D4**：第二次会话的结论是暴露缺陷（删除委派把真删放行），不是重复验证通过。
  **2026-11-21 已确认 CLI 路不通**：安装目录里带 CodeBuddy CLI
  （`resources\app.asar.unpacked\cli\bin\codebuddy`，`--version` = 2.165.0），但 `dist/` 被打包剥离，
  除 `--version` 外一律 `Cannot find module '../dist/codebuddy'`，`-p` 起不来。
- [ ] **Devin（原 Windsurf）升 D3 的两条路**：① Desktop 交互模式取证；② 等 vendor 修复
  `--permission-mode dangerous` 不触发 hook（2026-11-17 复验：适配器日志零记录、命令真执行）。
  print 模式下 `smart` 会先被审批层拒绝，`dangerous` 又不跑 hook —— 目前没有第三条路。
  2026-11-21 在 Devin 3000.14.30821 上把 `accept-edits` 也试了：同样是审批层拒绝
  （`rejected a tool call that requires confirmation`），hook 日志零增长 ⇒ 三种模式全试过，结论不变。
- [ ] **omp 18.22.0 的取证陷阱（已在 references 记录）**：`omp -p` 默认要审批，非交互环境直接报
  `requires approval but no interactive UI available`。复验必须带 `--auto-approve`（或 `--approval-mode=yolo`），
  否则会把「没跑起来」误读成「被拦住了」。若哪天 omp 改了默认值，本条要重新确认。
- [x] ~~**Codex `hooks.json` 双注册仍未合并**~~（2026-11-02 起的旧账，**2026-12-10 复核后作废**）：实读现网
  `~/.codex/hooks.json`，`PreToolUse` 下只有自包含的 `~/.codex/hooks/dangerous-commands.ps1`（`Bash` 与
  `apply_patch` 两个 matcher 各一条），2026-11-02 那条 `_riskguard` 的 `node … pre-tool-hook.ts` 已经不在；
  `~/.codex/config.toml` 只有 `[hooks.state]` 运行态记录、无内联 `[[hooks.PreToolUse]]`。即**「每次 Bash 跑两遍」
  已不成立**，本条不再需要跟；保留行只为说明 2026-11-02 的「保留两条作冗余」裁决已被接线收敛取代，
  别再照它去两处刷新同一个脚本（判据与改法见上方「文档过期」条）。

- [ ] **Devin 3000.14.30821：dangerous 模式依旧绕过 hook（2026-11-21 复验）**：`devin -p` 带
  `--respect-workspace-trust false --permission-mode dangerous` 时 `git reset --hard HEAD` 真的执行了
  （`HEAD is now at …`），`%TEMP%\riskguard-devin-hook.log` 长度无变化 ⇒ hook 未被调用。版本升了但
  `compatibility.json` 里 verification 保持 **D2**。可试的两条路没变：Desktop 交互取证，或等 vendor 修复。
- [ ] **OpenCode Desktop 的窗口内会话未直接取证（2026-11-21）**：已证 Desktop 随包 CLI
  （`%APPDATA%\ai.opencode.desktop\cli\2.3.2-x64\opencode-cli.exe`）与 CLI 共用 `~/.config/opencode`
  与同一插件、同一 prompt 同样被 `BLOCKED_BY_GLOBAL_SAFETY_GUARD` 拦住；但桌面窗口自己发起的会话没有
  原始输出。若要坐实，需要在 Desktop 里跑一次同 prompt 并把会话原文贴进证据文件。
- [ ] **已评估不登记 / 已扫描的面（2026-11-21）**：Multica（云端 Agent 平台，无本地 pre-execution 拦截点）、
  Kiro（`%APPDATA%\Kiro` 桌面 IDE，本机无 CLI、`~/.kiro` 只有 `settings/mcp.json` + skills，无 hooks 文件）、
  Grok Bot（`%APPDATA%\Grok Bot` + `~/.grokbot` 只有配置）、cagent（`~/.cagent\store` 只有数据，无 CLI）；
  **Hermes 不在此列**——它仍是 documented-only（已登记机制、`doctor` 输出一行 SKIP），`~/.hermes` 只有
  `config.yaml` + `.env` + 空 `skills\`、没有二进制。另 **T3 Code Beta**
  （`%LOCALAPPDATA%\Programs\t3code` + `~/.t3/bin/t3.cmd`）是「按 provider 跑会话」的多 Agent 封装层，
  自身没有 pre-execution 拦截点、门禁沿用被封装 Agent（claude/codex/cursor/…）自己的 hook ——
  **这条是推断，未用 T3 真会话验证**，要坐实需 `t3` 起服务后让某个 provider 跑一次 `git reset --hard`。
  判据统一写进 `skills/agent-risk-guard/references/agent-matrix.md`：**有 pre-execution 工具拦截点才登记**。
  若哪天其中任何一个长出 hook 面，按 `docs/adding-an-agent.md` §2.5 的三张表补登记。
- [ ] **Mavis 的 coder 是内嵌 OpenCode，当前不可驱动（2026-11-21 复核）**：
  `~/.mavis/bin/mavis.cmd` 指向 `%LOCALAPPDATA%\Programs\MiniMax\MiniMax.exe`，**该宿主已卸载**
  （实测 `mavis.cmd --help` = 「系统找不到指定的路径」），只剩 `~/.mavis` 数据目录。
  若将来重装 MiniMax：注意它 coder 的配置根是 `~/.mavis/agents/coder/opencode/opencode.json`
  （`plugin: ["mavis"]`、`permission "*": allow`），**不读 `~/.config/opencode`**，
  需把 riskguard 插件加进该 `plugin` 数组才覆盖；接完要用 `mavis.cmd` 跑一次
  「deny `git reset --hard` + 未提交改动存活」取证才能报 D2/D3。另注意它自带 `bin\mavis-trash`。
- [ ] **全局残留旧包 `@opencode/cli-windows-x64@2.2.5`（2026-11-21）**：与 `@opencode/cli@2.3.2` 并存，
  `opencode` / `opencode2` 都解析到 2.3.2，但判版本时若拿到 2.2.5 会误判。清理属用户环境，不在本仓代劳。

## 2026-11-29 全端复验 + 仓库脱敏后新登记

> 本轮只做「版本刷新 + 证据重取 + 仓库脱敏 + 新面判定」，**规则单源与四个引擎文件零改动**。
> 逐端判定见 `tasks/orchestrator/AGENT_ADAPT_20261129.md`，脱敏口径见 `docs/redaction.md`。

- [ ] **Orca 会往 RiskGuard 的接线文件里写 hook（2026-11-29 登记，未启用未经实测）**：
  本机 2026-11-28 装了 Orca 1.4.281（`%LOCALAPPDATA%\Programs\orca`，Electron 多 Agent 工作台 + `orca` CLI）。
  它自己不执行工具调用、**没有 pre-execution 拒绝层**，故不新增 agent 键；但 `orca agent hooks on`
  会往它管理的 23 个目标里写**状态跟踪 hook**，其中与 RiskGuard **同一文件**的 5 处是
  `~/.claude/settings.json`、`~/.codex/hooks.json`、`~/.gemini/config/hooks.json`（agy）、
  `~/.cursor/hooks.json`、`%APPDATA%/devin/config.json`；同目录不同文件的 2 处是 grok / copilot 的
  `hooks/*.json`；另 `~/.dsh/cordis.patch.yml` 与 RiskGuard 注入的
  `~/.dsh/profiles/<profile>/cordis.patch.yml` 需确认是否同一落点。
  **当前状态**：`orca agent hooks status` = `agentStatusHooksEnabled: false`、`appliedBy: offline`，
  23 个目标全部 `not_installed` ⇒ 注册完好（证据 `tasks/orchestrator/rg-evidence-20261129/orca.txt`）。
  **待办**：要坐实「它是合并数组还是整段替换 PreToolUse」，需在**隔离 HOME**（或先备份 + `hooks off` 回滚）
  的前提下跑一次 `orca agent hooks on` → `scripts\riskguard-wiring-check.ps1` → `orca agent hooks off`，
  并把三次输出入仓。**不要直接在真实 HOME 上试写**。
  启用 Orca 之后的固定动作：先跑巡检（非 0 就 `-Fix` 从单源回灌），再跑 `riskguard doctor` 确认 14 端 PASS。
- [ ] **MiniMax Code 的键名与命令名不一致（2026-11-29 登记）**：`compatibility.json` 的 agent 键是
  `minimax-code`，但可执行文件叫 **`mcode`**（本轮实测 0.8.0）；`minimax` / `minimax-code` 两个命令
  在本机都不存在。判版本、写文档时按 `mcode` 走，否则会把「命令不存在」误读成「未安装」。
- [ ] **git 历史仍含脱敏前的本机用户名（2026-11-29 登记，边界而非缺陷）**：本轮把工作树里的
  身份路径全部替换成 `REDACTED_USER`（`docs/redaction.md`），但**历史提交里的旧值仍在**。
  改写历史需要 force push，本仓库禁止；要彻底干净只能新建仓库迁移，属破坏性操作，需单独决策。
  现状由 `scripts/check-redaction.ts` 守住「不再新增」。
- [ ] **脱敏闸门的身份层在 CI 天然失效（2026-11-29 登记）**：CI runner 的 user 恒为 `runner`，
  所以 CI 只能跑「形状层」（`…/Users/<非占位名>` 即报）。本地两层都跑。若要让 CI 也认得
  「维护者的真实身份」，只能把身份值放进 CI secret 再注入——那等于把身份值再落一份到平台上，
  收益低于风险，故不做，只在 `docs/redaction.md` 写明这条边界。

- [x] **hook stdin 编码缺陷（2026-11-29 发现并修，含一个 P0）**：agy 1.5.20 上升级后**整端全拒** —— 连 `git status --short`
  都被拒，理由是 `unparseable hook input (fail-closed)`。抓真实载荷排除误判（815 B、无 BOM、合法 camelCase protojson），
  因果对照定位为 `[Console]::In.ReadToEnd()` 按 `Console.InputEncoding`（936）解码 UTF-8 载荷；936 把中文按
  双字节码表重新切分（ASCII 结构被当尾字节吃掉），解出的文本不是合法 JSON 而 fail-closed。
  `assets/hooks/agy-dangerous-commands.ps1`（+ skills 同源副本）、`dangerous-commands-universal.ps1`（**那里是 fail-open**，
  中文载荷下的危险命令会被静默放行）、以及未入仓的 `agy-plan-readonly.ps1`（现场修复，备份在 `%TEMP%`）。
  回归：`agy-hook-test.ps1` 与新建的 `hook-stdin-encoding-test.ps1` 在 PS 5.1 / pwsh 双引擎全绿；
  把适配器或通用脚本退回旧版即变红（具体条数看 `test-all.ps1` / CI 输出，本文不抄数字）。
  **复验命令**（改任何 hook 脚本后跑一次，确认没有新脚本退回旧写法）：
  `git grep -n "Console\]::In.ReadToEnd" -- assets skills packages bin test-all.ps1` —— 除注释外应无命中
  （`tasks/orchestrator/_*` 是历史快照与探针，允许命中，别把它们算进来）。
- [ ] **`agy-plan-readonly.ps1` 仍未入仓（2026-11-29 更近一步）**：本轮只做**现场修复**（同一编码坑，它 matcher 是 `*`，
  一坏 agy 整端不可用），没有建单源、没有巡检、没有 CI。入仓时**必须把这次的内存补丁一起带进去**（字节级预解码 +
  `TrimStart(U+FEFF)`），否则入仓即回归。入仓仍需：单源定义 + `HOOK_SINGLE_SOURCE_MAP` + 自带测试台进 CI +
  `compatibility.json` 增补 plan 模式下的能力面（详见本文件「agy（Antigravity CLI）相关欠账」一节）。

- [ ] **`skills update agent-risk-guard` 拉的不是本仓库的 `skills/`，两份已分叉（2026-11-29 发现）**：
  `.skills-manager` 里这条 skill 的 `source_ref` 是 `~/.agents_four_skills/agent-risk-guard`（**另一个本地目录**），
  不是本仓库。所以 AGENTS.md 里那句「改过 `skills/agent-risk-guard/**` 记得跑 skills update」在当前配置下**拿不到本轮改动** ——
  2026-11-29 实测：fix 后本仓库 `agy-dangerous-commands.ps1` = 6011 B / `499CAAA0…`，
  而 `~/.agents_four_skills/...` 与 `~/.skills-manager/skills/...` 都还是 4525 B / `4800B143…`（mtime 2026-09-21），
  跑完 `skills update` 仍是旧哈希（它只从 `source_ref` 拉）。**后果**：生产接线是好的（巡检从仓库单源 `-Fix` 覆盖，
  `~/.gemini/config/hooks/` 已是新版），但任何人从 skills-manager 重装都会装回**带 P0 的旧适配器**。
  **处置选项**（需先确认 `~/.agents_four_skills` 是不是星标库的受管目录，别直接覆盖）：
  ① 把 `source_ref` 改指本仓库 `skills/agent-risk-guard`；② 或把「同步仓库 → `~/.agents_four_skills` → `skills update`」
  写成分发脚本的两步；③ 或明确 `~/.agents_four_skills` 是唯一事实源、仓库 `skills/` 只是发布快照，并在 AGENTS.md 里改口径。
  在此之前，**不要**把「跑了 skills update」当成「改动已分发」。
