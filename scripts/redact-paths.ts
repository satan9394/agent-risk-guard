/**
 * scripts/redact-paths.ts —— 把仓库里的本机身份路径替换成脱敏 token
 *
 * 用法：
 *   node scripts/redact-paths.ts            # 只读：列出命中（file:line + 规则名 + 次数）
 *   node scripts/redact-paths.ts --write    # 原地替换
 *   node scripts/redact-paths.ts --quiet    # 只打印总计（给 CI / 脚本用）
 *
 * 环境变量：
 *   REDACTION_ROOT  扫描根目录（默认仓库根；测试用临时目录）
 *
 * 规则表与检查器共用 `scripts/redaction-rules.ts`，两边不会漂移。
 * 读写都用 latin1：非 ASCII 字节（含已损坏的 UTF-8、BOM）原样保留，
 * 证据原文里的乱码不会被「顺手修好」——改了就是伪造。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRules, currentIdentities, identityRules, listTextFiles } from './redaction-rules.ts';

const SELF_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = join(SELF_DIR, '..');

export interface FileHit {
  file: string;
  hits: Record<string, number>;
}

export function redactTree(
  root: string,
  identities: string[],
  write: boolean,
): { files: number; changed: FileHit[] } {
  const rules = identityRules(identities);
  if (rules.length === 0) return { files: 0, changed: [] };
  const changed: FileHit[] = [];
  const files = listTextFiles(root);
  for (const file of files) {
    let raw;
    try {
      raw = readFileSync(file);
    } catch {
      continue;
    }
    if (raw.length > 4 * 1024 * 1024) continue;
    const text = raw.toString('latin1');
    const { text: next, hits } = applyRules(text, rules);
    if (Object.keys(hits).length === 0) continue;
    changed.push({ file, hits });
    if (write && next !== text) writeFileSync(file, Buffer.from(next, 'latin1'));
  }
  return { files: files.length, changed };
}

function main(): number {
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const quiet = argv.includes('--quiet');
  const root = process.env.REDACTION_ROOT ?? DEFAULT_ROOT;
  const identities = currentIdentities();

  if (identities.length === 0) {
    console.log('OK: 本机没有可脱敏的身份（用户名/主机名），无事可做。');
    return 0;
  }

  console.log(`扫描根：${root}`);
  console.log(`身份候选：${identities.length} 个（值不打印，避免二次泄露）`);
  const { files, changed } = redactTree(root, identities, write);

  if (changed.length === 0) {
    console.log(`OK: ${files} 个文本文件，0 处命中。`);
    return 0;
  }

  if (!quiet) {
    for (const { file, hits } of changed) {
      const detail = Object.entries(hits)
        .map(([name, n]) => `${name}×${n}`)
        .join(', ');
      console.log(`${write ? 'REDACTED' : 'HIT     '} ${file}  [${detail}]`);
    }
  }

  const total = changed.reduce(
    (n, c) => n + Object.values(c.hits).reduce((a, b) => a + b, 0),
    0,
  );
  if (write) {
    console.log(`\n已替换 ${total} 处（${changed.length}/${files} 个文件）。`);
    return 0;
  }
  console.log(`\n共 ${total} 处待脱敏（${changed.length}/${files} 个文件）。加 --write 执行替换。`);
  return 0;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/redact-paths.ts')) {
  process.exit(main());
}
