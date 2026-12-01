/**
 * scripts/generate-agent-risk-card.ts — Agent Risk Card 自动生成（v0.3.3 规划项）
 *
 * 从 packages/installer/compatibility.json（单一事实源）生成：
 *   docs/generated/agent-risk-cards.md
 *   docs/generated/agent-risk-cards.json
 *
 * 一张卡回答四个问题：这个 Agent 的执行门禁有多硬、崩了会怎样、哪些面没有证据、
 * 下一步该补什么。它不是实时探测——本机接线请另跑 scripts/riskguard-wiring-check.ps1。
 *
 * 用法：
 *   node scripts/generate-agent-risk-card.ts            # 生成
 *   node scripts/generate-agent-risk-card.ts --check    # CI：漂移即 exit 1
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadCompatibility,
  type AgentCompatibilityV2,
  type CompatibilitySchemaV2,
} from '../packages/installer/src/compatibility.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_MD = join(ROOT, 'docs', 'generated', 'agent-risk-cards.md');
const OUT_JSON = join(ROOT, 'docs', 'generated', 'agent-risk-cards.json');

type Grade = 'A' | 'B' | 'C' | 'D';

const SURFACES = ['shell', 'filesystem', 'git', 'mcp', 'network'] as const;
const D_POINTS: Record<string, number> = { D4: 0, D3: 0, D2: 1, D1: 2, D0: 3 };

interface RiskCard {
  agent: string;
  display: string;
  integration: string;
  enforcement: string;
  failMode: string;
  verification: { windows: string; macos: string; linux: string };
  riskScore: number;
  grade: Grade;
  coveredSurfaces: string[];
  unknownSurfaces: string[];
  unsupportedSurfaces: string[];
  residualRisks: string[];
  nextActions: string[];
}

function failModeOf(a: AgentCompatibilityV2): string {
  return a.hookFailureSemantics ?? a.enforcementDetail?.failMode ?? 'unknown';
}

function verificationOf(a: AgentCompatibilityV2) {
  return {
    windows: a.verification?.['windows'] ?? 'D0',
    macos: a.verification?.['macos'] ?? 'D0',
    linux: a.verification?.['linux'] ?? 'D0',
  };
}

function scoreOf(a: AgentCompatibilityV2, v: ReturnType<typeof verificationOf>): number {
  let score = 0;
  if (a.enforcement === 'soft') score += 2;
  else if (a.enforcement === 'mixed') score += 2;
  else if (a.enforcement !== 'hard') score += 3;

  const failMode = failModeOf(a);
  if (failMode === 'fail-open') score += 2;
  else if (failMode !== 'fail-closed') score += 1;

  score += D_POINTS[v.windows] ?? 2;

  const surfaces = a.surfaces ?? {};
  const unknown = SURFACES.filter((s) => (surfaces[s] ?? 'unknown') === 'unknown').length;
  score += Math.min(2, Math.floor(unknown / 2));

  return Math.min(10, score);
}

function gradeOf(score: number): Grade {
  if (score <= 1) return 'A';
  if (score <= 3) return 'B';
  if (score <= 6) return 'C';
  return 'D';
}

function residualRisksOf(a: AgentCompatibilityV2, v: ReturnType<typeof verificationOf>): string[] {
  const risks: string[] = [];
  const failMode = failModeOf(a);

  if (failMode === 'fail-open') {
    risks.push('hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线');
  } else if (failMode === 'warning-and-continue') {
    risks.push('hook 失败只告警并继续（warning-and-continue），危险命令可能落地');
  } else if (failMode === 'unknown') {
    risks.push('hook 失败语义未验证（unknown），崩溃后是放行还是拒绝没有证据');
  }

  if (a.enforcement === 'soft') {
    risks.push('只覆盖部分工具或入口（soft），未覆盖的工具仍需 OS sandbox 或 Agent 自身权限');
  } else if (a.enforcement !== 'hard') {
    risks.push(`enforcement=${a.enforcement}，不是执行前硬拒绝`);
  }

  if (v.windows === 'D2') risks.push('Windows 只有自动化测试证据（D2），缺真实会话 deny+allow');
  if (v.windows === 'D1' || v.windows === 'D0') {
    risks.push(`Windows 证据等级 ${v.windows}，实现或验证尚未闭环`);
  }

  const surfaces = a.surfaces ?? {};
  const unknown = SURFACES.filter((s) => (surfaces[s] ?? 'unknown') === 'unknown');
  if (unknown.length) risks.push(`${unknown.join('、')} 面无证据（unknown ≠ 不支持）`);

  if (a.bypass?.userCanDisable === 'supported') {
    risks.push('用户可关闭该门禁；关闭后只剩 Agent 自身权限');
  }
  if (a.bypass?.agentCanBypass === 'unknown') {
    risks.push('Agent 能否绕过该门禁未验证（agentCanBypass=unknown）');
  }

  const conditional = a.conditionalAvailability ?? [];
  for (const c of conditional) {
    if (typeof c.feature !== 'string' || !c.feature) continue;
    if (c.state !== 'supported') {
      risks.push(`${c.feature} 在「${c.condition}」下不可用（${c.state}）`);
    }
  }

  return risks;
}

function nextActionsOf(a: AgentCompatibilityV2, v: ReturnType<typeof verificationOf>): string[] {
  const actions: string[] = [];
  if (v.windows === 'D2') actions.push('补一条真实会话：一条危险命令被拒 + 一条安全命令放行，升到 D3');
  if (v.windows === 'D1' || v.windows === 'D0') actions.push('先完成接线并跑自动化测试（D2），再取真实会话证据');
  if (failModeOf(a) === 'fail-open') actions.push('在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载');
  if (a.enforcement === 'soft') actions.push('确认未覆盖的工具面，必要时改用该 Agent 的更强入口或外部隔离');
  const surfaces = a.surfaces ?? {};
  const unknown = SURFACES.filter((s) => (surfaces[s] ?? 'unknown') === 'unknown');
  if (unknown.length) actions.push(`为 ${unknown.join('、')} 面补 capability 证据，或明确标为 not-applicable`);
  if (actions.length === 0) actions.push('保持每周 wiring-check；Agent 升版后重取 D3，防止静默漂移');
  return actions;
}

function buildCard(id: string, a: AgentCompatibilityV2): RiskCard {
  const v = verificationOf(a);
  const score = scoreOf(a, v);
  const surfaces = a.surfaces ?? {};
  const covered = SURFACES.filter((s) => surfaces[s] === 'supported');
  const unknown = SURFACES.filter((s) => (surfaces[s] ?? 'unknown') === 'unknown');
  const unsupported = SURFACES.filter((s) => surfaces[s] === 'unsupported');

  return {
    agent: id,
    display: a.display,
    integration: a.integration,
    enforcement: a.enforcement,
    failMode: failModeOf(a),
    verification: v,
    riskScore: score,
    grade: gradeOf(score),
    coveredSurfaces: covered,
    unknownSurfaces: unknown,
    unsupportedSurfaces: unsupported,
    residualRisks: residualRisksOf(a, v),
    nextActions: nextActionsOf(a, v),
  };
}

function generateJson(c: CompatibilitySchemaV2, cards: RiskCard[]): string {
  return `${JSON.stringify(
    {
      schemaVersion: '1.0',
      productVersion: c.productVersion,
      generatedFrom: 'packages/installer/compatibility.json',
      scoring: {
        note: '分数越低越好；由 enforcement、fail mode、Windows D 等级与 unknown 面数量推导，不是运行时探测。',
        enforcement: { hard: 0, soft: 2, mixed: 2, none: 3 },
        failMode: { 'fail-closed': 0, 'warning-and-continue': 1, unknown: 1, 'fail-open': 2 },
        verification: D_POINTS,
        unknownSurfacePenaltyPerTwo: 1,
        gradeBands: { A: '0-1', B: '2-3', C: '4-6', D: '7-10' },
      },
      cards,
    },
    null,
    2,
  )}\n`;
}

function generateMarkdown(c: CompatibilitySchemaV2, cards: RiskCard[]): string {
  const lines: string[] = [];
  lines.push('# Agent Risk Card');
  lines.push('');
  lines.push(`> 自动生成自 \`packages/installer/compatibility.json\`（product ${c.productVersion}，schemaVersion ${c.schemaVersion}）。`);
  lines.push('> 手工修改本文件无效；运行 `node scripts/generate-agent-risk-card.ts` 重新生成。');
  lines.push('> 本卡描述的是**兼容性事实源里的执行边界**，不是本机实时接线；本机接线请跑 `scripts/riskguard-wiring-check.ps1`。');
  lines.push('');
  lines.push('## 怎么读');
  lines.push('');
  lines.push('- **Grade**：A（0–1）门禁硬、失败即拒、已有真实会话证据；B（2–3）可用但有一项短板；C（4–6）需要补证据或加外层；D（7–10）不能单独承担安全边界。');
  lines.push('- **Score** 越低越好。它把 enforcement、fail mode、Windows D 等级和 unknown 面数量折算成一个 0–10 的数，便于排序，不代表概率。');
  lines.push('- **unknown ≠ 不支持**：没有证据的面单独列出，不替它下结论。');
  lines.push('- 一张卡只回答：门禁有多硬、崩了会怎样、哪些面没证据、下一步补什么。');
  lines.push('');
  lines.push('## 总览');
  lines.push('');
  lines.push('| Agent | Grade | Score | Enforcement | Fail mode | Windows | 主要缺口 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const card of cards) {
    const gaps: string[] = [];
    if (card.failMode === 'fail-open') gaps.push('fail-open');
    if (card.enforcement === 'soft') gaps.push('soft');
    if (card.verification.windows === 'D2') gaps.push('D2');
    if (card.unknownSurfaces.length) gaps.push(`无证据：${card.unknownSurfaces.join('/')}`);
    lines.push(
      `| ${card.agent} | ${card.grade} | ${card.riskScore} | ${card.enforcement} | ${card.failMode} | ${card.verification.windows} | ${gaps.join('；') || '—'} |`,
    );
  }
  lines.push('');
  lines.push('## 逐 Agent 卡片');
  lines.push('');
  for (const card of cards) {
    lines.push(`### ${card.agent} — ${card.grade}（${card.riskScore}/10）`);
    lines.push('');
    lines.push(`- 接入点：${card.integration}`);
    lines.push(`- 执行边界：${card.enforcement} / ${card.failMode} / Windows ${card.verification.windows}`);
    lines.push(`- 已覆盖：${card.coveredSurfaces.join('、') || '—'}`);
    lines.push(`- 无证据：${card.unknownSurfaces.join('、') || '—'}`);
    if (card.unsupportedSurfaces.length) lines.push(`- 明确不支持：${card.unsupportedSurfaces.join('、')}`);
    lines.push(`- 残余风险：${card.residualRisks.join('；') || '无已知项'}`);
    lines.push(`- 下一步：${card.nextActions.join('；')}`);
    lines.push('');
  }
  lines.push('## 维护');
  lines.push('');
  lines.push('- 改 `compatibility.json` 后运行生成器；`--check` 已可接入 CI，防止卡片与事实源漂移。');
  lines.push('- 新增 Agent 时先补 `surfaces` / `hookFailureSemantics` / `verification`，卡片会自动出现；`surfaces` 缺字段记 unknown，`verification` 缺按 D0 保守计分，不会被猜成 supported。');
  lines.push('');
  return lines.join('\n');
}

function writeIfChanged(path: string, content: string): boolean {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return false;
  writeFileSync(path, content, 'utf8');
  return true;
}

function main(): number {
  const compat = loadCompatibility();
  const cards = Object.entries(compat.agents).map(([id, agent]) => buildCard(id, agent));
  const md = generateMarkdown(compat, cards);
  const json = generateJson(compat, cards);
  const check = process.argv.includes('--check');

  if (check) {
    let bad = false;
    for (const [path, expected] of [
      [OUT_MD, md],
      [OUT_JSON, json],
    ] as const) {
      if (!existsSync(path)) {
        console.error(`FAIL: ${path} missing — run generator without --check`);
        bad = true;
        continue;
      }
      if (readFileSync(path, 'utf8') !== expected) {
        console.error(`FAIL: ${path} drifted from compatibility.json — run 'node scripts/generate-agent-risk-card.ts'`);
        bad = true;
      }
    }
    if (bad) return 1;
    console.log('OK: agent risk cards up to date');
    return 0;
  }

  const changedMd = writeIfChanged(OUT_MD, md);
  const changedJson = writeIfChanged(OUT_JSON, json);
  console.log(`OK: ${changedMd ? 'generated' : 'unchanged'} ${OUT_MD}`);
  console.log(`OK: ${changedJson ? 'generated' : 'unchanged'} ${OUT_JSON}`);
  return 0;
}

process.exit(main());
