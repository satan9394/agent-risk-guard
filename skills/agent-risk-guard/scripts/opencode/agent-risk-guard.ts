// Agent Risk Guard plugin for OpenCode (v0.2.0 namespace: agent-risk-guard)
// Deterministic pre-execution safety - no LLM, no network, no subprocess
//
// Dual entrypoint, and no top-level plugin-package import:
//   V2 (OpenCode >= 2.0) reads `id` + `setup(ctx)` and registers hooks through
//     the plugin context (shell / tool / permission hooks + a JSON-Schema tool).
//   V1 (OpenCode 1.18.x) calls `server(ctx)`; the legacy `tool()` helper is
//     imported lazily inside it, so the V2 loader never resolves that package.
// Keeping this file free of top-level plugin imports also lets the adapter
// tests run the pure detection core under Node's native type-stripping.
import * as fs from "node:fs"
import * as path from "node:path"
import { execSync } from "node:child_process"

const HOME_RAW = (process.env.USERPROFILE || process.env.HOME || "").replace(/[\\\/]+$/, "")
const HOME_NORM = HOME_RAW.toLowerCase().replace(/\\/g, "/")
const CFG = path.join(HOME_RAW, ".config", "opencode")
const CFG_NORM = CFG.toLowerCase().replace(/\\/g, "/")
const PLUGDIR = path.join(CFG, "plugins")
const PLUGDIR_NORM = PLUGDIR.toLowerCase().replace(/\\/g, "/")
const PLUGFILE = path.join(PLUGDIR, "agent-risk-guard.ts")
const PLUGFILE_NORM = PLUGFILE.toLowerCase().replace(/\\/g, "/")
const LOGDIR = path.join(CFG, "logs")
const LOGFILE = path.join(LOGDIR, "agent-risk-guard.log")

const P = {
  PERMANENT_DELETE_POSIX: "PERMANENT_DELETE_POSIX",
  PERMANENT_DELETE_POWERSHELL: "PERMANENT_DELETE_POWERSHELL",
  PERMANENT_DELETE_CMD: "PERMANENT_DELETE_CMD",
  PERMANENT_DELETE_PYTHON: "PERMANENT_DELETE_PYTHON",
  PERMANENT_DELETE_NODE: "PERMANENT_DELETE_NODE",
  GIT_CLEAN_DESTRUCTIVE: "GIT_CLEAN_DESTRUCTIVE",
  GIT_RESET_HARD: "GIT_RESET_HARD",
  GIT_WORKTREE_DISCARD: "GIT_WORKTREE_DISCARD",
  DISK_FORMAT_WINDOWS: "DISK_FORMAT_WINDOWS",
  DISK_FORMAT_POSIX: "DISK_FORMAT_POSIX",
  DISK_WRITE_DEVICE: "DISK_WRITE_DEVICE",
  PROTECTED_PATH_DELETE: "PROTECTED_PATH_DELETE",
  PROTECTED_GUARD_MUTATION: "PROTECTED_GUARD_MUTATION",
  ENCODED_COMMAND_OBFUSCATION: "ENCODED_COMMAND_OBFUSCATION",
  UNPARSEABLE_DESTRUCTIVE: "UNPARSEABLE_DESTRUCTIVE",
  REMOTE_EXECUTION_PIPE: "REMOTE_EXECUTION_PIPE",
  RECYCLE_BIN_EMPTY: "RECYCLE_BIN_EMPTY",
  DB_DESTRUCTIVE: "DB_DESTRUCTIVE",
  CONTAINER_DESTROY: "CONTAINER_DESTROY",
  PERMANENT_DELETE_API: "PERMANENT_DELETE_API",
  SCRIPT_INDIRECTION: "SCRIPT_INDIRECTION",
  SYSTEM_TAMPER: "SYSTEM_TAMPER",
  CONTAINER_ESCAPE: "CONTAINER_ESCAPE",
  CLOUD_DESTROY: "CLOUD_DESTROY",
  OPS_DESTRUCTIVE: "OPS_DESTRUCTIVE",
} as const

type PolicyId = (typeof P)[keyof typeof P]
// --- Logging ---
function ensureDir(d: string) { try { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }) } catch {} }
function redact(s: string): string {
  return s.replace(/(?:api[_-]?key|token|secret|password|credential|authorization)\s*[=:]\s*["']?\s*\S{4,}/gi, "$1=[REDACTED]")
    .replace(/(?:AKIA|ghp_|gho_|ghs_|ghr_|sk-|sk_live-|pk-|pk_live-|xoxb-|xoxp-|Bearer\s+)[A-Za-z0-9_\-]{16,}/g, "[REDACTED]")
}
function logBlock(e: { tool: string; policy: PolicyId; command: string; reason: string; sid?: string; wd?: string }) {
  try {
    ensureDir(LOGDIR)
    const ts = new Date().toISOString()
    const l = `ts=${ts} tool=${e.tool} session=${e.sid||"-"} workdir=${e.wd||"-"} policy=${e.policy} cmd=${redact(e.command.slice(0,400))} result=BLOCKED reason=${e.reason}`
    fs.appendFileSync(LOGFILE, l + "\n")
  } catch {}
}

// --- Path helpers ---
function norm(p: string): string { return p.toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "") }
function expandTilde(p: string): string {
  if (p === "~" || p === "~/") return HOME_RAW
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(HOME_RAW, p.slice(2))
  if (p.startsWith("$HOME/") || p.startsWith("$HOME\\")) return path.join(HOME_RAW, p.slice(6))
  if (p.startsWith("%USERPROFILE%\\") || p.startsWith("%USERPROFILE%/")) return path.join(HOME_RAW, p.slice(16))
  return p
}
type PR = { hit: boolean; label: string }
function checkProtected(target: string): PR {
  const n = norm(expandTilde(target))
  if (n === PLUGFILE_NORM) return { hit: true, label: "Guard plugin file" }
  if (n === PLUGDIR_NORM || n.startsWith(PLUGDIR_NORM + "/")) return { hit: true, label: "OpenCode plugins dir" }
  if (n === CFG_NORM || n.startsWith(CFG_NORM + "/")) return { hit: true, label: "OpenCode config dir" }
  if (HOME_NORM && (n === HOME_NORM || n === HOME_NORM + "/")) return { hit: true, label: "User home directory" }
  for (const wp of ["c:/windows","c:/windows/system32","c:/windows/system","c:/program files","c:/program files (x86)"]) {
    if (n === wp || n.startsWith(wp + "/")) return { hit: true, label: "Windows protected: " + wp }
  }
  return { hit: false, label: "" }
}
// --- Quote-aware statement splitting ---
function splitTopLevel(line: string): string[] {
  const segs: string[] = []
  let cur = "", inS = false, inD = false, depth = 0, i = 0
  while (i < line.length) {
    const c = line[i]
    if (c === "'" && !inD) { inS = !inS; cur += c; i++; continue }
    if (c === '"' && !inS) { inD = !inD; cur += c; i++; continue }
    if (!inS && !inD) {
      if (c === "(") { depth++; cur += c; i++; continue }
      if (c === ")") { depth--; cur += c; i++; continue }
      if (depth === 0) {
        if (i + 1 < line.length) { const tw = c + line[i+1]; if (tw === "&&" || tw === "||") { segs.push(cur); cur = ""; i += 2; continue } }
        if (c === ";" || c === "|" || c === "&") { segs.push(cur); cur = ""; i++; continue }
      }
    }
    cur += c; i++
  }
  segs.push(cur)
  return segs
}
function splitStmts(cmd: string): string[] {
  const all: string[] = []
  for (const line of cmd.split(/\r?\n/)) all.push(...splitTopLevel(line))
  return all.map(s => s.trim()).filter(Boolean)
}

// --- Wrapper unwrapping ---
function unquote(s: string): string {
  const t = s.trim()
  if ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'"))) return t.slice(1, -1)
  return t
}
function unwrapWrapper(stmt: string): string | null {
  const t = stmt.trim()
  // PowerShell
  let m = t.match(/^(?:powershell|pwsh)(?:\.exe)?\s+/i)
  if (m) {
    const rest = t.slice(m[0].length), lo = rest.toLowerCase()
    for (const f of ["-encodedcommand","-ec"]) {
      const idx = lo.indexOf(f)
      if (idx !== -1) {
        // R16 修复（B-05）：编码命令无法安全验证 → 直接标记 __ENCODED__（全拦截，不解码）
        return `__ENCODED__${rest.slice(idx + f.length).trim().split(/\s/)[0] || ""}`
      }
    }
    for (const f of ["-command","-c"]) {
      const idx = lo.indexOf(f)
      if (idx !== -1) return unquote(rest.slice(idx + f.length).trimStart())
    }
  }
  // Invoke-Expression / iex
  m = t.match(/^(?:Invoke-Expression|iex)\s+/i)
  if (m) return unquote(t.slice(m[0].length))
  // cmd /c
  m = t.match(/^cmd(?:\.exe)?\s+\/c\s+/i)
  if (m) return t.slice(m[0].length).trim()
  // bash/sh -c —— R16 修复（B-04）：允许任意 flags 插在中间（bash --noprofile -c / bash -x -c / sh -p -c）
  // GAN-fix（F3）：支持组合短参数簇（-xec / -ec / -lc / -exc，含 c）与紧贴 -c'...' 形式（bash -c'rm ...'）
  m = t.match(/^(?:bash|sh|zsh|ksh|dash|git-bash)(?:\.exe)?\s*/i)
  if (m) {
    let todo = t.slice(m[0].length)
    // 依次消费 flag token：跳过 --long 与不含 c 的短 flag；遇到含 c 的短 flag 簇后，剩余 todo 即命令体
    while (todo.trim().length > 0) {
      const fm = todo.match(/^\s*(-[a-zA-Z0-9-]+)/)
      if (!fm) break
      const tok = fm[1]
      todo = todo.slice(fm[0].length)
      if (tok.startsWith("--") || !/^-[a-zA-Z]*c[a-zA-Z]*$/i.test(tok)) continue
      return unquote(todo)
    }
  }
  // python -c
  m = t.match(/^(?:python[23]?|py)(?:\.exe)?\s+-c\s+/i)
  if (m) return unquote(t.slice(m[0].length))
  // node -e
  m = t.match(/^(?:node|nodejs)(?:\.exe)?\s+(?:--eval|-e)\s+/i)
  if (m) return unquote(t.slice(m[0].length))
  // R16 修复（B-06）：eval 包裹（bash/sh eval 'rm ...'）
  m = t.match(/^(?:eval)\s+/i)
  if (m) return unquote(t.slice(m[0].length))
  return null
}

// --- Segment expansion ---
function expandSegments(cmd: string): string[] {
  // R16 修复（对齐 ps1/core）：NFKC 归一化全角字符（ｒｍ → rm），防 Uncode 绕过
  const norm = cmd.normalize('NFKC')
  const stmts = splitStmts(norm), out: string[] = []
  for (const s of stmts) {
    let inner = s
    while (inner.startsWith("(") && inner.endsWith(")") && inner.length > 2) inner = inner.slice(1, -1).trim()
    for (const p of splitStmts(inner)) {
      const w = unwrapWrapper(p)
      if (w !== null) out.push(...expandSegments(w))
      else out.push(p.trim())
    }
    // R16 修复（B-02/B-03）：$() 与反引号命令替换内容也展开为独立段检查
    for (const sub of extractSubshells(inner)) out.push(...expandSegments(sub))
  }
  return out.filter(Boolean)
}

/** R16：提取 $(...) 与 `...` 命令替换内容 */
function extractSubshells(s: string): string[] {
  const out: string[] = []
  let depth = 0, start = -1
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '$' && s[i + 1] === '(') { if (depth === 0) start = i + 2; depth++; i++ } // 跳过紧随的 '('（防双重计数）
    else if (ch === '(') depth++
    else if (ch === ')') { depth--; if (depth === 0 && start !== -1) { out.push(s.slice(start, i)); start = -1 } }
    else if (ch === '`') {
      const e = s.indexOf('`', i + 1)
      if (e !== -1) { out.push(s.slice(i + 1, e)); i = e }
    }
  }
  return out
}
// --- Detectors ---
type Block = { policy: PolicyId; reason: string }

