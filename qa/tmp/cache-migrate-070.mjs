// cache-migrate-070.mjs —— 0.7.0 一次性迁移断言（旧 IndexedDB/localStorage → Kotlin SQLite）
// 用法：node qa/tmp/cache-migrate-070.mjs
//
// 场景：设备升级后首启，旧 sv-cache / rou_hls_v1 / rouparser.cache.* / sv.docv1.*
// 都在。跑 Cache.migrate(true) 后必须：
//   1) 页面/HLS/文档/配置都进 Native 内存桩（等价 SQLite entries）；
//   2) 旧 IndexedDB 两库与旧 localStorage 键被删除；
//   3) 迁移后 Cache.get / Cache.hls.get / Cache.docs.getRawSync 都能读到；
//   4) 第二次 migrate() 幂等跳过；stats 分类正确。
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

const ud = path.join(process.env.TEMP || '.', 'edgeccmig-' + Math.random().toString(16).slice(2, 8));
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
if (!wsUrl) { try { child.kill(); } catch (e) { } server.close(); console.error('[ccmig] no CDP\n' + childErr.slice(-1500)); process.exit(1); }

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

const nativeStub = fs.readFileSync(path.join(root, 'qa/tmp/native-cache-stub.js'), 'utf8');

const testFn = async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const checks = {};
  const detail = {};
  const SITE = 'https://demo.test';
  const OLD_URL = SITE + '/cat/old';
  const PAGE_KEY = 'demo|' + OLD_URL;
  const HLS_KEY = SITE + '/seg/1.ts';
  const DOC_KEY = 'sv.docv1.testdoc';

  function idbOpen(name, version, upgrade) {
    return new Promise(function (res, rej) {
      const rq = indexedDB.open(name, version);
      rq.onupgradeneeded = function () { try { upgrade && upgrade(rq.result); } catch (e) { } };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function idbDelete(name) {
    return new Promise(function (res) {
      const rq = indexedDB.deleteDatabase(name);
      rq.onsuccess = res; rq.onerror = res; rq.onblocked = res;
    });
  }
  /* 保证库存在且 stores 齐全：先开，缺 store 就删库重开（首启迁移可能刚删过库） */
  async function idbEnsure(name, version, stores, upgrade) {
    let db = await idbOpen(name, version, upgrade);
    if (stores.some(function (s) { return !db.objectStoreNames.contains(s); })) {
      db.close();
      await idbDelete(name);
      db = await idbOpen(name, version, upgrade);
    }
    return db;
  }
  function txDone(tx) { return new Promise(function (res) { tx.oncomplete = res; tx.onerror = res; tx.onabort = res; }); }

  /* 种入旧格式数据 */
  localStorage.setItem('rouparser.cache.page.demo.' + OLD_URL, JSON.stringify({
    at: Date.now(), d: { type: 'list', title: '旧页面', cards: [{ title: 'old' }] }
  }));
  localStorage.setItem('sv.docv1.base', 'https://cdn.jsdelivr.net/gh/x@main/docs/');
  localStorage.setItem('sv.docv1.autoFollow', '0');
  localStorage.setItem('sv.docv1.idx', JSON.stringify({ docs: [{ key: 'testdoc', title: 'T', file: 'testdoc.md' }] }));
  localStorage.setItem(DOC_KEY, JSON.stringify({ text: '# old doc', updated: '2026-01-01', sha: 'abc', size: 9, at: new Date().toISOString() }));

  const pdb = await idbEnsure('sv-cache', 2, ['pages', 'meta'], function (db) {
    if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'k' });
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
  });
  {
    const tx = pdb.transaction(['pages', 'meta'], 'readwrite');
    tx.objectStore('pages').put({ k: PAGE_KEY, d: { type: 'list', title: 'IDB 旧页', cards: [{ title: 'idb' }] }, at: Date.now(), sig: 'sig1', size: 4242 });
    tx.objectStore('meta').put({ k: PAGE_KEY, s: 'demo', u: OLD_URL, a: Date.now(), z: 4242, h: 0, seg: 'p' });
    await txDone(tx);
  }
  pdb.close();

  const hdb = await idbEnsure('rou_hls_v1', 1, ['seg'], function (db) {
    if (!db.objectStoreNames.contains('seg')) db.createObjectStore('seg', { keyPath: 'k' });
  });
  {
    const tx = hdb.transaction(['seg'], 'readwrite');
    tx.objectStore('seg').put({ k: HLS_KEY, at: Date.now(), size: 4, data: new Uint8Array([1, 2, 3, 4]).buffer });
    await txDone(tx);
  }
  hdb.close();

  /* 执行迁移 */
  const mig = await Cache.migrate(true);
  detail.migrate = mig;
  checks['迁移: ok'] = !!(mig && mig.ok);
  checks['迁移: 至少导入 4 条'] = !!mig && mig.imported >= 4;
  checks['迁移: 新旧页面/HLS/文档都覆盖'] = !!mig && mig.counts && mig.counts.pages >= 1 &&
    mig.counts.hls >= 1 && mig.counts.legacy >= 1 && mig.counts.docs >= 2;

  const rows = Native.__cacheRows();
  detail.rows = rows;
  const pageRow = rows.filter(function (r) { return r.key === PAGE_KEY; })[0];
  const hlsRow = rows.filter(function (r) { return r.key === HLS_KEY; })[0];
  checks['迁移: 页面行 kind=page 且 bytes 保留'] = !!pageRow && pageRow.kind === 'page' && Number(pageRow.bytes) === 4242;
  checks['迁移: HLS 行 kind=hls'] = !!hlsRow && hlsRow.kind === 'hls' && Number(hlsRow.bytes) === 4;
  checks['迁移: 文档正文 kind=docs'] = rows.some(function (r) { return r.key === DOC_KEY && r.kind === 'docs'; });
  checks['迁移: 文档索引 kind=docidx'] = rows.some(function (r) { return r.kind === 'docidx'; });
  checks['迁移: 配置 kind=docmeta'] = rows.some(function (r) { return r.key === 'sv.docv1.base' && r.kind === 'docmeta'; });

  /* 迁移后可读 */
  const hit = await Cache.get('demo', OLD_URL, 'sig1');
  detail.hit = hit && hit.d ? { at: hit.at, tier: hit.tier } : hit;
  checks['迁移: Cache.get 命中旧页面'] = !!hit && !!hit.d && (hit.d.title === 'IDB 旧页' || hit.d.title === '旧页面');
  const ab = await Cache.hls.get(HLS_KEY);
  const hlsBytes = ab ? Array.from(new Uint8Array(ab)) : [];
  checks['迁移: HLS 分片字节完整'] = hlsBytes.length === 4 && hlsBytes[0] === 1 && hlsBytes[3] === 4;
  const rawDoc = Cache.docs.getRawSync(DOC_KEY);
  checks['迁移: 文档正文可读'] = !!rawDoc && rawDoc.indexOf('old doc') >= 0;
  checks['迁移: 自动跟随开关保留'] = DocsRemote.autoFollow() === false;

  /* 旧存储已删 */
  checks['迁移: 旧 localStorage 页面键已删'] = localStorage.getItem('rouparser.cache.page.demo.' + OLD_URL) === null;
  checks['迁移: 旧文档键已删'] = localStorage.getItem(DOC_KEY) === null;
  const reopened = await idbOpen('sv-cache');
  const hasPages = reopened.objectStoreNames.contains('pages');
  reopened.close();
  checks['迁移: 旧 sv-cache 库已删'] = hasPages === false;
  const reopenedHls = await idbOpen('rou_hls_v1');
  const hasSeg = reopenedHls.objectStoreNames.contains('seg');
  reopenedHls.close();
  checks['迁移: 旧 rou_hls_v1 库已删'] = hasSeg === false;

  /* 幂等 + 统计口径 */
  const again = await Cache.migrate(false);
  detail.again = again;
  checks['迁移: 第二次幂等跳过'] = !!(again && again.skipped === true);
  const st = await Cache.stats();
  detail.stats = st;
  checks['迁移: 页面统计 > 0'] = st.store.bytes >= 4242 && st.store.count >= 1;
  checks['迁移: HLS 统计 bytes=4'] = st.hls.bytes === 4 && st.hls.count === 1;
  checks['迁移: 文档统计 > 0'] = st.docs.bytes > 0 && st.docs.keys >= 1;
  checks['迁移: 总量含三层'] = st.total >= 4242 + 4 + 1;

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
  /* 等首启那次空迁移跑完，避免和下面种入的旧数据抢时序 */
  await evaluate('Cache.migrate(false)');
  await evaluate('new Promise(function(r){ setTimeout(r, 300) })', true);
  const result = await evaluate('(' + testFn.toString() + ')()', true);
  console.log(JSON.stringify(result, null, 1));
  console.log(result && result.pass ? 'CACHE-MIGRATE-070 PASS' : 'CACHE-MIGRATE-070 FAIL');
  await call('Browser.close').catch(() => { });
  server.close();
  process.exit(result && result.pass ? 0 : 1);
} catch (e) {
  console.error('[ccmig] ' + (e && e.stack || e));
  console.error(childErr.slice(-1500));
  try { child.kill(); } catch (x) { }
  server.close();
  process.exit(1);
}
