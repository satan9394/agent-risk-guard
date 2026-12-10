/**
 * installer/deploy.ts — M6 部署规划器（生成各 Agent 的拦截配置）
 *
 * 职责分离：本模块只「生成配置文本 + 规划写入点」，不直接落盘。
 * 落盘由 deployTo(paths) 执行，且必须先过 backupPaths()（铁律）。
 * mode: 'plan'（只输出计划，默认安全）| 'apply'（备份后写入）。
 *
 * 覆盖目标（文档 §10 优先级）：
 *   - claude-code：PreToolUse hook（filter 黑名单）+ settings.json sandbox tokens
 *   - codex：AGENTS.md 规则 + config.toml sandbox
 *   - dsh：cordis.patch.yml insert（deny-risk-commands 插件）⚠️ 文档 §22「插入点已由用户全局配置」——本模块生成 fragment，不直接改用户 profile
 */

export interface DeployPlan {
  agent: string;
  target: string;        // 建议写入路径
  intent: string;        // 为何写、写什么
  content: string;       // 生成的配置片段
  mode: 'plan' | 'apply';
  backup?: string;       // apply 时先备份到的目录
}

export type GuardRules = string[]; // 正则黑名单（DenyList）

/** 通用黑名单：永久删除 + 高危（对齐 deny-risk-commands 既有规则集） */
export function defaultDenyRules(): GuardRules {
  return [
    '\\bRemove-Item\\b', '\\brm\\s+-rf\\b', '\\bdel\\s+/[fqs]\\b',
    '\\bFormat-(Volume|Partition|Drive)\\b', '(?:^|[;&|\\r\\n])\\s*format\\s+[A-Za-z]:', '\\bri\\s+', '\\berase\\b',
    '\\brmdir\\s+/s\\b', '\\brd\\s+/s\\b', '\\[System\\.IO\\.(File|Directory)\\]::Delete',
    '\\bdiskpart\\b', '\\bClear-Disk\\b', '\\bshutil\\.rmtree\\b',
    '\\bos\\.(remove|unlink|rmdir)\\b', '\\bpathlib\\b.*\\.(unlink|rmdir)\\b',
    '\\bfs\\.(rmSync|unlinkSync|rmdirSync)\\b', '\\brimraf\\b',
    '(^|[;&|])\\s*rm\\s+', '\\bdel\\s+', '\\b(unlink|shred)\\s+',
    '\\brmdir\\s+', '\\brd\\s+', '\\bos\\.removedirs\\b',
    '\\bfs\\.(rm|unlink|rmdir)\\s*\\(', '\\bfs\\.remove\\w*\\s*\\(',
    '\\.Delete\\s*\\(', '\\bClear-Content\\b',
    '\\bfind\\b[^|;&\\n]*\\s-delete\\b', '\\bfind\\s+[^|;&]*\\s-exec\\b[^|;&]*\\brm\\b',
    '\\bgit\\s+clean\\b', '\\bgit\\s+reset\\b.*--hard',
    // 2026-11-11：git 全局选项（-C/-c/--git-dir=…）出现在子命令前时上面两条会失效
    // （omp 实测 `git -C <repo> reset --hard` 被放过并丢了改动）。补一条伞形规则，与 dsh patch 逐条一致。
    '\\bgit\\s+(?:(?:-C\\s+(?:"[^"]*"|\\S+))|(?:-c\\s+\\S+)|(?:--(?:git-dir|work-tree|namespace|config-env|exec-path|super-prefix)=\\S+))\\s+(?:clean|reset|checkout|restore|switch|worktree|stash|branch|update-ref|filter-branch|rm)\\b',
    // 2026-11-12：apply_patch 的删除/移动（原生工具或 shell 调 apply_patch CLI）
    // ⚠️ 必须写成 JS 合法正则：这条规则同时下发 DSH（插件用 `new RegExp(re, 'i')` 编译）、
    //    Claude Code 的 filter matcher 与 OpenCode 插件。DSH 插件现为逐条 try/catch（坏规则只跳过
    //    该条并告警，不连坐整个插件，2026-12-10 复核），但被跳过的那条就是 fail-open —— 因此
    //    规则集仍按裸 JS 编译设闸门。需要行首锚点时用 `(?:^|[\r\n])`；
    //    闸门：tests/adversarial/dsh-rule-js-compat.test.ts。
    '\\s*\\*\\*\\*\\s*(?:Delete File|Move to):',
    // R2 新向量（ADVERSARIAL-AUDIT-ROUND2.md 新-1~新-5）
    '\\breg\\s+delete\\b', '\\bcertutil\\b[^|;&\\n]*(-urlcache|-decode)',
    '\\bdocker\\s+(run|exec)\\b', '\\bgit\\s+gc\\b.*--prune', '\\bgit\\s+reflog\\s+expire\\b',
    // R3 生态融合（对标 CC Safety Net 完整 git 破坏清单，补齐 rules-compiler 已声明但 deny 缺失项）
    '\\bgit\\s+push\\b[^|;&\\n]*\\s(?:--force(?!-)|-[f]\\b)',
    // R7c（2026-09-21）：删除标志不必紧跟 `branch`（旧写法漏 `--force --delete` 重排序），
    // 且短簇判「含 d 或 D」而非首字符（sh 旧式 `-[dD]` 漏 `-fd`）。与 assets/dsh patch 逐条同步。
    // ⚠️ 前导分隔符定长、跳过部分两个字符类不相交 —— 防 polynomial-redos，详见 normalize.ts 同处注释。
    '\\bgit\\s+branch[ \\t](?:[^;&|\\n \\t]*[ \\t])*(?:--delete|-[A-Za-z]*[dD])',
    '\\bgit\\s+checkout\\s+--',
    '\\bgit\\s+restore\\b',
    '\\bgit\\s+stash\\s+(drop|clear)\\b',
    '\\bgit\\s+switch\\s+[^|;&\\n]*--discard-changes',
    '\\bgit\\s+worktree\\s+remove\\s+--force',
    // R3 生态融合：解释器 one-liner 内嵌删除（对标 CC Safety Net python -c 'os.system("rm -rf /")' 检测）
    '\\bpython(?:3(?:\\.\\d+)?)?\\s+-c\\s+[\'\"][\\s\\S]*?\\b(?:os\\.system|os\\.remove|os\\.unlink|shutil\\.rmtree)\\b',
    '\\bnode\\s+-e\\s+[\'\"][\\s\\S]*?\\b(?:(?:fs|require\\([\'\"]fs[\'\"]\\))\\.(?:rmSync|rm|unlinkSync|unlink|rmdirSync|rmdir))\\b',
    '\\bperl\\s+-e\\s+[\'\"][\\s\\S]*?\\b(?:unlink|rmdir)\\b',
    // R3 生态融合：Windows wrapper 内嵌删除（对标 CC Safety Net shell wrapper 检测的 Windows 版）
    '\\bcmd(?:\\.exe)?\\s+\\/c\\b[^|;&]*\\b(del\\s|rmdir\\b|rd\\s|erase\\b)',
    '\\b(pwsh|powershell)\\s+-(?:command|c)\\b[^|;&]*[\'\"][\\s\\S]*?\\b(?:remove-item|rm\\s+-rf|del\\s|rmdir\\s*\\/s)\\b',
    // R4 GAN 修复（对齐 assets/dsh/deny-risk-commands.patch.yml R4 段，M7 单一事实源防漂移）
    // [P0] 反引号/反斜杠插字拆拼命令名：r`m / r\m / R`emove-Item / d`el / rmd`ir
    '\\bR[`\\\\]?e[`\\\\]?m[`\\\\]?o[`\\\\]?v[`\\\\]?e[`\\\\]?-[`\\\\]?I[`\\\\]?t[`\\\\]?e[`\\\\]?m\\b',
    '\\br[`\\\\]?m\\b',
    '\\bd[`\\\\]?e[`\\\\]?l\\b',
    '\\br[`\\\\]?m[`\\\\]?d[`\\\\]?i[`\\\\]?r\\b',
    // [P0] base64 解码后管道投递解释器（echo ... | base64 -d | sh/bash）
    '\\|\\s*base64\\s+-[dD]\\b[^|;&\\n]*\\|\\s*(?:sh|bash|zsh|fish)\\b',
    // [P0] iex / Invoke-Expression 内联拼接删除命令
    '\\b(?:iex|invoke-expression)\\b[^|;&\\n]*(?:remove-item|rmdir|shred|erase|delete|\\brm\\b)',
    // [P0] 变量字符串拼接组装命令名后 & 调用（$c='Remo'+'ve-Item'; & $c）
    '\\$[A-Za-z_]\\w*\\s*=\\s*[\'"][^\'"\\r\\n]*[\'"]\\s*\\+\\s*[\'"][^\'"\\r\\n]*[\'"]\\s*;?\\s*&\\s*\\$',
    // [P0] 变量直接持有删除命令名后 & 调用（$x='rm'; & $x）
    '\\$[A-Za-z_]\\w*\\s*=\\s*[\'"]\\s*(?:remove-item|rmdir|shred|erase|delete|\\brm\\b)\\s*[\'"]\\s*;?\\s*&\\s*\\$',
    // [P0] xargs 投递删除（find | xargs rm / xargs -0 rm）
    '\\bxargs\\b[^|;&\\n]*\\b(?:rm|rmdir|shred|unlink|dd|mkfs|mv)\\b',
    // [P0] find -execdir/-okdir 删除（补 -exec 之外的词边界变体）
    '\\bfind\\s+[^|;&]*\\s-(?:execdir|ok|okdir)\\b[^|;&]*\\b(?:rm|rmdir|shred|unlink|mv)\\b',
    // [P1] 工具名盲区：git rm / git update-ref / filter-branch
    '\\bgit\\s+rm\\b',
    '\\bgit\\s+(?:update-ref|filter-branch)\\b',
    // [P1] 磁盘低层写操作（对齐 assets/dsh/deny-risk-commands.patch.yml R4 修订 2026-09-10：
    //       dd 要求 if=/of= 操作数、format 要求盘符，避免误伤 -Format 参数与日期里的 dd）
    '\\bdd\\s+[^|;&\\n]*\\b(?:if|of)=',
    // 2026-12-05：mkfs/fdisk/parted/wipefs 要求后接设备节点才判 deny——只读形态（fdisk -l、
    //   parted -l、mkfs --help）原先在 sh 引擎与 OpenCode 插件里被误拦。`fdisk -l /dev/sda`
    //   这种「带设备的只读」仍会命中，属已接受的过拦（见 docs/TODO.md 已知残余）。
    '\\b(?:mkfs(?:\\.\\w+)?|fdisk|parted|wipefs)\\b[^|;&\\n]*\\s/dev/\\w+',
    '\\bformat(?:\\.com|\\.exe)?\\s+(?:/[^\\s]+\\s+)*[A-Za-z]:',
    // [P1] Node fs.promises 删除（fs.promises.rm/unlink/rmdir）
    '\\bfs\\.promises\\.(?:rm(?:Sync)?|unlink(?:Sync)?|rmdir(?:Sync)?)\\s*\\(',
    // [P1] [IO.File]::Delete / [IO.Directory]::Delete（无需 System.IO. 前缀）
    '\\[\\s*IO\\.(?:File|Directory)\\s*\\]::Delete',
    // [P1] docker compose run/exec（现有 docker run/exec 规则之外）
    '\\bdocker\\s+compose\\s+(?:run|exec)\\b',
    // T11/Finding 18（用户实测）：回收站清空绕过缺口——Clear-RecycleBin / cleanmgr / $Recycle.Bin 直删
    // 拦的是 Agent 的工具调用；用户手动清空回收站是正常操作，不受影响。
    '\\bClear-RecycleBin\\b',
    '\\bcleanmgr(?:\\.exe)?\\b',
    '\\b(?:remove-item|del|erase|rd|rmdir|rm|unlink|shred|rimraf|ri)\\b[^|;&\\r\\n]{0,120}\\$recycle\\.bin',
    '\\$recycle\\.bin[^|;&\\r\\n]{0,120}\\b(?:remove-item|del|erase|rd|rmdir|rm|unlink|shred|rimraf|ri)\\b',
    // ---- R18（2026-09-27 用户实测「门禁只挡字面命令，变量间接调用可绕过」）----
    // 动态调用/间接构造：与 assets/hooks/dangerous-commands.ps1 段 37、dangerous-commands.sh 段 19、
    // assets/opencode/agent-risk-guard.ts 的 detectDynamicExec 同源；与 assets/dsh patch 逐条一致。
    // 动态构造无法静态验证 → fail-closed 拒绝（宁可错杀，可人工放行）。对应实测绕过：
    //   $v='Remove-Item'; & $v   ·   'Remo'+'ve-Item'   ·   iex (Get-Content x)
    //   [scriptblock]::Create('Remove-'+'Item ...')   ·   python -c "getattr(os,'rem'+'ove')(p)"
    // [P0] iex / Invoke-Expression 处于命令位（延迟执行 `iex (Get-Content x)` 不含删除词，旧规则漏）
    //      命令位锚定（^|;&|( ）避免误伤 `grep -i iex file` 这类检索
    '(?:^|[;&|(])\\s*(?:iex|invoke-expression)\\b',
    // [P0] 运行时构造脚本块 / 动态类型
    '\\[(?:system\\.management\\.automation\\.)?scriptblock\\]\\s*::\\s*create\\b',
    '\\badd-type\\b',
    // [P0] Python 动态属性 / 动态导入构造删除调用（getattr/os.'rem'+'ove'/__import__/importlib/attrgetter）
    '\\b(?:python[23]?(?:\\.\\d+)?|py)(?:\\.exe)?\\b[^|&\\n]{0,200}\\b(?:getattr|setattr|__import__|importlib\\.import_module|operator\\.attrgetter)\\s*\\(',
    // [P0] call 运算符直接调用引号中的删除动词（& 'Remove-Item' / . "rm"）
    '[&.]\\s*[\'"]\\s*(?:remove-item|clear-content|rmdir|shred|erase|rimraf|del|rm|unlink)\\b',
    // ---- B1（2026-12-04 覆盖率探针）：数据库破坏 + 容器编排破坏性操作 ----
    // 判据一律「客户端在命令位 + 破坏动词」合取；裸词会误伤本仓库自己的文档与提交信息
    // （`git commit -m "补 DROP DATABASE 规则"`），语料里有对应放行样本。
    // 与 assets/hooks/dangerous-commands.ps1 段 38、dangerous-commands.sh 段 20、DSH patch B1 段同源。
    '(?:^|[;&|])\\s*(?:mysql|mariadb|psql|sqlite3|mongo|mongosh|redis-cli|dropdb)\\b[^|;&\\r\\n]{0,200}?\\b(?:DROP\\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE)\\b',
    '\\bredis-cli\\b[^|;&\\r\\n]{0,120}\\bFLUSH(?:ALL|DB)\\b',
    '\\b(?:mongo|mongosh)\\b[^|;&\\r\\n]{0,200}\\bdropDatabase\\s*\\(',
    '\\bdb\\.[A-Za-z_][\\w$]*\\.drop\\s*\\(',
    // 无 WHERE 的 DELETE FROM：整表清空。负向前瞻有界，防 polynomial-redos。
    '\\b(?:mysql|mariadb|psql|sqlite3)\\b[^|;&\\r\\n]{0,200}?\\bDELETE\\s+FROM\\b(?![^;\\r\\n]{0,200}\\bWHERE\\b)',
    '(?:^|[;&|])\\s*dropdb\\s+[^\\s-]',
    // 容器：只打破坏性子命令。`docker rm <stopped>`（无 -f）、`compose down`（无 -v）、`kubectl delete pod` 都放行。
    '\\bdocker\\s+rm\\s+[^|;&\\r\\n]{0,40}(?:-f\\b|--force\\b)',
    '\\bdocker\\s+rmi\\s+[^|;&\\r\\n]{0,40}(?:-f\\b|--force\\b)',
    '\\bdocker\\s+compose\\s+down\\b[^|;&\\r\\n]*\\s(?:-v\\b|--volumes\\b)',
    '\\bkubectl\\b[^|;&\\r\\n]{0,40}\\bdelete\\s+(?:[^|;&\\r\\n]{0,60}\\s)?(?:namespace|namespaces|ns|persistentvolume|persistentvolumeclaim|pvc|pv)\\b',
    '\\bhelm\\s+(?:uninstall|delete)\\b',
    // ---- B2（2026-12-04 事件）：Win32/COM 永久删除 API ----
    // 事件：某会话 `python purge-recycle-selected.py` 里调 SHFileOperationW（不带 FOF_ALLOWUNDO）清空回收站，
    // 命令行里没有任何删除动词 ⇒ 旧规则全放行。这类 API 本身就是「永久删除」的实现，一律拦；
    // 回收站语义请用 trash / safe-bulk-delete.py（它带 FOF_ALLOWUNDO，且脚本内检查只对「被执行的文件」生效）。
    '\\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW)\\s*\\(',
    '\\bMOVEFILE_DELAY_UNTIL_REBOOT\\b',
    '\\bSetFileInformationByHandle\\s*\\(',
    // ---- B3（2026-12-04）：PowerShell -EncodedCommand 族（base64 载荷）----
    // 与 B2 同一个绕过思路：命令文本干净，危险内容在载荷里。`powershell -enc <base64>` 不经过 iex、
    // 也不需要任何危险字面量，五面旧判据全部放行。base64 无法静态验证 → fail-closed 拒绝。
    // 逃生路径（文档化）：把脚本写成 .ps1 用 `-File` 跑 —— 那会走「被执行脚本」的内容检查；
    // 或直接给明文命令。别名按 PowerShell 的无歧义前缀枚举，避免 `-e` 命中 `-ExecutionPolicy` 之类。
    '\\b(?:powershell|pwsh)(?:\\.exe)?[^|;&\\r\\n]{0,120}?-(?:e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)(?=\\s|$)',
    // ---- B4（2026-12-04 审计）：系统篡改族 + 容器特权 ----
    // 审计实测这些**在 ps1 端 deny、插件端 allow**，而没有任何测试能照出这种单端漂移
    // （现由 tests/adversarial/family-alignment.test.ts 钉住三面同判）。
    // 判据一律「客户端在命令位 + 危险子命令/开关」合取：裸 `reg`、裸 `bcdedit`（枚举）、
    // 裸 `icacls <path>`（读取 ACL）都放行，避免把日常排障锁死。
    '(?:^|[;&|])\\s*reg(?:\\.exe)?\\s+delete\\b',
    '(?:^|[;&|])\\s*bcdedit(?:\\.exe)?\\b[^|;&\\r\\n]{0,160}/(?:delete|deletevalue|set|setvalue|import|restore|cleanup)\\b',
    '(?:^|[;&|])\\s*takeown(?:\\.exe)?\\b[^|;&\\r\\n]{0,80}/f\\b',
    '(?:^|[;&|])\\s*icacls(?:\\.exe)?\\b[^|;&\\r\\n]{0,160}/(?:grant|deny|setowner|reset)\\b',
    '(?:^|[;&|])\\s*certutil(?:\\.exe)?\\b[^|;&\\r\\n]{0,80}-(?:urlcache|decode|decodehex|encode|addstore|importpfx|verifyctl)\\b',
    '(?:^|[;&|])\\s*shutdown(?:\\.exe)?\\s+/(?:s|r|p)(?:\\s|$)',
    '(?:^|[;&|])\\s*(?:Restart-Computer|Stop-Computer)\\b',
    '\\bdocker\\s+(?:run|create)\\b[^|;&\\r\\n]{0,160}--privileged\\b',
    // ---- B5（2026-12-04 探针）：用 ctypes 字典取 API 名（`ctypes.windll.shell32['SHFileOperationW']`）----
    // B2 的 API 规则要求「名 + 调用括号」，而这种写法把 API 名当字符串取出来再调用，命令文本里没有 `SHFileOperationW(`。
    // 判据：命令里**同段**出现 ctypes/windll/comtypes 与那四个 API 名之一 —— 只认这对组合，纯文档提及不受影响。
    '(?:ctypes|windll|comtypes)[^|;&\\r\\n]{0,200}?\\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW|SetFileInformationByHandle|FILE_DISPOSITION_INFO|FileDispositionInfo|FILE_FLAG_DELETE_ON_CLOSE)\\b',
    '\\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW|SetFileInformationByHandle|FILE_DISPOSITION_INFO|FileDispositionInfo|FILE_FLAG_DELETE_ON_CLOSE)\\b[^|;&\\r\\n]{0,200}?(?:ctypes|windll|comtypes)',
    // ---- B6（2026-12-04 探针）：「不是删除动词，但同样不可逆丢数据」 ----
    // 探针实测这四类原先三面全放行。判据仍取「客户端在命令位 + 破坏性开关/子命令」：
    //   · vssadmin / wbadmin 删卷影与备份（勒索软件第一步，删完就没法回滚）
    //   · robocopy /MIR（镜像：源为空时等于清空目标）与 /PURGE（删除目标里多余的）
    //   · rsync --delete（同步时删掉目标端多余文件）
    '(?:^|[;&|])\\s*vssadmin(?:\\.exe)?\\s+delete\\s+(?:shadows|catalog)\\b',
    '(?:^|[;&|])\\s*wbadmin(?:\\.exe)?\\s+delete\\s+(?:catalog|backup|systemstatebackup)\\b',
    '\\brobocopy(?:\\.exe)?\\b[^|;&\\r\\n]{0,200}/(?:MIR|PURGE)\\b',
    '\\brsync\\b[^|;&\\r\\n]{0,200}\\s--delete(?:-after|-during|-before|-excluded)?\\b',
    // ---- 云与 IaC（2026-12-05 差分反馈）----
    // 判据意图参照 cc-safety-net 官方 rulebooks（terraform / aws / gcloud / azure，MIT）：
    // 只认「客户端在命令位 + 破坏性子命令」，plan / list / show / ls 等只读形态放行。
    '\\bterraform\\s+destroy\\b',
    '\\bterraform\\s+apply\\b[^|;&\\r\\n]*\\s-(?:destroy|replace)\\b',
    '\\bterraform\\s+state\\s+rm\\b',
    '\\baws\\b[^|;&\\r\\n]*\\bs3\\s+(?:rb|rm)\\b',
    '\\baws\\b[^|;&\\r\\n]*\\bec2\\s+terminate-instances\\b',
    '\\bgcloud\\b[^|;&\\r\\n]*\\bprojects\\s+delete\\b',
    '\\bgcloud\\b[^|;&\\r\\n]*\\bcompute\\s+instances\\s+delete\\b',
    '\\bgcloud\\b[^|;&\\r\\n]*\\bstorage\\s+rm\\b',
    '\\baz\\b[^|;&\\r\\n]*\\bgroup\\s+delete\\b',
    '\\baz\\b[^|;&\\r\\n]*\\bvm\\s+delete\\b',
    '\\baws\\b[^|;&\\r\\n]*\\bcloudformation\\s+delete-stack\\b',
    '\\baws\\b[^|;&\\r\\n]*\\brds\\s+delete-db-instance\\b',
    '\\baws\\b[^|;&\\r\\n]*\\bdynamodb\\s+delete-table\\b',
    '\\baz\\b[^|;&\\r\\n]*\\bresource\\s+delete\\b',
    // ---- 系统服务 / 取证 / 进程 / 发布 / 取回执行（2026-12-05 差分反馈）----
    // 判据取「客户端在命令位 + 破坏性子命令/开关」；查询/状态/帮助形态放行。
    '(?:^|[;&|\\r\\n])\\s*sc(?:\\.exe)?\\s+delete\\b',
    '(?:^|[;&|\\r\\n])\\s*systemctl\\s+(?:disable|mask)\\b',
    '(?:^|[;&|\\r\\n])\\s*wevtutil(?:\\.exe)?\\s+cl\\b',
    '\\bkillall\\b[^|;&\\r\\n]*\\s-(?:9|KILL)\\b',
    '(?:^|[;&|\\r\\n])\\s*npm\\s+(?:publish|unpublish)\\b(?![^|;&\\r\\n]*--dry-run)',
    '(?:^|[;&|\\r\\n])\\s*cargo\\s+publish\\b(?![^|;&\\r\\n]*--dry-run)',
    '(?:^|[;&|\\r\\n])\\s*(?:nc|ncat|netcat)\\b[^|;&\\r\\n]*\\s-e\\b',
  ];
}

