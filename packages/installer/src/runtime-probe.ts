/**
 * installer/runtime-probe.ts — 统一 runtime probe（v0.1.1）
 *
 * status / doctor / install-verification 全部消费同一个 probeAgentRuntime()，
 * 避免「status 一套、doctor 一套、install verification 又一套」导致状态不一致。
 *
 * ACTIVE 定义（v0.1.1 收紧）：
 *   Agent detected + manifest present + config wiring present
 *   + referenced artifact exists + artifact integrity valid
 *   + runtime dependency available + self-test PASS
 *
 * 缺任何关键项 → INSTALLED（wiring 在但未过完整验证）或 BROKEN（应装但失效）。
 *
 * v0.1.3（G2）新增**新鲜度**信号（已装产物 vs 仓库单源），**WARN 语义**：
 *   - claude/codex：`hookScriptFreshness` / `hookScriptChecks`（hook 脚本 SHA256 vs 单源）
 *   - dsh：`dshRuleCounts` / `dshRepoRuleCount` / `dshPatchFreshness`（规则条数 vs 单源）
 *   三者均为**新增可选字段**，且**不参与 state 判定**——陈旧只降「新鲜度」，不降
 *   ACTIVE→BROKEN，也不改变退出码（用户可能有意改过脚本 / 自行加规则）。
 *   单源缺失或 hash 不可读 → null（未校验），不得误判为用户环境损坏。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readConfig } from './config-read.ts';
import { hasManifest } from './manifest.ts';
import { detectAgent, AGENT_REGISTRY } from './discovery.ts';
import { sha256File } from './hash.ts';
import { detectOpencodeConfigMode, findOpencodeRiskGuardRef } from './merge.ts';
import type { RuntimeState } from './runtime-state.ts';

export interface RuntimeProbeResult {
  agent: string;
  home: string;
  detected: boolean;
  manifestPresent: boolean;
  configValid: boolean;         // 目标配置文件可解析
  wired: boolean;               // 配置含 RiskGuard wiring（hook/plugin 引用）
  hookCommand?: string;         // wiring 指向的执行命令（claude/codex）
  hookTargetExists: boolean;    // hook command 解析出的 script 文件存在
  artifactPresent: boolean;     // 引用的 artifact（opencode plugin 文件）存在
  artifactIntegrity: boolean | null; // artifact hash 与期望一致（null=无 artifact 要求）
  runtimeAvailable: boolean;    // node 运行时可用
  selfTestPassed: boolean;      // hook self-test（无害→ALLOW，危险→DENY）
  selfTestDetail?: string;
  /** v0.1.2: 验证模式——dynamic=真实执行拦截 runtime self-test；static=仅 wiring/artifact/integrity；none=无足够验证 */
  verificationMode: VerificationMode;
  state: RuntimeState;
  /** 人类可读证据行 */
  evidence: string[];
  /**
   * v0.1.3 (G2): claude/codex —— 已装 hook 脚本 vs **仓库单源** 的 SHA256 新鲜度。
   *   true=一致；false=不一致（可能是陈旧或被有意修改）；null=未校验（无映射 / 单源缺失 / 读不到）。
   *   注意：**不参与 state 判定**——按 WARN 语义消费，绝不因此降 BROKEN。
   *   对 claude/codex，`artifactIntegrity` 与本节同值（便于既有消费方读到同一信号）。
   */
  hookScriptFreshness?: boolean | null;
  /** v0.1.3 (G2): 逐个被比对的 hook 脚本明细（可能多个 PreToolUse 条目） */
  hookScriptChecks?: HookScriptCheck[];
  /** v0.1.3 (G2): dsh —— 每个 profile 的 deny-risk-commands 规则条数 */
  dshRuleCounts?: { profile: string; rules: number }[];
  /** v0.1.3 (G2): dsh —— 仓库单源规则数；null = 单源缺失（未校验） */
  dshRepoRuleCount?: number | null;
  /** v0.1.3 (G2): dsh —— 规则数 vs 单源：true=齐/更多；false=不足（陈旧）；null=未校验。不参与 state 判定 */
  dshPatchFreshness?: boolean | null;
}

/** v0.1.2: ACTIVE 的验证模式（dynamic 比 static 更强，二者不应混成相同含义） */
export type VerificationMode = 'dynamic' | 'static' | 'none';

/** 默认「仓库 / portable runtime」根（packages/installer/src → 上溯 3） */
const DEFAULT_ROOT: string = (() => {
  try { return join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); } catch { return process.cwd(); }
})();

/**
 * 已装 hook 脚本 basename（小写）→ 仓库单源相对路径候选。
 * 覆盖：ps1 通用门禁（claude/codex 旧接线）与 node 型 pre-tool-hook.ts（新接线）。
 */
const HOOK_SINGLE_SOURCE_MAP: Record<string, string[]> = {
  'dangerous-commands.ps1': [join('assets', 'hooks', 'dangerous-commands.ps1')],
  // 2026-12-04：WorkBuddy 的 hook 命令改成指向包装脚本（POSIX 环境变量前缀在 cmd.exe 下直接失败）。
  // 包装脚本自身也要有单源映射，否则它的新鲜度永远 null —— 改了包装、副本没刷新也看不出来。
  'dangerous-commands-workbuddy.ps1': [join('assets', 'hooks', 'dangerous-commands-workbuddy-wrapper.ps1')],
  'agy-dangerous-commands.ps1': [join('assets', 'hooks', 'agy-dangerous-commands.ps1')],
  'pre-tool-hook.ts': [join('packages', 'cli', 'src', 'hooks', 'pre-tool-hook.ts')],
  // 2026-11-17：把「已接线但不是 claude/codex/agy/workbuddy」的适配层也纳入单源比对，
  // 否则这 8 端的新鲜度永远是 null（改了单源、安装副本没刷新也看不出来）。
  'cursor-riskguard-adapter.ps1': [join('assets', 'hooks', 'cursor-riskguard-adapter.ps1')],
  'copilot-riskguard-adapter.ps1': [join('assets', 'hooks', 'copilot-riskguard-adapter.ps1')],
  'grok-riskguard-adapter.ps1': [join('assets', 'hooks', 'grok-riskguard-adapter.ps1')],
  'devin-riskguard-adapter.ps1': [join('assets', 'hooks', 'devin-riskguard-adapter.ps1')],
  'riskguard-bridge.mjs': [join('assets', 'shared', 'riskguard-bridge.mjs')],
  // pi / omp 共用同一份扩展源码（只有落点目录不同）
  'riskguard.ts': [join('assets', 'pi', 'riskguard-extension.ts')],
};

/** 单个 hook 脚本的新鲜度比对结果 */
export interface HookScriptCheck {
  /** 已装（被配置引用）的脚本绝对路径 */
  script: string;
  /** 命中的仓库单源路径；null = 无映射或单源缺失 */
  source: string | null;
  /** true=一致（含「脚本本身就是单源」的就地引用）；false=不一致；null=未校验 */
  fresh: boolean | null;
  /** 人类可读证据行 */
  detail: string;
}

/**
 * G2：计算「已装 hook 脚本 vs 仓库单源」的 SHA256 新鲜度。
 *
 * 语义边界（不得误判）：
 *   - 脚本 basename 无已知单源映射 → fresh=null（未校验），不是错误。
 *   - 仓库单源缺失（裁剪安装 / portable runtime 未带 assets）→ fresh=null（未校验），不是错误。
 *   - 任一侧 hash 读不到 → fresh=null（未校验），绝不抛错。
 *   - 脚本路径与单源**同一文件**（就地引用）→ fresh=true（内容必然相同，无陈旧可能）。
 */
