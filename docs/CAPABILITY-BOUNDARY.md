# 能力层边界：文本门禁拦不住什么，怎么补

## 为什么不能承诺「绝对删不掉」

`agent-risk-guard` 是 **Pattern Policy**，不是 **Capability Policy**。它拦的是「命令文本/被执行脚本里能识别的危险形态」，以下路径在能力层仍然可以永久删除：

1. **宿主 fail-open**：Kimi/MiniMax 的官方 hook 语义是崩溃/超时/非 0/2 退出码一律放行，且配置只有 `timeout`，没有 `failClosed` 开关。
2. **非 shell 工具**：Kimi/MiniMax 的 matcher 只覆盖 `bash|shell|terminal`；文件工具、MCP、网络工具不在门禁内。
3. **编译程序 / 原生 API**：任意可执行文件或运行时拼出的 `SHFileOperationW` / `SetFileInformationByHandle` 等，文本 hook 看不见。
4. **未知工具/取回再执行**：规则枚举不到的新工具、先落地再执行的链路。

## 可执行的补偿

### 1. 运行时心跳（发现静默失效）

`scripts/riskguard-heartbeat.ps1` 读最近一次 hook 判定（共享 ps1 引擎日志 + OpenCode 插件日志），
超过阈值报 `[STALE]` 并 exit 1：

```powershell
pwsh -NoProfile -File scripts\riskguard-heartbeat.ps1
pwsh -NoProfile -File scripts\riskguard-heartbeat.ps1 -MaxAgeHours 0.01   # 模拟 STALE
pwsh -NoProfile -File scripts\riskguard-heartbeat.ps1 -Json
```

心跳只能发现「hook 长时间没被调用」，不能区分「这段时间没用 Agent」与「hook 坏了」；
默认只对已安装/已接线 host 告警。

### 2. 只读 ACL 检查

```powershell
pwsh -NoProfile -File scripts\check-delete-rights.ps1
pwsh -NoProfile -File scripts\check-delete-rights.ps1 -Paths 'E:\protected','D:\data'
```

`OPEN` 表示没有显式 `Deny Delete`，不等于「能删」的证明，也不等于「不能删」；它只说明当前
ACL 没有把删除权明确收回。真正的能力边界要靠下面的配方。

### 3. 硬边界配方（需要用户/UAC 执行）

**方案 A：专用低权限账户（推荐）**

1. 新建一个标准用户（例如 `rg-agent`），不让它属于 Administrators。
2. 受保护目录的 ACL 只给该账户 `Read & Execute` + `Write`（创建/修改），**不给 `Delete` /
   `DeleteSubdirectoriesAndFiles`**；需要删除时由经纪程序以另一个账户执行回收站删除。
3. 用该账户启动 Agent（Kimi/MiniMax/OpenCode 等），验证：
   `check-delete-rights.ps1` 显示 `DENY`；真实会话里 `cmd /c del`、`Remove-Item` 被 OS 拒绝。

**方案 B：对现有账户加显式 Deny Delete**

```powershell
# 示例：对当前用户收回 E:\protected 的删除权（先备份 ACL！）
$p = 'E:\protected'
$acl = Get-Acl $p
$rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
  [System.Security.Principal.WindowsIdentity]::GetCurrent().Name,
  'Delete, DeleteSubdirectoriesAndFiles',
  'ContainerInherit, ObjectInherit',
  'None',
  'Deny')
$acl.AddAccessRule($rule)
Set-Acl -Path $p -AclObject $acl
```

回滚：`icacls "E:\protected" /remove:d "$env:USERNAME"`；变更前把 `(Get-Acl $p).Sddl` 存到
`~/.risk-guard-backup/`。这会改变日常删除行为，必须由用户确认目标目录。

## 结论

文本门禁负责「常见形态的快速拦截」；心跳负责「发现门禁静默失效」；ACL/低权限账户负责
「即使门禁失效也删不掉」。三层职责不同，不能拿其中一层冒充全部。
