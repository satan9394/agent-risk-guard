// MCP 工具门禁适配器：两种宿主协议（Claude / Cursor）× 三类判定（命令参数过引擎、破坏性工具名、
// 读不懂即拒）。驱动仓内这份适配器本身，改坏就红。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "..", "..");
const ADAPTER = join(REPO, "assets", "hooks", "mcp-riskguard-adapter.ps1");
const PS = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const WIN_ONLY = process.platform === "win32" ? false : "windows-only: 适配器需要 WindowsPowerShell 与 ps1 引擎";
const wtest = (name: string, fn: () => void) => test(name, { skip: WIN_ONLY }, fn);

function run(payload: unknown, protocol: "claude" | "cursor") {
  const r = spawnSync(PS, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ADAPTER, "-Protocol", protocol], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    encoding: "utf8",
    timeout: 60000,
  });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
}
const claudeDeny = (o: string) => /"permissionDecision"\s*:\s*"deny"/.test(o);
const cursorDeny = (o: string) => /"permission"\s*:\s*"deny"/.test(o);
const claude = (tool: string, input: unknown) => ({ hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, tool_use_id: "t" });
const cursor = (tool: string, input: string, server: string) => ({ cursor_version: "3.32.24", tool_name: tool, tool_input: input, mcp_server_name: server });

wtest("MCP 适配器存在", () => assert.ok(existsSync(ADAPTER)));

wtest("Claude：命令参数交给规则引擎（危险拒 / 安全放行）", () => {
  assert.equal(claudeDeny(run(claude("mcp__shell__run", { command: "rm -rf /tmp/x" }), "claude")), true);
  assert.equal(claudeDeny(run(claude("mcp__shell__run", { command: "git status --short" }), "claude")), false);
});

wtest("Claude：破坏性工具名直接拒（非命令参数）", () => {
  assert.equal(claudeDeny(run(claude("mcp__fs__delete_file", { path: "C:/tmp/a.txt" }), "claude")), true);
  assert.equal(claudeDeny(run(claude("mcp__exa__web_search", { query: "x" }), "claude")), false);
});

wtest("Claude：读不懂的载荷一律拒（fail-closed）", () => {
  assert.equal(claudeDeny(run("{not json", "claude")), true);
  assert.equal(claudeDeny(run({ hook_event_name: "PreToolUse", tool_input: {} }, "claude")), true);
  assert.equal(claudeDeny(run("   ", "claude")), true);
});

wtest("Cursor：tool_input 是 JSON 字符串时同样过引擎 / 按名拒", () => {
  assert.equal(cursorDeny(run(cursor("run_command", '{"command":"Remove-Item -Force C:/tmp/a.txt"}', "shell"), "cursor")), true);
  assert.equal(cursorDeny(run(cursor("delete_file", '{"path":"C:/tmp/a.txt"}', "fs"), "cursor")), true);
  assert.equal(cursorDeny(run(cursor("read_file", '{"path":"a.txt"}', "fs"), "cursor")), false);
});

wtest("Cursor：空载荷也拒（fail-closed），且形状是 Cursor 的 permission", () => {
  const out = run("   ", "cursor");
  assert.equal(cursorDeny(out), true);
  assert.match(out, /"permission"\s*:\s*"deny"/, "Cursor 协议必须用 permission 字段");
});
