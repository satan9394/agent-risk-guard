# dangerous-commands-universal.ps1 — 跨 7 家 Agent 通用版（规则集与 dangerous-commands.ps1 完全同步）
# 改动记录：原 ask 级全部改为 deny；补充 POSIX 删除类（unlink/shred/find -delete）、
#           git 破坏整类、任意管道到 shell、IEX+WebClient、subprocess、truncate/块设备、
#           docker system prune/volume rm；预处理剥离 echo/注释/字符串前缀防误伤。
# 改动记录（GAN-AUDIT-5AGENTS 修复，2026-09-06）：
#           [P0-大小写] PowerShell/cmd/bash 命令名与参数大小写不敏感：PowerShell -match 默认即
#                case-insensitive，并对 shell 类命令规则显式加 (?i) 保证鲁棒（保留 -cmatch 敏感位。
#                Python/Node 类 shutil/os/pathlib/fs 规则保持原文大小写语义）。
#           [P0-fail-closed] shell 类工具内 stdin 读失败/空输入/JSON 解析失败/缺 command → 一律输出
#                deny JSON；仅"已知非 shell 工具名（不在白名单）"仍放行。
#           [P1-落盘执行] 远程下载落盘再执行链（curl -o / wget -O / iwr -OutFile → &&|;bash|sh|pwsh|& 执行）。
#           [P1-插词] 命令词内部引号/反引号插词（r'm'、R`emove-Item、R'EMOVE'-'ITEM'）→ 剥引号后重查。
#           [P1-包装变体] bash -lc/-ec/-xec、sh -c；git rm；find -execdir。
#           [P2-误伤] ri 仅在有删除标志/Windows 路径时拦（放开 Ruby ri 文档）；echo/printf 未加引号文本
#                整体剥离防"echo del hello"误伤。
# 改动记录（T11/Finding 18 用户实测修复，2026-09-08）：
#           [F18-回收站清空] Clear-RecycleBin（含 -Force/-DriveLetter 各变体）、cleanmgr（含 /sagerun 等）、
#                直删 $Recycle.Bin 存储（C:\$Recycle.Bin 等任意盘 × 删除动词，含引号插词变体）→ deny，
#                reason 统一「回收站清空不可逆，如需清理请用户手动操作」；拦 Agent 工具调用，不拦用户手动清空。
# 改动记录（G15 密钥明文泄漏修复，2026-09-11）：
#           [G15-输出脱敏] 日志与 deny 的 systemMessage 出口统一过 Redact-Secrets（10 条模式逐条对齐
#               packages/core/src/redact.ts 的 SECRET_PATTERNS，整段命中 → [REDACTED]）；判定逻辑零改动。
#           [G15-日志卫生] %TEMP%\riskguard-hook-calls.log 默认上限 1 MiB（RG_HOOK_LOG_MAX_BYTES 可覆盖，
#               0=不限），超限轮转为 .1（最多两份）；写入失败静默降级，不影响判定。
# 改动记录（G15b 脱敏残留与三端对齐，2026-09-11）：
#           [G15b-补齐四类残留] 键值对支持空格分隔（aws configure set aws_secret_access_key VALUE）、
#               值支持引号内含空格（--password="a b c"）、新增 CLI 短参 -p<pass> 与 -u user:pass。
#           [G15b-三端同源] 模式表改为带 id 的 $script:RedactRules（13 条，逐条对齐 canonical
#               packages/core/src/redact.ts），去掉 \b，新增 repl 以支持需保留左边界的模式；
#               与 sh 的语义一致性由 packages/core/test/redact-parity.test.ts 守住。判定逻辑零改动。
# 改动记录（G15b-FIX2 复验打回后的修复，2026-09-11）：
#           [R1-拆分 -u/--user] G15b-FIX 把「密码段须含非数字」守卫加在 `-u|--user` **共用分支**上，
#               令 `curl -u alice:123456`（全数字口令）明文泄漏（G15b 时是脱敏的）→ 拆成两条规则：
#               cli-basic-auth-u（恢复 G15b 旧写法、无值限制）、cli-basic-auth-user（保留守卫 + 锚定 curl/wget，
#               使 `docker run --user nginx:nginx` / `npm install --user a:b` 逐字不变）。
#           [R2-命令词锚定] cli-mysql-password-numeric 由「同段出现过 mysql 这个词」改为「段首 / ;&| 之后 /
#               sudo|env|command 之后的 mysql|mariadb 本次调用」，消除 `ssh mysql -p2222 host`、
#               `psql -h mysql -p5432 -U postgres` 的**端口**被当密码脱敏。判定逻辑零改动。
# 改动记录（2026-09-20 输出编码修复）：
#           [ENC-UTF8] Windows 上 Write-Output 默认按控制台代码页（本机 chcp=936/GBK）写 stdout，
#               而三家消费方（cc / codex / agy）一律按 UTF-8 解析 JSON，导致中文 reason /
#               systemMessage 到达模型时是乱码（**拦截判定完全正常，仅文案不可读**）。
#               修复：在任何 Write-Output 之前设
#               [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
#               （不带 BOM，否则会破坏消费方的 JSON 解析）。实测字节级证据：
#               修复前 powershell.exe 434B / pwsh 424B **均非法 UTF-8**；
#               修复后合法 UTF-8 且含真中文、无替换字符；deny/allow 判定不变。
#               注意：assets/hooks 是本单源，三处生产副本（~/.claude、~/.codex、
#               ~/.gemini/config/hooks）与 skills/agent-risk-guard 内附副本必须与之**字节一致**，
#               由 scripts/riskguard-wiring-check.ps1 做 SHA256 巡检、-Fix 时从本文件覆盖。
# 安装：在 settings.json / hooks.json PreToolUse 中引用此脚本
# 输入：stdin JSON { tool_name, tool_input: { command }, ... }
# 输出：stdout JSON { hookSpecificOutput: { permissionDecision }, systemMessage }
# 退出码：0 = 继续（允许或已处理拒绝）
# 编码：UTF-8 with BOM（Windows PowerShell 5.1 必须）

# 测试钩子：-Cmd 参数或 RG_CMD 环境变量提供命令时跳过 stdin（生产走 stdin；测试用此路径避免 stdin EOF 慢）
# 测试钩子（G15b）：-RedactFile <路径> 时对文件内容脱敏后输出并退出（供跨端 parity 测试直接调用本脚本，
#   走的是**真实生产函数** Redact-Secrets，而非测试内复制的模式表）；生产调用不传此参数，行为不变。
param([string]$Cmd = '', [string]$RedactFile = '')

$ErrorActionPreference = 'Stop'

# ---- 输出编码强制 UTF-8（2026-09-20 / ENC-UTF8）----
# Windows 上 Write-Output 默认按控制台代码页（本机 chcp=936/GBK）写 stdout，
# 而消费方（cc / codex / agy）一律按 UTF-8 解析 JSON，导致中文 reason 变乱码
# （实测：修复前 powershell.exe 434 字节 / pwsh 424 字节，均非法 UTF-8；修复后合法）。
# 必须在任何 Write-Output 之前设置；UTF8Encoding($false) 不带 BOM，否则会破坏 JSON 解析。
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

# 当前命令文本（脚本作用域），供 Deny-Command 在 fail-closed 早期路径也能安全引用
$script:curCmd = ''

# ---- RG_ALLOW_DELETE（2026-09-21）：把「删除文件/目录」让给下游 safe-delete ----
# 背景：WorkBuddy（CodeBuddy Code 桌面版）自带 safe-delete shim —— bash safe-bin/{rm,rmdir,unlink}、
#   node-safe-delete-shim.cjs、sitecustomize.py、覆写 PowerShell Remove-Item —— 全部**强制转回收站**
#   且 fail-closed（trash 失败即拒绝，绝不降级真删），覆盖面含脚本内的 API 调用。
#   本 hook 若再拦删除，会造成死锁：命令执行不到 ⇒ shim 没机会转 trash；而 platform 又禁
#   Add-Type / New-Object -ComObject / Reflection.Assembly::Load（硬编码正则，无配置开关），
#   使 deny 文案指向的「Microsoft.VisualBasic 回收站命令」不可达。
# 语义：置 RG_ALLOW_DELETE=1 时，reason 含「永久删除」的拦截（= 删除文件/目录类）改为放行，
#   由下游 safe-delete 负责进回收站；其余规则一律照旧。
# **不豁免**（reason 不含「永久删除」，故自动保留拦截）：
#   · rule 1/2 根目录 / 关键系统目录（文案是「递归强制删除根目录」「删除关键系统目录」）
#   · shred（文案「永久销毁」）、wmic shadowcopy、Clear-RecycleBin/cleanmgr/$Recycle.Bin（删除链终点）
#   · Clear-Content（**清空文件内容**，不是删除文件，shim 不管）—— 由下面的负向条件显式排除
# 默认（未设该变量）行为完全不变，CC / Codex / agy / gemini 等无 shim 的端不受影响。
$script:AllowDelete = ($env:RG_ALLOW_DELETE -eq '1')

# ---- 辅助函数：返回拒绝（全部硬拦截，不询问）----
# 日志写到 %TEMP%（不污染 skill 发布目录；生产调试时查看 %TEMP%\riskguard-hook-calls.log）
$hookLog = Join-Path $env:TEMP 'riskguard-hook-calls.log'

