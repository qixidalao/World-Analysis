# -*- coding: utf-8 -*-
# 0.6.8/135 -> 0.6.9/136：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


p = r'app\build.gradle'
s = rd(p).replace('versionCode 135', 'versionCode 136').replace("versionName '0.6.8'", "versionName '0.6.9'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="135"', 'android:versionCode="136"').replace('android:versionName="0.6.8"', 'android:versionName="0.6.9"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.8', versionCode: 135", "version: '0.6.9', versionCode: 136")
wr(p, s)

p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.8'", "$expectedVersion = '0.6.9'")
s = s.replace("$expectedCode = '135'", "$expectedCode = '136'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.8 / versionCode 135', '0.6.9 / versionCode 136')
    s = s.replace('SourceVerse-0.6.8', 'SourceVerse-0.6.9')
    s = s.replace('v0.6.8', 'v0.6.9')
    wr(p, s)

notes = ('0.6.9：日志窗新增「最小化」。标题栏「—」按钮：悬浮形态收成约 88x36 胶囊（未读数字 badge，'
         '无未读显示 ≡），抽屉形态收成底部 44px 细条（日志 · N 条 · 站点名）；再点恢复原形态/位置/滚动位置并清零未读。'
         '最小化只占自身小区域，页面正常操作，日志继续进缓冲并累计未读。胶囊 role=button、aria-label、Enter/Space 展开。'
         '状态按站点存 sv.logwin.min.<站点id>，重开仍收起。SV.log.open() 从最小化先展开并清记忆；SV.log(msg) 自动打开尊重记忆；'
         'SV.log.close() 是关闭不是最小化。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.8"', '"versionName": "0.6.9"')
    s = s.replace('"versionCode": 135', '"versionCode": 136')
    s = s.replace('v0.6.8/SourceVerse-0.6.8-arm64.apk', 'v0.6.9/SourceVerse-0.6.9-arm64.apk')
    s = s.replace('SourceVerse-0.6.8-arm64.apk', 'SourceVerse-0.6.9-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

section = '''## SourceVerse 0.6.9 / 136

新增：日志窗「最小化」。

标题栏「—」按钮（关闭 × 左边）：
  · 悬浮形态（`floating:true`）→ 约 88×36 小胶囊，固定在原窗口附近；有未读显示数字 badge，
    无未读显示 `≡` 图标；
  · 抽屉形态（`floating:false`）→ 底部 44px 细条，显示「日志 · N 条 · 站点名」；
  · 再点胶囊/细条 → 恢复原形态、原位置、原滚动位置，未读清零；
  · 最小化只占自身小区域，页面正常滚动/点击；日志继续进缓冲，未读数递增；
  · 胶囊 `role="button"`、`tabindex="0"`、`aria-label="展开日志面板 · N 条未读"`，Enter/Space 展开；
  · 状态按站点记在 `localStorage: sv.logwin.min.<站点id>`（'1' 收起 / '0' 展开），重开 App 仍收起。

API 关系：
  · `SV.log.open()` / `SV.console()` 显式打开：从最小化**先展开**，并清除最小化记忆；
  · `SV.log('msg')` 自动打开：尊重站点记忆，最小化过就继续显示胶囊/细条；
  · `SV.log.close()`：关闭（隐藏胶囊/细条和面板），**不是最小化**；下次 open() 正常展开。

离线自证（qa/tmp/logwin-069.mjs，真实 index.html）24 项 PASS：
  · 悬浮点— → 收起 + 胶囊/role/aria/0 未读/尺寸；胶囊外元素可命中（不遮挡页面）；
  · 最小化写入 while-min → 未读 1、badge；点胶囊恢复、未读清零、日志还在、滚动位置恢复；
  · 抽屉点— → 44px 细条 + 「日志 · N 条 · 站点」；点细条恢复抽屉；
  · 按站点记忆：demo 收起、other 默认展开、回 demo 自动打开仍收起、未读>0；
  · 显式 open() 展开并清记忆；close() 同时隐藏面板与胶囊，close 后 open 正常。

文档：DEBUG-LOG.md 补「最小化（0.6.9）」小节与 open/close 语义。

SHA-256（delivery/SourceVerse-0.6.9/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.9 / 136' in s:
        continue
    marker = '## SourceVerse 0.6.8 / 135'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump 0.6.9 done')