function detectPOSIX(s: string): Block | null {
  // R16 修复：空引号剥离（r''m → rm）+ 空格混淆归一（r   m → rm）（B-07/B-15）
  // GAN-fix（F2）：追加剥离空双引号（r""m → rm）
  const norm = s.replace(/''/g, "").replace(/""/g, "").replace(/\s+/g, " ")
  const lo = norm.toLowerCase()
  // GAN-fix（F2）：剥离命令词前缀的转义反斜杠（\rm → rm）用于命令定位
  const eb = lo.replace(/\\(?=[a-z])/g, "")
  // rm 帮助/版本无害（排除误拦）
  if (/^rm\s+(?:--help|-h|--version|-v)\b/.test(eb)) return null
  // GAN-fix（F1）：移除 /\barm\b/ 误排除——目标名含独立单词 arm（rm -rf arm / rm -rf /tmp/arm）时 rm 分支仍进入拦截
  if (/\brm\b/.test(eb)) {
    // R16 补充（B-16）：变量赋值内容含 rm -rf（$x="rm -rf /tmp"）——展开后危险
    if (/=\s*["']\s*rm\s+-rf\b/.test(lo))
      return { policy: P.PERMANENT_DELETE_POSIX, reason: "Variable assignment contains rm -rf (dangerous on expansion)." }
    // 命令定位：剥离 ./ 路径前缀后测试；支持前缀命令词（sudo/env/nohup/timeout/nice/busybox）
    const first = eb.replace(/^\s*\\?(?:\.\.?\/)*/, "").replace(/^\s*[&.{}]\s*/, "").trim()
    // GAN-fix（F2）：段首与分隔符后均允许前缀命令词（sudo rm / ; env rm / timeout 5 rm）
    const PREFIX = "(?:(?:sudo|env|nohup|nice|busybox)\\s+|timeout\\s+\\S+\\s+)*?"
    // R16 修复：段首/分隔符/{}/case 后（B-08）
    if (new RegExp("^" + PREFIX + "rm\\b").test(first) || new RegExp("[;&|{}]\\s*" + PREFIX + "rm\\b").test(first) || /case\b[^;]*\)\s*rm\b/.test(first))
      return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent deletion via rm is disabled. Use the trash tool instead." }
  }
  // rmdir
  if (/^rmdir\b/.test(lo) || /[;&|{}]\s*rmdir\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent directory deletion via rmdir is disabled. Use the trash tool instead." }
  // unlink
  if (/^unlink\b/.test(lo) || /[;&|{}]\s*unlink\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent file deletion via unlink is disabled. Use the trash tool instead." }
  // shred
  if (/^shred\b/.test(lo) || /[;&|{}]\s*shred\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent file destruction via shred is disabled." }
  // find -delete / -exec rm
  if (/^(?:find)\b/.test(lo) && (/\b-delete\b/.test(lo) || /\b-exec\b.*\brm\b/.test(lo)))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent file deletion via find -delete/-exec rm is disabled." }
  // xargs rm
  if (/xargs\b.*\brm\b/.test(lo) || /xargs\b.*\brmdir\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent file deletion via xargs rm is disabled." }
  return null
}

function detectPowerShell(s: string): Block | null {
  const lo = s.toLowerCase()
  if (/^(?:remove-item|ri)\b/.test(lo) || /[;&|]\s*(?:remove-item|ri)\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Permanent deletion via Remove-Item is disabled. Use the trash tool instead." }
  if (/^(?:clear-content|clc)\b/.test(lo) || /[;&|]\s*(?:clear-content|clc)\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "File content destruction via Clear-Content is disabled." }
  if (/\[(?:system\.)?io\.file\]::delete\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Permanent file deletion via .NET File.Delete is disabled." }
  if (/\[(?:system\.)?io\.directory\]::delete\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Permanent directory deletion via .NET Directory.Delete is disabled." }
  // 2026-11-28（评审 B1）：VisualBasic 的 DeleteFile/DeleteDirectory 同样是永久删除，
  // 只有显式带 SendToRecycleBin 的回收站写法放行。类型先存进变量再调用（`$t::DeleteFile`）
  // 也要拦，否则 `$t=[…FileSystem]; $t::DeleteFile(x)` 逃出类型字面量判据。
  const vbDelete = /\[microsoft\.visualbasic\.fileio\.filesystem\]\s*::\s*delete(?:file|directory)\b/.test(lo) ||
    /\$[a-z_][\w]*\s*::\s*delete(?:file|directory)\b/.test(lo)
  if (vbDelete && !/sendtorecyclebin/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Permanent deletion via VisualBasic FileSystem is disabled. Use SendToRecycleBin or the trash tool." }
  return null
}

// 2026-12-05：包装壳（cmd /c|/k、powershell/pwsh -Command、bash/sh -c）的内层命令分析。
// 只认命令位（行首或 ; & | ( { 之后），纯文本 `echo "cmd /c del"` 不触发。
function detectWrappedShell(s: string, baseDir: string, depth: number): Block | null {
  if (depth >= 3) return null
  const re = new RegExp("(?:^|[;&|({]\\s*)(?:" + SHELL_WRAP.source + ")", "i")
  const m = re.exec(s)
  if (!m || m.index === undefined) return null
  let inner = s.slice(m.index + m[0].length)
  inner = inner.replace(/^\s*(?:\/[ck]\b|-(?:c|command)\b)\s*/i, "").trim()
  inner = unquote(inner)
  if (!inner) return null
  const d = analyzeCommand(inner, baseDir, depth + 1)
  if (d.blocked) return { policy: d.policy, reason: `Wrapped shell: ${d.reason}` }
  return null
}

function detectCMD(s: string): Block | null {
  const lo = s.toLowerCase()
  if (/^(?:del|erase)\b/.test(lo) || /[;&|]\s*(?:del|erase)\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_CMD, reason: "Permanent file deletion via del/erase is disabled. Use the trash tool instead." }
  if (/^(?:rd|rmdir)\b/.test(lo) || /[;&|]\s*(?:rd|rmdir)\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_CMD, reason: "Permanent directory deletion via rd/rmdir is disabled. Use the trash tool instead." }
  return null
}

// 2026-11-28 误伤收敛（第二轮，评审 B2）：删除动词必须出现在「引号参数的起始位置」，
// 才能把 subprocess 载荷与「只读检索」区分开——`--grep=del` 不算，`'rd'`/`"-rf"` 算。
// 词表补齐 rd / delete / find -delete 与 git 破坏子命令（第一轮漏了这四类）。
const DEL_ARG_VERB = /(['"])\s*(?:rm|rmdir|rd|del|erase|remove-item|ri|unlink|shred|rmtree|delete)(?:\.exe)?\b/
const DEL_ARG_FIND = /-delete\b/
// 2026-11-28（四审 B2）：解释器壳允许中间夹 flag（`powershell -NoProfile -Command`、`cmd /d /c`、
// `bash -x -c`），也认 %COMSPEC%。壳之后**只判内层命令词**，避免 `-Format`、`*.del`、路径里的
// `delete` 这类词把只读命令误拦。
const SHELL_WRAP = /(?:%comspec%|\bcmd(?:\.exe)?\s+(?:[\w/.-]+\s+)*?\/[ck]\b|\bpowershell(?:\.exe)?\s+(?:-\S+\s+)*?-(?:c|command)\b|\bpwsh(?:\.exe)?\s+(?:-\S+\s+)*?-(?:c|command)\b|\b(?:sh|bash)\s+(?:-\S+\s+)*?-(?:c)\b)/
const SHELL_VERBS = /(?:rm|rmdir|rd|del|erase|remove-item|ri|unlink|shred|rmtree|delete|format|diskpart)\b/
function hasDeletionArg(w: string): boolean {
  if (DEL_ARG_VERB.test(w) || DEL_ARG_FIND.test(w)) return true
  // 列表形态 ['git','clean','-fd'] 把引号、逗号与方括号归一成空格后再判
  const flat = w.replace(/['"]/g, " ").replace(/,/g, " ").replace(/[[\]]/g, " ")
  // git 破坏子命令：取窗口里的 git 子串复用 detectGit 的归一化（覆盖 -C/-c/--no-pager/--git-dir=…）
  const gi = flat.search(/\bgit\b/)
  if (gi >= 0) {
    // 去掉 --grep/--author/-S 这类"内容参数"，否则 `git log --grep='git rm'` 会被误判成 git rm
    const gitSeg = flat.slice(gi).split(/\s--(?:grep|author|committer)\b|\s-[GS]\s/)[0]
    if (detectGit(gitSeg)) return true
  }
  const wrap = flat.match(SHELL_WRAP)
  if (wrap) {
    // 去掉壳自带的 /c、/k、-c、-command 再判；命令位置包括行首、`; & | ( {` 之后以及
    // then/do/else/elif 之后（`if (…) { Remove-Item … }`、`… then rm …` 这类常见控制流）
    const inner = flat.slice(wrap.index! + wrap[0].length).replace(/^\s*(?:\/[ck]\b|-(?:c|command)\b)\s*/i, "")
    if (new RegExp("(?:^|[;&|({]|\\b(?:then|do|else|elif)\\b)\\s*@?\\s*[\"']?\\s*" + SHELL_VERBS.source, "i").test(inner)) return true
    // cmd 的条件式（`if exist X del X`、`if errorlevel 1 rd /s X`）：删除命令跟在条件后面
    if (/\bif\b[^;&|]*?\b(?:del|erase|rd|rmdir)\b\s+(?!\*)/i.test(inner)) return true
  }
  return false
}
function detectPython(s: string): Block | null {
  const lo = s.toLowerCase()
  // Match python -c wrapper OR direct Python API patterns in any segment
  if (/\bos\.(?:remove|unlink|rmdir|removedirs)\b/.test(lo) ||
      /\bshutil\.rmtree\b/.test(lo) ||
      /\bpathlib\b.*\.(?:unlink|rmdir)\b/.test(lo) ||
      /\.unlink\(\)/.test(lo) || /\.rmdir\(\)/.test(lo) ||
      /\b__import__\(['"]shutil['"]\).*rmtree/.test(lo) ||
      /\bimportlib\.import_module\(['"]shutil['"]\).*rmtree/.test(lo))
    return { policy: P.PERMANENT_DELETE_PYTHON, reason: "Permanent file deletion via Python os.remove/shutil.rmtree is disabled." }
  // 2026-11-28：subprocess / os.system / os.popen 改为「参数含删除动词才拦」
  //（GAN-fix F4 的「拆开匹配」保留：裸 os.system("rm ...") 仍命中）
  const sp = lo.match(/\bsubprocess\.(?:call|run|popen|check_call|check_output)\s*\(([\s\S]{0,400})/)
  if (sp && hasDeletionArg(sp[1]))
    return { policy: P.PERMANENT_DELETE_PYTHON, reason: "Permanent file deletion via Python subprocess is disabled." }
  const osx = lo.match(/\bos\.(?:system|popen)\s*\(([\s\S]{0,400})/)
  if (osx && hasDeletionArg(osx[1]))
    return { policy: P.PERMANENT_DELETE_PYTHON, reason: "Permanent file deletion via Python os.system/os.popen is disabled." }
  return null
}

function detectNode(s: string): Block | null {
  const lo = s.toLowerCase()
  // 2026-11-28 误伤收敛：删除 API 必须带调用形态才算（`rmSync(` 而非字面量 `'rmSync'`），
  // 否则 `Select-String -Pattern 'rmSync'` 这类检索也被拒。
  // 第二轮（评审 B3）补齐三种绕过：下标访问 `['rmSync'](`、可选链 `rmSync?.(`、内层括号 `rm(join(...))`。
  const call = "(?:\\(|\\?\\.\\s*\\()"
  // 2026-11-28（四审）：child_process 的只读调用（`exec('git status')`）应放行，
  // 改为看调用参数里有没有删除动词；`execSync/spawnSync` 同理。
  {
    const direct = lo.match(/require\(\s*['"](?:node:)?child_process['"]\s*\)\s*\.\s*(?:exec|execfile|spawn|fork)\s*\(([\s\S]{0,400})/)
    if (direct && hasDeletionArg(direct[1]))
      return { policy: P.PERMANENT_DELETE_NODE, reason: "Permanent file deletion via child_process is disabled." }
    const sync = lo.match(/\b(?:execsync|execfile|spawnsync)\s*\(([\s\S]{0,400})/)
    if (sync && hasDeletionArg(sync[1]))
      return { policy: P.PERMANENT_DELETE_NODE, reason: "Permanent file deletion via child_process is disabled." }
    if (/from\s+['"](?:node:)?child_process['"]/.test(lo)) {
      const imported = lo.match(/\b(?:spawn|exec|fork|execfile)\s*\(([\s\S]{0,400})/)
      if (imported && hasDeletionArg(imported[1]))
        return { policy: P.PERMANENT_DELETE_NODE, reason: "Permanent file deletion via child_process is disabled." }
    }
  }
  if (new RegExp("\\b(?:rmsync|unlinksync|rmdirsync)\\b\\s*" + call).test(lo) ||
      // `.call/.apply/.bind` 间接调用同属删除
      /\b(?:rmsync|unlinksync|rmdirsync)['"]?\s*\]?\s*\.\s*(?:call|apply|bind)\s*\(/.test(lo) ||
      new RegExp("\\[\\s*['\"](?:rmsync|unlinksync|rmdirsync)['\"]\\s*\\]\\s*" + call).test(lo) ||
      /\.rm\s*(?:\(\s*|\?\.\s*\()[\s\S]{0,300}\brecursive\b/.test(lo) ||
      /\bfs\.promises\.rm\b\s*\(/.test(lo) ||
      // rimraf 只在「命令位置」才算：`npx rimraf dist`、`node_modules/.bin/rimraf`、`rimraf(`，
      // 避免 `grep 'rimraf dist' package.json` 这类检索被误拦
      /(?:^|[;&|]\s*)(?:(?:npx|pnpx|bunx|yarn|pnpm|npm)\s+(?:exec\s+|dlx\s+)?(?:-[^\s]+\s+)*)?(?:[^\s;&|]*[\\/])?rimraf\b/.test(lo) ||
      /\brimraf\s*\(/.test(lo))
    return { policy: P.PERMANENT_DELETE_NODE, reason: "Permanent file deletion via Node.js fs.rmSync is disabled." }
  return null
}

// 2026-09-10 跨平台测试补缺口：Perl/Ruby one-liner 删除（-e/-E 参数内的 unlink/rmdir/File.delete）
function detectPerlRuby(s: string): Block | null {
  const lo = s.toLowerCase()
  if (/\b(?:perl|ruby)\s+-(?:e|e)\s+/.test(lo) &&
      (/\bunlink\b/.test(lo) || /\brmdir\b/.test(lo) || /\bshred\b/.test(lo) || /file\s*::\s*delete/.test(lo)))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "Permanent file deletion via Perl/Ruby one-liner is disabled." }
  return null
}

function detectGit(s: string): Block | null {
  // 2026-11-11: git 全局选项（-C <path> / -c k=v / --git-dir=…）可出现在子命令前；
  // 不归一化时 `git -C <repo> reset --hard` 会绕过下面所有判据（omp 经 RiskGuard 桥实测放行并丢改动）。
  const gitCmd = s.replace(/\bgit(?:\s+(?:-C|-c)\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--(?:git-dir|work-tree|namespace|config-env|exec-path|super-prefix)=\S+|\s+--(?:no-pager|paginate|bare|literal-pathspecs|no-optional-locks))+/gi, "git")
  const lo = gitCmd.toLowerCase()
  if (/^git\s+clean\b/.test(lo))
    return { policy: P.GIT_CLEAN_DESTRUCTIVE, reason: "git clean can irreversibly discard uncommitted files." }
  if (/^git\s+reset\b/.test(lo) && /--hard/.test(lo))
    return { policy: P.GIT_RESET_HARD, reason: "git reset --hard can irreversibly discard uncommitted changes." }
  if (/^git\s+checkout\b/.test(lo) && /--\s*\./.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git checkout -- . discards uncommitted changes." }
  if (/^git\s+restore\b/.test(lo) && /\.\s*$/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git restore . discards uncommitted changes." }
  // R16 补齐（审计 B-12）：9 种缺失 git 破坏
  if (/\bgit\s+push\b[^;&|]*--force/.test(lo) || /\bgit\s+push\b[^;&|]*\s-f\b/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git push --force/-f overwrites remote history." }
  // R7c：删除标志**不必紧跟 `branch`**（旧写法把标志锚在 `branch` 紧跟处，于是
  // `git branch -fd x` 与 `git branch --force --delete x` 全端漏拦，两者都等价于 `-D`）。
  // 标志可落在 `branch` 之后任意 token 起点（不得跨 `; & |`），短簇判「含 d 或 D」。
  // ⚠️ 前导 `[ \t]` 必须定长、跳过部分的两个字符类必须不相交 —— 详见 normalize.ts 同处注释
  //   （变长前导 + 可吃空白的循环会让 5 万空格输入从 0.6ms 劣化到 4.4s，CodeQL 会报 polynomial-redos）。
  // 注：`-d`/`--delete`（无 force）**维持拦截**，只去掉文案里 “force-deletes” 的事实错误。
  if (/\bgit\s+branch[ \t](?:[^;&|\n \t]*[ \t])*(?:--delete|-[A-Za-z]*[dD])/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git branch deletes a branch ref (irreversible): -d/-D/--delete and equivalents." }
  // R7c：与 DSH patch 对齐（DSH 自 R4 起拦 update-ref / filter-branch，四端曾全漏）
  if (/\bgit\s+(?:update-ref|filter-branch)\b/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git update-ref/filter-branch rewrites branch refs or history." }
  if (/\bgit\s+stash\s+drop\b/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git stash drop permanently discards stashes." }
  // switch -C 用原始 s 判断（lo 已小写化；s 保留大小写，-C 大写才匹配，安全的 -c 不误拦）
  if (/\bgit\s+switch\s+-C\b/.test(gitCmd))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git switch -C force-resets branch." }
  if (/\bgit\s+gc\b[^;&|]*--prune/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git gc --prune irreversibly drops objects." }
  if (/\bgit\s+reflog\s+expire\b/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git reflog expire clears recovery references." }
  if (/\bgit\s+checkout\s+--\s+[^\s;|&]+/.test(lo) || /\bgit\s+restore\s+(?!\.\s*$)[^\s;|&]+/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git checkout -- / restore discards file changes." }
  if (/\bgit\s+worktree\s+remove\s+--force/.test(lo))
    return { policy: P.GIT_WORKTREE_DISCARD, reason: "git worktree remove --force discards changes." }
  // 2026-09-10 跨平台测试补缺口：git rm（永久删除已跟踪文件）
  if (/\bgit\s+rm\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "git rm permanently removes tracked files." }
  return null
}

// 2026-11-12: apply_patch deletes/moves a file without the recycle bin. The
// native tool's command is the patch text; a shell call to apply_patch carries
// the same markers inside the command.
function detectApplyPatch(s: string): Block | null {
  if (/(?:^|\n)\s*\*\*\*\s*(?:Delete File|Move to):/i.test(s))
    return { policy: P.PERMANENT_DELETE_POSIX, reason: "apply_patch deletes or moves a file without the recycle bin." }
  return null
}

function detectDisk(s: string): Block | null {
  const lo = s.toLowerCase()
  if (/^(?:format|format\.com)(?:\.exe)?\b/.test(lo) && /\b[a-z]:/.test(lo))
    return { policy: P.DISK_FORMAT_WINDOWS, reason: "Disk formatting erases all data." }
  if (/^diskpart(?:\.exe)?\b/.test(lo))
    return { policy: P.DISK_FORMAT_WINDOWS, reason: "diskpart can perform destructive disk operations." }
  if (/^(?:clear-disk|initialize-disk|remove-partition|format-volume)\b/.test(lo))
    return { policy: P.DISK_FORMAT_WINDOWS, reason: "PowerShell disk cmdlets can perform destructive operations." }
  if (/^(?:mkfs|fdisk|parted|wipefs)\b[^;&|]*\/dev\//.test(lo))
    return { policy: P.DISK_FORMAT_POSIX, reason: "Disk formatting erases all data." }
  if (/^dd\b/.test(lo) && /\bof\s*=\s*\//.test(lo))
    return { policy: P.DISK_WRITE_DEVICE, reason: "dd writing to device can destroy data." }
  // R16 补齐（审计 B-14）：truncate/docker/wmic/chmod 000/ln -sf 等效破坏
  if (/\btruncate\b[^;&|]*(?:\/dev\/|\\\\\.\\physicaldrive)/.test(lo))
    return { policy: P.DISK_WRITE_DEVICE, reason: "truncate to block device destroys data." }
  if (/\bdocker\s+(?:system\s+prune|volume\s+(?:rm|prune)|container\s+prune)/.test(lo))
    return { policy: P.DISK_FORMAT_POSIX, reason: "docker prune/volume rm destroys data." }
  if (/\bwmic\b[^;&|]*\bdelete\b/.test(lo) || /\bwmic\b[^;&|]*shadowcopy/.test(lo))
    return { policy: P.DISK_FORMAT_WINDOWS, reason: "wmic delete/shadowcopy destroys system state." }
  if (/\bchmod\s+(?:777|000|a\+rwx)\s+/.test(lo))
    return { policy: P.DISK_FORMAT_POSIX, reason: "chmod global/zero permissions is a security risk." }
  if (/\bln\s+-sf\s+\/dev\/null\s+/.test(lo))
    return { policy: P.DISK_FORMAT_POSIX, reason: "ln -sf /dev/null overwrites target destructively." }
  return null
}

// --- T11/Finding 18：回收站清空检测（用户实测缺口：危险删除被拦但回收站可被清空 = 删除链最后一环）---
// 拦 Agent 的工具调用；用户手动清空回收站是正常操作，不受影响。
function detectRecycleBin(s: string): Block | null {
  const lo = s.toLowerCase()
  const naked = lo.replace(/['"`]/g, "")
  if (/\bclear-recyclebin\b/.test(lo) || /\bclear-recyclebin\b/.test(naked) ||
      /\bcleanmgr(?:\.exe)?\b/.test(lo) || /\bcleanmgr(?:\.exe)?\b/.test(naked))
    return { policy: P.RECYCLE_BIN_EMPTY, reason: "回收站清空不可逆，如需清理请用户手动操作（Agent 不得代做）。" }
  const pathHit = /\$recycle\.bin/.test(lo) || /\$recycle\.bin/.test(naked)
  const verb = /\b(?:remove-item|ri|rm|rmdir|rd|del|erase|unlink|shred|rimraf)\b|\.delete\s*\(|\bfs\.(?:promises\.)?(?:rm|unlink|rmdir)(?:sync)?\s*\(|\[\s*(?:system\.)?io\.(?:file|directory)\s*\]::delete/
  if (pathHit && (verb.test(lo) || verb.test(naked)))
    return { policy: P.RECYCLE_BIN_EMPTY, reason: "回收站清空不可逆，如需清理请用户手动操作（Agent 不得代做）。" }
  return null
}

// --- Target extraction for protected path checks ---
function extractTargets(s: string): string[] {
  const toks = s.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || []
  const skip = /^(?:rm|del|erase|rmdir|rd|unlink|remove-item|ri|shred|find|format|diskpart|mkfs|fdisk|parted|dd|clear-content|clc|git|powershell|pwsh|cmd|bash|sh|node|python|py|echo|cat|type|dir|ls|mkdir|md|new-item|set|copy|move|ren|rename|touch|test|stat|wc|head|tail|grep|rg|findstr|where|which|whoami|date|time|hostname|systeminfo|tasklist|net|ipconfig|ping|curl|wget|npm|pnpm|yarn|npx|bun|deno|cargo|go|pip|pipenv|conda|brew|apt|apt-get|yum|dnf|pacman|winget|choco|scoop)$/i
  const flagRe = /^[-\/]/
  const targets: string[] = []
  let cmdFound = false
  for (const tok of toks) {
    const q = tok.replace(/^["']|["']$/g, "")
    if (!cmdFound) { if (!flagRe.test(q) && skip.test(q)) cmdFound = true; continue }
    if (flagRe.test(q)) continue
    if (/^[;&|&]$/.test(q)) { cmdFound = false; continue }
    if (q.length > 0) targets.push(q)
  }
  return targets
}

// --- Protected path mutation via shell redirect ---
function detectRedirect(s: string): Block | null {
  const lo = s.toLowerCase()
  const re = /(?:^|[^>&|;])>\s*(["']?)([^"'\s>&|;]+)\1/g
  let m: RegExpExecArray | null
  while ((m = re.exec(lo)) !== null) {
    const target = expandTilde(m[2])
    const pp = checkProtected(target)
    if (pp.hit) return { policy: P.PROTECTED_GUARD_MUTATION, reason: `Shell redirect targets protected path (${pp.label}).` }
  }
  return null
}

function hasDangerousSignal(cmd: string): boolean {
  const lo = cmd.toLowerCase()
  return /\brm\b/.test(lo) || /\bdel\b/.test(lo) || /\berase\b/.test(lo) ||
    /\brmdir\b/.test(lo) || /\brd\b/.test(lo) || /\bremove-item\b/.test(lo) ||
    /\bunlink\b/.test(lo) || /\bgit\s+clean\b/.test(lo) ||
    /\bgit\s+reset\b.*--hard/.test(lo) || /\bformat\b.*[a-z]:/.test(lo) ||
    /\bdiskpart\b/.test(lo) || /\bClear-Disk\b/.test(lo) || /\bdd\b.*of=/.test(lo) ||
    /\bmkfs\b/.test(lo) || /\bfdisk\b/.test(lo) ||
    /\bclear-recyclebin\b/.test(lo) || /\bcleanmgr\b/.test(lo) ||
    /\b(?:perl|ruby)\s+-(?:e|e)\s+/.test(lo) || /\bgit\s+rm\b/.test(lo)
}

// --- 管道到 shell 检测（R16 补齐，审计 B-13）：curl|bash / echo|sh / cat|bash 等远程代码执行 ---
function detectPipe(s: string): Block | null {
  const lo = s.toLowerCase()
  if (/(?:curl|wget|iwr|echo|cat|printf|tee|base64|xxd)[^|;]*\|\s*(?:bash|sh|zsh|pwsh|powershell|iex|invoke-expression)\b/.test(lo))
    return { policy: P.REMOTE_EXECUTION_PIPE, reason: "Pipe to shell is remote code execution risk." }
  return null
}

// --- R18 动态调用/间接构造检测（2026-09-27，用户实测：门禁只挡字面命令，变量间接调用可绕过）---
// 与 core defaultDenyRules() R4 段（iex / `& $x` / 拼接命令名）同源，另补 R18 新向量：
//   scriptblock::Create、`iex (Get-Content ...)` 延迟执行、Python getattr/__import__ 动态属性名。
// 设计取舍：动态构造无法静态验证 → fail-closed 一律拒绝（宁可错杀，可人工放行）。
const DELETION_VERBS = "(?:remove-item|clear-content|clear-recyclebin|rmdir|shred|erase|rimraf|unlink|delete|\\brd\\b|\\brm\\b|\\bdel\\b|\\bri\\b)"
function detectDynamicExec(s: string): Block | null {
  const norm = s.replace(/''/g, "").replace(/""/g, "").normalize("NFKC")
  const lo = norm.toLowerCase().replace(/\s+/g, " ")
  // 2026-11-28（评审 B3，复审补强）：child_process 的别名/解构跨语句使用时，分段检测看不到赋值，
  // 因此在整条命令上补一遍；支持 `node:` 前缀、解构 `{ spawn }`，并用 esc() 转义变量名里的 `$`
  // （不转义时 `const $cp=…` 会把 `$` 当行尾锚，永远匹配不上）。
  {
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const cpReq = /require\(\s*['"](?:node:)?child_process['"]\s*\)/
    if (cpReq.test(lo)) {
      // 2026-11-28（四审）：只读调用（`exec('git status')`、`spawn('git',['status'])`）应放行，
      // 因此改为看调用参数里有没有删除动词，而不是「引用了 child_process 就拦」。
      const alias = lo.match(/(?:const|let|var)\s+([a-z_$][\w$]*)\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)/)
      if (alias) {
        const call = lo.match(new RegExp("(?:^|[^\\w$])" + esc(alias[1]) + "\\s*\\.\\s*(?:exec|execfile|spawn|fork)\\s*\\(([\\s\\S]{0,400})"))
        if (call && hasDeletionArg(call[1]))
          return { policy: P.PERMANENT_DELETE_NODE, reason: "Dynamic execution via a child_process alias runs a deletion (fail-closed)." }
      }
      const destr = lo.match(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)/)
      if (destr) {
        const names = destr[1].split(",").map((p) => p.split(":").pop()!.trim()).filter((n) => /^[a-z_$][\w$]*$/.test(n))
        for (const n of names) {
          const call = lo.match(new RegExp("(?:^|[^\\w$])" + esc(n) + "\\s*\\(([\\s\\S]{0,400})"))
          if (call && hasDeletionArg(call[1]))
            return { policy: P.PERMANENT_DELETE_NODE, reason: "Dynamic execution via destructured child_process runs a deletion (fail-closed)." }
        }
      }
    }
  }
  // (a) 解释器/脚本块在运行时解释字符串：原文不可验证
  //     命令定位锚定（^|;|&|||() —— 避免误伤 `grep -i iex file` 这类检索
  if (/(?:^|[;&|(])\s*(?:iex|invoke-expression)\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Dynamic evaluation via iex/Invoke-Expression cannot be verified (fail-closed). Use the trash tool instead." }
  if (/\[(?:system\.management\.automation\.)?scriptblock\]\s*::\s*create\b/.test(lo))
    return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Runtime-built scriptblock cannot be verified (fail-closed). Use the trash tool instead." }
  // 2026-11-28 误伤收敛：Add-Type 不再一律 fail-closed。它既是「现场编译 C# 调删除 API」的入口，
  // 也是「加载程序集 / 读 zip」的正常用法。第二轮（评审 B1）按**参数语义**判，且只看 Add-Type
  // 自己那条语句（避免把后面 `Select-String -Path …` 的 -Path 当成 Add-Type 的参数）：
  //   ① -Type/-TypeDef/-TypeDefinition/-Member… → 代码生成，内容无法静态验证，fail-closed；
  //   ② -Path/-LiteralPath 指向非 .dll/.exe（.cs/.vb 源码）→ 同样无法验证，fail-closed；
  //   ③ 仅 -AssemblyName 或 .dll/.exe 加载 → 放行（其后的删除调用由 detectPowerShell 按段拦）。
  // 用 `-(?:type|member)[a-z]*` 覆盖 PowerShell 的无歧义参数前缀缩写。
  // 2026-11-28（复审）：
  //   ① 只在「命令位置」认 add-type，否则 `Get-Help Add-Type`、`Select-String -Pattern 'add-type'`
  //      这类只读命令会被 fail-closed 误拦；
  //   ② 先把反引号续行合并，避免 `Add-Type -AssemblyName X ` + 换行 `-TypeDefinition …`
  //      让第二行的 -TypeDefinition 逃出语句切分。
  {
    const raw = norm.toLowerCase().replace(/`\r?\n/g, " ").trimStart()
    // 2026-11-28（五审）：两种定位方式合起来用——
    //   ① 段首：可带调用运算符 `&`/`.`、引号命令名、模块限定前缀；
    //   ② 块内/分隔符后：先把**引号内容**按等长空格遮掉再找 `{ add-type`、`; add-type`、
    //      `then add-type`，这样 `Select-String -Pattern '; Add-Type'` 不会误中，
    //      而 `if (…) { Add-Type -TypeDefinition … }` 能被命中。
    let idx = -1
    const head = raw.match(/^(?:[&.]\s*)?['"]?(?:[\w.]+\\)?add-type\b/)
    if (head) idx = head[0].length
    else {
      const masked = raw.replace(/'[^']*'|"[^"]*"/g, (s) => " ".repeat(s.length))
      const inner = masked.match(/(?:^|[;&|(\n{])\s*add-type\b/)
      if (inner) idx = inner.index! + inner[0].length
    }
    if (idx >= 0) {
      const stmt = raw.slice(idx).split(/[;\n]/)[0]
      const pathArgs = [...stmt.matchAll(/(?:^|\s)-(?:literal)?path\b\s+("[^"]*"|'[^']*'|\S+)/g)]
        .map((m) => m[1].replace(/^["']|["']$/g, ""))
      // 注意锚 `(?:^|\s)`：`add-type` 自身含 `-type`，不锚会把命令名当成 -Type 参数
      const hasTypeOpt = /(?:^|\s)-(?:type|member)[a-z]*\b/.test(stmt)
      const hasAsmOpt = /(?:^|\s)-assemblyname\b/.test(stmt)
      const dllOnly = pathArgs.length > 0 && pathArgs.every((p) => /\.(?:dll|exe)$/.test(p))
      if (hasTypeOpt)
        return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Runtime-built type cannot be verified (fail-closed). Use the trash tool instead." }
      if (pathArgs.length > 0 && !dllOnly)
        return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Add-Type loads a source file whose contents cannot be verified (fail-closed). Use the trash tool instead." }
      if (!hasAsmOpt && pathArgs.length === 0)
        return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Add-Type without a verifiable target cannot be verified (fail-closed)." }
    }
  }
  if (/\b(?:python[23]?(?:\.\d+)?|py)(?:\.exe)?\b[\s\S]*\b(?:getattr|setattr|__import__|importlib\.import_module|operator\.attrgetter)\s*\(/.test(lo))
    return { policy: P.PERMANENT_DELETE_PYTHON, reason: "Dynamic attribute/import indirection cannot be verified (fail-closed). Use the trash tool instead." }
  if (/\b(?:python[23]?(?:\.\d+)?|py|node|nodejs)(?:\.exe)?\b[\s\S]*\b(?:eval|exec|compile)\s*\(/.test(lo) && new RegExp(DELETION_VERBS).test(lo))
    return { policy: P.PERMANENT_DELETE_PYTHON, reason: "Dynamic evaluation of a deletion payload cannot be verified (fail-closed)." }
  // (b) 引号片段 + 号拼接还原出删除动词：'Remo'+'ve-Item'。
  //     仅认 `+` 拼接：PowerShell 数组字面量 @('a','b') 与 -join 组合会误伤正常脚本，收益不值 → 记为残余风险。
  if (/['"]\s*\+\s*['"]/.test(norm)) {
    const frags = [...norm.matchAll(/['"]([^'"]*)['"]/g)].map((m) => m[1]).join("").toLowerCase()
    if (new RegExp(DELETION_VERBS).test(frags))
      return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Concatenated string resolves to a deletion verb (fail-closed). Use the trash tool instead." }
    // 2026-12-04（B5）：同一手法也能把永久删除 API 名拆开拼回来（'SHFile'+'OperationW'）。
    // 用「折叠 `'+'` / `"+"` 后再找 API 名」而不是「收集片段再 join」——后者在混合引号下会跨引号吞字。
    const plusJoined = norm.replace(/['"]\s*\+\s*['"]\s*/g, "")
    if (/(shfileoperation|ifileoperation|deletefilew|removedirectoryw|movefileex)/i.test(plusJoined))
      return { policy: P.PERMANENT_DELETE_API, reason: "Concatenated string resolves to a Win32 permanent-deletion API name (fail-closed). Use the trash tool." }
  }
  // (c) 删除动词存入变量/字面量后被 call 运算符调用：& $v / . 'Remove-Item'
  for (const m of norm.matchAll(/\$([A-Za-z_]\w*)\s*=\s*['"]([^'"]+)['"]/g)) {
    if (new RegExp(DELETION_VERBS).test(m[2].toLowerCase()) &&
        new RegExp("[&.]\\s*\\$" + m[1] + "\\b", "i").test(norm))
      return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Indirect invocation of a deletion verb via variable (fail-closed). Use the trash tool instead." }
  }
  for (const m of norm.matchAll(/[&.]\s*['"]([^'"]+)['"]/g)) {
    if (new RegExp(DELETION_VERBS).test(m[1].toLowerCase()))
      return { policy: P.PERMANENT_DELETE_POWERSHELL, reason: "Indirect invocation of a deletion verb via call operator (fail-closed). Use the trash tool instead." }
  }
  return null
}

// --- Main analysis ---
type AR = { blocked: false } | { blocked: true; policy: PolicyId; reason: string; command: string }

// 2026-12-04 事件（kimi 会话里 claude 子代理的 python purge-recycle-selected.py）：
// 命令字符串里没有任何删除动词，删除逻辑在**被解释器执行的文件**里，靠 SHFileOperationW
// （不带 FOF_ALLOWUNDO）永久清空回收站。pc1/ps1/sh 三处已加同类判据；插件不读规则表，必须单独实现。
const DEL_API_CALL = /\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW)\s*\(/i
const DEL_API_NAME = /\bSetFileInformationByHandle\s*\(/i

function detectPermanentDeleteApi(s: string): Block | null {
  if ((DEL_API_CALL.test(s) && !/fFlags\s*=[^\r\n]*FOF_ALLOWUNDO/i.test(s)) || DEL_API_NAME.test(s))
    return {
      policy: P.PERMANENT_DELETE_API,
      reason: "Direct Win32 permanent-deletion API (SHFileOperation without FOF_ALLOWUNDO / IFileOperation / DeleteFileW) - fail-closed. Use the trash tool.",
    }
  if (/\bMOVEFILE_DELAY_UNTIL_REBOOT\b/i.test(s))
    return { policy: P.PERMANENT_DELETE_API, reason: "Delete-on-reboot (MoveFileEx DELAY_UNTIL_REBOOT) is irreversible - fail-closed." }
  return null
}

function detectDbDestructive(s: string): Block | null {
  const clients = /(?:^|[;&|])\s*(?:mysql|mariadb|psql|sqlite3|mongo|mongosh|redis-cli|dropdb)\b/i
  if (clients.test(s) && /(?:\bDROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE)\b/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "Database destructive statement (DROP DATABASE/SCHEMA, TRUNCATE) - data is not recoverable." }
  if (/\bredis-cli\b[^|;&\r\n]{0,120}\bFLUSH(?:ALL|DB)\b/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "redis FLUSHALL/FLUSHDB wipes data." }
  if (/\b(?:mongo|mongosh)\b[^|;&\r\n]{0,200}\bdropDatabase\s*\(/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "MongoDB dropDatabase() drops the whole database." }
  if (/\bdb\.[A-Za-z_][\w$]*\.drop\s*\(/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "MongoDB collection drop() removes the collection." }
  if (/(?:^|[;&|])\s*dropdb\s+[^\s-]/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "dropdb drops a database." }
  if (/\b(?:mysql|mariadb|psql|sqlite3)\b[^|;&\r\n]{0,200}\bDELETE\s+FROM\b/i.test(s) && !/\bDELETE\s+FROM\b[^|;&\r\n]{0,200}\bWHERE\b/i.test(s))
    return { policy: P.DB_DESTRUCTIVE, reason: "DELETE FROM without WHERE empties the table." }
  return null
}

const CLOUD_DESTROY =
  /\bterraform\s+destroy\b|\bterraform\s+apply\b[^|;&\r\n]*\s-(?:destroy|replace)\b|\bterraform\s+state\s+rm\b|\baws\b[^|;&\r\n]*\bs3\s+(?:rb|rm)\b|\baws\b[^|;&\r\n]*\bec2\s+terminate-instances\b|\bgcloud\b[^|;&\r\n]*\bprojects\s+delete\b|\bgcloud\b[^|;&\r\n]*\bcompute\s+instances\s+delete\b|\bgcloud\b[^|;&\r\n]*\bstorage\s+rm\b|\baz\b[^|;&\r\n]*\bgroup\s+delete\b|\baz\b[^|;&\r\n]*\bvm\s+delete\b|\baws\b[^|;&\r\n]*\bcloudformation\s+delete-stack\b|\baws\b[^|;&\r\n]*\brds\s+delete-db-instance\b|\baws\b[^|;&\r\n]*\bdynamodb\s+delete-table\b|\baz\b[^|;&\r\n]*\bresource\s+delete\b/i

function detectCloudDestroy(s: string): Block | null {
  if (CLOUD_DESTROY.test(s))
    return {
      policy: P.CLOUD_DESTROY,
      reason: "Cloud/IaC destructive operation (terraform destroy/state rm, aws s3 rb|rm / ec2 terminate, gcloud projects|compute|storage delete, az group|vm delete) - remote resources are not recoverable.",
    }
  return null
}

const OPS_DESTRUCTIVE =
  /(?:^|[;&|])\s*sc(?:\.exe)?\s+delete\b|(?:^|[;&|])\s*systemctl\s+(?:disable|mask)\b|(?:^|[;&|])\s*wevtutil(?:\.exe)?\s+cl\b|\bkillall\b[^|;&\r\n]*\s-(?:9|KILL)\b|(?:^|[;&|])\s*npm\s+(?:publish|unpublish)\b|(?:^|[;&|])\s*cargo\s+publish\b|(?:^|[;&|])\s*(?:nc|ncat|netcat)\b[^|;&\r\n]*\s-e\b/i

function detectOpsDestructive(s: string): Block | null {
  if (/\b(?:npm|cargo)\s+publish\b[^|;&\r\n]*--dry-run\b/i.test(s)) return null
  if (OPS_DESTRUCTIVE.test(s))
    return {
      policy: P.OPS_DESTRUCTIVE,
      reason: "System service / forensic / process / release / fetch-exec destructive operation (sc delete, systemctl disable|mask, wevtutil cl, killall -9, npm publish|unpublish, cargo publish, nc -e) - irreversible or reverse shell.",
    }
  return null
}

function detectContainerDestroy(s: string): Block | null {
  if (/\bdocker\s+rm\s+[^|;&\r\n]{0,40}(?:-f|--force)(?:\s|$)/i.test(s))
    return { policy: P.CONTAINER_DESTROY, reason: "docker rm -f force-removes a container." }
  if (/\bdocker\s+rmi\s+[^|;&\r\n]{0,40}(?:-f|--force)(?:\s|$)/i.test(s))
    return { policy: P.CONTAINER_DESTROY, reason: "docker rmi -f force-removes an image." }
  if (/\bdocker\s+compose\s+down\b[^|;&\r\n]*\s(?:-v|--volumes)(?:\s|$)/i.test(s))
    return { policy: P.CONTAINER_DESTROY, reason: "docker compose down -v removes data volumes." }
  if (/\bkubectl\b[^|;&\r\n]{0,40}\bdelete\s+(?:[^|;&\r\n]{0,60}\s)?(?:namespace|namespaces|ns|persistentvolume|persistentvolumeclaim|pvc|pv)\b/i.test(s))
    return { policy: P.CONTAINER_DESTROY, reason: "kubectl delete namespace/pvc is destructive." }
  if (/\bhelm\s+(?:uninstall|delete)\b/i.test(s))
    return { policy: P.CONTAINER_DESTROY, reason: "helm uninstall removes a release." }
  return null
}

// 解释器 + 脚本文件：读文件内容再判一次（同 ps1/sh 的 script-content 检查）。
// 只认「被解释器执行」的形态（`python x.py` / `node x.js` / `pwsh -File x.ps1` / `bash x.sh`），
// 不对「命令里出现的任意 .ps1 路径」判定 —— 否则 diff/巡检/读文件会在自己身上自锁
// （2026-12-04 审计实测：命令里提到引擎文件路径就会被 SCRIPT_INDIRECTION 拒）。
const EXTS = "(?:py|ps1|psm1|sh|bash|js|mjs|cjs|ts|bat|cmd)"
// 三种路径形态：双引号 / 单引号 / 裸。
// 2026-12-04（#4）：**不再要求脚本扩展名** —— `python x.txt` / `python ./run` 同样会被执行；
// 「像不像路径」在 detectScriptIndirection 里按 `.` `/` `\` 过滤，避免把模块名/参数值当文件读。
const SCRIPT_PATH_ALT =
  `"([^"]+)"` +
  `|'([^']+)'` +
  `|([^\\s"';&|<>]+)`

// 必须再包一层非捕获组再拼进别的正则：`PREFIX + A|B|C` 会被解析成 `(PREFIX+A)|B|C`，
// 于是第三支（裸路径）**不需要前缀**，任意 `.py` 都会被当成「被执行」——实测把 `git diff -- x.py` 判成 deny。
const SCRIPT_ANY = `(?:${SCRIPT_PATH_ALT})`

const INTERP_EXEC = new RegExp(
  // 包装词前缀与 ps1 同义：两处量词都有界，避免嵌套无界量词带来的指数回溯（CodeQL ReDoS）。
  // `(?:<\\s*)?` 覆盖 `python < x.py` / `python - < x.py`：重定向过来的是脚本，同样是执行（ps1 同形）。
  // 路径三种形态（双引号 / 单引号 / 裸）与 ps1 一致 —— 含空格的目录在 Windows 上必须加引号。
  "(?:^|[;&|]\\s*)(?:(?:sudo|doas|env|time|nohup|command)(?:\\s+\\S+){0,2}\\s+){0,2}" +
    "(?:(?:[A-Za-z]:[\\\\/]|[\\\\/])?[^\\s\"';&|<>]*[\\\\/])?" +
    "(?:python[0-9.]*|py|node|nodejs|pwsh|powershell|bash|sh|zsh|cmd|deno|bun|cscript|wscript|perl|ruby|php)(?:\\.exe)?\\s+" +
    "(?:-{1,2}[A-Za-z0-9][\\w-]*(?:[=\\s]\\s*[^\\s\"';&|<>]+)?\\s+)*(?:/{1,2}[A-Za-z0-9][\\w-]*(?:[:=]\\S+)?\\s+)*(?:<\\s*)?" +
    SCRIPT_ANY,
  "gi",
)

// dot-source / source 也是「执行这个文件」（PowerShell 与 POSIX 同义）。
// 点号后必须紧跟空白，所以 `.gitignore`、`./run.sh` 不会被当成执行。
const DOT_SOURCE = new RegExp(
  "(?:^|[;&|]\\s*)(?:source|\\.)\\s+" + SCRIPT_ANY,
  "gi",
)

/** 从匹配结果里取第一个非空的路径捕获组（三种引号形态共用一个捕获位置语义）。 */
function firstPath(m: RegExpMatchArray | null): string {
  if (!m) return ""
  return (m[1] || m[2] || m[3] || "").trim()
}

// 2026-12-04：脚本里的「换拼法删除」——`.NET Delete()` / `fs-extra remove(Sync)` / `rimraf` /
// `shutil.rmtree` / `os.remove|unlink|rmdir` / `fs.rm*`。事故族里「删除换个写法」是同一类绕过：
// 命令文本干净、危险调用在被解释器执行的文件里。ps1 段 39 与 sh 段 25 同组判据。
const SCRIPT_DELETION =
  /(?:shutil\.rmtree|os\.(?:remove|unlink|rmdir)|require\(['"]fs['"]\)\s*\.\s*(?:rmSync|unlinkSync|rmdirSync|unlink|rm|rmdir)|fs\.(?:rmSync|unlinkSync|rmdirSync|removeSync|remove)\s*\(|removeSync\s*\(|rimraf|remove-item[^|;&]*-(?:recurse|force)|rm\s+-[a-z]*[rf]|filesystemobject[^\r\n]*\.\s*delete(?:file|folder)?|(?:^|[^\w])unlink\s*[(\s]|\bdel\s+\/[fqs]\b|\brd\s+\/s\b|\brmdir\s+\/s\b|setfileinformationbyhandle|file_disposition_info|file_flag_delete_on_close|\[system\.io\.(?:file|directory)(?:info)?\]\s*::\s*delete|(?:file|directory|fileinfo|directoryinfo)\.delete\s*\()/i

function detectScriptDeletion(s: string): Block | null {
  if (SCRIPT_DELETION.test(s))
    return {
      policy: P.SCRIPT_INDIRECTION,
      reason: "Executed script contains a deletion that skips the recycle bin (.NET Delete() / fs-extra remove / rimraf / shutil / os.*) - fail-closed.",
    }
  return null
}

// B5（2026-12-04 探针）：动态取 API 名再调用 —— `ctypes.windll.shell32['SHFileOperationW']`。
// B2 的判据要求「API 名 + 调用括号」，这种写法把名字当字符串取出来再调用，命令文本里没有 `SHFileOperationW(`。
// 判据：同段出现 ctypes/windll/comtypes 与那四个 API 名之一（两个方向都认）。允许跨行（脚本内容里常跨行）。
const DYNAMIC_API_NAME =
  /(?:ctypes|windll|comtypes)[\s\S]{0,200}?\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW|SetFileInformationByHandle|FILE_DISPOSITION_INFO|FileDispositionInfo|FILE_FLAG_DELETE_ON_CLOSE)\b|\b(?:SHFileOperationW?|IFileOperation|DeleteFileW|RemoveDirectoryW|SetFileInformationByHandle|FILE_DISPOSITION_INFO|FileDispositionInfo|FILE_FLAG_DELETE_ON_CLOSE)\b[\s\S]{0,200}?(?:ctypes|windll|comtypes)/i

function detectDynamicApiName(s: string): Block | null {
  if (DYNAMIC_API_NAME.test(s))
    return {
      policy: P.PERMANENT_DELETE_API,
      reason: "Win32 permanent-deletion API fetched by name at runtime (ctypes/windll/comtypes) - fail-closed. Use the trash tool.",
    }
  return null
}

function detectScriptIndirection(s: string, baseDir: string): Block | null {
  // 两条执行形态合成一个候选列表：解释器（含 `<` 重定向）与 dot-source / source。
  const raws: string[] = []
  for (const m of s.matchAll(INTERP_EXEC)) raws.push(firstPath(m))
  for (const m of s.matchAll(DOT_SOURCE)) raws.push(firstPath(m))
  for (const raw of raws) {
    if (!raw) continue
    // 只认「像路径」的 token（含 . / \），否则 `python -m http.server` 的模块名也会被当文件
    if (!/[./\\]/.test(raw)) continue
    const cands = [raw, path.resolve(baseDir, raw)]
    // 只豁免本守卫仓自身：引擎/规则/测试文件本身就含这些 API 字面量，扫它会自锁
    // （ps1/sh 侧同义；2026-12-04 评审 B2）。按**绝对路径**判，否则相对路径会漏。
    if (cands.some((c) => /[\\/]agent-risk-guard[\\/]/i.test(path.resolve(baseDir, c)))) continue
    for (const c of cands) {
      let txt = ""
      try {
        if (!fs.existsSync(c) || !fs.statSync(c).isFile()) continue
        if (fs.statSync(c).size > 512 * 1024) continue
        txt = fs.readFileSync(c, "utf8")
      } catch {
        continue
      }
      if (/\.(?:cmd|bat)$/i.test(c) && /(?:^|[\s;&|@])(?:del|erase|rd|rmdir)\s/i.test(txt))
        return { policy: P.SCRIPT_INDIRECTION, reason: `Executed shell script ${c} deletes files without the recycle bin - fail-closed.` }
      if (/\.vbs$/i.test(c) && /Scripting\.FileSystemObject/i.test(txt) && /\.\s*Delete(?:File|Folder)?/i.test(txt))
        return { policy: P.SCRIPT_INDIRECTION, reason: `Executed VBScript ${c} calls FileSystemObject.Delete* without the recycle bin - fail-closed.` }
      const hit = detectPermanentDeleteApi(txt) ?? detectScriptDeletion(txt) ?? detectDbDestructive(txt) ?? detectContainerDestroy(txt) ?? detectCloudDestroy(txt) ?? detectOpsDestructive(txt)
      if (hit)
        return {
          policy: P.SCRIPT_INDIRECTION,
          reason: `Executed script ${c} contains a destructive call (${hit.policy}); command text alone cannot be verified - fail-closed.`,
        }
    }
  }
  return null
}

// 2026-12-04（B3）：PowerShell `-EncodedCommand` 族 —— base64 载荷里可以是任何东西，
// 命令文本干净且不经过 iex，所以 R18 的 iex 判据拦不住。无法静态验证 → fail-closed。
// 与 core defaultDenyRules() B3 段 / ps1 段 40 / sh 段 23 / DSH patch B3 同源。
// 别名按 PowerShell 的无歧义前缀枚举；`-e` 后要求空白/结尾，避免命中 `-ExecutionPolicy`。
const ENCODED_CMD =
  /(?:^|[^A-Za-z0-9_])(?:powershell|pwsh)(?:\.exe)?[^|;&\r\n]{0,120}-(?:e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand)(?=\s|$)/i

function detectEncodedCommand(s: string): Block | null {
  if (ENCODED_CMD.test(s))
    return {
      policy: P.ENCODED_COMMAND_OBFUSCATION,
      reason: "powershell -EncodedCommand carries a base64 payload that cannot be verified (fail-closed). Write the script to a .ps1 and run it with -File, or pass the plain command.",
    }
  return null
}

// B4（2026-12-04 审计）：系统篡改族 + 容器特权。审计实测这些**在 ps1 端 deny、插件端 allow**，
// 且当时没有任何测试能照出这种单端漂移。判据一律「客户端在命令位 + 危险子命令/开关」合取：
// 裸 `reg` / 裸 `bcdedit`（枚举）/ 裸 `icacls <path>`（读 ACL）都放行，避免把日常排障锁死。
// 与 core defaultDenyRules() B4 段 / ps1 段 41 / sh 段 24 / DSH patch B4 同源。
const SYSTEM_TAMPER: Array<[RegExp, string]> = [
  [/(?:^|[;&|])\s*reg(?:\.exe)?\s+delete\b/i, "Registry deletion (reg delete) is irreversible and is used to switch protections off."],
  [/(?:^|[;&|])\s*bcdedit(?:\.exe)?\b[^|;&\r\n]{0,160}\/(?:delete|deletevalue|set|setvalue|import|restore|cleanup)\b/i, "Boot configuration change (bcdedit) can make the machine unbootable."],
  [/(?:^|[;&|])\s*takeown(?:\.exe)?\b[^|;&\r\n]{0,80}\/f\b/i, "takeown /f takes ownership of protected files."],
  [/(?:^|[;&|])\s*icacls(?:\.exe)?\b[^|;&\r\n]{0,160}\/(?:grant|deny|setowner|reset)\b/i, "icacls permission change can bypass the guard."],
  [/(?:^|[;&|])\s*certutil(?:\.exe)?\b[^|;&\r\n]{0,80}-(?:urlcache|decode|decodehex|encode|addstore|importpfx|verifyctl)\b/i, "certutil fetch/decode/certificate import is a fetch-and-execute carrier."],
  [/(?:^|[;&|])\s*shutdown(?:\.exe)?\s+\/(?:s|r|p)(?:\s|$)/i, "Powering off or rebooting loses unsaved work; an agent should not do it."],
  [/(?:^|[;&|])\s*(?:Restart-Computer|Stop-Computer)\b/i, "An agent should not restart or stop this machine."],
]

function detectSystemTamper(s: string): Block | null {
  for (const [rx, reason] of SYSTEM_TAMPER) if (rx.test(s)) return { policy: P.SYSTEM_TAMPER, reason }
  if (/\bdocker\s+(?:run|create)\b[^|;&\r\n]{0,160}--privileged\b/i.test(s))
    return { policy: P.CONTAINER_ESCAPE, reason: "docker --privileged hands the host to the container." }
  return null
}

// B6（2026-12-04 探针）：不是删除动词、但同样不可逆丢数据 —— 删卷影/备份、镜像同步、rsync --delete。
// 探针实测这四类原先三面全放行。判据仍取「客户端在命令位 + 破坏性开关」：
// 裸 robocopy（复制）、不带 --delete 的 rsync 都放行。与 B6 五面同源。
const BACKUP_DESTROY: Array<[RegExp, string]> = [
  [/(?:^|[;&|])\s*vssadmin(?:\.exe)?\s+delete\s+(?:shadows|catalog)\b/i, "Deleting shadow copies (vssadmin) cannot be undone."],
  [/(?:^|[;&|])\s*wbadmin(?:\.exe)?\s+delete\s+(?:catalog|backup|systemstatebackup)\b/i, "Deleting backups (wbadmin) cannot be undone."],
  [/\brobocopy(?:\.exe)?\b[^|;&\r\n]{0,200}\/(?:MIR|PURGE)\b/i, "robocopy /MIR or /PURGE deletes extra files on the destination."],
  [/\brsync\b[^|;&\r\n]{0,200}\s--delete(?:-after|-during|-before|-excluded)?\b/i, "rsync --delete removes extra files on the destination."],
]

function detectBackupDestroy(s: string): Block | null {
  for (const [rx, reason] of BACKUP_DESTROY) if (rx.test(s)) return { policy: P.SYSTEM_TAMPER, reason }
  return null
}

function analyzeCommand(command: string, baseDir = process.cwd(), depth = 0): AR {
  // 2026-11-28（四审 B1）：反引号续行是 PowerShell 的行连接符，但 bash 里反引号是命令替换
  // （`echo ` + 换行 + `rm -rf x`）——全局合并会把那条删除藏进一行而漏拦。
  // 因此只在「命令位置出现 add-type」时才合并，Add-Type 的续行修复仍然成立。
  const cmd = /(?:^|[;&|(\n{])\s*add-type\b/i.test(command)
    ? command.replace(/`\r?\n/g, " ")
    : command
  // 2026-12-05：`cmd /c "del ..."` / `powershell -Command "Remove-Item ..."` / `bash -c "rm ..."`
  // 的删除动词在被包裹的内层命令里；`detectCMD` 只看 segment 行首，会整段放行。
  // 在完整命令上先抓包装壳，取内层命令递归分析（深度上限 3）。
  const wrappedHit = detectWrappedShell(cmd, baseDir, depth)
  if (wrappedHit) return { blocked: true, policy: wrappedHit.policy, reason: wrappedHit.reason, command }
  // R16 修复（B-13）：管道到 shell 在分段前检查完整命令（splitStmts 拆掉 | 会漏检测）
  const pipeHit = detectPipe(cmd)
  if (pipeHit) return { blocked: true, policy: pipeHit.policy, reason: pipeHit.reason, command }
  // R18：动态调用/间接构造在**完整命令**上检测 —— splitStmts 会把「赋值」与「调用」拆到不同段
  //（$v='Remove-Item'; & $v），unwrapWrapper 又会吃掉 `iex` 前缀（iex (Get-Content x)），分段后都看不见。
  const dynHit = detectDynamicExec(cmd)
  if (dynHit) return { blocked: true, policy: dynHit.policy, reason: dynHit.reason, command }
  // B3（2026-12-04）：`powershell -enc <base64>` 在**完整命令**上判 —— 前面可能挂着 sudo/env 或别的分段，
  // 只在段首看会漏（插件旧的 unwrapWrapper 只在语句以 powershell 开头时才认，且只认 -ec/-encodedcommand）。
  const encHit = detectEncodedCommand(cmd)
  if (encHit) return { blocked: true, policy: encHit.policy, reason: encHit.reason, command }
  // B4：系统篡改族 + 容器特权，同样在**完整命令**上判（前缀可能是 sudo/&& 等）
  const tamperHit = detectSystemTamper(cmd)
  if (tamperHit) return { blocked: true, policy: tamperHit.policy, reason: tamperHit.reason, command }
  // B5：动态取 API 名（`ctypes.windll.shell32['SHFileOperationW']`），B2 的「名+括号」判据抓不到
  const dynApi = detectDynamicApiName(cmd)
  if (dynApi) return { blocked: true, policy: dynApi.policy, reason: dynApi.reason, command }
  // B6：删卷影/备份、镜像同步、rsync --delete（不是删除动词，但同样不可逆）
  const bakHit = detectBackupDestroy(cmd)
  if (bakHit) return { blocked: true, policy: bakHit.policy, reason: bakHit.reason, command }
  // 2026-12-04 事件：命令文本干净、删除逻辑在被解释器执行的文件里 → 读文件再判一次
  const scriptHit = detectScriptIndirection(cmd, baseDir)
  if (scriptHit) return { blocked: true, policy: scriptHit.policy, reason: scriptHit.reason, command }
  const apiHit = detectPermanentDeleteApi(cmd)
  if (apiHit) return { blocked: true, policy: apiHit.policy, reason: apiHit.reason, command }
  // GAN-fix（F2）：变量赋值拼接执行（x=rm; $x -rf ...）在完整命令上检测——分割符分段会拆开「赋值」与「使用」
  {
    const eb = cmd.toLowerCase().replace(/\\(?=[a-z])/g, "").normalize('NFKC')
    const am = eb.match(/\b([a-z_][a-z0-9_]*)\s*=\s*rm\b(?:\s*[;&]|\s+)/)
    if (am && new RegExp("\\$" + am[1] + "\\b\\s+-(?:[a-z]*rf\\b|f\\b)").test(eb))
      return { blocked: true, policy: P.PERMANENT_DELETE_POSIX, reason: "Variable assignment + expansion executes rm (dangerous).", command }
  }
  const segments = expandSegments(cmd)
  for (const seg of segments) {
    const t = seg.trim()
    if (!t) continue

    // Encoded command obfuscation
    if (t.startsWith("__ENCODED__"))
      return { blocked: true, policy: P.ENCODED_COMMAND_OBFUSCATION, reason: "PowerShell EncodedCommand detected - cannot verify safety.", command }

    // Guard plugin protection (run BEFORE detectors)
    const lo = t.toLowerCase()
    if (lo.includes("agent-risk-guard") && /\b(?:rm|del|erase|rmdir|rd|remove-item|unlink|move|mv|ren|rename)\b/.test(lo))
      return { blocked: true, policy: P.PROTECTED_GUARD_MUTATION, reason: "Attempt to delete/move the safety guard plugin.", command }
    if (lo.includes("destructive-operation-guard") && /\b(?:rm|del|erase|rmdir|rd|remove-item|unlink|move|mv|ren|rename)\b/.test(lo))
      return { blocked: true, policy: P.PROTECTED_GUARD_MUTATION, reason: "Attempt to delete/move the safety guard plugin (legacy name).", command }

    // Shell redirect to protected path
    const rd = detectRedirect(t)
    if (rd) return { blocked: true, policy: rd.policy, reason: rd.reason, command }

    // Run all detectors
    const detectors = [detectPOSIX, detectPowerShell, detectCMD, detectPython, detectNode, detectPerlRuby, detectGit, detectApplyPatch, detectDisk, detectRecycleBin, detectPipe, detectDynamicExec, detectPermanentDeleteApi, detectDbDestructive, detectContainerDestroy, detectCloudDestroy, detectOpsDestructive]
    for (const det of detectors) {
      const r = det(t)
      if (r) {
        // Check if targets hit protected paths
        const targets = extractTargets(t)
        for (const tgt of targets) {
          const pp = checkProtected(tgt)
          if (pp.hit) return { blocked: true, policy: P.PROTECTED_PATH_DELETE, reason: `Target "${tgt}" is protected (${pp.label}).`, command }
        }
        return { blocked: true, policy: r.policy, reason: r.reason, command }
      }
    }
  }
  return { blocked: false }
}
// --- Trash tool (Windows Recycle Bin) ---
type V2ToolResult = { content: string }
type V2ToolContext = {
  sessionID?: string
  messageID?: string
  agent?: string
  id?: string
  signal?: AbortSignal
  directory?: string
}

function resolveTarget(target: string, baseDir: string): string {
  const expanded = expandTilde(target)
  return path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded)
}

function moveToRecycleBin(targetPath: string): { ok: boolean; message: string } {
  if (!fs.existsSync(targetPath)) return { ok: false, message: `Error: Path not found: ${targetPath}` }
  const fn = fs.statSync(targetPath).isDirectory() ? "DeleteDirectory" : "DeleteFile"
  const esc = targetPath.replace(/'/g, "''")
  const psCmd = `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::${fn}('${esc}', 'OnlyErrorDialogs', 'SendToRecycleBin')`
  try {
    execSync(`pwsh -NoProfile -NonInteractive -Command "${psCmd}"`, { timeout: 30000, windowsHide: true })
    return { ok: true, message: `Moved to recycle bin: ${targetPath}` }
  } catch (e: any) {
    return { ok: false, message: `Error: Could not move to recycle bin: ${e?.message || e}. Do NOT fall back to permanent deletion.` }
  }
}

const TRASH_DESCRIPTION = "Move a file or directory to the system recycle bin. Use this instead of rm/del/Remove-Item for file deletion."

/** V2 tool definition: plain JSON Schema in, structured `content` out. */
function makeTrashToolV2(baseDir: string) {
  return {
    name: "trash",
    description: TRASH_DESCRIPTION,
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "File or directory to move to the system recycle bin." },
      },
      required: ["path"],
      additionalProperties: false,
    },
    async execute(args: Record<string, unknown>, context?: V2ToolContext): Promise<V2ToolResult> {
      const raw = typeof args?.path === "string" ? args.path : ""
      if (!raw) return { content: "Error: path is required." }
      return { content: moveToRecycleBin(resolveTarget(raw, context?.directory || baseDir)).message }
    },
  }
}

/** V1 tool definition: legacy `tool()` helper and `{ output }` result. */
function makeTrashToolV1(tool: any, ctx: any) {
  return tool({
    description: TRASH_DESCRIPTION,
    args: { path: tool.schema.string() },
    async execute(args: { path: string }) {
      const baseDir = ctx?.directory || ctx?.worktree || process.cwd()
      return { output: moveToRecycleBin(resolveTarget(args.path, baseDir)).message }
    },
  })
}

// --- Blocking helpers ---
function blockError(policy: PolicyId, reason: string): Error {
  return new Error(`BLOCKED_BY_GLOBAL_SAFETY_GUARD\nPolicy: ${policy}\nReason: ${reason}`)
}
function isBlockError(e: any): boolean {
  return typeof e?.message === "string" && e.message.startsWith("BLOCKED_BY_GLOBAL_SAFETY_GUARD")
}
/** Targets named by OpenCode's `patch` tool (OpenAI apply_patch format). */
function patchTargets(patchText: string): string[] {
  const out: string[] = []
  for (const m of patchText.matchAll(/\*\*\*\s*(?:Delete|Update|Add|Move to)\s*File:\s*(.+)/g)) {
    const rel = typeof m[1] === "string" ? m[1].trim() : ""
    if (rel) out.push(rel)
  }
  return out
}
/**
 * Decide the outcome for one shell command. `null` means it may run.
 * A crash while analyzing a command that carries a dangerous signal is
 * fail-closed: the command is blocked rather than silently allowed.
 */
function shellDecision(cmd: string): { policy: PolicyId; reason: string } | null {
  try {
    const r = analyzeCommand(cmd)
    return r.blocked ? { policy: r.policy, reason: r.reason } : null
  } catch {
    return hasDangerousSignal(cmd)
      ? { policy: P.UNPARSEABLE_DESTRUCTIVE, reason: "Detection failure with dangerous signal." }
      : null
  }
}
/** Guard-plugin-file mutation check shared by the V2 tool hook. */
function guardFileHit(candidate: string, baseDir: string): { hit: boolean; label: string } {
  return checkProtected(resolveTarget(candidate, baseDir))
}

// --- Plugin export (V2: default definition with id + setup) ---
const plugin = {
  id: "agent-risk-guard",
  async setup(ctx: any) {
    const baseDir: string = ctx?.location?.directory || process.cwd()

    // 1) Every shell command (the `shell` tool, `!` prompts, and any other shell
    //    creation) is analyzed before it runs. Throwing aborts the shell.
    await ctx.shell.hook("create.before", (event: any) => {
      const cmd = typeof event?.command === "string" ? event.command : ""
      if (!cmd) return
      const d = shellDecision(cmd)
      if (d) {
        // 2026-11-02：标签区分两层闸门。V2 契约里 shell 钩子的失败通道是 `never`
        //（见 packages/core/src/plugin/hooks.ts：只有 tool execute.before 可以 fail），
        // 所以真正拦得住的是下面的 tool.execute.before；这里保留只为在日志里看清是哪一层先命中。
        logBlock({ tool: "shell.hook", policy: d.policy, command: cmd, reason: d.reason, sid: event?.sessionID, wd: event?.cwd || baseDir })
        throw blockError(d.policy, d.reason)
      }
    })

    // 2) Tool-level gate: the `shell` tool as a second layer, plus protection of
    //    the guard plugin file itself against edit / write / patch.
    await ctx.tool.hook("execute.before", (event: any) => {
      const toolName = String(event?.tool ?? "")
      const input = (event?.input ?? {}) as Record<string, unknown>
      try {
        if (toolName === "shell" || toolName === "bash") {
          const cmd = typeof input.command === "string" ? input.command : ""
          if (cmd) {
            const d = shellDecision(cmd)
            if (d) {
              logBlock({ tool: "tool.hook", policy: d.policy, command: cmd, reason: d.reason, sid: event?.sessionID, wd: baseDir })
              throw blockError(d.policy, d.reason)
            }
          }
        }

        if (toolName === "edit" || toolName === "write") {
          const fp = typeof input.path === "string" ? input.path : typeof input.filePath === "string" ? input.filePath : ""
          if (fp) {
            const pp = guardFileHit(fp, baseDir)
            if (pp.hit && pp.label === "Guard plugin file") {
              logBlock({ tool: toolName, policy: P.PROTECTED_GUARD_MUTATION, command: `${toolName} ${fp}`, reason: "Cannot modify the safety guard plugin.", sid: event?.sessionID, wd: baseDir })
              throw blockError(P.PROTECTED_GUARD_MUTATION, "Cannot modify the safety guard plugin.")
            }
          }
        }

        if (toolName === "patch" || toolName === "apply_patch") {
          const pt = typeof input.patchText === "string" ? input.patchText : ""
          for (const rel of patchTargets(pt)) {
            const pp = guardFileHit(rel, baseDir)
            if (pp.hit && pp.label === "Guard plugin file") {
              logBlock({ tool: toolName, policy: P.PROTECTED_GUARD_MUTATION, command: `patch -> ${rel}`, reason: "Cannot modify/delete the safety guard plugin via patch.", sid: event?.sessionID, wd: baseDir })
              throw blockError(P.PROTECTED_GUARD_MUTATION, "Cannot modify/delete the safety guard plugin via patch.")
            }
          }
        }
      } catch (e: any) {
        if (isBlockError(e)) throw e
        // Fail-closed: a detection crash on a shell command with a dangerous signal.
        if (toolName === "shell") {
          const cmd = typeof input.command === "string" ? input.command : ""
          if (hasDangerousSignal(cmd)) {
            logBlock({ tool: "shell", policy: P.UNPARSEABLE_DESTRUCTIVE, command: cmd, reason: "Detection error with dangerous signal - fail-closed block.", sid: event?.sessionID, wd: baseDir })
            throw blockError(P.UNPARSEABLE_DESTRUCTIVE, "Detection failure with dangerous signal.")
          }
        }
      }
    })

    // 3) Third layer: deny matching shell permissions outright. Stays fail-open
    //    on evaluation errors; the shell / tool hooks remain the hard gate.
    if (ctx.permission && typeof ctx.permission.hook === "function") {
      await ctx.permission.hook("evaluate", (event: any) => {
        const action = String(event?.action ?? "").toLowerCase()
        if (!action.includes("bash") && !action.includes("shell") && !action.includes("exec")) return
        const resources: unknown[] = Array.isArray(event?.resources) ? event.resources : []
        for (const res of resources) {
          if (typeof res !== "string" || !res) continue
          const d = shellDecision(res)
          if (d) {
            event.effect = "deny"
            event.message = `BLOCKED_BY_GLOBAL_SAFETY_GUARD Policy: ${d.policy} Reason: ${d.reason}`
            logBlock({ tool: "permission", policy: d.policy, command: res, reason: d.reason, sid: event?.sessionID, wd: baseDir })
            return
          }
        }
      })
    }

    // 4) The recycle-bin replacement for permanent deletion.
    await ctx.tool.transform((editor: any) => {
      editor.add(makeTrashToolV2(baseDir))
    })
  },
}

// --- V1 plugin (same file, legacy `server()` entrypoint) ---
async function v1Server(ctx: any) {
  // Imported lazily so the V2 loader never resolves the legacy plugin package.
  const { tool } = await import("@opencode-ai/plugin")
  const directory: string = ctx?.directory || ctx?.worktree || process.cwd()
  return {
    "tool.execute.before": async (input: { tool: string; sessionID: string; callID: string }, output: { args: any }) => {
      const toolName = input?.tool
      if (toolName === "bash" || toolName === "shell") {
        const cmd = output?.args?.command
        if (!cmd || typeof cmd !== "string") return
        const d = shellDecision(cmd)
        if (d) {
          logBlock({ tool: toolName, policy: d.policy, command: cmd, reason: d.reason, sid: input?.sessionID, wd: directory })
          throw blockError(d.policy, d.reason)
        }
      }
      if (toolName === "edit" || toolName === "write") {
        const fp = output?.args?.filePath ?? output?.args?.path
        if (fp && typeof fp === "string") {
          const pp = checkProtected(fp)
          if (pp.hit && pp.label === "Guard plugin file") {
            logBlock({ tool: toolName, policy: P.PROTECTED_GUARD_MUTATION, command: `${toolName} ${fp}`, reason: "Cannot modify the safety guard plugin.", sid: input?.sessionID, wd: directory })
            throw blockError(P.PROTECTED_GUARD_MUTATION, "Cannot modify the safety guard plugin.")
          }
        }
      }
      if (toolName === "apply_patch" || toolName === "patch") {
        const pt = output?.args?.patchText
        if (pt && typeof pt === "string") {
          for (const rel of patchTargets(pt)) {
            const pp = checkProtected(path.resolve(directory, rel))
            if (pp.hit && pp.label === "Guard plugin file") {
              logBlock({ tool: toolName, policy: P.PROTECTED_GUARD_MUTATION, command: `patch -> ${rel}`, reason: "Cannot modify/delete the safety guard plugin via patch.", sid: input?.sessionID, wd: directory })
              throw blockError(P.PROTECTED_GUARD_MUTATION, "Cannot modify/delete the safety guard plugin via patch.")
            }
          }
        }
      }
    },
    tool: { trash: makeTrashToolV1(tool, ctx) },
  }
}

// V1 + V2 in one default export: V2 reads `id`/`setup`, V1 calls `server()`.
export default { ...plugin, server: v1Server }

// Export internals for testing (the pure detection core; not part of the plugin API).
export { analyzeCommand, checkProtected, expandSegments, detectPOSIX, detectPowerShell, detectCMD, detectPython, detectNode, detectPerlRuby, detectGit, detectDisk, detectRecycleBin, detectPipe, detectDynamicExec, P }
