# Agent Risk Card

> 自动生成自 `packages/installer/compatibility.json`（product 0.3.2，schemaVersion 2.0）。
> 手工修改本文件无效；运行 `node scripts/generate-agent-risk-card.ts` 重新生成。
> 本卡描述的是**兼容性事实源里的执行边界**，不是本机实时接线；本机接线请跑 `scripts/riskguard-wiring-check.ps1`。

## 怎么读

- **Grade**：A（0–1）门禁硬、失败即拒、已有真实会话证据；B（2–3）可用但有一项短板；C（4–6）需要补证据或加外层；D（7–10）不能单独承担安全边界。
- **Score** 越低越好。它把 enforcement、fail mode、Windows D 等级和 unknown 面数量折算成一个 0–10 的数，便于排序，不代表概率。
- **unknown ≠ 不支持**：没有证据的面单独列出，不替它下结论。
- 一张卡只回答：门禁有多硬、崩了会怎样、哪些面没证据、下一步补什么。

## 总览

| Agent | Grade | Score | Enforcement | Fail mode | Windows | 主要缺口 |
| --- | --- | --- | --- | --- | --- | --- |
| claude-code | A | 1 | hard | fail-closed | D3 | 无证据：mcp/network |
| opencode | A | 1 | hard | fail-closed | D3 | 无证据：mcp/network |
| codex | A | 1 | hard | fail-closed | D3 | 无证据：mcp/network |
| dsh | A | 1 | hard | fail-closed | D3 | 无证据：mcp/network |
| cursor | B | 3 | hard | fail-open | D3 | fail-open；无证据：git/mcp/network |
| windsurf | D | 7 | soft | fail-open | D2 | fail-open；soft；D2；无证据：filesystem/git/mcp/network |
| copilot | B | 2 | hard | fail-closed | D3 | 无证据：filesystem/git/mcp/network |
| agy | B | 2 | hard | fail-closed | D3 | 无证据：filesystem/git/mcp/network |
| workbuddy | C | 4 | soft | fail-closed | D3 | soft；无证据：filesystem/git/mcp/network |
| grok | C | 6 | soft | fail-open | D3 | fail-open；soft；无证据：filesystem/git/mcp/network |
| pi | B | 2 | hard | fail-closed | D3 | 无证据：filesystem/git/mcp/network |
| omp | B | 2 | hard | fail-closed | D3 | 无证据：filesystem/git/mcp/network |
| kimi-code | C | 4 | hard | fail-open | D3 | fail-open；无证据：filesystem/git/mcp/network |
| minimax-code | C | 4 | hard | fail-open | D3 | fail-open；无证据：filesystem/git/mcp/network |

## 逐 Agent 卡片

### claude-code — A（1/10）

- 接入点：PreToolUse hook
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell、filesystem、git
- 无证据：mcp、network
- 残余风险：mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限
- 下一步：为 mcp、network 面补 capability 证据，或明确标为 not-applicable

### opencode — A（1/10）

- 接入点：tool.before / tool.execute.before plugin
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell、filesystem、git
- 无证据：mcp、network
- 残余风险：mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限
- 下一步：为 mcp、network 面补 capability 证据，或明确标为 not-applicable

### codex — A（1/10）

- 接入点：PreToolUse hook (hooks.json) + AGENTS.md rules
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell、filesystem、git
- 无证据：mcp、network
- 残余风险：mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：为 mcp、network 面补 capability 证据，或明确标为 not-applicable

### dsh — A（1/10）

- 接入点：pre-execute / guard
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell、filesystem、git
- 无证据：mcp、network
- 残余风险：mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限
- 下一步：为 mcp、network 面补 capability 证据，或明确标为 not-applicable

### cursor — B（3/10）

- 接入点：preToolUse hook
- 执行边界：hard / fail-open / Windows D3
- 已覆盖：shell、filesystem
- 无证据：git、mcp、network
- 残余风险：hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线；git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载；为 git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### windsurf — D（7/10）

- 接入点：PreToolUse hook (matcher exec)
- 执行边界：soft / fail-open / Windows D2
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线；只覆盖部分工具或入口（soft），未覆盖的工具仍需 OS sandbox 或 Agent 自身权限；Windows 只有自动化测试证据（D2），缺真实会话 deny+allow；filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：补一条真实会话：一条危险命令被拒 + 一条安全命令放行，升到 D3；在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载；确认未覆盖的工具面，必要时改用该 Agent 的更强入口或外部隔离；为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### copilot — B（2/10）

- 接入点：preToolUse hook + policy.d machine policy
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### agy — B（2/10）

- 接入点：PreToolUse hook (hooks.json)
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### workbuddy — C（4/10）

- 接入点：PreToolUse hook (settings.json, Claude Code compatible)
- 执行边界：soft / fail-closed / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：只覆盖部分工具或入口（soft），未覆盖的工具仍需 OS sandbox 或 Agent 自身权限；filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：确认未覆盖的工具面，必要时改用该 Agent 的更强入口或外部隔离；为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### grok — C（6/10）

- 接入点：PreToolUse hook
- 执行边界：soft / fail-open / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线；只覆盖部分工具或入口（soft），未覆盖的工具仍需 OS sandbox 或 Agent 自身权限；filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载；确认未覆盖的工具面，必要时改用该 Agent 的更强入口或外部隔离；为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### pi — B（2/10）

- 接入点：tool_call extension (~/.pi/agent/extensions)
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### omp — B（2/10）

- 接入点：tool_call extension (~/.omp/agent/hooks/pre)
- 执行边界：hard / fail-closed / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### kimi-code — C（4/10）

- 接入点：PreToolUse hook ([[hooks]] in config.toml)
- 执行边界：hard / fail-open / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线；filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载；为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

### minimax-code — C（4/10）

- 接入点：PreToolUse hook (~/.minimax/hooks.json)
- 执行边界：hard / fail-open / Windows D3
- 已覆盖：shell
- 无证据：filesystem、git、mcp、network
- 残余风险：hook 崩溃、超时或输出无法解析时命令会继续执行（fail-open），不能当作唯一防线；filesystem、git、mcp、network 面无证据（unknown ≠ 不支持）；用户可关闭该门禁；关闭后只剩 Agent 自身权限；Agent 能否绕过该门禁未验证（agentCanBypass=unknown）
- 下一步：在 hook 外再叠一层：Agent 自带 deny 规则、OS sandbox 或只读挂载；为 filesystem、git、mcp、network 面补 capability 证据，或明确标为 not-applicable

## 维护

- 改 `compatibility.json` 后运行生成器；`--check` 已可接入 CI，防止卡片与事实源漂移。
- 新增 Agent 时先补 `surfaces` / `hookFailureSemantics` / `verification`，卡片会自动出现；缺字段会落到 unknown，不会被猜成 supported。
