# -*- coding: utf-8 -*-
# 0.6.10/137 -> 0.6.11/138：版本镜像 + 发布记录（SHA 占位）
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


p = r'app\build.gradle'
s = rd(p).replace('versionCode 137', 'versionCode 138').replace("versionName '0.6.10'", "versionName '0.6.11'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="137"', 'android:versionCode="138"').replace('android:versionName="0.6.10"', 'android:versionName="0.6.11"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.10', versionCode: 137", "version: '0.6.11', versionCode: 138")
wr(p, s)

p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.10'", "$expectedVersion = '0.6.11'")
s = s.replace("$expectedCode = '137'", "$expectedCode = '138'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.10 / versionCode 137', '0.6.11 / versionCode 138')
    s = s.replace('SourceVerse-0.6.10', 'SourceVerse-0.6.11')
    s = s.replace('v0.6.10', 'v0.6.11')
    wr(p, s)

notes = ('0.6.11：缓存代码模块化 + 一致性修复。把页面/索引/HLS/文档/模块/WebView 六层缓存收敛到 '
         'js/cache/（idb/memory/policy/persist/docs/stats/events/index 单一入口 Cache.*），'
         '删除 cache-store.js/cache-clear.js 两套旧实现和 localStorage 页面键读写死代码；'
         '正文与索引同一事务、写失败不留索引、读到脏索引自愈；写队列+代际号让 set/clear 不交错，'
         '空闲写先 drain 再统计，清理先等在途事务再清库；「上次分类 B」改为 sv.ui.lastList.<站点> 的 '
         'UI 状态，清缓存不删但缓存 miss 必重新 GET；新增 scripts/audit-cache.js（越界访问/死代码/缓存地图）'
         '并接入 qa-all。修复：进站点点 B→回主页缓存显示 0、清理 0、再进仍显示 B（其实无缓存）的问题。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.10"', '"versionName": "0.6.11"')
    s = s.replace('"versionCode": 137', '"versionCode": 138')
    s = s.replace('v0.6.10/SourceVerse-0.6.10-arm64.apk', 'v0.6.11/SourceVerse-0.6.11-arm64.apk')
    s = s.replace('SourceVerse-0.6.10-arm64.apk', 'SourceVerse-0.6.11-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

section = '''## SourceVerse 0.6.11 / 138

缓存代码模块化 + 一致性修复（修「缓存显示 0 却回到分类 B」）。

根因不是单点：0.6.10 及以前的缓存实现散在 `cache-store.js` / `cache-clear.js` / `core.js` /
`home-render.js` / `pages/*` / `player.js` / `docs-remote.js`，同一语义有多套实现，
还叠着竞态：
  · 死代码：localStorage 页面键读写兜底、`trimCache`/`sweepCache`、`_pageMem`、`cacheBytes` 同步估算；
  · 重复：TTL 判断 4 套、清缓存 6 入口、统计 4 套、HLS/文档各两套、旧 localStorage 键 4 处；
  · 竞态：空闲写（requestIdleCallback）未落盘 → 缓存格假 0；`flush` 与 `clear` 交错 →
    清完旧正文又提交；清空前发出的请求返回 → 回填；`ensureIndex` 双快照 → 脏索引；
  · UI 状态混用：`browse.last.<site>` 写进数据层，被误当成「B 有缓存」。

改动：
  · 新增 `js/cache/`：`idb.js`（唯一 IDB 访问）、`memory.js`（索引/解码头/写队列/代际/drain/audit）、
    `policy.js`（预算/2Q-LRU/TTL/精简）、`persist.js`（旧 localStorage 键清扫）、
    `docs.js`（文档正文统计/清理）、`stats.js`（统一字节+条目口径）、`events.js`（唯一广播）、
    `index.js`（对外唯一入口 `window.Cache`；`CacheStore`/`CacheClear` 仅薄封装）。
  · 原子性：正文+meta 同一事务，成功后才更新内存索引；写失败/超限不留索引；
    读取 meta/page 缺失 → miss + 自愈删脏索引；`Cache.audit()` 处理 meta-only/page-only。
  · 竞态：`Cache.epoch()` 代际号作废清空前请求；`Cache.defer/drain` 让空闲写可被统计/清理提前执行；
    `Cache.clear` 先 `gen++`、取消延迟写、等 `flush` 结束再清 IDB，清完不复活。
  · 统计：`Cache.stats()` 返回字节+条目+pending+zeroSize，`Cache.display()` 统一
    主页缓存格/设置根「存储」行/存储页合计；0 字节有条目显示「N 项（内容缺失）」。
  · UI 状态：上次分类改存 `localStorage['sv.ui.lastList.<siteId>']`，清缓存不删、删站点才清；
    缓存 miss 时一定重新 GET。
  · 清理：`Cache.clearAll()` 清六层；`Cache.clearSite(site)` 站点级；只广播 `cache`
    （不再用 `sites/all` 触发浏览页当场重建，避免清完立刻又非 0）。
  · 审计：新增 `scripts/audit-cache.js` 并接入 `qa-all`：禁止 `js/cache/**` 外直接访问
    页面键/sv-cache/rou_hls_v1；输出 7 层缓存地图（`qa/reports/cache-map.json`）；
    旧实现符号残留 FAIL；未引用 cache* 函数 WARN。文档 `docs/CACHE.md` 重写为审计入口。

离线自证：
  · `qa/tmp/cache-0611.mjs` 30 项 PASS：用户 6 步、A/B 分类、正文失败回滚、脏索引自愈、
    set/clear 并发 100 次、统计字节+条目、UI 状态≠缓存、清后重进必 GET；
  · `qa/tmp/cache-0610.mjs` 23 项 PASS：六层清理/幂等/TTL；
  · `node scripts/audit-cache.js` PASS；`scripts/qa-all.ps1` PASS。

SHA-256（delivery/SourceVerse-0.6.11/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.11 / 138' in s:
        continue
    marker = '## SourceVerse 0.6.10 / 137'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump 0.6.11 done')
