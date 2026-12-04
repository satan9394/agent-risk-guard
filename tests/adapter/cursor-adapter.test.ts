// Cursor preToolUse 适配器：载荷契约与 fail-closed 行为的回归守卫。
// 驱动**仓内这份适配器本身**（不是它的副本），所以改坏适配器这里就红。
//
// 覆盖 2026-12-04 审计点名的两项：
//   ① 纯空白 body（`"   "`）曾经落到「无 tool_name → exit 0」＝放行（`ConvertFrom-Json` 对空白不抛异常）；
//   ② 适配器原来写死 `$PSHOME\powershell.exe`，被 pwsh 7 拉起时找不到引擎 → 每条命令都 deny（门焊死）。
// 另外钉住 Delete 工具、Shell 缺 command、正常命令放行、非 shell 工具跳过。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");
const ADAPTER = join(REPO, "assets", "hooks", "cursor-riskguard-adapter.ps1");

const WIN_ONLY = process.platform === "win32" ? false : "windows-only: 适配器依赖 WindowsPowerShell 与 %TEMP%";
const wtest = (name: string, fn: () => void) => test(name, { skip: WIN_ONLY }, fn);

const ps5 = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const HOST = existsSync(ps5) ? ps5 : "pwsh";

function run(payload, engine = HOST) {
  const r = spawnSync(engine, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ADAPTER], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    encoding: "utf8",
    timeout: 60000,
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  return { denied: /"permission"\s*:\s*"deny"/.test(out), out, status: r.status };
}

const shell = (command) => ({ tool_name: "Shell", tool_input: { command } });

wtest("blank body is denied (was fail-open)", () => {
  const r = run("   \n\t ");
  assert.equal(r.denied, true, `blank body must deny; got ${r.out}`);
});

wtest("payload without tool_name is denied", () => {
  assert.equal(run({}).denied, true);
});

wtest("Shell without command is denied", () => {
  assert.equal(run({ tool_name: "Shell", tool_input: {} }).denied, true);
  assert.equal(run(shell("   ")).denied, true);
});

wtest("Shell safe command is allowed", () => {
  const r = run(shell("git status --short"));
  assert.equal(r.denied, false, `safe command must allow; got ${r.out}`);
  // 2026-12-04：放行必须**显式**给 permission=allow —— 只有这样 failClosed 才能打开
  // （空输出在 failClosed:true 下会被当成钩子失败而拦截）。
  assert.match(r.out, /"permission"\s*:\s*"allow"/, `allow must be explicit; got ${r.out}`);
});

wtest("Shell dangerous command is denied", () => {
  assert.equal(run(shell("rm -rf /tmp/x")).denied, true);
});

wtest("Delete tool is denied (no recycle bin route)", () => {
  assert.equal(run({ tool_name: "Delete", tool_input: { file_path: "C:/tmp/a.txt" } }).denied, true);
});

wtest("non-shell tool without command is skipped", () => {
  assert.equal(run({ tool_name: "Read", tool_input: { path: "x" } }).denied, false);
});
