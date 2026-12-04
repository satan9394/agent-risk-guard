# 回退实测：Pi / omp 扩展（assets/pi/riskguard-extension.ts）

- 日期：2026-12-04
- 方法：`git worktree add --detach HEAD` → 把 `assets/pi/riskguard-extension.ts` 换回 `1c1c8b7` 版本
  （`git show 1c1c8b7:assets/pi/riskguard-extension.ts > <worktree>/assets/pi/riskguard-extension.ts`）
  → 在 worktree 里跑 `node --test tests/adapter/pi-extension.test.ts`。
- 平台：Windows，node 26.13.0。
- **读法**：旧扩展固定用 `~/.risk-guard/riskguard-bridge.mjs`，在本机该桥已部署，
  所以变红的条数与「本机有没有部署过 `~/.risk-guard`」有关；仓库文档因此**不写死条数**，
  只断言「回退即变红」。原始输出见下方（`pass 2 / fail 3`，红的都是本该拦住的那几条）。

```
鉁?pi/omp extension blocks a dangerous command through the shared bridge (232.7269ms)
鉁?pi/omp extension lets a safe command through (205.158ms)
鉁?pi/omp extension ignores non-shell tools (0.7796ms)
鉁?pi/omp extension fails closed when the bridge is missing (217.4036ms)
鉁?pi/omp extension does not let a leaked RG_CMD decide (341.7367ms)
鈩?tests 5
鈩?suites 0
鈩?pass 2
鈩?fail 3
鈩?cancelled 0
鈩?skipped 0
鈩?todo 0
鈩?duration_ms 1314.7434

鉁?failing tests:

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert\tests\adapter\pi-extension.test.ts:48:1
鉁?pi/omp extension blocks a dangerous command through the shared bridge (232.7269ms)
  AssertionError [ERR_ASSERTION]: a dangerous command must come back as a block
  + actual - expected
  
  + undefined
  - true
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:52:12
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:39:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:49:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert\tests\adapter\pi-extension.test.ts:73:1
鉁?pi/omp extension fails closed when the bridge is missing (217.4036ms)
  AssertionError [ERR_ASSERTION]: a broken guard must block, not allow
  + actual - expected
  
  + undefined
  - true
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:77:12
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:39:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:74:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert\tests\adapter\pi-extension.test.ts:82:1
鉁?pi/omp extension does not let a leaked RG_CMD decide (341.7367ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + undefined
  - true
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:92:14
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:39:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert/tests/adapter/pi-extension.test.ts:85:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

```
