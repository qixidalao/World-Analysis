// cache-0610.mjs —— 0.6.10 缓存清空/统计 headless 断言
// 用法：node qa/tmp/cache-0610.mjs
//
// 做法：把真实 assets 目录用 Node 静态服务器挂到 127.0.0.1，Edge headless 通过
// CDP 打开真实 index.html（IndexedDB / localStorage / HTTP 缓存都是真实实现，
// 只有 Native 桥是桩），再在页面里跑「种子 → 点清理 → 逐层读回」。
//
// 断言目标（0.6.10 修复后必须全 PASS）：
//   · 种子覆盖 5 层：localStorage cache.*、IndexedDB sv-cache、HLS 分片、
//     sv.docv1 文档、Engine._mods 内存模块；
//   · 点一次设置页「清理全部缓存」→ 五层全为 0；
//   · 清空后 1 秒内不自动回填，切主页再回来仍为 0（防在途/预取写回）；
//   · 重复「写入→清空」幂等；
//   · TTL 过期条目可被 pruneExpired 真正删除（不是只读返回 null）；
//   · 设置根「存储」行与存储页合计立刻归零；
//   · 配置/站点/日志/文档镜像偏好等非缓存键保留。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 静态服务器（真实 index.html / js / css） ---------------- */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.join(assets, rel);
  if (!file.startsWith(assets)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('404'); return; }
    const ext = path.extname(file).toLowerCase();
    const types = {
      '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
    };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
    res.end(buf);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

/* ---------------- 启动 Edge（CDP） ---------------- */
const ud = path.join(process.env.TEMP || '.', 'edgecc61-' + Math.random().toString(16).slice(2, 8));
const child = spawn(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-sync', '--no-service-autorun',
  '--user-data-dir=' + ud, '--remote-debugging-port=0', '--window-size=900,1600', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let childErr = '';
child.stderr.on('data', (d) => { childErr += d; });

let wsUrl = '';
for (let i = 0; i < 120 && !wsUrl; i++) {
  await sleep(100);
  try {
    const txt = fs.readFileSync(path.join(ud, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
    if (txt[0]) {
      const list = await (await fetch('http://127.0.0.1:' + txt[0] + '/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
    }
  } catch (e) { }
}
if (!wsUrl) { try { child.kill(); } catch (e) { } server.close(); console.error('[cc10] 无法连接 Edge CDP\n' + childErr.slice(-1500)); process.exit(1); }

const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    if (m.error) p.rej(new Error(JSON.stringify(m.error))); else p.res(m.result);
  }
};
function call(method, params) {
  const id = ++seq;
  return new Promise((res, rej) => {
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('CDP timeout: ' + method)); } }, 120000);
  });
}
async function evaluate(expression, awaitPromise) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: !!awaitPromise, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000));
  return r.result && r.result.value;
}

/* ---------------- Native 桩（页面脚本前注入） ---------------- */
const nativeStub = `
(function(){
  window.Native = {
    cdpEnabled:function(){return false;},
    mcpStatus:function(){return '{"running":false}';},
    assetOriginGet:function(){return '{}';},
    assetOriginSet:function(){return '{}';},
    migrateDump:function(){return '';},
    migrateClear:function(){},
    storageStats:function(){return JSON.stringify({ok:true,dirs:{downloads:0,screenshots:0,py:0,home:0,bg:0},files:0,free:0});},
    clearWebViewCache:function(){ window.__ncc=(window.__ncc||0)+1; },
    localMediaUrl:function(){return '';}
  };
})();
`;

