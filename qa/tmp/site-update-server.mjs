#!/usr/bin/env node
// site-update-server.mjs —— 站点脚本热更新端到端（真 HTTP 本地服务器 + headless Edge）
//
// 覆盖（负责人追加的硬性要求）：
//   有新版 / 无新版 / 304 条件请求 / 清单 JSON / zip 多文件 / 脚本编译失败保留旧版 / 回滚
//   auto 静默替换并提示 / prompt 出提示卡片（点更新才替换）/ off 完全不请求
// 服务器真实计数：304 阶段没有全量下载、off 站点 0 次请求。
//
// 断言数 = 页面断言（DOM/DB/UI 语义）+ 服务器侧断言（请求/条件头/下载次数）。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(path.dirname(HERE));
const ASSETS = path.join(ROOT, 'app/src/main/assets');
const TAG = 'SUSRV';

const V1 = '/* @version 1.0.0 */\nexport default { name: "端到端站点", site: "https://e2e.example.com/", parse(url, html) { return { cards: [], v: 1 }; } };';
const V2 = '/* @version 2.0.0 */\nexport default { name: "端到端站点", site: "https://e2e.example.com/", parse(url, html) { return { cards: [], v: 2 }; } };';
const V3 = '/* @version 3.0.0 */\nexport default { name: "端到端站点", site: "https://e2e.example.com/", parse(url, html) { return { cards: [], v: 3 }; } };';
const BAD = 'export default { name: "坏脚本", parse( { return 1; } };';
const sha = (s) => 'sha256:' + crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

const state = { version: 'v1', etag: '"e-v1"' };
const VERS = {
  v1: { body: V1, etag: '"e-v1"', lastMod: 'Mon, 01 Jan 2024 00:00:00 GMT' },
  v2: { body: V2, etag: '"e-v2"', lastMod: 'Tue, 02 Jan 2024 00:00:00 GMT' },
  v3: { body: V3, etag: '"e-v3"', lastMod: 'Wed, 03 Jan 2024 00:00:00 GMT' },
  broken: { body: BAD, etag: '"e-broken"', lastMod: 'Thu, 04 Jan 2024 00:00:00 GMT' }
};
const stats = { log: [], byPath: {} };
function note(p, status, req) {
  const e = stats.byPath[p] || (stats.byPath[p] = { full: 0, nm304: 0, other: 0, lastHeaders: {}, nm304Headers: {} });
  if (status === 304) { e.nm304++; e.nm304Headers = Object.assign({}, req.headers); }
  else if (status === 200) e.full++;
  else e.other++;
  e.lastHeaders = Object.assign({}, req.headers);
  stats.log.push({ p: p, status: status });
}

/* IEEE CRC32：ImportPack.readZip 现在对每个条目校验 CRC（0.9.x），测试 zip 必须写真值 */
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/* 最小 stored zip（ImportPack.readZip 用 method 0 直读；CRC 必须正确） */
function zipStore(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const names = Object.keys(files);
  for (const name of names) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(files[name], 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat(chunks.concat([cdBuf, eocd]));
}

function serve(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const json = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  if (p === '/__ctl') {
    if (u.searchParams.get('version')) state.version = u.searchParams.get('version');
    if (u.searchParams.get('etag')) state.etag = u.searchParams.get('etag');
    if (state.version !== '__keep') state.etag = VERS[state.version] ? VERS[state.version].etag : state.etag;
    return json(200, { ok: true, version: state.version, etag: state.etag });
  }
  if (p === '/__stats') {
    return json(200, { ok: true, byPath: stats.byPath, log: stats.log });
  }
  const scriptResp = (body, etag, lastMod) => {
    if (req.headers['if-none-match'] === etag) { note(p, 304, req); res.writeHead(304, { ETag: etag }); return res.end(); }
    note(p, 200, req);
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', ETag: etag, 'Last-Modified': lastMod, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  if (p === '/script.js' || p === '/off.js' || p === '/new.js') {
    const v = VERS[state.version] || VERS.v1;
    return scriptResp(v.body, v.etag, v.lastMod);
  }
  if (p === '/manifest.json') {
    const v = VERS[state.version] || VERS.v1;
    if (req.headers['if-none-match'] === v.etag + '-m') { note(p, 304, req); res.writeHead(304, { ETag: v.etag + '-m' }); return res.end(); }
    note(p, 200, req);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ETag: v.etag + '-m', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ version: 'v-' + state.version, hash: sha(v.body), url: '/script.js' }));
  }
  if (p === '/site.zip') {
    const body = zipStore({ 'index.js': V2, 'lib/extra.js': 'export const X = 42;\n' });
    if (req.headers['if-none-match'] === '"z1"') { note(p, 304, req); res.writeHead(304, { ETag: '"z1"' }); return res.end(); }
    note(p, 200, req);
    res.writeHead(200, { 'Content-Type': 'application/zip', ETag: '"z1"', 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  if (p.startsWith('/assets/')) {
    const rel = decodeURIComponent(p.slice('/assets/'.length));
    const file = path.join(ASSETS, rel);
    if (!file.startsWith(ASSETS) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); return res.end('not found');
    }
    const ext = path.extname(file);
    const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(file));
  }
  if (p === '/' || p === '/__page') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(pageHtml());
  }
  res.writeHead(404);
  res.end('not found');
}

