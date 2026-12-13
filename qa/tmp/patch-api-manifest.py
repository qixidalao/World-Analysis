import io
p = 'app/src/main/assets/js/api-manifest.js'
s = io.open(p, encoding='utf-8').read()
reps = [
    ("'缓存唯一入口（实现 js/cache/：idb/memory/policy/persist/docs/stats/events/index）。地图与一致性规则见 docs/CACHE.md'",
     "'缓存唯一入口（存储层 = Kotlin SQLite com.rou.parser.cache；JS 门面 js/cache/）。地图/一致性/迁移见 docs/CACHE.md'"),
    ("'读页面缓存（miss 自愈脏索引）'", "'读页面缓存（Kotlin cacheGet；过期/签名不符即删行）'"),
    ('写页面缓存（正文+索引原子）；epoch=请求开始前 Cache.epoch()，清空后旧响应自动作废',
     '写页面缓存（Kotlin 一行原子；cacheSetIf 在事务里校验 epoch，清空后旧响应自动丢弃）'),
    ("'读缓存：内存命中或读 IndexedDB，签名不符自动失效'",
     "'读缓存：热层命中或 Native.cacheGet，签名不符自动失效'"),
]
for a, b in reps:
    if a not in s:
        print('WARN missing', a[:40])
    s = s.replace(a, b)
needle = "          { name: 'docs', sig: 'Cache.docs.stats/clear', doc: '远程文档正文统计/清理（读写仍归 docs-remote）', params: [], ret: 'object', example: 'Cache.docs.stats()' }"
add = needle + ",\n          { name: 'migrate', sig: 'Cache.migrate(force?)', doc: '一次性迁移旧 IndexedDB/localStorage 缓存到 SQLite（幂等；失败保留旧数据）', params: [{ name: 'force', type: 'boolean?' }], ret: 'Promise<object>', example: 'Cache.migrate()' },\n          { name: 'selfTest', sig: 'Cache.selfTest()', doc: 'Kotlin 缓存后端自检（写→读→过期→清空→gen→统计→防回填），debug 用', params: [], ret: '{ok,pass,checks}', example: 'Cache.selfTest()' }"
if needle in s:
    s = s.replace(needle, add)
else:
    print('WARN needle docs missing')
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('api-manifest updated')