/* ---------------- 页面内断言 ---------------- */
const testFn = async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const detail = {};
  function openIDB(name, ver, setup) {
    return new Promise(function (res, rej) {
      const rq = indexedDB.open(name, ver);
      if (setup) rq.onupgradeneeded = function () { setup(rq.result); };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function idbRows(db, store) {
    return new Promise(function (res) {
      try {
        const rq = db.transaction(store, 'readonly').objectStore(store).getAll();
        rq.onsuccess = function () { res(rq.result || []); };
        rq.onerror = function () { res([]); };
      } catch (e) { res([]); }
    });
  }
  function lsCache() {
    let n = 0, bytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || k.indexOf('rouparser.cache.') !== 0) continue;
      n++; bytes += (k.length + String(localStorage.getItem(k) || '').length) * 2;
    }
    return { keys: n, bytes: bytes };
  }
  function docBodies() {
    let n = 0, bytes = 0, base = false;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || k.indexOf('sv.docv1.') !== 0) continue;
      if (k === 'sv.docv1.base' || k === 'sv.docv1.autoFollow') { base = true; continue; }
      n++; bytes += (k.length + String(localStorage.getItem(k) || '').length) * 2;
    }
    return { keys: n, bytes: bytes, base: base };
  }
  async function layers() {
    const hls = { count: 0, bytes: 0 };
    try {
      const hdb = await openIDB('rou_hls_v1', 1, null);
      const rows = await idbRows(hdb, 'seg');
      hls.count = rows.length; hls.bytes = rows.reduce((a, x) => a + ((x && x.size) || 0), 0);
    } catch (e) { }
    let store = { count: 0, bytes: 0 };
    try { const s = CacheStore.stats(); store = { count: s.diskCount || 0, bytes: s.diskBytes || 0, mem: s.cost || 0 }; } catch (e) { }
    const ls = lsCache(), docs = docBodies();
    let eng = 0; try { eng = Object.keys(Engine._mods || {}).length; } catch (e) { }
    return { ls: ls, docs: docs, store: store, hls: hls, engine: eng, native: window.__ncc || 0 };
  }
  const totalOf = (L) => L.ls.bytes + L.store.bytes + L.hls.bytes + L.docs.bytes;

  async function seed() {
    /* 先触发 DB._boot（0.6.11 起会执行一次 Cache.sweepLegacy），再种旧 localStorage 键，
       否则刚种下的旧页面键会被启动清扫掉（产品行为正确，测试需按新时序）。 */
    try { DB.cfg(); } catch (e) { }
    localStorage.setItem('rouparser.cfg', JSON.stringify({ browseCache: 30 }));
    localStorage.setItem('rouparser.sites', JSON.stringify([{ id: 'demo_site', name: 'Demo', site: 'https://demo.test', type: 'js', script: 'x', enabled: true }]));
    localStorage.setItem('rouparser.logs', '[]');
    for (let i = 0; i < 5; i++) localStorage.setItem('rouparser.cache.page.demo_site.' + encodeURIComponent('https://demo.test/p' + i),
      JSON.stringify({ at: Date.now(), d: { type: 'list', cards: [{ title: 't' + i, desc: 'd'.repeat(300) }] } }));
    localStorage.setItem('sv.docv1.ARCHITECTURE', JSON.stringify({ text: 'x'.repeat(4000), at: Date.now(), size: 4000 }));
    localStorage.setItem('sv.docv1.base', 'https://raw.example');
    for (let j = 0; j < 5; j++) {
      await CacheStore.put('demo_site', 'https://demo.test/idb' + j, { type: 'list', cards: [{ title: 'a' + j, desc: 'b'.repeat(500) }] }, 'sig-1');
      await wait(120);   /* 写队列按 key 合并、上限 3 条；拉开一点确保 5 条都落盘 */
    }
    await wait(700);
    const hdb = await openIDB('rou_hls_v1', 1, function (db) {
      if (!db.objectStoreNames.contains('seg')) { const st = db.createObjectStore('seg', { keyPath: 'k' }); st.createIndex('at', 'at'); }
    });
    await new Promise(function (res) {
      const tx = hdb.transaction('seg', 'readwrite'); const st = tx.objectStore('seg');
      for (let i2 = 0; i2 < 3; i2++) st.put({ k: 'k' + i2, at: Date.now(), size: 1000, data: new Uint8Array(1000) });
      tx.oncomplete = res; tx.onerror = res;
    });
    try { Engine._mods.demo_site = { seed: 1 }; } catch (e) { }
    try { if (window.CacheClear) CacheClear.clearHoldMs = 0; } catch (e) { }
  }
  async function clickClear() {
    App.setTab('mine'); await wait(250);
    if (!document.querySelector('#pageview .st-grp')) { App.go('settings.storage'); await wait(600); }
    let btn = null;
    const all = document.querySelectorAll('#pageview button');
    for (let i = 0; i < all.length; i++) { if (String(all[i].textContent).indexOf('清理全部缓存') >= 0) { btn = all[i]; break; } }
    if (!btn) return { error: '找不到「清理全部缓存」按钮' };
    btn.click(); await wait(150);
    const yes = document.querySelector('#dialog [data-yes]');
    if (!yes) return { error: '确认框没出现' };
    yes.click();
    return { ok: true };
  }
  function settingsRowText() {
    const rows = document.querySelectorAll('#pageview .row, #tabpage .row');
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i].textContent).indexOf('存储') >= 0 && String(rows[i].textContent).indexOf('占用') >= 0) return String(rows[i].textContent);
    }
    return '';
  }
  function storageHeadline() {
    const g = document.querySelector('#pageview [data-cache-total]') || document.querySelector('#pageview .st-grp');
    return g ? String(g.textContent) : '';
  }

  await wait(500);
  await seed();
  const before = await layers();
  checks['种子: localStorage 页面缓存 5 条'] = before.ls.keys >= 5;
  checks['种子: IndexedDB sv-cache 5 条'] = before.store.count >= 5;
  checks['种子: HLS 分片 3 条'] = before.hls.count >= 3;
  checks['种子: 文档正文 1 条（base 保留）'] = before.docs.keys >= 1 && before.docs.base;
  checks['种子: Engine 模块缓存 1 条'] = before.engine >= 1;

  const r1 = await clickClear();
  if (r1.error) return { error: r1.error, checks: checks };
  await wait(1400);
  const after = await layers();
  detail.before = before; detail.after = after;
  checks['清理: localStorage cache.* = 0'] = after.ls.keys === 0;
  checks['清理: IndexedDB sv-cache = 0'] = after.store.count === 0 && after.store.bytes === 0;
  checks['清理: HLS 分片 = 0'] = after.hls.count === 0;
  checks['清理: 文档正文 = 0（保留 base）'] = after.docs.keys === 0 && after.docs.base;
  checks['清理: Engine._mods = 0'] = after.engine === 0;
  checks['清理: Native.clearWebViewCache 已调用'] = after.native > before.native;
  detail.totalBefore = totalOf(before); detail.totalAfter = totalOf(after);
  checks['清理: 真实统计合计归零'] = totalOf(after) === 0;
  /* 清理后界面必须重建，而不是继续用旧 DOM / 旧缓存 */
  const inval = {};
  try {
    inval.covered = App._covered;
    inval.homeDirty = !!App._homeDirty;
    inval.staleAll = true;
    Object.keys(App.stacks || {}).forEach(function (t) {
      (App.stacks[t] || []).forEach(function (p) { if (!p || !p.stale) inval.staleAll = false; });
    });
  } catch (e) { inval.err = String(e); }
  detail.inval = inval;
  checks['刷新: _covered 已失效（主页/浏览页会重建）'] = inval.covered === null;
  checks['刷新: 主页标记 dirty'] = inval.homeDirty === true;
  /* 当前设置页会被 App.refresh 重建（stale 清掉）是正常的；这里只记录，
     真正要求的是 _covered 失效 + 主页 dirty + 旧缓存读不到。 */
  let st = null;
  try { st = await CacheClear.stats(); } catch (e) { st = { error: String((e && e.message) || e) }; }
  detail.clearStats = st;
  checks['清理: CacheClear.stats().total = 0'] = !!st && st.total === 0;
  try { App.go('settings'); await wait(600); } catch (e) { }
  const row = settingsRowText();
  detail.rowAfter = row;
  checks['清理: 设置根「存储」行显示 0 B'] = row.indexOf('0 B') >= 0;
  try { App.go('settings.storage'); await wait(600); } catch (e) { }
  const head = storageHeadline();
  detail.headlineAfter = head;
  checks['清理: 存储页合计显示 0 B'] = head.indexOf('0 B') >= 0;

  await wait(1100);
  const idle = await layers();
  checks['防回填: 清空后 1s 无自动写回'] = totalOf(idle) === 0;
  try {
    App.setTab('home'); await wait(600);
    const tile = document.querySelector('#home-tiles [data-tile="cache"] .cnt');
    checks['清理后: 主页缓存格显示 0 B'] = !!tile && String(tile.textContent).trim() === '0 B';
  } catch (e) { checks['清理后: 主页缓存格显示 0 B'] = false; }
  try { App.setTab('mine'); await wait(300); App.go('settings.storage'); await wait(600); } catch (e) { }
  const home = await layers();
  checks['防回填: 切主页再回来仍为 0'] = totalOf(home) === 0;

  await seed();
  const b2 = await layers();
  checks['幂等: 再写入后非 0'] = totalOf(b2) > 0;
  const r2 = await clickClear();
  if (r2.error) return { error: r2.error, checks: checks };
  await wait(1400);
  const a2 = await layers();
  detail.round2 = { before: totalOf(b2), after: totalOf(a2) };
  checks['幂等: 第二次清理后仍为 0'] = totalOf(a2) === 0 && a2.hls.count === 0 && a2.docs.keys === 0 && a2.engine === 0;

  const oldAt = Date.now() - 31 * 60000;
  const cdb = await openIDB('sv-cache', 2, function (db) {
    if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'k' });
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
  });
  const oldKey = 'demo_site|https://demo.test/expired';
  await new Promise(function (res) {
    const tx = cdb.transaction(['pages', 'meta'], 'readwrite');
    tx.objectStore('pages').put({ k: oldKey, d: { type: 'list', cards: [{ title: 'old' }] }, at: oldAt, sig: 'sig-1', size: 5000 });
    tx.objectStore('meta').put({ k: oldKey, s: 'demo_site', u: 'https://demo.test/expired', a: oldAt, z: 5000, h: 0, seg: 'p' });
    tx.oncomplete = res; tx.onerror = res;
  });
  let pr = null;
  try { pr = await CacheStore.pruneExpired(30 * 60000); } catch (e) { pr = { error: String((e && e.message) || e) }; }
  detail.prune = pr;
  const rowsAfter = await idbRows(cdb, 'pages');
  const left = rowsAfter.filter(function (x) { return x.k === oldKey; }).length;
  checks['TTL: 过期条目被真正删除'] = left === 0 && !!pr && !pr.error && pr.removed >= 1;
  checks['TTL: 过期后统计为 0'] = (function () { try { return CacheStore.stats().diskBytes === 0; } catch (e) { return false; } })();

  let got = null;
  try { got = await App.cachePageGet('demo_site', 'https://demo.test/idb0'); } catch (e) { got = null; }
  checks['清理后: 旧页面缓存读不到'] = got === null;
  checks['保留: 配置/站点/日志不删'] = !!localStorage.getItem('rouparser.cfg') && !!localStorage.getItem('rouparser.sites') && localStorage.getItem('rouparser.logs') !== null;

  const fail = Object.keys(checks).filter(function (k) { return !checks[k]; });
  return { pass: fail.length === 0, checks: checks, detail: detail, fail: fail };
};

