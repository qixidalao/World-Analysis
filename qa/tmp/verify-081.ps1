# verify-081.ps1 —— 0.8.1 三包 + debug 内容/签名/版本核验
$ErrorActionPreference = 'Stop'
$dir = 'C:\Users\one\apkdev\wt-node\delivery\SourceVerse-0.8.1'
$aapt2 = 'C:\Users\one\apkdev\tools\android-sdk\build-tools\35.0.0\aapt2.exe'
$signer = 'C:\Users\one\apkdev\tools\android-sdk\build-tools\35.0.0\apksigner.bat'
$py = @'
import sys, zipfile, hashlib, json
apk = sys.argv[1]
z = zipfile.ZipFile(apk)
names = z.namelist()
out = {
  'entries': len(names),
  'node_alpine': any(n == 'assets/node/bootstrap.js' for n in names),
  'libnode': [n for n in names if n.endswith('libnode.so')],
  'librou_node': [n for n in names if n.endswith('librou_node.so')],
  'chaquopy': [n for n in names if 'chaquopy' in n][:3],
  'python_stdlib': any(n.startswith('assets/chaquopy/') for n in names),
  'assets_js_view': 'assets/js/view.js' in names,
  'assets_js_pages': [n for n in names if n in ('assets/js/pages/browse.js','assets/js/pages/list.js','assets/js/pages/detail.js','assets/js/pages/search.js')],
  'sha256': hashlib.sha256(open(apk,'rb').read()).hexdigest().upper(),
  'bytes': len(open(apk,'rb').read()),
}
print(json.dumps(out))
'@
$py | Out-File -FilePath (Join-Path $env:TEMP 'apkver.py') -Encoding UTF8
$files = @('SourceVerse-0.8.1-arm64.apk','SourceVerse-0.8.1-x86_64.apk','SourceVerse-0.8.1-lean.apk','qa-dbg-081.apk')
foreach ($f in $files) {
  $p = Join-Path $dir $f
  Write-Host "===== $f ====="
  & python (Join-Path $env:TEMP 'apkver.py') $p
  & $aapt2 dump badging $p 2>&1 | Select-String -Pattern '^package:|application-debuggable|native-code' | ForEach-Object { "  " + $_.Line }
  & $signer verify -v $p 2>&1 | Select-String -Pattern 'Verified using' | ForEach-Object { "  " + $_.Line }
}
