# dangerous-commands-workbuddy-wrapper.ps1 - WorkBuddy PreToolUse entry (2026-12-04)
#
# Why this shim exists:
#   The hook command used to be a POSIX env-prefix line:
#     RG_ALLOW_DELETE=1 "C:/Windows/.../powershell.exe" -NoProfile ... -File "...\dangerous-commands.ps1"
#   WorkBuddy dispatches hooks through cmd.exe, where that line fails immediately
#   ("'RG_ALLOW_DELETE' is not recognized", exit 1, no output) - which in hook semantics
#   means ALLOW. The gate was effectively off.
#   Now the command is a plain executable plus -File pointing here, so cmd.exe, pwsh and
#   POSIX shells all run it, and the switch lives inside this script instead of the command line.
#
# Semantics are unchanged: WorkBuddy's platform redirects deletions to its own safe-delete
# shim, so RG_ALLOW_DELETE=1 keeps the delete-file/directory family delegated. Everything
# else (irreversible operations, permanent-deletion APIs inside a script, ...) still denies.
#
# ASCII only, deliberately: this file is read by Windows PowerShell 5.1, which decodes a
# BOM-less file as the ANSI code page. Non-ASCII comments can corrupt the following lines
# (measured: the $env: assignment silently became part of a comment, so delegation stopped
# working while everything still "looked" wired).
$env:RG_ALLOW_DELETE = '1'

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
