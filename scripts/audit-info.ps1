# 源界 / SourceVerse 信息同步审计
# 用法：pwsh -File scripts/audit-info.ps1
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$repo = Split-Path $PSScriptRoot -Parent
$expectedVersion = '0.3.96'
$expectedCode = '108'
$expectedBrand = '源界'
$expectedEn = 'SourceVerse'
$fail = New-Object System.Collections.Generic.List[string]

function Ok($name, $detail) { Write-Host ("PASS  {0}  {1}" -f $name, $detail) -ForegroundColor Green }
function Bad($name, $detail) { Write-Host ("FAIL  {0}  {1}" -f $name, $detail) -ForegroundColor Red; $fail.Add($name + ': ' + $detail) }

$manifest = Get-Content (Join-Path $repo 'app/src/main/AndroidManifest.xml') -Raw -Encoding UTF8
$gradle = Get-Content (Join-Path $repo 'app/build.gradle') -Raw -Encoding UTF8
$core = Get-Content (Join-Path $repo 'app/src/main/assets/js/core.js') -Raw -Encoding UTF8
$strings = Get-Content (Join-Path $repo 'app/src/main/res/values/strings.xml') -Raw -Encoding UTF8
$readme = Get-Content (Join-Path $repo 'README.md') -Raw -Encoding UTF8
$docIndex = Get-Content (Join-Path $repo 'docs/index.md') -Raw -Encoding UTF8
$releaseDoc = Get-Content (Join-Path $repo 'docs/RELEASE.md') -Raw -Encoding UTF8
$releaseReadme = Get-Content (Join-Path $repo 'releases/README.md') -Raw -Encoding UTF8

if ($manifest -match ('android:versionName="' + [regex]::Escape($expectedVersion) + '"')) { Ok 'manifest.versionName' $expectedVersion } else { Bad 'manifest.versionName' 'not ' + $expectedVersion }
if ($manifest -match ('android:versionCode="' + $expectedCode + '"')) { Ok 'manifest.versionCode' $expectedCode } else { Bad 'manifest.versionCode' 'not ' + $expectedCode }
if ($gradle -match ('versionCode ' + $expectedCode) -and $gradle -match ("versionName '" + [regex]::Escape($expectedVersion) + "'")) { Ok 'gradle.version' ($expectedVersion + '/' + $expectedCode) } else { Bad 'gradle.version' 'mismatch' }
if ($core -match ("version: '" + [regex]::Escape($expectedVersion) + "', versionCode: " + $expectedCode)) { Ok 'core.fallbackVersion' ($expectedVersion + '/' + $expectedCode) } else { Bad 'core.fallbackVersion' 'mismatch' }
if ($strings -match ('<string name="app_name">' + [regex]::Escape($expectedBrand) + '</string>')) { Ok 'launcher.name' $expectedBrand } else { Bad 'launcher.name' 'not ' + $expectedBrand }
if ($strings -match ('<string name="app_name_en">' + [regex]::Escape($expectedEn) + '</string>')) { Ok 'app_name_en' $expectedEn } else { Bad 'app_name_en' 'not ' + $expectedEn }

foreach ($pair in @(
  @('README.md', $readme),
  @('docs/index.md', $docIndex),
  @('docs/RELEASE.md', $releaseDoc),
  @('releases/README.md', $releaseReadme)
)) {
  if ($pair[1] -match [regex]::Escape($expectedVersion) -and $pair[1] -match [regex]::Escape($expectedEn)) { Ok ('docs.' + $pair[0]) ($expectedVersion + ' / ' + $expectedEn) }
  else { Bad ('docs.' + $pair[0]) 'missing version or brand' }
}

# 版本镜像：两个 version.json 也必须跟 manifest 一致（否则「审计全绿但版本号没改」）
foreach ($vf in @('docs/version.json', 'releases/version.json')) {
  $vp = Join-Path $repo $vf
  if (-not (Test-Path $vp)) { Bad ('json.' + $vf) 'missing'; continue }
  try {
    $j = Get-Content $vp -Raw -Encoding UTF8 | ConvertFrom-Json
    $jv = [string]$j.versionName
    $jc = [string]$j.versionCode
    if ($jv -eq $expectedVersion -and $jc -eq $expectedCode) { Ok ('json.' + $vf) ($jv + '/' + $jc) }
    else { Bad ('json.' + $vf) ($jv + '/' + $jc + ' != ' + $expectedVersion + '/' + $expectedCode) }
  } catch { Bad ('json.' + $vf) 'parse error' }
}