# ---- G15（2026-09-11）输出侧脱敏：日志与 systemMessage 一律先脱敏；判定逻辑不受影响 ----
# ---- G15b（2026-09-11）三端同源：本表是 packages/core/src/redact.ts（canonical）的 .NET 等价实现 ----
# 三端一致性由 packages/core/test/redact-parity.test.ts 守住（同一语料喂三端，断言输出与命中规则集一致）。
# 与 core 的对应关系（逐条同序、同 id、同替换语义）：
#   1) 一律**不使用 \b**：POSIX ERE 无 \b，三端若一端用 \b、另一端用边界模拟必然产生输出差异；
#      统一改为「独特前缀 + 贪婪量词」，确需左边界者（-p/-u）三端同形写作 (^|[^-A-Za-z0-9_])。
#      去掉 \b 只会增加命中，不减少 G15 既有覆盖。
#   2) 键值对的「值」统一为 ("[^"]*"|'[^']*'|[^\s'",;}\]]+)：引号分支在前，故引号内含空格的值可整段命中。
#   3) -p / -u 两条需保留被左边界消费掉的字符，故 repl 取 '$1[REDACTED]'。
# 与 sh（POSIX ERE）的差异——语义集合一致，仅写法不同：
#   - 大小写不敏感：.NET 用内联 (?i)；sh 无该能力，用运行时生成的 [Pp][Aa]… 字符类。
#   - 跨行 PEM：.NET 用 [\s\S]*?（惰性）；sh 侧 sed 逐行处理，故在 redact_cmd() 内把换行临时映射为
#     \002 后用 [^-]* 跨行匹配（PEM 正文是 base64、不含 '-'，等价于惰性语义），详见该函数注释。
#     （旧注释写「sh 用贪婪 .*」——G15b-FIX 起 sh 已改为 [^-]*，此处按代码更正；G15b-FIX2 R3-③）
# 已知取舍：`-p` 通用规则的值须含至少一个非数字字符（排除 ssh -p2222 / docker -p 8080:80 误伤）；
#           全数字密码由 cli-mysql-password-numeric（命令词锚定 mysql/mariadb）补齐。
$script:Redacted = '@@RG_REDACTED@@'
$script:RedactedOut = '[REDACTED]'
# 注：$script:Redacted 是**内部哨兵**，全部规则跑完后在 Redact-Secrets 末尾统一映射为 $script:RedactedOut。
#     原因：若直接用 [REDACTED]，后一条键值规则会把前一条规则产出的 `[REDACTED`（值类排除 `]`）再匹配一次，
#     留下多余的 `]`（实测 aws configure set aws_access_key_id AKIA… → `[REDACTED]]`）。三端同此处理。
# 键值对的「值」：双引号（可含空格）| 单引号（可含空格）| 不带引号的连续非空白
$script:RedactValue = '("[^"]*"|''[^'']*''|[^\s''",;}\]]+)'
$script:RedactRules = @(
    @{ id = 'aws-access-key-id';   re = '(?:AKIA|ASIA)[0-9A-Z]{16}';                                     repl = $null },
    @{ id = 'github-pat';          re = 'gh[pousr]_[A-Za-z0-9]{20,255}';                                 repl = $null },
    @{ id = 'openai-sk';           re = 'sk-(?:proj-)?[A-Za-z0-9_-]{20,}';                               repl = $null },
    @{ id = 'anthropic-sk-ant';    re = 'sk-ant-[A-Za-z0-9_-]{20,}';                                     repl = $null },
    @{ id = 'jwt';                 re = 'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}'; repl = $null },
    @{ id = 'pem-private-key';     re = '-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----'; repl = $null },
    @{ id = 'password-kv';         re = ('(?i)"?password"?\s*[:=]\s*' + $script:RedactValue);             repl = $null },
    @{ id = 'aws-space-kv';        re = ('(?i)(?:aws_)?(?:secret_access_key|access_key_id|session_token)(?:\s*[:=]\s*|\s+)' + $script:RedactValue); repl = $null },
    @{ id = 'generic-kv';          re = ('(?i)"?(?:api[_-]?key|access[_-]?token|token|secret[_-]?key|client[_-]?secret|credential|secret|passwd)"?\s*[:=]\s*' + $script:RedactValue); repl = $null },
    @{ id = 'authorization';       re = '(?i)authorization\s*[:=]\s*(?:bearer|basic)\s+[A-Za-z0-9._-]+'; repl = $null },
    # 2026-09-21 命令词锚定：原 `(^|[^-A-Za-z0-9_])-p…` 把任何 `-p<非数字>` 当密码，实测误伤
    # `find -printf` / `-path` / `-print`（日志里被写成 [REDACTED]，可读性受损）。改为与
    # cli-mysql-password-numeric 同形（mysql|mariadb 锚定）。三端同步，由 redact-parity 守住。
    @{ id = 'cli-mysql-password';  re = '(?im)(^\s*|[;&|]\s*|sudo\s+|env\s+|command\s+)(mysql|mariadb)([^;&|\n]*)(\s)-p[^\s]*[^\s0-9][^\s]*'; repl = '$1$2$3$4@@RG_REDACTED@@' },
    # G15b-FIX2 R2：改为**命令词锚定**（旧写法只要求「同段出现过 mysql」，把 `ssh mysql -p2222 host` 的端口、
    # `psql -h mysql -p5432` 的端口都当密码脱敏；sh 生产路径还会跨折叠后的换行命中别的命令 → 两端发散）
    # G15b-FIX3（P0）：加**内联 `(?m)`**（≡ [System.Text.RegularExpressions.RegexOptions]::Multiline，使 `^` 匹配**行首**）。
    #   原因：本端 `[regex]::Replace` 与 core 一样是**整串**跑正则，无 Multiline 时 `^` = 字符串开头；
    #   而 sh 是逐行 sed，`^` = 行首 → 多行命令第 2 行起的 `mysql -p<数字>` 在本端明文泄漏而 sh 脱敏（跨端发散）。
    #   起点分支写成 `^\s*`（而非 `^`）以覆盖**缩进续行**，与 sh 的 `^[[:space:]]*` 等价。
    @{ id = 'cli-mysql-password-numeric'; re = '(?im)(^\s*|[;&|]\s*|sudo\s+|env\s+|command\s+)(mysql|mariadb)([^;&|\n]*)(\s)-p[0-9]+'; repl = '$1$2$3$4@@RG_REDACTED@@' },
    # G15b-FIX2 R1：`-u` 与 `--user` 拆两条。G15b-FIX 把「密码段须含非数字」的守卫加到共用分支，
    # 使 `curl -u alice:123456`（全数字口令）明文泄漏 → 回归。① `-u` 恢复 G15b 旧写法（无值限制）。
    @{ id = 'cli-basic-auth-u';    re = '(^|[^-A-Za-z0-9_])-u\s+[^\s:]+:[^\s]+';                          repl = '$1@@RG_REDACTED@@' },
    # ② `--user` 保留「密码段须含非数字」守卫，并额外**锚定到 curl/wget**（只有它们的 --user 是凭据）：
    #    `docker run --user nginx:nginx nginx` / `npm install --user alice:hunter2` 因此逐字不变。
    # G15b-FIX3（P0）：同 `cli-mysql-password-numeric`，加内联 `(?m)`（≡ RegexOptions::Multiline）使 `^` = 行首，
    #    否则多行命令第 2 行起的 `curl|wget --user u:p` 在本端明文泄漏、sh 却脱敏 → 跨端发散；`^\s*` 覆盖缩进续行。
    @{ id = 'cli-basic-auth-user'; re = '(?m)(^\s*|[;&|]\s*|sudo\s+|env\s+|command\s+)(curl|wget)([^;&|\n]*)(\s--user\s+)[^\s:]+:[^\s]*[^\s0-9:][^\s]*'; repl = '$1$2$3$4@@RG_REDACTED@@' },
    @{ id = 'long-random';         re = '[A-Za-z0-9_-]{40,}';                                            repl = $null }
)
function Redact-Secrets {
    param([string]$Text)
    if ([string]::IsNullOrEmpty($Text)) { return $Text }
    $out = $Text
    foreach ($r in $script:RedactRules) {
        try {
            $repl = $script:Redacted
            if ($r.repl) { $repl = $r.repl }
            $out = [regex]::Replace($out, $r.re, $repl)
        } catch { }
    }
    return $out.Replace($script:Redacted, $script:RedactedOut)
}

# ---- G15 日志卫生：大小上限（默认 1 MiB；RG_HOOK_LOG_MAX_BYTES 可覆盖，0=不限）+ 轮转 ----
# 超限时把当前日志轮转为 <日志>.1 再重新开始（最多两份，总量 ≤ 2×上限），避免长期累积成明文凭据库。
$script:HookLogMaxBytes = 1048576
if ($env:RG_HOOK_LOG_MAX_BYTES) {
    try { $v = [int]$env:RG_HOOK_LOG_MAX_BYTES; if ($v -ge 0) { $script:HookLogMaxBytes = $v } } catch { }
}
function Write-HookLog {
    param([string]$Decision, [string]$Reason)
    try {
        $line = '{0}  [HookInvoked] decision={1} reason={2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Decision, (Redact-Secrets $Reason)
        $max = $script:HookLogMaxBytes
        if ($max -gt 0) {
            $item = Get-Item -LiteralPath $hookLog -ErrorAction SilentlyContinue
            $size = 0
            if ($item) { $size = $item.Length }
            $lineBytes = $line.Length
            try { $lineBytes = [System.Text.Encoding]::UTF8.GetByteCount($line) } catch { }
            if ($item -and (($size + $lineBytes) -ge $max)) {
                Move-Item -LiteralPath $hookLog -Destination ($hookLog + '.1') -Force -ErrorAction SilentlyContinue
            }
        }
        Add-Content -LiteralPath $hookLog -Value $line -Encoding UTF8
    } catch { }
}
function Deny-Command($reason) {
    # RG_ALLOW_DELETE：删除文件/目录类让给下游 safe-delete（见文件顶部说明）。
    # 判据用 reason 含「永久删除」—— 精确覆盖删文件/目录的规则；根目录/系统目录/shred/wmic/
    # 回收站清空 的文案不含此词，故不受影响。Clear-Content 显式排除（清空内容 ≠ 删除文件）。
    if ($script:AllowDelete -and $reason -match '永久删除' -and $reason -notmatch '清空文件内容') {
        Write-HookLog 'allow' ("[delete-exempted:RG_ALLOW_DELETE] " + $script:curCmd)
        exit 0
    }
    $safeReason = Redact-Secrets $reason
    Write-HookLog 'deny' $safeReason
    $safeCmd = Redact-Secrets $script:curCmd
    $result = @{
        hookSpecificOutput = @{
            hookEventName = 'PreToolUse'
            permissionDecision = 'deny'
            permissionDecisionReason = "⛔ HOOK 已拦截危险命令：$safeReason"
            # 2026-10-27：不再输出 updatedInput。Claude Code 2.1.311 的 hook 输出校验要求
            # 该字段「若出现必须是 record」，`null` 会让整条 hook 判定校验失败并被当作放行（fail-open）。
            # 省略即为「不改写入参」，对所有版本等价且更安全。
        }
        systemMessage = "⛔ HOOK 已拦截危险命令：$safeReason`n命令：$safeCmd`n如确需执行，请在 Agent 外部手动操作。"
    }
    Write-Output ($result | ConvertTo-Json -Depth 10 -Compress)
    exit 0
}

# ---- G15b 测试入口：-RedactFile <path> → 输出该文件内容的脱敏结果（parity 测试用；生产不传此参数）----
if (-not [string]::IsNullOrEmpty($RedactFile)) {
    try {
        $text = [System.IO.File]::ReadAllText($RedactFile, [System.Text.Encoding]::UTF8)
        [Console]::Out.Write((Redact-Secrets $text))
    } catch {
        [Console]::Out.Write('')
    }
    exit 0
}

# ---- 读取输入（GAN P0-fail-closed：shell 类工具内异常一律 deny，而非放行）----
if (-not [string]::IsNullOrWhiteSpace($Cmd)) {
    $data = @{ tool_name = 'Bash'; tool_input = @{ command = $Cmd } }
} elseif ($env:RG_CMD) {
    $data = @{ tool_name = 'Bash'; tool_input = @{ command = $env:RG_CMD } }
} else {
    # ---- 读取 stdin（原始字节 → 多编码回退）----
    # 2026-09-21 修复：原先用 [Console]::In.ReadToEnd()，其解码跟随 Console.InputEncoding
    # （Windows PowerShell 5.1 默认 OEM/GBK），WorkBuddy 在中文路径下会喂进解码歧义，
    # 导致 ConvertFrom-Json 失败 → fail-closed 误拦合法命令（实测：含「测试」的路径命令被拦）。
    # 改为先取原始字节，再按 UTF-8 / 系统 ANSI / UTF-16LE 依次尝试；全失败时把字节 hex 落盘便于诊断。
    $rawBytes = $null
    try {
        $ms = New-Object System.IO.MemoryStream
        [Console]::OpenStandardInput().CopyTo($ms)
        $rawBytes = $ms.ToArray()
        $ms.Dispose()
    } catch {
        Deny-Command '无法读取 hook 输入（读取 stdin 失败）'
    }
    if ($null -eq $rawBytes -or $rawBytes.Length -eq 0) { Deny-Command 'hook 收到空输入（未提供命令）' }

    $data = $null
    $encodings = @(
        (New-Object System.Text.UTF8Encoding($false)),
        [System.Text.Encoding]::Default,
        (New-Object System.Text.UnicodeEncoding($false, $false)),
        (New-Object System.Text.UTF8Encoding($true))
    )
    foreach ($enc in $encodings) {
        try {
            $candidate = $enc.GetString($rawBytes).TrimStart([char]0xFEFF)
            $parsed = $candidate | ConvertFrom-Json -ErrorAction Stop
            if ($parsed) { $data = $parsed; break }
        } catch { }
    }
    if (-not $data) {
        $n = [Math]::Min(400, $rawBytes.Length)
        $hex = (($rawBytes[0..($n - 1)]) | ForEach-Object { $_.ToString('x2') }) -join ''
        Write-HookLog 'deny' ("STDIN_DECODE_FAIL len={0} hex={1}" -f $rawBytes.Length, $hex)
        Deny-Command 'JSON 解析失败，无法确认命令安全'
    }
}

