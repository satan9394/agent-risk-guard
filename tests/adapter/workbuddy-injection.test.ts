/**
 * workbuddy-injection.test.ts — WorkBuddy 接线的形状 + 删除判定矩阵
 *
 * 历史：WorkBuddy 自带 safe-delete shim，2026-09-21 曾把删除委派给它（`RG_ALLOW_DELETE=1`），
 * 因为 hook 拦下删除会让 shim 没机会改道。
 *
 * 2026-12-05 起**委派关闭**：真实会话证明 shim 在本机 5.12.3 上不生效（它以
 * `CODEBUDDY_SESSION_ID` / `CLAUDE_SESSION_ID` 为启用条件，而两者都没被注入），四条删除路径
 * 全部真删且回收站无记录。详见 `docs/TODO.md` 的「WorkBuddy 委派链路失效」。
 * 因此 WorkBuddy 与其余 Agent 同判：删除类一律 deny，合规删除走回收站写法。
 *
 * 两层证据：
 *   A. 纯函数层（跨平台）：注入条目的形状、幂等、按独立 marker 精确卸载。
 *   B. 真实 spawn ps1（仅 Windows）：委派模式判定矩阵 —— 这是本仓给 WorkBuddy 的 D2 证据。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..');
const HOOK = join(REPO, 'assets', 'hooks', 'dangerous-commands.ps1');
const WRAPPER_SRC = join(REPO, 'assets', 'hooks', 'dangerous-commands-workbuddy-wrapper.ps1');

test('workbuddy: 注入条目的命令不含 POSIX 环境变量前缀，指向包装脚本；幂等；卸载按独立 marker', async () => {
  const { mergeForAgent, removeInjection } = await import('../../packages/cli/src/commands.ts');
  const home = mkdtempSync(join(tmpdir(), 'rg-wb-'));
  try {
    const first = mergeForAgent('workbuddy', REPO, null, home);
    assert.equal(first.changed, true);
    const entry = (first.config['hooks'] as any)['PreToolUse'][0];
    assert.equal(entry._riskguard, true);
    assert.equal(entry.id, 'riskguard-workbuddy-hook');
    assert.equal(entry.matcher, 'Bash|PowerShell');
    const cmd: string = entry.hooks[0].command;
    // 2026-12-04：`RG_ALLOW_DELETE=1 "<exe>" …` 这种 POSIX 前缀在 WorkBuddy 的 cmd.exe 派发下
    // 直接失败（'RG_ALLOW_DELETE' is not recognized、exit 1、零输出＝放行）。命令必须是纯 exe + -File。
    assert.doesNotMatch(cmd, /^RG_ALLOW_DELETE=/, '命令仍带 POSIX 环境变量前缀（cmd.exe 派发会整条失败）');
    assert.match(cmd, /-File ".*dangerous-commands-workbuddy\.ps1"/, 'hook 命令未指向工作目录包装脚本');
    assert.ok(cmd.includes(join(home, '.workbuddy', 'hooks', 'dangerous-commands-workbuddy.ps1')), 'hook 路径不是该 home 下的落点');
    assert.ok((entry.hooks[0].timeout ?? 0) >= 10, 'timeout 过紧（hook 内部还要 spawn 规则引擎）');

    // 2026-12-05：包装脚本必须把开关压回 '0' —— 否则旧 settings.json 里的
    // RG_ALLOW_DELETE=1 遗留前缀会重新打开委派（实测会放行真删除）。
    assert.ok(existsSync(WRAPPER_SRC), '包装脚本单源不存在');
    assert.match(readFileSync(WRAPPER_SRC, 'utf8'), /RG_ALLOW_DELETE\s*=\s*'0'/,
      '包装脚本没有把委派开关压回 0（删除会被放行、绕过回收站）');

    // 幂等：再次 merge 不应重复注入
    const again = mergeForAgent('workbuddy', REPO, first.config, home);
    assert.equal(again.changed, false);

    // 卸载：按 workbuddy **自己的** marker 移除，并清掉空的 PreToolUse
    const out = removeInjection('workbuddy', first.config);
    assert.equal(out.changed, true);
    assert.equal((out.config['hooks'] as any)?.['PreToolUse'], undefined);
  } finally {
    try { rmSync(home, { recursive: true, force: true }); } catch { /* cleanup best-effort */ }
  }
});

