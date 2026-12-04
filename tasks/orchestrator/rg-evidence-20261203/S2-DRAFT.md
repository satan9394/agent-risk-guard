# S2 草稿（未落地）

> 状态：**只在隔离副本 `tasks/.tmp/falsify` 里实现并验证过**。补丁：`S2-draft.patch`（3 文件，+30/−4）。
> S1 已在副本里单独提交（`S1 draft: bridge + 3 adapters fail closed`），所以这个补丁只含 S2。

## 改了什么

| 文件 | 改动 |
|---|---|
| `packages/installer/src/compatibility.ts` | 新增 `assertConditionalAvailability()`，在 `parseCompatibility()` 里对每个 agent 校验：`conditionalAvailability` 必须是数组，每项必须是 `{feature, condition, state}` 且三者均为非空字符串。形状错**直接抛错**并指出 `agent[下标].字段` |
| `packages/installer/compatibility.json` | `workbuddy.conditionalAvailability` 从字符串数组改成对象数组：`filesystem.delete` / `RG_ALLOW_DELETE=1（删除委派给平台 safe-delete；不可恢复操作仍 deny）` / `supported` |
| `docs/generated/agent-security-matrix.md` | 重生成；WorkBuddy 行由 `undefined:undefined@undefined` 变成 `filesystem.delete:supported@RG_ALLOW_DELETE=1（…）` |

## 验证

- 未重生成时 `--check` **变红**（drifted），重生成后绿；`generate-agent-risk-card --check` 绿。
- **反向证伪**：把该字段退回字符串数组 →
  - `generate-agent-security-matrix.ts --check` **抛错退出**
  - `generate-agent-risk-card.ts --check` **抛错退出**
  - 复原后恢复绿
- `node --test packages/installer/test/compatibility*.test.ts tests/product/product.test.ts` → **19/19 pass**

## 为什么值得单独一片

原来这个字段形状错的时候，两个生成器都**静默降级**：matrix 打印 `undefined`，risk-card 因为
`typeof c.feature !== 'string'` 直接 `continue`（那条"RG_ALLOW_DELETE=1 会改变删除语义"的提醒被吞掉）。
四道具闸门全绿，因为它们只比幂等。加了形状断言后，同类错误在**加载期**就炸，而不是渗进生成物。

## 落地时还要做的

1. `git apply S2-draft.patch` → `node scripts/generate-agent-security-matrix.ts`（若还没重生成）→ `--check` 绿。
2. 跑 `& .\test-all.ps1` 与 `doctor`；`docs/decisions.md` 增行、`CHANGELOG.md [Unreleased]` 记录。
3. 若 `compatibility.json` 的 schema 有独立 JSON Schema 文件，需同步（本轮未发现单独的 schema 文件，
   校验在 TS 里做）。
