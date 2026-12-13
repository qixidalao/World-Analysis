# qa-all.ps1 —— 一条命令跑完所有本地质量门禁
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1 -Shots   # 额外跑界面快照
#
# 包含：
#   1) 版本/文档一致性审计（scripts/audit-info.ps1）
#   2) 主题契约（对比度、token 覆盖）scripts/test-theme-contract.js
#   3) 设计规范门禁（按钮高度/字号阶梯/z-index/组件硬编码色）scripts/lint-design.js --strict
#   4) 可选：界面快照（headless Edge，需本机装了 Edge）qa/ui-shot.mjs
# 任一项失败即退出码 1，便于每轮收口时一眼判断能不能发。
param(
  [switch]$Shots,
  [string]$Viewports = '375x747'
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$fail = 0

function Step($name, $block) {
  Write-Host ""
  Write-Host "=== $name ===" -ForegroundColor Cyan
  & $block
  if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL: $name" -ForegroundColor Red
    $script:fail++
  } else {
    Write-Host "OK: $name" -ForegroundColor Green
  }
}

Step '版本与文档审计' {
  & powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1
}

Step '主题契约（对比度/token）' {
  & node scripts/test-theme-contract.js
}

Step '设计规范门禁' {
  & node scripts/lint-design.js --strict
}

Step '原生下拉门禁（0.6.8）' {
  & node scripts/lint-native-select.js
}

Step '站点脚本防泄漏（私有脚本禁止入库）' {
  & node scripts/audit-site-scripts.js $root
}

Step 'Node 退出语义门禁（0.8.1）' {
  & node scripts/lint-node-exit.js
}

Step '缓存审计（越界访问 / 死代码 / 缓存地图，0.7.0）' {
  & node scripts/audit-cache.js
}

Step 'JS syntax (node --check)' {
  & python scripts/audit-js-syntax.py
}

Step '视图契约（纯容器 / 无 render 空态，headless Edge）' {
  & node qa/view-contract-test.mjs
}

Step 'Python syntax (py_compile)' {
  & python scripts/audit-py-syntax.py
}

Step 'engine-v2 dispatch (headless)' {
  & node qa/runtime-dispatch-test.mjs
}

Step 'engine-v2 Python adapter (headless)' {
  & python qa/test-runtime-py.py
}

Step 'engine-v2 16KB page gate (host JVM)' {
  $jdk = 'C:\Users\one\apkdev\tools\jdk17'
  $javac = Join-Path $jdk 'bin/javac.exe'
  $java = Join-Path $jdk 'bin/java.exe'
  if (-not (Test-Path $javac)) { $javac = 'javac' }
  if (-not (Test-Path $java)) { $java = 'java' }
  $out = Join-Path $root 'build/qa-pagesize'
  New-Item -ItemType Directory -Force $out | Out-Null
  & $javac -encoding UTF-8 -d $out (Join-Path $root 'app/src/main/java/com/rou/parser/runtime/PageSizeGate.java') (Join-Path $root 'qa/PageSizeGateTest.java')
  if ($LASTEXITCODE -eq 0) {
    & $java -cp $out com.rou.parser.runtime.PageSizeGateTest
  }
}

Step 'engine-v2 Node runtime (headless, Node 18)' {
  $assets = Join-Path $root 'build/node/assets/node'
  $bootstrap = Join-Path $assets 'bootstrap.js'
  if (-not (Test-Path $bootstrap)) {
    Write-Host 'build/node assets missing; running scripts/node_prep.ps1 -Abi arm64-v8a' -ForegroundColor Yellow
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts/node_prep.ps1') -Abi arm64-v8a
  }
  if (-not (Test-Path $bootstrap)) {
    Write-Host 'FAIL: cannot prepare build/node assets' -ForegroundColor Red
    $global:LASTEXITCODE = 1
  } else {
    $node18 = 'C:\Users\one\apkdev\node-runtime\node18\node.exe'
    if (Test-Path $node18) {
      & $node18 qa/node-runtime-host-test.mjs --assets $assets
    } else {
      & node qa/node-runtime-host-test.mjs --assets $assets
    }
  }
}

if ($Shots) {
  Step '界面快照（headless Edge）' {
    & node qa/ui-shot.mjs $Viewports
  }
}

Write-Host ""
if ($fail -gt 0) {
  Write-Host "QA FAILED: $fail 项未通过" -ForegroundColor Red
  Pop-Location
  exit 1
}
Write-Host "QA PASSED: 全部通过" -ForegroundColor Green
Pop-Location
exit 0