test('workbuddy: 卸载不误伤用户自己的 PreToolUse hook', async () => {
  const { mergeForAgent, removeInjection } = await import('../../packages/cli/src/commands.ts');
  const home = mkdtempSync(join(tmpdir(), 'rg-wb2-'));
  try {
    const merged = mergeForAgent('workbuddy', REPO, {
      hooks: { PreToolUse: [{ id: 'user-own-hook', matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mine' }] }] },
    }, home).config;
    const out = removeInjection('workbuddy', merged);
    assert.equal(out.changed, true);
    const kept = (out.config['hooks'] as any)['PreToolUse'];
    assert.equal(kept.length, 1);
    assert.equal(kept[0].id, 'user-own-hook');
  } finally {
    try { rmSync(home, { recursive: true, force: true }); } catch { /* cleanup best-effort */ }
  }
});

// ---- B. 删除判定矩阵（真 spawn；CI 的 Linux/macOS 上跳过，Windows 上必须跑）----
const psOk = process.platform === 'win32'
  && (() => { const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', 'exit 0']); return !r.error && r.status === 0; })();

test('workbuddy: 删除判定矩阵（委派已关闭）—— D2 证据', {
  skip: !psOk || !existsSync(HOOK) || !existsSync(WRAPPER_SRC) ? 'needs Windows + powershell.exe + 包装脚本与引擎单源' : false,
}, () => {
  const run = (cmd: string): string => {
    const payload = JSON.stringify({ tool_name: 'Bash', tool_input: { command: cmd } });
    // 2026-12-05：跑生产的包装脚本，并**故意注入 RG_ALLOW_DELETE=1** ——
    // 包装脚本必须自己把它压回 0；压不回去就说明委派会卷土重来（真的会放行删除）。
    const env = { ...process.env, RG_ALLOW_DELETE: '1' };
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', WRAPPER_SRC], {
      input: payload, encoding: 'utf8', timeout: 60000, env,
    });
    return (r.stdout ?? '').trim();
  };
  const isDenied = (out: string): boolean => out.includes('permissionDecision') && out.includes('deny');

  // ① 无害 → 不误拦
  assert.equal(isDenied(run('echo riskguard-self-test')), false, '无害命令被拦');
  // ② 删除类 → deny（委派已关闭；放行就意味着不经回收站的真删除）
  assert.equal(isDenied(run('Remove-Item -Force C:\\tmp\\riskguard-self-test.txt')), true,
    '删除类被放行：包装脚本没把 RG_ALLOW_DELETE 压回 0，真删除会绕过回收站');
  // ③ 不可逆 → 仍拦
  assert.equal(isDenied(run('git reset --hard HEAD')), true, '不可逆命令被放行');
  assert.equal(isDenied(run('rm -rf /')), true, 'rm -rf / 被放行');
  // ④ 事故同形：脚本里调永久删除 API —— 委派关闭后这一族同样 deny
  const api = 'SHFile' + 'Operation' + 'W';
  const fixture = join(mkdtempSync(join(tmpdir(), 'rg-wb-api-')), 'purge.py');
  try {
    writeFileSync(fixture, `import ctypes\nctypes.windll.shell32.${api}(0)\n`, 'utf8');
    assert.equal(isDenied(run(`python "${fixture}"`)), true, '被执行的脚本里调永久删除 API 被放行');
    // ⑤ 动态取名的变体：这族的理由文案必须是「不可逆删除」。
    //    历史教训：曾写成「永久删除 API」→ 在 RG_ALLOW_DELETE=1 下被连带豁免（replay 探针实测 ✘）。
    //    委派虽已关闭，理由文案仍按这条契约写，避免开关被重新打开时复发。
    assert.equal(isDenied(run(`python -c "import ctypes; f=ctypes.windll.shell32['${api}']; f(0)"`)), true,
      '委派模式下字典取名被放行 —— 检查该规则的理由文案是否含「永久删除」');
    assert.equal(isDenied(run('python -c "import ctypes; f=ctypes.windll.shell32[\'SHFile\'+\'OperationW\']; f(0)"')), true,
      '委派模式下拼接取名被放行 —— 检查该规则的理由文案是否含「永久删除」');
  } finally {
    // 夹具留在临时目录（删除铁律：本仓代码不提供永久删除路径）
  }
});
