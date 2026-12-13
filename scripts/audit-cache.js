#!/usr/bin/env node
/* audit-cache.js —— 缓存代码审计（0.7.0：Kotlin SQLite 存储 + JS 门面）
 *
 * 三件事：
 *   1) 越界访问：除 js/cache/** 外，禁止直接访问 localStorage 页面缓存键 /
 *      IndexedDB sv-cache / rou_hls_v1 / sv.docv1 正文（文档读写白名单 docs-remote.js）。
 *   2) 缓存地图：输出每层的 key、写入方、读取方、清理方、字节口径到
 *      qa/reports/cache-map.json，并校验声明文件/符号真实存在。
 *   3) 死代码：报出未使用的 cache* 函数；曾用名（cacheBreakdown/hlsCacheStats/
 *      clearHlsSegments/trimCache/sweepCache/_pageMem）残留即 FAIL。
 *
 * 用法：node scripts/audit-cache.js [--json]
 * 退出码：0 PASS / 1 FAIL
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'app', 'src', 'main', 'assets');
const jsDir = path.join(assets, 'js');
const cacheDir = path.join(jsDir, 'cache');
const reportFile = path.join(root, 'qa', 'reports', 'cache-map.json');

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.js$/.test(name)) out.push(p);
  }
  return out;
}
const files = walk(jsDir, []);
const rel = (p) => path.relative(assets, p).replace(/\\/g, '/');
const inCache = (p) => p.startsWith(cacheDir + path.sep);
const read = (p) => fs.readFileSync(p, 'utf8');

/* ---------------- 1) 越界访问 ---------------- */
/* 0.7.0：缓存落盘在 Kotlin/SQLite。除 js/cache/**（迁移读取 + 原生适配）外，
   js/** 不得再直接访问 localStorage 缓存键 / IndexedDB / HLS/文档键。 */
