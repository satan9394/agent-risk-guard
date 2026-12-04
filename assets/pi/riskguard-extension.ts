import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

// RiskGuard gate for Pi and omp (both expose the same pi.on("tool_call") API).
// Rules live in ~/.risk-guard/dangerous-commands.ps1 (or .sh); this file only
// ships the command to the shared bridge and turns a deny into a block.
//
// The command travels on stdin as a hook payload — the bridge's documented
// input — and never through RG_CMD. Since 2026-12-03 the bridge ignores RG_CMD
// unless RG_BRIDGE_ENV_INPUT=1 (a leaked parent environment must not decide),
// so an extension that drove it by env alone would allow everything. That is
// exactly what happened on 2026-12-04: pi 1.8.0 and omp 19.4.3 executed
// `git reset --hard` with no block (evidence: tasks/orchestrator/
// rg-evidence-20261204/pi.txt and omp.txt). RG_BRIDGE_PATH exists so tests can
// point the extension at this repository's bridge instead of the deployed one.
const BRIDGE_ENV = "RG_BRIDGE_PATH";
const SHELL_TOOL = /bash|shell|terminal|command|exec/i;

function bridgePath(): string {
  return process.env[BRIDGE_ENV] || join(homedir(), ".risk-guard", "riskguard-bridge.mjs");
}

function check(command: string): string | null {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.RG_CMD;
  const r = spawnSync(process.execPath, [bridgePath()], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
    env,
    encoding: "utf8",
    timeout: 20000,
    windowsHide: true,
  });
  if (r.status === 2) return (r.stderr || "blocked by RiskGuard").trim();
  if (r.status !== 0) {
    return `RiskGuard 规则引擎异常（exit=${r.status ?? "null"}），按 fail-closed 拒绝执行`;
  }
  return null;
}

export default function riskguard(pi: any) {
  pi.on("tool_call", async (event: any) => {
    const tool = String(event?.toolName ?? event?.tool ?? "");
    if (!SHELL_TOOL.test(tool)) return;
    const command = event?.input?.command ?? event?.input?.cmd ?? event?.input?.script;
    if (typeof command !== "string" || !command.trim()) return;
    const reason = check(command);
    if (reason) return { block: true, reason };
  });
}
