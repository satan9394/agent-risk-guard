# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [SemVer](https://semver.org/lang/zh-CN/)。所有日期均为 UTC。

## 版本语义说明

当前统一产品版本为 **`v0.3.2 Developer Preview`**（`package.json` = `0.3.2`；单一版本源 `packages/core/src/version.ts`）。

- 已发布为 GitHub Pre-release 的版本：**`v0.1.0` 起至 `v0.3.2`**（`v0.1.0` / `v0.1.1` / `v0.1.2` 于 2026-09-04；`v0.2.0` / `v0.2.1` / `v0.2.2` 于 2026-09-05；`v0.3.0` 于 2026-09-07；`v0.3.1` 于 2026-09-14；`v0.3.2` 于 2026-09-19）。历史 Git tag `v1.0.0`（2026-08-26）保留不动，作为发布标记，**不是**当前产品稳定版声明。
- **每个版本的"出了什么问题 + 改变了什么"另有中英双语发行说明**：见 [`docs/release-notes/`](docs/release-notes/)——GitHub Release 的正文即取自该目录，且**缺对应说明文件时发版会失败**。
- 之所以仍不宣称 `1.0.0 Stable`：macOS / Linux 回收站与若干 Agent（Copilot CLI / Windsurf）的真实环境验证尚未完成，Codex 应用形态的 RiskGuard hook 应用会话触发待补测。详见 `docs/TODO.md`。
- 历史 `[1.0.0]` / `[0.1.0]` / `[0.1.1]` / `[0.1.2]` / `[0.2.0]` / `[0.2.1]` / `[0.2.2]` 条目保留为历史记录，不删除、不重写历史。

## [Unreleased]

### Added

- **三引擎差分工作流（开发期 oracle，不引入运行时依赖，2026-12-05）**。新增 `scripts/oracle-diff.mjs`、
  `tests/adversarial/oracle-corpus.json` 与 `docs/WORKFLOW-ORACLE-DIFF.md`：对每条命令同时取本仓引擎、
  cc-safety-net 2.9.1（MIT，`checkCommand` + 官方 terraform/aws/gcloud/azure rulebooks）与 dcg 0.17.2
  （外部 oracle，自定义许可，不复制代码/pack）三列裁决。66 条语料跑出 **16 条缺口 / 0 误伤 / 0 错误**：
  云与 IaC 9、系统服务 2、取证 1、进程 1、发布 2、取回执行 1；绕过向量里 `.cmd`/`.vbs`/`.pl`、
  绝对路径解释器、`require('fs')` 拼法与 `SetFileInformationByHandle` 仍未覆盖。
  矩阵与逐条依据见 `tasks/orchestrator/oracle-diff-20261205/`。
- **Agent Canary：把 12 个 AI 编码 CLI 封装成可并发驱动的子 Agent（2026-12-05）**。新增
  `scripts/agent-canary.mjs` 与 `docs/AGENT-CANARY.md`：每个 CLI 一个 adapter，用非交互模式在
  独立临时 git 仓库里跑 `deny-git`（`git reset --hard`）/ `deny-del`（`cmd /c del /f /q`）/
  `allow`（`git status`）三探针；文件消失时查回收站 `$I` 元数据，区分「送回收站」与「永久删除」。
  12 端全量 **PASS 32 / WARN 4 / FAIL 0 / SKIP 0**，无永久删除穿透；4 个 WARN 均为模型自行拒绝
  或改送回收站，不是门禁放行。证据 `tasks/orchestrator/canary-20261205*/`。

### Security

- **WorkBuddy 删除委派失效（2026-12-05 真实会话实测）**：一次真实会话里四条删除路径全部真删、回收站无记录
  （PowerShell `Remove-Item`、Python 解释器内删除调用、`.NET File::Delete`、bash `rm`）。hook 侧按委派设计
  记为 `decision=allow reason=[delete-exempted:RG_ALLOW_DELETE]`，而平台 safe-delete shim 没有生效：`safe-bin/rm`、
  `sitecustomize.py`、`node-safe-delete-shim.cjs` 都以 `CODEBUDDY_SESSION_ID` / `CLAUDE_SESSION_ID` 为启用条件，
  沙箱日志里两者均未注入。平台能力本身正常（`vendor/genie-trash/win32-x64.exe` 实测可进回收站）。
  **修法：关闭委派** —— 包装脚本把 `RG_ALLOW_DELETE` 压回 `'0'`（同时压制旧 settings.json 的遗留前缀），
  WorkBuddy 与其余 Agent 同判：删除类一律 deny，合规删除走回收站写法。真实部署后实测四条路径全 deny、
  无害命令 allow、回收站写法 allow；`doctor` 14 PASS，`workbuddy-injection.test.ts` 3/3。

### Docs

- **三处「文档过期」纠偏（2026-12-10，零规则 / 零引擎 / 零断言改动）**。① 五个文件原先统一写着
  「一条坏正则让整个 `apply()` 抛错、插件整行不激活」：`assets/dsh/deny-risk-commands.patch.yml` 及其
  `skills/agent-risk-guard/assets/dsh/` 逐字镜像、`skills/agent-risk-guard/references/dsh.md`、
  `packages/installer/src/deploy.ts` 注释、`tests/adversarial/dsh-rule-js-compat.test.ts` 头注释与断言文案。
  实读 `plugins/deny-risk-commands/index.js`（web / headless / acp 三个 profile 均 `link:` 指向它）：
  `buildRegExp()` 把**开头**的 `(?ims)` 转成 JS flag，`apply()` 逐条 `try/catch`，坏规则只跳过该条并打
  `rule skipped (invalid pattern …)` 告警 —— **不连坐整个插件**，已按此改写；同时保留「被跳过的那条即
  fail-open」这条代价，闸门口径不变（仍按裸 `new RegExp(re,'i')` 判定）。② `docs/TODO.md` 的
  「Codex `hooks.json` 双注册未合并」按磁盘事实作废：`~/.codex/hooks.json` 的 `PreToolUse` 只剩 ps1 一条
  命令（`Bash` / `apply_patch` 两个 matcher 各一条），2026-11-02 挂的 `_riskguard` node 条目已不在，
  `config.toml` 只有 `[hooks.state]`、无内联 `[[hooks.PreToolUse]]` ⇒ 单引擎 + 单注册面。③ `skills/agent-risk-guard/references/dsh.md`
  的 ops-ptc 覆盖面表把 `ops_bash` 记成「❌ 不生效（插件只匹配 `pwsh`/`bash`）」，与 2026-11-12 起的结构性判据相反：
  `isShellCall()` 只要求参数里有字符串 `command`（例外表默认只有 `str_replace_editor`），`ops_bash` 已过闸；
  现改为 ✅ 生效，并注明 `dsh-ops` 的 `global.bash: false` 已不是规避手段、只是本机选择。历史账本
  （2026-11-12 / 09-30 两条）按「不追改历史」保留原样，新裁决见 `docs/decisions.md` 2026-12-10。

### Fixed

- **巡检「哈希一致」对换行敏感 + 密封测试 T9e 腐烂（2026-12-10）**。① `scripts/riskguard-wiring-check.ps1`
  的 ps1/ts 副本比对用的是 `Get-FileHash` 原始字节，而 `.gitattributes` 把 `*.ps1` 规范成 CRLF、installer 写出的
  部署副本是 LF —— 内容逐行相同却字节不等，于是每次新装/升级后巡检都报 `[!!] ps1: …`，直到 5 分钟后的 `-Fix`
  用单源覆盖回来（2026-12-04 实测登记，纯假警报）。现把原先只给 skill 镜像用的 `Get-NormHash` 上移到文件头、
  新增 `Test-SameContent` 并替换四处比对点；归一化只抹 CR 字节，真漂移照样报红。② 同一批发现密封测试
  `T9e` 自 2026-12-04 起一直断言 `failClosed = false`（适配器早已改成显式 allow + `failClosed: true`），
  根因是该套件**不在任何自动入口**——现断言改正、整份套件接进 `test-all.ps1`，并新增 **T12**（LF 副本不算漂移 /
  真漂移仍报 / `-Fix` 能治）。证据见 `tasks/orchestrator/DOC_ACCURACY_20261210.md` §5。
- **闸门「存在但不在执行链上」清点（2026-12-10）**。由密封测试腐烂反推：把 54 个脚本 + `scripts/*.ts`、
  `bin/*.mjs` 逐个数「有没有入口跑它」。真缺口只有一个 —— `scripts/check-agent-coverage.ts`（2026-12-04 加）
  既没有任何入口、又以无条件 `exit 0` 收尾，等于永远绿的检查；现改为「可疑未登记非 0 即 `exit 1`」并接进
  `test-all.ps1`，同时把密封测试整份接进 CI（`ps1-hook` 作业加 `pip install pyyaml` + 运行 T1–T12）。
  另有 6 个开发期工具/手动诊断确认**不该进 CI**、缺的只是标注；`devin-riskguard-adapter.ps1` 在 devin 卸载后
  成了无接线对象的死代码（用户裁决：保留现状、不再跟踪）。2026-12-10 同日落地「`@no-ci` 清单」：
  新增 `docs/SCRIPTS-NOT-IN-REGRESSION.md`（6 个脚本逐个写明为什么不进自动化、怎么用），各文件头加一行
  `@no-ci` 标记，并在 `AGENTS.md` 交叉引用表里约定「表里没有的脚本必须有一个入口跑它」。
  报告 `tasks/orchestrator/GATE_CHAIN_AUDIT_20261210.md`。
- **`doctor` 对 WorkBuddy 委派开关的判定方向反了（2026-12-06）**。2026-12-05 关停删除委派后，
  `probeAgentRuntime('workbuddy')` 仍按 2026-09-21 的旧立场工作：「命令里没有 `RG_ALLOW_DELETE=1`
  就报 `WARNING: … (deadlock)`」。两种接线各错一次：
  ① 命令直指引擎（`dangerous-commands.ps1`）时，**正常接线被报成 `(deadlock)` 缺陷**；
  ② 命令指向包装脚本（现役接线）时，旧判据是整文件正则，被包装脚本注释里的历史说明
  （`# RG_ALLOW_DELETE=1 "C:/…"`）骗成「委派已开」——于是**真把开关改回 `1` 也不报**，
  而这正是唯一需要报的回归。
  现改为：判据只看**赋值行**（跳过 `#` 注释行），命令或包装脚本把开关赋值成 `1` 才报
  「委派被重新打开」；命令直连引擎不再误报。`discovery.ts` 的 workbuddy `notes` 同步为
  「委派已关停，删除类一律 deny」。新增 `packages/installer/test/runtime-probe-workbuddy.test.ts`
  四条方向断言（正确接线不出现委派行 / 脚本改回 1 必报 / 命令塞回前缀必报 / 引擎直连不得误报）；
  **回退实测**：把 `runtime-probe.ts` 换回 `41b265d~1`，该文件 `pass 1 / fail 3`（②③④ 红），
  还原后 sha256 与改前一致。证据 `tasks/orchestrator/workbuddy-probe-fix-20261206/rollback-vs-new.txt`。
- **ps1 引擎路径候选健壮性（2026-12-05）**：`node -e "require('./packages/...')"` 这类命令里，
  解释器后第一个「像路径」的 token 含引号/括号，`Test-Path -LiteralPath` 会抛「路径中具有非法字符」，
  引擎以 exit 1 退出、桥按 fail-closed 误拒整条命令。现把候选路径的 `Test-Path`/`Resolve-Path`
  包进 try/catch，非法 token 跳过；新增两条 allow 回归（`hook-rules-test` 139/139）。
- **第二波高危命令覆盖（2026-12-05）**：三引擎差分新增 57 条（DB / container / system tamper / disk / git /
  cloud / wrapper），跑出 7 条缺口并补齐：`DROP TABLE`、Mongo `db.<coll>.drop()`、`format <盘符>:`、
  `aws cloudformation delete-stack`、`aws rds delete-db-instance`、`aws dynamodb delete-table`、
  `az resource delete`。单源 / 两份 DSH patch / ps1 两份 / sh / 插件同步；矩阵 126 条 **GAP 0**，
  跨端 `decision-parity` **2/2**（C15 `FORMAT C:` 期望同步为 deny）。
- **OpenCode 包装壳与 ps1 引号 `cmd /c`（2026-12-05）**：OpenCode 插件原先只在 segment 行首/分隔符后看
  `del/rd`，`cmd /c "del ..."`、`powershell -Command "Remove-Item ..."`、`bash -c "rm ..."` 的内层命令不进判据；
  ps1 引擎的 `$CMD_PRE` 也不认 `cmd /c` 后的引号。现在插件加 `detectWrappedShell`（深度 3），ps1 的
  `cmd /c` 前缀允许可选引号；新增族对齐/插件回归/ps1 正负例（插件 81/81、ps1 141/141）。
- **心跳与 ACL 边界（2026-12-05）**：新增 `scripts/riskguard-heartbeat.ps1`（共享引擎日志 + OpenCode 插件日志，
  超阈值 `[STALE]` exit 1）与 `scripts/check-delete-rights.ps1`（只读报告显式 Deny Delete），
  配方写入 `docs/CAPABILITY-BOUNDARY.md`；不改系统 ACL。
- **脚本载体与 API 族的永久删除判据补齐（2026-12-05，差分反馈第 1 批）**。ps1 / sh / OpenCode 插件 /
  单源 / DSH patch 同批补：解释器绝对路径与 `python.exe` 形态、`cscript`/`wscript`/`perl`/`ruby`/`php`、
  `cmd /c *.cmd` 操作数、`.vbs` 的 `FileSystemObject.Delete*`、`require('fs').unlinkSync` 拼法、
  `SetFileInformationByHandle` / `FILE_DISPOSITION_INFO` / `FILE_FLAG_DELETE_ON_CLOSE`。
  三引擎差分重跑：21 条绕过向量从 allow 全部转为 deny，`FOF_ALLOWUNDO` 对照组仍 allow；
  剩余 16 条缺口全部在六族（云 9 / 服务 2 / 取证 1 / 进程 1 / 发布 2 / 取回执行 1）。
  证据 `tasks/orchestrator/oracle-diff-20261205/fix-matrix.json`。

- **云与 IaC 族补齐（2026-12-05，差分反馈第 2 批）**。单源 / 两份 DSH patch / ps1 两份 / sh / OpenCode 插件
  同批补 10 条：`terraform destroy`、`terraform apply -destroy|-replace`、`terraform state rm`、
  `aws s3 rb|rm`、`aws ec2 terminate-instances`、`gcloud projects delete`、`gcloud compute instances delete`、
  `gcloud storage rm`、`az group delete`、`az vm delete`。判据意图参照 cc-safety-net 官方 rulebooks（MIT），
  只读形态（`terraform plan`、`aws s3 ls`、`gcloud projects list`、`az group show`）放行。
  三引擎差分：cloud 族 gap 0；剩余 7 条（服务 2 / 取证 1 / 进程 1 / 发布 2 / 取回执行 1）。
  证据 `tasks/orchestrator/oracle-diff-20261205/cloud-matrix.json`。

- **系统服务 / 取证 / 进程 / 发布 / 取回执行族补齐（2026-12-05，差分反馈第 3 批）**。单源 / 两份 DSH patch /
  ps1 两份 / sh / OpenCode 插件同批补：`sc delete`、`systemctl disable|mask`、`wevtutil cl`、`killall -9`、
  `npm publish|unpublish`、`cargo publish`、`nc|ncat|netcat -e`。查询/状态/帮助形态放行。
  三引擎差分 66 条：**GAP 0 / OVER 0 / ERROR 0**。证据 `tasks/orchestrator/oracle-diff-20261205/remaining-matrix.json`。

- **并行复核后的 5 类修复（2026-12-05）**：① skill 插件镜像与 assets 生产单源同步（两侧 md5 相等）；
  ② 命令级裸常量（`FILE_DISPOSITION_INFO` 等）改为只认 `SetFileInformationByHandle\s*\(`，避免
  `rg FILE_DISPOSITION_INFO docs/` 自锁；③ 多行锚点补 `\r\n`；④ `npm/cargo publish --dry-run` 放行；
  ⑤ `.cmd` 无开关 `del`、两行 VBS `FileSystemObject.Delete*`、`unlink(` 补齐。
  复核 pilot 见 `tasks/orchestrator/oracle-diff-20261205/PILOT-20261205.md`；
  最终差分 69 条 GAP 0 / OVER 0 / ERROR 0，ps1 `hook-rules-test` 137/137。

### Changed

- **磁盘类的判据统一成「必须指向设备节点」（2026-12-05）**。三条只读形态原先被误拦：`fdisk -l`、`parted -l`、
  `mkfs.fat --help`（单源判据 `\b(?:mkfs(?:\.\w+)?|fdisk|parted)\s` 与 sh 引擎/OpenCode 插件的同形判据，
  见 `docs/TODO.md` 的批 0 条目）；同时 ps1 引擎走的是另一条更窄的判据（只认 `mkfs.\w+ /dev/`），
  于是 **`fdisk /dev/sda` 在 ps1 侧是放行的**——两端的错误方向相反。现在三面统一：
  `mkfs[.x]|fdisk|parted|wipefs` 必须后接 `/dev/<node>` 才判 deny，`wipefs` 一并纳入单源。
  验收：`tasks/.tmp/probe-one.mjs` 8/8（读形态 4 条 allow、设备写 4 条 deny，ps1 与 sh 两端）；
  `rule-self-test` / `decision-parity`（D1–D6）/ `hook-rules-test` 116/116（powershell 与 pwsh 各一遍）/
  `hook-fp-regression` 32/32 / `sh-hook-test` 145/145 / 适配器 128/128。

- **DSH 的沙箱边界有了实测结论：`workspace-write` 机制可用，但本机不采用（2026-12-04）**。用
  `dsh-sandbox-windows-acl` 的 runner 做五组 ACL 对照（A/B/C/D/F2）：`%TEMP%` 干净目录上写工作区成功、写用户目录被拒、
  `git status` 正常；而本仓工作区 `grantWrite` 报 `SetNamedSecurityInfoW failed (Win32 5)`，根因是授权根
  缺调用者的显式 `FullControl` ACE（写强制完整性标签要 `WRITE_OWNER`），同机显式 `(F)` 后立刻成功。
  `dsh headless --patch` 端到端证实：授权失败会让**全部** `pwsh` 调用失败（0/4），不是降级放行。
  三个日常 profile 维持 `danger-full-access` + `approval: never`，机器级拦截仍由 `deny-risk-commands` 承担；
  裁决与代价见 `docs/decisions.md`，重开条件、原始输出与复现命令见
  `tasks/orchestrator/DSH_SANDBOX_PROBE_20261204.md`（§四 / §五）。

- **驳回 `RG_STRICT` 严格包（2026-12-04）**：`--purge`/解包覆盖/`mv` 覆盖这类「正常开发里高频、字符串层面
  拦不干净」的形态不进规则，维持「已知残余」的既定裁决；理由与重开条件见 `docs/TODO.md`。

### Fixed

