import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
// RG_BRIDGE_PATH only applies together with RG_BRIDGE_ENV_INPUT=1, so a single
// inherited variable cannot swap the guard for a script that always allows.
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

// A recording bridge: writes what it received (stdin payload, RG_CMD) and exits
// with the code the case asks for. Running every layer through the real engine
// would spawn PowerShell several times per case and make the adapter directory
// time out when CI runs the files in parallel; the engine itself is covered by
// tests/adapter/riskguard-bridge.test.ts.
function stubBridge(dir: string, exitCode: number): { bridge: string; record: string } {
  const bridge = join(dir, `stub-bridge-${exitCode}.mjs`);
  const record = join(dir, `record-${exitCode}.json`);
  writeFileSync(
    bridge,
    [
      'import { writeFileSync } from "node:fs";',
      'let input = "";',
      'process.stdin.setEncoding("utf8");',
      "for await (const chunk of process.stdin) input += chunk;",
      `writeFileSync(${JSON.stringify(record)}, JSON.stringify({ input, rgCmd: process.env.RG_CMD ?? null }));`,
      exitCode === 2 ? 'process.stderr.write("stub deny");' : "",
      `process.exit(${exitCode});`,
    ].join("\n"),
    "utf8",
  );
  return { bridge, record };
}

test("pi/omp extension blocks a dangerous command through the real bridge and engine", async () => {
  await withBridge(bridgeEnv, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git reset --hard HEAD" } });
    assert.equal(result?.block, true, "a dangerous command must come back as a block");
    // Reject the fail-closed path explicitly: it also returns a block, and a
    // loose /RiskGuard/ would then go green on an engine timeout and hide a
    // regression. The rule wording differs by engine (the ps1 engine writes the
    // Chinese reason to stderr; the sh engine's deny JSON carries it in
    // systemMessage, so the bridge surfaces a generic "blocked by RiskGuard").
    assert.doesNotMatch(String(result?.reason), /引擎异常|fail-closed/);
    assert.match(String(result?.reason), /不可逆操作|丢弃更改|RiskGuard/i);
  });
});

test("pi/omp extension sends the command as a stdin payload, never in RG_CMD", async () => {
  // This is the contract the 2026-12-04 regression broke. A leaked RG_CMD is
  // present on purpose: the extension must drop it and let the payload decide.
  const dir = mkdtempSync(join(tmpdir(), "rg-pi-ext-"));
  const { bridge, record } = stubBridge(dir, 0);
  await withBridge({ RG_BRIDGE_PATH: bridge, RG_BRIDGE_ENV_INPUT: "1", RG_CMD: "git status --short" }, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git reset --hard HEAD" } });
    assert.equal(result, undefined, "a stub that allows must come back as no block");
    const seen = JSON.parse(readFileSync(record, "utf8"));
    assert.equal(seen.rgCmd, null, "the command must not travel in RG_CMD");
    assert.equal(JSON.parse(seen.input).tool_input.command, "git reset --hard HEAD");
  });
});

test("pi/omp extension turns a stub deny into a block", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rg-pi-ext-"));
  const { bridge } = stubBridge(dir, 2);
  await withBridge({ RG_BRIDGE_PATH: bridge, RG_BRIDGE_ENV_INPUT: "1" }, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "bash", input: { command: "git status --short" } });
    assert.equal(result?.block, true);
    assert.match(String(result?.reason), /stub deny/);
  });
});

test("pi/omp extension ignores non-shell tools", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rg-pi-ext-"));
  const { bridge, record } = stubBridge(dir, 0);
  await withBridge({ RG_BRIDGE_PATH: bridge, RG_BRIDGE_ENV_INPUT: "1" }, async () => {
    const handler = await loadExtension();
    const result = await handler({ toolName: "read", input: { command: "git reset --hard HEAD" } });
    assert.equal(result, undefined);
    assert.throws(() => readFileSync(record, "utf8"), "a non-shell tool must not reach the bridge at all");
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