/* ---------------- 驱动 ---------------- */
try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: nativeStub });
  await call('Page.navigate', { url: 'http://127.0.0.1:' + port + '/index.html' });
  /* 等 App 首屏就绪（真实计时，不用 virtual-time-budget：IDB 是真实异步） */
  const ready = await evaluate(`new Promise(function(res){
    var n=0; var t=setInterval(function(){
      if(window.App && App._uiReady){ clearInterval(t); res('ui-ready'); }
      else if(++n>200){ clearInterval(t); res('timeout:'+(window.App?'app':'no-app')); }
    },50);
  })`, true);
  if (String(ready).indexOf('ui-ready') !== 0) throw new Error('App 未就绪: ' + ready);
  const result = await evaluate('(' + testFn.toString() + ')()', true);
  console.log(JSON.stringify(result, null, 1));
  console.log(result && result.pass ? 'CACHE-0610 PASS' : 'CACHE-0610 FAIL');
  await evaluate('1').catch(() => { });
  await call('Browser.close').catch(() => { });
  server.close();
  process.exit(result && result.pass ? 0 : 1);
} catch (e) {
  console.error('[cc10] ' + (e && e.stack || e));
  console.error(childErr.slice(-1500));
  try { child.kill(); } catch (x) { }
  server.close();
  process.exit(1);
}
