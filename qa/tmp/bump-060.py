import io, os, re

root = r'C:\Users\one\apkdev\wt-060'

def sub(rel, pairs):
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8') as f:
        s = f.read()
    for a, b in pairs:
        if a not in s:
            print('MISS', rel, repr(a)[:70])
        s = s.replace(a, b)
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(s)
    print('OK', rel)

sub(r'app\build.gradle', [('versionCode 126', 'versionCode 128'), ("versionName '0.5.4'", "versionName '0.6.0'")])
sub(r'app\src\main\AndroidManifest.xml', [('android:versionCode="126"', 'android:versionCode="128"'),
                                          ('android:versionName="0.5.4"', 'android:versionName="0.6.0"')])
sub(r'app\src\main\assets\js\core.js', [("version: '0.5.4', versionCode: 126", "version: '0.6.0', versionCode: 128")])
sub(r'scripts\audit-info.ps1', [("$expectedVersion = '0.5.4'", "$expectedVersion = '0.6.0'"),
                                ("$expectedCode = '126'", "$expectedCode = '128'")])
sub(r'README.md', [('0.5.4 / versionCode 126', '0.6.0 / versionCode 128'),
                   ('SourceVerse-0.5.4', 'SourceVerse-0.6.0'), ('v0.5.4', 'v0.6.0')])
sub(r'docs\index.md', [('0.5.4 / versionCode 126', '0.6.0 / versionCode 128'),
                       ('SourceVerse-0.5.4', 'SourceVerse-0.6.0'), ('v0.5.4', 'v0.6.0')])

notes = ('0.6.0：内置站点调试器（DevTools）。JS 站点走 CDP 真断点（LocalSocket + WebSocket，App 内面板），'
         'Python 站点走 sys.settrace；统一面板支持行断点、继续/步过/步入/步出、作用域变量、调用栈、帧内求值。'
         '默认关闭，开发者选项开启；Python 仍保留 print + 阶段断点。真机实测通过。')
for rel in (r'docs\version.json', r'releases\version.json'):
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8') as f:
        s = f.read()
    s = s.replace('"versionName": "0.5.4"', '"versionName": "0.6.0"')
    s = s.replace('"versionCode": 126', '"versionCode": 128')
    s = s.replace('https://github.com/qixidalao/World-Analysis/releases/download/v0.5.4/SourceVerse-0.5.4-arm64.apk',
                  'https://github.com/qixidalao/World-Analysis/releases/download/v0.6.0/SourceVerse-0.6.0-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    s = s.replace('"at": "2026-12-13"', '"at": "2026-12-13"')
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(s)
    print('OK notes', rel)

# RELEASE / releases README 的标题与目录先改；哈希等出包后再填
for rel in (r'docs\RELEASE.md', r'releases\README.md'):
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8') as f:
        s = f.read()
    s = s.replace('## SourceVerse 0.5.4 / 126', '## SourceVerse 0.6.0 / 128')
    s = s.replace('delivery/SourceVerse-0.5.4/', 'delivery/SourceVerse-0.6.0/')
    s = s.replace('SourceVerse-0.5.4-arm64.apk', 'SourceVerse-0.6.0-arm64.apk')
    s = s.replace('SourceVerse-0.5.4-x86_64.apk', 'SourceVerse-0.6.0-x86_64.apk')
    s = s.replace('SourceVerse-0.5.4-lean.apk', 'SourceVerse-0.6.0-lean.apk')
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(s)
    print('OK', rel)
