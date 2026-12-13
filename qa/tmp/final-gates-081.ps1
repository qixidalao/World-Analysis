# final-gates-081.ps1 —— 合并版最终门禁与双套断言（输出到 qa/tmp/final-gates-081.log）
$ErrorActionPreference = 'Continue'
$root = 'C:\Users\one\apkdev\wt-081'
Set-Location $root
$fail = 0
function Run($name, [scriptblock]$block) {
  Write-Host ""
  Write-Host "===== $name ====="
  & $block
  $code = $LASTEXITCODE
  if ($code -ne 0) { Write-Host "FAIL($code): $name" -ForegroundColor Red; $script:fail++ }
  else { Write-Host "PASS: $name" -ForegroundColor Green }
}

Run 'view-contract-test (34)' { node qa/view-contract-test.mjs }
Run 'fix-0811-http (16)' { node qa/tmp/fix-0811-http.mjs }
Run 'fix-0812-python (21)' { python qa/tmp/fix-0812-python.py }
Run 'fix-0813-bundle (10)' { node qa/tmp/fix-0813-bundle.mjs }
Run 'fix-0814-import (16)' { node qa/tmp/fix-0814-import.mjs }
Run 'fix-0815-entry (9)' { python qa/tmp/fix-0815-entry.py }
Run 'fix-0816-node-exit (3)' { node qa/tmp/fix-0816-node-exit.mjs }
Run 'fix-0817-ui-static (18)' { node qa/tmp/fix-0817-ui-static.mjs }
Run 'audit-js-syntax' { python scripts/audit-js-syntax.py }
Run 'audit-py-syntax' { python scripts/audit-py-syntax.py }
Run 'audit-encoding' { python scripts/audit-encoding.py }
Run 'audit-cache' { node scripts/audit-cache.js }
Run 'check-docs' { python scripts/check-docs.py }
Run 'context-sync --check' { python scripts/context-sync.py --check }
Run 'audit-info' { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1 }
Run 'qa-all' { powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1 }

Write-Host ""
if ($fail -gt 0) { Write-Host "FINAL GATES FAILED: $fail" -ForegroundColor Red; exit 1 }
Write-Host "FINAL GATES: ALL PASS" -ForegroundColor Green
exit 0