const ACCESS_RULES = [
  {
    name: 'localStorage 页面缓存键',
    re: /localStorage\s*\.\s*(?:getItem|setItem|removeItem|clear)\s*\([^)]*rouparser\.cache\./g,
    allow: [],
  },
  {
    name: 'localStorage 缓存键（DB.NS + cache.）',
    re: /DB\.NS\s*\+\s*['"]cache\./g,
    allow: [],
  },
  {
    name: 'localStorage 文档缓存键',
    re: /localStorage\s*\.\s*(?:getItem|setItem|removeItem|clear)\s*\([^)]*sv\.docv1/g,
    allow: [],
  },
  {
    name: 'IndexedDB sv-cache',
    re: /indexedDB\s*\.\s*open\s*\(\s*['"]sv-cache/g,
    allow: [],
  },
  {
    name: 'IndexedDB rou_hls_v1',
    re: /indexedDB\s*\.\s*open\s*\(\s*['"]rou_hls_v1/g,
    allow: [],
  },
  {
    name: 'HLS store 字面量',
    re: /['"]rou_hls_v1['"]/g,
    allow: [],
  },
  {
    name: 'sv.docv1 正文写入/删除',
    re: /(?:setItem|removeItem)\s*\(\s*(?:P_DOC\s*\+\s*[^)]*|['"]sv\.docv1\.)/g,
    allow: [],
  },
  {
    name: '非 cache 模块出现 CacheService/第二套存储',
    re: /(?:localStorage\s*\.\s*setItem|indexedDB\s*\.\s*open)\s*\([^)]*(?:sv-cache|rou_hls_v1|rouparser\.cache|sv\.docv1)/g,
    allow: [],
  },
];

const violations = [];
for (const f of files) {
  const text = read(f);
  const r = rel(f);
  for (const rule of ACCESS_RULES) {
    if (inCache(f)) continue;
    if (rule.allow.indexOf(r) >= 0) continue;
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text))) {
      const line = text.slice(0, m.index).split('\n').length;
      violations.push({ file: r, line: line, rule: rule.name, text: m[0].slice(0, 80) });
    }
  }
}

/* ---------------- 2) 缓存地图 ---------------- */
const LAYERS = [
  {
    layer: '页面正文 + 索引（同一行）', store: 'Kotlin SQLite entries(kind=page/img/video)', key: '<site>|<url>',
    write: 'js/cache/memory.js', read: 'js/cache/memory.js', clear: 'js/cache/index.js',
    require: { write: 'CacheNative', read: 'CacheNative', clear: 'CacheMem.clear' },
    bytes: 'CacheMem.stats().diskBytes（Kotlin cacheStats 的 page 类合计）',
  },
  {
    layer: '视频分片', store: 'Kotlin SQLite entries(kind=hls)', key: '真实分片 URL',
    write: 'js/cache/idb.js', read: 'js/cache/idb.js', clear: 'js/cache/idb.js',
    require: { write: 'hlsPut', read: 'hlsGet', clear: 'hlsClear' },
    bytes: 'cacheStats().byKind.hls.bytes（ArrayBuffer.byteLength 口径）',
  },
  {
    layer: '远程文档正文/索引/开关', store: 'Kotlin SQLite entries(kind=docs/docidx/docmeta)', key: 'sv.docv1.<key>',
    write: 'js/docs-remote.js', read: 'js/docs-remote.js', clear: 'js/cache/docs.js',
    require: { write: 'CacheDocs.putRawSync', read: 'CacheDocs.getRawSync', clear: 'clearSync' },
    bytes: 'CacheDocs.statsSync()（docs + docidx）',
  },
  {
    layer: '旧缓存一次性迁移', store: '旧 IndexedDB sv-cache/rou_hls_v1 + 旧 localStorage',
    key: '旧格式',
    write: '（只读）', read: 'js/cache/migrate.js', clear: 'js/cache/migrate.js',
    require: { read: 'readLegacyPages', clear: 'deleteLegacyDbs' },
    bytes: '不计入运行期统计',
  },
  {
    layer: '脚本编译模块', store: '内存 Engine._mods', key: '<siteId>',
    write: 'js/engine.js', read: 'js/engine.js', clear: 'js/cache/index.js',
    require: { write: 'this._mods[id] = mod', read: 'this._mods[id]', clear: 'invalidateAll' },
    bytes: '只计条目数 CacheStats.engine.count',
  },
  {
    layer: 'WebView HTTP', store: 'WebView 原生缓存', key: '浏览器管理',
    write: '（浏览器）', read: '（浏览器）', clear: 'js/cache/index.js',
    require: { clear: 'clearWebViewCache' },
    bytes: '不可测（系统管理）',
  },
];
const mapProblems = [];
for (const l of LAYERS) {
  for (const role of ['write', 'read', 'clear']) {
    const f = l[role];
    if (!f || f.charAt(0) === '（') continue;
    const abs = path.join(assets, f);
    if (!fs.existsSync(abs)) { mapProblems.push(`${l.layer}.${role} 文件不存在: ${f}`); continue; }
    const symbol = (l.require || {})[role];
    if (symbol && read(abs).indexOf(symbol) < 0) mapProblems.push(`${l.layer}.${role} 缺少符号 ${symbol} @ ${f}`);
  }
}

/* ---------------- 3) 死代码 / 旧实现 ---------------- */
const LEGACY_SYMBOLS = ['cacheBreakdown', 'hlsCacheStats', 'clearHlsSegments', 'trimCache', 'sweepCache', '_pageMem'];
const legacyHits = [];
for (const f of files) {
  const text = read(f);
  for (const s of LEGACY_SYMBOLS) {
    if (new RegExp('\\b' + s + '\\b').test(text)) legacyHits.push({ file: rel(f), symbol: s });
  }
}
/* 未使用的 cache* 函数：定义 1 次、被引用 0 次（排除对外 API 挂载） */
const dead = [];
for (const f of files) {
  const text = read(f);
  const names = new Set();
  const re = /(?:function\s+|(?:const|let|var)\s+)([A-Za-z_$][\w$]*[Cc]ache[\w$]*)\s*[=(]/g;
  let m;
  while ((m = re.exec(text))) names.add(m[1]);
  for (const name of names) {
    if (/^Cache(?:Store|Clear|Idb|Mem|Policy|Persist|Docs|Stats|Events)$/.test(name)) continue;
    const count = files.reduce((n, g) => n + (read(g).match(new RegExp('\\b' + name + '\\b', 'g')) || []).length, 0);
    if (count <= 1) dead.push({ file: rel(f), name: name });
  }
}

/* ---------------- 输出 ---------------- */
const ok = violations.length === 0 && mapProblems.length === 0 && legacyHits.length === 0;
const report = {
  at: new Date().toISOString(),
  pass: ok,
  layers: LAYERS.map((l) => ({
    layer: l.layer, store: l.store, key: l.key,
    write: l.write, read: l.read, clear: l.clear, bytes: l.bytes
  })),
  violations: violations,
  mapProblems: mapProblems,
  legacySymbols: legacyHits,
  unusedCacheFunctions: dead
};
try {
  fs.mkdirSync(path.dirname(reportFile), { recursive: true });
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2), 'utf8');
} catch (e) { }

if (process.argv.indexOf('--json') >= 0) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('缓存地图（' + LAYERS.length + ' 层）→ ' + path.relative(root, reportFile));
  for (const l of LAYERS) console.log('  · ' + l.layer + ' | ' + l.key + ' | 清: ' + l.clear + ' | 字节: ' + l.bytes);
  if (violations.length) {
    console.log('\nFAIL 越界访问（只允许 js/cache/**）：');
    violations.forEach((v) => console.log(`  ${v.file}:${v.line}  [${v.rule}]  ${v.text}`));
  }
  if (mapProblems.length) {
    console.log('\nFAIL 缓存地图声明与代码不符：');
    mapProblems.forEach((x) => console.log('  ' + x));
  }
  if (legacyHits.length) {
    console.log('\nFAIL 旧实现/死代码仍存在：');
    legacyHits.forEach((x) => console.log(`  ${x.file}  ${x.symbol}`));
  }
  if (dead.length) {
    console.log('\nWARN 疑似未使用的 cache* 函数（人工确认）：');
    dead.forEach((x) => console.log(`  ${x.file}  ${x.name}`));
  }
}
console.log('\n' + (ok ? 'CACHE AUDIT PASS' : 'CACHE AUDIT FAIL'));
process.exit(ok ? 0 : 1);
