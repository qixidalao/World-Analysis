# 0.6.11/138 -> 0.7.0/140：8 处版本镜像 + 两份发布记录（SHA 占位，构建后回填）
import json, io, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
def p(*a): return os.path.join(ROOT, *a)
def rd(f):
    with io.open(p(f), 'r', encoding='utf-8-sig' if f.endswith('.ps1') else 'utf-8') as h:
        return h.read()
def wr(f, s):
    enc = 'utf-8-sig' if f.endswith('.ps1') else 'utf-8'
    with io.open(p(f), 'w', encoding=enc, newline='') as h:
        h.write(s)

def sub(f, pairs):
    s = rd(f)
    for a, b in pairs:
        if a not in s:
            print('WARN missing in', f, ':', a[:80])
        s = s.replace(a, b)
    wr(f, s)

OK = '0.6.11'
OC = '138'
NV = '0.7.0'
NC = '140'

sub('app/build.gradle', [('versionCode ' + OC, 'versionCode ' + NC),
                         ("versionName '" + OK + "'", "versionName '" + NV + "'")])
sub('app/src/main/AndroidManifest.xml', [('android:versionCode="' + OC + '"', 'android:versionCode="' + NC + '"'),
                                         ('android:versionName="' + OK + '"', 'android:versionName="' + NV + '"')])
sub('app/src/main/assets/js/core.js', [("version: '" + OK + "', versionCode: " + OC,
                                       "version: '" + NV + "', versionCode: " + NC)])
sub('scripts/audit-info.ps1', [("$expectedVersion = '" + OK + "'", "$expectedVersion = '" + NV + "'"),
                               ("$expectedCode = '" + OC + "'", "$expectedCode = '" + NC + "'")])

README_PAIRS = [('**' + OK + ' / versionCode ' + OC + '**', '**' + NV + ' / versionCode ' + NC + '**'),
               ('SourceVerse-' + OK, 'SourceVerse-' + NV), ('v' + OK, 'v' + NV)]
sub('README.md', README_PAIRS)
sub('docs/index.md', [('**' + OK + ' / versionCode ' + OC + '**', '**' + NV + ' / versionCode ' + NC + '**'),
                      ('SourceVerse-' + OK, 'SourceVerse-' + NV), ('v' + OK, 'v' + NV)])

notes = ('0.7.0：缓存存储层从 WebView(JS) 迁到 Kotlin 原生实现，作为进程内唯一所有者。'
         '新增 com.rou.parser.cache（CacheDb/CacheService/CacheBridge）：SQLite sv-cache.db 单表 entries '
         '一行同时存索引+正文（写入原子），meta.gen 代际号在清理事务里 +1，JS 用 cacheSetIf 事务级防回填；'
         'cacheGet/Set/Has/Del/ClearAll/ClearSite/ClearKind/Stats/Prune/Gen/SelfTest 全部 @JavascriptInterface。'
         'JS 只保留 js/cache 门面（native/memory/policy/stats/docs/idb/persist/migrate/index），'
         '删除 IndexedDB sv-cache、rou_hls_v1 与 localStorage 页面/文档正文的第二套存储；'
         'HLS 分片与文档正文同库按 kind 区分；首启一次性把旧 IndexedDB/localStorage 导入 SQLite 后删除旧存储，'
         '失败保留旧数据并提示；主页缓存格/存储页/SV.log 统一 cacheStats 口径；'
         'scripts/audit-cache.js 收紧（js/** 直接访问缓存键即 FAIL，白名单 js/cache/*）；'
         '开发者选项新增「缓存后端自检（Kotlin/SQLite）」，MCP data_cache 支持 selftest。')

for f in ('docs/version.json', 'releases/version.json'):
    j = json.loads(rd(f))
    j['versionName'] = NV
    j['versionCode'] = NC
    j['url'] = ('https://github.com/qixidalao/World-Analysis/releases/download/v%s/'
                'SourceVerse-%s-arm64.apk') % (NV, NV)
    j['notes'] = notes
    j['at'] = '2026-12-13'
    wr(f, json.dumps(j, ensure_ascii=False, indent=2) + '\n')

