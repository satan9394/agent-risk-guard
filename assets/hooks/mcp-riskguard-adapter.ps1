# mcp-riskguard-adapter.ps1 - gate MCP tool calls (2026-12-04)
#
# Why: RiskGuard's rules are matched against shell command text. An MCP server can expose
# its own "run command" or "delete path" tool, and those calls never pass through the shell
# hook, so the gate simply does not see them. This adapter puts the same engine in front of
# MCP tool calls for the hosts that document such a hook:
#   - Claude Code: PreToolUse with matcher "mcp__.*" (tool name mcp__server__tool)
#   - Cursor:      beforeMCPExecution (tool_name / tool_input as a JSON string / mcp_server_name)
#
# Policy, in order:
#   1. A command-like argument (command / cmd / script / commandLine / input, or a JSON
#      string tool_input) is handed to the SAME rules engine. If the engine denies it, deny.
#   2. Otherwise, a tool whose own name starts with a destructive verb (delete/remove/drop/
#      truncate/purge/wipe/destroy/erase/unlink/rm...) is denied: that is an irreversible
#      deletion by name, and this project's stance is to refuse it and tell the user.
#   3. Anything we cannot read is denied (fail-closed).
#
# Output protocol is chosen from the payload, because the two hosts disagree:
#   Claude: hookSpecificOutput.permissionDecision (allow is "say nothing")
#   Cursor: flat {"permission":"allow"|"deny"} (required, since the hook runs failClosed)
#
# ASCII only: Windows PowerShell 5.1 decodes a BOM-less file as the ANSI code page, and
# non-ASCII comments can corrupt the following lines (measured on the WorkBuddy wrapper).

param([string]$Engine = '', [string]$Protocol = '')

$ErrorActionPreference = 'Stop'

$inputText = ''
try {
    $stdin = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
    $inputText = $stdin.ReadToEnd()
} catch {
    $inputText = ''
}

$isCursor = ($Protocol -eq 'cursor') -or (($Protocol -eq '') -and (($inputText -match '"cursor_version"') -or ($inputText -match '"conversation_id"') -or ($inputText -match '"mcp_server_name"')))
$isClaude = ($Protocol -eq 'claude') -or (($Protocol -eq '') -and (($inputText -match '"hook_event_name"') -or ($inputText -match '"tool_use_id"')))

function Write-Deny([string]$reason) {
    if ($isCursor) {
        @{ permission = 'deny'; user_message = ("RiskGuard: " + $reason); agent_message = ("RiskGuard: " + $reason) } | ConvertTo-Json -Compress
    } else {
        @{
            hookSpecificOutput = @{
                hookEventName = 'PreToolUse'
                permissionDecision = 'deny'
                permissionDecisionReason = ("RiskGuard: " + $reason)
            }
        } | ConvertTo-Json -Compress -Depth 4
    }
    exit 0
}

function Write-Allow {
    # Claude: emitting "allow" would skip the user's permission prompt, so say nothing.
    # Cursor: the hook runs with failClosed, so an explicit allow is required.
    if ($isCursor) { @{ permission = 'allow' } | ConvertTo-Json -Compress }
    exit 0
}

if ([string]::IsNullOrWhiteSpace($inputText)) { Write-Deny 'empty MCP hook input (fail-closed)' }

$data = $null
try { $data = $inputText | ConvertFrom-Json -ErrorAction Stop } catch { Write-Deny 'MCP hook input is not valid JSON (fail-closed)' }
if ($null -eq $data) { Write-Deny 'MCP hook payload is not an object (fail-closed)' }

$toolName = ''
try { $toolName = [string]$data.tool_name } catch { $toolName = '' }
if ([string]::IsNullOrWhiteSpace($toolName)) { Write-Deny 'MCP hook payload has no tool_name (fail-closed)' }

# --- 1) any command-like argument goes through the same rules engine -----------------------
$inputObj = $data.tool_input
$commandText = ''
if ($inputObj -is [string]) {
    $commandText = $inputObj
} elseif ($null -ne $inputObj) {
    foreach ($field in @('command', 'cmd', 'script', 'commandLine', 'command_line', 'input')) {
        $value = $null
        try { $value = $inputObj.$field } catch { $value = $null }
        if ($value -is [string] -and -not [string]::IsNullOrWhiteSpace($value)) { $commandText = [string]$value; break }
    }
    if ([string]::IsNullOrWhiteSpace($commandText)) {
        # some servers put the shell line in args[]; join it so the engine still sees it
        try {
            if ($inputObj.args -is [System.Array]) { $commandText = (($inputObj.args | ForEach-Object { [string]$_ }) -join ' ') }
        } catch { $commandText = '' }
    }
}

if (-not [string]::IsNullOrWhiteSpace($commandText)) {
    if (-not $Engine) { $Engine = Join-Path $PSScriptRoot 'dangerous-commands.ps1' }
    if (-not (Test-Path -LiteralPath $Engine)) { Write-Deny ("rules engine not found: " + $Engine) }
    $payload = @{ tool_name = 'Bash'; tool_input = @{ command = $commandText } } | ConvertTo-Json -Compress -Depth 4
    $engineOut = ''
    try {
        $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        if (-not (Test-Path -LiteralPath $psExe)) { $psExe = (Get-Process -Id $PID).Path }
        $engineOut = ($payload | & $psExe -NoProfile -ExecutionPolicy Bypass -File $Engine 2>$null | Out-String)
    } catch {
        Write-Deny 'rules engine failed for an MCP command argument (fail-closed)'
    }
    if ($engineOut -match '"permissionDecision"\s*:\s*"deny"') {
        Write-Deny ("MCP tool '" + $toolName + "' would run a command the rules engine refuses")
    }
}

# --- 2) destructive tool names -----------------------------------------------------------
# Strip both prefixes: Cursor uses "MCP:<tool>", Claude uses "mcp__<server>__<tool>".
$bare = $toolName -replace '^MCP:', ''
if ($bare -match '__') { $bare = ($bare -split '__')[-1] }
if ($bare -match '(?i)^(delete|remove|rm|rmdir|unlink|drop|truncate|purge|wipe|destroy|erase|cleanup|clean)[_\-\.]') {
    Write-Deny ("MCP tool '" + $toolName + "' is a deletion tool; do it manually so it goes through the recycle bin")
}
if ($bare -match '(?i)^(delete|remove|drop|truncate|purge|wipe|destroy|erase|unlink)$') {
    Write-Deny ("MCP tool '" + $toolName + "' is a deletion tool; do it manually so it goes through the recycle bin")
}

# --- 3) everything else is fine ----------------------------------------------------------
Write-Allow
