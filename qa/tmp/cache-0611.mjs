// cache-0611.mjs —— 0.6.11 缓存一致性 headless 断言
// 用法：node qa/tmp/cache-0611.mjs
//
// 复现用户 6 步：进站点 → 点分类 B → 立刻回主页看缓存格 → 清理 → 再进站点。
// 真实 index.html / IndexedDB / localStorage；只把 Engine 换成按 URL 返回固定数据、
// 带调用计数的假引擎，从而能断言「清完再进是否真的重新请求」。
//
// 覆盖：
//   · 空闲写入未落盘时回主页，缓存格不能是假 0（stats 先 drain）；
//   · 点 B → 清理 → 再进：记住 B 是 UI 状态，正文必须重新 GET；
//   · 清空缓存不删 sv.ui.lastList.<site>，但删除 rouparser.browse.last.<site> 旧键；
//   · 索引在/正文缺 → 读取 miss + 自愈；正文在/索引缺 → audit 自愈；
//   · stats 字节/条目同源；清理两次仍 0 字节 0 条目。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const ud = path.join(process.env.TEMP || '.', 'edgecc611-' + Math.random().toString(16).slice(2, 8));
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
if (!wsUrl) { try { child.kill(); } catch (e) { } server.close(); console.error('[cc11] no CDP\n' + childErr.slice(-1500)); process.exit(1); }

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

