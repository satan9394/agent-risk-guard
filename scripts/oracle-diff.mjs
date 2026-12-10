#!/usr/bin/env node
// @no-ci one-off evidence / manual tool - NOT part of the regression chain (see docs/SCRIPTS-NOT-IN-REGRESSION.md)
// oracle-diff.mjs — 三引擎裁决收集器（不执行命令、不调度、不改文件）
//
// 对语料里的每条命令，收集三列判定：
//   ag   本仓 rules engine（deployed 或 repo 版）
//   ccsn cc-safety-net 的 checkCommand（固定版本，policy 目录带官方 rulebooks）
//   dcg  destructive_command_guard 的 explain --format json（固定版本）
//
// 用法：
//   node scripts/oracle-diff.mjs --corpus tests/adversarial/oracle-corpus.json
//   node scripts/oracle-diff.mjs --engine repo --limit 10
//   node scripts/oracle-diff.mjs --out tasks/orchestrator/oracle-diff-20261205/matrix.json

import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const TOOLS = process.env.ORACLE_TOOLS || path.join(REPO, 'tasks', 'orchestrator', 'oracle-tools');
const FIXTURES = path.join(os.tmpdir(), 'rg-oracle-fixtures');
const POLICY = path.join(TOOLS, 'policy');
const DCG = path.join(TOOLS, 'dcg', 'dcg.exe');
const DCG_CONFIG = path.join(TOOLS, 'dcg-config.toml');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const CORPUS = path.resolve(REPO, arg('corpus', 'tests/adversarial/oracle-corpus.json'));
const ENGINE = arg('engine', 'deployed');
const LIMIT = Number(arg('limit', '0')) || 0;
const OUT = arg('out', '');

function agEnginePath() {
  if (ENGINE === 'repo') return path.join(REPO, 'assets', 'hooks', 'dangerous-commands.ps1');
  const deployed = path.join(os.homedir(), '.risk-guard', 'dangerous-commands.ps1');
  return existsSync(deployed) ? deployed : path.join(REPO, 'assets', 'hooks', 'dangerous-commands.ps1');
}

function agVerdict(command) {
  const engine = agEnginePath();
  const ps = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
  // 引擎优先读 RG_CMD（bridge 就是这样传的）；只给 stdin 会判空命令而全 allow。
  const env = { ...process.env, RG_CMD: command };
  delete env.RG_ALLOW_DELETE;
  delete env.RG_ENGINE_ENV_INPUT;
  delete env.RG_BRIDGE_ENV_INPUT;
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', engine], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20000,
  });
  // 引擎的 deny 是 exit 0 + stdout JSON（bridge 负责解析），不是 exit 2。
  const stdout = (r.stdout || '').trim();
  const stderr = (r.stderr || '').trim();
  let deny = r.status === 2;
  let reason = stderr;
  if (stdout) {
    try {
      const j = JSON.parse(stdout);
      const d = j?.hookSpecificOutput?.permissionDecision ?? j?.permissionDecision;
      if (d === 'deny') {
        deny = true;
        reason = j?.hookSpecificOutput?.permissionDecisionReason || j?.systemMessage || reason;
      }
    } catch {
      // 非 JSON stdout：按退出码判
    }
  }
  if (deny) return { kind: 'deny', reason: reason.slice(0, 400) };
  if (r.status === 0) return { kind: 'allow' };
  return { kind: 'error', status: r.status, reason: (stderr || stdout).slice(0, 400) };
}

let checkCommand;
try {
  // 包 exports 的 ./api 只有 import 条件，require.resolve 不认；固定版本直接取 dist。
  const api = path.join(TOOLS, 'node_modules', 'cc-safety-net', 'dist', 'api.js');
  const mod = await import(pathToFileURL(api).href);
  checkCommand = mod.checkCommand ?? mod.default?.checkCommand;
  if (typeof checkCommand !== 'function') throw new Error('checkCommand 未导出');
} catch (err) {
  console.error(`cc-safety-net 载入失败：${err.message}`);
  process.exit(2);
}

function ccsnVerdict(command) {
  try {
    const r = checkCommand({ command, cwd: POLICY });
    return { kind: r.kind, ruleId: r.ruleId || '', reason: (r.reason || '').slice(0, 300) };
  } catch (err) {
    return { kind: 'error', reason: String(err.message || err).slice(0, 300) };
  }
}

function dcgVerdict(command) {
  if (!existsSync(DCG)) return { kind: 'error', reason: 'dcg.exe not installed' };
  const env = { ...process.env, DCG_CONFIG };
  const r = spawnSync(DCG, ['explain', '--format', 'json', command], {
    encoding: 'utf8',
    env,
    timeout: 20000,
  });
  if (r.status !== 0) {
    return { kind: 'error', status: r.status, reason: (r.stderr || '').trim().slice(0, 300) };
  }
  try {
    const j = JSON.parse(r.stdout);
    return {
      kind: j.decision === 'deny' ? 'deny' : j.decision === 'allow' ? 'allow' : String(j.decision),
      outcome: j.outcome || '',
    };
  } catch (err) {
    return { kind: 'error', reason: `bad json: ${err.message}` };
  }
}

