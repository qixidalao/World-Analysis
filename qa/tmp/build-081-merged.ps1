# build-081-merged.ps1 —— 0.8.1/160 合并版三包 + debug（真实发布 keystore）
$ErrorActionPreference = 'Stop'
$root = 'C:\Users\one\apkdev\wt-081'
$delivery = 'C:\Users\one\apkdev\delivery\SourceVerse-0.8.1'
New-Item -ItemType Directory -Force $delivery | Out-Null
$env:APKDEV_KS_PASS = 'qa123456'
$env:JAVA_HOME = 'C:\Users\one\apkdev\tools\jdk17'
$env:Path = (Join-Path $env:JAVA_HOME 'bin') + ';' + $env:Path
$ks = 'C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks'

function Build-One($name, [string[]]$extra) {
  Write-Host "===== BUILD $name ====="
  $out = Join-Path $root $name
  if (Test-Path $out) { Remove-Item $out -Force }
  $args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $root 'build.ps1'),
    '-KeystorePath', $ks, '-OutName', $name) + $extra
  & powershell @args
  if ($LASTEXITCODE -ne 0) { throw "build failed: $name ($LASTEXITCODE)" }
  if (-not (Test-Path $out)) { throw "missing output: $out" }
  Copy-Item $out (Join-Path $delivery $name) -Force
  if (Test-Path ($out + '.idsig')) { Copy-Item ($out + '.idsig') (Join-Path $delivery ($name + '.idsig')) -Force }
  Write-Host ("OK {0} -> {1}" -f $name, $delivery)
}

Build-One 'SourceVerse-0.8.1-arm64.apk' @('-WithNode', '-NodeAbi', 'arm64-v8a', '-WithPython', '-PyAbi', 'arm64-v8a', '-PyVersion', '3.14')
Build-One 'SourceVerse-0.8.1-x86_64.apk' @('-WithNode', '-NodeAbi', 'x86_64', '-WithPython', '-PyAbi', 'x86_64', '-PyVersion', '3.14')
Build-One 'SourceVerse-0.8.1-lean.apk' @()
Build-One 'qa-dbg-081.apk' @('-WithNode', '-NodeAbi', 'arm64-v8a', '-WithPython', '-PyAbi', 'arm64-v8a', '-PyVersion', '3.14', '-Debuggable')

Write-Host ''
Write-Host '===== SHA256 ====='
Get-ChildItem $delivery -Filter *.apk | ForEach-Object {
  $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
  Write-Host ($h + '  ' + $_.Name + '   (' + $_.Length + ' B)')
}
Write-Host 'BUILD ALL DONE'
