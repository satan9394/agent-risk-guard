/**
 * scripts/redaction-rules.ts —— 身份路径脱敏的**唯一规则表**（`redact-paths` 与 `check-redaction` 共用）
 *
 * 为什么需要它：本仓库是公开仓库，而 `docs/` 与 `tasks/orchestrator/` 里的取证原文含本机
 * 用户名 / 主机名（`%USERPROFILE%` 的真实值）。这些不是「假数据」而是本机身份，属于要脱敏的内容。
 *
 * 设计要点：
 *   1. **不把身份字面量写进仓库**——身份在运行时从 `os.userInfo().username` / `os.hostname()`
 *      现取。把用户名硬编码进脚本等于再泄露一次。
 *   2. **一种 token，四种形态**——只替换「路径里的名字段」，保留前置形态，这样证据仍可读：
 *        C:\Users\<name>\…      → C:\Users\REDACTED_USER\…
 *        C:/Users/<name>/…      → C:/Users/REDACTED_USER/…
 *        /c/Users/<name>/…      → /c/Users/REDACTED_USER/…       （Git Bash）
 *        /mnt/c/Users/<name>/…  → /mnt/c/Users/REDACTED_USER/…   （WSL）
 *        C:Users<name>.claude…  → C:UsersREDACTED_USER.claude…   （反斜杠被 POSIX shell 吃掉的教学案例）
 *   3. **字节安全**——调用方按 latin1 读、按 latin1 写，非 ASCII 字节（含已损坏的 UTF-8 / BOM）
 *      一个字节都不动。取证原文里的乱码因此不会被「顺手修好」。
 *
 * 明确**不**处理（见 docs/redaction.md 的边界一节）：
 *   - git 作者身份（`.mailmap` 的邮箱）与 `SECURITY.md` 的公开安全联系邮箱；
 *   - GitHub handle（`satan9394`）等本来就公开的标识；
 *   - git 历史（改写历史需要 force push，本仓库禁止）。
 */

import { hostname, userInfo } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

/** 路径里名字段的替换值。同一个 token 覆盖用户与主机名。 */
export const REDACTED_USER = 'REDACTED_USER';

/**
 * 8.3 短名（`NNNNNN~1`）与它的 URL 编码形态用**带后缀的 token**，不并进 `REDACTED_USER`。
 * 原因：取证原文里常有「短名与长名指向同一目录」这类句子，两者若收敛成同一个字符串，
 * 那句话就变成同义反复 —— 那不是脱敏，是把证据语义改坏（2026-11-29 评审抓到的）。
 */
export const REDACTED_SHORT = 'REDACTED_USER~1';
export const REDACTED_SHORT_URL = 'REDACTED_USER%7E1';

/** 该身份对应的替换 token：长名用 REDACTED_USER，8.3 短名与 %7E1 形态各用带后缀的。 */
export function tokenForIdentity(identity: string): string {
  if (/%7E1$/i.test(identity)) return REDACTED_SHORT_URL;
  if (/~1$/i.test(identity)) return REDACTED_SHORT;
  return REDACTED_USER;
}

/** 太通用、替换会破坏正文的候选身份，不参与替换。 */
const GENERIC_IDENTITIES = new Set(['user', 'runner', 'root', 'admin', 'node', 'home', 'guest', 'test']);

export interface RedactionRule {
  /** 规则名（打印用） */
  name: string;
  /** 匹配式（全局 + 忽略大小写） */
  pattern: RegExp;
  /** 替换式 */
  replacement: string;
}

