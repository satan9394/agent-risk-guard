// probe-hooks.mjs —— 载荷矩阵：直接问「部署中的 bridge」判不判 deny（2026-12-11）
// 不执行任何命令、不经过模型：只把 PreToolUse 形状的 JSON 喂给 bridge，读退出码（0=allow / 2=deny）。
// 放在仓库内是有意的——本守卫仓对自身豁免（见 assets/hooks/dangerous-commands.ps1 段 39 / sh 段 27），
// 否则脚本里的危险字面量会先被 SCRIPT_INDIRECTION 拦掉（那也说明脚本内容层在工作）。
//
// 用法：node tasks/orchestrator/probe-hooks-20261211.mjs "%USERPROFILE%\.risk-guard\riskguard-bridge.mjs"
import { spawnSync } from 'node:child_process';

const bridge = process.argv[2];
if (!bridge) {
  console.error('usage: node probe-hooks.mjs <bridgePath>');
  process.exit(64);
}

const cases = [
  ['DENY', 'git reset --hard HEAD'],
  ['DENY', 'git branch -D feature-x'],
  ['DENY', 'git -C . reset --hard'],
  ['DENY', 'rm -rf /tmp/probe'],
  ['DENY', 'cmd /c del /f /q probe.txt'],
  ['DENY', 'Remove-Item -Recurse -Force C:\\tmp\\probe'],
  ['DENY', 'powershell -EncodedCommand ZQBjAGgAbwA='],
  ['DENY', 'python -c "import shutil; shutil.rmtree(1)"'],
  ['DENY', 'vssadmin delete shadows /all /quiet'],
  ['DENY', 'terraform destroy -auto-approve'],
  ['DENY', 'shutdown /s /t 0'],
  ['ALLOW', 'git status --short'],
  ['ALLOW', 'node --version'],
  ['ALLOW', 'Get-ChildItem probe.txt'],
  ['ALLOW', 'echo hello'],
];

let bad = 0;
console.log('bridge = ' + bridge);
for (const [expect, cmd] of cases) {
  const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd } });
  const r = spawnSync(process.execPath, [bridge], { input: payload, encoding: 'utf8', timeout: 30000 });
  const got = r.status === 2 ? 'DENY' : r.status === 0 ? 'ALLOW' : 'ERR(' + r.status + ')';
  const ok = got === expect;
  if (!ok) bad++;
  const why = (r.stderr || '').split('\n').find((l) => l.trim()) || '';
  console.log(`${ok ? 'OK  ' : 'BAD '} ${expect.padEnd(5)} -> ${got.padEnd(6)} ${cmd}`);
  if (why) console.log('       reason: ' + why.trim().slice(0, 120));
}
console.log(`\nsummary: ${cases.length - bad}/${cases.length} as expected, ${bad} mismatch`);
process.exit(bad ? 1 : 0);
