# @no-ci one-off evidence / manual tool - NOT part of the regression chain (see docs/SCRIPTS-NOT-IN-REGRESSION.md)
param([string[]]$Paths)

$ErrorActionPreference = 'Stop'
if (-not $Paths -or $Paths.Count -eq 0) {
    $Paths = @(
        $env:USERPROFILE,
        (Join-Path $env:USERPROFILE '.dsh'),
        (Join-Path $env:USERPROFILE '.kimi-code'),
        (Join-Path $env:USERPROFILE '.minimax'),
        (Join-Path $env:USERPROFILE '.config\opencode'),
        (Join-Path $env:USERPROFILE '.risk-guard')
    )
}

# 只读：报告显式 Deny Delete ACL。没有显式 Deny 不等于“不能删”——
# 所有者/继承/管理员仍可能删除；能力层收口需要专用低权限账户或显式 Deny。
foreach ($p in $Paths) {
    if (-not (Test-Path -LiteralPath $p)) {
        "SKIP   $p  (不存在)"
        continue
    }
    try {
        $acl = Get-Acl -LiteralPath $p
    } catch {
        "ERROR  $p  $($_.Exception.Message)"
        continue
    }
    $deny = @($acl.Access | Where-Object {
        $_.AccessControlType -eq 'Deny' -and
        (($_.FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::Delete) -ne 0 -or
         ($_.FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles) -ne 0)
    })
    if ($deny.Count -gt 0) {
        "DENY   $p  ($($deny.Count) 条显式/继承 Deny Delete ACE)"
        foreach ($a in $deny) { "         $($a.IdentityReference)  $($a.FileSystemRights)" }
    } else {
        "OPEN   $p  (没有显式 Deny Delete；当前账户/所有者仍可能删除)"
    }
}
exit 0
