import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The bridge is the only new code path between an agent hook and the shared
// rules engine. These tests pin its translation contract:
//   deny -> exit 2 (reason on stderr), allow -> exit 0,
//   *undecidable* (bad payload, engine crash, engine missing, timeout,
//   unreadable engine output) -> exit 2 as well.
// There is no separate "bridge failure" code on purpose: every consumer is
// either fail-open on non-2 codes (Kimi / MiniMax) or blocks on non-zero
// (Pi / omp), so a third code would mean "silently allow" for half of them.
// 2026-12-03: this contract replaced the old "exit 1 on failure" wording.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const bridge = join(root, "assets", "shared", "riskguard-bridge.mjs");
const enginePs1 = join(root, "assets", "hooks", "dangerous-commands.ps1");
const engineSh = join(root, "skills", "agent-risk-guard", "scripts", "dangerous-commands.sh");

function run(payload: unknown, extraEnv: Record<string, string> = {}) {
  return spawnSync(process.execPath, [bridge], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    // 用仓库内引擎需要显式开关（2026-12-04：引擎路径不再无条件被环境改写）；RG_CMD 的开关是另一个。
    env: { ...process.env, RG_ENGINE_ENV_INPUT: "1", RG_ENGINE_PS1: enginePs1, RG_ENGINE_SH: engineSh, ...extraEnv },
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
  });
}

test("bridge denies git reset --hard with exit 2 and a reason", () => {
  const r = run({ tool_name: "bash", tool_input: { command: "git reset --hard HEAD" } });
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
  assert.match(r.stderr, /HOOK|危险|deny|RiskGuard/i);
});

test("bridge denies git global-option forms (git -C / --git-dir) that bypass the plain rules", () => {
  for (const command of [
    'git -C "C:/repo" reset --hard HEAD',
    "git -C /tmp/repo clean -fdx",
    "git --git-dir=C:/repo/.git reset --hard",
  ]) {
    const r = run({ tool_name: "bash", tool_input: { command } });
    assert.equal(r.status, 2, `${command} should be denied; stderr=${r.stderr}`);
  }
});

test("bridge denies Remove-Item (permanent delete) with exit 2", () => {
  const r = run({ tool_name: "bash", tool_input: { command: "Remove-Item -Force -Recurse C:\\tmp\\x" } });
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

test("bridge allows a safe shell command", () => {
  const r = run({ tool_name: "bash", tool_input: { command: "git status --short" } });
  assert.equal(r.status, 0, `stderr=${r.stderr}`);
});

test("bridge ignores tools that are not shell commands", () => {
  const r = run({ tool_name: "read", tool_input: { file_path: "README.md" } });
  assert.equal(r.status, 0);
});

test("bridge fails closed on a malformed payload", () => {
  const r = run("{not-json");
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

test("bridge fails closed when the payload is not a JSON object", () => {
  for (const raw of ["[]", "42", '"x"', "null"]) {
    const r = run(raw);
    assert.equal(r.status, 2, `payload=${raw} stderr=${r.stderr}`);
  }
});

test("bridge accepts the Pi/omp event shape (toolName/input)", () => {
  const r = run({ toolName: "bash", input: { command: "git reset --hard HEAD" } });
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

// --- 2026-12-03 P0 regression: undecidable engine states must deny ---------

test("bridge fails closed when the rules engine exists but cannot run", () => {
  // 平台分流：桥在 Windows 用 RG_ENGINE_PS1，在 POSIX 用 RG_ENGINE_SH。
  // 只设 PS1 的写法在 ubuntu CI 上会退回**健康**的 sh 引擎，测出的是"放行"。
  const broken = process.platform === 'win32'
    ? join(root, 'tests', 'adapter', 'riskguard-bridge.test.ts')
    : join(root, 'docs', 'README.md');
  const env = process.platform === 'win32' ? { RG_ENGINE_PS1: broken } : { RG_ENGINE_SH: broken };
  const r = run({ tool_name: 'Bash', tool_input: { command: 'git status --short' } }, env);
  assert.equal(r.status, 2, `engine crash should deny; stderr=${r.stderr}`);
});

test("bridge fails closed when the rules engine script is missing", () => {
  const missing = join(root, 'tasks', '.tmp', 'bridge-test', 'no-such-engine');
  const env = process.platform === 'win32' ? { RG_ENGINE_PS1: `${missing}.ps1` } : { RG_ENGINE_SH: `${missing}.sh` };
  const r = run({ tool_name: 'Bash', tool_input: { command: 'git status --short' } }, env);
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

test("bridge treats an unknown tool that carries a command as an executor", () => {
  const r = run({ tool_name: "Run", tool_input: { command: "git reset --hard HEAD" } });
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

test("bridge reads command_line as well as command", () => {
  const r = run({ tool_name: "Bash", tool_input: { command_line: "git reset --hard HEAD" } });
  assert.equal(r.status, 2, `stderr=${r.stderr}`);
});

test("bridge ignores RG_ENGINE_PS1 unless RG_ENGINE_ENV_INPUT=1", () => {
  // 引擎路径按平台选：Windows 用 RG_ENGINE_PS1 + .ps1，POSIX 用 RG_ENGINE_SH + 可执行 sh 桩
  // （否则在 ubuntu CI 上桩根本不生效，测试会假失败）。
  const win = process.platform === "win32";
  const stub = join(tmpdir(), `rg-stub-engine-${process.pid}${win ? ".ps1" : ".sh"}`);
  // POSIX 桩必须先读完 stdin 再退出，否则父进程写 payload 会撞 EPIPE（ubuntu CI 实测）。
  writeFileSync(stub, win ? "exit 0\n" : "#!/bin/sh\ncat >/dev/null\nexit 0\n", "utf8");
  if (!win) chmodSync(stub, 0o755);
  const engineVar = win ? { RG_ENGINE_PS1: stub } : { RG_ENGINE_SH: stub };
  // 不设开关：桩必须被忽略，危险命令照常 deny
  const leaked = run({ tool_name: "Bash", tool_input: { command: "git reset --hard HEAD" } }, { ...engineVar, RG_ENGINE_ENV_INPUT: "" });
  assert.equal(leaked.status, 2, `stub engine must not decide without the switch; stderr=${leaked.stderr}`);
  // 设开关：桩生效（exit 0 = allow），证明开关确实管用
  const optedIn = run({ tool_name: "Bash", tool_input: { command: "git reset --hard HEAD" } }, { ...engineVar, RG_ENGINE_ENV_INPUT: "1" });
  assert.equal(optedIn.status, 0, `switch must hand the engine path over; stderr=${optedIn.stderr}`);
});

test("bridge ignores RG_CMD unless RG_BRIDGE_ENV_INPUT=1", () => {
  const safe = run({ tool_name: "Bash", tool_input: { command: "git status --short" } }, { RG_CMD: "git reset --hard HEAD" });
  assert.equal(safe.status, 0, `leaked RG_CMD must not decide; stderr=${safe.stderr}`);
  const dangerous = run({ tool_name: "Bash", tool_input: { command: "git reset --hard HEAD" } }, { RG_CMD: "git status --short" });
  assert.equal(dangerous.status, 2, `stdin must win; stderr=${dangerous.stderr}`);
  const optedIn = run({ tool_name: "Bash", tool_input: { command: "git status --short" } }, {
    RG_CMD: "git reset --hard HEAD",
    RG_BRIDGE_ENV_INPUT: "1",
  });
  assert.equal(optedIn.status, 2, `opt-in must restore the old behaviour; stderr=${optedIn.stderr}`);
});
