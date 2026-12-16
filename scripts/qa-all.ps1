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

Step '文档旧契约术语清理（0.8.1 纯容器）' {
  & node qa/tmp/docs-legacy.mjs $root
}

Step '功能代码旧机制清理（0.7.x 内置页/旧解析器残留）' {
  & node qa/tmp/legacy-code.mjs $root
}

Step '模块清单/页面路由审计（audit-modules）' {
  & python scripts/audit-modules.py
}

Step '编码审计（UTF-8 / 乱码）' {
  & python scripts/audit-encoding.py
}

Step '文档一致性（check-docs）' {
  & python scripts/check-docs.py
}

Step '上下文同步（context-sync）' {
  & python scripts/context-sync.py --check
}

Step 'blocks 清单 / Python 构建器 / BLOCKS.md 同步（生成器幂等 + 渲染等价）' {
  & node qa/tmp/blocks-doc-sync.mjs $root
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

Step 'Python 站点 id 映射一致性（0.9.1）' {
  & node qa/tmp/py-id-mapping.mjs $root
}

Step '同步桥大负载断言（HLS/大正文/Cache 阈值与文件通道，0.8.3）' {
  & node qa/tmp/sync-bridge-large.mjs
}

Step '旧 WebView zip 导入降级（纯 JS inflate / 边界 / 炸弹）' {
  & node qa/tmp/zip-fallback.mjs $root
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

# 站点脚本热更新（与 App 资源热更新无关；docs/SITE-UPDATE.md）
# 覆盖：双入口/冲突矩阵、三模式全链路、条件请求、网络健壮性、安全替换、回滚、
#       本地 HTTP 端到端（清单/zip/304/编译失败）、Node/Python 同名桥。
Step '站点脚本热更新（API/冲突矩阵/模式/条件/回滚/网络/端到端/Node/Python）' {
  $suFail = 0
  foreach ($su in @(
    'qa/tmp/site-update-api.mjs',
    'qa/tmp/site-update-modes.mjs',
    'qa/tmp/site-update-conditional.mjs',
    'qa/tmp/site-update-rollback.mjs',
    'qa/tmp/site-update-network.mjs',
    'qa/tmp/site-update-server.mjs',
    'qa/tmp/site-update-node.mjs'
  )) {
    Write-Host ("  -> " + $su)
    & node $su
    if ($LASTEXITCODE -ne 0) { $suFail++; Write-Host ("  FAIL " + $su) -ForegroundColor Red }
  }
  Write-Host '  -> qa/tmp/site-update-py.py'
  & python qa/tmp/site-update-py.py
  if ($LASTEXITCODE -ne 0) { $suFail++; Write-Host '  FAIL qa/tmp/site-update-py.py' -ForegroundColor Red }
  if ($suFail -gt 0) { Write-Host ("站点脚本热更新断言失败 " + $suFail + " 项") -ForegroundColor Red }
  $global:LASTEXITCODE = if ($suFail -gt 0) { 1 } else { 0 }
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

Step 'engine-v2 :node DOM 库加载（Intl=none 模拟，Node 18）' {
  $assets = Join-Path $root 'build/node/assets/node'
  $node18 = 'C:\Users\one\apkdev\node-runtime\node18\node.exe'
  if (Test-Path $node18) {
    & $node18 qa/tmp/node-dom-load.mjs --assets $assets
  } else {
    & node qa/tmp/node-dom-load.mjs --assets $assets
  }
}

Step 'engine-v2 Node 独立进程/16KB（host JVM + 源码，0.8.3）' {
  & node qa/node-isolation-test.mjs
}

Step 'engine-v2 Node 进程重启 IPC（host Node，0.8.3）' {
  & node qa/node-process-ipc-test.mjs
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
