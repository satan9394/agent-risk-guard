/**
 * check-agent-coverage.ts — 本机「装了但没登记」的 Agent 覆盖检查（2026-12-04）
 *
 * 为什么需要：门禁只对**已登记**的 Agent 接线。新装一个 Agent（或换了命令名）不会自动进
 * `compatibility.json`，也就没人给它接 hook —— 这是「漏网」的结构性来源之一。
 *
 * 判据：把「本机是否存在」与「compatibility.json 里是否登记」对照。
 *   · 存在且已登记 → 正常
 *   · 登记了但本机没找到 → missing（卸载了，或探测表没覆盖到该落点）
 *   · 探测表之外、看起来像 Agent 的目录 → 打印出来供人工判断（不自动判定为缺口，避免噪声）
 *
 * 只读，不联网，不执行任何 Agent。新增一个 Agent 时往 PROBES 里加一行即可。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME = homedir();
const LOCAL = process.env.LOCALAPPDATA ?? join(HOME, "AppData", "Local");
const ROAMING = process.env.APPDATA ?? join(HOME, "AppData", "Roaming");

/** compatibility.json 的 agent 键 → 本机可探测的落点（配置目录 / 安装目录） */
const PROBES: Record<string, string[]> = {
  "claude-code": [join(HOME, ".claude")],
  opencode: [join(HOME, ".config", "opencode")],
  codex: [join(HOME, ".codex")],
  dsh: [join(HOME, ".dsh")],
  cursor: [join(HOME, ".cursor"), "E:\\APP\\Technology\\cursor"],
  windsurf: [join(HOME, ".windsurf"), join(LOCAL, "Programs", "Windsurf"), join(ROAMING, "devin"), join(LOCAL, "devin")],
  copilot: [join(HOME, ".copilot")],
  agy: [join(HOME, ".gemini")],
  workbuddy: [join(HOME, ".workbuddy"), "E:\\APP\\Technology\\Workbuddy"],
  grok: [join(HOME, ".grok")],
  devin: [join(HOME, ".devin"), join(ROAMING, "devin")],
  pi: [join(HOME, ".pi")],
  omp: [join(HOME, ".omp")],
  "kimi-code": [join(HOME, ".kimi-code")],
  "minimax-code": [join(HOME, ".minimax")],
};

/** 已知但**故意不登记**的（云端平台 / 无 pre-execution 层），见 references/agent-matrix.md */
const KNOWN_UNREGISTERED: Array<[string, string]> = [
  ["orca", "多 Agent 工作台，自身不调工具（2026-11-29 登记）"],
  ["multica", "云端 Agent 平台，无本地 pre-execution 层"],
  ["cline", "VS Code 扩展，gate 走宿主权限而非 hook"],
  ["continue", "同上"],
];

/** 名字像 Agent、但实际不是「会执行本地命令的 Agent」的目录（2026-12-04 逐个看过） */
const NOT_AN_AGENT = new Map<string, string>([
  [join(HOME, ".config", "cagent"), "只有首次运行标记与 user-uuid，无 CLI"],
  [join(HOME, ".config", "data-agent-kit"), "Google Cloud workspace-mcp 的配置（BigQuery/GCS），不是 Agent"],
]);

const cfgPath = join(import.meta.dirname, "..", "packages", "installer", "compatibility.json");
const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as { agents?: Record<string, unknown> };
const registered = Object.keys(cfg.agents ?? {});

const present = (paths: string[]): string | null => paths.find((p) => existsSync(p)) ?? null;

let missing = 0;
console.log("agent".padEnd(14), "登记", "本机落点");
for (const id of registered) {
  const hit = present(PROBES[id] ?? []);
  if (!hit) {
    missing++;
    console.log(id.padEnd(14), "已登记".padEnd(6), "(未找到落点)");
  } else {
    console.log(id.padEnd(14), "已登记".padEnd(6), hit);
  }
}

for (const [name, why] of KNOWN_UNREGISTERED) {
  if (existsSync(join(HOME, "." + name)) || existsSync(join(LOCAL, "Programs", name))) {
    console.log(name.padEnd(14), "不登记".padEnd(6), why);
  }
}

const suspicious: string[] = [];
const AGENTISH = /agent|claude|gpt|copilot|cursor|kimi|qwen|gemini|grok|devin|cline|continue|aider|\bamp\b|opencode|trae|zed|codebuddy|windsurf/i;
for (const root of [join(LOCAL, "Programs"), join(HOME, ".config")]) {
  if (!existsSync(root)) continue;
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const n = e.name;
    if (!AGENTISH.test(n)) continue;
    if (registered.some((id) => n.toLowerCase().includes(id.split("-")[0]))) continue;
    if (KNOWN_UNREGISTERED.some(([k]) => n.toLowerCase().includes(k))) continue;
    if (NOT_AN_AGENT.has(join(root, n))) continue;
    suspicious.push(join(root, n));
  }
}
if (suspicious.length) {
  console.log("\n探测表之外、名字像 Agent 的目录（人工判断是否需要接线）：");
  for (const s of suspicious) console.log("  -", s);
}

console.log(`\n登记 ${registered.length} 个；未找到落点 ${missing} 个；可疑未登记 ${suspicious.length} 个`);
// 2026-12-10：此前无条件 `exit 0` —— 一个「永远绿」的检查等于没有检查，且它自 2026-12-04 起
// **不在任何执行入口**（不在 CI、也不在 test-all）。现在「可疑未登记」非 0 即 exit 1，
// 由 `test-all.ps1` 兜住（本地机器才装了 Agent，CI runner 上 HOME/LOCAL 里没有这些目录，恒 0）。
process.exit(suspicious.length > 0 ? 1 : 0);
