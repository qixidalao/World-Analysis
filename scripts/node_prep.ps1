# node_prep.ps1 — 准备 engine-v2 的 Node 运行时资产（可离线复用已下载文件）
#
# 做四件事：
#   1) 下载 nodejs-mobile v18.20.4 的 Android 预编译包（官方 release，含 libnode.so per ABI）；
#   2) 抽出 libnode.so 并 strip（去掉 .debug_* 段，59.6MB -> ~47MB），校验 node::Start 仍导出；
#   3) 从 NDK 拷 libc++_shared.so（libnode.so 的 DT_NEEDED 依赖）；
#   4) 用 esbuild 把 linkedom / node-html-parser 打成单文件 CJS（供 bootstrap.js require）。
#
# 产出目录（默认 build\node，由 build.ps1 -WithNode 使用，不入库）：
#   build\node\assets\node\bootstrap.js
#   build\node\assets\node\sanitize.js
#   build\node\assets\node\lib\linkedom.cjs
#   build\node\assets\node\lib\nhp.cjs
#   build\node\assets\node\samples\*.html   （可选，来自 -SampleDir）
#   build\node\assets\node\sites\site.js   （可选，来自 -SiteScript）
#   build\node\lib\<abi>\libnode.so
#   build\node\lib\<abi>\libc++_shared.so
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a
#   powershell ... -SampleDir C:\Users\one\apkdev\private\sites-2026-12-12\selftest\fixtures `
#                  -SiteScript C:\Users\one\apkdev\private\sites-2026-12-12\rou\dist\rou.site.js
param(
    [string]$ApkDev = 'C:\Users\one\apkdev',
    [string]$Abi = 'arm64-v8a',
    [string]$Version = '18.20.4',
    [string]$CacheDir = '',
    [string]$OutDir = '',
    [string]$Proxy = '',
    [string]$SampleDir = '',
    [string]$SiteScript = '',
    [switch]$Force,
    [switch]$SkipBundles
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
if (-not $CacheDir) { $CacheDir = Join-Path $ApkDev 'node-runtime' }
if (-not $OutDir) { $OutDir = Join-Path $root 'build\node' }
if (-not $Proxy) {
    if ($env:HTTPS_PROXY) { $Proxy = $env:HTTPS_PROXY }
    elseif ($env:HTTP_PROXY) { $Proxy = $env:HTTP_PROXY }
    else { $Proxy = 'http://127.0.0.1:7890' }
}

$sdk = Join-Path $ApkDev 'tools\android-sdk'
$ndkRoot = Join-Path $sdk 'ndk'
if (-not (Test-Path $ndkRoot)) { throw "缺少 NDK: $ndkRoot" }
$ndk = (Get-ChildItem $ndkRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$llvmBin = Join-Path $ndk 'toolchains\llvm\prebuilt\windows-x86_64\bin'
$strip = Join-Path $llvmBin 'llvm-strip.exe'
$readelf = Join-Path $llvmBin 'llvm-readelf.exe'
if (-not (Test-Path $strip)) { throw "缺少 llvm-strip: $strip" }

$triple = switch ($Abi) {
    'arm64-v8a' { 'aarch64-linux-android' }
    'armeabi-v7a' { 'arm-linux-androideabi' }
    'x86_64' { 'x86_64-linux-android' }
    'x86' { 'i686-linux-android' }
    default { throw "不支持的 ABI: $Abi" }
}
$cxxAbi = switch ($Abi) {
    'arm64-v8a' { 'aarch64-linux-android23-clang++.cmd' }
    'armeabi-v7a' { 'armv7a-linux-androideabi23-clang++.cmd' }
    'x86_64' { 'x86_64-linux-android23-clang++.cmd' }
    'x86' { 'i686-linux-android23-clang++.cmd' }
}
$cxx = Join-Path $llvmBin $cxxAbi
if (-not (Test-Path $cxx)) { throw "缺少 clang++: $cxx" }

New-Item -ItemType Directory -Force $CacheDir, $OutDir | Out-Null
$env:TEMP = Join-Path $CacheDir 'tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force $env:TEMP | Out-Null

function Say($m, $c = 'Cyan') { Write-Host $m -ForegroundColor $c }

# ---------------- 1) 预编译包 ----------------
$zip = Join-Path $CacheDir "nodejs-mobile-v$Version-android.zip"
$url = "https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v$Version/nodejs-mobile-v$Version-android.zip"
if ($Force -or -not (Test-Path $zip) -or (Get-Item $zip).Length -lt 10MB) {
    Say "[1/4] 下载 $url"
    Say "      proxy=$Proxy"
    if (Test-Path $zip) { Remove-Item $zip -Force }
    $args = @('-L', '--fail', '--max-time', '900', '-o', $zip, $url, '-w', 'http=%{http_code} bytes=%{size_download} time=%{time_total}s')
    if ($Proxy) { $args = @('--proxy', $Proxy) + $args }
    $out = & curl.exe @args 2>&1
    $code = $LASTEXITCODE
    Say "      $out"
    if ($code -ne 0 -or -not (Test-Path $zip)) {
        throw "下载失败 (curl exit=$code, proxy=$Proxy, url=$url)。可手动放到 $zip 后重跑。"
    }
} else {
    Say "[1/4] 复用已下载 $zip ($([math]::Round((Get-Item $zip).Length/1MB,1)) MB)"
}

$extract = Join-Path $CacheDir "v$Version"
$libSrc = Join-Path $extract "bin\$Abi\libnode.so"
$incSrc = Join-Path $extract 'include\node'
if ($Force -or -not (Test-Path $libSrc) -or -not (Test-Path $incSrc)) {
    Say "[2/4] 解压 bin/$Abi + include"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $z = [System.IO.Compression.ZipFile]::OpenRead($zip)
    try {
        foreach ($e in $z.Entries) {
            if ($e.FullName -like "bin/$Abi/*" -or $e.FullName -like 'include/*') {
                $dest = Join-Path $extract ($e.FullName.Replace('/', '\'))
                $dir = Split-Path -Parent $dest
                if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
                [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest, $true)
            }
        }
    } finally { $z.Dispose() }
}
if (-not (Test-Path $libSrc)) { throw "包里没有 bin/$Abi/libnode.so" }

# ---------------- 2) strip + 校验 ----------------
$outLib = Join-Path $OutDir "lib\$Abi\libnode.so"
New-Item -ItemType Directory -Force (Split-Path -Parent $outLib) | Out-Null
$rawSize = (Get-Item $libSrc).Length
Copy-Item $libSrc $outLib -Force
& $strip --strip-unneeded $outLib
$stripSize = (Get-Item $outLib).Length
$sym = (& $readelf --dyn-syms $outLib | Select-String '_ZN4node5StartEiPPc')
if (-not $sym) { throw 'strip 后 node::Start 符号丢失' }
Say ("[3/4] libnode.so {0:N1} MB -> {1:N1} MB (strip)" -f ($rawSize/1MB), ($stripSize/1MB))

# libc++_shared.so（libnode.so 的 DT_NEEDED）
$cxxSrc = Join-Path $ndk "toolchains\llvm\prebuilt\windows-x86_64\sysroot\usr\lib\$triple\libc++_shared.so"
if (-not (Test-Path $cxxSrc)) { throw "缺少 $cxxSrc" }
$cxxOut = Join-Path $OutDir "lib\$Abi\libc++_shared.so"
Copy-Item $cxxSrc $cxxOut -Force

# ---------------- 3) JNI 外壳 ----------------
$cpp = Join-Path $root 'app\src\main\cpp\rou_node.cpp'
$jniOut = Join-Path $OutDir "lib\$Abi\librou_node.so"
Say "[3/4] 编译 JNI 外壳 -> librou_node.so"
$ErrorActionPreference = 'Continue'
& $cxx -shared -fPIC -O2 -o $jniOut $cpp -I $incSrc -L (Split-Path -Parent $outLib) -lnode -llog -ldl -lm 2>&1 | ForEach-Object { Write-Host $_ }
$cxxCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($cxxCode) { throw "librou_node.so 编译失败 ($cxxCode)" }
& $strip --strip-unneeded $jniOut

# ---------------- 4) JS 资产 ----------------
$assets = Join-Path $OutDir 'assets\node'
New-Item -ItemType Directory -Force $assets, (Join-Path $assets 'lib') | Out-Null
# 仓库自带的通用 demo（无私有站点内容）；随后再用 -SampleDir/-SiteScript 覆盖
$srcAssets = Join-Path $root 'app\src\main\assets\node'
# 顶层 .js 全拷（bootstrap.js 的 require('./sanitize.js') 等模块依赖必须一起进 build 资产）
Get-ChildItem $srcAssets -Filter *.js -File | Copy-Item -Destination $assets -Force
foreach ($sub in @('samples', 'sites')) {
    $srcSub = Join-Path $srcAssets $sub
    if (Test-Path $srcSub) {
        $dstSub = Join-Path $assets $sub
        New-Item -ItemType Directory -Force $dstSub | Out-Null
        Copy-Item (Join-Path $srcSub '*') $dstSub -Force
    }
}

if ($SampleDir -and (Test-Path $SampleDir)) {
    $smp = Join-Path $assets 'samples'
    New-Item -ItemType Directory -Force $smp | Out-Null
    Get-ChildItem $SampleDir -Filter *.html | ForEach-Object {
        Copy-Item $_.FullName $smp -Force
    }
    Say ("[4/4] 样例 HTML: " + ((Get-ChildItem $smp -File).Name -join ', '))
}
if ($SiteScript -and (Test-Path $SiteScript)) {
    $sites = Join-Path $assets 'sites'
    New-Item -ItemType Directory -Force $sites | Out-Null
    Copy-Item $SiteScript (Join-Path $sites 'site.mjs') -Force
    Say ("[4/4] 站点脚本: $SiteScript -> sites/site.mjs")
}

if (-not $SkipBundles) {
    $bundleDir = Join-Path $CacheDir 'bundler'
    New-Item -ItemType Directory -Force $bundleDir | Out-Null
    if (-not (Test-Path (Join-Path $bundleDir 'node_modules\.bin'))) {
        Say '[4/4] 安装 bundler 依赖（esbuild/linkedom/node-html-parser）'
        $pkg = Join-Path $bundleDir 'package.json'
        if (-not (Test-Path $pkg)) {
            '{"name":"rou-node-bundler","private":true,"dependencies":{"esbuild":"^0.24.0","linkedom":"^0.18.15","node-html-parser":"^7.0.1"}}' |
                Set-Content $pkg -Encoding UTF8
        }
        $env:HTTPS_PROXY = $Proxy
        $env:HTTP_PROXY = $Proxy
        & npm install --prefix $bundleDir --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE) { throw "npm install 失败 ($LASTEXITCODE)" }
    }
    $esbuild = Join-Path $bundleDir 'node_modules\@esbuild\win32-x64\esbuild.exe'
    if (-not (Test-Path $esbuild)) { throw "缺少 esbuild: $esbuild" }
    $bundles = @(
        @{ pkg = 'linkedom'; out = 'linkedom.cjs' },
        @{ pkg = 'node-html-parser'; out = 'nhp.cjs' }
    )
    # esbuild 把进度写 stderr；Windows PowerShell 5.1 会把原生命令的 stderr 当错误记录，
    # 在 ErrorActionPreference=Stop 下直接终止脚本（实际产物已生成）。这里显式降级并检查退出码。
    foreach ($b in $bundles) {
        $outFile = Join-Path $assets ("lib\" + $b.out)
        $ErrorActionPreference = 'Continue'
        & $esbuild --bundle --minify --platform=node --target=node18 --format=cjs `
            "--outfile=$outFile" (Join-Path $bundleDir ("node_modules\" + $b.pkg)) 2>&1 | ForEach-Object { Write-Host $_ }
        $esCode = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($esCode) { throw "esbuild $($b.pkg) 失败 ($esCode)" }
        Say ("       {0,-12} {1,7:N0} KB" -f $b.out, ((Get-Item $outFile).Length/1KB))
    }
}

# ---------------- 汇总 ----------------
Say ''
Say '产物：' 'Green'
Get-ChildItem $OutDir -Recurse -File | ForEach-Object {
    "  {0,-52} {1,9:N0} KB" -f $_.FullName.Substring($OutDir.Length + 1), ($_.Length / 1KB)
}