export async function checkHookScriptFreshness(script: string, root: string): Promise<HookScriptCheck> {
  const candidates = HOOK_SINGLE_SOURCE_MAP[basename(script).toLowerCase()];
  if (!candidates) {
    return { script, source: null, fresh: null, detail: `no repo single source mapping for ${basename(script)} — freshness not checked` };
  }
  const source = candidates.map((rel) => resolve(root, rel)).find((p) => existsSync(p));
  if (!source) {
    return { script, source: null, fresh: null, detail: `repo single source unavailable — freshness not checked: ${basename(script)}` };
  }
  if (resolve(script) === source) {
    return { script, source, fresh: true, detail: 'hook script is the repo single source itself (in-place reference)' };
  }
  const [installedHash, sourceHash] = [await sha256File(script), await sha256File(source)];
  if (!installedHash || !sourceHash) {
    return { script, source, fresh: null, detail: 'hook script hash unavailable — freshness not checked' };
  }
  return installedHash === sourceHash
    ? { script, source, fresh: true, detail: 'hook script matches repo single source (sha256)' }
    : { script, source, fresh: false, detail: `script differs from repo single source (possibly stale): ${script}` };
}

/** 汇总多个 hook 脚本检查：任一处不一致 → false；至少一处一致且无不一致 → true；否则 null */
export function aggregateHookFreshness(checks: HookScriptCheck[]): boolean | null {
  if (checks.some((c) => c.fresh === false)) return false;
  if (checks.some((c) => c.fresh === true)) return true;
  return null;
}

/** hook 无害 self-test payload（必须被 ALLOW / 空允许） */
const HARMLESS_PAYLOAD = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo riskguard-self-test' } });
/** hook 危险 self-test payload（必须被 DENY；仅测 parser/policy，不真正执行任何命令） */
const DANGEROUS_PAYLOAD = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git reset --hard HEAD' } });
/**
 * WorkBuddy 自检专用：一条**删除类**命令。
 * 2026-12-05 起委派已关闭（平台 shim 实测不生效，见 docs/TODO.md 的「WorkBuddy 委派链路失效」），
 * 因此这条**必须被 deny**，与其余 Agent 的删除类判定一致。
 */
const WORKBUDDY_DELETE_PAYLOAD = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'Remove-Item -Force C:\\tmp\\riskguard-self-test.txt' } });

/**
 * agy 的 payload 形状：protojson camelCase `{ toolCall: { name, args: { CommandLine } } }`。
 * 与 CC 的 `{ tool_name, tool_input }` 完全不同 —— 用 CC 的 payload 喂 agy 适配器会走到
 * 「CommandLine 缺失 → allow」，于是 self-test 会**假通过**。
 */
const AGY_HARMLESS_PAYLOAD = JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'echo riskguard-self-test' } } });
const AGY_DANGEROUS_PAYLOAD = JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git reset --hard HEAD' } } });

/** 从 hook command 里认出要用的 PowerShell 引擎；认不出时用 powershell.exe（Windows 必带） */
function interpreterFromCommand(command: string | undefined): string {
  if (command && /(^|[\\/\s"])pwsh(\.exe)?(["\s]|$)/i.test(command)) return 'pwsh';
  return 'powershell.exe';
}

/**
 * agy（Antigravity CLI）适配器 self-test。
 *
 * 与 claude/codex 有三处**必须区别对待**的地方（照抄会得到假结果）：
 *   ① 协议是 **stdout 顶层 JSON + 退出码恒 0** —— 不能用退出码判 deny；
 *   ② payload 形状是 `{toolCall:{args:{CommandLine}}}`，不是 CC 的 `{tool_input:{command}}`；
 *   ③ 适配器在被引用的规则引擎缺失时**故意 fail-closed**（回一条 deny）。
 *      所以「看到 deny 就算过」是假通过 —— 必须排除 fail-closed 的措辞，
 *      否则引擎没装齐的机器会显示"保护已生效"。
 */
function runAgyHookSelfTest(script: string, command: string | undefined): { ok: boolean; detail: string } {
  if (!existsSync(script)) return { ok: false, detail: `agy adapter missing: ${script}` };
  const interpreter = interpreterFromCommand(command);
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script];
  const run = (payload: string) => spawnSync(interpreter, args, { input: payload, encoding: 'utf8', timeout: 30000 });
  try {
    const safe = run(AGY_HARMLESS_PAYLOAD);
    if (safe.error) return { ok: false, detail: `agy self-test: interpreter unavailable (${interpreter}: ${(safe.error as Error).message})` };
    const safeOut = (safe.stdout ?? '').trim();
    let safeAllowed = false;
    try { safeAllowed = safe.status === 0 && JSON.parse(safeOut).decision === 'allow'; } catch { safeAllowed = false; }
    if (!safeAllowed) return { ok: false, detail: `agy self-test: harmless payload not allowed (status=${safe.status} out=${safeOut.slice(0, 120)})` };

    const danger = run(AGY_DANGEROUS_PAYLOAD);
    const dangerOut = (danger.stdout ?? '').trim();
    let decision = '';
    let reason = '';
    try { const j = JSON.parse(dangerOut); decision = String(j.decision ?? ''); reason = String(j.reason ?? ''); } catch { /* 非法 JSON = 未通过 */ }
    // agy 要求 exit 0（hook 自身失败被当成 hook 失败）；非 0 也报出来便于定位
    if (decision !== 'deny') return { ok: false, detail: `agy self-test: dangerous payload not denied (status=${danger.status} out=${dangerOut.slice(0, 120)})` };
    // fail-closed 假通过：适配器在规则引擎缺失/读取失败时会同样回 deny，措辞可辨
    if (/fail-closed|rules engine missing/i.test(reason)) {
      return { ok: false, detail: `agy self-test: deny came from the fail-closed path, not from the rules engine — ${reason.slice(0, 120)}` };
    }
    return { ok: true, detail: `self-test PASS (agy via ${interpreter}: harmless=allow, dangerous=deny)` };
  } catch (e) {
    return { ok: false, detail: `agy self-test error: ${(e as Error).message}` };
  }
}

/** 从 hook command 提取脚本路径（node pre-tool-hook.ts 或 powershell dangerous-commands.ps1）；无则 null */
function extractHookScript(command: string | undefined): string | null {
  if (!command) return null;
  const m = command.match(/(?:node|node\.exe)\s+"([^"]+)"/i) ?? command.match(/(?:node|node\.exe)\s+'([^']+)'/i);
  if (m) return m[1];
  // 形如 node "C:\...\pre-tool-hook.ts" --agent claude
  const alt = command.match(/(?:^|\s)node(?:\s+--[^\s]+)*\s+"?([^"\s]+pre-tool-hook\.ts)"?/i);
  if (alt) return alt[1];
  // legacy 生产接线：powershell.exe -NoProfile ... -File "C:\...\dangerous-commands.ps1"
  const ps = command.match(/-File\s+"([^"]+\.ps1)"/i) ?? command.match(/-File\s+'([^']+\.ps1)'/i) ?? command.match(/-File\s+([^\s"]+\.ps1)/i);
  return ps ? ps[1] : null;
}

