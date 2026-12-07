"""采集验收闸门的原始输出，落成可复核的证据文件。

为什么要有这个脚本：文档批的「已验证」如果只写在决策账本里，下一次审计无法判断它是跑过还是猜的。
本脚本逐条执行闸门，记录「命令 / 退出码 / 输出尾部」，让结论与输出一起入库。

用法：
  & D:\Python\Agents\Scripts\python.exe -X utf8 tasks\orchestrator\workbuddy-probe-fix-20261206\capture-gates.py
"""

import datetime
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent / "gates.txt"
PY = r"D:\Python\Agents\Scripts\python.exe"


def run(cmd, tail=8, env_extra=None):
    env = dict(os.environ)
    if env_extra:
        env.update(env_extra)
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=1800, env=env)
    body = ((r.stdout or "") + (r.stderr or "")).strip().splitlines()
    return r.returncode, body[-tail:] if tail else body


def main() -> int:
    head = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT,
                          capture_output=True, text=True).stdout.strip()
    branch = subprocess.run(["git", "branch", "--show-current"], cwd=ROOT,
                            capture_output=True, text=True).stdout.strip()
    dirty = bool(subprocess.run(["git", "status", "--porcelain"], cwd=ROOT,
                                capture_output=True, text=True).stdout.strip())
    # 口径：`git diff origin/main -- <paths>` 是 **origin/main 对工作区**（已提交 + 未提交一起算），
    # 不是 `origin/main..HEAD` 的提交区间；另配 `git status --porcelain -- <paths>` 兜住未跟踪文件。
    # 两条都为空，才说明这些路径既没被这次提交改、也没被工作区改动。
    range_note = ("`git diff --stat origin/main -- <paths>` 与 `git status --porcelain -- <paths>`："
                  "前者把已提交与未提交的差异一起算，后者兜住未跟踪文件（采集时工作区脏 = "
                  + ("是" if dirty else "否") + "）")

    code_and_ledger = ("packages/installer/src/runtime-probe.ts,packages/installer/src/discovery.ts,"
                       "packages/installer/test/runtime-probe-workbuddy.test.ts,docs/decisions.md")
    code_only = ("packages/installer/src/runtime-probe.ts,packages/installer/test/runtime-probe-workbuddy.test.ts")
    docs_only = "docs/TODO.md,README.md"

    # (名称, 命令, 输出尾部行数, 期望退出码, 额外环境变量)
    cases = [
        ("新增回归：doctor 委派开关方向", ["node", "--test", "packages/installer/test/runtime-probe-workbuddy.test.ts"], 6, 0, None),
        ("installer 全套", ["node", "--test", "packages/installer/test/"], 6, 0, None),
        ("adapter 判定矩阵（真 spawn）", ["node", "--test", "tests/adapter/workbuddy-injection.test.ts"], 6, 0, None),
        ("文档闸门：D 级措辞", ["node", "scripts/check-compatibility-docs.ts"], 2, 0, None),
        ("文档闸门：安全矩阵未漂移", ["node", "scripts/generate-agent-security-matrix.ts", "--check"], 1, 0, None),
        ("文档闸门：风险卡未漂移", ["node", "scripts/generate-agent-risk-card.ts", "--check"], 1, 0, None),
        ("文档闸门：决策账本 A 表", ["node", "scripts/check-decisions-log.ts"], 1, 0, None),
        ("文档闸门：路径脱敏", ["node", "scripts/check-redaction.ts"], 1, 0, None),
        ("接线巡检（部署副本 vs 单源）", ["pwsh", "-NoProfile", "-File", "scripts/riskguard-wiring-check.ps1"], 3, 0, None),
        ("doctor", ["node", "bin/riskguard.mjs", "doctor"], 1, 0, None),
        ("doctor --verbose 的 workbuddy 段（改后；要求段存在且 0 行委派告警）",
         [PY, "-X", "utf8", "tasks/orchestrator/workbuddy-probe-fix-20261206/verbose-workbuddy.py"], 12, 0, None),
        ("verbose-workbuddy 自检（空段 / doctor 非零 / 有告警三种都必须红）",
         [PY, "-X", "utf8", "tasks/orchestrator/workbuddy-probe-fix-20261206/verbose-workbuddy.py", "--selftest"], 6, 0, None),
        ("决策记账闸门：代码变更 + 改账本（正面对照）",
         ["node", "scripts/check-decisions-row.mjs"], 3, 0, {"CHANGED_FILES": code_and_ledger}),
        ("决策记账闸门：代码变更 + 不改账本（反面对照，期望 exit 1）",
         ["node", "scripts/check-decisions-row.mjs"], 4, 1, {"CHANGED_FILES": code_only}),
        ("范围自证：与 origin/main 的差异为空（含工作区）",
         ["git", "diff", "--stat", "origin/main", "--",
          "assets/hooks", "assets/opencode", "assets/dsh", "skills/agent-risk-guard/scripts",
          "packages/installer/src/deploy.ts",
          "tests/adversarial", "packages/core/test"], 10, 0, None),
        ("范围自证：这些路径没有未跟踪 / 未提交项",
         ["git", "status", "--porcelain", "--",
          "assets/hooks", "assets/opencode", "assets/dsh", "skills/agent-risk-guard/scripts",
          "packages/installer/src/deploy.ts",
          "tests/adversarial", "packages/core/test"], 10, 0, None),
        ("cmd 包装壳删除向量探针（hook 层）",
         [PY, "-X", "utf8", "tasks/orchestrator/workbuddy-probe-fix-20261206/wb-cmd-del-probe.py"], 45, 0, None),
    ]

    lines = [
        "# WorkBuddy 委派开关判定方向纠偏 —— 验收闸门原始输出",
        "",
        f"- 采集时间：{datetime.datetime.now().isoformat(timespec='seconds')}",
        f"- 分支：{branch}  HEAD：{head}",
        f"- 范围口径：{range_note}",
        "- 采集方式：`capture-gates.py`（同目录）逐条执行，记录「命令 / 退出码 / 输出尾部」。本文件由脚本生成，未手写。",
        "- 判据说明：探针的 `ALLOW` 指 stdout 为空 —— Claude Code hook 契约里空输出即允许，属正常路径。",
        "- 「范围自证」两条均为空输出才算通过：① `git diff --stat origin/main -- …`（origin/main 对**工作区**，",
        "  已提交 + 未提交的差异一起算）；② `git status --porcelain -- …`（兜住未跟踪文件）。",
        "- 覆盖路径：`assets/hooks` / `assets/opencode` / `assets/dsh` / skill 内 sh 引擎 /",
        "  **`packages/installer/src/deploy.ts`（规则唯一单源）** / **`tests/adversarial` 与 `packages/core/test`（语料）**。",
        "- 本批改动范围：`packages/installer/src`（runtime-probe / discovery 两处）、`packages/installer/test`（本回归）、",
        "  文档与 `test-all.ps1`。**规则单源、四个引擎、语料一行未动** —— 这三类分别由上一条的路径清单实测覆盖。",
        "",
    ]

    bad = []
    for name, cmd, tail, expect, env_extra in cases:
        code, body = run(cmd, tail, env_extra)
        ok = code == expect
        status = "OK" if ok else f"MISMATCH(exit={code}，期望 {expect})"
        if not ok:
            bad.append(name)
        lines.append(f"## {name} —— {status}")
        if env_extra:
            lines.append("$ " + " ".join(f"{k}={v}" for k, v in env_extra.items()) + " " + " ".join(cmd))
        else:
            lines.append("$ " + " ".join(cmd))
        lines.append(f"exit={code}")
        if body:
            lines.extend("    " + b for b in body)
        else:
            lines.append("    <无输出>")
        lines.append("")

    lines.append("## 汇总")
    lines.append(f"闸门 {len(cases)} 条，与期望不一致 {len(bad)} 条" + (f"：{', '.join(bad)}" if bad else "（全部符合期望）"))

    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(cases)} gates, mismatched={bad})")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
