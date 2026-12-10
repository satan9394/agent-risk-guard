# test-all.ps1 — RiskGuard monorepo 统一测试运行器
# 用法：& .\test-all.ps1
# 依赖：Node >= 22.18（原生 TS type-stripping，无需构建）

$ErrorActionPreference = 'Stop'
$ROOT = $PSScriptRoot
$fails = 0

function Run-Test([string]$Name, [string[]]$Files) {
    Write-Output "=== $Name ==="
    $out = node --test $Files 2>&1
    $out | Select-Object -Last 8
    if ($LASTEXITCODE -ne 0) {
        Write-Output "❌ $Name FAILED"
        $script:fails++
    } else {
        Write-Output "✅ $Name PASS"
    }
    Write-Output ""
}

Run-Test "core/policy-engine" @("$ROOT\packages\core\test\policy-engine.test.ts")
Run-Test "core/normalize" @("$ROOT\packages\core\test\normalize.test.ts")
Run-Test "core/path-junction (M7 D3 real)" @("$ROOT\packages\core\test\path-junction.test.ts")
Run-Test "core/classify-fuzz (M7)" @("$ROOT\packages\core\test\classify-fuzz.test.ts")
# 2026-09-13 补：两个**跨端闸门**此前只跑在 CI（CI 用 glob `packages/core/test/*.test.ts` 自动带上），
# 本地这份手工清单漏了它们 —— 而它们正是 G24 那类「两端判定发散」唯一能挡住的东西。
# 代价：decision-parity 单套实测 ~250 s（它真实 spawn 两端、逐条喂 ~211 条载荷）。
Run-Test "core/decision-parity (cross-end gate; slow ~250s)" @("$ROOT\packages\core\test\decision-parity.test.ts")
Run-Test "core/redact-parity (cross-end redaction gate)" @("$ROOT\packages\core\test\redact-parity.test.ts")
Run-Test "e2e/cli" @("$ROOT\tests\e2e\cli.e2e.test.ts")
Run-Test "product (merge/manifest/compat/hook schema)" @("$ROOT\tests\product\product.test.ts")
Run-Test "release-hardening (config-read/runtime-state/alias/merge)" @("$ROOT\tests\release-hardening\release-hardening.test.ts")
Run-Test "release-hardening lifecycle E2E" @("$ROOT\tests\release-hardening\lifecycle.e2e.test.ts")
Run-Test "release-hardening opencode V2 lifecycle E2E" @("$ROOT\tests\release-hardening\opencode-v2-lifecycle.e2e.test.ts")
Run-Test "transaction fault-injection (v0.1.2)" @("$ROOT\tests\transaction\transaction.test.ts")
Run-Test "distribution standalone (requires build-release)" @("$ROOT\tests\distribution\standalone.e2e.test.ts")
Run-Test "adapters M3 (claude/cursor/grok/windsurf/dsh)" @("$ROOT\tests\adapter\adapters.test.ts")
Run-Test "adapters M4 (opencode)" @("$ROOT\tests\adapter\adapters-m4.test.ts")
Run-Test "adapter audit re-regress (GAN R14)" @("$ROOT\tests\adapter\adapter-audit-reregress.test.ts")
Run-Test "opencode guard re-regress (GAN R16)" @("$ROOT\tests\adapter\opencode-guard-reregress.test.ts")
Run-Test "opencode guard V2 entrypoint (id + setup)" @("$ROOT\tests\adapter\opencode-guard-v2.test.ts")
Run-Test "pi/omp extension (bridge contract, 2026-12-04)" @("$ROOT\tests\adapter\pi-extension.test.ts")
Run-Test "trash/windows (D3 real)" @("$ROOT\packages\trash\test\trash.windows.test.ts")
Run-Test "adversarial corpus (D4)" @("$ROOT\tests\adversarial\adversarial-corpus.test.ts")
Run-Test "rule alignment (single source)" @("$ROOT\tests\adversarial\rule-alignment.test.ts")
Run-Test "dsh rule JS-compat (PCRE-free)" @("$ROOT\tests\adversarial\dsh-rule-js-compat.test.ts")
Run-Test "installer M6 (discovery/deploy/backup/doctor)" @("$ROOT\packages\installer\test\installer.test.ts")
Run-Test "installer opencode V1/V2 config mode" @("$ROOT\packages\installer\test\opencode-config-mode.test.ts")
Run-Test "installer discovery --home isolation" @("$ROOT\packages\installer\test\discovery-home-isolation.test.ts")
Run-Test "installer doctor agent coverage (14 端，2026-11-17)" @("$ROOT\packages\installer\test\doctor-agent-coverage.test.ts")
Run-Test "installer workbuddy 委派开关方向 (2026-12-06)" @("$ROOT\packages\installer\test\runtime-probe-workbuddy.test.ts")
Run-Test "installer audit re-regress (GAN R22)" @("$ROOT\packages\installer\test\installer-audit-reregress.test.ts")
Run-Test "codex M5 (rules-compiler)" @("$ROOT\packages\codex\test\rules-compiler.test.ts")
Run-Test "dsh plugin M2 (pre-execute + guard)" @("$ROOT\packages\dsh\test\dsh-plugin.test.ts")
Run-Test "dsh guard hardening (P2-3)" @("$ROOT\packages\dsh\test\guard-hardening.test.ts")
Run-Test "acs gateway v0.1 (inbound/outbound/gateway)" @("$ROOT\packages\acs\test\acs.test.ts")
Run-Test "acs golden fixtures (v0.2.0)" @("$ROOT\tests\acs\golden-fixtures.test.ts")
Run-Test "acs cli evaluate (v0.2.0)" @("$ROOT\tests\acs\cli-acs-evaluate.test.ts")
Run-Test "acs schema conformance v0.1.0 (official JSON Schema, ajv)" @("$ROOT\tests\acs-schema-conformance\schema-conformance.test.ts", "$ROOT\tests\acs-schema-conformance\snapshot-integrity.test.ts")
Run-Test "compatibility v2 (migration + boundaries)" @("$ROOT\tests\compatibility\compatibility-v2.test.ts")
Run-Test "conformance framework (C1-C10)" @("$ROOT\tests\conformance\conformance.test.ts")
Run-Test "privacy (redaction gate + redactor)" @("$ROOT\tests\product\redaction-gate.test.ts")

