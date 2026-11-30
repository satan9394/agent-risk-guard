/**
 * scripts/check-redaction.ts —— 身份路径脱敏闸门（CI + 本地）
 *
 * 两层判据：
 *   1. **形状层**（处处生效）：出现 `…/Users/<名字段>` 且名字段不是公认占位符 → 报错。
 *      与「当前是谁」无关，所以 CI runner（user 恒为 `runner`）也能拦住
 *      「文档里又写进了别人的真实用户名」。
 *   2. **身份层**（仅本地，`CI` 为空时生效）：当前机器的用户名 / 主机名在仓库里逐字节出现 → 报错。
 *      这一层在 CI 天然失效——**不要**以为 CI 兜住了身份泄露，边界写在 docs/redaction.md。
 *
 * 用法：
 *   node scripts/check-redaction.ts          # 0 = 干净；1 = 有未脱敏内容
 *   REDACTION_ROOT=<dir> node scripts/check-redaction.ts   # 指向夹具（测试用）
 *
 * 白名单（文件级，带理由）见 ALLOW_FILES。
 */

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentIdentities, listTextFiles, shapeHits } from './redaction-rules.ts';

const SELF_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = join(SELF_DIR, '..');

/**
 * 文件级白名单。理由必须写清——加白＝承认这个文件里可以有身份形状的字符串。
 *
 * - `tests/product/redaction-gate.test.ts`：本闸门**自己的负向用例**。
 *   它的职责就是断言「`C:\Users\<别人的名字>` 必须被抓到」，因此文件里必须存在一个
 *   非本机的用户名；把它换成变量拼接只是把同一个字符串藏起来，可读性更差。
 *   它不参与真实扫描（测试里扫描的是临时目录），所以放行不影响覆盖率。
 */
const ALLOW_FILES = new Set<string>(['tests/product/redaction-gate.test.ts']);

export interface Violation {
  file: string;
  line: number;
  kind: string;
  detail: string;
}

export function checkTree(root: string, opts: { identityScan: boolean }): {
  scanned: number;
  violations: Violation[];
} {
  const identities = opts.identityScan ? currentIdentities() : [];
  const violations: Violation[] = [];
  const files = listTextFiles(root);

  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/');
    if (ALLOW_FILES.has(rel)) continue;
    let raw;
    try {
      raw = readFileSync(file);
    } catch {
      continue;
    }
    if (raw.length > 4 * 1024 * 1024) continue;
    // latin1：字节级无损，命中位置的行号与原文一致
    const text = readFileSync(file).toString('latin1');
    const lines = text.split('\n');

    lines.forEach((line, idx) => {
      for (const hit of shapeHits(line)) {
        violations.push({
          file: rel,
          line: idx + 1,
          kind: hit.kind,
          detail: hit.matched.slice(0, 160),
        });
      }
      for (const id of identities) {
        if (line.toLowerCase().includes(id.toLowerCase())) {
          violations.push({
            file: rel,
            line: idx + 1,
            kind: 'machine-identity',
            detail: `本机身份在正文出现（值不打印）`,
          });
        }
      }
    });
  }
  return { scanned: files.length, violations };
}

function main(): number {
  const root = process.env.REDACTION_ROOT ?? DEFAULT_ROOT;
  const identityScan = !process.env.CI;
  const { scanned, violations } = checkTree(root, { identityScan });

  if (violations.length === 0) {
    console.log(
      `OK: ${scanned} 个文本文件，未发现未脱敏的身份路径` +
        (identityScan ? '（形状层 + 本机身份层）。' : '（形状层；身份层在 CI 不生效）。'),
    );
    return 0;
  }

  for (const v of violations) {
    console.error(`UNREDACTED: ${v.file}:${v.line}  [${v.kind}] ${v.detail}`);
  }
  console.error(
    `\nFAIL: ${violations.length} 处未脱敏（${scanned} 个文本文件）。` +
      `\n修法：node scripts/redact-paths.ts --write；或手工改成 REDACTED_USER。` +
      `\n口径见 docs/redaction.md。`,
  );
  return 1;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/check-redaction.ts')) {
  process.exit(main());
}
