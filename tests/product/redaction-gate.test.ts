/**
 * tests/product/redaction-gate.test.ts —— 脱敏闸门的回退测试
 *
 * 目的：证明 `scripts/check-redaction.ts` 与 `scripts/redact-paths.ts` **真的**拦得住回退。
 * 硬约束 7：加了闸门就要证明「去掉闸门/退回旧行为会让某个测试变红」，否则它拦不住回归。
 *
 * 覆盖：
 *   1. 干净目录（只有 REDACTED_USER 与公认占位符）→ 0 违规。
 *   2. 出现别人的真实用户名（`C:\Users\bob`）→ 形状层必须报，**不依赖本机身份**
 *      （CI runner 的 user 恒为 runner，这就是 CI 能兜住的那一层）。
 *   3. 出现本机身份字面量 → 身份层报；关掉身份层就不报（证明两层各自独立）。
 *   4. `redact-paths` 的四种路径形态替换结果正确，且「反斜杠被吃」的形态保持被吃。
 *   5. 邮箱/`noreply` 不被误判（`.mailmap` 与 `SECURITY.md` 的公开联系渠道属明确保留项）。
 */

import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkTree } from '../../scripts/check-redaction.ts';
import { redactTree } from '../../scripts/redact-paths.ts';
import {
  applyRules,
  currentIdentities,
  identityRules,
  REDACTED_USER,
  REDACTED_SHORT,
  REDACTED_SHORT_URL,
} from '../../scripts/redaction-rules.ts';

function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'rg-redaction-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return root;
}

test('干净目录：只有脱敏 token 与公认占位符 → 0 违规', () => {
  const root = fixture({
    'docs/ok.md': [
      'C:\\Users\\REDACTED_USER\\.claude\\hooks\\x.ps1',
      'C:/Users/REDACTED_USER/y',
      '/c/Users/REDACTED_USER/z',
      '/mnt/c/Users/REDACTED_USER/w',
      'C:UsersREDACTED_USER.claudehooksx.ps1',
      'C:\\Users\\REDACTED_USER~1\\x',
      'C:/Users/REDACTED_USER%7E1/y',
      'C:\\Users\\Public  C:\\Users\\<用户>  C:/Users/<you>/  C:\\Users\\x  C:\\Users\\…',
    ].join('\n'),
  });
  const { violations } = checkTree(root, { identityScan: true });
  assert.equal(violations.length, 0, JSON.stringify(violations, null, 2));
});

test('别人的真实用户名：形状层必须报（这层在 CI 也生效）', () => {
  const root = fixture({
    'docs/leak.md': 'hook: C:\\Users\\bob\\.claude\\hooks\\x.ps1\nwsl: /mnt/c/Users/alice/y\n',
  });
  const { violations } = checkTree(root, { identityScan: false });
  const kinds = violations.map((v) => v.kind).sort();
  assert.deepEqual(kinds, ['posix-users-path', 'windows-users-path']);
  assert.match(violations[0].file, /docs\/leak\.md$/);
});

test('本机身份字面量：身份层报，关掉身份层不报', () => {
  const identity = currentIdentities()[0];
  assert.ok(identity, '本机应至少有一个身份候选');
  const root = fixture({ 'docs/whoami.md': `本机是 ${identity}，见上面那行。\n` });

  const withIdentity = checkTree(root, { identityScan: true });
  assert.equal(withIdentity.violations.length, 1);
  assert.equal(withIdentity.violations[0].kind, 'machine-identity');
  // 报错信息里不许出现身份值本身，否则闸门自己又泄露一次
  assert.ok(!JSON.stringify(withIdentity.violations).includes(identity.slice(0, 3) + identity.slice(3)));

  const withoutIdentity = checkTree(root, { identityScan: false });
  assert.equal(withoutIdentity.violations.length, 0);
});

test('redact-paths：四种形态替换正确，「反斜杠被吃」保持被吃', () => {
  const identity = currentIdentities()[0];
  assert.ok(identity);
  const root = fixture({
    'a.md': `C:\\Users\\${identity}\\.claude\\hooks\\x.ps1\n`,
    'b.md': `C:/Users/${identity}/y\n`,
    'c.md': `/mnt/c/Users/${identity}/w\n/c/Users/${identity}/v\n`,
    'd.md': `-File 收到 C:Users${identity}.claudehooksx.ps1 → exit 127\n`,
  });
  redactTree(root, [identity], true);

  assert.equal(readFileSync(join(root, 'a.md'), 'utf8').trim(), `C:\\Users\\${REDACTED_USER}\\.claude\\hooks\\x.ps1`);
  assert.equal(readFileSync(join(root, 'b.md'), 'utf8').trim(), `C:/Users/${REDACTED_USER}/y`);
  const c = readFileSync(join(root, 'c.md'), 'utf8');
  assert.ok(c.includes(`/mnt/c/Users/${REDACTED_USER}/w`), c);
  assert.ok(c.includes(`/c/Users/${REDACTED_USER}/v`), c);
  // 关键：不能把吃掉的反斜杠「修好」——那会改变证据语义
  assert.equal(
    readFileSync(join(root, 'd.md'), 'utf8').trim(),
    `-File 收到 C:Users${REDACTED_USER}.claudehooksx.ps1 → exit 127`,
  );

  assert.equal(checkTree(root, { identityScan: true }).violations.length, 0);
});

test('形状层大小写不敏感：小写盘符与小写 users 都必须报', () => {
  const root = fixture({ 'docs/lower.md': 'x c:\\users\\bob\\y\nz C:\\USERS\\alice\\w\n' });
  const { violations } = checkTree(root, { identityScan: false });
  assert.equal(violations.length, 2, JSON.stringify(violations, null, 2));
  assert.ok(violations.every((v) => v.kind === 'windows-users-path'));
});

test('8.3 短名与长名用不同 token（否则「短名≈长名」这类证据句会变成同义反复）', () => {
  const rules = identityRules(['Zzzzzz', 'ZZZZZ~1', 'ZZZZZ%7E1']);
  const input = 'C:\\Users\\Zzzzzz\\a  C:\\Users\\ZZZZZ~1\\b  C:/Users/ZZZZZ%7E1/c';
  const { text } = applyRules(input, rules);
  assert.equal(
    text,
    'C:\\Users\\REDACTED_USER\\a  C:\\Users\\REDACTED_USER~1\\b  C:/Users/REDACTED_USER%7E1/c',
  );
  // 三种形态仍然可区分 —— 这正是证据语义需要的东西
  const dist = new Set([REDACTED_USER, REDACTED_SHORT, REDACTED_SHORT_URL]);
  assert.equal(dist.size, 3);
  // 脱敏后闸门必须认它们（否则下一轮自己会把自己判红）
  const root = fixture({ 'docs/after.md': text + '\n' });
  assert.equal(checkTree(root, { identityScan: false }).violations.length, 0);
});

test('邮箱与 GitHub handle 不被误判（.mailmap / SECURITY.md 属明确保留项）', () => {
  const root = fixture({
    '.mailmap': 'satan9394 <someone@example.com> <12345+satan9394@users.noreply.github.com>\n',
    'SECURITY.md': '请发到 `security@example.com`，主题前缀 `[SECURITY]`。\n',
  });
  const { violations } = checkTree(root, { identityScan: true });
  assert.equal(violations.length, 0, JSON.stringify(violations, null, 2));
});
