#!/usr/bin/env node
// RiskGuard bridge: agent hook payload -> shared rules engine -> block decision.
// Rules live only in assets/hooks/dangerous-commands.ps1 (Windows) or
// skills/agent-risk-guard/scripts/dangerous-commands.sh (POSIX). This file
// only translates payloads and exit codes; it never embeds a rule.
//
// Exit 0 = allow, 2 = deny (reason on stderr). There is deliberately no third
// "failure" code: every consumer of this bridge (Kimi, MiniMax, Pi, omp) either
// treats non-zero as a block or treats *everything except* 2 as fail-open, so a
// separate failure code would silently allow whatever it was meant to signal.
// Undecidable states therefore map to deny — see "UNDECIDABLE => DENY" below.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
// 引擎路径是「可被环境改掉」的门禁输入，与 RG_CMD 同一类，但用独立开关：
//   - RG_ENGINE_ENV_INPUT=1 才采纳 RG_ENGINE_PS1 / RG_ENGINE_SH（测试与自建部署用）；
//   - RG_BRIDGE_ENV_INPUT=1 才采纳 RG_CMD（沿用 2026-12-03 的契约）。
// 两个开关分开，测试才能「用仓库内引擎」同时「让泄漏的 RG_CMD 不生效」（2026-12-04 评审 B3）。
const engineOverride = process.env.RG_ENGINE_ENV_INPUT === "1";
const ENGINE_PS1 = (engineOverride && process.env.RG_ENGINE_PS1) || join(HERE, "dangerous-commands.ps1");
const ENGINE_SH = (engineOverride && process.env.RG_ENGINE_SH) || join(HERE, "dangerous-commands.sh");
const LOG = join(tmpdir(), "riskguard-bridge.log");

// Tools whose `command` field is NOT a shell command (they name an action).
// Anything else that carries a string command is treated as an executor:
// same judgement as the dsh plugin's `arguments.command` rule (2026-11-12),
// so a renamed or newly added executor cannot slip past by changing its name.
const NON_EXECUTOR_TOOLS = new Set([
  "read", "readfile", "read_file", "write", "writefile", "write_file", "edit", "multiedit",
  "edit_file", "multiedit_file", "notebookedit", "notebookread", "glob", "grep", "ls", "find",
  "list", "view", "webfetch", "websearch", "fetch", "search", "todo", "todowrite", "think",
  "plan", "ask", "task", "agent", "skill", "screenshot", "browser", "memory",
  "str_replace_editor",
]);

// Field names that carry a command across the agent payload dialects we have seen.
const COMMAND_FIELDS = ["command", "cmd", "script", "commandLine", "command_line"];

