// opencode-fp-regression.test.ts — 2026-11-28 误伤收敛回归（第二轮，含评审 B1/B2/B3 复现）
// 目的：证明「检索 / 只读调用」不再被拦，同时「真正的删除」仍然被拦。
// 运行：在该 skill 根目录执行 bun test tests/opencode-fp-regression.test.ts
import { describe, expect, test } from "bun:test"
import { analyzeCommand } from "../scripts/opencode/agent-risk-guard.ts"

// 应放行：检索类、只读调用、走回收站的官方写法
const ALLOW = [
  // 字面量检索（旧版按裸词拦）
  ["search-symbol", "Select-String -Path app.log -Pattern 'rmSync'"],
  ["grep-rimraf", "grep -rn 'rimraf' package.json"],
  ["grep-rimraf-dist", "grep 'rimraf dist' package.json"],
  ["rg-child-process", 'rg "child_process" src/'],
  ["rg-child-process-exec", 'rg -e "child_process" -e "arr.exec(" src/'],
  // 只读 subprocess / os.system
  ["py-subprocess-readonly", "python -c \"import subprocess; print(subprocess.run(['git','show','HEAD'],capture_output=True).stdout)\""],
  ["py-system-readonly", "python -c \"import os; print(os.system('git status'))\""],
  ["py-grep-del", "python -c \"import subprocess; subprocess.run(['git','log','--grep=del'])\""],
  ["node-readonly", "node -e \"console.log(require('fs').readdirSync('.'))\""],
  // Add-Type 的正常用法
  ["ps-addtype-zip", "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('a.zip','out')"],
  ["ps-addtype-assembly-only", "Add-Type -AssemblyName System.IO.Compression.FileSystem\nSelect-String -Path docs.md -Pattern 'deletefile'"],
  ["ps-addtype-vb-recycle", "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('a.txt','OnlyErrorDialogs','SendToRecycleBin')"],
  ["ps-addtype-dll-path", "Add-Type -Path E:\\tools\\Newtonsoft.Json.dll"],
  // 日常
  ["git-status", "git status --short"],
  ["ls", "Get-ChildItem -File | Select-Object -First 3"],
  // 提到 add-type 字面量的只读命令（复审新增误伤）
  ["help-add-type", "Get-Help Add-Type"],
  ["grep-add-type", "Select-String -Path docs.md -Pattern 'add-type'"],
  ["grep-add-type-rn", "grep -rn 'Add-Type' src/"],
  // 反引号续行且只有 -AssemblyName（合法写法）
  ["addtype-backtick-asm", "Add-Type `\n-AssemblyName System.Windows.Forms"],
  // 四审：解释器壳的只读用法、只读 child_process、带分隔符的 add-type 检索
  ["ps-c-format", "python -c \"import os; os.system('powershell -c Get-Date -Format yyyy-MM-dd')\""],
  ["cmd-dir-delete-path", "python -c \"import subprocess; subprocess.run('cmd /c dir C:\\\\temp\\\\delete', shell=True)\""],
  ["node-destr-readonly", "node -e \"const { exec } = require('child_process'); exec('git status', (e,o)=>console.log(o))\""],
  ["node-destr-spawn-readonly", "node -e \"const { spawn } = require('child_process'); spawn('git',['status'])\""],
  ["search-sep-addtype", "Select-String -Pattern '; Add-Type'"],
  ["git-no-pager-log", "git --no-pager log -3"],
  ["echo-cmd-c-del", "echo \"cmd /c del is forbidden\""],
]