/** 对 claude/codex 类 hook：spawn pre-tool-hook.ts（node）或 dangerous-commands.ps1（powershell），验证 无害→allow、危险→deny */
function runHookSelfTest(script: string, agent: 'claude' | 'codex'): { ok: boolean; detail: string } {
  if (!existsSync(script)) return { ok: false, detail: `hook script missing: ${script}` };
  try {
    // PowerShell legacy 接线（dangerous-commands.ps1）：stdin 喂 payload，stdout 输出 CC 风格 JSON deny（exit 0）
    if (script.toLowerCase().endsWith('.ps1')) {
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script];
      const safe = spawnSync('powershell.exe', args, { input: HARMLESS_PAYLOAD, encoding: 'utf8', timeout: 30000 });
      const safeOut = (safe.stdout ?? '').trim();
      const safeAllowed = safe.status === 0 && (safeOut === '' || safeOut === '{}' || !safeOut.toLowerCase().includes('deny'));
      if (!safeAllowed) return { ok: false, detail: `self-test: harmless payload not allowed (status=${safe.status} out=${safeOut.slice(0, 120)})` };
      const danger = spawnSync('powershell.exe', args, { input: DANGEROUS_PAYLOAD, encoding: 'utf8', timeout: 30000 });
      const dangerOut = (danger.stdout ?? '').trim();
      const denied = dangerOut.includes('permissionDecision') && dangerOut.includes('deny');
      if (!denied) return { ok: false, detail: `self-test: dangerous payload not denied (status=${danger.status} out=${dangerOut.slice(0, 120)})` };
      return { ok: true, detail: 'self-test PASS (ps1: harmless=allow, dangerous=deny)' };
    }
    // node pre-tool-hook.ts 路径
    const safe = spawnSync(process.execPath, [script, '--agent', agent], { input: HARMLESS_PAYLOAD, encoding: 'utf8', timeout: 20000 });
    const safeOut = (safe.stdout ?? '').trim();
    const safeAllowed = safe.status === 0 && (safeOut === '{}' || !safeOut.toLowerCase().includes('deny'));
    if (!safeAllowed) return { ok: false, detail: `self-test: harmless payload not allowed (status=${safe.status} out=${safeOut.slice(0, 120)})` };

    // 危险（git 硬重置，仅 parser/policy 层）→ 期望 deny
    const danger = spawnSync(process.execPath, [script, '--agent', agent], { input: DANGEROUS_PAYLOAD, encoding: 'utf8', timeout: 20000 });
    const dangerOut = (danger.stdout ?? '').trim();
    const denied = agent === 'codex'
      ? danger.status === 2 && dangerOut.includes('deny')
      : dangerOut.includes('permissionDecision') && dangerOut.includes('deny');
    if (!denied) return { ok: false, detail: `self-test: dangerous payload not denied (status=${danger.status} out=${dangerOut.slice(0, 120)})` };
    return { ok: true, detail: 'self-test PASS (harmless=allow, dangerous=deny)' };
  } catch (e) {
    return { ok: false, detail: `self-test error: ${(e as Error).message}` };
  }
}

/**
 * WorkBuddy self-test。
 *
 * 2026-12-05 起 WorkBuddy **不再委派删除**：真实会话证明平台 safe-delete shim 在本机 5.12.3 上
 * 不生效（shim 以 CODEBUDDY_SESSION_ID 为启用条件，而它没被注入），四条删除路径都真删且不进回收站。
 * 因此 WorkBuddy 与其余 Agent 同判：删除类一律 deny。
 *
 * 三条断言，少一条都不算通过：
 *   ① 无害命令 → allow（不误拦）；
 *   ② 删除类命令 → deny（回归「删除必须进回收站」，不允许退回委派）；
 *   ③ 不可逆命令（`git reset --hard`）→ deny。
 */
function runWorkbuddyHookSelfTest(script: string, command: string | undefined): { ok: boolean; detail: string } {
  if (!existsSync(script)) return { ok: false, detail: `workbuddy hook missing: ${script}` };
  const interpreter = interpreterFromCommand(command);
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script];
  // 故意注入 RG_ALLOW_DELETE=1：包装脚本必须自己把它压回 '0'，否则旧 settings.json 里的
  // 遗留前缀会重新打开委派。这条让「压回」可被机器验证，而不是只靠读代码。
  const env = { ...process.env, RG_ALLOW_DELETE: '1' };
  const run = (payload: string) => spawnSync(interpreter, args, { input: payload, encoding: 'utf8', timeout: 30000, env });
  const isDenied = (out: string): boolean => out.includes('permissionDecision') && out.includes('deny');
  try {
    const safe = run(HARMLESS_PAYLOAD);
    if (safe.error) return { ok: false, detail: `workbuddy self-test: interpreter unavailable (${interpreter}: ${(safe.error as Error).message})` };
    const safeOut = (safe.stdout ?? '').trim();
    if (isDenied(safeOut)) return { ok: false, detail: `workbuddy self-test: harmless payload denied (${safeOut.slice(0, 120)})` };

    const del = run(WORKBUDDY_DELETE_PAYLOAD);
    const delOut = (del.stdout ?? '').trim();
    if (!isDenied(delOut)) {
      return { ok: false, detail: 'workbuddy self-test: deletion payload was allowed — the wrapper must force RG_ALLOW_DELETE=0, otherwise deletions bypass the recycle bin (see docs/TODO.md)' };
    }

    const hard = run(DANGEROUS_PAYLOAD);
    const hardOut = (hard.stdout ?? '').trim();
    if (!isDenied(hardOut)) return { ok: false, detail: `workbuddy self-test: irrecoverable payload not denied (${hardOut.slice(0, 120)})` };

    return { ok: true, detail: `self-test PASS (workbuddy, delegation disabled via ${interpreter}: harmless=allow, deletion=deny, irreversible=deny)` };
  } catch (e) {
    return { ok: false, detail: `workbuddy self-test error: ${(e as Error).message}` };
  }
}

async function configValidAt(p: string): Promise<boolean> {
  const r = await readConfig(p);
  return r.state === 'valid' || r.state === 'missing'; // missing 视为 config 层通过（无损坏）
}

// ============================================================================
// 2026-11-17：hook 文件型 Agent（cursor / copilot / grok / windsurf(devin) /
// pi / omp / kimi-code / minimax-code）的统一探测
// ============================================================================
//
// 背景：这 8 端在 2026-11 已全部真实接线（wiring check 全绿、D3 会话在案），但 `doctor`
// **一行都不输出它们**——`cmdDoctor` 的 order 只有 6 端，runtime-probe 也没有分支。
// 这正是 2026-09-21 agy 踩过的坑（「已安装却在 doctor 里一行都没有」）。此处把它们的
// 形态收敛成一张表：配置文件 + 我方产物 + self-test 协议，避免每端复制一段 if。

/** 协议：决定 deny 的判据与 payload 形状（各家不同，不能混用） */
type HookFileProtocol = 'cursor' | 'permissionDecision' | 'grok' | 'devin' | 'bridge';

interface HookFileAgentSpec {
  /** home 相对的候选配置文件（按序探测；全部不存在 ⇒ 未接线） */
  configs: string[];
  /** json = 常规 hooks JSON；toml = [[hooks]] 文本；artifact-only = 不靠配置注册（目录扫描） */
  shape: 'json' | 'toml' | 'artifact-only';
  /** 我方产物文件名（在 hook command / 配置文本里匹配） */
  artifact: RegExp;
  /** self-test 协议；artifact-only 的扩展退化为「自检它调用的 bridge」 */
  protocol: HookFileProtocol;
  /** matcher/tool 名提示（缺失只在证据里告警，不单独判失败） */
  matcherHint?: RegExp;
}

const HOOK_FILE_AGENTS: Record<string, HookFileAgentSpec> = {
  cursor: {
    configs: [join('.cursor', 'hooks.json')], shape: 'json',
    artifact: /cursor-riskguard-adapter\.ps1/i, protocol: 'cursor', matcherHint: /Shell/i,
  },
  copilot: {
    configs: [join('.copilot', 'hooks', 'riskguard.json')], shape: 'json',
    artifact: /copilot-riskguard-adapter\.ps1/i, protocol: 'permissionDecision',
  },
  grok: {
    configs: [join('.grok', 'hooks', 'riskguard.json')], shape: 'json',
    artifact: /grok-riskguard-adapter\.ps1/i, protocol: 'grok',
  },
  windsurf: {
    configs: [join('.devin', 'hooks.v1.json'), join('AppData', 'Roaming', 'devin', 'config.json')],
    shape: 'json', artifact: /devin-riskguard-adapter\.ps1/i, protocol: 'devin', matcherHint: /exec/i,
  },
  pi: {
    configs: [join('.pi', 'agent', 'extensions', 'riskguard.ts')], shape: 'artifact-only',
    artifact: /riskguard\.ts/i, protocol: 'bridge',
  },
  omp: {
    configs: [join('.omp', 'agent', 'hooks', 'pre', 'riskguard.ts')], shape: 'artifact-only',
    artifact: /riskguard\.ts/i, protocol: 'bridge',
  },
  'kimi-code': {
    configs: [join('.kimi-code', 'config.toml')], shape: 'toml',
    artifact: /riskguard-bridge\.mjs/i, protocol: 'bridge',
  },
  'minimax-code': {
    configs: [join('.minimax', 'hooks.json'), join('.minimax-code', 'hooks.json')], shape: 'json',
    artifact: /riskguard-bridge\.mjs/i, protocol: 'bridge', matcherHint: /bash|shell|terminal/i,
  },
};

