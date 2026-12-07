"""回退对照：把 runtime-probe.ts 临时换回 41b265d~1 的旧实现，跑新测试与 doctor --verbose。

目的：把「回退会红」从叙述变成实测数字，并拿到改前/改后的 workbuddy 段落原文。
旧实现从 git 取（`git show 41b265d~1:packages/installer/src/runtime-probe.ts`），不需要仓库里另存副本。
脚本自己负责还原（内存里存当前实现，跑完写回），并用 sha256 自证逐字节一致。
"""

import hashlib
import pathlib
import re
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


# node --test 的输出自带每次不同的耗时（`(13.48ms)`），不剥掉的话本文件每次重跑都不一样，
# 「可复跑」就变成了空话。剥掉之后同一份代码的输出是稳定的。
TIMING = re.compile(r"\s*\(\d+(?:\.\d+)?ms\)")
assert TIMING.search("✔ x (13.48ms)") is not None

# 夹具目录是 mkdtemp 生成的（`rg-wb-probe-CBCTGO`），每次跑都不一样 —— 它出现在失败详情的
# 路径里。归一成占位符，否则本文件仍然不可复现。
TMPDIR = re.compile(r"rg-wb-probe-[A-Za-z0-9]+")
assert TMPDIR.search("...rg-wb-probe-CBCTGO\\.workbuddy") is not None


def normalize(line: str) -> str:
    return TMPDIR.sub("rg-wb-probe-<tmp>", TIMING.sub("", line))


def main() -> int:
    current = TARGET.read_bytes()
    old = subprocess.run(
        ["git", "show", f"{REV}:packages/installer/src/runtime-probe.ts"],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout
    new_sha, old_sha = sha(current), sha(old)
    report = [
        "# 回退对照：把 runtime-probe.ts 换回 41b265d~1 的旧实现，跑新测试与 doctor --verbose",
        "#",
        "# 由 rollback-compare.py 生成（未手写）。per-test 耗时与 mkdtemp 目录名已归一（每次运行都会变），",
        "# 因此「跑本脚本 → `node scripts/redact-paths.ts --write`」之后，同一份代码重跑本文件应逐字节一致",
        "# （已实测两次哈希相同）。",
        "",
    ]

    def collect(tag):
        rc_t, t_lines = run(["node", "--test", str(TEST)])
        rc_d, d_lines = run(["node", "bin/riskguard.mjs", "doctor", "--verbose"], tail=250)
        block = workbuddy_block(d_lines)
        report.append(f"===== {tag} =====")
        report.append(f"[test] exit={rc_t}")
        for ln in t_lines:
            s = normalize(ln).strip()
            # 只保留三类行，判据全部锚定行首，避免子串巧合命中：
            #   `✔ / ✖`        —— per-test 结果（node --test spec reporter 的行首符号）
            #   `ℹ pass N` / `ℹ fail N` —— 汇总行（锚定 "ℹ pass " / "ℹ fail "，不是裸 "pass "）
            #   `AssertionError` —— 失败详情
            # 历史坑：旧版直接匹配 "pass "，结果 `-ExecutionPolicy Bypass -File` 里的 "pass "（By**pass **）
            # 与 `✖ failing tests:` 的子串 `fail ` 都会命中，等于凭巧合收行。
            KEEP = (
                s.startswith("✔") or s.startswith("✖")
                or re.match(r"^ℹ\s+pass \d+", s) is not None
                or re.match(r"^ℹ\s+fail \d+", s) is not None
                or s.startswith("AssertionError")
            )
            if KEEP:
                report.append("   " + s)
        report.append(f"[doctor --verbose] exit={rc_d} — workbuddy 段（{len(block)} 行，"
                      f"含 RG_ALLOW_DELETE 的行 {sum('RG_ALLOW_DELETE' in x for x in block)} 条）：")
        for ln in block:
            report.append("   " + normalize(ln))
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
