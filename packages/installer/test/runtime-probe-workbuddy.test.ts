/**
 * runtime-probe-workbuddy.test.ts — WorkBuddy 委派开关的**方向**回归
 *
 * 为什么需要：2026-12-05 关停删除委派之后，`probeAgentRuntime('workbuddy')` 原先仍按旧立场
 * 工作 —— 它把「命令里没有 `RG_ALLOW_DELETE=1`」当成缺陷报 `WARNING: … (deadlock)`，
 * 于是**正确接线反而被警告**，而真正该报的「委派被重新打开」却一句话没有。
 * 本文件把方向钉死：
 *   ① 正确接线（命令无前缀 + 包装脚本把开关压回 '0'）→ 不得出现委派告警；
 *   ② 委派被打开（包装脚本写成 '1'）→ 必须出现委派告警；
 *   ③ 委派被打开（命令里塞回 `RG_ALLOW_DELETE=1` 前缀）→ 同样必须出现委派告警。
 * 回退 ①②③ 任一条都会让本文件变红（已在本地验证过：把 ① 的断言反向即失败）。
 *
 * 铁律：全部用临时 home（mkdtemp），绝不读写真实 ~/.workbuddy。
 *   `deep` 一律传 false —— 本文件只测 wiring/委派面，不 spawn PowerShel​l。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { probeAgentRuntime } from '../src/runtime-probe.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WRAPPER_SRC = join(REPO, 'assets', 'hooks', 'dangerous-commands-workbuddy-wrapper.ps1');
const ENGINE_SRC = join(REPO, 'assets', 'hooks', 'dangerous-commands.ps1');
const PS = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

const homes: string[] = [];
after(async () => {
  while (homes.length) {
    const d = homes.pop()!;
    try { await rm(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

/** 委派告警的判据（措辞改了要同步改这里，否则本文件会失效成「永远绿」） */
const isDelegationWarning = (e: string): boolean =>
  /RG_ALLOW_DELETE=1 is back/.test(e) || /delegation was disabled on 2026-12-05/.test(e);

type Opts = {
  /** 包装脚本：仓库单源拷贝 / 拷贝后把开关改成 '1' */
  wrapper?: 'as-is' | 'delegation-on';
  /** 命令里是否塞回 POSIX 前缀 */
  prefixInCommand?: boolean;
};

/** 建一个已接线的临时 home（settings.json 指向包装脚本，包装脚本与引擎都在位） */
async function wiredHome(opts: Opts = {}): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'rg-wb-probe-'));
  homes.push(home);
  const hooksDir = join(home, '.workbuddy', 'hooks');
  await mkdir(hooksDir, { recursive: true });

  const wrapper = join(hooksDir, 'dangerous-commands-workbuddy.ps1');
  await copyFile(WRAPPER_SRC, wrapper);
  if (opts.wrapper === 'delegation-on') {
    // 模拟「有人把开关改回 1」：只改赋值那一行，其余保持与单源一致
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(wrapper, 'utf8');
    await writeFile(wrapper, src.replace(/RG_ALLOW_DELETE\s*=\s*'0'/, "RG_ALLOW_DELETE = '1'"), 'utf8');
  }
  await copyFile(ENGINE_SRC, join(hooksDir, 'dangerous-commands.ps1'));

  const prefix = opts.prefixInCommand ? 'RG_ALLOW_DELETE=1 ' : '';
  const command = `${prefix}"${PS}" -NoProfile -ExecutionPolicy Bypass -File "${wrapper.replace(/\\/g, '/')}"`;
  const settings = {
    hooks: {
      PreToolUse: [
        {
          _riskguard: true,
          id: 'riskguard-workbuddy-hook',
          matcher: 'Bash|PowerShell',
          hooks: [{ type: 'command', command, statusMessage: 'RiskGuard', timeout: 15 }],
        },
      ],
    },
  };
  await writeFile(join(home, '.workbuddy', 'settings.json'), JSON.stringify(settings, null, 2), 'utf8');
  return home;
}

test('workbuddy probe: 正确接线（包装脚本压回 0）不报委派告警', async () => {
  const home = await wiredHome({ wrapper: 'as-is' });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.detected, true, '临时 home 未被识别为已装 WorkBuddy');
  assert.equal(r.wired, true, '未识别到包装脚本接线');
  const deleg = r.evidence.filter(isDelegationWarning);
  assert.deepEqual(deleg, [], `正确接线却报了委派告警：${deleg.join(' | ')}`);
});

test('workbuddy probe: 包装脚本把开关改回 1 时必须报委派告警', async () => {
  const home = await wiredHome({ wrapper: 'delegation-on' });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.wired, true);
  assert.equal(r.evidence.filter(isDelegationWarning).length, 1,
    `委派被重新打开却没报：${r.evidence.join(' | ')}`);
});

test('workbuddy probe: 命令里塞回 RG_ALLOW_DELETE=1 前缀时同样必须报', async () => {
  const home = await wiredHome({ wrapper: 'as-is', prefixInCommand: true });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.wired, true);
  assert.equal(r.evidence.filter(isDelegationWarning).length, 1,
    `命令带前缀（cmd.exe 下会整条失败）却没报：${r.evidence.join(' | ')}`);
});
