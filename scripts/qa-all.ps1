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

Step 'Node 退出语义门禁（0.8.1）' {
  & node scripts/lint-node-exit.js
}

Step '缓存审计（越界访问 / 死代码 / 缓存地图，0.7.0）' {
  & node scripts/audit-cache.js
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
