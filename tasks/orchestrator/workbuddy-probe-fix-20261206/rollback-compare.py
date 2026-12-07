"""回退对照：把 runtime-probe.ts 临时换回 41b265d~1 的旧实现，跑新测试与 doctor --verbose。

目的：把「回退会红」从叙述变成实测数字，并拿到改前/改后的 workbuddy 段落原文。
旧实现从 git 取（`git show 41b265d~1:packages/installer/src/runtime-probe.ts`），不需要仓库里另存副本。
脚本自己负责还原（内存里存当前实现，跑完写回），并用 sha256 自证逐字节一致。
"""

import hashlib
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
TARGET = ROOT / "packages" / "installer" / "src" / "runtime-probe.ts"
TEST = ROOT / "packages" / "installer" / "test" / "runtime-probe-workbuddy.test.ts"
OUT = pathlib.Path(__file__).resolve().parent / "rollback-vs-new.txt"
REV = "41b265d~1"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def run(cmd, tail=80):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=900)
    return r.returncode, ((r.stdout or "") + (r.stderr or "")).strip().splitlines()[-tail:]


def workbuddy_block(lines):
    out, keep = [], False
    heads = ("PASS  ", "WARN  ", "FAIL  ", "SKIP  ", "Summary:")
    for ln in lines:
        s = ln.strip()
        if s.startswith(("PASS  workbuddy", "WARN  workbuddy", "FAIL  workbuddy")):
            keep = True
            out.append(ln.rstrip())
            continue
        if keep and any(s.startswith(h) for h in heads):
            break
        if keep:
            out.append(ln.rstrip())
    return out


def main() -> int:
    current = TARGET.read_bytes()
    old = subprocess.run(
        ["git", "show", f"{REV}:packages/installer/src/runtime-probe.ts"],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout
    new_sha, old_sha = sha(current), sha(old)
    report = []

    def collect(tag):
        rc_t, t_lines = run(["node", "--test", str(TEST)])
        rc_d, d_lines = run(["node", "bin/riskguard.mjs", "doctor", "--verbose"], tail=250)
        block = workbuddy_block(d_lines)
        report.append(f"===== {tag} =====")
        report.append(f"[test] exit={rc_t}")
        for ln in t_lines:
            if any(k in ln for k in ("pass ", "fail ", "✖", "not ok", "workbuddy probe")):
                report.append("   " + ln.strip())
        report.append(f"[doctor --verbose] exit={rc_d} — workbuddy 段（{len(block)} 行，"
                      f"含 RG_ALLOW_DELETE 的行 {sum('RG_ALLOW_DELETE' in x for x in block)} 条）：")
        for ln in block:
            report.append("   " + ln)
        report.append("")

    collect("改后（当前实现，含委派方向纠偏）")

    TARGET.write_bytes(old)
    assert sha(TARGET.read_bytes()) == old_sha
    try:
        collect(f"改前（{REV} 旧实现）")
    finally:
        TARGET.write_bytes(current)
        restored_ok = sha(TARGET.read_bytes()) == new_sha

    report.append(f"[restore] 当前实现 sha256 与改前一致：{restored_ok}（{new_sha[:16]}）")
    OUT.write_text("\n".join(report) + "\n", encoding="utf-8")
    print(f"wrote {OUT}; restored={restored_ok}")
    return 0 if restored_ok else 1


if __name__ == "__main__":
    sys.exit(main())
