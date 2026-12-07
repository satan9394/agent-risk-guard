/**
 * runtime-probe-workbuddy.test.ts — WorkBuddy 委派开关的**方向**回归
 *
 * 背景：2026-09-21 曾把删除委派给平台 safe-delete shim（`RG_ALLOW_DELETE=1`）；2026-12-05 真实会话
 * 证明 shim 在本机不生效，当日关停委派 —— 包装脚本把开关压回 `'0'`，删除类一律 deny。
 *
 * 关停时 `probeAgentRuntime('workbuddy')` 没跟着改方向，出现两种相反的错误（都是**方向**错）：
 *   · 命令直指引擎（`dangerous-commands.ps1`，不经过包装脚本）时，旧判据「命令里没有 `RG_ALLOW_DELETE=1`
 *     就报 `(deadlock)`」会把**正常接线**报成缺陷；
 *   · 命令指向包装脚本时，旧判据是**整文件正则**，会被包装脚本注释里的历史说明
 *     （`# RG_ALLOW_DELETE=1 "C:/Windows/…"`）骗成「委派已开」，于是**真把开关改回 1 也不报**。
 * 前一种误导用户「接线错了」，后一种漏掉真正的回归。
 *
 * 本文件把方向钉死 —— 判据一律是「evidence 里有没有提到 `RG_ALLOW_DELETE`」，不匹配具体措辞
 * （措辞会变，性质不会）：
 *   ① 正确接线（包装脚本压回 '0'）→ 不得出现任何 `RG_ALLOW_DELETE` 行；
 *   ② 委派被打开（包装脚本写成 '1'）→ 必须出现；
 *   ③ 委派被打开（命令里塞回 `RG_ALLOW_DELETE=1` 前缀）→ 必须出现；
 *   ④ 命令直指引擎（不经包装脚本）→ 不得出现（这条正是旧实现会误报 `(deadlock)` 的形态）。
 *
 * 回退验证（实测，不是推断）：把 `runtime-probe.ts` 换回 `41b265d~1` 的旧实现，
 * 本文件 **pass 1 / fail 3**（①②③④ 里 ②③④ 红；① 恰好绿，因为旧实现被脚本注释骗成了「委派已开」）。
 * 也就是说 ④ 才是「方向反转」的判据，① 只保证新实现不误报。原始输出见
 * `tasks/orchestrator/workbuddy-probe-fix-20261206/rollback-vs-new.txt`。
 *
 * 铁律：全部用临时 home（mkdtemp），绝不读写真实 ~/.workbuddy。
 *   `deep` 一律传 false —— 本文件只测 wiring/委派面，不 spawn PowerShell。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm } from 'node:fs/promises';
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

/** 委派相关行：只认「有没有提到这个开关」，不认措辞 —— 措辞改了本文件不能静默失效。
 *  排除 `wiring present:` 那行：它原样回显 hook 命令，命令本身带 `RG_ALLOW_DELETE=1` 前缀时必然命中，
 *  那是「命令长什么样」而不是「探针报了什么」。 */
const delegationLines = (evidence: string[]): string[] =>
  evidence.filter((e) => e.includes('RG_ALLOW_DELETE') && !e.startsWith('wiring present:'));

type Opts = {
  /** 包装脚本：仓库单源拷贝 / 拷贝后把开关改成 '1' */
  wrapper?: 'as-is' | 'delegation-on';
  /** 命令里是否塞回 POSIX 前缀 */
  prefixInCommand?: boolean;
  /** 入口：包装脚本（现役接线）/ 引擎本体（旧接线，runtime-probe 也算已接） */
  entry?: 'wrapper' | 'engine';
};

/** 建一个已接线的临时 home（settings.json + 包装脚本 + 引擎都在位） */
async function wiredHome(opts: Opts = {}): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'rg-wb-probe-'));
  homes.push(home);
  const hooksDir = join(home, '.workbuddy', 'hooks');
  await mkdir(hooksDir, { recursive: true });

  const wrapper = join(hooksDir, 'dangerous-commands-workbuddy.ps1');
  await copyFile(WRAPPER_SRC, wrapper);
  if (opts.wrapper === 'delegation-on') {
    // 模拟「有人把开关改回 1」：只改赋值那一行，其余保持与单源一致
    const src = await readFile(wrapper, 'utf8');
    await writeFile(wrapper, src.replace(/RG_ALLOW_DELETE\s*=\s*'0'/, "RG_ALLOW_DELETE = '1'"), 'utf8');
  }
  const engine = join(hooksDir, 'dangerous-commands.ps1');
  await copyFile(ENGINE_SRC, engine);

  const entryPath = (opts.entry === 'engine' ? engine : wrapper).replace(/\\/g, '/');
  const prefix = opts.prefixInCommand ? 'RG_ALLOW_DELETE=1 ' : '';
  const command = `${prefix}"${PS}" -NoProfile -ExecutionPolicy Bypass -File "${entryPath}"`;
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

test('workbuddy probe ①: 正确接线（包装脚本压回 0）不出现任何委派行', async () => {
  const home = await wiredHome({ wrapper: 'as-is' });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.detected, true, '临时 home 未被识别为已装 WorkBuddy');
  assert.equal(r.wired, true, '未识别到包装脚本接线');
  assert.deepEqual(delegationLines(r.evidence), [], `正确接线却出现委派行：${delegationLines(r.evidence).join(' | ')}`);
});

test('workbuddy probe ②: 包装脚本把开关改回 1 时必须出现委派行', async () => {
  const home = await wiredHome({ wrapper: 'delegation-on' });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.wired, true);
  assert.equal(delegationLines(r.evidence).length, 1,
    `委派被重新打开却没报：${r.evidence.join(' | ')}`);
});

test('workbuddy probe ③: 命令里塞回 RG_ALLOW_DELETE=1 前缀时同样必须出现', async () => {
  const home = await wiredHome({ wrapper: 'as-is', prefixInCommand: true });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.wired, true);
  assert.equal(delegationLines(r.evidence).length, 1,
    `命令带前缀（cmd.exe 下会整条失败）却没报：${r.evidence.join(' | ')}`);
});

test('workbuddy probe ④: 命令直指引擎（不经包装脚本）时不得误报委派', async () => {
  const home = await wiredHome({ entry: 'engine' });
  const r = await probeAgentRuntime('workbuddy', { home, deep: false });
  assert.equal(r.wired, true, '引擎直连未被识别为接线');
  assert.deepEqual(delegationLines(r.evidence), [],
    `引擎直连（正常接线之一）被误报成委派问题：${delegationLines(r.evidence).join(' | ')}`);
});