const testFn = async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const detail = {};
  const BASE = 'https://demo.test';
  const HOME = BASE + '/';
  const A_URL = BASE + '/cat/a';
  const B_URL = BASE + '/cat/b';

  /* ---------- 假引擎：按 URL 返回数据 + 调用计数 ---------- */
  const calls = [];
  function cards(tag) {
    const out = [];
    for (let i = 0; i < 6; i++) out.push({ title: tag + ' 条目 ' + i, url: BASE + '/v/' + tag + i, desc: 'x'.repeat(200) });
    return out;
  }
  function dataFor(url) {
    if (url === A_URL) return { type: 'list', title: '分类 A', cards: cards('a') };
    if (url === B_URL) return { type: 'list', title: '分类 B', cards: cards('b') };
    if (url === HOME) return { type: 'home', title: '首页', cats: [{ title: 'A', url: A_URL }, { title: 'B', url: B_URL }], cards: cards('h') };
    return { type: 'list', title: url, cards: cards('o') };
  }
  Engine.homeUrl = function () { return HOME; };
  Engine.run = function (site, url) {
    calls.push(String(url));
    return new Promise(function (resolve) {
      setTimeout(function () { resolve({ ok: true, data: dataFor(String(url)) }); }, 30);
    });
  };

  /* ---------- 种子站点 ---------- */
  ['rouparser.browse.last.demo', 'sv.ui.lastList.demo', 'rouparser.cache.page.demo.' + encodeURIComponent(B_URL)]
    .forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { } });
  DB._set('sites', [{ id: 'demo', name: 'Demo', site: BASE, type: 'js', script: 'x', enabled: true }]);
  DB._set('defaultSite', 'demo');
  DB._set('lastSite', 'demo');
  DB._set('cfg', { browseCache: 30 });
  App.siteId = 'demo';
  App._browseUrl = '';
  calls.length = 0;

  function openCacheDB() {
    return new Promise(function (res, rej) {
      const rq = indexedDB.open('sv-cache', 2);
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  async function rawRows() {
    const db = await openCacheDB();
    function keys(store) {
      return new Promise(function (res) {
        const rq = db.transaction([store], 'readonly').objectStore(store).getAllKeys();
        rq.onsuccess = function () { res((rq.result || []).map(String)); };
        rq.onerror = function () { res([]); };
      });
    }
    const out = { pages: await keys('pages'), meta: await keys('meta') };
    db.close();
    return out;
  }
  /* 直接构造脏状态：kind = meta（只有索引）/ page（只有正文）/ both */
  async function rawPut(kind, k, url, size) {
    const db = await openCacheDB();
    const z = size == null ? 100 : size;
    await new Promise(function (res) {
      const tx = db.transaction(['pages', 'meta'], 'readwrite');
      if (kind !== 'meta') tx.objectStore('pages').put({ k: k, d: { type: 'list', cards: [{ title: 'dirty' }] }, at: Date.now(), sig: App.cacheSig('demo'), size: z });
      if (kind !== 'page') tx.objectStore('meta').put({ k: k, s: 'demo', u: url, a: Date.now(), z: z, h: 0, seg: 'p' });
      tx.oncomplete = res; tx.onerror = res;
    });
    db.close();
  }
  async function cacheState() {
    let st = null;
    try { st = await CacheClear.stats(); } catch (e) { st = { error: String((e && e.message) || e) }; }
    let hitB = null;
    try { hitB = await CacheStore.get('demo', B_URL, App.cacheSig('demo')); } catch (e) { hitB = null; }
    const rows = await rawRows();
    return {
      stats: st, hitB: !!hitB, pages: rows.pages, metaKeys: rows.meta,
      indexSize: CacheStore.stats().diskCount,
      lastKey: localStorage.getItem('sv.ui.lastList.demo') || '',
      oldKey: localStorage.getItem('rouparser.browse.last.demo') || ''
    };
  }
  function chip(url) {
    const all = document.querySelectorAll('#tabview [data-u], #pageview [data-u]');
    for (let i = 0; i < all.length; i++) if (all[i].dataset.u === url) return all[i];
    return null;
  }

  /* ---------- 步骤 1-2：进站点，点 B（不等空闲写） ---------- */
  await wait(400);
  App.setTab('browse'); App.renderTab();
  await wait(900);
  const b = chip(B_URL);
  checks['步骤1-2: 分类 B 芯片存在'] = !!b;
  if (!b) return { checks: checks, detail: detail };
  b.click();
  await wait(120);   /* 只等渲染，不等 requestIdleCallback */
  detail.pending = (function () { try { return CacheStore.stats(); } catch (e) { return null; } })();
  checks['步骤2: 点 B 触发了一次 GET /cat/b'] = calls.filter(function (u) { return u === B_URL; }).length >= 1;
  checks['步骤2: B 内容已渲染'] = String(document.querySelector('#tabview').textContent).indexOf('分类 B') >= 0;

  /* ---------- 步骤 3：立刻回主页看缓存格（pending 必须被 drain，不能假 0） ---------- */
  App.setTab('home');
  await wait(900);
  const tile = document.querySelector('#home-tiles [data-tile="cache"] .cnt');
  const homeStat = await CacheClear.stats();
  detail.homeTile = tile ? String(tile.textContent) : '';
  detail.homeStat = homeStat;
  checks['步骤3: 主页缓存格非 0'] = !!tile && String(tile.textContent).trim() !== '0 B' && String(tile.textContent).trim() !== '';
  checks['步骤3: 主页缓存格与 stats 同口径'] = !!tile && (function () {
    try { return String(tile.textContent).trim() === CacheClear.display(homeStat); } catch (e) { return false; }
  })();
  checks['步骤3: 字节与条目同时非 0 且一致'] = homeStat.total > 0 && homeStat.store.count >= 2;
  detail.afterB = await cacheState();
  checks['步骤2: B 正文已进缓存（字节>0）'] = detail.afterB.stats.total > 0;
  checks['步骤2: B 页面 key 在 pages 中'] = detail.afterB.pages.indexOf('demo|' + B_URL) >= 0;
  checks['步骤2: 索引条目数与正文一致'] = detail.afterB.indexSize === detail.afterB.pages.length && detail.afterB.metaKeys.length === detail.afterB.pages.length;

  /* ---------- 步骤 4：点缓存格清理（主页格直接清理） ---------- */
  tile.parentElement.click();
  await wait(1800);
  detail.afterClear = await cacheState();
  detail.toast = (function () { const t = document.getElementById('toast'); return t ? String(t.textContent) : ''; })();
  checks['步骤4: 清理后字节 0'] = !!detail.afterClear.stats && detail.afterClear.stats.total === 0;
  checks['步骤4: 清理后条目/索引/正文均 0'] = detail.afterClear.indexSize === 0 && detail.afterClear.pages.length === 0 && detail.afterClear.metaKeys.length === 0;
  checks['步骤4: 清理没有删 UI 状态'] = detail.afterClear.lastKey === B_URL;

  /* ---------- 步骤 5：再进站点 ---------- */
  const callsBefore = calls.length;
  App.setTab('browse'); App.renderTab();
  await wait(1200);
  const callsAfter = calls.slice(callsBefore);
  detail.reenter = { calls: callsAfter, lastKey: localStorage.getItem('sv.ui.lastList.demo') || '', body: String(document.querySelector('#tabview').textContent).slice(0, 160) };
  checks['步骤5: 再进站点记住的是 B（UI 状态）'] = (localStorage.getItem('sv.ui.lastList.demo') || '') === B_URL;
  checks['步骤5: 旧 DB 键 rouparser.browse.last 不再存在'] = !localStorage.getItem('rouparser.browse.last.demo');
  checks['步骤5: 再进站点必须重新 GET（不是命中缓存）'] = callsAfter.indexOf(B_URL) >= 0;
  checks['步骤5: 重新抓取后 B 又进缓存'] = (function () { try { return CacheStore.stats().diskCount >= 1; } catch (e) { return false; } })();
  checks['步骤5: UI 状态键不是缓存键'] = (localStorage.getItem('sv.ui.lastList.demo') || '').indexOf('rouparser.cache.') !== 0;

  /* ---------- 脏状态自愈 ---------- */
  await CacheClear.clear();
  await wait(300);

  const DIRTY1 = 'demo|' + BASE + '/dirty/meta-only';
  await rawPut('meta', DIRTY1, BASE + '/dirty/meta-only');
  const audit1 = await CacheStore.audit();
  let rows = await rawRows();
  detail.metaOnly = { audit: audit1, rows: rows, stats: CacheStore.stats() };
  checks['自愈: meta-only 脏索引被删（meta+pages 都不剩）'] =
    audit1.repaired >= 1 && rows.pages.indexOf(DIRTY1) < 0 && rows.meta.indexOf(DIRTY1) < 0;
  checks['自愈: 脏索引不计入 stats'] = CacheStore.stats().diskCount === 0;

  const DIRTY2 = 'demo|' + BASE + '/dirty/page-only';
  await rawPut('page', DIRTY2, BASE + '/dirty/page-only');
  const audit2 = await CacheStore.audit();
  rows = await rawRows();
  detail.pageOnly = { audit: audit2, rows: rows };
  checks['自愈: page-only 孤儿正文被删'] =
    audit2.repaired >= 1 && rows.pages.indexOf(DIRTY2) < 0 && rows.meta.indexOf(DIRTY2) < 0;

  const DIRTY3 = 'demo|' + BASE + '/dirty/read-heal';
  await rawPut('meta', DIRTY3, BASE + '/dirty/read-heal');
  const miss = await CacheStore.get('demo', BASE + '/dirty/read-heal', App.cacheSig('demo'));
  rows = await rawRows();
  detail.readHeal = { miss: miss, rows: rows, stats: CacheStore.stats() };
  checks['自愈: 读取时索引在/正文缺 → miss 并清脏索引'] =
    miss === null && rows.pages.indexOf(DIRTY3) < 0 && rows.meta.indexOf(DIRTY3) < 0;

  /* ---------- 零字节但有条目：不能只显示 0 B ---------- */
  const synthetic = { total: 0, ls: { keys: 0 }, store: { count: 2, zeroSize: 2 }, hls: { count: 0 }, docs: { keys: 0 } };
  checks['统计: 0 字节但有 2 条目显示「2 项（内容缺失）」'] =
    CacheClear.display(synthetic) === '2 项（内容缺失）';
  const zeroStat = await CacheClear.stats();
  checks['统计: stats 暴露 zeroSize/pending 字段'] =
    typeof zeroStat.store.zeroSize === 'number' && typeof zeroStat.store.pending === 'number';
  await CacheClear.clear();

  /* ---------- 写入被拒/写失败不能留下索引 ----------
     detail 的 P0 字段不会被 slim 裁剪，用 4M 字符描述触发「超硬上限直接拒绝」。 */
  const huge = { type: 'detail', detail: { title: 'huge', desc: 'y'.repeat(4 * 1024 * 1024), play: '', episodes: [] } };
  const hugeOk = await CacheStore.put('demo', BASE + '/dirty/huge', huge, App.cacheSig('demo'), CacheStore.epoch());
  rows = await rawRows();
  detail.huge = { accepted: hugeOk, rows: rows, stats: CacheStore.stats() };
  checks['写入: 超限被拒后不写正文/不留索引'] =
    hugeOk === false && rows.pages.indexOf('demo|' + BASE + '/dirty/huge') < 0 && CacheStore.stats().diskCount === 0;

  /* ---------- 代际号：清空前请求作废，清空后新请求可写 ---------- */
  const oldEpoch = CacheStore.epoch();
  await CacheClear.clear();
  const staleWrite = await CacheStore.put('demo', BASE + '/dirty/stale', dataFor(B_URL), App.cacheSig('demo'), oldEpoch);
  await CacheStore.drain();
  const staleStat = CacheStore.stats();
  checks['代际: 清空前发出的写不会写回'] = staleWrite === false && staleStat.diskCount === 0;
  const freshWrite = await CacheStore.put('demo', BASE + '/dirty/fresh', dataFor(B_URL), App.cacheSig('demo'), CacheStore.epoch());
  await CacheStore.drain();
  const freshStat = CacheStore.stats();
  detail.epoch = { staleWrite: staleWrite, staleStat: staleStat, freshWrite: freshWrite, freshStat: freshStat };
  checks['代际: 清空后新请求正常落盘'] = freshWrite === true && freshStat.diskCount === 1 && freshStat.diskBytes > 0;

  /* ---------- 竞态：set 与 clear 并发 100 次，最终必须一致 ---------- */
  let stressErr = '';
  try {
    for (let i = 0; i < 100; i++) {
      const p = Cache.set('demo', BASE + '/stress/' + i, dataFor(B_URL), App.cacheSig('demo'), Cache.epoch());
      if (i % 7 === 0) await Cache.clear(['page']);
      await p;
    }
  } catch (e) { stressErr = String((e && e.message) || e); }
  await Cache.clear(['page']);
  await Cache.drain();
  const stressStat = await Cache.stats();
  rows = await rawRows();
  detail.stress = { err: stressErr, stat: stressStat, rows: rows };
  checks['竞态: set/clear 并发 100 次后 0 字节/0 条目/0 索引'] =
    !stressErr && stressStat.total === 0 && stressStat.store.count === 0 &&
    rows.pages.length === 0 && rows.meta.length === 0;

  /* ---------- 原子性：正文写失败不写索引 ---------- */
  const origWrite = CacheIdb.writePair;
  let writeCalls = 0;
  CacheIdb.writePair = function () { writeCalls++; return Promise.resolve(false); };
  const failUrl = BASE + '/dirty/write-fail';
  const failAccepted = await Cache.set('demo', failUrl, dataFor(B_URL), App.cacheSig('demo'), Cache.epoch());
  await Cache.drain();
  CacheIdb.writePair = origWrite;
  rows = await rawRows();
  const failStat = await Cache.stats();
  detail.writeFail = { accepted: failAccepted, calls: writeCalls, rows: rows, stat: failStat };
  checks['原子: 正文写失败后不留索引/正文'] =
    failAccepted === true && writeCalls >= 1 && failStat.store.count === 0 &&
    rows.pages.indexOf('demo|' + failUrl) < 0 && rows.meta.indexOf('demo|' + failUrl) < 0;

  /* ---------- 清理幂等 ---------- */
  await CacheClear.clear();
  await wait(300);
  const finalStat = await CacheClear.stats();
  detail.final = finalStat;
  checks['清理: 幂等第二次仍 0 字节 0 条目'] = finalStat.total === 0 && finalStat.store.count === 0 && finalStat.store.pending === 0;

  const fail = Object.keys(checks).filter(function (k) { return !checks[k]; });
  return { pass: fail.length === 0, checks: checks, fail: fail, detail: detail };
};

try {
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: nativeStub });
  await call('Page.navigate', { url: 'http://127.0.0.1:' + port + '/index.html' });
  const ready = await evaluate(`new Promise(function(res){
    var n=0; var t=setInterval(function(){
      if(window.App && App._uiReady){ clearInterval(t); res('ui-ready'); }
      else if(++n>200){ clearInterval(t); res('timeout:'+(window.App?'app':'no-app')); }
    },50);
  })`, true);
  if (String(ready).indexOf('ui-ready') !== 0) throw new Error('App 未就绪: ' + ready);
  const result = await evaluate('(' + testFn.toString() + ')()', true);
  console.log(JSON.stringify(result, null, 1));
  console.log(result && result.pass ? 'CACHE-0611 PASS' : 'CACHE-0611 FAIL');
  await call('Browser.close').catch(() => { });
  server.close();
  process.exit(result && result.pass ? 0 : 1);
} catch (e) {
  console.error('[cc11] ' + (e && e.stack || e));
  console.error(childErr.slice(-1500));
  try { child.kill(); } catch (x) { }
  server.close();
  process.exit(1);
}