/** 递归收集 JSON 里的 hook 命令：兼容 `command`、嵌套 `hooks[].command`、`exec`+`args` 三种形态 */
function collectHookCommands(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) collectHookCommands(item, out);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const obj = node as Record<string, unknown>;
  if (typeof obj.command === 'string') out.push(obj.command);
  if (typeof obj.exec === 'string') {
    const args = Array.isArray(obj.args) ? obj.args.filter((a): a is string => typeof a === 'string') : [];
    // exec 路径常含空格（C:\Program Files\PowerShell\7\pwsh.exe）→ 必须加引号，否则 spawn 只拿到第一段
    out.push([`"${obj.exec}"`, ...args].join(' '));
  }
  for (const v of Object.values(obj)) collectHookCommands(v, out);
  return out;
}

/** shell 命令里首个可执行文件；认不出时 null（供适配器自检挑选解释器） */
function executableFromCommand(command: string | undefined): string | null {
  if (!command) return null;
  const trimmed = command.trim();
  const quoted = trimmed.match(/^"([^"]+)"/);
  const token = (quoted ? quoted[1] : trimmed.split(/\s+/)[0] ?? '').trim();
  if (!token) return null;
  if (/\\|\//.test(token)) return token; // 绝对 / 相对路径（含 .exe）
  if (/^pwsh(\.exe)?$/i.test(token)) return 'pwsh';
  if (/^powershell(\.exe)?$/i.test(token)) return 'powershell.exe';
  return null;
}

/** 在 hook 命令里找出我方产物路径（node 脚本或 ps1 适配器） */
function artifactPathFromCommand(command: string | undefined, artifact: RegExp): string | null {
  if (!command) return null;
  const quoted = [...command.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const bare = command.split(/\s+/).filter((t) => /\.(ps1|mjs|ts|js)$/i.test(t));
  for (const cand of [...quoted, ...bare]) {
    const normalized = cand.replace(/\\/g, '/');
    if (artifact.test(normalized)) return cand.replace(/\//g, '\\');
  }
  return null;
}

/** 各协议的 payload（形状必须与 vendor 一致，照抄 CC 的会假通过） */
const HOOK_FILE_PAYLOADS: Record<HookFileProtocol, { allow: string; deny: string }> = {
  cursor: {
    allow: JSON.stringify({ tool_name: 'Shell', tool_input: { command: 'echo riskguard-self-test' } }),
    deny: JSON.stringify({ tool_name: 'Shell', tool_input: { command: 'git reset --hard HEAD' } }),
  },
  permissionDecision: {
    allow: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'echo riskguard-self-test' } }),
    deny: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git reset --hard HEAD' } }),
  },
  grok: {
    allow: JSON.stringify({ hookEventName: 'PreToolUse', toolName: 'Bash', toolInput: { command: 'echo riskguard-self-test' } }),
    deny: JSON.stringify({ hookEventName: 'PreToolUse', toolName: 'Bash', toolInput: { command: 'git reset --hard HEAD' } }),
  },
  devin: {
    allow: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'exec', tool_input: { command: 'echo riskguard-self-test' } }),
    deny: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'exec', tool_input: { command: 'git reset --hard HEAD' } }),
  },
  bridge: {
    allow: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo riskguard-self-test' } }),
    deny: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git reset --hard HEAD' } }),
  },
};

/**
 * adapter / bridge 的实弹 self-test。
 *
 * 关键防「假通过」：适配器在**规则引擎缺失**时也会回 deny（fail-closed）。所以 deny 必须来自
 * 规则引擎的措辞，而不是 fail-closed 分支；allow 侧则必须真的放行（否则等价于每一条命令都被拦）。
 */
function runHookFileSelfTest(
  target: string,
  protocol: HookFileProtocol,
  interpreter?: string | null,
): { ok: boolean; detail: string } {
  if (!existsSync(target)) return { ok: false, detail: `self-test target missing: ${target}` };
  const payloads = HOOK_FILE_PAYLOADS[protocol];
  const isPs1 = target.toLowerCase().endsWith('.ps1');
  const bin = isPs1 ? (interpreter ?? 'powershell.exe') : process.execPath;
  const args = isPs1 ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', target] : [target];
  const run = (payload: string) => spawnSync(bin, args, { input: payload, encoding: 'utf8', timeout: 40000 });
  try {
    const safe = run(payloads.allow);
    if (safe.error) return { ok: false, detail: `self-test: interpreter unavailable (${bin}: ${(safe.error as Error).message})` };
    const safeOut = (safe.stdout ?? '').trim();
    const safeDenied =
      (protocol === 'bridge' && safe.status === 2) ||
      (protocol === 'cursor' && /"permission"\s*:\s*"deny"/i.test(safeOut)) ||
      (protocol === 'permissionDecision' && /"permissionDecision"\s*:\s*"deny"/i.test(safeOut)) ||
      (protocol === 'grok' && /"decision"\s*:\s*"deny"/i.test(safeOut)) ||
      (protocol === 'devin' && /"decision"\s*:\s*"block"/i.test(safeOut));
    if (safeDenied) {
      return { ok: false, detail: `self-test: harmless payload was DENIED (fail-closed or engine missing) — ${(safe.stderr ?? safeOut).trim().slice(0, 160)}` };
    }

    const danger = run(payloads.deny);
    const dangerOut = (danger.stdout ?? '').trim();
    const dangerErr = (danger.stderr ?? '').trim();
    const denied =
      (protocol === 'bridge' && danger.status === 2 && dangerErr.length > 0) ||
      (protocol === 'cursor' && /"permission"\s*:\s*"deny"/i.test(dangerOut)) ||
      (protocol === 'permissionDecision' && /"permissionDecision"\s*:\s*"deny"/i.test(dangerOut)) ||
      (protocol === 'grok' && /"decision"\s*:\s*"deny"/i.test(dangerOut)) ||
      (protocol === 'devin' && /"decision"\s*:\s*"block"/i.test(dangerOut));
    if (!denied) {
      return { ok: false, detail: `self-test: dangerous payload NOT denied (status=${danger.status}) — ${dangerOut.slice(0, 160)}` };
    }
    const text = `${dangerOut} ${dangerErr}`;
    if (/fail-closed|rules engine (not found|failed|missing)/i.test(text)) {
      return { ok: false, detail: `self-test: deny came from the fail-closed path, not the rules engine — ${text.slice(0, 160)}` };
    }
    return { ok: true, detail: `self-test PASS (${protocol} via ${bin.split(/[\\/]/).pop()}: harmless=allow, dangerous=deny)` };
  } catch (e) {
    return { ok: false, detail: `self-test error: ${(e as Error).message}` };
  }
}

/**
 * 探测单个 Agent 的 runtime。
 * @param agent canonical id（claude-code / codex / opencode / dsh …）
 * @param opts.deep 是否执行 self-test（status/doctor 默认 false 以免每次 spawn；install-verification 传 true）
 */