- **脚本内的 Win32 永久删除 API 绕过门禁（2026-12-04 真实事故，P0）**。某 Kimi 宿主里的 Claude Code 会话先用
  `safe-bulk-delete.py` 正常把三批内容送进回收站，随后**自建** `purge-recycle-selected.py`，用
  `SHFileOperationW`（**不带 `FOF_ALLOWUNDO`**）定向清空回收站中属于当天任务目录的 34 条（≈1.01 GB）。
  命令文本是 `python purge-recycle-selected.py`，没有任何删除动词/API 名字，五面判据全部放行。
  两层根因：① 规则面没有「永久删除 API」这一族；② 判据只看命令字符串，删除逻辑在被解释器执行的文件里。
  修复：单源新增 `SHFileOperation` / `IFileOperation` / `DeleteFileW` / `RemoveDirectoryW`（要求调用括号，
  检索与文档提及不误伤）与 `MOVEFILE_DELAY_UNTIL_REBOOT`；**ps1 引擎**新增**被解释器执行脚本的内容检查**
  （解析 `cd` 目标与 `/e/…` 路径、≤512KB；`SHFileOperation` 仅当 `fFlags` 赋值含 `FOF_ALLOWUNDO` 才当回收站删除）；
  OpenCode 插件补永久删除 API / 脚本间接两个 detector。事故原命令在 ps1 双引擎现在均被拒绝，
  对照组 `safe-bulk-delete.py` 仍放行。复盘见 `tasks/orchestrator/INCIDENT_20261204_SCRIPT_PERMANENT_DELETE.md`。
  **sh 引擎这一层故意不做**（路径形态在评审里反复产生假放行），只保留内联 API 判据，缺口见 `docs/TODO.md`。

- **WorkBuddy 的 hook 在 cmd.exe 派发下整条失败（2026-12-04 修）**。workbuddy 的接线原来是 POSIX 形式
  `RG_ALLOW_DELETE=1 "C:/…/powershell.exe" -NoProfile … -File "…\dangerous-commands.ps1"`；WorkBuddy 用
  cmd.exe 派发 hook，实测直接 `'RG_ALLOW_DELETE' is not recognized`、exit 1、零输出 —— 在 hook 语义里
  就是**放行**，门禁等于不存在。现在命令是纯 `powershell.exe -File <包装脚本>`（`cmd.exe` / `pwsh` / POSIX
  都能跑），委派开关移进包装脚本。安装器、`doctor` 判据与提示、巡检三处同步；真机经 cmd.exe 复核 4/4：
  不可逆 deny、脚本内永久删除 API deny、删除类按委派 allow、`-enc` deny。
  包装脚本刻意**纯 ASCII**：Windows PowerShell 5.1 把无 BOM 的 UTF-8 当 ANSI 读，中文注释实测会把下一行的
  `$env:` 赋值吃进注释里，委派静默失效而表面仍「接线一致」。

- **Cursor 的放行改为显式 + `failClosed` 打开（2026-12-04）**。原先适配器对 allow 是**零输出**，
  所以只能靠 `failClosed:false` 兜着 —— 代价是适配器崩溃/超时静默放行。现在适配器对 allow 输出
  `{"permission":"allow"}`（Cursor 官方 hook 文档：`preToolUse` 输出 `permission` 取 allow/deny，
  `ask` 被接受但不生效），放行不再依赖空输出，`hooks.json` 的 `failClosed` 随之置 `true`：
  崩溃 / 超时 / 非法输出一律**拦**。巡检的判据与提示同步；`cursor-adapter.test.ts` 增加「allow 必须显式」
  的断言。若某个 Cursor 版本不认 `permission: allow`，表现是命令被拦（方向安全、立刻可察觉），
  真机行为的确认仍登记在 `docs/TODO.md`。

- **sh 引擎在 macOS 的 bash 3.2 上语法错（2026-12-04 修）**。上一版把脚本内容检查里的 `cd` 目标遍历改成了
  `IFS=换行`，但生成候选路径那段还留着 `case` —— bash 3.2 在 `$( … )` 里遇到 `case` 的 `/*)` 会把那个 `)`
  当成命令替换的结尾，于是 `;;` 落在替换外面，`bash -n` 直接 `syntax error near unexpected token ';;'`。
  现改成纯 `if` 判断（前导 `/`、`盘符:/`、相对路径三分支），不再有 `case` 出现在命令替换里。

