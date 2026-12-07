# auto-verify.ps1 — 自动轮询 Android 设备，设备上线后安装最终包并跑 rou-mcp smoke。
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/auto-verify.ps1
#   powershell ... -Attempts 240 -IntervalSec 10
# 轮询次数会写入交付目录 AUTO_VERIFY.md；成功/失败都留下最后状态。
param(
    [int]$Attempts = 120,
    [int]$IntervalSec = 15,
    [string]$Serial = '127.0.0.1:16384',
    [string]$Delivery = 'C:\Users\one\Downloads\SourceVerse-1.10.86-delivery'
)

$ErrorActionPreference = 'Continue'
$adb = 'C:\Users\one\apkdev\tools\android-sdk\platform-tools\adb.exe'
$repo = 'C:\Users\one\apkdev\repo-World-Analysis'
$report = Join-Path $Delivery 'AUTO_VERIFY.md'
$deliveryApk = {
    param($abi)
    if ($abi -match 'arm64|aarch64') { Join-Path $Delivery 'SourceVerse-1.10.86-arm64.apk' }
    elseif ($abi -match 'x86_64') { Join-Path $Delivery 'SourceVerse-1.10.86-x86_64.apk' }
    else { Join-Path $Delivery 'SourceVerse-1.10.86-lean.apk' }
}

function Log([string]$line) {
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    $line = "[$ts] $line"
    Write-Output $line
    Add-Content -Path $report -Value $line -Encoding UTF8
}

function Device-Line {
    $lines = @(& $adb devices 2>$null)
    foreach ($l in $lines) {
        if ($l -match '^(\S+)\s+device\s*$') { return $Matches[1] }
    }
    return $null
}

function Try-Connect {
    try { & $adb connect $Serial 2>&1 | Out-Null } catch { }
    Start-Sleep -Milliseconds 700
}

$baseCount = 0
if (Test-Path $report) {
    $baseCount = @(Select-String -Path $report -Pattern '轮询 #([0-9]+)' -AllMatches | ForEach-Object { $_.Matches.Count }).Count
} else {
    Set-Content -Path $report -Value "# 自动验收轮询`n" -Encoding UTF8
}
Log "开始轮询：serial=$Serial attempts=$Attempts interval=${IntervalSec}s（已有 $baseCount 次）"
$count = 0
$online = $null

for ($i = 1; $i -le $Attempts; $i++) {
    $count = $baseCount + $i
    $online = Device-Line
    if (-not $online) {
        Try-Connect
        $online = Device-Line
    }
    $shown = if ($online) { $online } else { '离线' }
    Log "轮询 #$count：设备=$shown"
    if ($online) { break }
    if ($i -lt $Attempts) { Start-Sleep -Seconds $IntervalSec }
}

if (-not $online) {
    Log "轮询结束：$count 次后设备仍离线。未安装、未运行 smoke。"
    Log "需要：重新开启无线调试或接入 USB，然后重跑 scripts/auto-verify.ps1。"
    exit 2
}

Log "设备上线：$online（轮询 $count 次）"
& $adb -s $online wait-for-device | Out-Null
$abi = (& $adb -s $online shell getprop ro.product.cpu.abi 2>$null).Trim()
$rel = (& $adb -s $online shell getprop ro.build.version.release 2>$null).Trim()
$model = (& $adb -s $online shell getprop ro.product.model 2>$null).Trim()
Log "设备信息：ABI=$abi Android=$rel model=$model"
$apk = & $deliveryApk $abi
if (-not (Test-Path $apk)) {
    Log "找不到 APK：$apk"
    exit 3
}

Log "安装：$apk"
$inst = & $adb -s $online install -r $apk 2>&1
$inst | ForEach-Object { Log "install: $_" }
if ($LASTEXITCODE -ne 0) {
    Log "安装失败。"
    exit 4
}

# 尝试用 root 写 webview_debug=true；失败不伪造成功。
$root = & $adb -s $online root 2>&1
Start-Sleep -Seconds 2
$uid = (& $adb -s $online shell stat -c '%u:%g' /data/data/com.rou.parser 2>$null).Trim()
if ($uid -match '^\d+:\d+$') {
    $xml = '<?xml version="1.0" encoding="utf-8" standalone="yes" ?><map><boolean name="webview_debug" value="true" /></map>'
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($xml))
    & $adb -s $online shell "mkdir -p /data/data/com.rou.parser/shared_prefs; echo $b64 | base64 -d > /data/data/com.rou.parser/shared_prefs/rou_native.xml; chown $uid /data/data/com.rou.parser/shared_prefs/rou_native.xml" 2>$null | Out-Null
    Log "已尝试写入 webview_debug=true（root）"
} else {
    Log "无 root 权限，无法自动打开 CDP；如 smoke 失败请在 设置→关于→外部调试（CDP） 手动开启。"
}

& $adb -s $online shell am force-stop com.rou.parser 2>$null | Out-Null
& $adb -s $online shell am start -n com.rou.parser/.MainActivity 2>$null | Out-Null
Start-Sleep -Seconds 5

$appPid = (& $adb -s $online shell pidof com.rou.parser 2>$null).Trim()
if ($appPid) {
    & $adb -s $online forward --remove tcp:9222 2>$null | Out-Null
    & $adb -s $online forward tcp:9222 localabstract:webview_devtools_remote_$appPid 2>$null | Out-Null
    Log "pid=$appPid，forward 9222 已建立"
}

$smoke = Join-Path $repo 'tools\rou-mcp\test\smoke.mjs'
if (-not (Test-Path $smoke)) {
    Log "找不到 smoke：$smoke"
    exit 5
}
Log "运行 rou-mcp smoke：$smoke"
$out = & node $smoke 2>&1
$out | ForEach-Object { Log "smoke: $_" }
if ($LASTEXITCODE -eq 0 -and (($out -join "`n") -match '20/20 passed')) {
    Log "自动验收通过：轮询 $count 次，API smoke 20/20。"
    exit 0
}
Log "smoke 未通过（轮询 $count 次）；保留报告，停止自动流程。"
exit 6