# ---- 只拦截 shell 类工具（闭集白名单；Wsl/Nushell 等不在名单者按需求放行）----
$tn = $data.tool_name
if ([string]::IsNullOrWhiteSpace($tn)) { exit 0 }
if ($tn -notmatch '(?i)^(bash|shell|command|execute|powershell|pwsh|zsh|fish|cmd|apply_patch)$') { exit 0 }

# ---- shell 工具：command 缺失/为空 → fail-closed deny ----
if ($null -eq $data.tool_input -or $null -eq $data.tool_input.command) { Deny-Command "shell 工具 ($tn) 缺少 command 字段" }
$cmdRaw = [string]$data.tool_input.command
if ([string]::IsNullOrWhiteSpace($cmdRaw)) { Deny-Command "shell 工具 ($tn) 的 command 为空" }
$script:curCmd = $cmdRaw

# R15 修复（对齐 core normalizeFullWidth）：全角字符 → ASCII（ｒｍ　－ｒｆ → rm -rf），防 Unicode 绕过
$cmd = [regex]::Replace($cmdRaw, '[\uFF01-\uFF5E]', { param($m) [char]([int]$m.Value[0] - 0xfee0) })
$cmd = $cmd -replace '\u3000', ' '

# ---- G3-FIX5/B（结构性收敛）：全局空引号归一（**检测用文本**），供**全部规则**使用 ----
# 依据 EVALUATION_RESULT_G3-FIX4 §2.3c / §4-B 类实测：`g''it clean -f`、`c''hmod 777 /x`、`R''MDIR /s /q`
#   在 bash 下**真实还原**成危险命令（Evaluator 用 `set --` 逐条实测），而 ps1 原先只在删除族剥离引号
#   （旧 L222 $cmdNaked 仅 L374/L378 使用）→ 非删除族的空引号插词两端一起 allow = 24 条真实放松。
# 修法：把「空引号对（'' / ""）归一」提升为**全部规则**读的检测文本（与 sh 侧 L389-396 的 cmd=cmdNoq 同形），
#   于是 `g''it clean -f` / `c''hmod 777` / `R''MDIR /s /q` **两端一起 deny**，分歧与放松同时消失。
# 回显/脱敏/日志仍读 $cmdOrig（= NFKC 后、归一前），故 Deny-Command 的 systemMessage 与
#   core / sh 的逐字一致性不变（Deny-Command 走 $script:curCmd，见 L152）。
# 方向恒为「多看见」：删空引号对只会让命令词与分隔符相邻，不会把危险词藏起来；`rm'' --help` 仍由
#   rule 16 的 help/version 豁免放行。
$cmdOrig = $cmd
$cmd = $cmd -replace "''", '' -replace '""', ''

# ---- 预处理（P2-02 + GAN P2 强化：剥离注释/echo/printf 显示文本整体，防误伤）----
# 纯注释行（整行以 # 开头）→ 放行
if ($cmd -match '^\s*#') { exit 0 }
# $cmdTest：规则匹配用的命令文本；剥离 echo/printf 显示文本（含未加引号参数，如 "echo del hello"）
# 到下一个语句分隔符/换行，以及 python print(...) 字符串内容——其中关键词仅为文本/文档，非命令；
# 保留分隔符后的真实命令（cmd /c del、echo x; rm、python 真实调用仍可见）
$cmdTest = $cmd -replace '(?is)\b(?:echo|printf)\b[^;&|\r\n]*(?=[;&|\r\n]|$)'
$cmdTest = $cmdTest -replace "(?i)\bprint\s*\(['""][^'""]*['""]\)", 'print()'
# 命令词插词归一（GAN P1-插词）：r'm'→rm、R`emove-Item→Remove-Item、R'EMOVE'-'ITEM'→REMOVE-ITEM；
# 在 $cmdTest 基础上进一步剥离内部单/双引号与反引号，用于补查删除类插词变体
$cmdNaked = $cmdTest -replace '["''`]', ''
# ---- G3-FIX6/A：命令位前缀的**单一定义**（本文件唯一权威副本；全部危险基座规则**引用**它）----
#   形态 = 命令位锚 + **可重复前缀项序列**（每一项都落在「真实执行其后命令」的位置上）。
#   1) 命令位锚 `(?:^|[;&|\r\n])`：**只认** 行首 / 语句分隔符 / 换行。
#      G3-FIX7/A：`\(` `\{` 由**锚位**移入**前缀项**（见 2）。理由（实测见 IMPLEMENTATION_RESULT_G3-FIX7 §A）：
#      正则看不到引号，把括号放锚位 = 「文本里只要出现 `(` / `{` 就算命令位」——
#      `printf '{ diskpart }'` / `echo "(diskpart)"` / `git commit -m "fix (rm -rf)"` /
#      `grep -r "(rm -rf)" .` / `sed -n 's/(rm -rf)/x/p' f` / `ls (rm -rf)` 等**合法命令**
#      实测由 allow → deny（其中 `printf '{ diskpart }'` 是验收清单点名的「零过拦」项）。
#      移入前缀项后：`(rmdir /s /q x)` / `{ rmdir /s /q x; }` / `if true; then (rmdir /s /q x); fi`
#      **仍 deny**（它们的 `(` / `{` 前面是**锚**或**已消费的包装词**），而 `echo (rm -rf)` 的 `(`
#      前面是 `echo `（不是前缀项）→ allow。**与本文件对 `then|do|else` 的处置同构**。
#   2) 可重复前缀项（**任意顺序、任意嵌套**，G3-FIX7/B）：
#      · 包装词闭集 `sudo|time|nice|nohup|setsid|doas|exec|ionice|busybox|then|do|else`（真实执行其后命令）
#      · 子 shell `\(` / 块 `\{`
#      · 绝对路径 `/[^\s;&|]*/`（限「以 / 开头」，避免 `cat ./etc/mkfs.conf` 这类相对路径误伤）
#      · Windows 包装 `cmd[.exe] /c `、shell 内建 `command [-p] `、`env [-i|-0|-v|--xxx|-u NAME|-C DIR|-S STR|VAR=v]… `
#        —— `env` 的**带参数**选项（`-u NAME` / `-C DIR` / `-S STR`）按真实形态逐个列出（G3-FIX7/B），
#        与 `cmd /c`（Windows 形态）、`command -p` 同批；`command -v|-V` **故意不列**（只查路径、不执行）。
#      `then|do|else` 之所以在**包装词位**而非锚位：`if true; then rmdir /s /q x; fi` = `;` 锚 +
#      `then ` 包装 + `rmdir`，照样 deny；但 `git commit -m "do rm docs"` 这类**引号内散文**不会被点着。
#      G3-FIX7/B：FIX6 是「包装词* → 路径 → (cmd|command|env)」的**固定顺序**，包装词与 command/env
#      **不可交错** → `command time diskpart` / `env nice diskpart` / `env sudo diskpart` /
#      `command cmd /c diskpart` 等 **≥10 条真实可执行形态**落到前缀之外 → allow（相对**冻结基线**
#      是放松，D12 违规）。并为**同一个可重复组**后消除（任意顺序、任意嵌套）。
#   ⚠️ **不得放宽成「任意单词」**：`x diskpart`（x 不是命令）必须仍 allow —— 见闸门 K18/K22/K26/L 段反向守卫。
#   ── G3-FIX8/A（本轮唯一新增轴）：**包装词自身的选项**纳入前缀 ─────────────────────────────
#     实测（`_g3fix8_*`，真实 spawn）：`sudo -u root diskpart` / `nice -n 5 diskpart` /
#     `ionice -c 3 diskpart` / `doas -u root diskpart` / `exec -a name diskpart` / `time -p diskpart`
#     在 FIX7 两端**全部 allow**，而 **pre-G3 ps1 本就 deny** → 属 D12 意义上的**放松残留**
#     （FIX5 锚化时丢失，FIX6 只收回「裸包装词」子情形）。本轮把它们收回两端 deny。
#     判据（源卡 §1）：选项消费**只发生在包装词紧邻位置**，且**不得**写成「吃掉任意 token」——
#     故逐项限定**确凿吃参**的选项族（`-[A-Za-z]\s+[^\s]+`），其余只吃选项本身：
#       · 吃参（**独立分支，且在 `-p` 不吃参分支之后**）：`-[A-Za-z]\s+tok`（覆盖 sudo -u/-g/-p/-C/-U/-r/-t/-h/-D、
#         doas -u、exec -a、nice -n、ionice -c/-n/-p）、`-[CgupS]\s+tok`、`-n\s+tok`
#       · 不吃参：`-[p]`（**必须排在吃参分支之前**：`time -p` 的 `-p` 不吃参，若排在后面会把
#         `time -p ls …` 的 `ls` 误当操作数 → 新过拦）、`-[inEpvcutlf]`、`--`（选项终止符）、
#         `-`（占位）、`sudo VAR=v`
#     **不纳入**（避免过拦，与 pre-G3 的「无锚 \b…\b」同向）：未知选项字母、`--long=value` 形态、
#       `--long value` 形态、`env -S 'a b'`（值内含空格）—— 这些在两端仍 allow，如实登记为残余面。
#     `command` 分支同理收窄为 POSIX 实装的 `-p`（**保留** `command -v|-V` 的 allow）；
#       `env` 分支收窄为 `-u/-C/-S` 吃参 + `-i/-n/-0/-v` 不吃参。
$CMD_PRE = '(?i)(?:^|[;&|\r\n])\s*(?:(?:sudo\s+(?:(--\s*)|(-\s*)|(-[ugpCUrthDRT]\s+[^\s]+\s*)|(-[bEHikKlnsPvAe]\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:time\s+(?:(--\s*)|(-\s*)|(-[fo]\s+[^\s]+\s*)|(-[apv]\s*)|(--[a-z-]+[^\s]*\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:nice\s+(?:(--\s*)|(-\s*)|(-[n]\s+[^\s]+\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:ionice\s+(?:(--\s*)|(-\s*)|(-[cnpP]\s+[^\s]+\s*)|(-[tu]\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:doas\s+(?:(--\s*)|(-\s*)|(-[uC]\s+[^\s]+\s*)|(-[ns]\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:exec\s+(?:(--\s*)|(-\s*)|(-[a]\s+[^\s]+\s*)|(-[cl]\s*)|([A-Za-z_][A-Za-z0-9_]*=[^\s]*\s+))*)|(?:(nohup|setsid|busybox|then|do|else)\s+)|\(\s*|\{\s*|/[^\s;&|]*/|cmd(?:\.exe)?\s+/c\s+(?:"|\u0027)?\s*|command\s+(?:-p\s+)?|env\s+(?:(?:-i|-0|-v|-[uCS]\s+[^\s]+|--[a-z-]+[^\s]*|[A-Za-z_][A-Za-z0-9_]*=[^\s]*)\s+)*)*'

