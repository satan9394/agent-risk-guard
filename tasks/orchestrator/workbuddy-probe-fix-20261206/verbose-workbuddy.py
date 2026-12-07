"""打印 `doctor --verbose` 里 workbuddy 那一段（到下一个 PASS/WARN/FAIL/SKIP 行为止）。

为什么要单独一条闸门：`doctor` 的汇总行（14 PASS / 0 WARN）**不蕴含**「workbuddy 段没有告警」——
告警是 `ev.push` 进 evidence 的文本，只在 `--verbose` 下打印。验收要的是那几行的原文。

用法：& D:\\Python\\Agents\\Scripts\\python.exe -X utf8 tasks\\orchestrator\\workbuddy-probe-fix-20261206\\verbose-workbuddy.py
"""

import subprocess
import sys

ROOT = r"E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard"
HEADS = ("PASS  ", "WARN  ", "FAIL  ", "SKIP  ", "Summary:")


def main() -> int:
    r = subprocess.run(
        ["node", "bin/riskguard.mjs", "doctor", "--verbose"], cwd=ROOT,
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900,
    )
    lines = ((r.stdout or "") + (r.stderr or "")).splitlines()
    block, keep = [], False
    for ln in lines:
        s = ln.strip()
        if s.startswith(("PASS  workbuddy", "WARN  workbuddy", "FAIL  workbuddy")):
            keep = True
            block.append(ln.rstrip())
            continue
        if keep and any(s.startswith(h) for h in HEADS):
            break
        if keep:
            block.append(ln.rstrip())
    print(f"doctor exit={r.returncode}; workbuddy 段 {len(block)} 行")
    for ln in block:
        print(ln)
    has_deleg = any("RG_ALLOW_DELETE" in ln for ln in block)
    print(f"含 RG_ALLOW_DELETE 的行：{'有' if has_deleg else '无'}")
    # 期望：正确接线下无该行。有则 exit 1，让闸门红。
    return 1 if has_deleg else 0


if __name__ == "__main__":
    sys.exit(main())