let pageBody = '';
let serverPort = 0;
function pageHtml() { return pageBody; }

function edge() {
  return ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
}

function runEdge(pageUrl) {
  return new Promise((resolve, reject) => {
    const exe = edge();
    if (!exe) return reject(new Error('Edge not found'));
    const ud = path.join(process.env.TEMP || '.', 'su-srv-' + Math.random().toString(16).slice(2, 8));
    const child = spawn(exe, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-web-security', '--allow-file-access-from-files', '--user-data-dir=' + ud,
      '--window-size=900,1600', '--virtual-time-budget=60000', '--dump-dom', pageUrl
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (b) => { out += b; });
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { } reject(new Error('edge timeout')); }, 180000);
    child.on('error', reject);
    child.on('exit', () => { clearTimeout(timer); resolve(out); });
  });
}

const PAGE_SCRIPT = (base) => `
(function () {
  window.Native = new Proxy({}, { get: function (t, k) {
    if (typeof k !== 'string') return undefined;
    if (k === 'versionName') return function () { return '0.8.4-test'; };
    if (k === 'versionCode') return function () { return '{"versionCode":163}'; };
    if (k === 'deviceInfo') return function () { return '{"model":"headless","sdk":34}'; };
    if (k === 'filesDir') return function () { return '/tmp/files'; };
    return function () { return '{"ok":true}'; };
  }, has: function () { return true; } });
  window.__checks = {};
  function out(o) { var p = document.createElement('pre'); p.textContent = '${TAG} ' + JSON.stringify(o); document.body.appendChild(p); }
  window.onerror = function (m, s, l, c) { try { out({ error: String(m) + ' @' + l + ':' + c }); } catch (e) { } };
  window.addEventListener('unhandledrejection', function (e) { try { out({ error: 'unhandled: ' + String(e.reason && e.reason.message || e.reason) }); } catch (x) { } });
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function waitFor(fn, ms) { var t0 = Date.now(); return (function loop() { if (fn()) return Promise.resolve(true); if (Date.now() - t0 > (ms || 5000)) return Promise.resolve(false); return wait(40).then(loop); })(); }
  function addSite(id, name, host, script, extra) { DB.saveSite(Object.assign({ id: id, name: name, type: 'js', script: script, site: host, enabled: true }, extra || {})); try { Engine.invalidate(id); } catch (e) { } }
  function stats() { return fetch('${base}/__stats').then(function (r) { return r.json(); }); }

  /* 真实 HTTP：Net.request 落到浏览器 fetch（桌面 headless 没有原生桥；DoH/代理不参与本测试） */
  Net.request = function (method, url, opt) {
    return fetch(url, { method: method, headers: (opt && opt.headers) || {}, cache: 'no-store' }).then(function (r) {
      return r.arrayBuffer().then(function (buf) {
        var h = {}; r.headers.forEach(function (v, k) { h[k] = v; });
        return { status: r.status, url: r.url || url, ms: 1, headers: h, txt: new TextDecoder('utf-8').decode(buf), bytes: new Uint8Array(buf) };
      });
    });
  };

  (async function () {
    var C = window.__checks;
    var H1 = SiteUpdate.bundleHash(${JSON.stringify(V1)}, {}, '');
    var H2 = SiteUpdate.bundleHash(${JSON.stringify(V2)}, {}, '');
    var H3 = SiteUpdate.bundleHash(${JSON.stringify(V3)}, {}, '');
    var ctl = function (v) { return fetch('${base}/__ctl?version=' + v).then(function (r) { return r.json(); }); };

    /* A) 无新版：auto 检查 → 不替换 */
    await ctl('v1');
    addSite('srv_a', '端到端A', 'https://e2e.example.com', ${JSON.stringify(V1)}, {
      type: 'js', update: { source: '${base}/script.js', mode: 'auto', checkedAt: 0, hash: H1 }
    });
    var rA = await SiteUpdate.checkForSite('srv_a');
    C.noUpdateDetected = !!(rA && rA.ok === true && rA.hasUpdate === false);
    C.noUpdateKept = DB.site('srv_a').script === ${JSON.stringify(V1)};
    C.noUpdateResult = DB.site('srv_a').update.lastResult === 'current';

    /* B) 有新版 + auto 静默替换并提示 */
    var gotToast = '';
    var oToast = UI.toast;
    UI.toast = function (m) { if (String(m).indexOf('站点脚本已更新到') >= 0) gotToast = String(m); try { oToast.call(UI, m); } catch (e) { } };
    await ctl('v2');
    var rB = await SiteUpdate.checkForSite('srv_a');
    UI.toast = oToast;
    C.autoUpdated = !!(rB && rB.ok === true && rB.updated === true);
    C.autoScriptV2 = DB.site('srv_a').script === ${JSON.stringify(V2)};
    C.autoHashV2 = DB.site('srv_a').update.hash === H2;
    C.autoToast = gotToast.indexOf('站点脚本已更新到') >= 0;
    C.autoPrev = !!(DB.site('srv_a')._prev && DB.site('srv_a')._prev.hash === H1);

    /* C) 304：条件请求不下载（服务器计数对比） */
    var before = await stats();
    var beforeFull = (before.byPath['/script.js'] || {}).full || 0;
    var before304 = (before.byPath['/script.js'] || {}).nm304 || 0;
    addSite('srv_c', '端到端C', 'https://e2e.example.com', ${JSON.stringify(V2)}, {
      type: 'js', update: { source: '${base}/script.js', mode: 'prompt', checkedAt: 0, hash: H2, etag: '"e-v2"' }
    });
    var rC = await SiteUpdate.check('srv_c');
    var after = await stats();
    C.nm304Detected = !!(rC && rC.ok === true && rC.notModified === true);
    C.nm304NoFullDownload = ((after.byPath['/script.js'] || {}).full || 0) === beforeFull;
    C.nm304Counted = ((after.byPath['/script.js'] || {}).nm304 || 0) === before304 + 1;
    C.nm304SentHeader = ((after.byPath['/script.js'] || {}).lastHeaders['if-none-match'] === '"e-v2"');

    /* D) 脚本编译失败：拒绝替换，保留旧版 */
    await ctl('broken');
    addSite('srv_bad', '端到端D', 'https://e2e.example.com', ${JSON.stringify(V2)}, {
      type: 'js', update: { source: '${base}/script.js', mode: 'prompt', checkedAt: 0, hash: H2 }
    });
    var rDChk = await SiteUpdate.check('srv_bad');
    C.brokenDetected = !!(rDChk && rDChk.hasUpdate === true);
    var rD = await SiteUpdate.apply('srv_bad');
    C.brokenRejected = !!(rD && rD.ok === false && rD.code === 'invalid');
    C.brokenKeptOld = DB.site('srv_bad').script === ${JSON.stringify(V2)};
    C.brokenObservable = DB.site('srv_bad').update.lastResult === 'invalid' && !!DB.site('srv_bad').update.error;

    /* E) 替换 + 回滚（恢复上一版 hash） */
    await ctl('v3');
    addSite('srv_rb', '端到端E', 'https://e2e.example.com', ${JSON.stringify(V2)}, {
      type: 'js', update: { source: '${base}/script.js', mode: 'prompt', checkedAt: 0, hash: H2 }
    });
    await SiteUpdate.check('srv_rb');
    var rE1 = await SiteUpdate.apply('srv_rb');
    C.rollbackApplied = !!(rE1 && rE1.ok === true && rE1.updated === true && DB.site('srv_rb').update.hash === H3);
    var rE2 = SiteUpdate.rollback('srv_rb');
    C.rollbackOk = !!(rE2 && rE2.ok === true && rE2.hash === H2);
    C.rollbackScriptV2 = DB.site('srv_rb').script === ${JSON.stringify(V2)};
    C.rollbackHashV2 = DB.site('srv_rb').update.hash === H2;
    C.rollbackNoPrev = !DB.site('srv_rb')._prev;

    /* F) prompt：卡片 → 点「更新」才替换 */
    await ctl('v2');
    addSite('srv_p', '端到端F', 'https://e2e.example.com', ${JSON.stringify(V1)}, {
      type: 'js', update: { source: '${base}/new.js', mode: 'prompt', checkedAt: 0, hash: H1 }
    });
    var rF = await SiteUpdate.checkForSite('srv_p');
    C.promptDialog = !!(document.querySelector('#dialog.on') && document.querySelector('#dialog.on').textContent.indexOf('站点脚本有更新') >= 0);
    C.promptNotYet = DB.site('srv_p').script === ${JSON.stringify(V1)};
    var yes = document.querySelector('#dialog.on [data-yes]');
    if (yes) yes.click();
    await waitFor(function () { return DB.site('srv_p').script === ${JSON.stringify(V2)}; }, 5000);
    C.promptApplied = DB.site('srv_p').script === ${JSON.stringify(V2)};
    C.promptClosed = !document.querySelector('#dialog.on');

    /* G) off：完全不请求（服务器 /off.js 计数为 0） */
    await ctl('v2');
    addSite('srv_off', '端到端G', 'https://e2e.example.com', ${JSON.stringify(V1)}, {
      type: 'js', update: { source: '${base}/off.js', mode: 'off', checkedAt: 0, hash: H1 }
    });
    var rG = await SiteUpdate.onSiteOpen('srv_off');
    C.offSkipped = !!(rG && rG.skipped === true && rG.reason === 'off');
    var stG = await stats();
    C.offZeroRequests = !(stG.byPath['/off.js'] && stG.byPath['/off.js'].full > 0);
    C.offKeptScript = DB.site('srv_off').script === ${JSON.stringify(V1)};

    /* H) 清单 JSON：{version,hash,url} → 二次下载脚本并替换 */
    await ctl('v2');
    addSite('srv_man', '端到端H', 'https://e2e.example.com', ${JSON.stringify(V1)}, {
      type: 'js', update: { source: '${base}/manifest.json', mode: 'auto', checkedAt: 0, hash: H1 }
    });
    var rH = await SiteUpdate.checkForSite('srv_man');
    C.manifestUpdated = !!(rH && rH.ok === true && rH.updated === true);
    C.manifestScriptV2 = DB.site('srv_man').script === ${JSON.stringify(V2)};
    C.manifestHashV2 = DB.site('srv_man').update.hash === H2;
    var stH = await stats();
    C.manifestFetched = !!((stH.byPath['/manifest.json'] || {}).full > 0);
    C.manifestScriptFetched = !!((stH.byPath['/script.js'] || {}).full > 0);

    /* I) zip 多文件：解包成 files + entry，hash 走 bundle 规则 */
    await ctl('v2');
    addSite('srv_zip', '端到端I', 'https://e2e.example.com', ${JSON.stringify(V1)}, {
      type: 'js', update: { source: '${base}/site.zip', mode: 'auto', checkedAt: 0, hash: H1 }
    });
    var rI = await SiteUpdate.checkForSite('srv_zip');
    C.zipApplied = !!(rI && rI.ok === true && rI.updated === true);
    var dz = DB.site('srv_zip');
    C.zipFiles = !!(dz.files && dz.files['index.js'] && dz.files['lib/extra.js']);
    C.zipScriptV2 = dz.script === ${JSON.stringify(V2)};
    C.zipHashBundle = dz.update.hash === SiteUpdate.bundleHash(${JSON.stringify(V2)}, dz.files, dz.entry);

    var fails = Object.keys(C).filter(function (k) { return !C[k]; });
    out({ checks: C, pass: fails.length === 0, total: Object.keys(C).length, fail: fails });
  })().catch(function (e) { out({ error: String((e && e.message) || e) + ' | ' + String(e && e.stack || '') }); });
})();
`;