# ============ 仓库脱敏闸门（公开仓库：docs/ 与 tasks/ 不得留本机身份路径）============
# 身份层只在本地生效（CI runner 的 user 恒为 runner，看不出身份泄露），CI 跑的是形状层。
# 口径见 docs/redaction.md。
Write-Output "=== privacy/redaction gate (repo-wide) ==="
$redOut = node "$ROOT\scripts\check-redaction.ts" 2>&1
$redOut | Select-Object -Last 3
if ($LASTEXITCODE -ne 0) {
    Write-Output "FAILED privacy/redaction gate"
    $script:fails++
} else {
    Write-Output "PASS privacy/redaction gate"
}
Write-Output ""

# ============ 已装 Agent 的「未登记」覆盖扫描 ============
# 2026-12-10 接入：脚本自 2026-12-04 就在仓库里，但**没有任何执行入口调用它**（不在 CI、也不在
# test-all），而且它以 `exit 0` 收尾 —— 一个永远绿的检查等于没有检查。现在「可疑未登记」非 0
# 即 exit 1（判据：`~/AppData/Local/Programs` 与 `~/.config` 下名字像 Agent、却既没登记也没写进
# KNOWN_UNREGISTERED 的目录），由本入口兜住；装了新 Agent 却没接线时会在这里被点名。
Write-Output "=== agent coverage (installed vs compatibility.json) ==="
$covOut = node "$ROOT\scripts\check-agent-coverage.ts" 2>&1
$covCode = $LASTEXITCODE
$covOut | Select-Object -Last 1
if ($covCode -ne 0) {
    Write-Output "❌ agent coverage FAILED"
    $script:fails++
} else {
    Write-Output "✅ agent coverage PASS"
}
Write-Output ""

