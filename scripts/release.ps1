# release.ps1 — 源界发布打包/校验串联（不负责上传）
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Version 1.10.132 -Code 188 -NoBuild
#   powershell ... -Version 1.10.132 -Code 188 -Build
#   powershell ... -Version 1.10.132 -Code 188 -NoBuild -OutDir C:\tmp\sv-delivery
param(
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][int]$Code,
    [string]$SourceApkDir = 'C:\Users\one\apkdev\projects\rou_apk',
    [string]$OutDir = '',
    [switch]$Build,
    [switch]$NoBuild,
    [switch]$NoVerify,
    [string]$Repo = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if (-not $Repo) { $Repo = Split-Path $PSScriptRoot -Parent }
if (-not $OutDir) { $OutDir = Join-Path $env:USERPROFILE "Downloads\SourceVerse-$Version-delivery" }

function Die($msg) { Write-Host "FAIL $msg" -ForegroundColor Red; exit 1 }
function Ok($msg) { Write-Host "PASS $msg" -ForegroundColor Green }

# 1. 源版本必须匹配
$manifest = Get-Content (Join-Path $Repo 'app/src/main/AndroidManifest.xml') -Raw -Encoding UTF8
if ($manifest -notmatch ('android:versionName="' + [regex]::Escape($Version) + '"')) { Die "manifest versionName != $Version" }
if ($manifest -notmatch ('android:versionCode="' + $Code + '"')) { Die "manifest versionCode != $Code" }
Ok "source version $Version/$Code"

# 2. 可选构建三包
$apks = @(
    "SourceVerse-$Version-arm64.apk",
    "SourceVerse-$Version-x86_64.apk",
    "SourceVerse-$Version-lean.apk"
)
if ($Build) {
    $staging = $SourceApkDir
    robocopy (Join-Path $Repo 'app/src/main') (Join-Path $staging 'app/src/main') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    $env:APKDEV_KS_PASS = $env:APKDEV_KS_PASS
    if (-not $env:APKDEV_KS_PASS) { Die 'APKDEV_KS_PASS is not set' }
    Push-Location $staging
    try {
        & powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -MinSdk 24 -TargetSdk 34 -OutName $apks[0] | Select-String 'OK  ->'
        if ($LASTEXITCODE -ne 0) { Die 'arm64 build failed' }
        & powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -WithPython -PyAbi x86_64 -PyVersion 3.14 -MinSdk 24 -TargetSdk 34 -OutName $apks[1] | Select-String 'OK  ->'
        if ($LASTEXITCODE -ne 0) { Die 'x86_64 build failed' }
        & powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -MinSdk 23 -TargetSdk 34 -OutName $apks[2] | Select-String 'OK  ->'
        if ($LASTEXITCODE -ne 0) { Die 'lean build failed' }
    } finally { Pop-Location }
    Ok 'builds complete'
}

# 3. 校验三包存在、版本、ABI
$aapt = 'C:\Users\one\apkdev\tools\android-sdk\build-tools\35.0.0\aapt2.exe'
foreach ($name in $apks) {
    $p = Join-Path $SourceApkDir $name
    if (-not (Test-Path $p)) { Die "missing $p" }
    $badging = (& $aapt dump badging $p 2>$null | Out-String)
    if ($badging -notmatch ("versionCode='" + $Code + "'") -or $badging -notmatch ("versionName='" + [regex]::Escape($Version) + "'")) {
        Die "$name version mismatch"
    }
    Ok "$name version $Version/$Code"
}

# 4. 交付目录
if (Test-Path $OutDir) { Remove-Item $OutDir -Recurse -Force }
New-Item -ItemType Directory -Force $OutDir | Out-Null
foreach ($name in $apks) { Copy-Item (Join-Path $SourceApkDir $name) (Join-Path $OutDir $name) -Force }
Copy-Item (Join-Path $Repo 'docs/TEST_EVIDENCE.md') (Join-Path $OutDir 'TEST_EVIDENCE.md') -Force
$old = Join-Path $env:USERPROFILE 'Downloads\SourceVerse-1.10.131-delivery'
if (Test-Path $old) {
    Get-ChildItem $old -File -Include '*.parser.js', '*.parser.py' | Copy-Item -Destination $OutDir -Force
}

$lines = @()
foreach ($name in $apks) {
    $h = (Get-FileHash (Join-Path $OutDir $name) -Algorithm SHA256).Hash
    $lines += "$h  $name"
}
# UTF8 无 BOM，避免 verify-release 只读到 2 条
[IO.File]::WriteAllText((Join-Path $OutDir 'SHA256SUMS.txt'), (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
Ok "delivery $OutDir"

$delivery = @"
# 源界 / SourceVerse $Version / $Code

- 构建：build.ps1（aapt2/javac/d8/apksigner）
- 三包：arm64 / x86_64 / lean
- SHA256SUMS.txt 无 BOM
- 本文件由 scripts/release.ps1 生成

## 校验

``````
python scripts/verify-release.py v$Version --dir $OutDir
``````
"@
[IO.File]::WriteAllText((Join-Path $OutDir 'DELIVERY.md'), $delivery, (New-Object Text.UTF8Encoding($false)))

# 5. 串联校验
if (-not $NoVerify) {
    if (-not $env:GITHUB_TOKEN) { Write-Host 'WARN GITHUB_TOKEN empty，跳过 GitHub 资产校验' -ForegroundColor Yellow }
    else {
        Push-Location $Repo
        try {
            & python scripts/verify-release.py "v$Version" --dir $OutDir
            if ($LASTEXITCODE -ne 0) { Die 'verify-release failed' }
            Ok 'verify-release passed'
        } finally { Pop-Location }
    }
}
Ok "release package ready: $Version/$Code"