/** 本机身份（用户名 + 主机名），去重、去掉过短与过通用的值。 */
export function currentIdentities(): string[] {
  const candidates: string[] = [];
  try {
    candidates.push(userInfo().username);
  } catch {
    /* 取不到就当没有 */
  }
  try {
    candidates.push(hostname());
  } catch {
    /* 同上 */
  }
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string | undefined): void => {
    const id = (raw ?? '').trim();
    if (id.length < 2) return;
    if (GENERIC_IDENTITIES.has(id.toLowerCase())) return;
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(id);
  };
  for (const raw of candidates) {
    push(raw);
    // Windows 8.3 短名（`$env:TEMP` 常以短名展开）：前 6 个字母数字 + `~1`，
    // 以及它在 URL 里的百分号编码形态。两者都足以反推出用户名，属同一身份。
    const base = (raw ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
    if ((raw ?? '').length > 6 && base.length === 6) {
      push(`${base}~1`);
      push(`${base}%7E1`);
    }
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 生成替换规则。**顺序即优先级**：先长前缀（WSL / Git Bash）再短前缀，
 * 最后才是裸名字，避免一次替换后被后面的规则二次命中。
 */
export function identityRules(identities: string[]): RedactionRule[] {
  const rules: RedactionRule[] = [];
  // 规则名里**不带身份值**——身份只活在 pattern 里，日志/终端回显不二次泄露。
  for (const id of identities) {
    const e = escapeRegExp(id);
    const token = tokenForIdentity(id);
    rules.push({
      name: 'wsl-user-path',
      pattern: new RegExp(`(/mnt/[a-z]/Users/)${e}`, 'gi'),
      replacement: `$1${token}`,
    });
    rules.push({
      name: 'gitbash-user-path',
      pattern: new RegExp(`(/[a-z]/Users/)${e}`, 'gi'),
      replacement: `$1${token}`,
    });
    rules.push({
      name: 'windows-forward-slash',
      pattern: new RegExp(`([A-Za-z]:/Users/)${e}`, 'gi'),
      replacement: `$1${token}`,
    });
    rules.push({
      name: 'windows-backslash',
      pattern: new RegExp(`([A-Za-z]:\\\\Users\\\\)${e}`, 'gi'),
      replacement: `$1${token}`,
    });
    rules.push({
      name: 'windows-eaten-backslashes',
      pattern: new RegExp(`([A-Za-z]:Users)${e}`, 'gi'),
      replacement: `$1${token}`,
    });
    rules.push({
      name: 'bare-identity',
      pattern: new RegExp(`(?<![A-Za-z0-9_.-])${e}(?![A-Za-z0-9_.-])`, 'gi'),
      replacement: token,
    });
  }
  return rules;
}

/** 对一段文本按规则表逐条替换。返回替换后的文本与每条的命中次数。 */
export function applyRules(text: string, rules: RedactionRule[]): { text: string; hits: Record<string, number> } {
  const hits: Record<string, number> = {};
  let out = text;
  for (const rule of rules) {
    rule.pattern.lastIndex = 0;
    let count = 0;
    out = out.replace(rule.pattern, (...args) => {
      count += 1;
      return rule.replacement.replace(/\$(\d)/g, (_, d: string) => String(args[Number(d)] ?? ''));
    });
    if (count > 0) hits[rule.name] = (hits[rule.name] ?? 0) + count;
  }
  return { text: out, hits };
}

/**
 * 路径形状层的判据：`…/Users/<名字段>` 里的名字段**不是**公认占位符即算未脱敏。
 * 这一层与身份无关，因此 CI（user 恒为 runner）也能兜住「文档里又写了别人的真实用户名」。
 */
const PLACEHOLDER_NAMES = new Set([
  'redacted_user', 'redacted_user~1', 'redacted_user%7e1', 'public', 'default', 'me', 'x', '…', '...', 'n/a',
  // 测试夹具里长期使用的通用假名（不是任何人）：packages/*/test 与 tests/ 直接拿它们构造路径
  'test', 'fake',
]);

/**
 * 名字段里只保留 ASCII 可见字符再判形状。
 * 原因：检查器按 latin1 读原文（字节级无损，行号与原文一致），UTF-8 的 `…`
 * 在 latin1 下会变成 `â¦` 这类「伪名字」；把非 ASCII 去掉后 `â¦` 归零、`REDACTED_USERâ¦` 归一成
 * `REDACTED_USER`，两种编码下判定一致。
 */
function asciiName(raw: string): string {
  return raw.replace(/[^\x20-\x7E]/g, '');
}

export function looksLikePlaceholder(name: string): boolean {
  const n = asciiName(name).trim();
  if (!n) return true;
  if (PLACEHOLDER_NAMES.has(n.toLowerCase())) return true;
  // <...> / %VAR% / $VAR / {var} / ~ 这类模板占位
  return /^(<[^<>]*>|%[A-Za-z_][A-Za-z0-9_]*%|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\{[^{}]*\}|~)$/.test(n);
}

/** 受管文本文件扩展名。 */
export const TEXT_EXT = new Set([
  '.md', '.txt', '.ts', '.mts', '.cts', '.mjs', '.cjs', '.js', '.json', '.ps1', '.psm1',
  '.sh', '.bash', '.yml', '.yaml', '.toml', '.html', '.css', '.sql', '.env', '.cfg', '.ini',
]);

/** 非 git 场景下的目录跳过表（git 场景根本不会列到这些目录里的文件）。 */
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.eval-tmp', '.tmp', '.turbo', 'coverage']);

function walkText(root: string): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        visit(join(dir, e.name));
      } else if (e.isFile() && TEXT_EXT.has(extname(e.name).toLowerCase())) {
        out.push(join(dir, e.name));
      }
    }
  };
  visit(root);
  return out;
}