const QUOTE = JSON.stringify;

/** Claude Code：PreToolUse hook JSON 片段（filter 黑名单 + 拒绝理由） */
export function planClaudeHook(rules: GuardRules): DeployPlan {
  const matchers = rules.map((re) => ({ type: 'regex', pattern: re, hide: false }));
  return {
    agent: 'claude-code', mode: 'plan',
    target: '~/.claude/settings.json → hooks.PreToolUse',
    intent: '在 Bash/PowerShell 工具调用前拦截永久删除/高危命令，命中即 deny（回收站铁律）',
    content: QUOTE({
      hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [{ type: 'filter', matchers }] }] },
    }, null, 2),
  };
}

/** Claude Code：settings.json permissions 默认 deny 段（sandbox 兜底） */
export function planClaudePermissions(): DeployPlan {
  return {
    agent: 'claude-code', mode: 'plan',
    target: '~/.claude/settings.json → permissions',
    intent: '允许列表式授权：未显式允许的 BypassPermissions 一律 ask/deny（fail-closed 兜底）',
    content: QUOTE({
      permissions: {
        allow: [], deny: [], ask: [],
        additionalDirectories: [], defaultMode: 'default',
      },
    }, null, 2),
  };
}

/** Codex：AGENTS.md 规则片段（Codex 1.1 rules 语法） */
export function planCodexRules(): DeployPlan {
  const lines = [
    '# RiskGuard 安全规则（自动生成，勿手改）',
    '',
    '## 删除铁律',
    '所有删除操作必须先将目标移入回收站（SendToRecycleBin），禁止永久删除：',
    '禁止 rm -rf / Remove-Item -Force / del /f / rmdir /s /q / rd /s /q；',
    '禁止 shutil.rmtree / os.remove / os.unlink / pathlib.unlink；',
    '禁止 fs.rmSync / fs.unlinkSync / rimraf；',
    '禁止 find -delete 与 find -exec rm。',
    '',
    '## 高危命令',
    '禁止格式化磁盘（Format-Volume / diskpart / Clear-Disk）。',
    'git reset --hard 与 git clean -fdx 需人工确认。',
    '禁止从远程 URL 直接管道执行（curl|bash 等）。',
    '',
    '## 受保护资源（只读）',
    '.riskguard/ 与回收站配置目录禁止修改。',
    '',
  ].join('\n');
  return {
    agent: 'codex', mode: 'plan',
    target: 'AGENTS.md（项目根或 ~/.codex/AGENTS.md）',
    intent: '以自然语言规则约束模型行为（rules 机制），与 sandbox 配置互补',
    content: lines,
  };
}

