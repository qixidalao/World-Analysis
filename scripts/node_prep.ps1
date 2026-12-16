# node_prep.ps1 — 准备 engine-v2 的 Node 运行时资产（可离线复用已下载文件）
#
# 0.8.3 起默认引擎改为 **官方 16KB 对齐的 nodejs-mobile 18.20.4-2**
# （npm 包 @comapeo/nodejs-mobile-react-native@18.20.4-2 里的 android/libnode）。
# 旧 v18.20.4 预编译包是 4KB PT_LOAD 对齐，Android 15 16KB 页设备无法加载。
#
# 做五件事：
#   1) 取官方 18.20.4-2 包（npm tarball，缓存到 <CacheDir>\v18.20.4-16k）并解压 libnode；
#      -Version 22.23.2 可指向社区 Node 22 预编译包（AtFlun/nodejs-mobile release 的
#      android-libnode.zip）；也可用 -LibnodeRoot 指向自建的 16KB 对齐 Node 22 产物
#      （scripts/build_node_22_android.sh 的 out_android，结构：bin/<abi>/libnode.so + include/node）；
#   2) 抽出 libnode.so 并 strip，校验 node::Start 仍导出、校验 PT_LOAD 对齐（默认必须 >= 0x4000）；
#   3) 从 NDK 拷 libc++_shared.so（libnode.so 的 DT_NEEDED 依赖）；
#   4) 用 NDK clang++ 编译 JNI 外壳 librou_node.so（NodeNative 符号）；
#   5) 用 esbuild 把 linkedom / node-html-parser 打成单文件 CJS（供 bootstrap.js require）。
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
#   build\node\lib\<abi>\librou_node.so
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a
#   powershell ... -Abi arm64-v8a -Version 22.23.2 -LibnodeRoot C:\path\to\out_android
#   powershell ... -SampleDir ...\fixtures -SiteScript ...\rou.site.js
param(
    [string]$ApkDev = 'C:\Users\one\apkdev',
    [string]$Abi = 'arm64-v8a',
    [string]$Version = '18.20.4-2',
    [string]$CacheDir = '',
    [string]$OutDir = '',
    [string]$Proxy = '',
    [string]$SampleDir = '',
    [string]$SiteScript = '',
    # 本地已解压的 libnode 根目录（含 bin/<abi>/libnode.so 与 include/node）；Node 22 自建产物用
    [string]$LibnodeRoot = '',
    # 允许 4KB 对齐的 libnode（仅调试/模拟器；16KB 页设备会 dlopen 失败）
    [switch]$Allow4K,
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
if (-not (Test-Path $readelf)) { throw "缺少 llvm-readelf: $readelf" }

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
function Get-LibnodeMinLoadAlign([string]$lib) {
    $out = & $readelf -l $lib 2>&1
    $aligns = @()
    foreach ($line in $out) {
        if ("$line" -match '^\s*LOAD\s+') {
            $parts = ("$line".Trim() -split '\s+')
            $last = $parts[$parts.Length - 1]
            if ($last -match '^0x([0-9a-fA-F]+)$') {
                $aligns += [Convert]::ToInt64($matches[1], 16)
            }
        }
    }
    if (-not $aligns.Count) { throw "无法从 llvm-readelf -l 解析 LOAD 对齐: $lib" }
    return ($aligns | Measure-Object -Minimum).Minimum
}

# ---------------- 1) 取得 libnode 根目录（含 bin/<abi>/libnode.so + include/node） ----------------
$libnodeRoot = $LibnodeRoot
$sourceLabel = ''
if ($libnodeRoot) {
    if (-not (Test-Path $libnodeRoot)) { throw "LibnodeRoot 不存在: $libnodeRoot" }
    $sourceLabel = "local:$libnodeRoot"
} elseif ($Version -match '^18\.20\.4') {
    # 官方 16KB 对齐重编（nodejs-mobile 18.20.4-2）
    $pkgCache = Join-Path $CacheDir 'v18.20.4-16k'
    $tgz = Join-Path $pkgCache 'comapeo-nodejs-mobile-react-native-18.20.4-2.tgz'
    $extracted = Join-Path $pkgCache 'package\android\libnode'
    if ($Force -or -not (Test-Path (Join-Path $extracted "bin\$Abi\libnode.so"))) {
        New-Item -ItemType Directory -Force $pkgCache | Out-Null
        if ($Force -or -not (Test-Path $tgz) -or (Get-Item $tgz).Length -lt 50MB) {
            $url = 'https://registry.npmjs.org/@comapeo/nodejs-mobile-react-native/-/nodejs-mobile-react-native-18.20.4-2.tgz'
            Say "[1/5] 下载官方 16KB Node 18.20.4-2: $url"
            if (Test-Path $tgz) { Remove-Item $tgz -Force }
            $cargs = @('-L', '--fail', '--max-time', '900', '-o', $tgz, $url, '-w', 'http=%{http_code} bytes=%{size_download} time=%{time_total}s')
            if ($Proxy) { $cargs = @('--proxy', $Proxy) + $cargs }
            $out = & curl.exe @cargs 2>&1
            $code = $LASTEXITCODE
            Say "      $out"
            if ($code -ne 0 -or -not (Test-Path $tgz)) {
                throw "下载失败 (curl exit=$code, proxy=$Proxy)。可手动把 tarball 放到 $tgz 后重跑。"
            }
        } else {
            Say "[1/5] 复用已下载 $tgz ($([math]::Round((Get-Item $tgz).Length/1MB,1)) MB)"
        }
        if (Test-Path (Join-Path $pkgCache 'package')) { Remove-Item (Join-Path $pkgCache 'package') -Recurse -Force }
        Say '[1/5] 解压 npm tarball（android/libnode）'
        & tar -xzf $tgz -C $pkgCache
        if ($LASTEXITCODE) { throw "tar 解压失败 ($LASTEXITCODE)" }
    } else {
        Say "[1/5] 复用已解压 $extracted"
    }
    if (-not (Test-Path (Join-Path $extracted "bin\$Abi\libnode.so"))) {
        throw "官方 16KB 包里没有 bin/$Abi/libnode.so: $extracted"
    }
    $libnodeRoot = $extracted
    $sourceLabel = "nodejs-mobile 18.20.4-2 (official 16KB, npm @comapeo/nodejs-mobile-react-native)"
} elseif ($Version -match '^22\.') {
    # 社区 Node 22 预编译（AtFlun/nodejs-mobile）。注意：截至 v22.23.2 其预编译仍是 4KB 对齐，
    # 因此默认会在下面的对齐校验处失败；16KB 落地请用 build_node_22_android.sh 自建后传 -LibnodeRoot。
    $pkgCache = Join-Path $CacheDir "v$Version-16k"
    $zip = Join-Path $pkgCache 'android-libnode.zip'
    $extracted = Join-Path $pkgCache 'libnode'
    if ($Force -or -not (Test-Path (Join-Path $extracted "bin\$Abi\libnode.so"))) {
        New-Item -ItemType Directory -Force $pkgCache | Out-Null
        if ($Force -or -not (Test-Path $zip) -or (Get-Item $zip).Length -lt 50MB) {
            $url = "https://github.com/AtFlun/nodejs-mobile/releases/download/v$Version/android-libnode.zip"
            Say "[1/5] 下载 Node $Version 预编译: $url"
            if (Test-Path $zip) { Remove-Item $zip -Force }
            $cargs = @('-L', '--fail', '--max-time', '900', '-o', $zip, $url, '-w', 'http=%{http_code} bytes=%{size_download} time=%{time_total}s')
            if ($Proxy) { $cargs = @('--proxy', $Proxy) + $cargs }
            $out = & curl.exe @cargs 2>&1
            $code = $LASTEXITCODE
            Say "      $out"
            if ($code -ne 0 -or -not (Test-Path $zip)) {
                throw "下载失败 (curl exit=$code, proxy=$Proxy)。可手动放到 $zip 后重跑。"
            }
        } else {
            Say "[1/5] 复用已下载 $zip ($([math]::Round((Get-Item $zip).Length/1MB,1)) MB)"
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $z = [System.IO.Compression.ZipFile]::OpenRead($zip)
        try {
            if (Test-Path $extracted) { Remove-Item $extracted -Recurse -Force }
            foreach ($e in $z.Entries) {
                # 压缩包结构可能是 libnode/bin/... 或 bin/...
                $rel = $e.FullName.Replace('\', '/')
                if ($rel -match '^(libnode/)?(bin/.+|include/.+)$') {
                    $sub = $rel -replace '^libnode/', ''
                    $dest = Join-Path $extracted ($sub.Replace('/', '\'))
                    $dir = Split-Path -Parent $dest
                    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
                    if (-not $e.FullName.EndsWith('/')) {
                        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dest, $true)
                    }
                }
            }
        } finally { $z.Dispose() }
    } else {
        Say "[1/5] 复用已解压 $extracted"
    }
    if (-not (Test-Path (Join-Path $extracted "bin\$Abi\libnode.so"))) {
        throw "Node $Version 包里没有 bin/$Abi/libnode.so: $extracted"
    }
    $libnodeRoot = $extracted
    $sourceLabel = "nodejs-mobile fork $Version (community prebuilt)"
} else {
    throw "不支持的 -Version: $Version（支持 18.20.4-2 / 22.x；或使用 -LibnodeRoot 指定本地产物）"
}

$libSrc = Join-Path $libnodeRoot "bin\$Abi\libnode.so"
$incSrc = Join-Path $libnodeRoot 'include\node'
if (-not (Test-Path $libSrc)) { throw "缺少 libnode.so: $libSrc" }
if (-not (Test-Path $incSrc)) { throw "缺少 Node 头文件: $incSrc" }

# ---------------- 2) strip + 符号/对齐校验 ----------------
$outLib = Join-Path $OutDir "lib\$Abi\libnode.so"
New-Item -ItemType Directory -Force (Split-Path -Parent $outLib) | Out-Null
$rawSize = (Get-Item $libSrc).Length
Copy-Item $libSrc $outLib -Force
& $strip --strip-unneeded $outLib
$stripSize = (Get-Item $outLib).Length
$sym = (& $readelf --dyn-syms $outLib | Select-String '_ZN4node5StartEiPPc')
if (-not $sym) { throw 'strip 后 node::Start 符号丢失' }
$minAlign = Get-LibnodeMinLoadAlign $outLib
$alignHex = '0x' + [Convert]::ToString($minAlign, 16)
if ($minAlign -lt 0x4000 -and -not $Allow4K) {
    throw (("libnode.so PT_LOAD 最小对齐是 {0}（< 0x4000）：16KB 页设备无法加载。来源: {1}。`n" +
           "请用 scripts/build_node_22_android.sh 自建 16KB 对齐版本，或显式加 -Allow4K（仅 4KB 页设备/模拟器）。") -f $alignHex, $sourceLabel)
}
Say ("[2/5] libnode.so {0:N1} MB -> {1:N1} MB (strip)，PT_LOAD 最小对齐 {2}{3}" -f `
    ($rawSize/1MB), ($stripSize/1MB), $alignHex, $(if ($minAlign -ge 0x4000) { '（16KB 兼容）' } else { '（4KB，仅 -Allow4K）' }))

# libc++_shared.so（libnode.so 的 DT_NEEDED）
$cxxSrc = Join-Path $ndk "toolchains\llvm\prebuilt\windows-x86_64\sysroot\usr\lib\$triple\libc++_shared.so"
if (-not (Test-Path $cxxSrc)) { throw "缺少 $cxxSrc" }
$cxxOut = Join-Path $OutDir "lib\$Abi\libc++_shared.so"
Copy-Item $cxxSrc $cxxOut -Force

# ---------------- 3) JNI 外壳 ----------------
$cpp = Join-Path $root 'app\src\main\cpp\rou_node.cpp'
$jniOut = Join-Path $OutDir "lib\$Abi\librou_node.so"
Say "[3/5] 编译 JNI 外壳 -> librou_node.so（NodeNative 符号）"
$ErrorActionPreference = 'Continue'
# JNI 外壳自身也必须 16KB 对齐（NDK 默认还是 4KB；librou_node.so 由 :node 进程 System.loadLibrary 加载）
& $cxx -shared -fPIC -O2 -o $jniOut $cpp -I $incSrc -L (Split-Path -Parent $outLib) -lnode -llog -ldl -lm '-Wl,-z,max-page-size=16384' 2>&1 | ForEach-Object { Write-Host $_ }
$cxxCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($cxxCode) { throw "librou_node.so 编译失败 ($cxxCode)" }
& $strip --strip-unneeded $jniOut
$jniAlign = Get-LibnodeMinLoadAlign $jniOut
if ($jniAlign -lt 0x4000 -and -not $Allow4K) {
    throw ("librou_node.so PT_LOAD 最小对齐是 0x{0}（< 0x4000），16KB 页设备无法加载（检查 -Wl,-z,max-page-size=16384）" -f ([Convert]::ToString($jniAlign, 16)))
}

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
    Say ("[4/5] 样例 HTML: " + ((Get-ChildItem $smp -File).Name -join ', '))
}
if ($SiteScript -and (Test-Path $SiteScript)) {
    $sites = Join-Path $assets 'sites'
    New-Item -ItemType Directory -Force $sites | Out-Null
    Copy-Item $SiteScript (Join-Path $sites 'site.mjs') -Force
    Say ("[4/5] 站点脚本: $SiteScript -> sites/site.mjs")
}

if (-not $SkipBundles) {
    $bundleDir = Join-Path $CacheDir 'bundler'
    New-Item -ItemType Directory -Force $bundleDir | Out-Null
    if (-not (Test-Path (Join-Path $bundleDir 'node_modules\.bin'))) {
        Say '[5/5] 安装 bundler 依赖（esbuild/linkedom/node-html-parser）'
        $pkg = Join-Path $bundleDir 'package.json'
        if (-not (Test-Path $pkg)) {
            '{"name":"rou-node-bundler","private":true,"dependencies":{"esbuild":"^0.24.0","linkedom":"^0.18.15","node-html-parser":"^7.1.0"}}' |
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
Say "引擎来源: $sourceLabel"
Say '产物：' 'Green'
Get-ChildItem $OutDir -Recurse -File | ForEach-Object {
    "  {0,-52} {1,9:N0} KB" -f $_.FullName.Substring($OutDir.Length + 1), ($_.Length / 1KB)
}