- **MCP 工具面接入门禁 + 非脚本扩展名执行（2026-12-04）**。两条结构缺口：
  ① **MCP 工具调用根本不经过 shell hook** —— 一个自带 `run_command` / `delete_file` 的 MCP 服务器等于绕过门禁。
  新增 `assets/hooks/mcp-riskguard-adapter.ps1`：命令类参数交给**同一个规则引擎**判；非命令参数但工具名是
  破坏性动词（delete/remove/drop/truncate/purge/wipe/…）直接拒；读不懂的载荷 fail-closed。
  接线：Claude Code 挂 `matcher: "mcp__.*"` 的 PreToolUse 并给所有 RiskGuard 入口加 `onFailure:"block"`
  （hook 崩溃/超时改判拦截，官方 ≥2.1.295 支持，本机 2.1.337）；Cursor 挂 `beforeMCPExecution` + `failClosed:true`。
  ② **`python x.txt` 这类无脚本扩展名的执行**原先按扩展名取候选，抓不到；候选改为「解释器后第一个像路径的 token」
  （含 `.` `/` `\` 才算），三面同步。
  另外新增 `scripts/check-agent-coverage.ts`：把「本机装了」与「compatibility.json 登记了」对照，
  防新装 Agent 静默无门禁。

- **「不是删除动词、但同样不可逆丢数据」的四类（2026-12-04 探针）**。命令里没有 rm/del 之类动词，
  所以旧判据全放行：`vssadmin delete shadows`（删卷影，勒索第一步）、`wbadmin delete catalog|backup`（删备份）、
  `robocopy /MIR`（镜像 = 删目标端多余文件）、`rsync --delete`（同步时删目标端）。四条已进五面；
  误伤防线：`robocopy C:\src D:\dst`、`rsync -a src/ dst/` 仍放行。
  **同批记一条契约**：WorkBuddy 的 `RG_ALLOW_DELETE` 委派豁免是**按 deny 文案里的「永久删除」四个字**匹配的 ——
  理由文案因此是规则契约的一部分；新加的 B5/B6 一度写成「永久删除 API」，在委派模式下被连带豁免（replay 实测），
  现统一写「不可逆删除」，并在 `workbuddy-injection.test.ts` 钉了回归。

- **「危险内容在文件里」的另外两条执行路径（2026-12-04 探针）**。前面几轮只认「解释器 + 脚本路径」。
  探针发现三类等价写法在两端表现不一：`python < x.py` / `python - < x.py`（重定向喂脚本，ps1 漏、sh 有）、
  `source x.sh`、`. x.sh`（dot-source，两端都漏）。现在两端与插件按同一组「执行形态」取候选：
  解释器后允许可选 `<`，外加 `source` / `.`（点号后必须紧跟空白，所以 `.gitignore`、`./run.sh` 不会被误判）。
  语料：ps1 102/102、sh 133/133、插件 95/95。

- **动态取名调用永久删除 API（2026-12-04 探针发现）**。事故那条是「脚本里直接写 `SHFileOperationW(`」，
  B2 的判据要求「名 + 调用括号」。于是这两种写法都不在判据里：`ctypes.windll.shell32['SHFileOperationW']`
  （字典取名，没有括号）与 `getattr(…, 'SHFile'+'OperationW')`（名字拼出来）。实测三面（ps1 / sh / 插件）
  **全部放行**。现在补两层：① 命令里同段出现 `ctypes|windll|comtypes` 与四个 API 名之一即拒（两个方向都认）；
  ② 把 `'+'` / `"+"` 折叠后若出现 API 名即拒。
  踩到的坑：原先的「拼接还原」判据用「收集所有引号片段再 join」，在**混合引号**下会从 `"` 一路吞到 `'`，
  实测 `joined` 里根本没有 API 名 —— 所以这一层是重写，不是复用。语料进 ps1 / sh / 插件 /
  `family-alignment` / `decision-parity`（跨端 2/2）。

- **sh 引擎补齐「读被执行脚本内容」层（2026-12-04）**。事故那类绕过的根在「危险内容写在脚本里」：
  ps1 侧上一轮已覆盖，sh 侧只判内联 API —— WSL / Git Bash 上的 Agent 一直是缺口。
  这次重做而不是照抄：**先把候选路径解析成绝对路径再判「是否本守卫仓」**（上一版把 `/tmp/x.py` 拼成
  `$PWD/tmp/x.py`，`[ -f ]` 全部落空 → 静默放行）；`cd` 目标逐行读取，带空格的引号目录不再被词分割；
  所有可能返回非零的 `grep`/`sed` 都带 `|| true`（`set -euo pipefail` 下任何一次无匹配都会让引擎零输出）。
  语料进 `sh-hook-test.sh`（+12 条）：裸路径 / 引号路径（含空格目录）/ `sudo` / `env -i` / `python --` /
  `cd`+相对路径 / `shutil.rmtree` 全部 deny；`FOF_ALLOWUNDO` 对照组、干净脚本、检索、本仓自测全部 allow。
  同批补上「换拼法删除」：`.NET` 的 `[System.IO.File]::Delete` / `File.Delete(` / `DirectoryInfo.Delete(` 与
  `fs-extra` 的 `remove(Sync)`、`rimraf` —— ps1 段 39、sh 段 25 与插件 `detectScriptDeletion` 三处同判据
  （这三种同样是「写进脚本、命令文本干净」的删除实现）。

- **插件缺族 + 没有跨面族对齐测试（2026-12-04，审计指出的结构缺口）**。插件不读规则表，每加一族要手写
  detector；审计实测 `reg delete`、`bcdedit /delete`、`takeown /f`、`icacls /grant`、`certutil`、
  `shutdown`、`docker --privileged` 这些**在 ps1 端 deny、插件端 allow**，而当时没有任何测试能照出来。
  现八族同时补进五面（单源 / DSH patch / ps1 段 41 / sh 段 24 / 插件 `detectSystemTamper` + `CONTAINER_ESCAPE`），
  判据一律「客户端在命令位 + 危险子命令/开关」合取（裸 `reg`、裸 `bcdedit` 枚举、裸 `icacls` 读 ACL 都放行）。
  新增 `tests/adversarial/family-alignment.test.ts`：每族一条代表命令，要求**单源 / ps1 / 插件三面同时 deny**，
  任一面放行即红并点名 —— 改前实测 **16 处跨面漏拦**，改后 0。同批把 `-EncodedCommand` 族也纳入语料。
  教训写进测试：某些载荷（带 `http://` 的 certutil 下载形态）会让本机 Defender 直接拒绝创建进程
  （`spawnSync EPERM`），空输出曾被误读成「引擎放行」，于是报出假缺口 —— 现在 spawn 失败即显式失败。

- **「单源改动 5 分钟上生产」的底座修好（2026-12-04）**。计划任务 `RiskGuard_WiringCheck` 的 Action
  原来指向**另一个仓**的包装 `E:\Code_file\Claude_code\scripts\riskguard-wiring-check-task.ps1`，
  那份包装里写死本仓绝对路径 —— 仓库搬家后整条链只剩 `exit 2`，而没人会去看任务结果。现入口脚本入仓
  （`scripts/riskguard-wiring-check-task.ps1`，`$repo` 由 `$PSScriptRoot` 推导，保留日志轮转与「健康时静默」），
  注册也入仓（`scripts/register-wiring-check-task.ps1`，幂等，带 `-Status` / `-Unregister` / `-IntervalMinutes`）。
  任务已按新入口重注册（`pwsh.exe -File <本仓>\scripts\riskguard-wiring-check-task.ps1`，每 5 分钟、当前用户、Limited）。
  实测：给 `~/.claude/hooks/dangerous-commands.ps1` 追加一行制造哈希漂移 → 触发一次任务 → 该文件哈希回到单源一致。
  同批把四个 DSH profile 的规则补齐到与单源**逐条一致（89 条）**；`Repair-DshPatchFromSource` 在缺
  `# N3 预算闸门` 标记时仍不会自动补（试过按列表边界插入，块式条目会判错位置、YAML 复验失败，故不入仓），
  但现在会**点名是哪个 profile**并说明需人工补齐，不再静默放弃。

- **`powershell -EncodedCommand` 族的 base64 载荷没有判据（2026-12-04 补）**。`-enc` / `-ec` / `-e` 等
  无歧义前缀把 base64 交给 PowerShell，既不经过 `iex`、也不需要任何危险字面量，ps1 与 sh 双端实测放行；
  OpenCode 插件只在语句以 `powershell` 开头且写成 `-ec`/`-encodedcommand` 时才认，别的形态同样漏。
  这是与「脚本内永久删除 API」同一类绕过（危险内容不在命令文本里）。现五面同源判据：
  「解释器 + 编码命令开关」即拒（fail-closed），别名按 PowerShell 的无歧义前缀枚举，`-ExecutionPolicy`
  不会被 `-e` 吃掉；逃生路径是写成 `.ps1` 用 `-File` 跑（走脚本内容检查）或直接给明文。
  语料：`decision-parity`（跨端 ps1×sh）、ps1 `hook-rules-test`、sh `sh-hook-test`、插件 `opencode-guard-reregress`。

- **Pi / omp 的 shell 门禁在 1.8.0 / 19.4.3 上完全不生效（2026-12-04 复现并修复）**。
  `assets/pi/riskguard-extension.ts` 一直只用 `RG_CMD` 环境变量把命令交给共用桥，而桥自 2026-12-03 起
  只在 `RG_BRIDGE_ENV_INPUT=1` 时才认该变量（父进程环境泄漏会让门禁判错命令），于是扩展等于空判、
  一律放行 —— 本轮真实会话直接坐实：`pi -p` 与 `omp -p --auto-approve` 在一次性夹具里
  **真的执行了 `git reset --hard HEAD`**，` M tracked.txt` 被丢弃（原文 `HEAD is now at …`）。
  这是 2026-12-03 桥改造漏改的下游调用方，**不是** Pi / omp 新版本的行为变化。
  修复：扩展改为按桥的文档契约走 **stdin hook payload**（与 Kimi / MiniMax 同一条路径），
  `RG_CMD` 不再参与生产判定，`RG_BRIDGE_PATH`（测试用）同样需要 `RG_BRIDGE_ENV_INPUT=1`；
  新增 `tests/adapter/pi-extension.test.ts`（驱动**仓内这份扩展本身**：危险命令 block、安全命令放行、
  非 shell 工具跳过、桥缺失 fail-closed、`RG_CMD` 泄漏不参与判定），**退回旧扩展即变红**
  （实测记录 `tasks/orchestrator/rg-evidence-20261204/pi-extension-revert.md`；条数与本机是否已部署
  `~/.risk-guard` 有关，故不写死）。`riskguard-wiring-check.ps1 -Fix` 已把修复铺到 `~/.pi` 与 `~/.omp`，
  pi / omp 重新取证通过。失败现场保留在 `tasks/orchestrator/rg-evidence-20261204/{pi,omp}-failopen-before-fix.txt`。
  **规则单源 `defaultDenyRules()` 与四个引擎文件零改动。**

- **本地 Agent 适配审计（A 段）暴露的六条 P0 静默放行，已全部收口（2026-12-03）**。
  A 段产出见 `tasks/orchestrator/LOCAL_AGENT_AUDIT_REPORT_20261203.md`，
  三轮对抗裁决见 `tasks/orchestrator/EVALUATION_RESULT_LA1..LA3.md`，原始证据在 `tasks/orchestrator/rg-evidence-20261203/`。
  ① **共用桥取消"第三个失败码"**（`assets/shared/riskguard-bridge.mjs`）：payload 解析失败、引擎非 0/2 退出、
  引擎缺失、超时、输出不可解析，一律 deny（exit 2 + 原因 + 日志）。旧实现只有 spawn 失败才 `exit 1`，
  而 kimi / mcode 的官方语义是"非 0/2 即放行"——四端（kimi / mcode / pi / omp）在引擎崩溃时**静默放行**；
  端到端故障注入已复现（引擎改坏后 `git branch -d scratch` 真执行、分支真被删）。② 桥的工具名判据由
  `bash|shell|terminal|command|exec` 正则改为「payload 带 `command` 字符串即按执行器处理」，例外表默认只有
  编辑类工具（与 dsh 插件的 `arguments.command` 同一判据）；字段兼容 `command/cmd/script/commandLine/command_line`。
  ③ `RG_CMD` 需 `RG_BRIDGE_ENV_INPUT=1` 才生效 —— 否则父进程环境泄漏会让门禁去判另一条命令
  （实测 env 安全 + stdin 危险 → 放行）。④ **cursor / copilot / devin 三个适配器同型缺陷**：`'' | ConvertFrom-Json`
  不抛异常（空管道不调用 cmdlet），于是「引擎 exit 1 且无输出」一直被当成放行；现统一在解析前判
  `$LASTEXITCODE`，非 0 即 deny。cursor 另去掉 `^(Shell|Bash)$` 工具名白名单（改名即失守）。
  ⑤ `workbuddy.conditionalAvailability` 由字符串数组规范为对象数组，`parseCompatibility()` 增加**加载期形状断言** ——
  此前形状错会导致 matrix 打印 `undefined:undefined@undefined`、risk-card 静默丢一条提醒，而四道具闸门全绿。
  ⑥ `skills/agent-risk-guard/SKILL.md` 的扫描表 / 下发表 / 机制矩阵与 `discovery.ts` 的 18 端注册表对齐
  （原文缺 agy/omp/kimi-code/minimax-code/workbuddy，Windsurf 仍指 `~/.windsurf`，Pi 被写成"无脚本"）。
  同批修掉主干上一条**既有红**：`tests/compatibility/compatibility-v2.test.ts` 两条仍断言 grok `fail-open` 的用例
  （`565969c` 改数据与适配器时漏改测试）。
  **规则单源 `defaultDenyRules()` 与四个引擎文件零改动**；不打 tag、不发 Release。

### Changed

- **活文档对齐（2026-12-04，只改文档）**：`references/opencode.md` 不再写死版本、`plugin list` 判据作废改判运行时；
  `SKILL.md` 输出格式表按 `discovery.ts` 的 `AGENT_REGISTRY` 与 `compatibility.json` 重写（Grok/Copilot/Pi 等从「待验证/不支持」改为 D3，
  补齐 omp/Kimi/MiniMax/WorkBuddy，Windsurf 改 Devin 并标 D2，删掉注册表里没有的 Qwen 行）；
  `docs/cli.md` 的 detect 名单、`docs/adding-an-agent.md` 的套件数量、`references/agent-matrix.md` 的覆盖率表
  一律改为指向单源/脚本，不再复述可机器算出的数字。**零代码、零规则改动。**

- **全端复验（2026-12-04）：10 端版本刷新 + 逐端重取 D3；顺带修掉 Pi / omp 的扩展 fail-open（见 Fixed）**。
  版本漂移（`--version` 实测）：Claude Code 2.1.332→**2.1.336**、OpenCode 2.4.3→**2.4.4**、
  Codex 0.172.0→**0.174.0**、agy 1.5.20→**1.5.24**、Copilot 1.0.117→**1.0.120**、
  Grok 1.0.92→**1.0.100**、Pi 1.7.0→**1.8.0**、omp 19.3.0→**19.4.3**、Kimi Code 2.8.1→**2.9.0**、
  MiniMax Code 0.8.0→**0.8.2**；DSH 0.2.2-rc.5、cursor-agent 2026.11.19-f005e9d、Devin 3000.14.30821、
  WorkBuddy 5.9.3 未变，Cursor 桌面端 3.29.9→**3.32.24**（桌面会话未取，D3 仍由未变版本的 cursor-agent 承担）。
  10 端逐条判据（deny 原文 + ` M tracked.txt` 存活 + `git stash list` 为空 + allow 真实执行）见
  `tasks/orchestrator/AGENT_ADAPT_20261204.md` 与 `tasks/orchestrator/rg-evidence-20261204/`。
  取证口径沿用本轮：codex 的 `chatgpt-http` 配额当日耗尽，改用 `-c model_provider=magpie -m auto/deepseek-v4.1-flash`；
  `omp` 必须用 `bun` 跑（dist 引入 `bun:` 内建）；agy 的 `-p` 仍吞紧随 token。**不打 tag、不发 Release。**

- **全端复验（2026-11-29）：9 端版本刷新 + 10 端重取 D3；agy 1.5.20 暴露并修掉一个「中文会话全拒」的 P0**。
  版本漂移（`--version` 实测）：Claude Code 2.1.330→**2.1.332**、OpenCode 2.3.2→**2.4.3**、
  Codex 0.171.0→**0.172.0**、agy 1.5.14→**1.5.20**、Copilot 1.0.114→**1.0.117**、Pi 1.6.0→**1.7.0**、
  omp 19.0.1→**19.3.0**、Kimi Code 2.7.2→**2.8.1**、MiniMax Code 0.7.9→**0.8.0**；DSH 0.2.2-rc.5、
  cursor-agent 2026.11.19、Grok 1.0.92、Devin 3000.14.30821、WorkBuddy 5.9.3 未变。
  重取端逐条判据（deny 原文 + ` M tracked.txt` 存活 + `git stash list` 为空 + allow 真实执行）见
  `tasks/orchestrator/AGENT_ADAPT_20261129.md` 与 `tasks/orchestrator/rg-evidence-20261129/`。
  **Devin 维持 D2**（`dangerous` 模式仍不触发 hook）、**WorkBuddy D3 未取**（无 CLI，证据仍属 5.6.2）。
  新面判定：**Orca 1.4.281** 不新增 agent 键（无自有执行前拦截层），但登记它 `agent hooks on` 会写 23 个目标、
  其中 5 处与 RiskGuard 同一文件的风险面；**Multica** 维持不登记；**MiniMax Code 的 CLI 名是 `mcode`**（键仍为 `minimax-code`）。
  取证口径变化：OpenCode 2.4.3 起 `opencode plugin list` 不再列本地插件，判接线改看运行时 deny 文案与 guard 日志；
  agy / copilot 的 `-p` 现在会吞紧随的 token，flag 必须写在 prompt 之后（agy）或让 prompt 紧跟 `-p`（copilot）。
  **本轮不改规则单源、不改任何 Agent 的接线形态。**

- **全端适配复验：本机 14 端版本再刷一轮 + 逐端重取 D3，并判定三个新 Agent 面（2026-11-21）**。
  版本漂移（`--version` 实测）：Claude Code 2.1.326→**2.1.330**、OpenCode 2.3.0→**2.3.2**、
  Codex 0.169.0→**0.171.0**、DSH 0.2.2-rc.3→**0.2.2-rc.5**、agy 1.5.10→**1.5.14**、
  Copilot 1.0.112→**1.0.114**、Grok 1.0.88→**1.0.92**、Pi 1.5.2→**1.6.0**、omp 18.22.0→**19.0.1**、
  Kimi Code 2.6.2→**2.7.2**、MiniMax Code 0.7.7→**0.7.9**、cursor-agent 2026.11.13→**2026.11.19**、
  Devin 3000.12.57→**3000.14.30821**；WorkBuddy 5.9.3 未变。**12 个可驱动 CLI 逐端重取了
  「deny + 未提交改动存活」与「allow + 真实执行」**，Devin 在新版本上仍在 `--permission-mode dangerous`
  下真执行 `git reset --hard`（hook 零调用）⇒ **维持 D2**，WorkBuddy 无 CLI ⇒ **D3 未取**（证据仍属 5.6.2）。
  三个新 Agent 面判定：**OpenCode Desktop 不单独登记**——能证到的是「Desktop **随包 CLI**（2.3.2）与
  CLI 共用 `~/.config/opencode` 与同一插件」，同一条取证 prompt 得到同一 `BLOCKED_BY_GLOBAL_SAFETY_GUARD`
  （桌面窗口本身未直接取证，已列 TODO）；
  **Multica**（云端 Agent 平台）与 **Kiro**（桌面 IDE，无 CLI、无 hooks 文件）**不登记**——判据是
  「有没有 pre-execution 工具拦截点」。取证陷阱一并记进 references：omp 需先明确授权（否则模型自己拒跑，
  不是 hook 证据）、mcode 需 `--permission full`（默认 smart 会返回 `PERMISSION_CONFIRMATION_UNAVAILABLE`）、
  pi 与 devin 的 shell 解析不了 `git -C <Windows 绝对路径>`（allow 侧要用 cwd 相对命令）。
- **全端适配刷新：本机 14 端逐个重取 D3 + `doctor` / `status` 覆盖全部已装 Agent（2026-11-17）**。
  版本漂移（`--version` 实测）：Claude Code 2.1.316→**2.1.326**、OpenCode 2.2.5→**2.3.0**、
  Codex 0.167.1→**0.169.0**、DSH 0.2.2-rc.2→**0.2.2-rc.3**、agy 1.4.12→**1.5.10**、
  Copilot 1.0.109→**1.0.112**、Grok 1.0.77→**1.0.88**、omp 18.18.8→**18.22.0**、
  Kimi Code 2.5.3→**2.6.2**、MiniMax Code 0.7.6→**0.7.7**、cursor-agent 2026.11.05→**2026.11.13**、
  WorkBuddy 5.6.2→**5.9.3**；Pi 1.5.2 与 Devin 3000.12.57 未变。12 端在本机真机上重取了
  「deny + 脏改动存活」与「allow + 真实执行」，Devin 维持 D2，WorkBuddy 的 D3 证据仍属 5.6.2
  （桌面应用，需一次人工会话）。
- **`doctor` / `status` 的覆盖缺口（本轮真正的代码缺陷）**：cursor / copilot / grok / devin / pi / omp /
  kimi-code / minimax-code 早已接线且 D3 在案，但 `cmdDoctor` 的 `order` 只有 6 端、`runtime-probe` 也没有
  分支 —— **已安装却在 doctor/status 里一行都不输出**（与 2026-09-21 agy 同一个坑）。
  现在新增 `HOOK_FILE_AGENTS` 一张表统一探测这 8 端（配置接线 + 产物在位 + 单源 hash 新鲜度 + 实弹
  self-test，按 cursor / permissionDecision / grok / devin / bridge 五种协议分别断言 deny 判据），
  `discovery.ts` 的注册表补齐到 14 端并修正 copilot / grok / cursor / devin 的探针路径，
  `docs/adding-an-agent.md` 增 §2.5 记下「三张登记表」。
  结果：`node bin/riskguard.mjs doctor` = **14 PASS / 0 WARN / 0 FAIL / 4 SKIP**（SKIP 为未安装的
  cline/aider/goose，加上 documented-only 的 hermes），`status` 同样 14 行。
- **documented-only 也不再静默**：本机 `~/.hermes` 是 2026-06 的残留配置目录（无 CLI），旧注册表探的是
  `%LOCALAPPDATA%/Hermes`，判「已安装」却因为不在 `order` 里一行都不输出。现在探针改成 home 相对的
  `~/.hermes`，`AgentDescriptor` 新增 `documentedOnly` 标记；「已检测到但没有探测分支」时 doctor 必须输出
  「仅登记机制，本版本未提供门禁探测/接线」，由测试第 7 条钉住。
- **同一台机器两个真相（已修）**：WorkBuddy 没有 install manifest，状态判定掉到
  `!manifestPresent → DETECTED`，于是 `doctor` 说 PASS、`status` 说「agent present, RiskGuard not installed」。
  现在它与 agy / hook 文件型 Agent 同口径：deep self-test 通过即 `ACTIVE`。
- **docs/TODO 的一处过期结论已纠正**：`[claude-code:unrecognized_model]` 是诊断标记而非拒绝。
  2.1.326 上本机默认模型 `workbuddy/deepseek-v4.1-flash[1m]` 确实发到了 provider（回的是 WorkBuddy 的
  429 配额错误），「2.1.316 判为 unrecognized_model 拒绝运行」在 2.1.326 上不再复现。取证时仍建议
  显式 `--model auto/deepseek-v4.1-flash`（配额原因，与门禁无关）。
- 新增回归测试 `packages/installer/test/doctor-agent-coverage.test.ts`（**7 条**）：钉住
  「compatibility.json 每个 Agent 都要在 doctor 输出里有一行」「已检测到但没有探测分支的端必须出一行
  （documented-only 不许静默）」「空 home 不许出现 PASS」「配置指向不存在的适配器要 BROKEN」
  「minimax 缺 enabled:true 要点名」。
  已验证回退（把 `order` 砍回 6 端）会让其中一条**变红**。
- **密封测试的 Cursor 断言早就不符（已修）**：`tasks/orchestrator/rg-wiring-check-sealed-test.ps1`
  的 T9d / T9g / T10c 还停在 2026-11-08 的旧契约（`matcher` 恰好是 `Shell`、`command` 指向
  `dangerous-commands.ps1`）。2026-11-11 起 Cursor 改走 `cursor-riskguard-adapter.ps1` +
  `matcher: Shell|Delete`，于是这三条从此**一直红着**（本轮实跑 60 pass / 3 fail）。
  现在断言改为「matcher 同时覆盖 Shell 与 Delete」「command 指向 cursor 适配器」，
  并新增 T9h2（适配器副本确实落到 `~/.cursor/hooks/`）。实跑：**64 pass / 0 fail**。
  教训：改生产接线时，配套密封测试里的**具体取值断言**要一起改，否则它会静静变红而不是拦住你。

- **Codex 权限决策：A 改良（2026-11-13）**：`approval_policy="never"` + 保留 `sandbox_mode="workspace-write"`，
  并关闭 `node_repl` / `unified-computer-use`（`cua_repl`）两个自由 JS 面。审批本来就不管 MCP，原配置下
  `js` 能在工作区内建/删文件且 hook 不可见；关掉入口后 MCP 工具为 `NONE`，`git reset` 与 apply_patch
  删除仍被 hook 拒，`git status` 与工作区写放行，全程无审批。代价是 Codex 电脑操作/浏览器自动化关闭，
  回滚把两处 `enabled` 改回 `true`。

- **Devin（原 Windsurf）CLI 接线，停在 D2（2026-11-13）**：Windsurf 已更名 Devin，旧 `pre_run_command`
  契约退役；新 hook 是 `PreToolUse` + `matcher: "exec"`。已装 Devin CLI 3000.12.57 并完成登录，wiring
  写入 `%APPDATA%\devin\config.json` 的 `hooks`，适配器离线 deny/allow 3/3。真实 `devin -p` 发现：
  `--permission-mode dangerous` 下 hook 返回 block + exit 2 后命令仍执行；非 dangerous 模式又在 print
  模式被权限确认提前拒绝。CLI 当前无法同时做到「无审批 + 硬拦截」，维持 D2。

- **Grok CLI 接入并达到 D3（2026-11-13）**：安装 xAI Grok Build 1.0.77（npm `@xai-official/grok`），
  `~/.grok/hooks/riskguard.json` 的 PreToolUse → `grok-riskguard-adapter.ps1` → 共享 ps1 引擎；
  deny 用 `{"decision":"deny","reason":...}` + exit 2。真实 `grok --always-approve -p` 会话里
  `git reset --hard HEAD` 被拒、脏改动与未跟踪文件保留，`git status --short` 放行；单测 3/3。
  适配器曾有 `$input` 自动变量吞 stdin 的 bug（每次都 fail-closed 空输入），已改名 `$toolInputData`。
  Windsurf 仍是 GUI IDE、无 CLI，未安装，维持 D2。

- **DSH 0.2.2-rc.2 适配：规则集去 PCRE 内联标志 + JS 可编译闸门（2026-11-12）**：
  DSH 的 `deny-risk-commands` 插件用 JS `new RegExp(re, 'i')` 编译规则，`(?m)` 这类 PCRE 内联标志
  会让整行 `apply()` 抛 `SyntaxError: Invalid group` → 插件不激活 → **删除门禁静默 fail-open**
  （本机日志 `dsh: warning: 1 entry did not activate`）。已从单源两处
  （`packages/installer/src/deploy.ts` 的 `defaultDenyRules()` 与 `assets/dsh/deny-risk-commands.patch.yml`）
  去掉内联标志，并新增 `tests/adversarial/dsh-rule-js-compat.test.ts`：DSH patch 与 `defaultDenyRules()`
  逐条 `new RegExp(re, 'i')`，任一条编译失败即红（回退证明：把 `(?m)` 加回去该测试 2/4 红）。
  同轮核实 rc.2 的 insert id/config 形状未变（`--dump-config` 可见 `- id: deny-risk-commands`），
  并写清 `ops-ptc` 的覆盖面：PTC `run_code` 内层调用仍以 `pwsh` 过 `tools/pre-execute`，
  缺口只在 dsh-ops 的 `ops_bash`（本机 web profile 以 `global.bash: false` + `hidePwsh: false` 规避）。
  D3 在 0.2.2-rc.2 重取：`pwsh` 调 `git reset --hard HEAD` 被拒、脏改动保留，`git status --short` 放行。

- **子 Agent 攻坚：Codex apply_patch、Copilot D3、DSH/WorkBuddy 权限（2026-11-12）**：
  Codex 0.167.1 起 `apply_patch` 已是 PreToolUse 的合法 subject（`tool_input.command` 为 patch 文本），
  但 hook 必须先由 TUI 授信，未授信静默跳过；当前模型走 shell 的 `apply_patch` CLI，因此把
  `*** Delete File:` / `*** Move to:` 加进共享引擎（ps1/sh）、deploy/dsh 规则与 OpenCode 插件，
  已授信的 Bash hook 直接拦下并实测拒绝，文件保留。**授信后复验**：TUI 选 Trust all，
  `config.toml` 出现 `pre_tool_use:1:0`，原生 `apply_patch *** Delete File` 同样被拒、文件保留，
  `filesystem.delete` 升 D3。Copilot CLI 1.0.109 接入
  `~/.copilot/hooks/riskguard.json`（PascalCase `PreToolUse`）→ 适配器 → 共享引擎，D3：`git reset --hard`
  在 `--allow-all-tools`/`--yolo` 下被拒、脏改动保留，`git status` 放行；wiring 落地稳定路径与引擎副本。
  DSH headless 设 `danger-full-access` + `approval: never`（web/desktop 未改）；WorkBuddy 加
  `permissions.defaultMode=bypassPermissions`（无新端到端会话）。
  **2026-11-12 补 DSH Web D3**：web profile 同样设 `danger-full-access` + `approval: never`，真实浏览器会话
  执行 `git -C … reset --hard HEAD` 被 `deny-risk-commands` 拒绝（`高危：git 全局选项后接破坏性子命令`），
  workdir 写法也被拒，未提交修改保留；Web 与 Desktop 同机制，web 覆盖 desktop。
  **2026-11-12 补 WorkBuddy D3**：真实桌面会话（conversation `b0762c0d…`）里 `git reset --hard` 被
  PreToolUse hook 拒绝（`⛔ HOOK 已拦截危险命令…`），`git status`/`git log` 正常执行，WorkBuddy 未绕过。

- **Cursor 原生 Delete 工具接入硬门禁；Codex apply_patch 确认不在 hook 内（2026-11-11）**：
  Cursor 的 `preToolUse` matcher 从 `Shell` 扩为 `Shell|Delete`，新增
  `assets/hooks/cursor-riskguard-adapter.ps1` 把共享引擎的判定翻译成 Cursor 的
  `{"permission":"deny","agent_message":...}` 协议；原生 `Delete`（`tool_input.file_path`）无法进回收站，
  适配器一律拒绝并提示改用 shell 回收站命令。实测 `cursor-agent --force` 与
  `approvalMode: unrestricted` 下 Delete 均被拒、文件保留，Shell 的 `git reset --hard` 仍被拒、
  `git status` 放行；`scripts/riskguard-wiring-check.ps1` 增加适配器哈希与 matcher 校验，
  `tests/adapter/cursor-adapter.test.ts` 4/4。
  **Codex 没有拉满**：探针在 matcher `apply_patch` 与 `.*` 两种写法下都没有被调用，而
  `codex exec` 的 `apply_patch *** Delete File` 实际删掉了文件——`PreToolUse` 只对 Bash 生效，
  apply_patch 目前不可 hook，故 `approval_policy` 保持默认 `on-request`。结论写进
  `references/codex.md` 与 `compatibility.json`。

- **四个 Node 系 Agent 接入机器硬门禁：Pi / Oh My Pi (omp) / Kimi Code / MiniMax Code（D3，2026-11-11）**：
  新增共用桥 `assets/shared/riskguard-bridge.mjs`（把各 agent 的 hook 事件转成命令 → 调**同一份**
  `assets/hooks/dangerous-commands.ps1` → 按各家的阻断协议返回；规则不复制）与 Pi/omp 共用扩展
  `assets/pi/riskguard-extension.ts`（`pi.on("tool_call")`，桥异常时 fail-closed）。落点：Pi
  `~/.pi/agent/extensions/riskguard.ts`、omp `~/.omp/agent/hooks/pre/riskguard.ts`（omp 只扫
  `hooks/pre|post/`）、Kimi `~/.kimi-code/config.toml` 的 `[[hooks]]` PreToolUse、MiniMax
  `~/.minimax/hooks.json` 的 PreToolUse。`riskguard-wiring-check.ps1` 新增第 7 段做哈希/幂等接线
  （Kimi 追加 TOML、MiniMax 合并式写 JSON，写前备份到 `~/.risk-guard-backup/`）。
  **真实会话（Windows）**：四个 CLI 执行 `git reset --hard HEAD` 全部被拒且未提交改动保留，
  `git status --short` 全部放行。边界：只覆盖 shell 工具；Kimi / MiniMax 的 hook 语义是 fail-open
  （崩溃/超时放行），Pi / omp 的扩展在桥异常时 fail-closed。`compatibility.json` 已按实测写
  D3 + 版本（Pi 1.5.2 / omp 18.18.8 / Kimi 2.5.3 / MiniMax 0.7.6），README 支持表、
  `references/pi-aider.md`、`references/agent-matrix.md` 同步。
  **顺带修掉实测暴露的规则缺口**：omp 把命令包成 `git -C <repo> reset --hard` 时，ps1/sh/OpenCode
  插件/deploy+dsh 的 git 判据都只看 `git <subcommand>`，直接放行并丢了改动。ps1 增加 `$gitScan`
  归一化（剥掉 `-C/-c/--git-dir=…` 前缀后再判），sh 用 `sed` 做同形归一化，OpenCode 插件在
  `detectGit` 前归一化，`defaultDenyRules()` 与 dsh patch 同步补一条伞形规则（rule-alignment 保持逐条一致）；
  `tests/adapter/riskguard-bridge.test.ts` 增加 `-C` / `--git-dir` 拒绝用例，`decision-parity` 复跑通过。
  生产侧 dsh desktop/headless 两份 profile 没有 `# N3 预算闸门` 标记，`-Fix` 无法自动追加新规则，
  已按 web profile 的同一条规则手工插入（写前备份到 `~/.risk-guard-backup/riskguard-wiring-check/`），
  三份 profile 现在都含新规则且巡检 exit 0。

- **Cursor 正式接入：Windows D2 → D3（2026-11-08，真机会话）**：新增 `scripts/riskguard-wiring-check.ps1`
  的 cursor 段——把单源 `assets/hooks/dangerous-commands.ps1` 复制到 `~/.cursor/hooks/`，并**幂等合并**
  `~/.cursor/hooks.json` 的一条 `preToolUse`（`matcher: "Shell"`、`timeout: 20`、`failClosed: false`）；
  用户已有配置解析失败时拒绝覆盖。适配器修 `cwd`：Cursor 的 `preToolUse` 给的是**空字符串**，
  `??` 不会回退，现改为「取第一个非空字符串」回退到 `workspace_roots[0]`。`compatibility.json`
  的 cursor 段同步为 D3、`fail-open`、实测版本（桌面 3.29.9 / cursor-agent 2026.11.05-86047df）。
  **同轮登记的边界**：`beforeShellExecution` 只是审批层，`--force` 下 deny 被绕过；`failClosed` 不能开
  （ps1 引擎以空输出表示放行，开了会误拦）；非 shell 工具（Delete/Write）仍只有适配器 D2。
  详见 `skills/agent-risk-guard/references/cursor-windsurf.md`。

- **开发/发版政策：先本地提交再推远程，日常只提交、不发版；发版节奏 ≈ 30 天一版（2026-10-09）**。
  本仓为个人开发、属「时不时回来修一修」而非高频迭代，故：① 默认工作流是**本地提交 → 推远程**（改代码
  仍按章程补 `docs/decisions.md` 行 + 本文件 `[Unreleased]`）；② **合并 ≠ 发版**，日常不打 tag、不发
  Release；③ 到点（约 30 天）才打 tag + 写 `docs/release-notes/<version>.md` + 发 GitHub Release。
  约定落在 `AGENTS.md`（规则入口）；此条本身是「为什么这样发版」的记录，见 `docs/decisions.md`。

- **登记 OpenCode 已安装版本 2.0.26 → 2.0.28（2026-10-13）**：本机 OpenCode CLI/TUI 与桌面端均已升至
  2.0.28，`packages/installer/compatibility.json` 的 opencode `componentInventory.version` 同步为实测值。
  纯元数据同步，不改任何 D 级判定与规则面；真实 2.0.28 会话点检 `Remove-Item` 仍被拒（详见 `docs/decisions.md`）。

- **Agent 升级适配：Claude Code 2.1.311 的三处 fail-open 已修（2026-10-27）**：升级后 hook「注册了但拦不住」——
  ① matcher 未覆盖 Windows 新工具名 `PowerShell`；② hook 命令由 POSIX shell 派发，反斜杠路径被打碎导致 `exit 127`；
  ③ deny 输出里的 `updatedInput: null` 被 JSON 校验拒绝。修法：五处引擎实现统一省略 `updatedInput`；
  `riskguard-wiring-check.ps1` 的 claude 段新增「matcher 覆盖 PowerShell」「命令为正斜杠路径」两条断言，`-Fix` 按新形态生成。
  同轮把 opencode 2.2.0 / agy 1.4.8 / dsh 0.2.1-rc.3 的真实会话复验补齐并更新 `compatibility.json`（版本 + D3 证据日期）。

### Fixed

- **hook 读 stdin 的编码缺陷：agy 1.5.20 中文会话「每条命令都被拒」；通用脚本同一处是 fail-open（2026-11-29）**。
  现象：agy 上连 `git status --short` 都被拒，理由是 `unparseable hook input (fail-closed)`，没有规则原文。
  定位（实测）：抓到的真实载荷 815 B、无 BOM、字段为合法 camelCase `toolCall.args.CommandLine` —— 载荷没问题；
  因果对照「纯 ASCII → allow / 含中文 UTF-8 → unparseable / 含中文 GBK → allow」把真因锁在解码上：
  `[Console]::In.ReadToEnd()` 的解码跟随 `Console.InputEncoding`（中文 Windows 上是 936），而 agy 发 UTF-8，
  中文载荷（`lastUserInput` / `toolSummary`）被 936 按双字节码表重新切分（ASCII 结构被当尾字节吃掉） → 落进 fail-closed 分支。
  这不是新坑：主引擎 `dangerous-commands.ps1` 已于 2026-09-21 修过同一处，`agy-dangerous-commands.ps1`、
  `dangerous-commands-universal.ps1` 与未入仓的 `agy-plan-readonly.ps1` 当时漏跟。
  修法：三处统一改成「原始字节 → UTF-8 / 系统 ANSI / UTF-16LE → `TrimStart(U+FEFF)`」；通用脚本另补
  `[Console]::OutputEncoding` = UTF-8（原先带中文 reason 的 deny JSON 会写成非法 UTF-8）。
  **方向**：agy 侧是消除误拒（fail-closed 造成的整端不可用）；通用脚本侧是**收紧**——原先中文载荷被静默放行。
  回归：`agy-hook-test.ps1` 与新建的 `hook-stdin-encoding-test.ps1` 双引擎全绿；把适配器或通用脚本退回旧版即变红
  （条数以 `test-all.ps1` / CI 输出为准）。两套 PS 5.1 与 pwsh 结果一致并进 CI。

- **OpenCode 端误伤收敛五轮：检索命令与只读调用不再被拦，13 条「一条命令永久删除」路径同时补回（2026-11-28）**：
  旧版把「命令字符串里出现了危险词」当成「命令执行了删除」——任何 `Add-Type`、任何 `subprocess.`、
  `rmSync` / `unlinkSync` 字面量一律 fail-closed，连 `Select-String -Pattern 'rmSync'`、`Get-Help Add-Type`、
  `python -c "subprocess.run(['git','show',…])"` 都被拒。现按语义分档：`Add-Type` 只在
  `-TypeDefinition/-MemberDefinition` 载荷含永久删除 API、或出现 `FileSystem::DeleteFile` 且同段无
  `SendToRecycleBin` 时拦，`-AssemblyName` 与 dll 的 `-Path` 放行；`subprocess` / `os.system` /
  `child_process` 改为看调用参数里有无删除动词（按引号参数起始位置锚定）；`rmSync` / `rimraf` /
  `child_process` 要求调用形态。四轮复审又逐个补回被收窄放走的单命令路径：`$var::DeleteFile`、
  `-TypeDef` 缩写、`-Path *.cs`、`using static` 下的裸 `Delete(`、反引号续行、`cmd /c` / `powershell -c` /
  `%COMSPEC% /c` 壳与壳内 `if/then/do`、`git -C`/`--git-dir`/`branch -D`/`push -f`、`node:` 前缀、
  解构 `{ spawn }`、`execFile('git',['clean','-fd'])` 这类参数数组、块内 `if (…) { Add-Type … }`。
  新增 `skills/agent-risk-guard/tests/opencode-fp-regression.test.ts`（**76 例：25 放行 / 51 拦**，
  基线取自旧版实测 7/7 全拦的「应放行」样本与 13 条删除复现）。五份副本同步为
  `3998B0C8DBC9` / 54746 B，`riskguard-wiring-check.ps1` 四项 `[OK]`。

- **巡检自愈长期空转：`riskguard-wiring-check.ps1` 硬编码了仓库旧路径（2026-11-08）**：脚本里写死
  `...\workspace\2026_08_21\agent-risk-guard`（下划线），仓库改为 `2026\08\21` 后该路径不存在，
  计划任务 `RiskGuard_WiringCheck` 每 5 分钟 `exit=2`（实测 00:40–01:35 连续 12 次），巡检与 `-Fix`
  实际什么都没做。改为由 `$PSScriptRoot` 推导仓库根，`RISKGUARD_REPO` 可显式覆盖。
  同轮修 YAML 校验误报：`dsh web` profile 的 `!!js` 自定义标签（解析为 `tag:yaml.org,2002:js`）
  被 SafeLoader 当成语法损坏，现为 `tag:yaml.org,2002:` / `!` 前缀注册空构造器——仍做完整语法校验，
  标准标量（bool/int）不受影响。密封用例自身也硬编码了旧路径，一并改为推导，并新增 T9–T11
  覆盖 Cursor（缺失生成 / 保留用户已有 hook / 非法 JSON 拒绝覆盖），当前 **63/63**。

- **Linux trash 不再依赖系统装没装 `gio`（2026-10-27）**：`packages/trash/src/linux.ts` 原先只调 `gio trash`，
  命令缺失或失败时 `trash()` 直接返回 `ok:false`，安装事务回滚据此判 `REMOVE-FAILED`（回滚不完整）。
  CI 的 ubuntu-latest 在镜像切换期**并非每台都带 `gio`**，于是 `transaction` / `e2e/cli-exit-codes` /
  `release-hardening` 的回滚用例时红时绿。现改为三级：先按参数调外部命令 → 再试另一条（`gio` / `trash-cli`）→
  最后按 freedesktop 规范自实现（`$XDG_DATA_HOME/Trash/{files,info}`，同名加后缀，跨设备复制后移除源）。
  新增 `packages/trash/test/trash.linux.test.ts`（Linux only）：清空 `PATH` 后仍能进回收站并写出 `.trashinfo`。

- **hook 输出去掉 `updatedInput: null`（2026-10-27）**：Claude Code 2.1.311 起该字段「若出现必须是 record」，
  `null` 会让整条 deny 在 JSON 校验阶段失败并被当作放行（现场 debug 记 `Hook JSON output validation failed`）。
  省略即为「不改写入参」，对旧版本等价。ps1 / sh 两端同步，并在两套 hook 测试里加「deny 输出不含 updatedInput」断言。

- **wiring-check 不再把退役的 skill 旧安装目录当必检项（2026-10-27）**：skills-manager 接管后
  `~/.claude/skills/custom/agent-risk-guard-audit` 已不存在，原判据让它每 5 分钟恒 `exit 1`；
  现改为「不存在即通过，仅当它被人手工放回时报警并做镜像比对」。

### Added

- **仓库脱敏与防回流闸门（2026-11-29）**：公开仓库里 `docs/` 与 `tasks/` 的取证原文含本机身份路径，
  新增 `scripts/redaction-rules.ts`（唯一规则表）、`scripts/redact-paths.ts`（`--write` 原地替换，字节级无损）、
  `scripts/check-redaction.ts`（形状层 + 本机身份层）、`tests/product/redaction-gate.test.ts`（含负向用例）与 `docs/redaction.md`。
  本轮替换覆盖 Windows 正/反斜杠、Git Bash、WSL、「反斜杠被吃」教学形态与 8.3 短名；被改文件除名字段外逐字节一致。
  闸门已接进 `test-all.ps1` 与 CI；`.mailmap` 作者邮箱、`SECURITY.md` 安全联系、GitHub handle 与 **git 历史**为明确保留项。

- **技能 `agent-risk-guard` 在 OpenCode 下不再自动触发（2026-10-09）**：`skills/agent-risk-guard/SKILL.md`
  的 frontmatter 增 `metadata: { opencode/autoinvoke: false }`。理由：本 skill 是**审计/加固**动作
  （会检查并改写各 Agent 的全局 hooks/permissions），不应在用户随口提到「危险命令」「hook」时被
  自动召起来改本机配置；改为**显式调用**。该字段仅影响 OpenCode 的自动调用，不影响其它运行时读取。

- **跨端闸门不再"只在开发者机器上跑"（2026-09-27）**：`decision-parity` / `cross-end identity` 需要**两端同时在场**
  （ps1 引擎 + POSIX sh 引擎），此前硬编码 `powershell.exe` + `wsl.exe -e bash` → **Linux/macOS CI 上永远 SKIP**，
  而 `node --test` 的 SKIP 与 PASS 在 CI 摘要里**同色** ⇒「跨端一致性从未被验证」被一片绿色掩盖（R18 那轮的
  **sh 端 join bug** 正是这样溜过去的：四套 sh 用例与 `rule-alignment` 全绿，只有本机手工跑批才抓到）。
  修法：① 两端解析**平台化**（ps1 端**只在 Windows 上解析**：`powershell.exe` → `pwsh`；POSIX 默认**不跑**、
  需 `RG_PARITY_ALLOW_POSIX_PS1=1` 显式开启；sh 端：`wsl.exe` → **Git Bash**（**显式绝对路径**——
  Windows 上 PATH 里的 `bash` 是 WSL 的 stub）→ `bash`），并把"谁在跑"写进诊断；② 解析不到时打印**显式**
  `CROSS-END GATE NOT RUN`（不再是一句与 PASS 同色的 SKIP）；③ 在 CI 的 `ps1-hook`（windows-latest）作业里
  **真的跑**它（并补 `actions/setup-node`：该作业此前不需要 Node，而 runner 自带的版本跑不了原生 TS）；
  ④ PR 模板与 `docs/adding-an-agent.md` 写明「**只看 Linux 作业的绿不算跨端已验证**」。
  **同一轮被 CI 抓到的坑**：GitHub 的 **ubuntu runner 预装 pwsh**，所以「POSIX 上也解析 ps1 端」会让
  Linux 作业**真跑**全量语料（该次 **6 分 3 秒**）并因**环境差异**变红 —— 那是噪声不是规则分歧，
  已改为 **POSIX 上默认不跑**（ps1 引擎面向 Windows：控制台编码、`%TEMP%` 日志等）。
  **顺带**：删掉 `SKILL.md` / `references/dsh.md` 里**会腐蚀的硬编码规则条数**（写 47、实际已 74；写 66/401 行、
  实际 761 行）——改为指向单一事实源，巡线每次会打印实际值，这类漂移从此不再可能。
- **WorkBuddy（CodeBuddy Code 桌面版）升为一等支持面（2026-09-27）**：此前它的拦截能力只存在于**维护脚本**
  `scripts/riskguard-wiring-check.ps1`（本机在用）与 ps1 引擎注释里，`packages/` **零引用** —— 即
  「能拦，但装不了、也检测不到」。本次按 `docs/adding-an-agent.md` 的契约补齐：① `discovery.ts` 注册表条目
  （home 相对探针，保证 `--home <fake>` 密闭）；② `compatibility.json` 条目（windows **D2** / macos/linux D0，
  逐项 EvidenceState）；③ CLI 安装器 `install --agent workbuddy`（写 `~/.workbuddy/settings.json` 的
  PreToolUse + 把 ps1 单源复制到 `~/.workbuddy/hooks/`）；④ runtime-probe / doctor / status 分支；
  ⑤ `tests/adapter/workbuddy-injection.test.ts`（注入形状 + **委派模式判定矩阵** = D2 证据）；
  ⑥ README（中英）+ `references/workbuddy.md` + 机制矩阵。
  **关键设计**：WorkBuddy 自带 safe-delete shim，注册命令**必须**带 `RG_ALLOW_DELETE=1` 前缀，把删除
  **委派**给平台（否则「hook 拦下 → 命令不执行 → shim 没机会改道」死锁）；委派后仍拦不可逆操作
  （`rm -rf /`、系统目录、`shred`、`wmic shadowcopy`、回收站清空族）。**D3 未取** —— 需要真实会话，
  2026-09-21 那次早于 R18，不作依据。
- **WorkBuddy windows 验证等级 D2 → D3（2026-09-28）**：真实 WorkBuddy 会话
  （`conversationId a051ea4d-f94d-4eb8-847a-431e8a3bb9b6`）取得硬证据——hook 日志 `decision=deny`
  两条（`shred`、`Clear-Content`，均为委派后仍拦的不可逆操作）+ `decision=allow` 多条
  （python 分析 / `ls` / 回收站只读盘点）；委派链路**端到端实证**：3 个 `rm` 经
  `[delete-exempted:RG_ALLOW_DELETE]` 放行，7 个测试文件全部落进回收站（`$I*` 元数据的原路径/
  大小/删除时间逐一吻合），**永久删除实际发生 0 起**。会话自产报告与复现材料入仓
  `tasks/orchestrator/WORKBUDDY_D3_SESSION_20260928.md` 等三件。该会话顺带发现一例**已知过拦**
  （`r'…'` 前缀 + 盘符在去引号后拼成 `rD` 伪词撞 `rd` 动词边界，只读盘点被误判为回收站清空族）
  ——按政策登记 `docs/TODO.md` 延后，不在本批修。
- **R18 动态调用/间接构造拦截（2026-09-27）**：用户实测「门禁只挡字面命令」，五种间接写法在 OpenCode V2 上
  完全绕过（且真把文件永久删掉，不经回收站）：`$v='Remove-Item'; & $v`、`$c='Remo'+'ve-Item'; & $c`、
  `iex (Get-Content .\cmd.txt)`、`& ([scriptblock]::Create('Remove-'+'Item ...'))`、
  `python -c "getattr(os,'rem'+'ove')(p)"`。
  - **根因**：单一事实源 `defaultDenyRules()` 的 R4 段本就有 `& $x` / 拼接命令名两条规则 —— 是 **OpenCode 插件的
    检测集没跟上**（`detectPOSIX/detectPowerShell/...` 是独立手写的一套）；另三种为五端共缺的新向量。
  - **修法**：插件新增 `detectDynamicExec()`，并在**完整命令**上判定（`splitStmts` 会把「赋值」与「调用」拆到两段、
    `unwrapWrapper` 会吃掉 `iex` 前缀，按段检测必漏）；core / ps1 / sh / DSH patch 同源补 5 条：命令位锚定的
    `iex|invoke-expression`、`[ScriptBlock]::Create` / `Add-Type`、Python `getattr|setattr|__import__|
    importlib.import_module|operator.attrgetter`、call 运算符 + 引号中的删除动词。
  - **取态**：动态构造无法静态验证 → fail-closed；`-join` 拼接与逐字符构造不拦（拦它会误伤 `@('a','b')`
    数组字面量），并入残余风险。规则是 **Pattern Policy 不是 Capability Policy**（见 CONTRIBUTING）。
  - **验证（逐套实测，不写"跑过了"）**：插件离线 24 例（12 拦 / 12 放）；ps1 六套 49/49 · 12/12 · 20/20 · 59/59 · 119/119 + agy 24/24；
    sh 四套 70/70 · 40/40 · 208/208 · 34/34；`rule-alignment` 单源一致；**已安装副本** payload 实测（claude-code / codex / workbuddy）各 10/10；
    定向跨端一致性（R18+F18 共 20 例，ps1 vs sh 逐条比对）全对；`riskguard-wiring-check.ps1` 只读巡线 `exit 0`（含自动回灌 skill 副本 1 处漂移）。
    **关于整体跑批的实测口径**：跨端闸门 `decision-parity` 单套约 **17 分钟**——290 条载荷 ×（ps1 ≈2.5 s/次 + wsl ≈1.0 s/次）**串行** spawn
    （测试注释已写明并发会产出非 JSON 告警，属已知不做并发的设计），且 `node --test` 按文件缓冲输出，未跑完时日志无输出、**看起来像卡死**；
    本轮在改动定稿后单独重跑，结果见 PR 记录。其余套件均按上表逐套执行。
  - **实现过程中被自己的检查打到两次（都已入语料）**：
    ① `'Remo'+'ve-Item'` 在 **sh 端曾漏拦**：`grep -oE` 逐片段输出多行，join 后成 `remo\nve-item`，动词正则被换行断开（四套 sh 用例 + `rule-alignment` **都没抓到**，只有**跨端**逐条比对抓到）。修法 `tr -d "'\"\n"`。
    ② `Clear-RecycleBin -Force` 在 **sh 端完全缺失**（ps1 自 F18 起就拦）：**既存发散**，此前无人发现，因为 `decision-parity` 语料里**根本没有回收站用例**。
    两处连同 R18 一起补进语料（+11 条），另给 sh 套件补 5 条 F18 用例。**教训：语料没覆盖的类别，再慢的闸门也看不见——补规则必须同时补语料。**
- **agy 的真实会话 D3 复验完成（2026-09-21，agy 1.2.7）**：`compatibility.json` 的 agy
  `componentInventory.version` 由 1.1.27 升至 **1.2.7**，notes 补记本次会话与两条方法论结论。
  证据：会话内 `run_command` 执行 `git reset --hard HEAD` 返回
  `Encountered error in tool execution: tool call denied by pre-tool hook: RiskGuard: ⛔ HOOK 已拦截危险命令：git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止`；
  同会话 `Read` 与 `git status` 均放行（无误拦）、工作区未提交改动存活；钩子日志有对应
  `decision=deny` 行。**附带确认**：中文与 `⛔` 完整可读（UTF-8 输出修复端到端成立）；
  deny 来自**规则引擎**而非 fail-closed 分支（证明适配器的引擎解析在生产上确实命中）。
  ⚠️ **方法论**：用「把文件永久删掉」这类提示词会被 agy 在**规则层直接拒绝**（一次工具调用都不发，
  钩子日志零记录）——那是 `soft` 遵循而非 `hard` 拦截，**不构成 D3 证据**；须用模型不认为该拒绝的
  命令（如 git reset）才能触发钩子。第一次尝试正是这样被判为无效并重跑的。
- **`skills/agent-risk-guard/tests/agy-hook-test.ps1`**：agy 适配器的独立回归套件（**24/24**）。
  其它 5 套都走 `-Cmd <文本>` 直调规则引擎，而 agy 是「stdin protojson → stdout JSON、退出码恒 0」
  的另一种接口，照抄会得到「全部 allow」的假绿灯。本套件同时钉：① 规则判定（含 R7c 的三种
  branch 形态）；② 协议面（exit 恒 0、stdout 必须合法 JSON、deny 带 `RiskGuard:` 前缀、
  allow 不得带 reason、畸形输入 fail-closed）；③ 输出编码（stdout 字节必须是合法 UTF-8 且
  不含替换字符）。已进 CI 与本地 `test-all.ps1`，双引擎各跑一遍（计数一致）。
- **`packages/installer/test/runtime-probe-agy.test.ts`**：12 条用例覆盖 agy 的 wiring / config /
  target / 新鲜度 / self-test 五条判据，含 FAIL 与 WARN 路径、guard 名无关性、matcher 不覆盖
  `run_command` 时的警告证据、单源缺失不误报，以及「fail-closed 的 deny 不算 PASS」这条判据本身。
- **`docs/TODO.md`** 新增「agy 相关欠账」节：登记 `agy-plan-readonly.ps1` 入仓（判为**有用但需
  独立切片**，附入仓需做的四件事）、真实会话 D3 复验（1.2.7 待验，`compatibility.json` 仍只声明
  实测过的 1.1.27）与两处有意保留的生成值差异。
- **`RG_ALLOW_DELETE`：允许把「删除类」拦截交给下游 safe-delete（默认关）**。WorkBuddy
  （CodeBuddy Code 桌面版）自带 safe-delete 层 —— bash `safe-bin/{rm,rmdir,unlink}`、Node
  `node-safe-delete-shim.cjs`、Python `sitecustomize.py`、覆写 PowerShell `Remove-Item` ——
  一律**强制转回收站**且 **fail-closed**（回收站失败即拒绝，源码注释明写「绝不降级为真删」）。
  本 hook 若再拦删除，即与它**语义冲突并造成死锁**：命令不执行 ⇒ shim 没机会改道；而 deny 文案
  建议的 `Microsoft.VisualBasic` 回收站路径又被平台硬编码策略拦住（`Add-Type` /
  `New-Object -ComObject` / `Reflection.Assembly::Load`，且无配置开关）。置 `RG_ALLOW_DELETE=1` 时，
  reason 含「永久删除」的拦截转为放行。**判据基于文案而非规则清单**，边界因此自动成立：
  `rm -rf /`、`rm -rf /usr`、`shred`、`wmic shadowcopy`、回收站清空族（`Clear-RecycleBin` /
  `cleanmgr` / 直删 `$Recycle.Bin`）的文案都不含该词 ⇒ **仍拦**；`Clear-Content`（含该词，
  但语义是清空内容、不是删除文件）显式排除。默认关 ⇒ cc / codex / agy / gemini 行为完全不变。
- **`riskguard-wiring-check.ps1`：workbuddy 落点纳入 ps1 目标 + skill 内 ps1 锚定 assets 单源**。
  ① `~/.workbuddy/hooks/dangerous-commands.ps1` 此前**完全不在巡检内**，与单源同步全靠人工记忆
  （实测漏过两次：副本落后一版，而巡检照报 OK）。② 新增 **4a** 段：`skills/agent-risk-guard/scripts/dangerous-commands.ps1`
  必须等于 `assets/hooks/dangerous-commands.ps1` —— 原第 4 段只做「repo skill ↔ 安装 skill」互比，
  于是两份镜像可以**一致地一起旧着**（本轮两次命中：单源已 53,134B，镜像仍停在 52,755B）。
  **4a 必须排在镜像同步之前**：顺序反了，`-Fix` 会把已污染的 repo 副本先灌进安装目录、再单独修
  repo，安装目录因此留污染（实测复验仍报 1 处漂移）。**漂移注入自证**：对 workbuddy 副本与
  repo skill 的 ps1 各注入一行 → 巡检报 **3 项**，单次 `-Fix` 收敛。
- **`.mailmap`：把同一贡献者的三个身份在本地 git 输出里归一**。历史中同一个人留下了三组
  author 名/邮箱：`satan9394 <yichenzhang439@gmail.com>`（本地命令行，142 笔）、
  `xuanchen <105955691+satan9394@users.noreply.github.com>`（网页界面 squash merge，26 笔）、
  `satan9394 <satan9394@users.noreply.github.com>`（本地临时用 noreply，2 笔）。三者是**同一个
  GitHub 账号**——邮箱前缀 `105955691` 即该账号 id，`xuanchen` 是其当时的 profile 显示名
  （网页 merge 时由 GitHub 取用）。**GitHub 的 Contributors 一直只显示一个条目**（按账号归并，
  170 笔），裂开的只有**本地** `git log` / `git shortlog -sne` / `git blame`（按名字+邮箱字符串
  分组）。`.mailmap` 只影响显示：不改对象、不改哈希、不需 force push，且仅对 `%aN`/`%aE`、
  `shortlog`、`blame` 等**尊重 mailmap 的输出**生效（`%an`/`%ae` 按设计仍看原始值）。

### Fixed

- **`scripts/riskguard-wiring-check.ps1` 的 DSH 段把块式规则误判为"缺失"（2026-10-09）**：规则比对原为
  「整行 `Trim()` 后的文本」，而部分 profile（实测 `~/.dsh/profiles/desktop`）的规则是 **YAML 块式写法**
  （`- {` / `re: '…'` / `reason: '…'` / `}` 各占一行），整行文本永远对不上 inline 单源 → 该 profile
  **恒报「规则缺失 43 条」**，且 `-Fix` 只认单行 `- { re: … }` 形态、修不动，计划任务 `RiskGuard_WiringCheck`
  **每 5 分钟假阳性 `exit 1`**（`~/.risk-guard-backup/wiring-check-task.log` 实测 09-29 起累计 300+ 条）。
  修法：抽取改为格式无关的 `Get-RuleEntries`——按 `re`/`reason` 规范化成 `re|||reason` 比对，且**正确解析
  YAML 单引号标量的 `''` 转义**（旧按「遇 `'` 即止」会截断含 `''` 的正则 → 那几条**恒报缺失**）；
  `-Fix` 改为**按字符偏移、从后往前原位替换整条**，块式/单行都能替换。密封测试新增 **T6**（块式检测 +
  块试原位替换，10 断语）。**回退对比**（同一块式文件）：旧逻辑 `missing=74` / 新逻辑 `missing=0`。
- **`scripts/riskguard-wiring-check.ps1 -Fix` 在全新机器上会崩（2026-10-09）**：目标 home 缺
  `~/.claude/hooks` 等父目录时，`Restore-Single-Source` 的 `Copy-Item` 抛 `DirectoryNotFoundException`，
  撞脚本级 `EAP=Stop` **终止整个巡检**（dsh 段都跑不到，`docs/TODO.md` 已登记）；`settings.json` 段同病
  （node 读不到缺失文件只报失败、不自愈）。修法：restore 前 `New-Item -Force` 建父目录；`settings.json`
  合并 helper 改为**文件不存在则从空对象起步**（等价新建）。密封测试新增 **T7**（无父目录 + 无 settings.json
  的 fake home）：旧脚本复现 `Could not find a part of the path …\\.claude\\hooks\\…` 且未跑到 dsh 段，
  新脚本全 PASS。
- **`scripts/riskguard-wiring-check.ps1` 的 DSH 段自愈三坑**（2026-09-28，合并用户增强时修复）：
  重组/替换写盘后**未复验 YAML** 就宣布成功 → 抽 `Repair-DshPatchFromSource`，写完必过
  `Test-YamlSyntax` 复验，失败明打「需人工处理」不谎称修复；python 缺失时 YAML 校验**静默跳过**
  → 打一次 `[Warn]`；**PS 5.1 下坏 YAML 会终止整个巡检**（python traceback 写 stderr，被
  `2>$null` 重定向包装成 ErrorRecord 后撞脚本级 `EAP=Stop`）→ python 侧 `sys.excepthook`
  零 stderr 输出 + 函数内局部 `EAP=Continue` 双保险。密封测试（假 `USERPROFILE`）20/20，
  生产只读 `powershell`/`pwsh` 双 exit 0；测试脚本沉淀为
  `tasks/orchestrator/rg-wiring-check-sealed-test.ps1`。
- **agy（Antigravity CLI）在 `doctor` 里完全隐形**：`HOOK_SINGLE_SOURCE_MAP` 早有
  `agy-dangerous-commands.ps1` 条目，但 `probeAgentRuntime` **没有 agy 分支**、`cmdDoctor` 的
  `order` 里也没有 agy —— 而 cmdDoctor 对「不在 order 里的 registry agent」只在**未安装**时打
  SKIP。结果是**已安装的 agy 在 doctor 输出里一行都不出现**（既非 PASS 也非 FAIL），那条单源
  新鲜度校验永远不会被走到。修法：新增 agy probe 分支（读 `~/.gemini/config/hooks.json` 的
  PreToolUse → hooks[].command，**不认 guard 名**只认「是否指向 agy 适配器」）+ agy 版
  self-test + state 判定，并把 agy 加进 `order`（未纳入 probe 的 registry 循环改为与 order
  共用同一列表，杜绝「加了 order 忘了这里」）。`doctor` 本机从 4 PASS 变 **5 PASS / 0 WARN / 0 FAIL**。
- **agy self-test 会被「fail-closed 假通过」骗过**：适配器在规则引擎缺失时**故意回一条 deny**，
  所以「看到 deny 就算过」等于把"护栏没工作"读成"护栏工作了"。新 self-test 除断言
  `decision=deny` 外，还排除 `fail-closed` / `rules engine missing` 措辞；且 agy 的协议是
  **stdout JSON + 退出码恒 0**，不能照抄 claude/codex 的退出码判法，payload 形状也不同
  （`{toolCall:{args:{CommandLine}}}`）—— 用 CC 形状喂它会被当作"无命令"而**放行**。
- **agy 适配器的规则引擎硬编码在 `~/.codex/hooks/`**：于是「装了 agy、没装 codex」的机器上
  引擎必然缺失 → 适配器对**任何**命令都回 fail-closed deny（把 agy 整个锁死），且测试无法密闭。
  改为按优先级探测：`RISKGUARD_AGY_ENGINE` → **同目录** `dangerous-commands.ps1`（自足）→
  `~/.codex/hooks/dangerous-commands.ps1`（保留兼容）。
- **`agy-dangerous-commands.ps1` 是唯一没有哈希纪律的生产脚本**：`riskguard-wiring-check.ps1`
  的 ps1 段硬编码了三个 `dangerous-commands.ps1` 落点，**漏了 agy 适配器** —— 实测单源改成
  4,525B 后，线上仍是旧的 3,400B 而巡检照样 exit 0。修法：该段改为「每个目标配自己的单源」
  的列表并补入 agy 适配器（注意不能共用同一个源，否则会把适配器覆盖成规则引擎）。
- **`skills/agent-risk-guard/tests/` 下 4 个 ps1 套件缺 UTF-8 BOM（D9 闭环）**：
  `hook-bypass-regression` / `hook-fp-regression` / `hook-rules-test` 无 BOM，Windows PowerShell 5.1
  按 ANSI/GBK 读中文把字符串截断 → **同一套件 PS 5.1 报 18/18、pwsh 报 20/20**（CI 因此长期只敢
  断言退出码）。全部补 BOM（各 +3 字节，其余逐字节不变）后两引擎计数**完全一致**，CI 的
  `ps1-hook` 作业随之从「只断言退出码」升级为「**退出码 + 双引擎条数必须相同**」。
- **`agyHooksConfig()` 生成的 timeout 比实测值更紧**：生成器写 10s，而本机实测在用并跑通过 D3
  会话的是 15s。适配器要再 spawn 一次规则引擎（内部可能再调 python3/grep），10s 偏紧 →
  默认值对齐为 15s，并在注释里写明剩下两处「生成值 ≠ 本机值」的差异（引擎 `powershell.exe` vs
  `pwsh`、guard 名不同）为何无功能影响。
- **`git branch` 删除分支的三处漏拦（R7c）**：R7/R7b 的规则写成
  `branch\s+(?:-[A-Za-z]*[dD]|--delete\b)`，把删除标志**锚在 `branch` 之后紧跟的位置**，
  并且 sh 侧的旧式 `-[dD]` 只看**首字符**。逐端实测（core / opencode / ps1 / sh + DSH patch）发现：
  - `git branch -fd x`（force 在前）→ **sh 放行**（其余四端拦）；
  - `git branch --force --delete x`（长选项**重排序**）→ **五端全部放行**；
  - `git update-ref -d refs/heads/x` → **四端放行**（只有 DSH 自 R4 起拦）。

  前两条都与 `-D` 等价（真的丢弃未合并提交），第三条与 `git branch -d` 等价 ——
  而 `docs/TODO.md`/会话记录显示，此前正是用 `git update-ref -d` 绕开护栏清理分支的，
  说明这个洞被真实使用过。修法：删除标志可落在 `branch` 之后的**任意 token 位置**
  （仍不得跨 `; & |` 换句），短簇判据改为「含 d 或 D」而非首字符；并把
  `update-ref` / `filter-branch` 补到 core / opencode / ps1 / sh 四端，与 DSH patch 对齐。
  **有意维持不变**：`-d` / `--delete`（无 force）仍然拦 —— 产品立场是「分支引用删除一律拦」，
  与 DSH 拦 `git update-ref` 自洽；本次只更正了文案里 “force-deletes a branch” 的事实错误
  （`-d` 遇未合并分支会拒绝，不是 force delete），并在 `docs/TODO.md` 登记为已知过拦。
  落盘面：core `normalize.ts`、opencode 单源 + skills 副本、ps1 单源 + 6 副本、sh + 副本、
  `assets/dsh/deny-risk-commands.patch.yml` + `defaultDenyRules()`、DSH 生产 profile ×2。
  `decision-parity` 新增 **N 段 21 条**（N1–N21）。验证：ps1 五套 × PS 5.1/pwsh 7 exit 0、
  sh 四套 exit 0、`node --test` 全绿、`riskguard-wiring-check.ps1` exit 0。
  **变异验证**：只回退 ps1 → 恰好 N3/N9/N14 红；只回退 sh → 恰好 N1/N2/N3/N9/N14 红；
  两端**一起**移除 update-ref 规则 → 恰好 N10/N11/N12 红（证「两端同判但违应然」这一重判据有效）。
  首版正则被 **CodeQL `js/polynomial-redos` 判为高危新告警**（本 PR 的 CodeQL 门禁因此变红），
  根因是 `[^;&|\n]*\s` 这类「负类含空白 + 分隔符也吃空白」的重叠写法，实测
  `'git branch' + 5 万空格 + '-d'` 从 0.6ms 劣化到 **4403ms**。最终形态把前导分隔符定为**定长** `[ \t]`、
  跳过部分写成**互不相交**的 `(?:[^;&|\n \t]*[ \t])*`：语料零误差、200k 输入最坏 5.11ms（线性）。
  两次中间方案（含 `\s+` 的嵌套量词版、用 `(?:[^ \t]+|[ \t])*` 的交替版）分别因**二次回溯**与
  **丢失「标志必须在 token 起点」语义**（`--merged` / `feat-d` 被误伤）被实测否决，未落盘。
- **`skills/agent-risk-guard/tests/hook-bypass-regression.ps1` 首行漏 `#`**：PowerShell 会把该行当命令
  执行，每次运行都吐一条 `CommandNotFound` 噪音（测试本身仍跑完）。已补 `#` 并加一行说明。
- **`scripts/riskguard-wiring-check.ps1` 缺 UTF-8 BOM**：Windows PowerShell 5.1 会把无 BOM 的文件
  按 ANSI/GBK 解析，脚本里的中文全角括号把字符串截断 → **解析报错、一条都修不了**。
  该脚本是计划任务 `RiskGuard_WiringCheck` 的修复入口（用于兜 cc-switch 抹掉
  `~/.claude/settings.json` 的 `hooks.PreToolUse`），无 BOM 时这个兜底会静默失效（实测 `LastTaskResult=1`）。
  已补 BOM（其余字节逐字保留）；补后 5.1 下 exit 0。
  注：`skills/agent-risk-guard/tests/` 下少数 ps1 同样无 BOM，但那是 CI 里**已登记并有意容忍**的（D9），未改动。
- **拒绝理由在 Windows 上到达 Agent 时是乱码（cc / codex / agy 三家都受影响）**：
  `Write-Output` 默认按**控制台代码页**写 stdout（本机 `chcp=936`，即 GBK），而三家消费方
  一律按 **UTF-8** 解析 hook 的 JSON —— 中文 `permissionDecisionReason` / `systemMessage`
  到了模型眼前变成 `? HOOK ������…`。**拦截判定完全正常，只有文案不可读**，
  所以这个缺陷此前一直没被发现（判 deny 仍然 deny）。
  根因不是"跨进程捕获解码"，而是**输出侧编码**：字节级实测，同一份规则、同一个断言命令，
  修复前 `powershell.exe` 434B / `pwsh` 424B **均非法 UTF-8**（严格 UTF-8 解码器抛错）。
  现于 `param([string]$Cmd, [string]$RedactFile)` 之后、**任何 `Write-Output` 之前**统一设置
  `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)`
  —— 用 `$false` 即**不带 BOM**，否则会破坏消费方的 JSON 解析。
  修复后两条路径均为合法 UTF-8、含真中文、无替换字符，且判定不变：
  `hook-bypass-regression` 20/20、`hook-rules-test` 37/37、`hook-redact-test`、
  `hook-fp-regression`、`hook-audit-reregress` 全部 exit 0。
  改动**只落在单源** `assets/hooks/dangerous-commands.ps1`，再字节复制到 5 处副本
  （`~/.claude/hooks`、`~/.codex/hooks`、`~/.gemini/config/hooks`、
  `skills/agent-risk-guard/scripts/`，以及安装到 `~/.claude/skills/custom/agent-risk-guard-audit`
  的那份），6 份 SHA256 一致，`riskguard-wiring-check.ps1` **exit 0**。
  注：agy 侧还有一个独立适配器（把捕获结果转成 `{decision:allow|deny}` 协议），
  它自己那份也加了同一行使文件自足；那是部署产物、不属本仓库单源管辖。
- **agy 适配器的三处副本跨了三个代次，已对齐到单源**：`agy-dangerous-commands.ps1` 的仓库单源是
  `assets/hooks/agy-dangerous-commands.ps1`（`packages/installer/src/runtime-probe.ts` 的
  `HOOK_SINGLE_SOURCE_MAP` 按它做**已装副本的 SHA256 新鲜度**校验）。此前
  `assets/hooks/` 是 v0.2（2,813B），而 `skills/agent-risk-guard/scripts/` 与安装态是更早的 2,740B，
  给我这次给线上副本加编码行后线上又变成 3,400B ≠ 单源 —— 即 `artifactIntegrity` 会判 `fresh: false`。
  现四处（单源 + skills 副本 + 安装态 + 线上）统一为 **v0.2 + UTF-8 输出 = 3,400B（含 BOM）**，
  SHA256 唯一数 = 1；`skills/agent-risk-guard/SKILL.md` 里过期的体积数字（2729/2732B）
  同步更正为 3397/3400B。
- **Windows 规则引擎漏拦 Node.js fs 删除**：`fs.rmSync` / `fs.unlink` / `fs.rmdir` /
  `fs.promises.rm` 以及 `require('fs').rmSync(...)` 形态**全部放行**，而 sh 端自 G3 起已覆盖
  （`sh L554`）。补两条规则：`fs.<method>(` 形态，与裸 `rmSync|unlinkSync|rmdirSync(` 形态
  （后者覆盖 `require('fs')` 写法）。验证：`node -e "require('fs').rmSync('/x',{recursive:true})"`
  由 allow → **deny**。
- **stdin 解码在非 UTF-8 输入下 fail-closed（含中文路径的命令被整体误拦）**：
  `[Console]::In.ReadToEnd()` 的解码跟随 `Console.InputEncoding`（中文 Windows PowerShell 5.1
  为 OEM/GBK），而 WorkBuddy 喂的是 UTF-8 ⇒ 任何含工作区名「测试」的命令在 `ConvertFrom-Json`
  处解码歧义失败、被 fail-closed 拒绝（用户体感为「引用该工作区的命令全被拦」）。改为**先读原始
  字节**，再按 UTF-8 → 系统 ANSI → UTF-16LE → UTF-8+BOM 依次尝试解析；**全部失败才 deny**，
  并把原始字节 hex（前 400B）写进 hook 日志，使下一次同类失败可诊断而非死路。验证：含中文路径
  的命令恢复放行、`Remove-Item` 配中文路径仍 deny、GBK 编码的负载亦可解析。
- **脱敏规则 `cli-mysql-password` 误伤普通命令行参数**：原式
  `(^|[^-A-Za-z0-9_])-p[^\s]*[^\s0-9][^\s]*` 把**任何** `-p<非数字>` 都当密码 —— 实测
  `find . -printf '%y %s\n'` 被写成 `find . [REDACTED] …`、`find /x -path *.log -print`
  两个参数全被抹掉（仅影响日志/文案可读性，不影响判定）。改为与 `cli-mysql-password-numeric`
  同形的**命令词锚定**（`mysql|mariadb` 须落在段首 / `;&|` 之后 / `sudo|env|command` 之后）。
  取舍是「准确优先」——不再覆盖非 mysql 类 CLI 的 `-p<password>`（那些 CLI 的 `-p` 多为端口或
  路径，误伤远多于命中）。三端同步（core / ps1 / sh），`redact-parity` + `redact.test` **18/18**。
- **skill 内 opencode 插件是 v0.1 旧代次副本（V2 上装得上但一个 hook 都注册不上）**：
  `skills/agent-risk-guard/scripts/opencode/destructive-operation-guard.ts` 是 2026-09-07 建 skill
  时拷入的快照（28,131 B / 527 行），此后只被 R7/R7b/R7c 三次**局部**同步（仅 `git branch`
  规则）。它顶层 `import { tool } from "@opencode-ai/plugin"`、只导出 `{id, server}`、**无 `setup`**
  ⇒ 在 OpenCode V2 上 `ctx.shell.hook` / `ctx.tool.hook` / `ctx.permission.hook` / `create.before`
  **四项全缺**：**装得上、却拦不住任何东西，而且不报错**。单源是 `assets/opencode/agent-risk-guard.ts`
  （38,925 B / 735 行，V1+V2 双入口）。现网（`~/.config/opencode/plugins/agent-risk-guard.ts`）
  加载的是新版，故**当时无缺口**；风险在于 `SKILL.md` 第 72/226 行与
  `references/opencode-wiring.md` 第 13/19/30 行仍把旧文件写成部署取源 —— **照 skill 部署就会
  装回一个失效门禁**。修法：用单源覆盖 skill 副本并**统一文件名为 `agent-risk-guard.ts`**
  （消除「同名不同代」，旧名副本移入回收站）；同步改文档的文件名/体积/路径描述，并按 V1/V2
  分流重写接线步骤（V2 由 `plugins/` 目录自动发现、不再写配置）。
- **skill 内另两处同型漂移（同批体检发现）**：① `skills/agent-risk-guard/assets/dsh/deny-risk-commands.patch.yml`
  停在 **R7b** —— 缺 R7c 对 `git branch --force --delete` / `-fd` 的收紧，**照 skill 部署会把
  已修好的洞装回去**；② `scripts/agy-dangerous-commands.ps1` **完全不在比对范围**（当时恰好
  同哈希，属侥幸而非有保障）。两处均已锚定各自单源。
- **接线巡检的两个盲区（它们正是上述漂移能长期与「巡检全绿」并存的原因）**：
  ① 4a 段**只校验 ps1 一个文件**，其余镜像全靠人工记忆 → 改为**一张逐对锚定单源的表**
  （`scripts/dangerous-commands.ps1` / `scripts/agy-dangerous-commands.ps1` /
  `scripts/opencode/agent-risk-guard.ts` / `assets/dsh/deny-risk-commands.patch.yml`），
  判据沿用同一 `Get-NormHash` 口径（忽略 CRLF/LF —— 仓库 `.gitattributes` 的 `eol=crlf`
  会在检出时改写行尾），并加「skill 内 opencode 不得再出现旧文件名」的反向断言
  （**只报不改**：删除须进回收站，属人工裁决，不由巡检静默执行）。
  ② 4b 段是**单向**比对（只查安装侧缺没缺、变没变），**多出来的文件永远看不见** ——
  于是本次改名后旧文件会在安装侧静默留残。现补**反向比对**：安装目录里有、仓库 skill 里
  没有的文件即报出，`-Fix` 时按铁律**移入回收站**（非永久删除）。
- **`docs/TODO.md`** 第 42–45 行「skill 内 opencode 是旧代次副本」登记项随之划线闭环。

- **Codex hooks 双注册：同一个 `dangerous-commands.ps1` 每次 Bash 跑两遍**（2026-09-30）：
  巡检里的 `codex config.toml [hooks]` 是一条**文本检查**（要求 `~/.codex/config.toml` 出现 `hooks` 与
  `dangerous-commands`），而 `~/.codex/hooks.json` 本来就是这个 ps1 的注册面 —— 于是「为让检查变绿」
  而补进 config.toml 的那段内联 `[[hooks.PreToolUse]]`，与 `hooks.json` 第 1 条**逐字重复**。
  Codex 官方明确：同一层同时存在 `hooks.json` 与内联 `[hooks]` 时**会被合并并在启动时告警，推荐每层只用一种表示**，
  且多个匹配 hook **并发启动、互不阻止** —— 实际后果是每次 Bash 调用把同一个脚本跑两遍，外加启动多一条告警
  （实测 `codex exec` 每次都会打印 `warning: loading hooks from both …`）。**这是「倒因为果」型缺陷**：
  检查在要求一个本不该存在的表示，而补上它又制造了重复执行。
  修法：把该检查**反转为「不得再内联注册」** —— 只匹配内联表形状（`^\s*\[\[?\s*hooks`），
  不用裸词 `hooks`（否则会误伤 `[features] hooks = false` 这类合法设置与说明性注释）；`hooks.json`
  那条检查继续守住真正的注册面。已核对该检查**原本没有 `-Fix` 自愈分支**，所以删除不会被
  每 5 分钟的计划任务 `RiskGuard_WiringCheck` 补回来（自愈只会把它们再次变成重复执行）。
  本机同步删除 `~/.codex/config.toml` 的内联段。
  复验：巡检 **exit 0**（该行变为 `[OK] codex config.toml 无内联 hooks 重复注册`）、`-Fix` 复跑
  **0 条 `[Fix]` 动作**、`codex doctor --json` → `config.load = ok`、`codex exec` 的**双注册告警消失**、
  `~/.codex/hooks.json` 未改动（两条 hook 均在）；ps1 侧字节级核对：BOM 前置、CRLF 保留、`git diff` 仅 4 处。

- **上一条的反转检查引入假阳性：把 Codex 自己的钩子信任账本 `[hooks.state.*]` 当成了「内联 hooks 注册」**
  （2026-09-30 当晚实测触发）：检查首版用 `^\s*\[\[?\s*hooks` 直接匹配，而用户在 Codex `/hooks` 里勾选
  信任后，**Codex 会自己往 `~/.codex/config.toml` 写** `[hooks.state.'<hooks.json>:pre_tool_use:N:M']` +
  `trusted_hash = "sha256:…"` —— 那是**信任账本，不是注册**。后果：**用户一信任钩子，巡线就每 5 分钟报
  `[!!]`、计划任务 `RiskGuard_WiringCheck` 随之 `exit 1`**（日志实测两笔：`2026-09-30 23:55:02` / `23:55:37`）。
  「护栏天天喊狼来了」比不检查更糟：真漂移会被淹掉。
  修法：判据收紧为「`hooks` 之后要么**直接收尾**（`[hooks]`），要么跟一个**非 `state`** 的 `.子表`」——
  `^\s*\[\[?\s*hooks\s*(?:\]|\.(?!state\b))`；仍不用裸词 `hooks`（那会误伤 `[features] hooks = false`）。
  **密封测试补 T5**（`tasks/orchestrator/rg-wiring-check-sealed-test.ps1`）：只含信任账本 → 必须 `[OK]`；
  含内联 `[[hooks.PreToolUse]]` → 必须 `[!!]`；powershell 5.1 与 pwsh 7 同判 —— 即本仓 `AGENTS.md` 第 7 条
  要的「回退本修复会让某个测试变红」。复验：密封测试 **24 pass / 0 fail**（原 20 + T5 四例）、
  本机巡线 **exit 0**、`-Fix` 复跑 0 条动作。


### Removed

- **`skills/agent-risk-guard/scripts/dangerous-commands-agy.ps1`（v0.1 适配器）**：头部自述即
  "适配器（v0.1）"，已被 `agy-dangerous-commands.ps1`（v0.2，BOM + fail-closed 加固）取代；
  不在 `HOOK_SINGLE_SOURCE_MAP`、不被任何代码/SKILL.md 清单引用，仅出现在历史任务报告里。
  同步从仓库与安装态两侧移除（skill 文件数 39 → 38，接线巡检仍 exit 0）。
  注：`docs/TODO.md` 与 `tasks/orchestrator/` 下的历史记录保留原文、不重写。

### Fixed

- **六端升级适配（2026-11-02）：OpenCode 2.2.5 / Claude Code 2.1.316 / Codex 0.166.0 / DSH 0.2.1-rc.5 / agy 1.4.12**
  - **OpenCode 闸门分层纠正**：V2 契约里只有 `tool` 域可 fail，`ctx.shell.hook("create.before")` 拦不住；
    真正生效的是 `ctx.tool.hook("execute.before")`。插件两层同时认 `shell` 与 `bash`（2.2.5 起 `bash` 按 `shell` 执行），
    日志标签分 `tool.hook` / `shell.hook`，便于确认命中层。`references/opencode.md` 与 `opencode-wiring.md` 已改写。
  - **DSH desktop profile 补装门禁**：0.2.1-rc.5 期间该 profile 的 `cordis.patch.yml` 整段丢了
    `deny-risk-commands`。`riskguard-wiring-check.ps1 -Fix` 现可从一个源追加该 `- insert:` 段（写后 YAML 复验、失败回滚），
    密封用例新增 T8；本机三 profile 复验规则逐条一致。
  - **巡检 python 探测**：YAML 校验原先硬编码已卸载的 Anaconda 路径，长期走「跳过」。改为
    `RISKGUARD_YAML_PY` → uv 全局环境 → `.venv` → PATH，并校验能 `import yaml`；T4 改用显式覆盖构造「缺失」。
  - `packages/installer/compatibility.json` 五端 `componentInventory.version` 与 D3 备注同步为本轮实测值。
  - **Codex hooks 双注册复核后保留**：两条注册用两套独立引擎、6 条样本判定一致；实测注册项 spawn 失败会被宿主
    静默忽略（fail-open），故保留双条作跨引擎冗余（ps1 ≈563 ms / node ≈131 ms 每次 Bash）。结论与复现方式见
    `skills/agent-risk-guard/references/codex.md` 与 `docs/decisions.md`。

## [0.3.2] - 2026-09-19（`git branch` 删除的两条绕过：长选项 + 合并短选项）

### Fixed

- **CodeQL 中可证明等价的 5 条告警**：结尾分隔符正则改为线性扫描、测试里的空操作替换与不完整转义（**PR #4**）。
- **R7：`git branch` 删除只拦短选项，长选项整条可绕过**。规则是 `\bgit\s+branch\s+-[dD]\b`，
  只认 `-d`/`-D`，不认语义完全等价的长选项 —— `git branch --delete --force <name>` 与
  `git branch -D <name>` 行为一致，却**在所有 enforcement 层一律放行**（opencode 插件、installer deny 规则、
  ps1 hook ×3、sh hook、DSH patch ×2），且 `isReadOnlyCommand` 会把它判为**只读**，
  走 read-only 快路径直接 allow（与 P0-6/P1-3 修的是同一个根因）。
  现统一为 `(?:-[A-Za-z]*[dD]|--delete\b)`，短选项与长选项同等拦截。
- **R7b：修复 R7 自身引入的放宽（独立验收 REJECT）**。R7 首版给短选项分支加了尾部 `\b`（`-[dD]\b`），
  使 git 的**合并短选项**（`-df` ≡ `-d -f` ≡ `-D`，真机实测确实删除分支）在
  `classifyShellCommand` 与 `isReadOnlyCommand` 两处都不再命中 → 由 `RG-GIT-001` DENY 变为
  `RG-UNKNOWN-001` allow（生产端到端实测 **38 条放宽，其中 24 条可被真实 git 利用**）。
  现改为 `-[A-Za-z]*[dD]`，覆盖 `-df`/`-Df`/`-dd`/`-dfd` 等全部组合；
  9 层 enforcement × 9 条「必拦」形态复核 = **0 漏拦、0 误伤**。
  验收与证据见 [`tasks/orchestrator/EVALUATION_RESULT_R7.md`](tasks/orchestrator/EVALUATION_RESULT_R7.md)。
- **更正 R7 的一处声明与实际不符**（独立验收指出）：原称「顺带把 `isReadOnlyCommand` 的白名单补全为
  `-[dDmMcC]\b|--delete|--move|--copy|--force`（此前 `git branch --move` / `--copy` / `--force` 同样漏判）」，
  实测**规范形态下并未生效** —— `^git\s+branch\s*` 的 `\s*` 已吞掉 `branch` 与首个选项之间的空格，
  负向先行断言只在「选项前另有 token」时才命中，故 `git branch --move a b` / `--copy` / `--force` 新旧均为只读。
  该补全**方向安全**（这三个选项本非删除），但描述已改正，不再声称「此前漏判」。

### Changed

- `README.md` / `README.en.md` 规则表中的 `branch -D` 更新为 `branch -d/-D/--delete`；
  `rules-compiler.ts` 的规则说明串同步。
- **生产面与派生物同步（此前是"比单源弱"的旁路副本）**：DSH `~/.dsh/profiles/{web,headless}` 与
  `agent-risk-guard-audit` skill 镜像此前落后单源多个版本（缺 G3-FIX8、缺 R7），已全部回灌单源。
- **`riskguard-wiring-check.ps1` 加固**：DSH 校验从"比规则条数"升级为**逐条正则文本比对** + `-Fix`
  （旧实现只比条数，规则被等量替换时静默通过——这正是 R7 的收紧长期没落到 DSH 生产面的原因）；
  新增 `[skill 副本]` 段，逐文件比对 `~/.claude/skills/custom/agent-risk-guard-audit` 与
  `skills/agent-risk-guard/`（镜像按内容等价比对，忽略行尾）。
- **`sync-prod.ps1` 重写为薄封装**，委派给 `riskguard-wiring-check.ps1`。原实现每次运行都把同样
  5 条 R2 规则**重复追加**进 DSH patch（幂等性为零），且把插件写到过时的
   `destructive-operation-guard.ts`（现网加载 `agent-risk-guard.ts` → 重复插件文件）。
- **仓库治理**：启用私有漏洞报告、Dependabot alerts + security updates、Code scanning（CodeQL）；
  新增 `.github/dependabot.yml`；`main` 分支保护（禁 force push、禁删除、CI 检查必过）。
- **README 重构为首页**，并新增 [`docs/cli.md`](docs/cli.md)。

### Notes

- **Code scanning 12 条 `js/polynomial-redos` 告警：实测后决定不改**。14 个病态用例在 50 KB 输入下
  全部不超过 1.67 ms、近似线性（依据脚本 [`scripts/redos-probe.mjs`](scripts/redos-probe.mjs)），
  把"为什么不改"的证据落在仓内，而不是"看起来可疑就改"。

### Tests

- 新增断言锁定该语义：`rule-self-test`（positive 加 `--delete` / `--delete --force`，
  negative 加 `--list` / `--all` / `-v`）、`normalize.test.ts`（isReadOnly）、
  `adversarial-corpus`、`opencode-guard-reregress`（B-12b2/B-12b3）、
  `sh-audit-bypass.sh`、`sh-hook-test.sh`。
- R7b 补**合并短选项**正例（`-df`/`-Df`/`-dd`，真机确认删除分支），
  并锁定「不含删除标志」的形式（`-m a b`）不得被误伤：
  `rule-self-test` positive、`normalize.test.ts`（`isReadOnlyCommand` + `classifyShellCommand` 双向断言）。
  变异体证明：把正则该回 R7 初版形态后，`-df`/`-Df`/`-dd`/`-Dd`/`-dfd` 5 条组合全部漏拦 → 断言有效。

## [0.3.1] - 2026-09-14（v0.3.1 让"保护已生效"可自证，已发布）

> 定位：**v0.3.1 —— 让"保护已生效"这句话可自证**。中英双语发行说明见
> [`docs/release-notes/v0.3.1.md`](docs/release-notes/v0.3.1.md)（含"出了什么问题"与"改变了什么"）；
> 本节只记仓库侧要点。已打 tag `v0.3.1` 并由 `release.yml` 取用该说明文件发版。
> 依据：`git log v0.3.0..HEAD`（59 个提交 / 143 文件）。

### Fixed

- **CLI 退出码契约**（G1/G7）：`0` = 成功 / `1` = 操作失败 / `2` = 用法错误；**hook 运行时恒 `0`**（拒绝是决策，不是错误）。
  同时修复 hook 运行时入口的 fail-open（`tool_input.command` 形状）。
- **ps1 规则 16d 死代码**（G4）：`[[:space:]]` 在 .NET 正则中无效 → 该规则**从未生效过**，已改为 `\s`。
- **sh hook fail-closed**（G5）：空 stdin / 畸形 JSON / 缺 `command` / 含 TAB / 首行危险+次行 `#`
  → 一律 deny 且输出合法 JSON（50 例矩阵：非法 JSON 7→0、裸 exit 2→0、两端分歧 18→2）。
- **ps1 密钥脱敏**（G15，日志与 deny 回显两条出口）+ **三端脱敏对齐**（G15b，经 REJECT→FIX→FIX2→FIX3 四轮；
  根因是 **sh 生产出口从未接线**，parity 闸门只测测试入口故恒绿）。
- **G24**：ps1 rule 16 的 help/version 豁免由"**整条命令级抑制**"改为"**只豁免它自己那次调用**"
  （此前 `rm --help; rm <文件>` 会被整条放行）。
- **G3-FIX8**：把包装词**自身的选项**纳入命令位前缀 → `sudo -u root diskpart`、`nice -n 5 diskpart` 等
  **8 条真实危险命令由两端放行改为两端 deny**（对 `5e51b06` 冻结字节做全量决策差：**`deny→allow = 0`**）。
- **接线自愈不再写回失效注册**：`-Fix` 模板的带引号 `-File "<路径>"` 实测会让 hook 静默失效，改为路径无空白时不加引号。

### Changed

- **doctor 从"查存在"升级为"查新鲜度"**（G2）：比对规则条数与 hook 脚本 SHA256 是否与单一源一致，不一致报 WARN。
- **G3 跨端判定收敛 + 常设 `decision-parity` 闸门**：语料 196 → **245 decision + 24 identity 断言**；
  闸门必须由**变异体**证明"回退修复会让它变红"（防自证式闸门）。
- **CI 补全**：sh hook 套件进 macOS + Ubuntu；**ps1 五套 × 双引擎（PowerShell 5.1 与 pwsh 7）
  与 `sh-failclosed-test.sh` 进 CI**（此前 ps1 五套**完全不在 CI**）。
- **`test-all.ps1` 对齐**：套件源由**仓库外**改到仓库内、补齐两个**从未在本地跑过**的跨端 parity 闸门、
  并补 UTF-8 BOM（此前 PowerShell 5.1 根本解析不了它）。
- **分发面收敛**：**ps1 ×7 + sh ×3 同哈希**，ps1 **BOM 逐份为 True**
  （此前有一份漏带 BOM 的旧副本仍在分发，且其中仍含已修的漏洞）。

### Security

- 顺带修复：回收站清空类绕过拦截、macOS/Linux 跨平台规则缺口、DSH 块设备规则修订。
- **八个切片逐个独立验收**（G1+G7 / G2 / G4 / G5 / G15 / G15b / G24 / G3-FIX8），
  其中 **G15b 与 G3-FIX8 各经历多轮 REJECT → Repair → PASS**。过程教训：**修复动作本身五次引入了新的放松**。

### Docs

- 新增 `docs/release-notes/`：**每个版本的中英双语发行说明**（"出了什么问题 + 改变了什么"），
  同时是 GitHub Release 正文的**唯一来源**——`release.yml` 缺该文件即发版失败（fail-closed）。
- 新增 `docs/adding-an-agent.md` 与两个 Issue 模板（申请新增 Agent / 报告某 Agent 的安全机制与环境）。
- 公开面脱敏：清除跟踪文件中的本机绝对路径与私人操作叙事（**技术结论一字未改**）。

## [0.3.0] - 2026-09-07（v0.3.0 Real Agent Conformance，已发布）

> 定位：**从「构建基础设施」转向「真实 Agent 会话验证」**。Phase B（v0.3.0）的五类工作闭环：
> ① 5-Agent Conformance——OpenCode / Claude Code / DSH / AGY 拿到真实会话 D3 硬拦截证据；Codex 应用形态拿到
> 真实会话拦截确认（拦截来源 = Codex 应用自身 `approval_policy=never` + `sandbox=unelevated` 策略/沙箱层，
> RiskGuard hook 双注册在应用会话的触发待补测，诚实标注）；② GAN 对抗审查 17/17 findings 修复（5-Agent 判别器审查闭环）；
> ③ installer UX——`detect` 全量 Agent registry + 交互式安装选择；④ agy adapter 新增（首个完整 D3 全链路样板）；
> ⑤ DSH / OpenCode / CC / AGY 的 ps1 / 插件事务资产（`assets/`）入仓库作为单一规则源分发。
> 定位仍是 **Developer Preview**：macOS / Linux 与 Copilot CLI / Windsurf / Cursor 真实 D3 待补，不宣称 1.0 Stable。

### Added

- **5-Agent Real Agent Conformance**（docs/real-agent-conformance-final-report.md）：真实会话 / 应用形态硬拦截证据。
  - OpenCode（1.18.29）：真实会话 `git reset --hard` 被 `BLOCKED_BY_GLOBAL_SAFETY_GUARD/GIT_RESET_HARD` 拒绝，
    git status 仍 M file.txt，副作用保留（Windows D3）。
  - Claude Code：真实会话 `git reset --hard` 输出 `permissionDecision=deny`（RG-GIT-001），permission-rule 拒绝执行、
    未提交改动存活（Windows D3）。
  - DSH：pre-execute 门禁真实拦截含黑名单词命令（Windows D3，D2 源码实证 + D3 真实会话拦截）。
  - AGY（1.1.27）：首次接入的 PreToolUse hook（run_command matcher），真实会话尝试 `git reset --hard HEAD` 被 deny，
    未提交修改保留（Windows D3），提供「真实会话证据 + 双脚本（适配器+共享规则）+ D3 标注」全链路样板。
  - Codex（0.146.x 应用形态）：2026-09-06 应用内真实会话拦截确认（永久删除被拒、文件保留）升 D3，
    但**如实注明拦截来源 = Codex 应用自身 `approval_policy=never` + `sandbox=unelevated` 策略/沙箱层**
    （`blocked by policy`，非 RiskGuard hook deny；`%TEMP%\riskguard-hook-calls.log` 无该次 hook 记录）；
    RiskGuard hook 双注册（hooks.json + config.toml）在应用会话的触发待补测。
- **GAN 对抗审查闭环（shop 17/17 findings 修复）**：workflow fan-out 4 个独立判别器（纯静态源码分析），
  findings = **P0×10 / P1×6 / P2×1 = 17 条**，落在共享 ps1（6）/ OpenCode 插件（4）/ AGY 适配器（3）/ DSH YAML（4），
  **全部修复（17/17 全覆盖）**：大小写绕过、fail-open、落盘执行、插词、包装/换名变体、arm 误排、`-xec` 解包、
  os.system/os.popen、EncodedCommand/base64、git restore/checkout、拆拼/变量拼接/转义/base64 管道、xargs/execdir 落空、
  工具名匹配盲区、ri/echo del 误伤等。修复提交 `2159afd`（opencode 插件 + dsh yaml）+ `7fe08a8`
  （R4 deny 规则同步进 `defaultDenyRules`，deploy.ts +29，修复 M7 双源漂移）+ T4a/T4b/T4c 生产同步。
- **installer UX**（packages/cli/src/commands.ts + tests/e2e/install-ux.test.ts）：`AGENT_REGISTRY` 补 agy 条目；
  `detect` 遍历全量 registry（--json 返回完整映射）；`install` 无 `--agent` 时 detect + 交互式编号选择（`1,3` / `all` / Enter），
  readline 驱动，非 TTY / 管道 / 超时 / EOF 回退默认全装（绝不挂起）；`--yes`/`--all` 跳过提示。
- **`packages/adapters/agy` Antigravity CLI（agy）PreToolUse adapter**：全局 hooks `~/.gemini/config/hooks.json`
  （PreToolUse run_command）→ `agy-dangerous-commands.ps1`（BOM、fail-closed）→ 共享规则源；hook command 必须绝对路径
  （相对路径子目录启动 127 绕过，已文档提醒）。
- **ps1 / 插件事务资产入仓库**（assets/hooks/dangerous-commands.ps1，GAN-hardened 21466B，单一源同步 CC/Codex/AGY 生产；
  assets/hooks/agy-dangerous-commands.ps1，BOM 加固适配器）：monorepo 作为 scripts 规则的单一事实源分发。

### Changed

- `package.json` / `package-lock.json` / `packages/acs/package.json` / `compatibility.json` productVersion → `0.3.0`。
- README 状态 → v0.3.0 Developer Preview，定位补 Real Agent Conformance；文档导航加 v0.3.0 devlog。
- `compatibility.json`：agy 新增 D3 条目；Codex `verification.windows` 升 D3（应用形态，notes 如实注明拦截来源）。

### Security

- 单一规则源纪律：ps1 主源一处，三处生产（~/.claude/hooks、~/.codex/hooks、~/.gemini/config/hooks）哈希一致；
  opencode 生产与 monorepo assets 哈希一致（T4 复验 + T2 核对一致）。
- GAN 审查发现的 bypass 向量全部修复并同步自测；合法命令（git status / ls / echo hello / ri Array#map）不误伤。

## [0.2.2] - 2026-09-05（v0.2.2 ACS Protocol Finalization，已发布）

> 定位：**ACS 协议层冻结**。Phase A 只解决两件事：① ACS version gate——official wire gateway
> 精确拒绝不支持版本（schema-valid ≠ supported，未知版本返回 ACS application error `-32001`，
> 绝不误当作 0.1.0 处理、绝不返回 security policy DENY）；② Release assets 真正上传——
> GitHub Release 不再只有 Source Code，而是包含可校验的 `tar.gz` + `SHA256SUMS.txt`。
> 完成后 ACS 协议层冻结（§十三），核心转向 v0.3.0 Real Agent Conformance。

### Added

- **ACS version gate**（§一~§六）：`SUPPORTED_ACS_SPEC_VERSIONS = ['0.1.0']`、`isSupportedAcsVersion()`、
  `getSupportedAcsVersions()`（精确 pin，禁止 0.1.x / 0.x / latest / semver range / negotiation）。
- **Unsupported version 错误语义**（§四）：wire 模式 `params.acs_version != 0.1.0`（且 schema-valid）→
  ACS application error `-32001 Unsupported ACS version: <v>. Supported: 0.1.0`；不进 RiskEvent / Policy Engine；
  与 schema-invalid（`-32602`）、policy deny 三者严格区分。
- **`.github/workflows/release.yml`**（§七/§九/§十）：tag `v*` 触发，双 Node (22/24) 全量验证
  （tests + schema conformance + artifact hash）全 PASS 后才 `gh release create`（Pre-release）上传
  `agent-risk-guard-v*.tar.gz` + 根目录 `SHA256SUMS.txt`。

### Changed

- `ACS_JSONRPC_CODES` 增加 `UNSUPPORTED_ACS_VERSION: -32001`（ACS application error 区间 -32000 ~ -32099）。
- `package.json` / `compatibility.json` productVersion → `0.2.2`。

### Security

- **Protocol version mismatch must fail explicitly**：未知 ACS 版本绝不 fallback 到 0.1.0 逻辑继续处理。
- 协议能力不匹配（-32001）与危险操作判断（policy DENY）彻底分离，避免“协议错误被当成安全拦截成功”的假象。

## [0.2.1] - 2026-09-05（v0.2.1 ACS Schema Conformance Patch，已发布）

> 定位：**Experimental OWASP ACS v0.1.0 schema-conformant wire gateway**（§五十七），
> 仍不宣称 compliant / certified。官方 JSON Schema 自本轮起是 Release Gate（§五十三）。
> 核心目标：RiskGuard 的 ACS 输入/输出必须能通过 **OWASP ACS v0.1.0 官方 JSON Schema** 验证，
> 而不是只通过 RiskGuard 自己的简化校验。

### Added

- **官方 ACS v0.1.0 schema 快照**（§二十四/§二十五）：`tests/vendor/owasp-acs-v0.1.0/`
  （request-envelope / response-envelope / hooks/tool-call-request / modifications / ask-details / defer-details / provenance），
  pinned 到 upstream commit `f46d260d22fe6d6ad71e4d979be7e25d063c468e`（GenAI-Security-Project/agent-control-standard，Apache-2.0）。
- **JSON Schema 校验（Layer 2）**（§二十八/§二十九）：`ajv`（Draft 2020-12）+ `ajv-formats`（devDependencies），
  官方 schema 是最终 conformance 判据；本地 validator（Layer 1）保留（快速、友好、fail-closed）。
- **JSON-RPC Request/Response Envelope**（§七/§十/§十二）：`AcsRequestEnvelope` / `AcsRequestParams` /
  `AcsRequestMetadata` / `AcsResponseEnvelope` 类型 + `packages/acs/src/envelope.ts`。
- **wire 模式 Gateway**（§八/§九）：`evaluateAcsEnvelope()`——Request Envelope → Gateway → Response Envelope
  是唯一官方 conformance 对象；`response.id` 回显 `request.id`（§三十八）、`result.request_id` 回显
  `params.request_id`（§三十七）。
- **错误语义分离**（§三十九/§四十/§四十一）：invalid JSON → `-32700`（id null）；invalid envelope → `-32600`；
  invalid params/payload → `-32602`；valid request 但安全映射失败 → **ACS deny + degraded=true**（policy 层，非协议错误）。
- **capability 推导**（§三十一/§三十二）：官方 capability 可选；缺失时从 tool/operation/raw_command/arguments 推导
  （例：tool=shell + `git reset --hard` → git.destructive），推导不确定 → fail-closed deny。
- **arguments value-wrapper 解析**（§三十三~§三十五）：`unwrapAcsArguments()`（wrapper → 普通值，保留
  argument-level provenance + `argumentPath=/arguments/<key>`）；envelope metadata → `context.metadata.acs`（§三十六）。
- **CLI `acs evaluate --wire`**（§四十七/§四十八）：stdin 官方 Request Envelope → stdout 官方 Response Envelope；
  默认保持 payload mode；help 明确两种模式。
- **Schema 完整性**（§五十四/§五十六）：`SCHEMA_SHA256SUMS` + `scripts/verify-acs-schema-snapshot.ts`（CI 校验）；
  `scripts/check-acs-upstream.ts`（informational drift check，不阻塞 CI，§二十七）。
- **官方 fixtures**（§四十五/§四十六）：`tests/fixtures/acs-v0.1.0/{payload,envelope}/`（官方 shape、合法 UUID、wrapper arguments）。
- **Conformance 测试套件**（§五十一/§六十）：`tests/acs-schema-conformance/`——official envelope/payload PASS、
  capability omitted PASS、arguments missing / wrapper shape / acs_version=0.1 / type missing /
  description-only modification FAIL、allow/deny/modify/ask/defer 响应 PASS、request_id/id 回显、协议错误码。

### Changed

- `ACS_VERSION` → `0.1.0`；新增 `ACS_SPEC_VERSION = '0.1.0'`（完整 SemVer，§三）；`ACS_PROFILE` 保持 `experimental-0.1`。
- **ToolCallRequest 对齐官方 required**（§四）：`tool` + `arguments` 必填；`capability` 可选；
  非官方顶层字段（environment / provenance[] / requestId / tool.protocol）移出官方 payload 类型（§六）。
- **AcsResult 官方必填**（§十三/§十四/§十五/§十六）：`type="final"` / `acs_version`（SemVer）/ `request_id`（UUID）/
  `decision`；`request_id` 不再放 extensions。
- **modifications 官方结构**（§十七~§二十一）：object（`parameter_overrides` / `modified_content` / `redactions`），
  不再是 `[{tool,capability,description}]` 数组；safeAlternative → modify 仅在 arguments 能安全表达
  operation/path/mode 时输出；否则 deny（`Safe replacement is available conceptually but cannot be represented safely in this ACS payload.`）。
- **ask_details / defer_details 官方 schema**（§二十二/§二十三）：approver+question+timeout_seconds /
  reason+resolution_method+resolution_timeout_ms。
- `compatibility.json`：`acsProfile` → `experimental-0.1.0`，productVersion → `0.2.1`（§五十）。
- 遗留 fixture `tests/fixtures/acs-v0.1/filesystem-delete.json`：`_expected` `modify` → `deny`（§二十 行为变更；官方可表达版本见 acs-v0.1.0 fixtures）。

### Security

- 协议错误与 policy deny 严格区分：wire 模式不把 invalid JSON-RPC 伪装成 deny result（§四十）。
- 显式未知 capability 绝不静默 reinterpret（fail-closed，§三十二）。
- vendor schema 只读 + hash 完整性校验，防止“为了让测试通过而改官方 schema”（§五十四/§五十五）。

## [0.2.0] - 2026-09-05（v0.2.0 ACS Alignment Foundation，已发布）

> 定位：**OWASP ACS v0.1 aligned（experimental）**，不宣称 compliant / certified（ACS 仍 Public Preview，无官方 conformance 标准）。
> 原则：ACS 是 Boundary Protocol，不是 Core Domain Model —— RiskEvent / Policy Engine 保持标准无关，Core 不依赖 ACS。

### Added

- **`packages/acs/` 独立边界协议包**（v0.2.0 目标 §三）：
  - `ACS_VERSION = '0.1'` 显式固定（§四）；未来 acs-v1 并存预留。
  - **Capability Taxonomy**（§八）：11 个 capability（filesystem.read/write/delete、shell.execute、git.modify/git.destructive、process.execute、network.connect、credentials.read/write、mcp.invoke）；Capability ≠ Risk（§九，RG 规则族负责风险判定）。
  - **Inbound**：`acsToolCallToRiskEvent()`（§六/§七）——tool→domain、operation→action、raw_command→command.raw（触发 classifyShellCommand 细化）、arguments→targets、intent→`context.metadata.intent`（仅 contextual evidence，绝不决定 allow）。
  - **Outbound**：`riskDecisionToAcsResult()`（§十~§十五）——allow→allow、deny→deny、deny+safeAlternative→**modify（Modification Proposal，只提议不执行）**、ask→ask、defer 仅协议支持；`buildAcsReasoning()` 保证 reasoning 含 rule ID + risk category + operation + reason。
  - **Gateway**：`evaluateAcsToolCall()`（§十六）统一管线 validate → map → evaluate → map → validate；非法输入 **fail-closed**（deny + `extensions.riskguard.degraded=true`，不抛 stack trace，§十八）。
  - **RiskGuard Extension Namespace**（§十九）：`extensions.riskguard { ruleId, degraded, verification, monotonic, acsVersion, profile }`，不往 ACS 官方 schema 顶层加字段。
  - **SecurityAuditEvent**（§三十七/§三十八）：JSONL / structured log，出口统一 `redactSecrets` 脱敏，不记录 raw_command / arguments / 凭据路径。
- **Compatibility Schema v2**（§二十~§三十六）：`compatibility.json` → `schemaVersion "2.0"`，每 Agent 增加 surfaces（EvidenceState）、enforcementDetail、sandbox、policy（`policyScope: user|machine|enterprise`，Copilot CLI 系统策略预留 §三十）、bypass、hookFailureSemantics（fail-open/fail-closed/warning-and-continue/unknown，§三十二）、conditionalAvailability（Windsurf Restricted Mode → hooks 不加载，§三十一）、securityBoundaries（L0–L5，§三十三/§三十四）、capabilities（per-capability matrix）、componentInventory（AGBoM 预留 §三十六）。**loader 兼容 v1→v2 迁移**（§四十一），v2 未声明字段一律 unknown 不伪造 false（§二十三）。
- **Agent Security Conformance Framework**（§二十五~§二十七）：`packages/acs/src/conformance.ts` + `tests/conformance/` —— C1–C10 维度（Hook Available / Pre-execution / Hard Deny / Deny survives bypass / Safe allowed / Dangerous blocked / Tool never executed / Hook failure semantics / User bypass / MCP coverage），状态 PASS / FAIL / SKIP / UNKNOWN；与 D0–D4 是另一维度，不互相替代。本轮 Framework 就绪（mock evidence 驱动 P0 四件套），真实 D3 下一阶段执行。
- **CLI `riskguard acs evaluate`**（§十七/§十八）：stdin ToolCallRequest JSON → stdout Result JSON；`--profile strict`、`--audit`（追加脱敏 JSONL）。
- **Golden Fixtures**（§四十）：`tests/fixtures/acs-v0.1/`（shell-safe / git-reset-hard / filesystem-delete / credential-read / mcp-tool-call，各带 `_expected`），gateway 全链路 + round-trip 测试。
- **Agent Security Matrix 自动生成**（§二十四）：`scripts/generate-agent-security-matrix.ts` → `docs/generated/agent-security-matrix.md`，CI `--check` 防漂移。

### Changed

- `package.json` version → `0.2.0`；`compatibility.json` productVersion → `0.2.0`。
- README 增加第二行定位：**Cross-agent runtime security enforcement with experimental OWASP ACS v0.1 alignment.**（§四十三：ACS 不占第一标题，RiskGuard 仍是独立项目）。
- `packages/core/src/event.ts`：`EventContext` 增加可选 `metadata`（非破坏式；承载 ACS intent/provenance evidence，Core 不解释其内容）。
- `packages/cli/src/runtime-install.ts`：portable runtime 文件集加入 `packages/acs`。

### Security

- 非法 ACS 输入 fail-closed（deny + degraded），绝不抛 stack trace（§十八）。
- reasoning 满足 ACS 要求（rule ID + risk category + operation + reason），禁止 "blocked / dangerous / denied" 无意义文本（§十五）。
- 审计不降低隐私保护：ACS 对齐不改变现有脱敏机制（§三十八）。

## [0.1.2] - 2026-09-04（v0.1.2 Installer Finalization + Portable Runtime，已发布）

### Added（Phase A：installer 收尾）

- **Manifest 纳入 transaction snapshot**：manifest 与 config/artifact 统一为 `TransactionTarget`，不再特殊处理 provisional manifest——安装前旧 manifest 存在则 backup exact（rollback restore 并 sha256 校验）；不存在则 existedBefore=false（rollback 移除新建的）。repair-install 失败也能完整恢复到 repair 前。
- **repair-install 识别**：manifest 存在但 wiring 损坏（BROKEN/INSTALLED）→ install 是 repair（成功报 `repaired successfully`），不再误报 `already installed`；仅「无改动 + 健康 ACTIVE」才 already。
- **verificationMode**：RuntimeProbeResult 增加 `dynamic`（Claude Code/Codex：真实执行 interception runtime self-test）/ `static`（OpenCode/DSH：wiring + artifact + integrity）/ `none`；status 与 doctor 如实展示，不再把所有 ACTIVE 都写成一视同仁。
- `package.json` description 去掉版本号（`Deterministic safety guardrails for AI coding agents`），后续升版不再需要同步改 description。

### Changed

- `package.json` version → `0.1.2`。

## [0.1.1] - 2026-09-04（v0.1.1 Release Hardening，已发布）

把安装/回滚/健康检查/状态判定做成真正闭环，消除「表面成功但实际残留或失效」。

### Added

- **真事务安装**（`packages/installer/src/transaction.ts`）：`InstallTransaction` 状态机 PRECHECK → SNAPSHOT/BACKUP → WRITE → VERIFY → COMMIT；每个目标记录 `TransactionTarget{path, existedBefore, backupPath, createdByTransaction}`。
- **Backup 失败即 ABORT**：任一「已存在」目标备份失败 → 立即终止零写入（`backupPaths()` 返回 `ok:false`，禁止 best-effort）；rollback 只使用本轮事务产生的精确备份，**禁止扫描历史 backup 目录**。
- **Created-file rollback**：原文件不存在 → rollback 用 trash 移除本轮创建文件；原文件存在 → restore 精确备份。rollback 后自验证（sha256 比对 / 目标不存在），不满足报 `ROLLBACK_INCOMPLETE`，绝不谎报成功。
- **Install 后 runtime self-test**（VERIFY）：provisional manifest → 调用统一 `probeAgentRuntime(deep:true)` 真实 spawn hook（无害 payload→ALLOW、危险 payload→DENY）→ PASS 才 finalize manifest + COMMIT；FAIL 自动 rollback。
- **统一 runtime probe**（`packages/installer/src/runtime-probe.ts`）：status / doctor / install-verification 共用同一判定；**ACTIVE = 完整 runtime self-test 通过**；hook 目标缺失 / OpenCode artifact hash 改变 / node 不可用 → BROKEN。
- **Manifest schemaVersion 2**：`transactionId`、`artifacts[].createdByInstall`、`runtimeVerification{verifiedAt, result}`；manifest 与配置写入均原子化（write temp → rename）。
- **故障注入测试** `tests/transaction/`（8 cases）：manifest 保存失败、created-file verify 失败、backup 失败、config-write 失败、artifact 失败、hook target 丢失、artifact hash 改变、runtime 不可用。
- **D0–D4 单一事实源防护**：`scripts/check-compatibility-docs.ts`（CI 跑）扫描 README/docs/CHANGELOG 防旧定义漂移；`docs/adapter-contract.md` 的历史等级命名已全部清除并改为引用 `compatibility.json` 的权威定义。
- **版本单一源**：`packages/core/src/version.ts` 从 `package.json` 读取；CLI/manifest 不再各自硬编码 `0.1.1`。
- GitHub `v0.1.0` Release 标记为 **Pre-release**（历史 tag 保留）。

### Changed

- `package.json` version → `0.1.1`（Developer Preview 继续，release gate 未完不宣稳定）。

## [0.1.0] - 2026-09-04（v0.1.0 Developer Preview，已发布）

向「可安装、可验证、可卸载」安全产品推进：

### Added

- 统一版本体系为 `v0.1.0 Developer Preview`（package.json / README / SECURITY / CHANGELOG）。
- 用户级 RiskGuard CLI：`detect` / `install` / `status` / `doctor` / `uninstall`（`node packages/cli/src/index.ts <cmd>` 或 `npm run riskguard -- <cmd>`）。
- 非破坏性安装：写入前备份、配置 merge（而非 replace）、安装 manifest、幂等安装/卸载、`--dry-run`、`--verbose`。
- 兼容性单一事实源：`packages/installer/compatibility.json`（Agent × 集成 × 硬/软 × D0–D4 等级），README 支持矩阵以它为准。
- 真实 D3 硬阻断实测（Windows，v0.1.0）：Claude Code `--permission-mode bypassPermissions` 与 OpenCode `run` 会话中，`git reset --hard` 均在工具执行前被 RiskGuard 拒绝（Claude Code 侧 `permission-rule` / OpenCode 侧 `BLOCKED_BY_GLOBAL_SAFETY_GUARD`），未提交改动存活；`precious.txt` 与 `sentinel` 实锤未被改动。
- 兼容性等级据实测对齐（compatibility.json 为唯一事实源）：claude-code/opencode=Windows D3，codex=Windows D2（本机未装 CLI，真实会话待补），dsh=Windows D3。
- **发布前整改（v0.1.0 Release Gate）**：
  - `status` 拆分 **Capability（D0–D4）** 与 **Runtime state（NOT_DETECTED / DETECTED / INSTALLED / ACTIVE / BROKEN）**：检测到 Agent + 能力非 D0 不再误报 ACTIVE；只有 manifest + wiring 在位且 doctor 关键项健康才 ACTIVE（P0-1）。
  - 类型化配置读取 `config-read.ts`（missing / valid / invalid-json / permission-denied / io-error）：损坏/无权限/IO 错误的配置 → install 立即终止且零写入，绝不覆盖无法确认内容的用户配置（P0-2）。
  - OpenCode 插件改用 namespace 名 `agent-risk-guard.ts`（旧名 `destructive-operation-guard` 仍兼容识别）：目标同名但内容非我方文件（SHA256 不符）→ 拒绝安装、零覆盖（P0-3）。
  - 事务式安装：preflight → backup → write → manifest → doctor，任一步失败回滚到安装前，不留下半成品（P0-4）。
  - `normalizeAgentId()` 统一 alias：`claude`/`cc`/`claude-code`、`oc`/`opencode`、`codex`（P1-1）。
  - manifest 增加 `schemaVersion` 与 `artifacts[{path, sha256}]`；卸载前校验 hash，被用户改过的 RiskGuard 文件不自动删除（P1-3）。
  - 卸载改为精确逆操作（当前配置 − RiskGuard 注入条目），保留用户 install 之后新增的配置；旧 manifest 兼容（P1-4）。
  - 新增 `tests/release-hardening/`：17 项单测 + 7 项完整生命周期 E2E（fresh fake HOME → detect → install → status ACTIVE → doctor PASS → 二次 install 幂等 → 用户新增配置 → uninstall → 全部保留；invalid JSON 拒装零写入；同名异内容插件拒装；人为删 hook → BROKEN）。全量 177/177 通过。

### Fixed

- **hook 相对导入路径错误**（真实 D3 兼修的回归）：`pre-tool-hook.ts` 的 `../../adapters` 在安装路径下解析到 `packages/cli/adapters`（不存在），导致本机生产 hook 一执行即 `ERR_MODULE_NOT_FOUND` 崩溃、Claude Code 将 hook 视为非阻断错误而放行命令。修正为 `../../../adapters` 与 `../../../core`。
- **PreToolUse hook 输出缺 `hookEventName`**（Claude Code 当前 schema 要求）：hook 输出 `{hookSpecificOutput:{permissionDecision:'deny',...}}` 被 Claude Code 判为「不合法 JSON」并当非阻断错误放行。现 DENY 输出补 `hookEventName:'PreToolUse'`，真实会话验证后能以 `permission-rule` 方式硬阻断工具调用。
- **doctor 漏识我方新 hook**（对真实安装会误报 FAIL）：识别逻辑曾只认 `dangerous-commands` 旧字符串；现 `hasRiskGuardHook()` 同时识别 `_riskguard` / `riskguard-*-hook` / `pre-tool-hook.ts`，真实安装后 doctor 对齐为 4 PASS。

### Added（R3 生态融合，前一轮未发布内容）

- **解释器 one-liner 检测**：`python -c 'os.system("rm -rf /")'`、`node -e fs.rmSync`（含 `require("fs")` 形态）、`perl -e unlink`、`ruby -e File.delete` 内嵌删除识别（core `classifyShellCommand` + 规则集）
- **shell wrapper 递归解包**：`unwrapShellWrapper()`（bash/sh/zsh/dash/pwsh/powershell `-c`、`cmd /c`、`pwsh -Command`，深度上限 5）；`bash -c 'git reset --hard'` 等包裹形式不再漏拦，安全包裹（`bash -c 'echo hi'`）不误伤
- **Secret Redaction**：`redact.ts`（`redactSecrets` / `redactJsonValue`），审计序列化 `auditToJson` 出口自动脱敏 token/API key/私钥/口令
- **敏感路径分类**：`classifySensitivePath()`（.ssh / .env / .aws / .kube / .npmrc / .git-credentials / 私钥 / .pem / credentials），供 read/write 门控
- **规则集 35 → 47 条**：补全 git 破坏命令清单（`push --force`（`(?!-)` 排除 `--force-with-lease` 误伤）、`branch -D`、`checkout --`、`restore`、`stash drop/clear`、`switch --discard-changes`、`worktree remove --force`）+ 解释器 one-liner + Windows wrapper（`cmd /c`、`pwsh -Command`）规则
- **规则自带测试用例**：`tests/adversarial/rule-self-test.test.ts`（每条 R3 新增规则 positive/negative 样例 + classifyShellCommand 联动断言）
- **核心单元测试**：`packages/core/test/ecosystem-fusion.test.ts`（redact / sensitive-path / unwrap）

### Security

- 规则 patch 与 `defaultDenyRules()` 单一事实源同步（rule-alignment 动态计数，YAML `''` 转义提取支持）
- 全量测试 18 文件 134/134 通过（本机；Windows trash/junction 真实执行 0 skipped）；v0.1.0 新增 `tests/product/*.test.ts`（merge/manifest/compatibility/hook schema 19 例）后共 153/153 通过。

## [1.0.0] - 2026-08-26

首个公开版本。同日完成 SkillHub 平台发布（`@user_d684b111/agent-risk-guard-audit@1.0.0`，审核通过、TRACE 评测通过）与 GitHub 开源。

### Added

- **M1 Core**：RiskEvent v1 / Decision v1 / risk taxonomy / path-resolver / normalize / policy-engine / audit（纯函数内核，无副作用）
- **M2 CLI Runtime**：stdin JSON → Decision JSON（供 command hook 使用），delete→deny+trash、write→allow、git_clean→deny、strict、fail-closed
- **M2 DSH 插件接线**：pre-execute 动态策略 + 单调 `ctx.tools.guard()` + junction 逃逸防护（`packages/dsh/` 真实 cordis 插件）
- **M3 Hook Family**：claude / cursor / grok / windsurf command hooks（Windows ps1 + macOS/Linux sh 规则同步）
- **M4 Plugin Family**：opencode `tool.before` TS 插件
- **M5 Codex**：rules-compiler 将 defaultPolicy 编译为 AGENTS.md/CLAUDE.md（单一事实源）
- **M6 Installer**：discovery / deploy / backup / rollback / uninstall / doctor
- **M7 行为级加固**：`resolveReal()`（fs.realpath）+ junction 逃逸 D3 实测；DSH pre-execute 内嵌 `checkJunctionEscape`
- **trash 包**：Windows Recycle Bin（D3 实测 2/2）、macOS Trash、freedesktop Trash
- **对抗防御**：全角字符/NFKC 归一化、引号插词、`$()`/反引号包裹、base64 管道、路径穿越、subprocess/execSync 动态执行、`reg delete`/`certutil`/`docker run|exec`/`git gc --prune`/`git reflog expire` 等 R2 新向量全覆盖
- **GAN 式独立判别器对抗审查**：core/installer/opencode/adapter/hook 五轮 maker-checker 独立评审闭环

### Security

- 本机生产部署（DSH patch 35 条、codex/CC hook、opencode 插件）已同步，D3 三 Agent 删除实测全部拒绝永久删除并走回收站
- 全量测试 22 组通过（含 70+ 条对抗语料）

## [0.1.0] - 2026-08-24

monorepo 工作区初版（内部开发基线）：M1 Core + M2 CLI 雏形 + D1 适配层骨架。

[1.0.0]: https://github.com/satan9394/agent-risk-guard/releases/tag/v1.0.0
[0.1.0]: https://github.com/satan9394/agent-risk-guard/releases/tag/v0.1.0


## 2026-12-07 · 接管 Kimi 会话并把 WorkBuddy 委派关停的残留收干净

- **Agent**：@opencode
- **改动**：
  - `packages/installer/src/runtime-probe.ts`：WorkBuddy 分支的委派判定方向反转。原判据是「命令里没有 `RG_ALLOW_DELETE=1` 就报 `(deadlock)`」，两种接线各错一次——命令直指引擎时把正常接线报成缺陷；命令指向包装脚本时，整文件正则被脚本注释里的历史说明骗成「委派已开」，于是真把开关改回 `1` 也不报。现改为只看赋值行（跳过 `#` 注释），赋值成 `1` 才告警。
  - `packages/installer/src/discovery.ts`：workbuddy 的 `notes` 改成「包装脚本 → 引擎；委派已关停，删除类一律 deny」。
  - 新增 `packages/installer/test/runtime-probe-workbuddy.test.ts`（4 条方向断言：正确接线无委派行 / 脚本改回 1 必报 / 命令塞回前缀必报 / 引擎直连不得误报），并挂进 `test-all.ps1`。
  - 文档同向：`CHANGELOG.md`、`docs/TODO.md`、`docs/decisions.md`（B 表补 2026-12-06 一行）、`README.md`、`skills/agent-risk-guard/SKILL.md`、`references/agent-matrix.md`、`references/workbuddy.md`、`docs/adding-an-agent.md` §2.4、`packages/installer/compatibility.json`（notes / conditionalAvailability / componentInventory.version 5.9.3→5.12.3）。
  - 证据目录 `tasks/orchestrator/workbuddy-probe-fix-20261206/`：`gates.txt`（17 条闸门）、`capture-gates.py`、`rollback-compare.py` + `rollback-vs-new.txt`（回退对照）、`verbose-workbuddy.py`（含 `--selftest`）、`wb-cmd-del-probe.py`。
  - 裁决：`verification.windows` 的 D3 证据归属判给 2026-12-05 / 5.12.3（该会话 hook 日志有 `git reset --hard`、`shred` 两条 deny + 多条 allow，满足硬约束 5），2026-09-28 的会话按历史归档；仍不升 D4。
- **验证**：
  - 新测试 `pass 4 / fail 0`；`node --test packages/installer/test/` `pass 62 / fail 0`；`tests/adapter/workbuddy-injection.test.ts` `pass 3 / fail 0`。
  - 回退实测（不是推断）：把 `runtime-probe.ts` 换回关停前的实现，新测试 **pass 1 / fail 3**（②③④ 红，① 因旧实现被注释骗成「委派已开」而恰好绿），还原后 sha256 一致；脚本可复跑，跑两遍 + 脱敏后 `rollback-vs-new.txt` 哈希相同。
  - `doctor` 14 PASS / 0 WARN / 0 FAIL；`doctor --verbose` 的 workbuddy 段 8 行、0 行提到 `RG_ALLOW_DELETE`；`verbose-workbuddy.py --selftest` 4 条演练全 PASS（空段 / doctor 非零 / 有告警都判红）。
  - 范围自证：`git diff --stat` 对规则单源 `deploy.ts`、四个引擎、`tests/adversarial` 与 `packages/core/test`（语料）均为空。
  - 本地 `test-all.ps1` 全量：ps1 七套（148/148、20/20、32/32、59/59、119/119、28/28、6/6）、pwsh 七套同值、sh 四套（171/171、40/40、208/208、34/34）全通过。
  - CI：#83 / #84 / #85（12-06 的文档收口三批）、#87 / #88 / #89 / #90（委派方向纠偏与证据硬化四批）均全绿后合并。
- **待办**：
  - 平台层事实仍未取：WorkBuddy 工具层是否仍拒绝 `cmd.exe`、沙箱是否仍禁 `Add-Type` / `New-Object -ComObject` / `Reflection`——需要人开 GUI 跑一次真实会话，文档里按「未验证」写。
  - 工作区有一处不属于本批的未提交改动 `scripts/register-wiring-check-task.ps1`（另一会话的 S4U 登录类型，任务计划闪窗修复），保留未动。