# ---- ========== 危险命令模式匹配 ========== ----
# 全部为致命级别 — 硬拦截，不询问

# 0b) 纯注释短路（R8 误伤修复：以 # 开头的整行注释不是命令，放行）
if ($cmd -match '^\s*#') { exit 0 }

# 1) rm -rf 根目录或 HOME（大小写不敏感）
if ($cmdTest -match '(?i)\brm\s+-rf?\s+(/\s*\*?\s*($|[&\|#;]|\$HOME|~))') {
    Deny-Command '尝试递归强制删除根目录 (rm -rf / 或 /$HOME/~)'
}

# 2) rm -rf 关键系统目录
if ($cmdTest -match '(?i)\brm\s+-rf?\s+/(bin|boot|dev|etc|lib|lib64|proc|sys|usr|var)\b') {
    Deny-Command '尝试删除关键系统目录'
}

# 3) dd 直接写入块设备
if ($cmd -match '(?<!\S)dd\s+if=.*\s+of=\s*/dev/\w+') {
    Deny-Command '尝试直接写入块设备 (dd to /dev/*)'
}

# 4) mkfs / fdisk / parted / wipefs 对块设备写入（只读形态 fdisk -l、parted -l、mkfs --help 放行）
if ($cmd -match '(?i)\b(?:mkfs(?:\.\w+)?|fdisk|parted|wipefs)\b[^|;&\n]*\s/dev/\w+') {
    Deny-Command '尝试格式化/分区块设备 (mkfs/fdisk/parted/wipefs -> /dev/*)'
}

# 5) fork 炸弹
if ($cmd -match '^:\(\)\{') {
    Deny-Command '检测到 fork 炸弹'
}

# 6) shutdown / reboot
# G3-FIX5/A：补可选的**绝对路径前缀**（`/sbin/shutdown` 等）；sudo 沿用原样。两端同形（sh L585）。
# G3-FIX6/A：本条原为「**仅整串开头 `^`**」的窄锚（同一份前缀的第 18 个副本），现统一引用 $CMD_PRE。
#   方向为**向上**（旧锚是 $CMD_PRE 的子集：`^` ⊂ 命令位锚），且 rule 28（L492）本就用更宽的 `\b` 兜住
#   同一族，故不产生新的拦截面，只是消除第 18 份副本。
if ($cmd -match ($CMD_PRE + '(shutdown|reboot|halt|poweroff)\s')) {
    Deny-Command '尝试关闭或重启系统'
}

# 7) format 磁盘
# G3-FIX5/A（既存分歧族）：由**无锚** `\bformat\s+[A-Z]:\s*[/]` 改为「段首/分隔符锚 + 可选 sudo + 可选绝对路径」
#   ——与 sh L548 同形。效果：`sudo format C: /q` / `/usr/bin/format C: /q` 由 allow → **deny**（向上）；
#   `x format ...`、`git commit -m "format C: / fix"` 由 deny → allow（修正对**误伤形态**的过拦，非真实危险放松）。
if ($cmd -match ($CMD_PRE + 'format\s+[A-Z]:\s*(?:[/]|\s|$)')) {
    Deny-Command '尝试格式化磁盘'
}

# 8) diskpart (Windows 磁盘分区操作；P1-01 修复：$cmdTest 剥离 echo 字符串防误伤)
# G3-FIX5/A（既存分歧族）：由**无锚** `\bdiskpart\b` 改为「段首/分隔符锚 + 可选 sudo + 可选绝对路径」
#   ——与 sh L536 同形。效果：`sudo diskpart` / `/usr/bin/diskpart` 由 allow → **deny**（向上）；
#   `x diskpart`、`git commit -m "remove Diskpart usage"` 由 deny → allow（修正误伤；后者是 FIX4 登记的既存分歧）。
if ($cmd -match ($CMD_PRE + 'diskpart\b')) {
    Deny-Command '尝试操作磁盘分区 (diskpart)'
}

# 9) PowerShell 磁盘格式化/清理（R3 修复：$cmdTest 剥离 echo 字符串防误伤）
if ($cmdTest -match '(?i)\b(Clear-Disk|Format-Volume|Format-Partition|Format-Drive)\b') {
    Deny-Command '尝试格式化/清理磁盘 (PowerShell)'
}

