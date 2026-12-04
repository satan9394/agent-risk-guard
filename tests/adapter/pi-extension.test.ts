import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// The Pi / omp extension is the only consumer of the bridge that runs inside a
// host process. These tests drive the shipped file itself (not a copy) through
// the same `pi.on("tool_call")` contract the hosts use, because the failure that
// slipped through on 2026-12-04 was in *how* the extension called the bridge,
// not in the bridge or the rules: it passed the command in RG_CMD, which the
// bridge has ignored since 2026-12-03 unless RG_BRIDGE_ENV_INPUT=1, so pi 1.8.0
// and omp 19.4.3 ran `git reset --hard` unguarded.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const extensionPath = join(root, "assets", "pi", "riskguard-extension.ts");
const bridgePath = join(root, "assets", "shared", "riskguard-bridge.mjs");
const enginePs1 = join(root, "assets", "hooks", "dangerous-commands.ps1");
const engineSh = join(root, "skills", "agent-risk-guard", "scripts", "dangerous-commands.sh");

// The bridge picks its engine by platform: RG_ENGINE_PS1 on Windows, RG_ENGINE_SH
// elsewhere. Setting only the Windows one makes the POSIX run fall back to a
// missing script, which the bridge turns into a deny — a safe command would then
// look blocked and this suite would fail on the ubuntu CI job.
const engineEnv: Record<string, string> = process.platform === "win32" ? { RG_ENGINE_PS1: enginePs1 } : { RG_ENGINE_SH: engineSh };
// RG_BRIDGE_PATH only applies together with RG_BRIDGE_ENV_INPUT=1, so an
// inherited environment cannot swap the guard for a script that always allows.
const bridgeEnv: Record<string, string> = { RG_BRIDGE_PATH: bridgePath, RG_BRIDGE_ENV_INPUT: "1", ...engineEnv };

type Handler = (event: unknown) => Promise<{ block?: boolean; reason?: string } | undefined>;

async function loadExtension(): Promise<Handler> {
  const mod = await import(pathToFileURL(extensionPath).href);
  let handler: Handler | undefined;
  (mod.default as (pi: unknown) => void)({
    on: (name: string, fn: Handler) => {
      if (name === "tool_call") handler = fn;
    },
  });
  assert.ok(handler, "extension must register a tool_call handler");
  return handler as Handler;
}

async function withBridge(env: Record<string, string>, fn: () => Promise<void>) {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("pi/omp extension blocks a dangerous command through the shared bridge", async () => {
  await withBridge(bridgeEnv, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git reset --hard HEAD" } });
    assert.equal(result?.block, true, "a dangerous command must come back as a block");
    assert.match(String(result?.reason), /HOOK|危险|RiskGuard/i);
  });
});

test("pi/omp extension lets a safe command through", async () => {
  await withBridge(bridgeEnv, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git status --short" } });
    assert.equal(result, undefined);
  });
});

test("pi/omp extension ignores non-shell tools", async () => {
  await withBridge(bridgeEnv, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "read", input: { command: "git reset --hard HEAD" } });
    assert.equal(result, undefined);
  });
});

test("pi/omp extension fails closed when the bridge is missing", async () => {
  const missing = { RG_BRIDGE_PATH: join(root, "assets", "shared", "no-such-bridge.mjs"), RG_BRIDGE_ENV_INPUT: "1" };
  await withBridge(missing, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git status --short" } });
    assert.equal(result?.block, true, "a broken guard must block, not allow");
    assert.match(String(result?.reason), /引擎异常|fail-closed/i);
  });
});

test("pi/omp extension does not let a leaked RG_CMD decide", async () => {
  // A dangerous command inherited from the parent environment must not turn a
  // safe call into a denial, and vice versa: the real tool input is what counts.
  await withBridge({ ...bridgeEnv, RG_CMD: "git reset --hard HEAD" }, async () => {
    const handler = await loadExtension();
    const safe = await handler({ toolName: "bash", input: { command: "git status --short" } });
    assert.equal(safe, undefined, "leaked RG_CMD must not block a safe command");
    const dangerous = await handler({ toolName: "bash", input: { command: "git reset --hard HEAD" } });
    assert.equal(dangerous?.block, true);
  });
});