function log(line) {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`, "utf8");
  } catch {}
}

function readStdin(idleMs = 1500) {
  return new Promise((resolve) => {
    let buf = "";
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(buf);
    };
    const timer = setTimeout(finish, idleMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
      clearTimeout(timer);
      setTimeout(finish, 120);
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
  });
}

// UNDECIDABLE => DENY. Every "we could not decide" path goes through here.
function deny(reason) {
  log(`deny(undecidable) ${reason}`);
  process.stderr.write(reason.endsWith("\n") ? reason : `${reason}\n`);
  process.exit(2);
}

function commandOf(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "";
  const tool = String(payload.tool_name ?? payload.toolName ?? payload.tool ?? "").trim();
  const input = payload.tool_input ?? payload.input ?? payload.arguments ?? {};
  if (!input || typeof input !== "object") return "";
  const cmd = COMMAND_FIELDS.map((k) => input[k]).find((v) => typeof v === "string" && v.trim() !== "");
  if (!cmd) return "";
  if (tool && NON_EXECUTOR_TOOLS.has(tool.toLowerCase())) return "";
  return cmd;
}

function runEngine(cmd) {
  const env = { ...process.env, RG_CMD: cmd };
  // 2026-12-04 审计：这四个变量原先无条件透传给引擎，任一泄漏就能关掉门禁
  // （RG_ALLOW_DELETE=1 让删除类放行、RG_ENGINE_* 换掉引擎）。它们与 RG_CMD 同规则：
  // 只有显式 RG_BRIDGE_ENV_INPUT=1 时才生效。
  if (process.env.RG_BRIDGE_ENV_INPUT !== "1") {
    delete env.RG_ALLOW_DELETE;
    delete env.RG_ENGINE_PS1;
    delete env.RG_ENGINE_SH;
  }
  const psCandidates = [
    "powershell.exe",
    join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell"),
  ];
  const powershell = process.platform === "win32" ? psCandidates.find((p) => p === "powershell.exe" || existsSync(p)) : "";
  const args =
    process.platform === "win32"
      ? ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ENGINE_PS1]
      : [ENGINE_SH];
  const bin = process.platform === "win32" ? powershell : "bash";
  if (process.platform === "win32" && !bin) {
    log("no powershell executable found");
    return { error: new Error("powershell not found"), status: null };
  }
  if (process.platform !== "win32" && !existsSync(ENGINE_SH)) {
    log(`engine missing: ${ENGINE_SH}`);
    return { error: new Error(`engine missing: ${ENGINE_SH}`), status: null };
  }
  // Both engines read the Claude-shaped payload from stdin; spawnSync closes
  // the pipe, so engines that wait for EOF can never hang here.
  const input = JSON.stringify({ tool_name: "Bash", tool_input: { command: cmd } });
  return spawnSync(bin, args, {
    input,
    env,
    encoding: "utf8",
    // 2026-12-04 审计：宿主的 hook 预算是 10s（kimi/mcode 的 config 都写 10），
    // 超时留 15s 会让「桥的 deny」在宿主侧根本来不及送出，等于官方 fail-open 生效。
    // 压到 8s：引擎正常 1–5s，重负载下宁可 deny（fail-closed）也不让宿主先超时。
    timeout: 8000,
    windowsHide: true,
  });
}

function decision(out, status) {
  if (status === 2) return { deny: true, reason: out.stderr.trim() || "blocked by RiskGuard" };
  const text = `${out.stdout ?? ""}`.trim();
  if (!text) return { deny: false };
  try {
    const j = JSON.parse(text);
    const d = j?.hookSpecificOutput?.permissionDecision ?? j?.permissionDecision;
    if (d === "deny") {
      return { deny: true, reason: j?.hookSpecificOutput?.permissionDecisionReason ?? j?.permissionDecisionReason ?? "blocked by RiskGuard" };
    }
  } catch {
    // A non-empty, unparseable stdout is not an allow: it means the engine did
    // not produce a judgement we can read.
    return { deny: true, reason: "RiskGuard: rules engine output was not parseable; refusing to run unguarded" };
  }
  return { deny: false };
}

// RG_CMD exists for harnesses that drive the bridge directly (tests, probes).
// It must never beat the real payload just because a parent process leaked it:
// that turns a dirty environment into a wrong decision (2026-12-03 finding).
const envCmdAllowed = process.env.RG_BRIDGE_ENV_INPUT === "1";
const envCmd = envCmdAllowed ? process.env.RG_CMD : undefined;
let payloadText = "";
let payload = null;
let cmd = typeof envCmd === "string" && envCmd.trim() !== "" ? envCmd : "";

if (!cmd) {
  payloadText = await readStdin();
  if (payloadText.trim()) {
    try {
      payload = JSON.parse(payloadText);
    } catch {
      deny("RiskGuard: hook payload was not valid JSON; refusing to run unguarded.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      deny("RiskGuard: hook payload is not a JSON object; refusing to run unguarded.");
    }
  }
  cmd = commandOf(payload);
}

if (!cmd) {
  const tool = payload?.tool_name ?? payload?.toolName ?? "?";
  log(`allow(no-command) tool=${tool}`);
  process.exit(0);
}

const out = runEngine(cmd);
if (out.error || out.status === null) {
  deny(`RiskGuard: rules engine failed (${out.error?.message ?? "no exit status"}); refusing to run unguarded.`);
}
if (out.status !== 0 && out.status !== 2) {
  deny(`RiskGuard: rules engine exited ${out.status} without a decision; refusing to run unguarded.`);
}
const verdict = decision(out, out.status);
if (verdict.deny) {
  log(`deny(reason=${JSON.stringify(verdict.reason.slice(0, 200))})`);
  process.stderr.write(verdict.reason + "\n");
  process.exit(2);
}
process.exit(0);
