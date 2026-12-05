# dangerous-commands-workbuddy-wrapper.ps1 - WorkBuddy PreToolUse entry (2026-12-05 rev)
#
# Why this shim exists:
#   The hook command used to be a POSIX env-prefix line:
#     RG_ALLOW_DELETE=1 "C:/Windows/.../powershell.exe" -NoProfile ... -File "...\dangerous-commands.ps1"
#   WorkBuddy dispatches hooks through cmd.exe, where that line fails immediately
#   ("'RG_ALLOW_DELETE' is not recognized", exit 1, no output) - which in hook semantics
#   means ALLOW. The gate was effectively off.
#   So the command is a plain executable plus -File pointing here, and any switch lives
#   inside this script instead of the command line.
#
# 2026-12-05 SEMANTICS CHANGE - DELEGATION IS OFF.
#   Delegation used to assume the platform safe-delete shim redirects deletions to the
#   recycle bin. A real WorkBuddy 5.12.3 session proved that assumption false on this
#   machine: four deletion paths (PowerShell Remove-Item, a Python interpreter delete
#   call, .NET File::Delete, bash rm) all really removed the file and left no recycle-bin
#   record. Root cause: safe-bin/rm, sitecustomize.py and node-safe-delete-shim.cjs only
#   activate when CODEBUDDY_SESSION_ID / CLAUDE_SESSION_ID is present, and the sandbox
#   log contains no injection of either variable. The platform helper itself works
#   (vendor/genie-trash/win32-x64.exe moves files to the recycle bin when run directly).
#   So delegation meant "both sides assumed the other one cleaned up" and data was lost.
#   Now the hook denies the delete family outright, exactly like every other agent.
#   Deleting from WorkBuddy still works through the recycle-bin forms the deny message
#   suggests (genie-trash, or Microsoft.VisualBasic ... SendToRecycleBin).
#
#   Setting the switch to '0' explicitly (instead of just not setting it) also neutralises
#   a stale RG_ALLOW_DELETE=1 prefix left in an older settings.json entry.
#
# ASCII only, deliberately: this file is read by Windows PowerShell 5.1, which decodes a
# BOM-less file as the ANSI code page. Non-ASCII comments can corrupt the following lines
# (measured: the $env: assignment silently became part of a comment, so the switch stopped
# being applied while everything still "looked" wired).
$env:RG_ALLOW_DELETE = '0'

$engine = Join-Path $PSScriptRoot 'dangerous-commands.ps1'
if (-not (Test-Path -LiteralPath $engine)) {
    # fail-closed: if the engine is gone, never allow silently
    @{
        hookSpecificOutput = @{ permissionDecision = 'deny'; hookEventName = 'PreToolUse' }
        systemMessage = 'RiskGuard: rules engine missing under ~/.workbuddy/hooks (fail-closed)'
    } | ConvertTo-Json -Compress
    exit 0
}

# 2026-12-04: an exception inside the engine must not fall through as an empty output
# (empty output means ALLOW to the host). Catch it and deny explicitly, then exit 0 so the
# host sees a decision rather than a failed hook.
try {
    & $engine
} catch {
    @{
        hookSpecificOutput = @{ permissionDecision = 'deny'; hookEventName = 'PreToolUse' }
        systemMessage = ('RiskGuard: rules engine threw (fail-closed): ' + $_.Exception.Message)
    } | ConvertTo-Json -Compress
    exit 0
}
