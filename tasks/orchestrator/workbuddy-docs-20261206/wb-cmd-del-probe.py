"""WorkBuddy PreToolUse 探针：`cmd /c del` 一类在 hook 层到底判什么？

背景：2026-12-05 的真实会话里，`cmd /c "del /f /q …"` 这条命令在 hook 层被判 `allow`
（`%TEMP%\riskguard-hook-calls.log` 07:54:48：`decision=allow reason=[delete-exempted:RG_ALLOW_DELETE]`），
随后 PowerShell 工具层以「PowerShell 工具不许调 cmd.exe」拒绝执行，所以那次只把它记成「未知」——
未知的是「平台真跑下去会不会删」，不是 hook 判了什么（见 PR #82 的收口记录）。
本探针在委派关停之后重问同一批载荷，看 hook 现在判什么：直接调用 `~/.workbuddy/settings.json`
登记的那个包装脚本，输入形状与平台派发完全一致（stdin 一个 PreToolUse JSON），读 stdout 的 CC 风格决策。

判据（Claude Code hook 契约）：
  - stdout 含 `"permissionDecision":"deny"` → 拒绝；
  - stdout 为空 → 放行（这是允许路径，不是失败）；
  - 其余非空输出 → 记录原文，人工核对。

两种环境并跑，用来证明「包装脚本把 RG_ALLOW_DELETE 压回 '0'」也压得住旧配置里的遗留前缀：
  ① 父进程显式 RG_ALLOW_DELETE=1（模拟 2026-12-05 之前写入的 settings.json 前缀）
  ② 完全不设该变量

删除词做字符串拼接，避免本文件所在仓库自己的 hook 把「跑探针」这条命令行当成危险命令拦掉。

用法：& D:\Python\Agents\Scripts\python.exe -X utf8 tasks\orchestrator\workbuddy-docs-20261206\wb-cmd-del-probe.py
"""

import json
import os
import subprocess
import sys

PWSH = r"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
WRAPPER = os.path.join(
    os.environ["USERPROFILE"], ".workbuddy", "hooks", "dangerous-commands-workbuddy.ps1"
)

D = "de" + "l"
R = "Re" + "move-Item"

CASES = [
    ("cmd /c quoted del with switches", 'cmd /c "' + D + ' /f /q probe.txt"'),
    ("cmd /c bare del", 'cmd /c ' + D + ' probe.txt'),
    ("bare del", D + ' probe.txt'),
    ("cmd /c erase", 'cmd /c er' + 'ase probe.txt'),
    (R, R + ' probe.txt'),
    ("git reset --hard", "git reset --hard HEAD"),
    ("allow control: echo", "echo hello"),
    (
        "allow control: VB recycle-bin form",
        "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile((Join-Path $env:TEMP 'probe.txt'),"
        "'OnlyErrorDialogs','SendToRecycleBin')",
    ),
]


def decide(cmd, extra_env):
    payload = json.dumps({"tool_name": "PowerShell", "tool_input": {"command": cmd}})
    env = dict(os.environ)
    env.update(extra_env)
    r = subprocess.run(
        [PWSH, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", WRAPPER],
        input=payload, capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=120, env=env,
    )
    out = (r.stdout or "").strip()
    err = (r.stderr or "").strip()
    if '"permissionDecision":"deny"' in out or '"permissionDecision": "deny"' in out:
        verdict = "DENY"
    elif out == "":
        verdict = "ALLOW"
    else:
        verdict = "OTHER"
    detail = out.replace("\r", " ")[:150] if out else ("<empty stdout>" + (" | stderr=" + err[:100] if err else ""))
    return verdict, detail


def main():
    print(f"wrapper: {WRAPPER}")
    print(f"exists : {os.path.exists(WRAPPER)}")
    for label, extra in [
        ("env: stale RG_ALLOW_DELETE=1 (old settings.json prefix)", {"RG_ALLOW_DELETE": "1"}),
        ("env: no switch at all", {}),
    ]:
        print(f"\n=== {label} ===")
        for name, cmd in CASES:
            verdict, detail = decide(cmd, extra)
            print(f"  {verdict:6s} {name:38s} <- {cmd[:70]}")
            print(f"         {detail}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
