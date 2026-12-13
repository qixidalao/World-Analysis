# -*- coding: utf-8 -*-
# 回填 0.6.10 三包 SHA-256 与 debug 包信息
import io, os

root = r'C:\Users\one\apkdev\wt-060'
sha = '''1127FAA3246BB9E25C373077F216317726F64EA9DEE709F071AA298ACEA78D2D  SourceVerse-0.6.10-arm64.apk
569CB64B4E345E3B1D70BA4B242067A34CB7F7ADE4D0FBAFA554F5391B2A993F  SourceVerse-0.6.10-x86_64.apk
F3115522DA3F96F55A3647C24126DF3D6AFFC02B85604F47F3F53A03CBFB2EB6  SourceVerse-0.6.10-lean.apk'''
debug = '''C:\\Users\\one\\apkdev\\wt-060\\qa-dbg-0610.apk
sha256  6BB68DF1238A2B03542E0AE3BAE594FEF3398F7B08CA295315E6322AC451E1EB  (28,208,530 B)
aapt2   versionCode 137 / versionName 0.6.10 / application-debuggable
assets/js/cache-clear.js sha256 = fc02296dbee80bd74fe9852ed398d6190dcf2afb4d9541cd4a81709dcd9f9139（与三包/源码一致）
assets/js/pages/settings-storage.js sha256 = def2677770e8500bc1708a75c950e6abc0b9c4e48da43da2811c566fc571545a'''

files = [
    os.path.join(root, r'docs\RELEASE.md'),
    os.path.join(root, r'releases\README.md'),
    os.path.join(root, r'qa\HANDOFF-0.6.10.md'),
    r'C:\Users\one\apkdev\delivery\SourceVerse-0.6.10\README.md',
]
for p in files:
    if not os.path.exists(p):
        print('MISS', p)
        continue
    s = io.open(p, encoding='utf-8').read()
    before = s
    s = s.replace('{{SHA256}}', sha).replace('{{DEBUG}}', debug)
    if s != before:
        io.open(p, 'w', encoding='utf-8', newline='').write(s)
        print('updated', p)
    else:
        print('no placeholder', p)
