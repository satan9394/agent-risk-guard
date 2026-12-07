"""打印 `doctor --verbose` 里 workbuddy 那一段，并断言其中没有委派告警。

为什么要单独一条闸门：`doctor` 的汇总行（14 PASS / 0 WARN）**不蕴含**「workbuddy 段没有告警」——
告警是 `ev.push` 进 evidence 的文本，只在 `--verbose` 下打印。验收要的是那几行的原文。

三条判据缺一不可（`--selftest` 会逐条演练，防止闸门在段为空时静默变绿）：
  ① doctor 退出码为 0 —— 否则输出不可信；
  ② workbuddy 段**存在且非空** —— 段被改名 / agent 掉出 order / 输出格式变了都会让段为空，
     「没有告警」与「看不到」必须区分开；
  ③ 段内没有一行提到 `RG_ALLOW_DELETE`。

用法：
  & D:\\Python\\Agents\\Scripts\\python.exe -X utf8 tasks\\orchestrator\\workbuddy-probe-fix-20261206\\verbose-workbuddy.py
  & D:\\Python\\Agents\\Scripts\\python.exe -X utf8 ...\\verbose-workbuddy.py --selftest
"""

import subprocess
import sys

ROOT = r"E:\DeepSeek_Harness\workspace\2026\08\21\agent-risk-guard"
HEADS = ("PASS  ", "WARN  ", "FAIL  ", "SKIP  ", "Summary:")


def extract(lines):
    """从 doctor --verbose 输出里取 workbuddy 段（到下一个 PASS/WARN/FAIL/SKIP/Summary 行为止）"""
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
    return block


def evaluate(rc, lines):
    """返回 (exit_code, 说明, 段落)。三个判据依次检查，任一不满足即红。"""
    block = extract(lines)
    if rc != 0:
        return 1, f"FAIL: doctor 非零退出（{rc}），输出不可信", block
    if not block:
        return 1, "FAIL: 没找到 workbuddy 段（不能把「段为空」当成「无告警」）", block
    hits = [ln for ln in block if "RG_ALLOW_DELETE" in ln]
    if hits:
        return 1, f"FAIL: workbuddy 段出现委派告警 {len(hits)} 行", block
    return 0, "OK: workbuddy 段存在且 0 行提到 RG_ALLOW_DELETE", block


def selftest():
    good = [
        "PASS  workbuddy      PreToolUse hook + delete/irreversible self-test",
        "       runtime verification: dynamic",
        "        → self-test PASS (workbuddy, delegation disabled: deletion=deny)",
        "PASS  cursor         hook 适配器 + runtime self-test",
    ]
    bad_warn = [
        "PASS  workbuddy      PreToolUse hook",
        "        → WARNING: RG_ALLOW_DELETE=1 is back (hook command or wrapper)",
        "PASS  cursor         x",
    ]
    cases = [
        ("正常（段存在、无委派行）", 0, good, 0),
        ("段为空", 0, ["PASS  cursor  x"], 1),
        ("doctor 非零退出", 1, good, 1),
        ("段内有委派告警", 0, bad_warn, 1),
    ]
    ok = True
    for name, rc, lines, expect in cases:
        got, msg, _ = evaluate(rc, lines)
        good_case = got == expect
        ok = ok and good_case
        print(f"{'PASS' if good_case else 'FAIL'}  [expect {expect}] got {got}  <- {name}  ({msg})")
    return 0 if ok else 1


def main(argv):
    if "--selftest" in argv:
        return selftest()
    r = subprocess.run(
        ["node", "bin/riskguard.mjs", "doctor", "--verbose"], cwd=ROOT,
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900,
    )
    code, msg, block = evaluate(r.returncode, ((r.stdout or "") + (r.stderr or "")).splitlines())
    print(f"doctor exit={r.returncode}; workbuddy 段 {len(block)} 行")
    for ln in block:
        print(ln)
    print(msg)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
