# 回退实测：Pi / omp 扩展（assets/pi/riskguard-extension.ts）

- 时间：2026-12-04T10:08:07.907Z
- 方法：`git worktree add --detach HEAD` → 用 HEAD 版 `tests/adapter/pi-extension.test.ts` 覆盖 worktree 里的同名文件 →
  把 `assets/pi/riskguard-extension.ts` 换回 `1c1c8b7` 版（`git show 1c1c8b7:…`）→ 在 worktree 里跑 `node --test`。
- 平台：Windows，node 26.13.0。
- 结论：**回退即变红**。红的正是本该拦住回归的那几条：
  `sends the command as a stdin payload, never in RG_CMD`（直指本次缺陷：旧扩展把命令塞进 `RG_CMD`）、
  `turns a stub deny into a block`（旧扩展忽略 `RG_BRIDGE_PATH`，压根没走到桩）与
  `fails closed when the bridge is missing`。
- 条数随「本机是否已部署 `~/.risk-guard`」而变（旧扩展忽略 `RG_BRIDGE_PATH`、固定用该路径），故文档不写死条数。

## 部署件哈希（取证时刻，`-Fix` 之后）

```
repo  assets/pi/riskguard-extension.ts            76482b7c43ea13b27dc9101038d8a6555ce276b4f2f341bab7e3616ad5319081
pi    ~/.pi/agent/extensions/riskguard.ts         76482b7c43ea13b27dc9101038d8a6555ce276b4f2f341bab7e3616ad5319081
omp   ~/.omp/agent/hooks/pre/riskguard.ts         76482b7c43ea13b27dc9101038d8a6555ce276b4f2f341bab7e3616ad5319081
```

两份部署件与仓库单源同哈希 ⇒ 上一节的复取（`pi.txt` / `omp.txt`）跑的就是最终版本。

## 原始输出

```
鉁?pi/omp extension blocks a dangerous command through the real bridge and engine (20391.0418ms)
鉁?pi/omp extension sends the command as a stdin payload, never in RG_CMD (13106.1275ms)
鉁?pi/omp extension turns a stub deny into a block (1039.9254ms)
鉁?pi/omp extension ignores non-shell tools (4.4433ms)
鉁?pi/omp extension fails closed when the bridge is missing (869.8017ms)
鈩?tests 5
鈩?suites 0
鈩?pass 2
鈩?fail 3
鈩?cancelled 0
鈩?skipped 0
鈩?todo 0
鈩?duration_ms 35766.0726

鉁?failing tests:

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert3\tests\adapter\pi-extension.test.ts:93:1
鉁?pi/omp extension sends the command as a stdin payload, never in RG_CMD (13106.1275ms)
  AssertionError [ERR_ASSERTION]: a stub that allows must come back as no block
  + actual - expected
  
  + {
  +   block: true,
  +   reason: '鉀?HOOK 宸叉嫤鎴嵄闄╁懡浠わ細git 涓嶅彲閫嗘搷浣滐紙clean/reset/checkout/restore锛変涪寮冩洿鏀癸紝绂佹'
  + }
  - undefined
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:101:12
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:51:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:98:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: { block: true, reason: '鉀?HOOK 宸叉嫤鎴嵄闄╁懡浠わ細git 涓嶅彲閫嗘搷浣滐紙clean/reset/checkout/restore锛変涪寮冩洿鏀癸紝绂佹' },
    expected: undefined,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert3\tests\adapter\pi-extension.test.ts:108:1
鉁?pi/omp extension turns a stub deny into a block (1039.9254ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + undefined
  - true
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:114:12
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:51:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:111:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at C:\Users\REDACTED_USER~1\AppData\Local\Temp\rg-revert3\tests\adapter\pi-extension.test.ts:130:1
鉁?pi/omp extension fails closed when the bridge is missing (869.8017ms)
  AssertionError [ERR_ASSERTION]: a broken guard must block, not allow
  + actual - expected
  
  + undefined
  - true
  
      at file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:135:12
      at async withBridge (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:51:5)
      at async TestContext.<anonymous> (file:///C:/Users/REDACTED_USER%7E1/AppData/Local/Temp/rg-revert3/tests/adapter/pi-extension.test.ts:132:3)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }
```