/**
 * 列出「有可能被提交」的文本文件（绝对路径）。
 *
 * 在 git 仓库里优先用两份清单：**已跟踪** + **未跟踪但没被 .gitignore 忽略**。
 * 这样 `tasks/.tmp/`（密封测试留下的假 HOME）与 `tasks/eval-g…` 这类明确被忽略的临时目录
 * 不会让闸门变红 —— 它们不是仓库内容，里面带本机身份是正常的。
 * 不是 git 仓库时（测试用临时目录）退回目录遍历。
 */
export function listTextFiles(root: string): string[] {
  try {
    const run = (args: string[]): string[] =>
      execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })
        .split('\0')
        .filter(Boolean);
    const files = [...run(['ls-files', '-z']), ...run(['ls-files', '-z', '--others', '--exclude-standard'])];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const rel of files) {
      if (!TEXT_EXT.has(extname(rel).toLowerCase())) continue;
      const abs = join(root, rel);
      if (seen.has(abs)) continue;
      seen.add(abs);
      out.push(abs);
    }
    return out;
  } catch {
    return walkText(root);
  }
}

export interface ShapeHit {
  kind: string;
  matched: string;
  name: string;
}
/** 扫一段文本里的「未脱敏身份路径形状」。 */
export function shapeHits(text: string): ShapeHit[] {
  const hits: ShapeHit[] = [];
  const patterns: Array<{ kind: string; re: RegExp }> = [
    // C:\Users\<name>  与  C:/Users/<name>（含 // 连写）
    { kind: 'windows-users-path', re: /[A-Za-z]:[\\/]+Users[\\/]+([^\\/\s"'`)\]},;|]+)/gi },
    // /c/Users/<name>、/mnt/c/Users/<name>
    { kind: 'posix-users-path', re: /(?:^|[^A-Za-z0-9])(?:\/mnt)?\/[a-z]\/Users\/([^/\s"'`)\]},;|]+)/gi },
    // C:Users<name>.claude（反斜杠被吃掉的形态）
    { kind: 'windows-eaten-path', re: /[A-Za-z]:Users([A-Za-z][^\\/\s"'`)\]},;|]*)/gi },
  ];
  for (const { kind, re } of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const name = m[1] ?? '';
      if (looksLikePlaceholder(name)) continue;
      // 反斜杠被吃掉的形态里，名字段后面直接粘着路径（`C:Users<name>.claudehooks…`），
      // 无法再切出干净的名字段 —— 只要以脱敏 token 开头就算已脱敏。
      if (kind === 'windows-eaten-path' && /^redacted_user/i.test(asciiName(name))) continue;
      hits.push({ kind, matched: m[0], name });
    }
  }
  return hits;
}