SECTION = '''## SourceVerse {nv} / {nc}

缓存存储层迁到 Kotlin 原生（SQLite），JS 只保留调用入口。

根因：0.6.x 的缓存落盘在 WebView 里，异步 IndexedDB + localStorage + 内存三套并存；
「索引在、正文缺」「统计 0 却能回到旧分类」「两套实现抢占」反复出现。0.7.0 把存储所有权
整体交给 Kotlin，进程内只有一个 CacheService。

改动：
  · 新增 `com.rou.parser.cache`：`CacheDb`（SQLiteOpenHelper，sv-cache.db，WAL）、
    `CacheService`（进程单例 + 锁；entries 一行=索引+正文；清理单事务 DELETE+gen+1；
    TTL 惰性删 + prune；kind 限容 trim；stats/list/siteStats/import/selfTest）、
    `CacheBridge`（16 个 @JavascriptInterface，JSON 返回）。MainActivity 注册 `NativeCache`，
    JsBridge 保留同名薄方法 `Native.cache*`，同一单例、无第二套实现。
  · JS 只保留门面 `js/cache/`：`native.js` 是唯一桥接层；`memory.js` 只剩热层/延迟任务；
    `policy.js` 保留精简与 TTL；`docs.js`/`idb.js` 改为 Native 适配；`stats.js` 统一口径。
  HLS 分片 kind=hls、文档 kind=docs/docidx/docmeta、页面 kind=page 同库。
  · 防回填：`Cache.epoch()` 取原生 gen，所有写入走 `cacheSetIf(expectGen)`，原生在同一
    SQLite 事务里校验；清空后旧响应直接拒绝（不是先查后写）。
  · 迁移：首启 `js/cache/migrate.js` 读旧 IndexedDB sv-cache/rou_hls_v1 与旧
    localStorage rouparser.cache.* / sv.docv1.*，分块 `cacheImport`，校验可读后删旧存储；
    失败保留旧数据并提示。同 key 时 IndexedDB 优先于旧 localStorage。
  · 统计：主页缓存格、设置-存储、`SV.log` 诊断全部取 `NativeCache.cacheStats()`；
    文档配置（docmeta）不计入 total。
  · 审计：`scripts/audit-cache.js` 收紧为「js/** 直接访问 localStorage 缓存键 /
    indexedDB.open('sv-cache'|'rou_hls_v1') / sv.docv1 即 FAIL，白名单仅 js/cache/*」，
    继续接入 qa-all。
  · 自检：开发者选项「缓存后端自检（Kotlin/SQLite）」= `NativeCache.cacheSelfTest()`
    （写→读→过期→清空→gen 递增→统计→防回填），MCP `data_cache {{selftest:true}}` 同源。

离线自证：
  · `qa/tmp/cache-0611.mjs`：用户 6 步 + A/B 分类 + 过期真删 + 一行原子 + 代际防回填 +
    set/clear 并发 100 次 + 统计口径 + UI 状态解耦，全部 PASS（Native 内存桩语义对齐 Kotlin）。
  · `qa/tmp/cache-migrate-070.mjs`：旧页面/HLS/文档/配置迁移、旧库与旧键删除、迁移后可读、
    二次幂等、统计分类，全部 PASS。
  · `node --check` 全部 JS；`node scripts/audit-cache.js` PASS；`scripts/qa-all.ps1` PASS。

SHA-256（delivery/SourceVerse-{nv}/）：

```text
PENDING  SourceVerse-{nv}-arm64.apk
PENDING  SourceVerse-{nv}-x86_64.apk
PENDING  SourceVerse-{nv}-lean.apk
```

'''.format(nv=NV, nc=NC)

for f, marker in (('releases/README.md', '## SourceVerse ' + OK + ' / ' + OC),
                  ('docs/RELEASE.md', '## SourceVerse ' + OK + ' / ' + OC)):
    s = rd(f)
    if ('## SourceVerse ' + NV + ' / ' + NC) in s:
        continue
    if marker not in s:
        print('WARN section marker missing:', f)
        continue
    s = s.replace(marker, SECTION + marker, 1)
    wr(f, s)

print('bump 0.7.0 done')
