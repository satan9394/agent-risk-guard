# 三引擎差分工作流（Oracle Differential）

> 目的：不再从零猜「还缺哪条规则」。用两个成熟实现做对照，把「本仓放行、别人拒绝」的命令逐条找出来，再按族补规则。
> 本工作流只用于开发期；两个 oracle 都不是本仓的运行时依赖。

## 三个引擎

| 列 | 引擎 | 版本/来源 | 调用方式 |
|---|---|---|---|
| `ag` | 本仓 rules engine | 部署版 `~/.risk-guard/dangerous-commands.ps1` 或仓内 `assets/hooks/dangerous-commands.ps1` | `powershell.exe -File <engine>`，优先读 `RG_CMD`，deny 是 **stdout JSON**（`hookSpecificOutput.permissionDecision`） |
| `ccsn` | [cc-safety-net](https://github.com/kenryu42/cc-safety-net) | 固定 2.9.1，MIT | `checkCommand({command, cwd})`，返回 `{kind, ruleId, reason}` |
| `dcg` | [destructive_command_guard](https://github.com/Dicklesworthstone/destructive_command_guard) | 固定 0.17.2 | `dcg explain --format json '<command>'`，读 `decision`/`outcome` |

## 许可边界

- **cc-safety-net**：MIT。可以按官方 rulebooks 的判据意图移植进本仓单源，需在 PR 与 `docs/TODO.md` 标注出处；不整包 vendoring 进运行时。
- **dcg**：MIT + OpenAI/Anthropic rider（GitHub 标 NOASSERTION）。**只作为外部 oracle 调用**；不复制它的代码或 pack 进本仓。要把 pack 引入，必须先做许可审查并单独立项。

## 目录与固定物

- `scripts/oracle-diff.mjs` — 只收集三列裁决，不执行命令、不调度、不改文件。
- `tests/adversarial/oracle-corpus.json` — 语料；每条 `{id, family, command, control?, fixture?}`。
- `tasks/orchestrator/oracle-tools/` — gitignored；固定版本的 `cc-safety-net`、`dcg.exe`、`policy/.cc-safety-net/`（含官方 rulebooks）、`dcg-config.toml`。
- `tasks/orchestrator/oracle-diff-YYYYMMDD/` — 每次运行的 `manifest.json`、`matrix.json`、每切片证据。

## 语料来源（按优先级）

1. `docs/TODO.md` 的六族缺口：云与 IaC、系统服务、取证篡改、进程、取回即执行、发布类；每族同时收危险形态与只读对照。
2. 事故与绕过测试的向量：`cmd /c del|rd`、`.cmd/.vbs/.pl` 脚本、绝对路径解释器、`require('fs')` 拼法、`SHFileOperationW`（含 `FOF_ALLOWUNDO` 对照）、`SetFileInformationByHandle`。
3. cc-safety-net 官方 rulebooks 的 fixtures（MIT，带出处）；dcg 只取判定，不复制语料。

## 角色与切片

- **planner**（只读）：把族拆成切片，写清每片的命令、cwd、验收判据。
- **worker**（每片一个，独立 worktree）：跑 `node scripts/oracle-diff.mjs --corpus ... --out <slice>.json`，只写证据，不改规则。
- **reviewer**（每片一个，干净上下文）：核对证据与差异，只报阻塞项，最多 3 轮。
- **merger**（主代理，唯一写者）：按队列把规则补丁逐个 rebase/merge；每次合并后跑闸门。

切片 = 一族 × 一个端面（或一条绕过向量）。**切片数不设上限**；并发数就是切片数，实际受 CPU/内存与 OpenCode 进程数约束。

## 执行

1. 建/更新语料：
   `node scripts/oracle-diff.mjs --corpus tests/adversarial/oracle-corpus.json --out tasks/orchestrator/oracle-diff-YYYYMMDD/matrix.json`
2. 每个切片开一个独立 worktree（OpenCode 原生能力，不另写调度器）：
   `opencode run --worktree=oracle-<slice> --agent three-agents --auto --title oracle-<slice> "<自包含任务卡>"`
3. worker 只产出 `<slice>.json` 与结论；不碰单源。
4. 主代理读矩阵，按下面规则分流：
   - `ag=allow` 且 `ccsn|dcg=deny` → **缺口**，建规则工作项；
   - `ag=deny` 且两个 oracle 都 `allow` 且是 control → **误伤**，单独裁决（过拦是另一条政策轴）；
   - 三方一致 → 已覆盖，登记即可。
5. 规则实现仍走既有纪律：单源 `defaultDenyRules()` → ps1 / sh / 插件 / DSH patch → 语料 → 闸门；每条带「改前放行、改后拒绝」与「回退会红」。
6. 合并队列**串行**：一次只合一个分支；合并后跑 `test-all.ps1`、`riskguard-wiring-check.ps1`、五道文档闸门；等 5 分钟自动部署后，在部署版引擎复跑该切片，绿了再合下一个。

## 失败与恢复

- worker 的 worktree/分支保留，证据不丢；失败重试一次，仍失败就停在队列里等人工裁决。
- 不 force push、不删远程分支；合并冲突由主代理在合并队列里 rebase 解决，不改写别人的分支。
- 任何 oracle 的 `kind=error` 都不得当 allow；该行标红，先修环境或语料再跑。

## 不做什么

- 不新写编排器：worktree 用 OpenCode 原生 `--worktree`，角色用 `three-agents`。
- 不把 dcg 的代码/pack 复制进本仓；不把 cc-safety-net 整个接成运行时依赖（若要做，单独立项、默认关闭、失败 fail-closed）。
- 不用 oracle 的 `reason` 做判定，只看 `kind` / `ruleId` / `decision`。