function buildPage(port) {
  const base = 'http://127.0.0.1:' + port;
  const src = fs.readFileSync(path.join(ASSETS, 'index.html'), 'utf8');
  /* base 放 head（资源走 /assets/）；测试脚本放 </body> 前：此时 DB/Engine/SiteUpdate/UI/DOM 都已就绪 */
  const withBase = src.replace(/<head>/i, '<head>\n<base href="/assets/">\n');
  const inject = '<script>' + PAGE_SCRIPT(base) + '</script>\n';
  const i = withBase.lastIndexOf('</body>');
  return withBase.slice(0, i) + inject + withBase.slice(i);
}

async function main() {
  const server = http.createServer(serve);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  serverPort = server.address().port;
  pageBody = buildPage(serverPort);
  console.log('# local server http://127.0.0.1:' + serverPort);

  let dump = '';
  try {
    dump = await runEdge('http://127.0.0.1:' + serverPort + '/__page');
  } finally {
    server.close();
  }
  const m = new RegExp(TAG + ' (\\{[\\s\\S]*?\\})</pre>', 'g');
  const found = [...String(dump).matchAll(m)].map((x) => x[1]);
  const rows = found.map((s) => { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
  const errRow = rows.find((r) => r && r.error);
  if (errRow) console.error('page error:', errRow.error);
  const row = rows.find((r) => r && r.checks);
  if (!row) {
    try { fs.writeFileSync(path.join(HERE, 'site-update-server.dom.html'), String(dump), 'utf8'); } catch (e) { }
    console.error('FAIL: no page checks; rows=' + JSON.stringify(rows).slice(0, 400));
    console.error('dump head: ' + String(dump).slice(0, 1200).replace(/\n/g, ' '));
    process.exit(1);
  }

  /* 服务器侧断言 */
  let srvChecks = 0, srvFail = 0;
  const srv = (name, cond, detail) => {
    srvChecks++;
    if (!cond) srvFail++;
    console.log((cond ? 'PASS  ' : 'FAIL  ') + 'server: ' + name + (detail === undefined ? '' : '  (' + String(detail).slice(0, 160) + ')'));
  };
  const scriptStats = stats.byPath['/script.js'] || { full: 0, nm304: 0 };
  const offStats = stats.byPath['/off.js'] || { full: 0, nm304: 0 };
  const manStats = stats.byPath['/manifest.json'] || { full: 0, nm304: 0 };
  const zipStats = stats.byPath['/site.zip'] || { full: 0, nm304: 0 };
  srv('304 真的发生过', scriptStats.nm304 >= 1, scriptStats.nm304);
  srv('304 请求带 If-None-Match', !!(scriptStats.nm304Headers && scriptStats.nm304Headers['if-none-match']), JSON.stringify(scriptStats.nm304Headers || {}).slice(0, 120));
  srv('off 站点 0 次请求', offStats.full + offStats.nm304 === 0, JSON.stringify(offStats));
  srv('清单被请求过', manStats.full >= 1, manStats.full);
  srv('zip 被请求过', zipStats.full >= 1, zipStats.full);
  srv('有 200 的全量下载（更新场景）', scriptStats.full >= 1, scriptStats.full);

  const pageChecks = row.checks || {};
  const pageFail = Object.keys(pageChecks).filter((k) => !pageChecks[k]);
  console.log('');
  console.log('page checks: ' + Object.keys(pageChecks).length + ', server checks: ' + srvChecks +
    ', total: ' + (Object.keys(pageChecks).length + srvChecks));
  if (!row.pass || srvFail) {
    console.error('FAIL: ' + (pageFail.join(', ') || '') + (srvFail ? (' | server fail ' + srvFail) : ''));
    process.exit(1);
  }
  console.log('PASS: site-update-server (' + (Object.keys(pageChecks).length + srvChecks) + ' checks)');
}

main().catch((e) => { console.error('FAIL harness: ' + ((e && e.stack) || e)); process.exit(1); });
