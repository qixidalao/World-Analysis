# release.ps1 —— 发版一式三包（带门禁预检）
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -SkipQA     # 跳过预检（不建议）
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Debuggable # 出调试包（CDP 用）
#
# 做四件事：
#   1) 预检：scripts/qa-all.ps1（版本审计 + 主题契约 + 设计门禁），任何一项失败直接退出
#   2) 构建：arm64（含 Python）/ x86_64（含 Python）/ lean（无 Python）
#   3) 归集：复制到 C:\Users\one\apkdev\delivery\SourceVerse-<ver>\（含 sites\ 与 README）
#   4) 打印三包 SHA-256，便于和 RELEASE 记录对齐
param(
  [switch]$SkipQA,
  [switch]$Debuggable,
  [string]$Keystore = 'C:\Users\one\apkdev\qa\shadow'
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$fail = 0

function Get-Version {
  $m = Select-String -Path 'app/src/main/AndroidManifest.xml' -Pattern 'android:versionName="([^"]+)"'
  if (-not $m) { throw '读不到 versionName' }
  return $m.Matches[0].Groups[1].Value
}

$ver = Get-Version
Write-Host "发版预检：版本 $ver" -ForegroundColor Cyan

if (-not $SkipQA) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1
  if ($LASTEXITCODE -ne 0) {
    Write-Host '预检未通过，终止发版。' -ForegroundColor Red
    Pop-Location
    exit 1
  }
}

if (-not $env:APKDEV_KS_PASS) {
  Write-Host '缺少环境变量 APKDEV_KS_PASS（签名口令），终止。' -ForegroundColor Red
  Pop-Location
  exit 1
}

$builds = @(
  @{ Abi = 'arm64-v8a'; WithPy = $true; Name = "SourceVerse-$ver-arm64.apk" },
  @{ Abi = 'x86_64'; WithPy = $true; Name = "SourceVerse-$ver-x86_64.apk" },
  @{ Abi = $null; WithPy = $false; Name = "SourceVerse-$ver-lean.apk" }
)

$produced = @()
foreach ($b in $builds) {
  Write-Host ""
  Write-Host "构建 $($b.Name)" -ForegroundColor Cyan
  $args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'build.ps1', '-ApkDev', $Keystore, '-OutName', $b.Name)
  if ($b.WithPy) {
    $args += @('-WithPython', '-PyAbi', $b.Abi, '-PyVersion', '3.14', '-MinSdk', '24', '-TargetSdk', '34')
if (-not $b.Lean) { $args += @('-WithNode', '-NodeAbi', $b.Abi) }
  } else {
    $args += @('-MinSdk', '23', '-TargetSdk', '34')
  }
  if ($Debuggable) { $args += '-Debuggable' }
  & powershell @args
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $b.Name)) {
    Write-Host "构建失败：$($b.Name)" -ForegroundColor Red
    $fail++
    continue
  }
  $produced += $b.Name
}

if ($produced.Count -lt $builds.Count) {
  Write-Host ''
  Write-Host "只有 $($produced.Count)/$($builds.Count) 个包构建成功，终止归集。" -ForegroundColor Red
  Pop-Location
  exit 1
}

$dest = "C:\Users\one\apkdev\delivery\SourceVerse-$ver"
New-Item -ItemType Directory -Force -Path $dest, (Join-Path $dest 'sites') | Out-Null
Copy-Item "SourceVerse-$ver-*.apk" $dest -Force
$sites = 'C:\Users\one\apkdev\qa\sites'
if (Test-Path $sites) {
  Get-ChildItem $sites -Filter 'site*' -File | ForEach-Object { Copy-Item $_.FullName (Join-Path $dest 'sites') -Force }
}
if (Test-Path 'releases/README.md') { Copy-Item 'releases/README.md' (Join-Path $dest 'README.md') -Force }

Write-Host ''
Write-Host "已归集到 $dest" -ForegroundColor Green
Write-Host 'SHA-256:'
foreach ($f in $produced) {
  $h = (Get-FileHash $f -Algorithm SHA256).Hash
  Write-Host ("  {0}  {1}" -f $h, $f)
}

Pop-Location
if ($fail -gt 0) { exit 1 } else { exit 0 }
