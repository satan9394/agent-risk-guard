# L1 — 本机 Agent 面测绘

> 生成于 2026-12-04T06:20:22.940Z；只读采集，未改动任何配置。
> 列含义：`声明` = `compatibility.json` 的 enforcement/failMode；`实装` = `discovery.ts` 注册表探测结果；
> `hard 能力面` = 声明为 hard 的 capability；`版本` = `--version` 首行原文（超时记 probe-error）。

| Agent | 声明 enforcement/failMode | 实装 | 命中路径 | hard 能力面 | 版本 |
| --- | --- | --- | --- | --- | --- |
| agy | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.gemini\config\hooks.json` | shell.execute | 1.5.24 |
| aider | — (未登记) | not-installed | `—` | — | 'aider' �����ڲ����ⲿ���Ҳ���ǿ����еĳ��� |
| claude-code | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.claude` | shell.execute,filesystem.write,filesystem.delete,git.destructive | 2.1.336 (Claude Code) |
| cline | — (未登记) | not-installed | `—` | — | 'cline' �����ڲ����ⲿ���Ҳ���ǿ����еĳ��� |
| codex | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.codex` | shell.execute,filesystem.write,filesystem.delete,git.destructive | codex-cli 0.174.0 |
| copilot | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.copilot` | shell.execute | GitHub Copilot CLI 1.0.120. |
| cursor | hard/fail-open | installed | `C:\Users\REDACTED_USER\.cursor` | shell.execute,filesystem.delete | 2026.11.19-f005e9d |
| dsh | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.dsh` | shell.execute,filesystem.write,filesystem.delete,git.destructive | 0.2.2-rc.5 |
| goose | — (未登记) | not-installed | `—` | — | 'goose' �����ڲ����ⲿ���Ҳ���ǿ����еĳ��� |
| grok | soft/fail-closed | installed | `C:\Users\REDACTED_USER\.grok` | — | grok 1.0.100 (a43f92cc35ed) |
| hermes | — (未登记) | installed | `C:\Users\REDACTED_USER\.hermes` | — | 'hermes' �����ڲ����ⲿ���Ҳ���ǿ����еĳ��� |
| kimi-code | hard/fail-open | installed | `C:\Users\REDACTED_USER\.kimi-code` | shell.execute | 2.9.0 |
| minimax-code | hard/fail-open | installed | `C:\Users\REDACTED_USER\.minimax` | shell.execute | 0.8.2 |
| omp | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.omp` | shell.execute | omp/19.4.3 |
| opencode | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.config\opencode` | shell.execute,filesystem.write,filesystem.delete,git.destructive | opencode v2.4.4 |
| pi | hard/fail-closed | installed | `C:\Users\REDACTED_USER\.pi` | shell.execute | 1.8.0 |
| windsurf | soft/fail-open | installed | `C:\Users\REDACTED_USER\.devin` | — | devin 3000.14.30821 (a09cd7f323ee) |
| workbuddy | soft/fail-closed | installed | `C:\Users\REDACTED_USER\.workbuddy\settings.json` | — | n/a（桌面应用，无 CLI） |

## 差异列（声明 vs 实装）

- 已安装但未登记：hermes
- 已登记但本机未装：无
- 声明 fail-open 的端：cursor, windsurf, kimi-code, minimax-code
- 存在 unknown 能力面的端：11 个（全部 capability 未覆盖 unknown 的端为 0 时才算满覆盖）