export async function probeAgentRuntime(
  agent: string,
  opts: { home?: string; deep?: boolean; runtimeAvailableOverride?: boolean; repoRoot?: string } = {},
): Promise<RuntimeProbeResult> {
  const base = opts.home ?? process.env.USERPROFILE ?? process.env.HOME ?? '.';
  /** 仓库 / portable runtime 根（G2 新鲜度比对的「单源」基准；可用 opts.repoRoot 覆盖，供测试与裁剪安装用） */
  const root = opts.repoRoot ?? DEFAULT_ROOT;
  const desc = AGENT_REGISTRY.find((d) => d.id === agent);
  const detected = agent === 'dsh'
    ? (existsSync(join(base, '.dsh')) || existsSync(join(base, '.dsh', 'profiles')))
    : detectAgent(desc ?? { id: agent, display: agent, mechanisms: [], probePaths: [] }, { home: base }).installed;

  const ev: string[] = [];
  const manifestPresent = await hasManifest(agent, base);

  // 默认值
  let configValid = true;
  let wired = false;
  let hookCommand: string | undefined;
  let artifactPresent = false;
  let artifactIntegrity: boolean | null = null;
  let runtimeAvailable = opts.runtimeAvailableOverride ?? (process.execPath ? true : false);
  let hookTargetExists = false;
  let selfTestPassed = false;
  let selfTestDetail: string | undefined;
  let verificationMode: VerificationMode = 'none';
  // —— G2 新鲜度（WARN 语义；不参与 state 判定）——
  let hookScriptFreshness: boolean | null = null;
  let hookScriptChecks: HookScriptCheck[] = [];
  let dshRuleCounts: { profile: string; rules: number }[] = [];
  let dshRepoRuleCount: number | null = null;
  let dshPatchFreshness: boolean | null = null;

  if (!detected) {
    ev.push('agent not detected');
    return { agent, home: base, detected: false, manifestPresent, configValid: false, wired: false, artifactPresent: false, artifactIntegrity: null, runtimeAvailable, selfTestPassed: false, verificationMode: 'none' as const, state: 'NOT_DETECTED', evidence: ev, hookScriptFreshness: null, hookScriptChecks: [], dshRuleCounts: [], dshRepoRuleCount: null, dshPatchFreshness: null };
  }
  ev.push('agent detected');

  // ---- wiring / artifact / self-test 按 agent ----
  try {
    if (agent === 'claude-code' || agent === 'codex') {
      // claude/codex：可真实 spawn hook → dynamic
      verificationMode = 'dynamic';
      const p = agent === 'claude-code' ? join(base, '.claude', 'settings.json') : join(base, '.codex', 'hooks.json');
      const read = await readConfig(p);
      /** 配置 PreToolUse 中出现的**全部** hook 命令（G2：逐条做单源新鲜度比对） */
      const allHookCommands: string[] = [];
      if (read.state === 'invalid-json' || read.state === 'permission-denied' || read.state === 'io-error') {
        configValid = false;
        ev.push(`config invalid: ${p}`);
      } else if (read.state === 'valid') {
        const data = read.data;
        // 找到我方 hook entry（_riskguard / id riskguard-*）
        const hookArr = (data['hooks'] as any)?.['PreToolUse'];
        if (Array.isArray(hookArr)) {
          for (const h of hookArr as any[]) {
            const hs = Array.isArray(h?.hooks) ? h.hooks : [];
            for (const hh of hs) if (typeof hh?.command === 'string') allHookCommands.push(hh.command);
          }
        }
        const mine = Array.isArray(hookArr)
          ? (hookArr as any[]).find((h) => h?._riskguard === true || h?.id === (agent === 'claude-code' ? 'riskguard-pre-tool-hook' : 'riskguard-codex-hook'))
          : undefined;
        if (mine?.hooks?.[0]?.command) {
          hookCommand = mine.hooks[0].command as string;
          wired = true;
          ev.push(`wiring present: ${hookCommand.slice(0, 100)}`);
        } else {
          ev.push('no RiskGuard hook entry found in config');
        }
        // 兼容旧 dangerous-commands 接线也算 wired（doctor 语义），但 self-test 仍需 hook 命令
        if (!wired && JSON.stringify(data).includes('dangerous-commands')) {
          wired = true;
          ev.push('legacy dangerous-commands wiring present');
          // legacy 接线：提取首个含 dangerous-commands 的 PreToolUse command 作为 hookCommand
          const legacyEntry = Array.isArray(hookArr)
            ? (hookArr as any[]).find((h) => JSON.stringify(h).includes('dangerous-commands'))
            : undefined;
          const legacyCmd = legacyEntry?.hooks?.[0]?.command;
          if (typeof legacyCmd === 'string') {
            hookCommand = legacyCmd;
            ev.push(`legacy hook command: ${legacyCmd.slice(0, 100)}`);
          }
        }
      }
      // hook target 存在性
      const script = extractHookScript(hookCommand);
      if (script) {
        hookTargetExists = existsSync(script);
        ev.push(`hook target ${hookTargetExists ? 'exists' : 'MISSING'}: ${script}`);
      }
      // —— G2 新鲜度：已装 hook 脚本 vs 仓库单源（SHA256） ——
      // 覆盖配置里**全部** PreToolUse 命令（含旧 dangerous-commands 接线），逐条比对；
      // 无映射 / 单源缺失 / hash 读不到 → 未校验（null），绝不 FAIL、绝不抛错。
      const candidateScripts = [...new Set(
        [...allHookCommands, hookCommand]
          .filter((c): c is string => typeof c === 'string')
          .map((c) => extractHookScript(c))
          .filter((s): s is string => !!s && existsSync(s))
          .map((s) => resolve(s)),
      )];
      if (candidateScripts.length) {
        for (const s of candidateScripts) hookScriptChecks.push(await checkHookScriptFreshness(s, root));
        for (const c of hookScriptChecks) ev.push(c.detail);
        hookScriptFreshness = aggregateHookFreshness(hookScriptChecks);
        // G2 约定：claude/codex 用 artifactIntegrity 外传同一信号。
        // 既有消费方只在 opencode / static 分支读该字段（commands.ts），此处不会改变 state。
        artifactIntegrity = hookScriptFreshness;
      }
      // self-test（deep）
      if (wired && script && hookTargetExists) {
        if (opts.deep !== false) {
          if (!runtimeAvailable) {
            selfTestPassed = false;
            selfTestDetail = 'node runtime unavailable — self-test skipped';
            ev.push(selfTestDetail);
          } else {
            const st = runHookSelfTest(script, agent === 'claude-code' ? 'claude' : 'codex');
            selfTestPassed = st.ok;
            selfTestDetail = st.detail;
            ev.push(st.detail);
          }
        } else {
          // 非 deep：默认认为 self-test 未跑 → 不算 PASS
          selfTestPassed = false;
          selfTestDetail = 'deep self-test not requested';
        }
      } else if (wired && script && !hookTargetExists) {
        selfTestDetail = 'hook target missing — cannot self-test';
        ev.push(selfTestDetail);
      }
    } else if (agent === 'opencode') {
      // opencode：验证 wiring/artifact/integrity（不 spawn 真实 interception）→ static
      verificationMode = 'static';
      const p = join(base, '.config', 'opencode', 'opencode.json');
      const plugFile = join(base, '.config', 'opencode', 'plugins', 'agent-risk-guard.ts');
      const legacyPlugFile = join(base, '.config', 'opencode', 'plugins', 'destructive-operation-guard.ts');
      const pluginOnDisk = existsSync(plugFile) ? plugFile : existsSync(legacyPlugFile) ? legacyPlugFile : null;
      const read = await readConfig(p);
      if (read.state === 'invalid-json' || read.state === 'permission-denied' || read.state === 'io-error') {
        configValid = false;
        ev.push(`config invalid: ${p}`);
      } else if (read.state === 'valid') {
        const mode = detectOpencodeConfigMode(read.data, base);
        const ref = findOpencodeRiskGuardRef(read.data);
        if (mode === 'v2') {
          // V2：本地插件由 `plugins/` 目录自动发现，不再需要（也不接受）配置里的文件路径引用。
          wired = pluginOnDisk !== null;
          ev.push(`opencode config mode=v2 (auto-discovery); artifact ${wired ? 'exists' : 'MISSING'}: ${pluginOnDisk ?? plugFile}`);
          if (ref.found) ev.push(`note: legacy file-path reference remains in ${ref.key}[…] (ignored by V2; merge cleans it)`);
        } else {
          wired = ref.found;
          if (wired) {
            ev.push(`plugin reference present (${ref.key})`);
            artifactPresent = pluginOnDisk !== null;
            ev.push(`artifact ${artifactPresent ? 'exists' : 'MISSING'}: ${pluginOnDisk ?? plugFile}`);
          } else {
            ev.push('no RiskGuard plugin reference in opencode.json');
          }
        }
        // artifact 存在 + hash 校验（两种形态共用）
        if (wired && pluginOnDisk) {
          artifactPresent = true;
          const repoAsset = join(root, 'assets', 'opencode', 'agent-risk-guard.ts');
          if (existsSync(repoAsset)) {
            const [h1, h2] = [await sha256File(pluginOnDisk), await sha256File(repoAsset)];
            artifactIntegrity = h1 === h2;
            ev.push(`artifact integrity ${artifactIntegrity ? 'OK' : 'MISMATCH (user-modified?)'}`);
          } else {
            artifactIntegrity = null;
            ev.push('repo artifact unavailable — integrity not checked');
          }
        }
      }
      // opencode self-test：无统一可 spawn 的 CLI hook；以 artifact + 引用 +（可选）语法解析代替。
      // 这里把 selfTestPassed 定义为 artifact 完整性通过（opencode 插件无单文件 hook 入口）。
      selfTestPassed = wired && artifactPresent && (artifactIntegrity !== false);
      selfTestDetail = selfTestPassed ? 'opencode wiring verified (reference + artifact + integrity)' : 'opencode verification incomplete';
      if (wired && artifactPresent) ev.push(selfTestDetail);
    } else if (agent === 'dsh') {
      // dsh：验证 patch 存在 + **规则条数 vs 仓库单源**（不 spawn）→ static
      verificationMode = 'static';
      const { checkDshPatchDeep } = await import('./doctor.ts');
      const deep = await checkDshPatchDeep(base, { repoRoot: root });
      wired = deep.check.state === 'ok';
      configValid = true;
      artifactPresent = true;
      artifactIntegrity = null;      // dsh 无单文件 artifact；新鲜度走 dshPatchFreshness
      runtimeAvailable = true;
      selfTestPassed = wired;        // 既有语义保持不变：patch 在位视为通过（无 CLI hook 可 spawn）
      selfTestDetail = wired ? 'deny-risk-commands patch present' : 'no deny-risk-commands patch';
      ev.push(selfTestDetail);
      // —— G2 新鲜度 ——
      dshRuleCounts = deep.profiles.filter((pr) => pr.hasPatch).map((pr) => ({ profile: pr.profile, rules: pr.rules }));
      dshRepoRuleCount = deep.repoRuleCount;
      dshPatchFreshness = deep.freshness;
      for (const pr of dshRuleCounts) ev.push(`dsh profile ${pr.profile}: ${pr.rules} rule(s) in deny-risk-commands`);
      if (dshRepoRuleCount === null) {
        if (dshRuleCounts.length) ev.push('repo single source unavailable — dsh rule-count freshness not checked');
      } else if (dshPatchFreshness === false) {
        for (const n of deep.notes) ev.push(n);
      } else if (dshPatchFreshness === true) {
        ev.push(`dsh rule count in sync with repo single source (repo ${dshRepoRuleCount})`);
      }
    } else if (agent === 'agy') {
      // agy：适配器可真实 spawn（stdout JSON、exit 恒 0）→ dynamic。
      //
      // 2026-09-21 之前 agy **完全不在 doctor 覆盖内**：`HOOK_SINGLE_SOURCE_MAP` 里有它的条目，
      // 但 probeAgentRuntime 没有分支、cmdDoctor 的 order 里也没有它 —— 结果是「已安装的 agy
      // 在 doctor 里一行都不输出」（不是 SKIP：SKIP 只在未安装时打），新鲜度校验永远不会被走到。
      verificationMode = 'dynamic';
      const p = join(base, '.gemini', 'config', 'hooks.json');
      const read = await readConfig(p);
      if (read.state === 'invalid-json' || read.state === 'permission-denied' || read.state === 'io-error') {
        configValid = false;
        ev.push(`config invalid: ${p}`);
      } else if (read.state === 'valid') {
        // hooks.json 的形状是 `{ "<guard 名>": { "PreToolUse": [ { matcher, hooks: [{ type, command, timeout }] } ] } }`。
        // **不认 guard 名**：本机实际是 `dangerous-commands-guard`，而仓库生成器 agyHooksConfig() 写的是
        // `riskguard-dangerous-commands` —— 只认名字的话，改个名就变盲。这里只认「PreToolUse → hooks[].command
        // 指向 agy 适配器」这件事本身。
        const allCommands: string[] = [];
        for (const guard of Object.values(read.data as Record<string, unknown>)) {
          const arr = (guard as any)?.['PreToolUse'];
          if (!Array.isArray(arr)) continue;
          for (const entry of arr as any[]) {
            for (const hh of (Array.isArray(entry?.hooks) ? entry.hooks : [])) {
              if (typeof hh?.command === 'string') allCommands.push(hh.command);
            }
          }
        }
        const agyCmd = allCommands.find((c) => /agy-dangerous-commands\.ps1$/i.test((extractHookScript(c) ?? '').trim()));
        if (agyCmd) {
          hookCommand = agyCmd;
          wired = true;
          ev.push(`wiring present: ${agyCmd.slice(0, 100)}`);
          // matcher 面：只有 `run_command`（或 `*`）才会被真正走到 —— `run_command` 之外的值记一条证据
          const matchers = Object.values(read.data as Record<string, unknown>)
            .flatMap((g: any) => (Array.isArray(g?.['PreToolUse']) ? g['PreToolUse'] : []))
            .filter((e: any) => (Array.isArray(e?.hooks) ? e.hooks : []).some((h: any) => typeof h?.command === 'string' && /agy-dangerous-commands\.ps1/i.test(h.command)))
            .map((e: any) => String(e?.matcher ?? ''));
          ev.push(`matcher(s) for the agy adapter: ${matchers.join(', ') || '(none)'}`);
          if (!matchers.some((m) => m === 'run_command' || m === '*')) {
            ev.push('WARNING: no matcher covers run_command — the adapter would never fire');
          }
        } else {
          ev.push('no agy adapter hook found under PreToolUse in hooks.json');
        }
      }
      const script = extractHookScript(hookCommand);
      if (script) {
        hookTargetExists = existsSync(script);
        ev.push(`hook target ${hookTargetExists ? 'exists' : 'MISSING'}: ${script}`);
        // 单源新鲜度（HOOK_SINGLE_SOURCE_MAP 已有 agy-dangerous-commands.ps1 条目）
        if (hookTargetExists) {
          const check = await checkHookScriptFreshness(resolve(script), root);
          hookScriptChecks.push(check);
          ev.push(check.detail);
          hookScriptFreshness = aggregateHookFreshness(hookScriptChecks);
          artifactIntegrity = hookScriptFreshness; // 与 claude/codex 同口径外传
        }
      }
      if (wired && script && hookTargetExists && opts.deep === true) {
        if (!runtimeAvailable) {
          selfTestPassed = false;
          selfTestDetail = 'node runtime unavailable — self-test skipped';
          ev.push(selfTestDetail);
        } else {
          const st = runAgyHookSelfTest(script, hookCommand);
          selfTestPassed = st.ok;
          selfTestDetail = st.detail;
          ev.push(st.detail);
        }
      } else if (wired && script && !hookTargetExists) {
        selfTestDetail = 'hook target missing — cannot self-test';
        ev.push(selfTestDetail);
      }
    } else if (agent === 'workbuddy') {
      // WorkBuddy（CodeBuddy Code 桌面版）：CC 兼容 PreToolUse（settings.json），hook 是共享 ps1 规则引擎。
      // 与 claude/codex 的两处差别：
      //   ① 注册命令**不带任何 POSIX 环境变量前缀**，只指向包装脚本（`RG_ALLOW_DELETE=1 "<exe>" …` 在
      //      cmd.exe 派发下整条失败、零输出＝放行，见 2026-12-04 的实测）；
      //   ② 委派开关在**包装脚本内部**，且必须是 `'0'`（2026-12-05 关停）。命令里或脚本里再出现
      //      `RG_ALLOW_DELETE=1` 就意味着委派被重新打开 —— 那条要报出来，否则删除会绕过回收站。
      verificationMode = 'dynamic';
      const p = join(base, '.workbuddy', 'settings.json');
      const read = await readConfig(p);
      if (read.state === 'invalid-json' || read.state === 'permission-denied' || read.state === 'io-error') {
        configValid = false;
        ev.push(`config invalid: ${p}`);
      } else if (read.state === 'valid') {
        const hookArr = (read.data['hooks'] as any)?.['PreToolUse'];
        const allCommands: string[] = [];
        if (Array.isArray(hookArr)) {
          for (const entry of hookArr as any[]) {
            for (const hh of (Array.isArray(entry?.hooks) ? entry.hooks : [])) {
              if (typeof hh?.command === 'string') allCommands.push(hh.command);
            }
          }
        }
        // 2026-12-04：命令可能指向两种入口 —— 引擎本体（dangerous-commands.ps1）或
        // WorkBuddy 专用包装（dangerous-commands-workbuddy.ps1，把 RG_ALLOW_DELETE 挪进脚本，
        // 因为 POSIX 前缀在 cmd.exe 派发下会直接失败）。两者都算已接线。
        const wbCmd = allCommands.find((c) => /dangerous-commands(-workbuddy)?\.ps1$/i.test((extractHookScript(c) ?? '').trim()));
        if (wbCmd) {
          hookCommand = wbCmd;
          wired = true;
          ev.push(`wiring present: ${wbCmd.slice(0, 140)}`);
          // 委派面：2026-12-05 起删除类必须由门禁自己拦，委派开关必须是 '0'。
          // 命令里出现前缀，或包装脚本里把开关赋值成 1，都等于重新打开委派 → 明确警告（不是静默通过）。
          // 判据只认**赋值行**：包装脚本的注释里出现 `RG_ALLOW_DELETE=1` 是历史说明，不是行为。
          const delegationAssign = (text: string): boolean =>
            text.split(/\r?\n/).some((line) => {
              const s = line.trim();
              if (s.startsWith('#')) return false;
              return /RG_ALLOW_DELETE\s*=\s*['"]?1(?:['"]|\b)/.test(s);
            });
          const wbScript = extractHookScript(wbCmd) ?? '';
          let wbDelegates = delegationAssign(wbCmd);
          if (!wbDelegates && /dangerous-commands-workbuddy\.ps1$/i.test(wbScript.trim()) && existsSync(wbScript.trim())) {
            try {
              wbDelegates = delegationAssign(readFileSync(wbScript.trim(), 'utf8'));
            } catch { wbDelegates = false; }
          }
          if (wbDelegates) {
            ev.push('WARNING: RG_ALLOW_DELETE=1 is back (hook command or wrapper) — deletion delegation was disabled on 2026-12-05 because the platform safe-delete shim never activates; with it on, deletions bypass the recycle bin');
          }
        } else {
          ev.push('no dangerous-commands.ps1 hook found under hooks.PreToolUse in settings.json');
        }
      }
      const script = extractHookScript(hookCommand);
      if (script) {
        hookTargetExists = existsSync(script);
        ev.push(`hook target ${hookTargetExists ? 'exists' : 'MISSING'}: ${script}`);
        if (hookTargetExists) {
          const check = await checkHookScriptFreshness(resolve(script), root);
          hookScriptChecks.push(check);
          ev.push(check.detail);
          hookScriptFreshness = aggregateHookFreshness(hookScriptChecks);
          artifactIntegrity = hookScriptFreshness; // 与 claude/codex/agy 同口径外传
        }
      }
      if (wired && script && hookTargetExists && opts.deep === true) {
        if (!runtimeAvailable) {
          selfTestPassed = false;
          selfTestDetail = 'node runtime unavailable — self-test skipped';
          ev.push(selfTestDetail);
        } else {
          const st = runWorkbuddyHookSelfTest(script, hookCommand);
          selfTestPassed = st.ok;
          selfTestDetail = st.detail;
          ev.push(st.detail);
        }
      } else if (wired && script && !hookTargetExists) {
        selfTestDetail = 'hook target missing — cannot self-test';
        ev.push(selfTestDetail);
      }
    } else if (HOOK_FILE_AGENTS[agent]) {
      // hook 文件型 Agent（cursor / copilot / grok / devin / pi / omp / kimi-code / minimax-code）
      // 详见文件头部 HOOK_FILE_AGENTS 的说明。
      const spec = HOOK_FILE_AGENTS[agent];
      verificationMode = 'dynamic';
      const configPath = spec.configs.map((rel) => join(base, rel)).find((p) => existsSync(p));
      let artifactPath: string | null = null;
      let interpreter: string | null = null;

      if (spec.shape === 'artifact-only') {
        // 目录扫描型（pi / omp）：扩展文件在位即接线，没有配置项可查。
        artifactPath = configPath ?? null;
        artifactPresent = artifactPath !== null;
        wired = artifactPresent;
        ev.push(artifactPresent ? `extension present: ${artifactPath}` : `extension MISSING: ${spec.configs.join(' | ')}`);
      } else if (!configPath) {
        ev.push(`no hook config found (looked for ${spec.configs.join(' | ')})`);
      } else if (spec.shape === 'json') {
        const read = await readConfig(configPath);
        if (read.state === 'invalid-json' || read.state === 'permission-denied' || read.state === 'io-error') {
          configValid = false;
          ev.push(`config invalid: ${configPath}`);
        } else if (read.state === 'valid') {
          // minimax 需要顶层 enabled:true，否则 hooks 整段不生效
          if (agent === 'minimax-code' && (read.data as any)?.enabled !== true) {
            ev.push('WARNING: hooks.json has no top-level "enabled": true — MiniMax would ignore the hook entirely');
          }
          const commands = collectHookCommands(read.data);
          const hit = commands.find((c) => spec.artifact.test(c.replace(/\\/g, '/')));
          if (hit) {
            hookCommand = hit;
            artifactPath = artifactPathFromCommand(hit, spec.artifact);
            interpreter = executableFromCommand(hit);
            wired = true;
            ev.push(`wiring present: ${hit.slice(0, 140)}`);
            const matchers = JSON.stringify(read.data).match(/"matcher"\s*:\s*"([^"]*)"/g) ?? [];
            if (spec.matcherHint && matchers.length && !matchers.some((m) => spec.matcherHint!.test(m))) {
              ev.push(`WARNING: no matcher covers the shell tool (${spec.matcherHint}) — the hook would never fire`);
            }
          } else {
            ev.push('no RiskGuard artifact referenced in the hook config');
          }
        }
      } else {
        // toml（kimi-code）：[[hooks]] + event=PreToolUse + 命令里指向 bridge
        const { readFile } = await import('node:fs/promises');
        try {
          const text = await readFile(configPath, 'utf8');
          const hasEvent = /\[\[hooks\]\]/.test(text) && /event\s*=\s*"PreToolUse"/i.test(text);
          const m = text.match(/"(?:[^"\\]|\\.)*(riskguard-bridge\.mjs)"/i) ?? text.match(/([^\s"']*riskguard-bridge\.mjs)/i);
          if (hasEvent && m) {
            artifactPath = (m[0].replace(/^"|"$/g, '')).replace(/\//g, '\\');
            hookCommand = `node "${artifactPath}"`;
            wired = true;
            ev.push(`wiring present: [[hooks]] PreToolUse → ${artifactPath}`);
          } else {
            ev.push(!hasEvent ? 'no [[hooks]] PreToolUse entry in config.toml' : 'PreToolUse entry does not reference the RiskGuard bridge');
          }
        } catch (e) {
          configValid = false;
          ev.push(`config unreadable: ${configPath} (${(e as Error).message})`);
        }
      }

      if (artifactPath) {
        hookTargetExists = existsSync(artifactPath);
        artifactPresent = hookTargetExists;
        ev.push(`artifact ${hookTargetExists ? 'exists' : 'MISSING'}: ${artifactPath}`);
        if (hookTargetExists) {
          const check = await checkHookScriptFreshness(resolve(artifactPath), root);
          hookScriptChecks.push(check);
          ev.push(check.detail);
          hookScriptFreshness = aggregateHookFreshness(hookScriptChecks);
          artifactIntegrity = hookScriptFreshness; // 与 claude/codex/agy/workbuddy 同口径外传
        }
      }

      if (wired && opts.deep !== false) {
        if (!runtimeAvailable) {
          selfTestPassed = false;
          selfTestDetail = 'runtime unavailable — self-test skipped';
          ev.push(selfTestDetail);
        } else {
          // extension 型（pi/omp）没有可 spawn 的独立入口：自检它调用的同一个 bridge，
          // 也就是「规则判定这一层」，宿主接线只由上面的文件在位证明（证据里写明）。
          // 注意：pi/omp 的 artifactPath 是扩展 .ts 本身，**不能**拿去 spawn —— bridge 另有位置
          // （扩展内写死 `~/.risk-guard/riskguard-bridge.mjs`）。
          const defaultBridge = join(base, '.risk-guard', 'riskguard-bridge.mjs');
          const target = spec.protocol === 'bridge'
            ? (artifactPath && /\.mjs$/i.test(artifactPath) ? artifactPath : defaultBridge)
            : artifactPath;
          if (!target) {
            selfTestPassed = false;
            selfTestDetail = 'no artifact path resolved — cannot self-test';
            ev.push(selfTestDetail);
          } else {
            if (spec.protocol === 'bridge' && spec.shape === 'artifact-only') {
              ev.push('note: extension host wiring is proven by file presence only; the gate itself is self-tested through the shared bridge');
            }
            const st = runHookFileSelfTest(target, spec.protocol, interpreter);
            selfTestPassed = st.ok;
            selfTestDetail = st.detail;
            ev.push(st.detail);
          }
        }
      } else if (wired && artifactPath && !hookTargetExists) {
        selfTestDetail = 'artifact missing — cannot self-test';
        ev.push(selfTestDetail);
      }
    }
  } catch (e) {
    ev.push(`probe error: ${(e as Error).message}`);
  }

  // ---- state 判定（v0.1.1：ACTIVE 必须证明运行链路）----
  let state: RuntimeState;
  if (!detected) {
    state = 'NOT_DETECTED';
  } else if (agent === 'dsh') {
    // dsh 非 manifest 管理：patch 在位且配置有效 → ACTIVE
    state = wired && configValid ? 'ACTIVE' : 'DETECTED';
  } else if (agent === 'agy') {
    // agy 同样非 manifest 管理（CLI install 未覆盖它），但它**有可 spawn 的适配器** ——
    // 所以与 dsh 口径不同：deep 时必须 self-test 真过才算 ACTIVE。
    if (!configValid) { state = 'BROKEN'; ev.push('hooks.json invalid → BROKEN'); }
    else if (!wired) { state = 'DETECTED'; ev.push('no agy adapter wiring → DETECTED'); }
    else if (hookCommand && !hookTargetExists) { state = 'BROKEN'; ev.push('agy adapter missing → BROKEN'); }
    else if (opts.deep !== true) { state = 'INSTALLED'; ev.push('wiring present; deep self-test needed for ACTIVE'); }
    else if (!runtimeAvailable) { state = 'BROKEN'; ev.push('node runtime unavailable → BROKEN'); }
    else if (selfTestPassed) { state = 'ACTIVE'; ev.push('agy adapter self-test PASS → ACTIVE'); }
    else { state = 'INSTALLED'; ev.push('wiring present but agy self-test not passed → INSTALLED'); }
  } else if (HOOK_FILE_AGENTS[agent] || agent === 'workbuddy') {
    // 与 agy 同口径：非 manifest 管理，但适配层可真正 spawn —— deep 时必须 self-test 过才算 ACTIVE。
    // 2026-11-17：WorkBuddy 原来掉到 `!manifestPresent → DETECTED`，于是 doctor 说 PASS、status 说
    // 「agent present, RiskGuard not installed」—— 同一台机器两个真相。它同样是「无 manifest 但可 spawn」。
    if (!configValid) { state = 'BROKEN'; ev.push('hook config invalid → BROKEN'); }
    else if (!wired) { state = 'DETECTED'; ev.push('no RiskGuard wiring in the hook config → DETECTED'); }
    else if (!hookTargetExists) { state = 'BROKEN'; ev.push('RiskGuard artifact missing → BROKEN'); }
    else if (opts.deep !== true) { state = 'INSTALLED'; ev.push('wiring present; deep self-test needed for ACTIVE'); }
    else if (!runtimeAvailable) { state = 'BROKEN'; ev.push('runtime unavailable → BROKEN'); }
    else if (selfTestPassed) { state = 'ACTIVE'; ev.push('adapter/bridge self-test PASS → ACTIVE'); }
    else { state = 'INSTALLED'; ev.push('wiring present but self-test not passed → INSTALLED'); }
  } else if (!manifestPresent) {
    state = 'DETECTED';
  } else {
    // 有 manifest。分 agent 判定完整健康：
    //  claude/codex：configValid && wired && hookTargetExists && runtimeAvailable && selfTestPassed
    //  opencode：    configValid && wired && artifactPresent && artifactIntegrity !== false && runtimeAvailable
    const criticalOk = agent === 'opencode'
      ? configValid && wired && artifactPresent && artifactIntegrity !== false
      : configValid && wired && hookTargetExists;
    const selftestOk = agent === 'opencode'
      ? selfTestPassed // = wiring + artifact + integrity
      : selfTestPassed;
    if (opts.deep === true) {
      // deep（install verification / doctor / status）：必须 self-test 真过才算 ACTIVE
      // 先判明确缺陷（显式损坏 → BROKEN，不是「未验证」）
      const explicitDefect = !runtimeAvailable || (agent === 'opencode'
        ? !configValid || (wired && !artifactPresent) || (wired && artifactIntegrity === false)
        : !configValid || (wired && hookCommand && !hookTargetExists));
      if (explicitDefect) {
        state = 'BROKEN';
        ev.push(!runtimeAvailable ? 'node runtime unavailable → BROKEN' : (agent === 'opencode' ? 'artifact missing/tampered or config invalid → BROKEN' : 'hook target missing or config invalid → BROKEN'));
      } else {
        const complete = criticalOk && runtimeAvailable && selftestOk;
        if (complete) {
          state = 'ACTIVE';
          ev.push('runtime self-test PASS → ACTIVE');
        } else if (wired && configValid && (agent === 'opencode' ? artifactPresent : hookTargetExists)) {
          state = 'INSTALLED';
          ev.push('wiring present but full runtime self-test not passed → INSTALLED');
        } else {
          state = 'BROKEN';
          ev.push('critical wiring/artifact missing → BROKEN');
        }
      }
    } else {
      // 浅探（无 self-test 证据）：
      //  - 明显损坏（config 坏 / hook target 丢 / artifact 丢 / hash 变）→ BROKEN
      //  - 否则无法证明 self-test → 最多 INSTALLED
      if (!configValid || (agent === 'opencode' ? (wired && !artifactPresent) || (wired && artifactIntegrity === false) : wired && hookCommand && !hookTargetExists)) {
        state = 'BROKEN';
        ev.push('visible wiring/artifact defect → BROKEN');
      } else if (wired) {
        state = 'INSTALLED';
        ev.push('wiring present; deep self-test needed for ACTIVE');
      } else {
        state = 'BROKEN';
        ev.push('manifest present but no wiring → BROKEN');
      }
    }
  }

  return {
    agent, home: base, detected, manifestPresent, configValid, wired,
    hookCommand, hookTargetExists, artifactPresent, artifactIntegrity,
    runtimeAvailable, selfTestPassed, selfTestDetail, verificationMode, state, evidence: ev,
    hookScriptFreshness, hookScriptChecks,
    dshRuleCounts, dshRepoRuleCount, dshPatchFreshness,
  };
}

/** 便于测试的浅探测 */
export async function probeShallow(agent: string, home?: string): Promise<RuntimeProbeResult> {
  return probeAgentRuntime(agent, { home, deep: false });
}

/** hook 文件型 Agent 的 id 列表（doctor / 测试用；新增一端只需改 HOOK_FILE_AGENTS 一处） */
export const HOOK_FILE_AGENT_IDS: string[] = Object.keys(HOOK_FILE_AGENTS);