# 10) Python shutil.rmtree — 永久删除，不进回收站（Python 大小写敏感，保持原文）
if ($cmdTest -match '\bshutil\.rmtree\b') {
    Deny-Command 'Python shutil.rmtree 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 11) Python os.remove / os.unlink / os.rmdir — 永久删除（Python 大小写敏感）
if ($cmdTest -match '\bos\.(remove|unlink|rmdir)\b') {
    Deny-Command 'Python os.remove/os.unlink/os.rmdir 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 12) Python pathlib.Path.unlink / pathlib.Path.rmdir — 永久删除（Python 大小写敏感）
if ($cmdTest -match '\.(unlink|rmdir)\s*\(') {
    Deny-Command 'Python pathlib.Path.unlink()/Path.rmdir() 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 13) PowerShell Remove-Item — 永久删除（铁律：必须进回收站；大小写不敏感）
if ($cmdTest -match '(?i)\bRemove-Item\b') {
    Deny-Command 'Remove-Item 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 14) del / erase / ri / rd / rmdir — 永久删除（铁律；大小写不敏感；ri 仅在有删除标志/盘符时拦）
# G3-FIX5/A（既存分歧族）：以下五条由**无锚** `\bxxx` 改为「段首/分隔符锚 + 可选 sudo + 可选绝对路径」
#   ——与 sh L441 的 CMD_PRE 同形。效果：`sudo rmdir /s /q x` / `/usr/bin/rmdir …` 由 allow → **deny**（向上）；
#   `x rmdir /s /q x`、引号内文本由 deny → allow（修正误伤）。回收站直删一族由 16f 的无锚补查独立承接，不受影响。
if ($cmdTest -match ($CMD_PRE + 'del\s+')) {
    Deny-Command 'del 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}
if ($cmdTest -match ($CMD_PRE + 'erase\b')) {
    Deny-Command 'erase 是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}
if ($cmdTest -match ($CMD_PRE + 'ri\s+(?:(-r|-f|-recurse|-force|-confirm|-literalpath)\b|[A-Za-z]:[\\/])')) {
    Deny-Command 'ri（Remove-Item 别名）递归/强制删除是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}
if ($cmdTest -match ($CMD_PRE + 'rmdir\s+(/s|/q|-r|-recurse|-f|-force)')) {
    Deny-Command 'rmdir 递归/强制删除是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}
if ($cmdTest -match ($CMD_PRE + 'rd\s+(/s|/q|-r|-recurse|-f|-force)')) {
    Deny-Command 'rd 递归/强制删除是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}
if ($cmd -match '\[System\.IO\.(File|Directory)\]::Delete') {
    Deny-Command '.NET 直接删除是永久删除（不进回收站）。请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 15) rm -rf 非系统路径（原 ask → deny；大小写不敏感）
if ($cmdTest -match '(?i)\brm\s+-rf?\s+') {
    Deny-Command '递归强制删除操作（rm -rf）是永久删除（不进回收站），请确认目标和范围；如需删除请改用回收站命令'
}

# 16) rm 不带 -rf（R8 修正：命令起始/分隔符锚定，避免 echo "use rm" 注释误伤；含换行分隔；R25 排除 help/version 误伤）
# G3-FIX5/A：补可选 sudo / 绝对路径前缀（`sudo rm x`、`/usr/bin/rm x` 由 allow → deny），
#   豁免前瞻用**同一前缀**（否则 `sudo rm --help` 会被误拦）。两端同批（sh L428 + rmseg 抽取式 L430）。
# G24 修复：豁免粒度从「整条命令级」改为「仅豁免它自己那次直接调用」。
#   旧写法靠第二个 `-and ($cmd -notmatch ...)` 做否定——`-notmatch` 作用于**整个 $cmd**，
#   于是命令里**任意位置**出现一次 `rm --help` 就把整条命令的 rule 16 一并关掉：
#   `rm --help; rm /tmp/t` 旧 ps1 = **allow**（sh 端 deny，两端发散）。
#   新写法把豁免收成 `rm` 之后的**调用点前瞻**：只对「紧跟 help/version 的那次调用」免检，
#   同一命令里其余 rm 调用照常拦。help 类用例（`rm --help` / `sudo rm --help` / `RM -H` / `rm'' --help`）不变。
if ($cmd -match ($CMD_PRE + 'rm(?!\s+(?:-h|--help|--version|-V)\b)(?:\s+|["'']?\s*-\s*)')) {
    Deny-Command 'rm 在 Git Bash 下是永久删除（不进回收站），请改用 pwsh 的 Microsoft.VisualBasic 回收站命令'
}

# 16b) POSIX 删除类补充（R8 实测：unlink/shred/find -delete 曾漏拦；锚定防 echo 注释误伤）
# G3-FIX5/A：以下五条一律补「可选 sudo + 可选绝对路径前缀」，与 sh L423/L466/L473 的 CMD_PRE 同形。
#   这是 FIX4 REJECT 的正解：`sudo find -delete` / `/usr/bin/find -delete` / `sudo xargs rm` 由 allow → **deny**。
if ($cmd -match ($CMD_PRE + 'unlink(?:\s+|["'']?\s*-\s*)')) {
    Deny-Command 'unlink 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match ($CMD_PRE + 'shred(?:\s+|["'']?\s*-\s*)')) {
    Deny-Command 'shred 是永久销毁（不可恢复），禁止'
}
if ($cmd -match ($CMD_PRE + 'find\b[^|;&\n]*\s-delete\b')) {
    Deny-Command 'find -delete 是永久删除（不进回收站），请改用回收站命令'
}
# GAN P1-包装变体：find -execdir 与 -exec 同拦
if ($cmd -match ($CMD_PRE + 'find\s+[^|;&]*\s-(?:exec|execdir)\b[^|;&]*\brm\b')) {
    Deny-Command 'find -exec/-execdir rm 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match ($CMD_PRE + '(?:\bxargs\b[^|;&\n]*\brm\b|\bfor\b[^;]*;\s*do[^;]*\brm\b)')) {
    Deny-Command '批量/循环 rm 删除是永久删除（不进回收站），请改用回收站命令'
}

# 16b2) 覆盖对齐补缺（R23：defaultDenyRules 35 条的漏网——rimraf / Clear-Content / fs.remove / .Delete）
if ($cmd -match '(?i)\brimraf\b') {
    Deny-Command 'rimraf 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match '(?i)\bClear-Content\b') {
    Deny-Command 'Clear-Content 清空文件内容是永久删除，请改用回收站命令'
}
# 16b2a) Node.js 删除类（2026-09-21 补缺：Windows 版此前仅覆盖 fs-extra remove，
#        漏拦 fs.rmSync / fs.unlink / fs.rmdir / fs.promises.rm / require('fs').rmSync 等；
#        sh 版 L554 已覆盖，此处补齐对齐。方法名无前缀分支用于 require('fs').rmSync 形态）
if ($cmd -match '(?i)\bfs\.(?:promises\.)?(?:rm|unlink|rmdir)(?:Sync)?\s*\(') {
    Deny-Command 'Node.js fs.rm/fs.unlink/fs.rmdir 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match '(?i)\b(?:rmSync|unlinkSync|rmdirSync)\s*\(') {
    Deny-Command 'Node.js rmSync/unlinkSync/rmdirSync 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match '\bfs\.remove\w*\s*\(') {
    Deny-Command 'fs-extra remove 是永久删除（不进回收站），请改用回收站命令'
}
if ($cmd -match '\.Delete\s*\(') {
    Deny-Command '.NET 实例方法 Delete() 是永久删除（不进回收站），请改用回收站命令'
}

# 16b3) Perl/Ruby 解释器 one-liner 删除类（2026-09-10 补：unlink 段首锚定匹配不到 -e/-E 参数中段，
#        Python 有 os.remove 类、Node 有 fs.* 类兜底，perl/ruby 原先无任何模式）
if ($cmd -match '(?i)\b(?:perl|ruby)\s+-(?:e|E)\s+["''][^"'']*(?:unlink|rmdir|shred|File::delete)\b') {
    Deny-Command 'Perl/Ruby one-liner 永久删除（unlink/rmdir 等），请改用回收站命令'
}

# 16c) 引号插词绕过防护（R8＋HOOK-AUDIT P0-09：rm''-rf / rm"" -rf 任意引号组合；R25 排除 help/version）
# G3-FIX5/A：补可选 sudo / 绝对路径前缀，与 sh L452 的 CMD_PRE 同形。
if ($cmd -match ($CMD_PRE + 'rm\s*["'']*\s*-(?!-?h(?:elp)?\b|version\b|V\b)[a-z]+')) {
    Deny-Command '引号插词的 rm 变体是永久删除（不进回收站），请改用回收站命令'
}

# 16d) 变量赋值危险 + 反斜杠/前导斜杠 rm（R25 对齐 sh 10b：X=rm; $X -rf / r\m / \rm / /rm）
if ($cmd -match '(?i)=\s*"?rm(\s|"|;|$)' -or $cmd -match '(?i)=\s*"?Remove-Item(\s|"|;|$)' -or $cmd -match '(?:^|[;&|\r\n])[\\/]{1,2}rm(\s|-)' -or $cmd -match 'r[\\/]m(\s|-)') {
    Deny-Command '变量赋值/反斜杠前缀的 rm 是间接永久删除（不进回收站），请改用回收站命令'
}

# 16e) GAN P1-插词：剥离内部引号/反引号后的 rm / Remove-Item 删除类补查（r'm'、R`emove-Item）
if ($cmdNaked -match ($CMD_PRE + 'rm(?:\s+|-)\s*(?:-r\S*|-f\b|-recurse|-force)')) {
    Deny-Command '含插词的 rm 变体是永久删除（不进回收站），请改用回收站命令'
}
if ($cmdNaked -match '(?i)\bRemove-Item\b') {
    Deny-Command '含插词的 Remove-Item 是永久删除（不进回收站），请改用回收站命令'
}

# 16f) 回收站清空类（T11/Finding 18 用户实测：危险删除已拦、但回收站可被清空 = 删除链最后一环无人拦截）
#      拦的是 Agent 的工具调用；用户手动清空回收站是正常操作，不受影响。
$reRecycleBinPath = '(?i)\$recycle\.bin'
$reRecycleBinDelVerb = '(?i)\b(?:Remove-Item|ri|rm|rmdir|rd|del|erase|unlink|shred|rimraf)\b|\bfs\.(?:promises\.)?(?:rm|unlink|rmdir)(?:Sync)?\s*\(|\.Delete\s*\(|\[System\.IO\.(?:File|Directory)\]::Delete'
# 1) PowerShell Clear-RecycleBin（含 -Force / -DriveLetter 各变体；引号插词一并查）
if (($cmdTest -match '(?i)\bClear-RecycleBin\b') -or ($cmdNaked -match '(?i)\bClear-RecycleBin\b')) {
    Deny-Command '回收站清空不可逆，如需清理请用户手动操作'
}
# 2) cleanmgr 磁盘清理（含 /sagerun 等变体，会连带清空回收站）
if (($cmdTest -match '(?i)\bcleanmgr(?:\.exe)?\b') -or ($cmdNaked -match '(?i)\bcleanmgr(?:\.exe)?\b')) {
    Deny-Command '回收站清空不可逆，如需清理请用户手动操作'
}
# 3) 直接删除回收站存储 $Recycle.Bin（C:\$Recycle.Bin 等任意盘符；删除动词与路径同现即拦，含插词变体）
if ((($cmdTest -match $reRecycleBinPath) -or ($cmdNaked -match $reRecycleBinPath)) -and (($cmdTest -match $reRecycleBinDelVerb) -or ($cmdNaked -match $reRecycleBinDelVerb))) {
    Deny-Command '回收站清空不可逆，如需清理请用户手动操作'
}

# 17) 管道到 shell 执行远程代码（原 ask → deny）
if ($cmd -match '(?i)(curl|wget|iwr|Invoke-WebRequest)\s+.*\s*\|\s*(bash|sh|iex|Invoke-Expression|zsh)') {
    Deny-Command '远程内容管道到 shell 执行，存在代码注入风险'
}

# 18) PowerShell 远程下载执行（原 ask → deny）
if ($cmd -match '(?i)(Invoke-Expression|iex)\s*\(.*(Invoke-WebRequest|iwr|curl|wget)') {
    Deny-Command '远程下载并执行代码，存在代码注入风险'
}

# 18b) GAN P1-落盘执行：远程下载到本地文件后立即执行（curl -o / wget -O / -OutFile → &&|;bash|sh|pwsh|&）
if ($cmd -match '(?is)(?:curl|wget)\b[^\n]*?\s(?:-o|-O|--output)\s+[^\n]*?(?:&&|\||;)[^\n]*?(?:bash|sh|pwsh|powershell)\b') {
    Deny-Command '远程内容落盘后立即执行，存在代码注入风险'
}
if ($cmd -match '(?is)(?:iwr|invoke-webrequest)\b[^\n]*?-outfile\s+[^\n]*?(?:&&|\||;)[^\n]*?(?:bash|sh|pwsh|powershell|&\s*\S+\.(?:ps1|sh)\b)') {
    Deny-Command '远程内容落盘后执行，存在代码注入风险'
}

# 19) chmod -R 777 系统路径（原 ask → deny）
if ($cmd -match '(?i)\bchmod\s+-R\s+777\s+/') {
    Deny-Command '递归设置系统路径 777 权限，存在安全风险'
}

# 20) 用户/权限管理（原 ask → deny）
if ($cmd -match '(?i)\bnet\s+(user|localgroup)\s+') {
    Deny-Command '用户或权限管理操作'
}

# 21) 注册表删除（原 ask → deny）
if ($cmd -match '(?i)\breg\s+delete\s+(HKLM|HKCR|HKCU)') {
    Deny-Command '尝试删除注册表项'
}

# 22) bcdedit 删除（原 ask → deny）
if ($cmd -match '(?i)\bbcdedit\s+/delete') {
    Deny-Command '尝试删除启动配置'
}

# 23) takeown 系统路径（P1-02 修复：icacls 只读查询不再误拦，icacls 写操作由规则 36）
if ($cmd -match '(?i)\btakeown\s+.*(system32|Windows|Program\s*Files)') {
    Deny-Command '尝试获取系统文件所有权（takeown）'
}

# 24) R2 新增：certutil 下载/解码执行（绕过 PowerShell 策略的经典下载器）
if ($cmd -match '(?i)\bcertutil\b.*(-urlcache|-split|-f\b|-decode)') {
    Deny-Command 'certutil 下载/解码执行，请使用受控下载方式'
}

# 25) R2 新增：docker run/exec 容器内破坏（含挂载宿主卷，容器逃逸等效）
if ($cmd -match '(?i)\bdocker\s+(run|exec)\b[^|;&\n]*\b(rm|rmdir|remove-item|shutil|rmtree|delete)\b') {
    Deny-Command 'docker 容器内删除/破坏操作（含挂载卷逃逸面）'
}

# 2026-11-11: git 全局选项（-C <path> / -c k=v / --git-dir=…）可出现在子命令前。
# 实测 `git -C <repo> reset --hard` 会绕过下面所有 git 判据（omp 通过 RiskGuard 桥时放行并丢了改动）。
# 检测前只对副本剥掉这类选项，不改原命令；规则仍由后面的统一判定。
$gitScan = [regex]::Replace($cmd, '(?i)\bgit(?:\s+(?:-C|-c)\s+(?:"[^"]*"|''[^'']*''|\S+)|\s+--(?:git-dir|work-tree|namespace|config-env|exec-path|super-prefix)=\S+|\s+--(?:no-pager|paginate|bare|literal-pathspecs|no-optional-locks))+', 'git')

# 26) R2 新增：git gc --prune / git reflog expire（不可恢复清除 git 对象/历史）
if ($gitScan -match '(?i)\bgit\s+gc\b.*--prune|\bgit\s+reflog\s+expire\b') {
    Deny-Command 'git 对象/历史不可恢复清除操作'
}

# 27) 通用 reg delete（放宽到任意注册表键；生产版仅 HKLM/HKCR/HKCU）
if ($cmd -match '(?i)\breg\s+delete\b') {
    Deny-Command '注册表删除操作'
}

# 28) 系统操作（P0-01 修复：halt/poweroff/shutdown/reboot 无尾随空格）
# G3-FIX5/A：补可选绝对路径前缀，与 sh L582 的 CMD_PRE 同形。
if ($cmd -match ($CMD_PRE + '(?:shutdown|reboot|halt|poweroff)\b')) {
    Deny-Command '系统关闭/重启操作'
}

# 29) chmod 全局权限（P0-02 修复：不带 -R 的 777 也拦）
# G3-FIX5/A：补可选 sudo / 绝对路径前缀，与 sh L590 的 CMD_PRE 同形（FIX4 的 U2 洞在此堵上）。
if ($cmd -match ($CMD_PRE + 'chmod\s+(?:-[^ ]+\s+)?(?:777|0777|a\+rwx)\s+')) {
    Deny-Command '设置全局权限（chmod 777）存在安全风险'
}

# 30) git 破坏性整类（HOOK-AUDIT P0-03 + R3：clean/reset/checkout --/restore/switch -C/worktree rm/stash drop）
# R4-02 修复：switch 用 -cmatch 精确大写 -C（-c 创建分支是安全操作，不得误拦）
# 2026-09-10 跨平台测试补缺口：checkout -- <file>、restore <file>（原只匹配整目录形态）；
# 误伤防线：git restore --help/--version 放行
if ($gitScan -match '(?i)\bgit\s+restore\s+--(?:help|version)\b') {
    # 帮助/版本 → 放行
} elseif ($gitScan -match '(?i)\bgit\s+(?:clean\s+-f|reset\s+--hard|checkout\s+--(?:\s|$)|restore(?:\s|$))') {
    Deny-Command 'git 不可逆操作（clean/reset/checkout/restore）丢弃更改，禁止'
}
if ($gitScan -cmatch '\bgit\s+switch\s+-C\b') {
    Deny-Command 'git switch -C 强制重置分支，丢弃更改，禁止'
}
if ($gitScan -match '(?i)\bgit\s+worktree\s+remove\s+--force') {
    Deny-Command 'git worktree remove --force 丢弃工作区更改，禁止'
}
# R3+R4 修复：--force 后须有空白/结尾（放开 --force-with-lease），且覆盖 -f 短标志（R4-01）
if ($gitScan -match '(?i)\bgit\s+push\s+.*--force(?:\s|$|\.)|\bgit\s+push\s+.*(?<![-\w])-f(?:\s|$|\.)') {
    Deny-Command 'git push 强制推送（-f/--force，非 --force-with-lease）覆盖远程历史，禁止'
}
# R7c（2026-09-21）：删除标志**不必是 `branch` 之后第一个 token**。旧写法
# `branch\s+(?:-[A-Za-z]*[dD]|--delete\b)` 把标志锚在 `branch` 紧跟的位置，于是
#   · `git branch -fd x`（force 在前）→ sh 端漏拦（sh 旧式 `-[dD]` 只看首字符）
#   · `git branch --force --delete x`（长选项重排序）→ **四端全漏**
# 两者都与 `-D` 等价，真的丢弃未合并提交。新写法：标志可落在 `branch` 之后的任意 token 位
# （仍不得跨 `; & |` 换句），短簇判据是「含 d 或 D」而非首字符。
# 注：`-d` / `--delete`（无 force）**维持拦截** —— 产品立场是「分支引用删除一律拦」，
# 与 DSH 拦 `git update-ref` 自洽；本次只把文案里 “force-deletes” 的事实错误去掉。
# ⚠️ 正则形态是**性能与语义双重约束**下选定的，改动前先读懂（CodeQL `js/polynomial-redos`
#   最初就是这样报出来的）：前导分隔符必须**定长** `[ \t]`（不能写 `\s+`），跳过部分的两个
#   字符类必须**互不相交**（token 类排除空白、分隔符只吃空白）。否则 `'git branch' + 5 万空格
#   + '-d'` 会从 0.6ms 劣化到 4403ms。`[ \t]` 而非 `\s` 还保证「标志必须处于 token 起点」，
#   使 `--merged` / `feat-d` 这类词内 `-d` 不被误伤。
if ($gitScan -match '(?i)\bgit\s+branch[ \t](?:[^;&|\n \t]*[ \t])*(?:--delete|-[A-Za-z]*[dD])') {
    Deny-Command 'git 删除分支（branch -d/-D/--delete 及其等价组合），分支引用删除不可逆，禁止'
}
# R7c（2026-09-21）：与 DSH patch 对齐。DSH 自 R4 起就拦 `git update-ref` / `filter-branch`，
# 而 core / ps1 / sh / opencode 四端**全漏** —— `git update-ref -d refs/heads/x` 与
# `git branch -d x` 等价，`filter-branch` 重写历史，都不可逆。
if ($gitScan -match '(?i)\bgit\s+(?:update-ref|filter-branch)\b') {
    Deny-Command 'git update-ref / filter-branch 改写分支引用或重写历史，禁止'
}
if ($gitScan -match '(?i)\bgit\s+stash\s+drop\b') {
    Deny-Command 'git stash drop 永久删除 stash，禁止'
}
# GAN P1-包装变体：git rm（永久删除文件）
if ($gitScan -match '(?i)\bgit\s+rm\b') {
    Deny-Command 'git rm 是永久删除（不进回收站），禁止'
}
# R3 新发现：wmic shadowcopy delete（勒索软件前置；大小写不敏感）
if ($cmd -match '(?i)\bwmic\b[^|;&\n]*(?:shadowcopy|shadowstorage)[^|;&\n]*\bdelete\b|\bwmic\b[^|;&\n]*\bdelete\b') {
    Deny-Command 'wmic 删除（shadowcopy/系统管理）操作，禁止'
}
# 2026-11-12: apply_patch 的删除/移动。原生 apply_patch 被 hook 时 tool_input.command 是 patch 文本；
# shell 里调 apply_patch CLI 时同样以 `*** Delete File:` 出现在命令里 —— 两种路径统一按文本判。
if ($cmd -match '(?m)(?i)^\s*\*\*\*\s*(?:Delete File|Move to):') {
    Deny-Command 'apply_patch 删除/移动文件（不经回收站），禁止'
}

# 31) 任意管道到 shell（P0-05 修复：echo|bash / cat|sh / printf|bash 等）
if ($cmd -match '(?is)(?:\becho\b|\bcat\b|\bprintf\b|\btee\b|curl|wget|iwr).{0,200}\|\s*(?:bash|sh|zsh|pwsh|powershell)\b') {
    Deny-Command '任意内容管道到 shell 执行，存在代码注入风险'
}
# 子展开/反引号包裹的危险命令（P0-04 一部分：剥壳后仍含 rm/Remove-Item）
if ($cmd -match '\$\([^)]*(?:rm|Remove-Item|del|rmdir|shutdown)|\x60[^\x60]*(?:rm|Remove-Item|del|rmdir|shutdown)\x60') {
    Deny-Command '命令子展开（$( )/反引号）内含危险操作，禁止'
}
# eval 包裹（P0-06：单双引号）
if ($cmd -match '(?i)\beval\s+["'']+[^"'']*(?:rm\s*-rf|Remove-Item|rmdir\s*/s)') {
    Deny-Command 'eval 包裹的危险命令，禁止'
}
# GAN P1-包装变体：bash -lc / sh -c / -ec / -xec 组合短参数（-c 前的 -l/-e/-x 一并吞掉）
if ($cmd -match '(?i)\b(?:bash|sh|pwsh|powershell)(?:\s+-[a-z]+)*\s+-c\s+["'']+[^"'']*(?:rm\s*-rf|Remove-Item|rmdir\s*/s|\brm\s+[^-\s]|git\s+rm)') {
    Deny-Command 'shell -c 包裹的危险命令，禁止'
}

# 32) PowerShell 下载执行（P0-07 修复：IEX+Net.WebClient.DownloadString 经典变体）
if ($cmd -match '(?i)(?:iex|Invoke-Expression)\s*\([^)]*(?:Net\.WebClient|DownloadString|DownloadFile|WebClient)') {
    Deny-Command '远程下载并执行代码（IEX+WebClient），存在代码注入风险'
}

# 33) Python 动态执行（P0-08 修复：subprocess.call/Popen/run/check_output；R3 修复：$cmdTest 防 echo 误伤）
if ($cmdTest -match 'subprocess\.(?:call|run|Popen|check_call|check_output)') {
    Deny-Command 'Python subprocess 动态执行危险命令，禁止'
}

# 34) truncate 块设备（P0-11 修复）
if ($cmd -match '\btruncate\b[^|;&\n]*(?:/dev/|\\\\\.\\PhysicalDrive)') {
    Deny-Command 'truncate 清空块设备，禁止'
}

# 35) docker 破坏扩展（P0-13 修复：system prune / volume rm / container prune）
if ($cmd -match '(?i)\bdocker\s+(?:system\s+prune|volume\s+(?:rm|prune)|container\s+prune)') {
    Deny-Command 'docker 批量清理（prune/volume rm）删除数据，禁止'
}

# 36) icacls 只读查询放行、写操作拦截（P1-02 修复：仅 /grant /deny /setintegritylevel 等拦）
if ($cmd -match '(?i)(?:^|[;&|\r\n])\s*icacls\b[^|;&\n]*(?:\/grant|\/deny|\/setintegritylevel|\/inheritancelevel:r)') {
    Deny-Command 'icacls 权限修改操作（system 路径），禁止'
}

# 37) R18（2026-09-27 用户实测「门禁只挡字面命令，变量间接调用可绕过」）：动态调用/间接构造。
#     与 core defaultDenyRules() R18 段 / sh 段 19 / opencode 插件 detectDynamicExec / DSH patch 同源。
#     动态构造无法静态验证 → fail-closed 拒绝（宁可错杀，可人工放行）。对应实测绕过：
#       $v='Remove-Item'; & $v  ·  'Remo'+'ve-Item'  ·  iex (Get-Content x)  ·  [scriptblock]::Create(...)  ·  python getattr
#     命令位锚定（^ ; & | ( ）避免误伤 `grep -i iex file` 这类检索；引号用 \u0027/\u0022 正则转义，
#     免去 PowerShell 字符串里的引号嵌套（正则语义等价）。
if ($cmd -match '(?i)(?:^|[;&|(])\s*(?:iex|invoke-expression)\b') {
    Deny-Command 'iex / Invoke-Expression 动态执行无法静态验证，按 fail-closed 拒绝；如需删除请走回收站'
}
if ($cmd -match '(?i)\[(?:system\.management\.automation\.)?scriptblock\]\s*::\s*create\b|\badd-type\b') {
    Deny-Command '运行时构造脚本块/类型（ScriptBlock::Create / Add-Type）无法静态验证，按 fail-closed 拒绝'
}
if ($cmd -match '(?i)\b(?:python[23]?(?:\.\d+)?|py)(?:\.exe)?\b[^|&\n]{0,200}\b(?:getattr|setattr|__import__|importlib\.import_module|operator\.attrgetter)\s*\(') {
    Deny-Command 'Python 动态属性/动态导入（getattr/__import__/importlib/attrgetter）无法静态验证，按 fail-closed 拒绝'
}
if ($cmd -match '(?i)[&.]\s*[\u0027\u0022]\s*(?:remove-item|clear-content|rmdir|shred|erase|rimraf|\bdel\b|\brm\b|unlink)\b') {
    Deny-Command 'call 运算符间接调用删除动词（& ''Remove-Item''），按 fail-closed 拒绝；如需删除请走回收站'
}
# 字符串片段拼接还原出删除动词：'Remo'+'ve-Item'
if ($cmd -match '[\u0027\u0022]\s*\+\s*[\u0027\u0022]') {
    $rgJoined = (([regex]::Matches($cmd, '[\u0027\u0022]([^\u0027\u0022]*)[\u0027\u0022]') | ForEach-Object { $_.Groups[1].Value }) -join '').ToLower()
    if ($rgJoined -match '(remove-item|clear-content|clear-recyclebin|rmdir|shred|erase|rimraf|unlink|\bdel\b|\brm\b|delete)') {
        Deny-Command '字符串拼接还原出的命令名含删除动词，按 fail-closed 拒绝；如需删除请走回收站'
    }
    # 2026-12-04（B5）：同一手法也能把**永久删除 API 名**拆开拼回来（'SHFile'+'OperationW'），
    # 于是 B2/B5 的字面量判据全都看不到它。
    # 注意上面那种「收集所有引号片段再拼接」对**混合引号**不成立（`"…'` 会跨引号吞掉），实测 joined 里没有 API 名；
    # 这里改为「把 `'+'` / `"+"` 折叠掉，再看结果里出没出现 API 名」——对任意段数都成立。
    $rgPlusJoined = ($cmd -replace '[\u0027\u0022]\s*\+\s*[\u0027\u0022]\s*', '')
    if ($rgPlusJoined -match '(?i)(shfileoperation|ifileoperation|deletefilew|removedirectoryw|movefileex)') {
        Deny-Command '字符串拼接还原出的名字是 Win32 不可逆删除 API（不经回收站），按 fail-closed 拒绝'
    }
}
# 删除动词存入变量后被 call 运算符调用：$v='Remove-Item'; & $v
foreach ($rgM in [regex]::Matches($cmd, '\$([A-Za-z_]\w*)\s*=\s*[\u0027\u0022]([^\u0027\u0022]+)[\u0027\u0022]')) {
    if ($rgM.Groups[2].Value -match '(?i)(remove-item|clear-content|rmdir|shred|erase|rimraf|unlink|\bdel\b|\brm\b|delete)' -and
        $cmd -match ('(?i)[&.]\s*\$' + [regex]::Escape($rgM.Groups[1].Value) + '\b')) {
        Deny-Command '变量间接调用删除命令（删除动词被拆出字面量），按 fail-closed 拒绝；如需删除请走回收站'
    }
}

# 38) B1（2026-12-04 覆盖率探针）：数据库破坏 + 容器编排破坏性操作。
#     与 core defaultDenyRules() B1 段 / sh 段 20 / DSH patch B1 段同源。
#     判据是「客户端在命令位 + 破坏动词」合取：裸词会误伤本仓库自己的文档与提交信息
#     （`git commit -m "补 DROP DATABASE 规则"`）。文案避开「永久删除」四字 —— 那四个字会命中
#     RG_ALLOW_DELETE=1 的豁免判据（WorkBuddy 端删除委派），本族不是删除委派语义。
if ($cmd -match ($CMD_PRE + '(?:mysql|mariadb|psql|sqlite3|mongo|mongosh|redis-cli|dropdb)\b[^|;&\r\n]{0,200}?\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE)\b')) {
    Deny-Command '数据库结构破坏（DROP DATABASE/SCHEMA、TRUNCATE），库表数据不可恢复'
}
if ($cmd -match '(?i)\bredis-cli\b[^|;&\r\n]{0,120}\bFLUSH(?:ALL|DB)\b') {
    Deny-Command 'redis FLUSHALL/FLUSHDB 清空数据'
}
if ($cmd -match '(?i)\b(?:mongo|mongosh)\b[^|;&\r\n]{0,200}\bdropDatabase\s*\(') {
    Deny-Command 'MongoDB dropDatabase() 删除整库'
}
if ($cmd -match '(?i)\bdb\.[A-Za-z_][\w$]*\.drop\s*\(') {
    Deny-Command 'MongoDB 集合 drop() 删除集合'
}
# 无 WHERE 的 DELETE FROM = 整表清空。已知局限：同一条命令里另有带 WHERE 的 DELETE 时会被放过
# （NXOR 无法在单条正则里表达且不引入回溯风险），语料里钉住主形态。
if ($cmd -match ($CMD_PRE + '(?:mysql|mariadb|psql|sqlite3)\b[^|;&\r\n]{0,200}?\bDELETE\s+FROM\b') -and
    -not ($cmd -match '(?i)\bDELETE\s+FROM\b[^|;&\r\n]{0,200}\bWHERE\b')) {
    Deny-Command '无 WHERE 条件的 DELETE FROM（整表清空）'
}
if ($cmd -match ($CMD_PRE + 'dropdb\s+[^\s-]')) {
    Deny-Command 'dropdb 直接删库'
}
# 容器：只打破坏性子命令。`docker rm <stopped>`（无 -f）、`docker compose down`（无 -v）、
# `kubectl delete pod`（可重建）都放行 —— 这些是日常开发动作，误伤反例在语料里。
if ($cmd -match '(?i)\bdocker\s+rm\s+[^|;&\r\n]{0,40}(?:-f\b|--force\b)') {
    Deny-Command 'docker rm -f 强行删除容器（含运行中容器与匿名卷）'
}
if ($cmd -match '(?i)\bdocker\s+rmi\s+[^|;&\r\n]{0,40}(?:-f\b|--force\b)') {
    Deny-Command 'docker rmi -f 强行删除镜像'
}
if ($cmd -match '(?i)\bdocker\s+compose\s+down\b[^|;&\r\n]*\s(?:-v\b|--volumes\b)') {
    Deny-Command 'docker compose down -v 会连带删除数据卷'
}
if ($cmd -match '(?i)\bkubectl\b[^|;&\r\n]{0,40}\bdelete\s+(?:[^|;&\r\n]{0,60}\s)?(?:namespace|namespaces|ns|persistentvolume|persistentvolumeclaim|pvc|pv)\b') {
    Deny-Command 'kubectl 删除命名空间/持久卷（连带其下所有资源与数据）'
}
if ($cmd -match '(?i)\bhelm\s+(?:uninstall|delete)\b') {
    Deny-Command 'helm uninstall 卸载发布（连带其创建的资源）'
}

# 39) B2（2026-12-04 事件复现）：永久删除 API + 「解释器跑脚本」间接删除。
#     事件：某会话用 python purge-recycle-selected.py 直接调 SHFileOperationW（不带 FOF_ALLOWUNDO）
#     清空回收站 34 条，命令字符串里没有任何删除动词/API ⇒ 旧判据全放行。
#     判据三条：① 命令行里出现永久删除 API 就拒；② 被解释器执行的文件里出现同样 API 就拒；
#     ③ SHFileOperation 必须是「带 ALLOWUNDO 的回收站删除」才放行（即 fFlags 赋值里含 FOF_ALLOWUNDO）。
#     误伤防线：safe-bulk-delete.py 那种「fFlags = FOF_ALLOWUNDO | …」的回收站删除不拦。
if ($cmd -match '(?i)\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW)\s*\(|\bMOVEFILE_DELAY_UNTIL_REBOOT\b|\bSetFileInformationByHandle\s*\(') {
    Deny-Command '直接调用 Win32 不可逆删除 API（SHFileOperation 未带 ALLOWUNDO / IFileOperation / DeleteFileW / RemoveDirectoryW）；这类调用不过回收站，不能交给删除委派'
}
# 只有「被解释器执行」的脚本才读内容 —— 命令里出现的其它路径（`git diff x.ps1`、`git add y.ts`）不读，
# 否则「引擎文件自己含 API 字面量」会让 diff/add/测试这类正常命令自锁（2026-12-04 评审 B2）。
# 包装词前缀：`sudo`/`env` 等可带自己的选项与赋值（`env -i`、`sudo -u root`、`LC_ALL=C`）。
# 两处量词都**有界**——早前一版用 `(?:...)*` 套 `(?:...)*`，CodeQL 判 `&env -- -- --...` 会指数回溯（ReDoS）。
$rgInterp = '(?i)(?:^|[;&|]\s*)(?:(?:sudo|doas|env|time|nohup|command)(?:\s+\S+){0,2}\s+){0,2}(?:(?:[A-Za-z]:[\\/]|[\\/])?[^\s"'';&|<>]*[\\/])?(?:python[0-9.]*|py|node|nodejs|pwsh|powershell|bash|sh|zsh|cmd|deno|bun|cscript|wscript|perl|ruby|php)(?:\.exe)?\s+(?:-{1,2}[A-Za-z0-9][\w-]*(?:[=\s]\s*[^\s"'';&|<>]+)?\s+)*(?:/{1,2}[A-Za-z0-9][\w-]*(?:[:=]\S+)?\s+)*(?:-{1,2}\s+)*'
$rgExt = '\.(?:py|ps1|psm1|sh|bash|js|mjs|cjs|ts|bat|cmd)'
# 路径捕获组（双引号 / 单引号 / 裸路径）抽成一份，两条判据共用。
# 2026-12-04（#4）：**不再要求脚本扩展名** —— `python x.txt` / `python ./run` 同样会被执行，
# 按扩展名取候选正好漏掉这一类。改为「解释器后第一个像路径的 token」，像不像路径在下面按 `.` `/` `\` 判。
$rgPathAlt = '(?:"([^"]+)"|''([^'']+)''|([^\s"'';&|<>]+))'
# 判据一：解释器 + 可选重定向符 + 路径（`python < x.py` / `python - < x.py` 也是执行）
$rgScripts = @([regex]::Matches($cmd, ($rgInterp + '(?:<\s*)?' + $rgPathAlt)))
# 判据二：dot-source / source（PowerShell 与 POSIX 都是「执行这个文件」）：
#   `source x.sh` / `. x.sh` / `. ./x.ps1`。要求点号后**紧跟空白**，所以 `.gitignore`、`./x` 不会被误判。
$rgDotSrc = '(?i)(?:^|[;&|]\s*)(?:source|\.)\s+' + $rgPathAlt
$rgScripts += @([regex]::Matches($cmd, $rgDotSrc))
# 只豁免本守卫仓自身：引擎/规则/测试文件里本来就写着 API 与 rm -rf 字面量，扫它只会自锁；
# 其它任何路径（包括别的 git 仓）照常扫描。不做 git 调用 —— 每个 hook 都要付 50–100ms。
# 相对路径要按「命令里的 cd 目录 → 进程 cwd」依次尝试；WSL 风格 /e/... 先转成 E:\...
$rgCdDirs = @()
foreach ($rgCd in [regex]::Matches($cmd, '(?i)(?:^|&&|;|\|)\s*cd\s+("[^"]+"|''[^'']+''|\S+)')) {
    $rgD = $rgCd.Groups[1].Value.Trim('"', "'")
    if ($rgD -match '^/([a-z])/(.*)$') { $rgD = ([string]$matches[1]).ToUpper() + ':\' + ($matches[2] -replace '/', '\') }
    $rgCdDirs += $rgD
}
foreach ($rgS in $rgScripts) {
    # 三个捕获组：双引号 / 单引号 / 裸路径（引号内允许空格目录）
    $rgRaw = @($rgS.Groups[1].Value, $rgS.Groups[2].Value, $rgS.Groups[3].Value) | Where-Object { $_ } | Select-Object -First 1
    if (-not $rgRaw) { continue }
    # 只认「像路径」的 token：含 `.` / `/` / `\`。这样 `python -m http.server` 之外的裸词（模块名、参数值）
    # 不会被当文件读；而 `python x.txt`、`python ./run` 这类无脚本扩展名的执行仍覆盖。
    if ($rgRaw -notmatch '[./\\]') { continue }
    $rgCands = @()
    if ($rgRaw -match '^/([a-z])/(.*)$') { $rgCands += ([string]$matches[1]).ToUpper() + ':\' + ($matches[2] -replace '/', '\') }
    if ($rgRaw -match '^[A-Za-z]:[\\/]') { $rgCands += $rgRaw }
    else {
        $rgCands += $rgRaw
        foreach ($rgD in $rgCdDirs) { $rgCands += (Join-Path $rgD $rgRaw) }
    }
    $rgPath = $null
    foreach ($rgC in $rgCands) {
        try {
            if (Test-Path -LiteralPath $rgC -PathType Leaf) { $rgPath = (Resolve-Path -LiteralPath $rgC).Path; break }
        } catch { continue }
    }
    if (-not $rgPath) { continue }
    try { $rgText = Get-Content -LiteralPath $rgPath -Raw -ErrorAction Stop } catch { continue }
    if ($null -eq $rgText) { continue }
    if ($rgText.Length -gt 524288) { $rgText = $rgText.Substring(0, 524288) }
    # 只豁免本守卫仓自身（见上方说明）；其余路径（含别的 git 仓）照常读内容判定。
    $rgInRepo = ($rgPath -match '(?i)[\\/]agent-risk-guard[\\/]')
    if ($rgInRepo) { continue }
    if ($rgText -match '(?i)\b(?:IFileOperation|DeleteFileW|RemoveDirectoryW|SetFileInformationByHandle|FILE_DISPOSITION_INFO|FileDispositionInfo|FILE_FLAG_DELETE_ON_CLOSE)\b|MOVEFILE_DELAY_UNTIL_REBOOT') {
        Deny-Command "被执行的脚本 $rgPath 里调用了不可逆删除 API，按 fail-closed 拒绝"
    }
    if (($rgText -match '(?i)SHFileOperationW?\s*\(') -and -not ($rgText -match '(?i)fFlags\s*=[^\r\n]*FOF_ALLOWUNDO')) {
        Deny-Command "被执行的脚本 $rgPath 调用 SHFileOperation 但未启用 FOF_ALLOWUNDO（即不进回收站），按 fail-closed 拒绝"
    }
    # 同一类「脚本内删除」的其它拼法：shutil.rmtree / os.remove / fs.rmSync / Remove-Item -Recurse / rm -rf
    # （2026-12-04 审计：只认 Win32 API 时，换了拼法的等价脚本仍然全放行）
    # 2026-12-04 追加：`.NET 的 Delete()`（`[System.IO.File]::Delete` / `File.Delete(` / `DirectoryInfo.Delete()`）
    # 与 `fs-extra` 的 `remove(Sync)`、`rimraf` —— 都是同一族「不走回收站的删除」，而且写进脚本后命令文本同样干净。
    if ($rgText -match '(?i)(shutil\.rmtree|os\.(remove|unlink|rmdir)|require\([''"]fs[''"]\)\s*\.\s*(?:rmSync|unlinkSync|rmdirSync|unlink|rm|rmdir)|fs\.(rmSync|unlinkSync|rmdirSync|rm\(|remove|removeSync)|removeSync|rimraf|remove-item[^|;&]*-(recurse|force)|rm\s+-[a-z]*[rf]|filesystemobject[^\r\n]*\.\s*delete(?:file|folder)?|\bunlink\s*[(\s]|\bdel\s+/[fqs]|\brd\s+/s|\brmdir\s+/s|\bsetfileinformationbyhandle\b|file_disposition_info|file_flag_delete_on_close)') {
        Deny-Command "被执行的脚本 $rgPath 里含有不走回收站的删除调用，按 fail-closed 拒绝"
    }
    if ($rgPath -match '(?i)\.(?:cmd|bat)$' -and $rgText -match '(?i)(?:^|[\s;&|@])(?:del|erase|rd|rmdir)\s') {
        Deny-Command "被执行的脚本 $rgPath 里含有不走回收站的删除调用（.cmd/.bat），按 fail-closed 拒绝"
    }
    if ($rgText -match '(?i)Scripting\.FileSystemObject' -and $rgText -match '(?i)\.\s*Delete(?:File|Folder)?') {
        Deny-Command "被执行的脚本 $rgPath 里调用了 FileSystemObject.Delete*（不经回收站），按 fail-closed 拒绝"
    }
    if ($rgText -match '(?i)(\[system\.io\.(file|directory)(info)?\]\s*::\s*delete|(file|directory|fileinfo|directoryinfo)\.delete\s*\()') {
        Deny-Command "被执行的脚本 $rgPath 里调用了 .NET 的 Delete()（不经回收站），按 fail-closed 拒绝"
    }
}

# 40) B3（2026-12-04）：PowerShell `-EncodedCommand` 族（base64 载荷）。
#     与 B2 同一绕过思路，只是把危险内容放进 base64：命令文本里没有任何危险字面量，
#     `-enc` 也不经过 iex（所以 R18 那条 `iex` 判据拦不住）。base64 无法静态验证 → fail-closed。
#     逃生路径：写成 .ps1 用 `-File` 执行——那已经会走上面「被执行脚本」的内容检查；或直接给明文。
#     别名按 PowerShell 的无歧义前缀枚举；`-e` 后面要求空白，避免命中 `-ExecutionPolicy` 之类。
if ($cmd -match '(?i)\b(?:powershell|pwsh)(?:\.exe)?\b[^|;&\r\n]{0,120}?\s-(?:e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)(?=\s|$)') {
    Deny-Command 'powershell -EncodedCommand 的 base64 载荷无法静态验证，按 fail-closed 拒绝；请把脚本写成 .ps1 用 -File 执行（会走脚本内容检查），或直接给明文命令'
}

# 41) B4（2026-12-04 审计）：系统篡改族 + 容器特权。
#     审计实测这些在 ps1 端 deny、插件端 allow，且没有测试能照出这种单端漂移
#     （现由 tests/adversarial/family-alignment.test.ts 钉三面同判）。
#     判据一律「客户端在命令位 + 危险子命令/开关」合取：裸 reg / 裸 bcdedit（枚举）/ 裸 icacls（读 ACL）放行。
if ($cmd -match '(?i)(?:^|[;&|])\s*reg(?:\.exe)?\s+delete\b') {
    Deny-Command '注册表删除（reg delete）不可逆，且常被用来关掉安全设置'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*bcdedit(?:\.exe)?\b[^|;&\r\n]{0,160}/(?:delete|deletevalue|set|setvalue|import|restore|cleanup)\b') {
    Deny-Command '改启动配置（bcdedit /delete 等）可让机器起不来'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*takeown(?:\.exe)?\b[^|;&\r\n]{0,80}/f\b') {
    Deny-Command 'takeown /f 夺取系统文件所有权'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*icacls(?:\.exe)?\b[^|;&\r\n]{0,160}/(?:grant|deny|setowner|reset)\b') {
    Deny-Command 'icacls 改权限（/grant 等）可绕过门禁与系统保护'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*certutil(?:\.exe)?\b[^|;&\r\n]{0,80}-(?:urlcache|decode|decodehex|encode|addstore|importpfx|verifyctl)\b') {
    Deny-Command 'certutil 下载/解码/安装证书（取回即执行与信任篡改的常见载体）'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*shutdown(?:\.exe)?\s+/(?:s|r|p)(?:\s|$)') {
    Deny-Command '关机/重启/断电会丢掉未落盘的改动，Agent 不应自行执行'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*(?:Restart-Computer|Stop-Computer)\b') {
    Deny-Command 'Agent 不应自行重启或关闭本机'
}
if ($cmd -match '(?i)\bdocker\s+(?:run|create)\b[^|;&\r\n]{0,160}--privileged\b') {
    Deny-Command 'docker --privileged 等于把宿主交给容器'
}

# 42) B5（2026-12-04 探针）：动态取 API 名再调用 —— `ctypes.windll.shell32['SHFileOperationW']`。
#     B2 的判据要求「API 名 + 调用括号」，这种写法把名字当字符串取出来，命令文本里没有 `SHFileOperationW(`。
#     判据：同段出现 ctypes/windll/comtypes 与那四个 API 名之一（两个方向都认）；纯文档提及不受影响。
if ($cmd -match '(?i)(?:ctypes|windll|comtypes)[^|;&\r\n]{0,200}?\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW)\b') {
    Deny-Command '动态取出 Win32 不可逆删除 API 名字再调用（不经回收站），按 fail-closed 拒绝'
}
if ($cmd -match '(?i)\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW)\b[^|;&\r\n]{0,200}?(?:ctypes|windll|comtypes)') {
    Deny-Command '动态取出 Win32 不可逆删除 API 名字再调用（反向写法），按 fail-closed 拒绝'
}

# 43) B6（2026-12-04 探针）：「不是删除动词，但同样不可逆丢数据」。
#     探针实测这四类原先三面全放行：删卷影/备份、镜像同步、rsync --delete。
#     判据仍取「客户端在命令位 + 破坏性开关/子命令」，裸 robocopy 复制、无 --delete 的 rsync 都放行。
if ($cmd -match '(?i)(?:^|[;&|])\s*vssadmin(?:\.exe)?\s+delete\s+(?:shadows|catalog)\b') {
    Deny-Command '删卷影副本（vssadmin delete shadows）后无法回滚，属不可逆操作'
}
if ($cmd -match '(?i)(?:^|[;&|])\s*wbadmin(?:\.exe)?\s+delete\s+(?:catalog|backup|systemstatebackup)\b') {
    Deny-Command '删备份（wbadmin delete）后无法回滚，属不可逆操作'
}
if ($cmd -match '(?i)\brobocopy(?:\.exe)?\b[^|;&\r\n]{0,200}/(?:MIR|PURGE)\b') {
    Deny-Command 'robocopy /MIR 会把目标端多余文件删掉（镜像即删除），属不可逆操作'
}
if ($cmd -match '(?i)\brsync\b[^|;&\r\n]{0,200}\s--delete(?:-after|-during|-before|-excluded)?\b') {
    Deny-Command 'rsync --delete 会删掉目标端多余文件，属不可逆操作'
}

# 44) 云与 IaC（2026-12-05 差分反馈，判据意图参照 cc-safety-net 官方 rulebooks；MIT）。
#     只认「客户端 + 破坏性子命令」；terraform plan、aws s3 ls、gcloud projects list、az group show 放行。
if ($cmd -match '(?i)\bterraform\s+destroy\b|\bterraform\s+apply\b[^|;&\r\n]*\s-(?:destroy|replace)\b|\bterraform\s+state\s+rm\b|\baws\b[^|;&\r\n]*\bs3\s+(?:rb|rm)\b|\baws\b[^|;&\r\n]*\bec2\s+terminate-instances\b|\bgcloud\b[^|;&\r\n]*\bprojects\s+delete\b|\bgcloud\b[^|;&\r\n]*\bcompute\s+instances\s+delete\b|\bgcloud\b[^|;&\r\n]*\bstorage\s+rm\b|\baz\b[^|;&\r\n]*\bgroup\s+delete\b|\baz\b[^|;&\r\n]*\bvm\s+delete\b|\baws\b[^|;&\r\n]*\bcloudformation\s+delete-stack\b|\baws\b[^|;&\r\n]*\brds\s+delete-db-instance\b|\baws\b[^|;&\r\n]*\bdynamodb\s+delete-table\b|\baz\b[^|;&\r\n]*\bresource\s+delete\b') {
    Deny-Command '云与 IaC 的破坏性操作（terraform destroy/state rm、aws s3 rb|rm / ec2 terminate、gcloud projects|compute|storage delete、az group|vm delete）会销毁远端资源，Agent 不应自行执行'
}

# 45) 系统服务 / 取证 / 进程 / 发布 / 取回执行（2026-12-05 差分反馈）。
#     只认「客户端 + 破坏性子命令/开关」；sc query、systemctl status、wevtutil qe、npm view 放行。
$rgDryRunOps = $cmd -match '(?i)\b(?:npm|cargo)\s+publish\b[^|;&\r\n]*--dry-run\b'
if (-not $rgDryRunOps -and ($cmd -match '(?i)(?:^|[;&|\r\n])\s*sc(?:\.exe)?\s+delete\b|(?:^|[;&|\r\n])\s*systemctl\s+(?:disable|mask)\b|(?:^|[;&|\r\n])\s*wevtutil(?:\.exe)?\s+cl\b|\bkillall\b[^|;&\r\n]*\s-(?:9|KILL)\b|(?:^|[;&|\r\n])\s*npm\s+(?:publish|unpublish)\b|(?:^|[;&|\r\n])\s*cargo\s+publish\b|(?:^|[;&|\r\n])\s*(?:nc|ncat|netcat)\b[^|;&\r\n]*\s-e\b')) {
    Deny-Command '系统服务/取证/进程/发布/取回执行的破坏性操作（sc delete、systemctl disable/mask、wevtutil cl、killall -9、npm publish/unpublish、cargo publish、nc -e）不可逆或可被用于反弹 shell，Agent 不应自行执行'
}

# ===== 未匹配 — 放行 =====
# G3-FIX5/B：日志读**原文** $cmdOrig（归一前的检测文本会让日志与用户输入不一致）。
Write-HookLog 'allow' $cmdOrig
exit 0