# 下载链接版本：README / docs/index.md 里的 releases/download/vX.Y.Z 必须等于当前版本
$linkFiles = @((Join-Path $repo 'README.md'), (Join-Path $repo 'docs/index.md'))
$badLinks = @()
foreach ($lf in $linkFiles) {
  if (-not (Test-Path $lf)) { continue }
  $tx = Get-Content $lf -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($tx, 'releases/download/v([0-9]+\.[0-9]+\.[0-9]+)/')) {
    if ($m.Groups[1].Value -ne $expectedVersion) { $badLinks += ((Split-Path $lf -Leaf) + ' -> v' + $m.Groups[1].Value) }
  }
}
if ($badLinks.Count -gt 0) { Bad 'docs.downloadLinks' ($badLinks -join ', ') }
else { Ok 'docs.downloadLinks' ('all v' + $expectedVersion) }
# 旧品牌残留（审计文档本身会引用旧名，排除）
$scan = Get-ChildItem (Join-Path $repo 'app/src/main'), (Join-Path $repo 'docs'), (Join-Path $repo 'README.md') -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Extension -in '.js', '.html', '.md', '.xml', '.css', '.yml' -and $_.FullName -notmatch '\\docs\\(AUDIT|MINDMAP)\.md$' }
$stale = $scan | Select-String -Pattern '界析|World Breath|世界之息|WorldBreath' -SimpleMatch:$false
# 明确技术保留项不扫描
$stale = $stale | Where-Object { $_.Line -notmatch 'engines\.jiexi|/pub/jiexi/|rouparser\.' }
if ($stale) { Bad 'stale.brand' (($stale | ForEach-Object { $_.Path.Replace($repo + '\','') + ':' + $_.LineNumber }) -join ', ') }
else { Ok 'stale.brand' 'none' }

# 本地 Markdown 链接
$broken = @()
Get-ChildItem (Join-Path $repo 'docs'), (Join-Path $repo 'README.md') -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Extension -in '.md', '.html' } |
  ForEach-Object {
    $base = Split-Path $_.FullName -Parent
    $text = Get-Content $_.FullName -Raw
    foreach ($m in [regex]::Matches($text, '\]\(([^)]+)\)')) {
      $u = $m.Groups[1].Value.Trim()
      if ($u -match '^(#|https?://|mailto:)') { continue }
      $target = ($u -split '#')[0]
      if (-not $target) { continue }
      $q = [IO.Path]::GetFullPath((Join-Path $base $target))
      if (-not (Test-Path $q)) { $broken += ($_.FullName.Replace($repo + '\','') + ' -> ' + $u) }
    }
  }
if ($broken.Count -eq 0) { Ok 'local.links' 'all targets exist' } else { Bad 'local.links' ($broken -join '; ') }
# UTF-8 integrity: no replacement characters in project text.
$replacement = [char]0xFFFD
$encBad = @()
Get-ChildItem (Join-Path $repo 'app/src/main'), (Join-Path $repo 'docs'), (Join-Path $repo 'README.md'), (Join-Path $repo 'scripts') -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Extension -in '.js', '.html', '.md', '.xml', '.css', '.yml', '.ps1' } |
  ForEach-Object {
    $txt = Get-Content $_.FullName -Raw -Encoding UTF8
    if ($txt.Contains($replacement)) { $encBad += $_.FullName.Replace($repo + '\','') }
  }
if ($encBad.Count -eq 0) { Ok 'encoding.utf8' 'no replacement characters' } else { Bad 'encoding.utf8' ($encBad -join ', ') }

# 思维导图（可选）：文件存在时才校验版本/包名；文档清理后不再强制要求
$mmMdPath = Join-Path $repo 'docs/MINDMAP.md'
$mmHtmlPath = Join-Path $repo 'docs/mindmap.html'
if (Test-Path $mmMdPath) {
  $mmMd = Get-Content $mmMdPath -Raw -Encoding UTF8
  if ($mmMd -match [regex]::Escape($expectedVersion) -and $mmMd -match [regex]::Escape($expectedCode) -and $mmMd -match [regex]::Escape('com.rou.parser')) {
    Ok 'mindmap.md' ($expectedVersion + ' / ' + $expectedCode)
  } else {
    Bad 'mindmap.md' 'version/code/package missing'
  }
}
if (Test-Path $mmHtmlPath) {
  $mmHtml = Get-Content $mmHtmlPath -Raw -Encoding UTF8
  if ($mmHtml -match [regex]::Escape($expectedVersion) -and $mmHtml -match [regex]::Escape($expectedCode) -and $mmHtml -match [regex]::Escape('com.rou.parser')) {
    Ok 'mindmap.html' ($expectedVersion + ' / ' + $expectedCode)
  } else {
    Bad 'mindmap.html' 'version/code/package missing'
  }
}

Write-Host ''
if ($fail.Count -gt 0) {
  Write-Host ("AUDIT FAILED: {0} issue(s)" -f $fail.Count) -ForegroundColor Red
  exit 1
}
Write-Host ("AUDIT PASSED: {0} / {1} / {2}" -f $expectedBrand, $expectedVersion, $expectedCode) -ForegroundColor Green