# ============ hook 判定回归（D3：真实 spawn；ps1 五套 + sh 四套）============
# 套件来源 = **仓库内** `skills/agent-risk-guard/tests/`，与 CI 用的是同一份、同一位置。
# （改动前这里指向仓库外的 `..\agent-risk-guard-audit\tests\`；那个树不在 git 里，CI checkout 拿不到，
#   且它会随开发漂移 —— 2026-09-13 实测仓库内那份 `hook-redact-test.ps1` 就落后了两代。
#   套件本身是自定位的：ps1 用 `Join-Path $PSScriptRoot '..\scripts\...'`，sh 默认同路径并支持传参。）
# ps1 两套引擎各跑一遍：引擎缺失时跳过并说明。
#   D9（2026-09-21 已闭环）：此前 `hook-bypass-regression.ps1` 无 BOM → PS 5.1 报 18/18、pwsh 报 20/20
#   （都 exit 0，计数不同不是回归）。tests/ 下的 ps1 已全部补 UTF-8 BOM，两引擎计数现在一致，
#   CI 也已相应从「只断言退出码」升级为「退出码 + 条数一致」。
$hookTests = Join-Path $ROOT 'skills\agent-risk-guard\tests'
$ps1Suites = @('hook-rules-test', 'hook-bypass-regression', 'hook-fp-regression', 'hook-audit-reregress', 'hook-redact-test', 'agy-hook-test', 'hook-stdin-encoding-test')
$shSuites = @('sh-hook-test.sh', 'sh-audit-edge.sh', 'sh-audit-bypass.sh', 'sh-failclosed-test.sh')

foreach ($eng in @('powershell', 'pwsh')) {
    if (-not (Get-Command $eng -ErrorAction SilentlyContinue)) {
        Write-Output "=== ps1 hook suites ($eng) — 引擎缺失，跳过 ==="
        Write-Output ""
        continue
    }
    Write-Output "=== ps1 hook suites ($eng, $($ps1Suites.Count) suites) ==="
    foreach ($s in $ps1Suites) {
        $suitePath = Join-Path $hookTests "$s.ps1"
        $out = & $eng -NoProfile -ExecutionPolicy Bypass -File $suitePath 2>&1
        $tail = ($out | Select-Object -Last 1)
        Write-Output "[$eng/$s] $tail"
        if ($LASTEXITCODE -ne 0) {
            Write-Output "❌ $s ($eng) FAILED"
            $script:fails++
        }
    }
    Write-Output ""
}

# sh 版 hook（Linux/macOS）：wsl bash 驱动（Windows 路径转 /mnt/ 形式；四套件）
Write-Output "=== sh hook suites (Linux/macOS, WSL; 4 suites) ==="
$shFailed = $false
foreach ($shName in $shSuites) {
    $shWinPath = (Resolve-Path (Join-Path $hookTests $shName)).Path
    $shMnt = '/mnt/' + (($shWinPath -replace '^([A-Za-z]):', '$1' -replace '\\', '/').ToLowerInvariant())
    $shOut = wsl bash $shMnt 2>&1
    $shTail = $shOut | Select-Object -Last 2
    Write-Output "[$shName] $($shTail -join ' ')"
    if ($LASTEXITCODE -ne 0) { $shFailed = $true } else { $shFailed = $shFailed -or (($shOut | Select-String '^  FAIL \[').Count -gt 0) }
}
if ($shFailed) {
    Write-Output "❌ hook sh FAILED"
    $script:fails++
} else {
    Write-Output "✅ hook sh PASS"
}
Write-Output ""

# ============ 生产接线巡检的密封测试（假 USERPROFILE，绝不碰生产面）============
# 2026-12-10 加入：这个套件此前**不在任何自动入口里**（不在 CI，也不在 test-all），
# 于是 `T9e` 自 2026-12-04 改 failClosed 起一直是红的而无人发现（断言没跟着改）。
# 它守的 `scripts/riskguard-wiring-check.ps1` 是每 5 分钟会 `-Fix` 覆盖生产副本的热脚本。
Write-Output "=== wiring-check sealed test (T1-T12, fake USERPROFILE) ==="
$sealedPath = Join-Path $ROOT 'tasks\orchestrator\rg-wiring-check-sealed-test.ps1'
$sealedOut = & pwsh -NoProfile -ExecutionPolicy Bypass -File $sealedPath 2>&1
$sealedCode = $LASTEXITCODE
Write-Output ($sealedOut | Select-Object -Last 1)
if ($sealedCode -ne 0) {
    Write-Output "❌ wiring-check sealed test FAILED"
    $script:fails++
} else {
    Write-Output "✅ wiring-check sealed test PASS"
}
Write-Output ""

if ($fails -gt 0) {
    Write-Output "总计: $fails 组失败"
    exit 1
}
Write-Output "全部测试通过 ✔"
exit 0