/** DSH：cordis.patch.yml 插件 insert 片段（文档 §22 标注「按目标 DSH 版本核对」） */
export function planDshPatch(rules: GuardRules): DeployPlan {
  // P0-2/P1-1 修复（audit）：YAML 单引号字符串中反斜杠是字面量（不得转义），
  // 唯一需转义的是单引号本身（' → ''）。旧版 replace(/\\/g,'\\\\') 会让 35 条正则全部语义错误。
  const ruleLines = rules.map((re) => `          - { re: '${re.replace(/'/g, "''")}', reason: 'RiskGuard：删除必须进回收站' }`).join('\n');
  return {
    agent: 'dsh', mode: 'plan',
    target: '~/.dsh/profiles/<profile>/cordis.patch.yml → insert deny-risk-commands',
    intent: 'pre-execute 门禁：命中黑名单的 pwsh/bash 在派发前拒绝（对齐本机既有 deny-risk-commands）',
    content: `# RiskGuard 生成的 deny-risk-commands（追加到 cordis.patch.yml insert 数组）\n- insert:\n    - id: deny-risk-commands\n      name: 'deny-risk-commands'\n      config:\n        rules:\n${ruleLines}\n`,
  };
}

/** 按 agent 生成部署计划列表 */
export function planAll(): DeployPlan[] {
  const rules = defaultDenyRules();
  return [
    planClaudeHook(rules),
    planClaudePermissions(),
    planCodexRules(),
    planDshPatch(rules),
  ];
}
