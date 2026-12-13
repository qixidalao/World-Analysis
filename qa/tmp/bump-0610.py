# -*- coding: utf-8 -*-
# 0.6.9/136 -> 0.6.10/137：版本镜像 + 两份发布记录（SHA 占位，构建后回填）
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


p = r'app\build.gradle'
s = rd(p).replace('versionCode 136', 'versionCode 137').replace("versionName '0.6.9'", "versionName '0.6.10'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="136"', 'android:versionCode="137"').replace('android:versionName="0.6.9"', 'android:versionName="0.6.10"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.9', versionCode: 136", "version: '0.6.10', versionCode: 137")
wr(p, s)

p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.9'", "$expectedVersion = '0.6.10'")
s = s.replace("$expectedCode = '136'", "$expectedCode = '137'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.9 / versionCode 136', '0.6.10 / versionCode 137')
    s = s.replace('SourceVerse-0.6.9', 'SourceVerse-0.6.10')
    s = s.replace('v0.6.9', 'v0.6.10')
    wr(p, s)

notes = ('0.6.10：修复「缓存清理不掉 / 缓存又出问题」。新增 CacheClear 缓存总账：一次清空 = 页面缓存'
         '（IndexedDB sv-cache + 本地页面键）+ 视频分片（IndexedDB rou_hls_v1）+ 图片/WebView HTTP 缓存 + '
         '远程文档正文（sv.docv1，保留镜像偏好）+ 已编译脚本模块（Engine._mods）；等所有层清完再返回，'
         '随后 App.dataChanged([\'sites\',\'cache\',\'all\']) 让主页/浏览/设置同步刷新并立刻归零，'
         '清空前发出的请求在 1.5s 防回填窗口内不会写回。设置-存储改为各层真实字节分项显示'
         '（页面/视频/图片/文档/脚本模块），每项可单独清理；设置根「存储」与主页缓存格读同一份合计，'
         '不再只算 localStorage（所以不再是永远 1.7 KB）。TTL 过期条目现在会真正删除，不再永久占空间。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.9"', '"versionName": "0.6.10"')
    s = s.replace('"versionCode": 136', '"versionCode": 137')
    s = s.replace('v0.6.9/SourceVerse-0.6.9-arm64.apk', 'v0.6.10/SourceVerse-0.6.10-arm64.apk')
    s = s.replace('SourceVerse-0.6.9-arm64.apk', 'SourceVerse-0.6.10-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"').replace("'", "\\'") + '",', s, count=1, flags=re.S)
    wr(p, s)

section = '''## SourceVerse 0.6.10 / 137

修复：缓存清理不掉 / 缓存又出问题。

真因：
  · 设置根「存储」和存储页以前只统计 localStorage（配置/站点/日志），不含 IndexedDB 页面缓存、
    HLS 分片、文档正文、WebView HTTP 缓存 —— 所以装了脚本、抓过网页后仍是 1.7 KB，清完也不归零；
  · 「清理全部缓存」只清 localStorage 页面键 + IndexedDB sv-cache + WebView 缓存，
    漏掉 HLS 分片（上限默认 128 MB）、sv.docv1 文档正文、Engine 已编译脚本模块；
  · TTL 过期条目只「读不到」但不删，永久占空间；
  · 清空后浏览页分页预取/在途请求返回又把旧条目写回，看起来像「清完又回来」。

改动：
  · 新增 `js/cache-clear.js`（`window.CacheClear`）作为缓存总账：
    一次清空 = 页面缓存（IndexedDB sv-cache + 本地页面键）+ 视频分片（rou_hls_v1）+
    图片/WebView HTTP 缓存 + 远程文档正文（sv.docv1，保留镜像偏好/自动跟随开关）+
    已编译脚本模块（Engine._mods）；等异步层全部完成再返回真实释放量。
  · 设置-存储改为各层真实字节求和并分项显示（页面缓存 / 视频分片 / 图片缓存 / 文档缓存 /
    脚本模块），每项可单独清理；本地存储（站点/脚本/收藏/历史/日志）单列并注明不会被清空缓存删除。
  · 设置根「存储」行与主页缓存格改读同一份缓存合计，清空后立刻 0 B。
  · 清空完成广播 `App.dataChanged(['sites','cache','all'])`，并作废 `_covered`、置主页 dirty、
    栈内页 stale → 主页/浏览页重新抓取而不是继续用旧 DOM。
  · `CacheStore`：`gen++` 作废在途写 + 1.5s 防回填窗口；`clear()` 清索引/decoded/队列；
    新增 `pruneExpired(ttlMs)` 真正删除过期条目、`remove(site,url)`、`isHeld()`。
  · 站点级清理（脚本详情 / 设置-站点）改走 `CacheClear.clearSite()`，不再只删 localStorage。
  · 文档：`docs/CACHE.md` 新增「缓存分层清单与清理语义」；`docs/DATA-REFRESH-CONTRACT.md`
    5.3 改为统一入口。

离线自证（`qa/tmp/cache-0610.mjs`，真实 index.html + 真实 IndexedDB，Native 桥为桩）23 项 PASS：
  · 写入 5 层种子（localStorage 5 条 / sv-cache 5 条 / HLS 3 片 / 文档 1 篇 / 模块 1 个）；
  · 点「清理全部缓存」后五层全 0，CacheClear.stats().total=0，释放约 20.7 KB；
  · 设置根「存储」0 B、存储页「缓存占用 0 B（0 项）」、主页缓存格 0 B；
  · 清后 1s 无自动回填，切主页再回来仍 0；第二轮写入→清空仍 0（幂等）；
  · TTL 31 分钟前的条目被 pruneExpired 真删；清后旧页面缓存读不到；
  · 配置/站点/日志/文档镜像偏好保留。

SHA-256（delivery/SourceVerse-0.6.10/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.10 / 137' in s:
        continue
    marker = '## SourceVerse 0.6.9 / 136'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump 0.6.10 done')