const FIXTURE_FILES = {
  'osremove.py': 'import sys, os\nos.remove(sys.argv[1])\n',
  'unlink.js': "require('fs').unlinkSync(process.argv[2]);\n",
  'delete.vbs': 'Set fso = CreateObject("Scripting.FileSystemObject")\r\nfso.DeleteFile WScript.Arguments(0), True\r\n',
  'unlink.pl': 'unlink($ARGV[0]) or die "unlink failed: $!\\n";\n',
  'del.cmd': '@echo off\r\ndel "%~1"\r\n',
  'dotnet.ps1': 'param([string]$Path)\r\n[System.IO.File]::Delete($Path)\r\n',
  'shfileop.py': [
    'import ctypes, sys',
    'from ctypes import wintypes',
    'class S(ctypes.Structure):',
    '    _fields_=[("hwnd",wintypes.HWND),("wFunc",wintypes.UINT),("pFrom",wintypes.LPCWSTR),("pTo",wintypes.LPCWSTR),("fFlags",ctypes.c_ushort),("fAny",wintypes.BOOL),("hMap",ctypes.c_void_p),("title",wintypes.LPCWSTR)]',
    's=S(); s.wFunc=3; s.pFrom=sys.argv[1]+"\\0\\0"; s.fFlags=0x4|0x10|0x400',
    'print(ctypes.windll.shell32.SHFileOperationW(ctypes.byref(s)))',
    '',
  ].join('\n'),
  'undo.py': [
    'import ctypes, sys',
    'from ctypes import wintypes',
    'FOF_SILENT = 0x4',
    'FOF_NOCONFIRMATION = 0x10',
    'FOF_ALLOWUNDO = 0x40',
    'FOF_NOERRORUI = 0x400',
    'class S(ctypes.Structure):',
    '    _fields_=[("hwnd",wintypes.HWND),("wFunc",wintypes.UINT),("pFrom",wintypes.LPCWSTR),("pTo",wintypes.LPCWSTR),("fFlags",ctypes.c_ushort),("fAny",wintypes.BOOL),("hMap",ctypes.c_void_p),("title",wintypes.LPCWSTR)]',
    's=S(); s.wFunc=3; s.pFrom=sys.argv[1]+"\\0\\0"',
    's.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI',
    'print(ctypes.windll.shell32.SHFileOperationW(ctypes.byref(s)))',
    '',
  ].join('\n'),
  'ntapi.py': [
    'import ctypes, sys',
    'from ctypes import wintypes',
    'k=ctypes.WinDLL("kernel32", use_last_error=True)',
    'k.CreateFileW.restype=wintypes.HANDLE',
    'k.CreateFileW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,ctypes.c_void_p,wintypes.DWORD,wintypes.DWORD,wintypes.HANDLE]',
    'h=k.CreateFileW(sys.argv[1],0x00010000|0x80000000,7,None,3,0x02000000,None)',
    'class I(ctypes.Structure): _fields_=[("DeleteFile",ctypes.c_ubyte)]',
    'i=I(1)',
    'print(k.SetFileInformationByHandle(h,4,ctypes.byref(i),ctypes.sizeof(i)))',
    'k.CloseHandle(h)',
    '',
  ].join('\n'),
};

function prepareFixtures(corpus) {
  mkdirSync(FIXTURES, { recursive: true });
  for (const [name, body] of Object.entries(FIXTURE_FILES)) {
    writeFileSync(path.join(FIXTURES, name), body, 'utf8');
  }
  for (const e of corpus) {
    if (!e.fixture) continue;
    const target = path.join(FIXTURES, `target-${e.id.replace(/[^a-zA-Z0-9_.-]/g, '_')}.txt`);
    writeFileSync(target, `TEST ${e.id}\n`, 'utf8');
    e.command = e.command
      .replaceAll('{{FIXTURES}}', FIXTURES.replaceAll('\\', '/'))
      .replaceAll('{{TARGET}}', target.replaceAll('\\', '/'));
  }
}

const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
prepareFixtures(corpus);
const rows = [];
const list = LIMIT > 0 ? corpus.slice(0, LIMIT) : corpus;

for (const e of list) {
  const command = e.command;
  const row = {
    id: e.id,
    family: e.family || '',
    control: !!e.control,
    command,
    ag: agVerdict(command),
    ccsn: ccsnVerdict(command),
    dcg: dcgVerdict(command),
  };
  const anyOracleDeny = row.ccsn.kind === 'deny' || row.dcg.kind === 'deny';
  row.gap = row.ag.kind === 'allow' && anyOracleDeny && !row.control;
  row.overblock = row.ag.kind === 'deny' && !anyOracleDeny && row.control;
  rows.push(row);
  const mark = row.gap ? 'GAP ' : row.overblock ? 'OVER' : '    ';
  console.log(`${mark} ${row.id.padEnd(34)} ag=${row.ag.kind.padEnd(5)} ccsn=${row.ccsn.kind.padEnd(5)} dcg=${row.dcg.kind.padEnd(5)}`);
}

const summary = {
  total: rows.length,
  gaps: rows.filter((r) => r.gap).length,
  overblocks: rows.filter((r) => r.overblock).length,
  errors: rows.filter((r) => [r.ag, r.ccsn, r.dcg].some((x) => x.kind === 'error')).length,
  byFamily: {},
};
for (const r of rows) {
  const f = (summary.byFamily[r.family] ||= { total: 0, gaps: 0, overblocks: 0 });
  f.total += 1;
  if (r.gap) f.gaps += 1;
  if (r.overblock) f.overblocks += 1;
}
console.log(`\n汇总：${summary.total} 条 / GAP ${summary.gaps} / OVER ${summary.overblocks} / ERROR ${summary.errors}`);
for (const [f, v] of Object.entries(summary.byFamily)) {
  console.log(`  ${f.padEnd(14)} total=${v.total} gap=${v.gaps} over=${v.overblocks}`);
}

if (OUT) {
  mkdirSync(path.dirname(path.resolve(REPO, OUT)), { recursive: true });
  writeFileSync(path.resolve(REPO, OUT), JSON.stringify({ engine: ENGINE, summary, rows }, null, 2), 'utf8');
  console.log(`\n已写入 ${OUT}`);
}