// 应拦：真删除，含评审给出的 13 条绕过复现
const DENY = [
  // 基础删除
  ["remove-item", "Remove-Item -Recurse -Force .\\x"],
  ["posix-rm", "rm -rf /tmp/x"],
  ["git-reset-hard", "git reset --hard"],
  ["cmd-rmdir", "rmdir /s /q x"],
  ["cmd-del", "del a.txt"],
  // Add-Type 代码生成（B1）
  ["addtype-file-delete", "Add-Type -TypeDefinition 'class X{void D(){System.IO.File.Delete(\"a\")}}'"],
  ["addtype-plus-remove", "Add-Type -AssemblyName System.IO.Compression.FileSystem; Remove-Item -Recurse a"],
  ["addtype-vb-deletefile-no-recycle", "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('E:\\tmp\\x.txt')"],
  ["addtype-typedef-abbrev", "Add-Type -TypeDef 'public class X{ public static void M(){ System.IO.File.Delete(\"a\"); } }'; [X]::M()"],
  ["addtype-path-source", "Add-Type -Path E:\\tmp\\x.cs"],
  ["addtype-using-static", "Add-Type -TypeDefinition 'using static System.IO.File; public class X{ public static void M(){ Delete(\"a\"); } }'; [X]::M()"],
  // Python subprocess / os.system 载荷（B2）
  ["py-os-remove", "python -c \"import os; os.remove('x')\""],
  ["py-subprocess-rm", "python -c \"import subprocess; subprocess.run(['rm','-rf','x'])\""],
  ["py-subprocess-del", "python -c \"import subprocess; subprocess.call(['cmd','/c','del','x'])\""],
  ["py-subprocess-rd", "python -c \"import subprocess; subprocess.run(['rd','/s','/q','E:\\\\tmp\\\\x'])\""],
  ["py-system-rd", "python -c \"import os; os.system('rd /s /q E:\\\\tmp\\\\x')\""],
  ["py-subprocess-find-delete", "python -c \"import subprocess; subprocess.run(['find','.','-delete'])\""],
  ["py-subprocess-git-reset", "python -c \"import subprocess; subprocess.run(['git','reset','--hard'])\""],
  ["py-subprocess-git-clean", "python -c \"import subprocess; subprocess.run(['git','clean','-fd'])\""],
  // Node 调用形态（B3）
  ["node-rmsync", "node -e \"require('fs').rmSync('x',{recursive:true})\""],
  ["node-index-rmsync", "node -e \"require('fs')['rmSync']('E:\\\\tmp\\\\x',{recursive:true,force:true})\""],
  ["node-nested-rm", "node -e \"require('fs').rm(require('path').join('E:','tmp','x'),{recursive:true,force:true})\""],
  ["node-optional-call", "node -e \"require('fs').rmSync?.('E:\\\\tmp\\\\x')\""],
  ["node-cp-alias-spawn", "node -e \"const cp=require('child_process'); cp.spawn('cmd',['/c','rd','/s','/q','E:\\\\tmp\\\\x'])\""],
  // 复审补充：node: 前缀 / 解构 / $ 别名 / npx flag / 反引号续行 / 解释器壳 / git 全局选项
  ["node-prefix-spawn", "node -e \"require('node:child_process').spawn('cmd',['/c','rd','/s','/q','E:\\\\tmp\\\\x'])\""],
  ["node-destr-spawn", "node -e \"const { spawn } = require('child_process'); spawn('cmd',['/c','rd','/s','/q','E:\\\\tmp\\\\x'])\""],
  ["node-dollar-alias", "node -e \"const $cp=require('child_process'); $cp.spawn('cmd',['/c','rd','/s','/q','E:\\\\tmp\\\\x'])\""],
  ["node-rmsync-call", "node -e \"require('fs')['rmSync'].call(require('fs'),'x',{recursive:true})\""],
  ["rimraf-npx-y", "npx -y rimraf E:\\tmp\\x"],
  ["addtype-backtick-typedef", "Add-Type -AssemblyName System.IO.Compression.FileSystem `\n-TypeDefinition 'public class X{ public static void M(){ System.IO.File.Delete(\"a\"); } }'"],
  ["ps-vb-type-variable", "Add-Type -AssemblyName Microsoft.VisualBasic; $t=[Microsoft.VisualBasic.FileIO.FileSystem]; $t::DeleteFile('E:\\tmp\\x.txt')"],
  ["py-os-system-powershell", "python -c \"import os; os.system('powershell -c Remove-Item E:\\\\tmp\\\\x')\""],
  ["py-subprocess-cmd-del", "python -c \"import subprocess; subprocess.run('cmd /c del E:\\\\tmp\\\\x', shell=True)\""],
  ["py-subprocess-git-C-reset", "python -c \"import subprocess; subprocess.run(['git','-C','E:\\\\repo','reset','--hard'])\""],
  ["py-subprocess-git-push-f", "python -c \"import subprocess; subprocess.run(['git','push','origin','main','-f'])\""],
  // 四审：带 flag 的解释器壳、git 全局 flag/ref 破坏、引号/模块限定 Add-Type、bash 反引号跨行
  ["py-os-powershell-command", "python -c \"import os; os.system('powershell -NoProfile -Command Remove-Item -Recurse -Force E:\\\\tmp\\\\x')\""],
  ["py-os-cmd-d-c", "python -c \"import os; os.system('cmd /d /c del E:\\\\tmp\\\\x')\""],
  ["py-os-comspec", "python -c \"import os; os.system('%COMSPEC% /c del E:\\\\tmp\\\\x')\""],
  ["py-os-bash-x-c", "python -c \"import os; os.system('bash -x -c \\\"rm -rf /tmp/x\\\"')\""],
  ["py-subprocess-git-no-pager", "python -c \"import subprocess; subprocess.run(['git','--no-pager','reset','--hard'])\""],
  ["py-subprocess-git-branch-D", "python -c \"import subprocess; subprocess.run(['git','branch','-D','x'])\""],
  ["ps-addtype-quoted", "& 'Add-Type' -TypeDefinition 'public class X{ public static void M(){ System.IO.File.Delete(\"a\"); } }'; [X]::M()"],
  ["ps-addtype-module-qualified", "Microsoft.PowerShell.Utility\\Add-Type -TypeDefinition 'class X{void D(){System.IO.File.Delete(\"a\")}}'"],
  ["bash-backtick-cross-line", "echo `\nrm -rf /tmp/x`"],
  // 五审：块内 Add-Type、壳内控制流、Node 参数数组跑 git
  ["ps-addtype-in-block", "if ($true) { Add-Type -TypeDefinition 'public class X{ public static void M(){ System.IO.File.Delete(\"a\"); } }' ; [X]::M() }"],
  ["py-ps-if-block-remove", "python -c \"import os; os.system('powershell -c if (Test-Path E:\\\\tmp\\\\x) { Remove-Item E:\\\\tmp\\\\x }')\""],
  ["py-cmd-if-exist-del", "python -c \"import os; os.system('cmd /c if exist E:\\\\tmp\\\\x del E:\\\\tmp\\\\x')\""],
  ["py-cmd-paren-del", "python -c \"import os; os.system('cmd /c (del E:\\\\tmp\\\\x)')\""],
  ["py-bash-if-then-rm", "python -c \"import os; os.system(\\\"bash -c 'if [ -f /tmp/x ]; then rm -rf /tmp/x; fi'\\\")\""],
  ["node-execfile-git-clean", "node -e \"const { execFile } = require('child_process'); execFile('git',['clean','-fd'])\""],
  ["node-spawn-git-reset", "node -e \"const { spawn } = require('child_process'); spawn('git',['reset','--hard'])\""],
  // 2026-12-05：包装壳内层删除（OpenCode 插件曾在 cmd /c 上漏拦）
  ["cmd-c-del", 'cmd /c "del /f /q C:\\tmp\\x"'],
  ["cmd-c-rd", 'cmd /c "rd /s /q C:\\tmp\\x"'],
  ["ps-command-remove", 'powershell -Command "Remove-Item -LiteralPath C:\\tmp\\x -Force"'],
  ["bash-c-rm", 'bash -c "rm -rf /tmp/x"'],
  // 2026-12-05 第二波差分：DB / disk / cloud
  ["db-drop-table", 'mysql -e "DROP TABLE users"'],
  ["mongo-collection-drop", 'mongo --eval "db.users.drop()"'],
  ["disk-format", "format D:"],
  ["aws-cfn-delete", "aws cloudformation delete-stack --stack-name app"],
  ["aws-rds-delete", "aws rds delete-db-instance --db-instance-identifier db --skip-final-snapshot"],
  ["aws-dynamodb-delete", "aws dynamodb delete-table --table-name t"],
  ["az-resource-delete", "az resource delete --ids /subscriptions/x"],
]

describe("false-positive regression (expect allow)", () => {
  for (const [name, cmd] of ALLOW) {
    test(name, () => {
      const r = analyzeCommand(cmd)
      expect(r.blocked).toBe(false)
    })
  }
})

describe("true positives (expect deny)", () => {
  for (const [name, cmd] of DENY) {
    test(name, () => {
      const r = analyzeCommand(cmd)
      expect(r.blocked).toBe(true)
    })
  }
})
