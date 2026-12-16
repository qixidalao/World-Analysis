#!/usr/bin/env node
/*
 * 0.8.3 断言：HLS / 大正文 / 下载 / Cache 大 body 移出同步桥。
 *
 * 两部分：
 *   1) headless JS：在 vm 里加载真实的 bridge-channel.js / net.js / cache/native.js，
 *      用假 Native 模拟 Java 侧文件通道，断言：
 *        · 2MB 大负载只回调摘要、分块异步读（单次跨桥 < 256KB），内容与原文一致；
 *        · 256KB 以下仍走旧的内联 b64/txt / cacheGet / cacheSet(If) 路径；
 *        · Cache 大文本/HLS 二进制走 cacheSetFile / cacheGetFile + spool；
 *        · HLS 分片经 spool 通道合并后与直接下载逐字节、SHA-256 一致。
 *   2) host JVM：编译并运行 BridgePolicy / SpoolStore / HlsMerger（纯 Java）断言：
 *        · 阈值 256KB、块 64KB；
 *        · 2MB+ 分块写读一致、路径越界拒绝；
 *        · HlsMerger.merge 产物与直接下载逐字节、SHA-256 一致。
 *      另对 Java/JS 源码做少量静态断言（下载回调只带路径摘要、进度事件化）。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const A = (p) => path.join(root, p);
const readText = (p) => fs.readFileSync(A(p), 'utf8');

let passed = 0;
const failures = [];
function ok(cond, name) {
  if (cond) {
    passed++;
    console.log('OK   ' + name);
  } else {
    failures.push(name);
    console.log('FAIL ' + name);
  }
}
function eq(a, b, name) {
  ok(a === b, name + (a === b ? '' : '（got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + '）'));
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/* ============================ 1. headless JS ============================ */
const CHUNK = 64 * 1024;
const THRESHOLD = 256 * 1024;

const spoolFiles = new Map();       // spoolPath -> Buffer
const writeAcc = new Map();         // spoolPath -> Buffer（JS 分块写累计）
const cacheStore = new Map();       // key -> {kind,site,url,buf,bytes,createdAt}
const responses = new Map();        // url -> 响应描述
let nextSpool = 0;
let stats = null;
let sandbox = null;
let rtSpoolPath = '';
let rtInlinePayload = '';
let pySpoolPath = '';
let pyInlinePayload = '';
let wfSpoolPath = '';
let wfInlineHtml = '<html>inline-wf</html>';

function postRt(cbId, text) {
  const s = String(text);
  if (s.length > stats.maxRtCbChars) stats.maxRtCbChars = s.length;
  sandbox.__rtCb(cbId, s);
}
function postPy(id, text) {
  const s = String(text);
  if (s.length > stats.maxPyCbChars) stats.maxPyCbChars = s.length;
  sandbox.__pyCb(id, s);
}
function postWf(wid, html, finalUrl, err, spoolPath) {
  if (html && html.length > stats.maxWebFetchCbChars) stats.maxWebFetchCbChars = html.length;
  sandbox.__svWebFetchResult(wid, html, finalUrl, err, spoolPath);
}

function resetStats() {
  stats = {
    req: 0,
    spoolReads: 0,
    spoolWrites: 0,
    spoolDeletes: 0,
    cacheMetaCalls: 0,
    cacheGetCalls: 0,
    cacheSetCalls: 0,
    cacheGetFileCalls: 0,
    cacheSetFileCalls: 0,
    maxNetCbChars: 0,
    maxSpoolChunkChars: 0,
    maxSpoolWriteChunkChars: 0,
    maxCacheCbChars: 0,
    maxRtCbChars: 0,
    maxPyCbChars: 0,
    maxWebFetchCbChars: 0,
    lastSpoolPath: ''
  };
}
resetStats();

const spoolPathOf = (prefix, id) => '/fake/spool/' + prefix + '_' + id + '.bin';

function postNet(id, obj) {
  const json = JSON.stringify(obj);
  if (json.length > stats.maxNetCbChars) stats.maxNetCbChars = json.length;
  sandbox.__netCb(id, json);
}

function fakeReq(id, method, url) {
  stats.req++;
  const r = responses.get(String(url));
  setTimeout(function () {
    if (!r) {
      postNet(id, { status: 404, url: String(url), txt: '' });
      return;
    }
    if (r.mode === 'inline-text') {
      postNet(id, { status: 200, url: String(url), txt: r.text });
      return;
    }
    if (r.mode === 'inline-binary') {
      postNet(id, { status: 200, url: String(url), b64: Buffer.from(r.data).toString('base64') });
      return;
    }
    const buf = r.mode === 'spool-text' ? Buffer.from(r.text, 'utf8') : Buffer.from(r.data);
    const sp = spoolPathOf('net', ++nextSpool);
    spoolFiles.set(sp, buf);
    stats.lastSpoolPath = sp;
    postNet(id, {
      status: 200, url: String(url), spool: true,
      spoolKind: r.mode === 'spool-text' ? 'text' : 'binary',
      spoolPath: sp, bytes: buf.length
    });
  }, 0);
}

function fakeSpoolRead(id, spoolPath) {
  stats.spoolReads++;
  const buf = spoolFiles.get(String(spoolPath));
  if (!buf) {
    setTimeout(function () { sandbox.__spoolCb(id, 0, '', true, 'spool file not found'); }, 0);
    return;
  }
  let seq = 0;
  function send() {
    const off = seq * CHUNK;
    const part = buf.subarray(off, Math.min(off + CHUNK, buf.length));
    const eof = off + part.length >= buf.length;
    const b64 = part.toString('base64');
    if (b64.length > stats.maxSpoolChunkChars) stats.maxSpoolChunkChars = b64.length;
    sandbox.__spoolCb(id, seq, b64, eof, '');
    seq++;
    if (!eof) setTimeout(send, 0);
  }
  setTimeout(send, 0);
}

function fakeSpoolWriteChunk(id, seq, b64) {
  stats.spoolWrites++;
  const text = String(b64 == null ? '' : b64);
  if (text.length > stats.maxSpoolWriteChunkChars) stats.maxSpoolWriteChunkChars = text.length;
  const part = Buffer.from(text, 'base64');
  const p = spoolPathOf('user', String(id));
  const prev = (seq === 0 || !writeAcc.has(p)) ? Buffer.alloc(0) : writeAcc.get(p);
  const next = Buffer.concat([prev, part]);
  writeAcc.set(p, next);
  spoolFiles.set(p, next);
  return JSON.stringify({ ok: true, path: p, bytes: next.length });
}

function fakeSpoolDelete(spoolPath) {
  stats.spoolDeletes++;
  const p = String(spoolPath);
  const deleted = spoolFiles.delete(p);
  writeAcc.delete(p);
  return JSON.stringify({ ok: true, deleted: deleted });
}

function fakeCacheGet(key) {
  stats.cacheGetCalls++;
  const e = cacheStore.get(String(key));
  if (!e) return JSON.stringify({ hit: false, gen: 1 });
  const body = e.kind === 'hls' ? e.buf.toString('base64') : e.buf.toString('utf8');
  return JSON.stringify({
    hit: true, body: body, bytes: e.bytes, gen: 1, kind: e.kind, site: e.site,
    url: e.url, createdAt: e.createdAt, b64: e.kind === 'hls', expiresAt: 0, rowGen: 1
  });
}

function fakeCacheMeta(key) {
  stats.cacheMetaCalls++;
  const e = cacheStore.get(String(key));
  if (!e) return JSON.stringify({ hit: false, gen: 1 });
  return JSON.stringify({
    hit: true, kind: e.kind, site: e.site, url: e.url, bytes: e.bytes,
    bodyBytes: e.buf.length, createdAt: e.createdAt, expiresAt: 0, gen: 1, rowGen: 1,
    b64: e.kind === 'hls'
  });
}

function fakeCacheSetIf(key, site, kind, url, body, bytes, ttlSec, expectGen) {
  stats.cacheSetCalls++;
  if (Number(expectGen) >= 0 && Number(expectGen) !== 1) {
    return JSON.stringify({ ok: false, stale: true, gen: 1 });
  }
  const buf = kind === 'hls' ? Buffer.from(String(body || ''), 'base64') : Buffer.from(String(body || ''), 'utf8');
  const useBytes = Number(bytes) > 0 ? Number(bytes) : buf.length;
  cacheStore.set(String(key), {
    kind: String(kind || ''), site: String(site || ''), url: String(url || ''),
    buf: buf, bytes: useBytes, createdAt: Date.now()
  });
  return JSON.stringify({ ok: true, gen: 1, bytes: useBytes });
}

function fakeCacheSet(key, site, kind, url, body, bytes, ttlSec) {
  stats.cacheSetCalls++;
  return fakeCacheSetIf(key, site, kind, url, body, bytes, ttlSec, 1);
}

function postCache(cbId, obj) {
  const json = JSON.stringify(obj);
  if (json.length > stats.maxCacheCbChars) stats.maxCacheCbChars = json.length;
  sandbox.__cacheCb(cbId, json);
}

function fakeCacheGetFile(cbId, key) {
  stats.cacheGetFileCalls++;
  const e = cacheStore.get(String(key));
  setTimeout(function () {
    if (!e) {
      postCache(cbId, { hit: false, gen: 1 });
      return;
    }
    const p = spoolPathOf('cache', ++nextSpool);
    spoolFiles.set(p, Buffer.from(e.buf));
    postCache(cbId, {
      hit: true, kind: e.kind, site: e.site, url: e.url, bytes: e.bytes,
      bodyBytes: e.buf.length, createdAt: e.createdAt, expiresAt: 0, gen: 1, rowGen: 1,
      b64: e.kind === 'hls', spoolPath: p,
      spoolKind: e.kind === 'hls' ? 'binary' : 'text'
    });
  }, 0);
}

function fakeCacheSetFile(cbId, id, key, site, kind, url, bytes, ttlSec, expectGen) {
  stats.cacheSetFileCalls++;
  const p = spoolPathOf('user', String(id));
  const buf = spoolFiles.get(p);
  setTimeout(function () {
    if (!buf) {
      postCache(cbId, { ok: false, error: 'read_failed' });
      return;
    }
    if (Number(expectGen) >= 0 && Number(expectGen) !== 1) {
      postCache(cbId, { ok: false, stale: true, gen: 1 });
      return;
    }
    const useBytes = Number(bytes) > 0 ? Number(bytes) : buf.length;
    cacheStore.set(String(key), {
      kind: String(kind || ''), site: String(site || ''), url: String(url || ''),
      buf: Buffer.from(buf), bytes: useBytes, createdAt: Date.now()
    });
    spoolFiles.delete(p);
    writeAcc.delete(p);
    postCache(cbId, { ok: true, gen: 1, bytes: useBytes });
  }, 0);
}

const nativeFake = {
  req: fakeReq,
  reqProxy: fakeReq,
  reqBody: (id, method, url) => fakeReq(id, method, url),
  reqProxyBody: (id, method, url) => fakeReq(id, method, url),
  reqCancel: function () { },
  webCookies: () => JSON.stringify({ ok: true, cookie: '' }),
  spoolRead: fakeSpoolRead,
  spoolWriteChunk: fakeSpoolWriteChunk,
  spoolDelete: fakeSpoolDelete,
  cacheMeta: fakeCacheMeta,
  cacheGet: fakeCacheGet,
  cacheSet: fakeCacheSet,
  cacheSetIf: fakeCacheSetIf,
  cacheGetFile: fakeCacheGetFile,
  cacheSetFile: fakeCacheSetFile,
  cacheGen: () => 1,
  cacheHas: (key) => JSON.stringify({ has: cacheStore.has(String(key)), gen: 1 }),
  cacheDel: () => JSON.stringify({ ok: true, removed: 1 }),
  cacheTrim: () => JSON.stringify({ ok: true, removed: 0 }),
  cacheStats: () => JSON.stringify({ totalBytes: 0, entries: cacheStore.size, zeroSize: 0, byKind: {}, gen: 1 }),
  clearKind: () => JSON.stringify({ ok: true, removed: 0 }),
  pyInfo: () => JSON.stringify({ ok: true, version: '3.11.0', abi: 'test' }),
  runtimeDispatch: function (kind, requestJson, cbId) {
    setTimeout(function () {
      if (rtSpoolPath) {
        postRt(cbId, JSON.stringify({ __svSpool: true, spoolPath: rtSpoolPath, bytes: 1 }));
      } else {
        postRt(cbId, rtInlinePayload);
      }
    }, 0);
  },
  pyAsync: function (op, argsJson, id) {
    setTimeout(function () {
      if (pySpoolPath) {
        postPy(id, JSON.stringify({ __svSpool: true, spoolPath: pySpoolPath, bytes: 1 }));
      } else {
        postPy(id, pyInlinePayload);
      }
    }, 0);
  },
  webFetchUa: function (url, id) {
    setTimeout(function () {
      if (wfSpoolPath) postWf(id, '', String(url), '', wfSpoolPath);
      else postWf(id, wfInlineHtml, String(url), '', '');
    }, 0);
  }
};
nativeFake.webFetch = function (url, id) { return nativeFake.webFetchUa(url, id, ''); };

sandbox = {
  console, TextEncoder, TextDecoder, atob, btoa,
  setTimeout, clearTimeout, setInterval, clearInterval,
  Promise, Date, Math, JSON, Map, Set, Uint8Array, ArrayBuffer, DataView,
  Error, TypeError, Object, Array, String, Number, Boolean, RegExp, Blob,
  performance: { now: () => Date.now() },
  navigator: {},
  DB: { cfg: () => ({}), site: () => null, netCfg: () => ({}) },
  Log: { info() { }, warn() { }, err() { } }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
sandbox.Native = nativeFake;

vm.runInContext(readText('app/src/main/assets/js/bridge-channel.js'), sandbox, { filename: 'bridge-channel.js' });
vm.runInContext(readText('app/src/main/assets/js/net.js') + '\n;globalThis.__svNet = Net;', sandbox, { filename: 'net.js' });
vm.runInContext(readText('app/src/main/assets/js/cache/native.js'), sandbox, { filename: 'cache/native.js' });
vm.runInContext(readText('app/src/main/assets/js/runtime.js'), sandbox, { filename: 'runtime.js' });
vm.runInContext(readText('app/src/main/assets/js/pyr.js'), sandbox, { filename: 'pyr.js' });

const Sv = sandbox.SvBridge;
const Net = sandbox.__svNet;
const CacheNative = sandbox.CacheNative;

/* ---- 阈值与旧路径兼容 ---- */
resetStats();
eq(Sv.THRESHOLD, THRESHOLD, 'JS 阈值 = 256KB');
eq(Sv.CHUNK, CHUNK, 'JS 分块 = 64KB');
ok(Sv.isLarge(256 * 1024) === false, 'JS 256KB 仍走旧的小负载路径');
ok(Sv.isLarge(256 * 1024 + 1) === true, 'JS 256KB+1 走文件通道');

responses.set('https://t/small-text', { mode: 'inline-text', text: '<html>小负载</html>' });
let r = await Net.request('GET', 'https://t/small-text', { timeout: 10 });
eq(r.txt, '<html>小负载</html>', '小正文内联回传内容不变');
ok(r.bytes === null, '小正文 bytes 仍为 null');
ok(r.spooled === false, '小正文不经过 spool');
eq(stats.spoolReads, 0, '小正文不调用 spoolRead');
ok(stats.maxNetCbChars < THRESHOLD, '小正文回调仍 < 阈值');

const smallBin = Buffer.alloc(1024, 7);
responses.set('https://t/small-bin', { mode: 'inline-binary', data: smallBin });
r = await Net.request('GET', 'https://t/small-bin', { timeout: 10 });
ok(Buffer.from(r.bytes).equals(smallBin), '小二进制内联 b64 解码不变');
eq(r.txt, '', '小二进制 txt 为空');
eq(stats.spoolReads, 0, '小二进制不调用 spoolRead');

/* ---- 2MB 二进制：不再整段同步返回 ---- */
resetStats();
const bigBin = Buffer.alloc(2 * 1024 * 1024);
for (let i = 0; i < bigBin.length; i++) bigBin[i] = (i * 31 + 7) & 0xff;
responses.set('https://t/big-bin', { mode: 'spool-binary', data: bigBin });
const p = Net.request('GET', 'https://t/big-bin', { timeout: 30 });
ok(typeof p.then === 'function', '大负载请求返回 Promise（不是同步结果）');
r = await p;
ok(Buffer.from(r.bytes).equals(bigBin), '2MB 二进制经异步分块读回逐字节一致');
eq(r.txt, '', '2MB 二进制 txt 为空');
ok(r.spooled === true, '2MB 二进制标记为 spooled');
ok(stats.spoolReads >= 1, '2MB 二进制使用 spoolRead 异步通道');
ok(stats.maxNetCbChars < THRESHOLD, '2MB 二进制 __netCb 回调 < 阈值（' + stats.maxNetCbChars + ' 字符）');
ok(stats.maxSpoolChunkChars > 0 && stats.maxSpoolChunkChars < THRESHOLD,
  'spool 分块 Base64 < 阈值（' + stats.maxSpoolChunkChars + ' 字符）');
ok(!spoolFiles.has(stats.lastSpoolPath), '读完后 spool 文件已清理');

/* ---- 1MB+ 大正文（多字节 UTF-8） ---- */
resetStats();
let bigText = '';
const unit = '大正文NodeHLS桥-';
while (Buffer.byteLength(bigText, 'utf8') < 1100 * 1024) bigText += unit;
responses.set('https://t/big-text', { mode: 'spool-text', text: bigText });
r = await Net.request('GET', 'https://t/big-text', { timeout: 30 });
eq(r.txt, bigText, '1MB+ 大正文经文件通道读回内容一致');
ok(r.bytes === null, '大正文 bytes 仍为 null');
ok(r.spooled === true, '大正文标记为 spooled');
ok(stats.maxNetCbChars < THRESHOLD, '大正文 __netCb 回调 < 阈值');
ok(stats.spoolReads >= 1, '大正文使用 spoolRead 异步通道');

/* ---- Cache：小负载旧路径 / 大文本 / HLS 二进制 ---- */
resetStats();
cacheStore.clear();
let cr = CacheNative.setIf('c-small', 's', 'page', 'u', 'small-body', 10, 0, 1);
ok(cr && cr.ok, 'Cache 小 body 旧路径 setIf 成功');
eq(stats.cacheSetCalls, 1, 'Cache 小 body 使用旧同步 cacheSetIf');
eq(stats.spoolWrites, 0, 'Cache 小 body 不写 spool');
let cg = await CacheNative.getAsync('c-small');
ok(cg && cg.hit && cg.body === 'small-body', 'Cache 小 body getAsync 内容一致');
ok(stats.cacheGetCalls >= 1 && stats.cacheGetFileCalls === 0, 'Cache 小 body 使用旧同步 cacheGet');

resetStats();
const bigDoc = '文档正文'.repeat(200000);
cr = await CacheNative.setAsync('c-big', 's', 'page', 'u', bigDoc, bigDoc.length, 0, 1);
ok(cr && cr.ok, 'Cache 大正文 setAsync 成功');
eq(stats.cacheSetFileCalls, 1, 'Cache 大正文走异步 cacheSetFile');
ok(stats.spoolWrites > 0, 'Cache 大正文分块写 spool');
ok(stats.maxSpoolWriteChunkChars < THRESHOLD, 'Cache 写入分块 Base64 < 阈值');
eq(stats.cacheSetCalls, 0, 'Cache 大正文不调用旧同步 cacheSet');
cg = await CacheNative.getAsync('c-big');
ok(cg && cg.hit && cg.body === bigDoc, 'Cache 大正文 getAsync 读回一致');
eq(stats.cacheGetFileCalls, 1, 'Cache 大正文走异步 cacheGetFile');
eq(stats.cacheGetCalls, 0, 'Cache 大正文不调用旧同步 cacheGet');
ok(stats.maxCacheCbChars < THRESHOLD, 'Cache 大正文回调 < 阈值');

resetStats();
const hlsBuf = Buffer.alloc(2 * 1024 * 1024 + 333);
crypto.randomFillSync(hlsBuf);
cr = await CacheNative.setBytesAsync('hls-seg', '', 'hls', 'hls-seg', new Uint8Array(hlsBuf), hlsBuf.length, 0, 1);
ok(cr && cr.ok, 'HLS 大分片 setBytesAsync 成功');
eq(stats.cacheSetFileCalls, 1, 'HLS 大分片走异步 cacheSetFile');
eq(stats.cacheSetCalls, 0, 'HLS 大分片不走旧的整段 Base64 同步写入');
cg = await CacheNative.getAsync('hls-seg');
ok(cg && cg.hit && cg.bytes && Buffer.from(cg.bytes).equals(hlsBuf), 'HLS 大分片 getAsync 原始字节一致');
eq(cg.body, '', 'HLS 大分片不再回传 Base64 body');
eq(cg.kind, 'hls', 'HLS 大分片 kind 保持 hls');
eq(stats.cacheGetCalls, 0, 'HLS 大分片读不调用旧同步 cacheGet');

/* ---- HLS 分片经 spool 通道合并 = 直接下载 ---- */
resetStats();
const segs = [
  crypto.randomBytes(900 * 1024),
  crypto.randomBytes(1024 * 1024 + 17),
  crypto.randomBytes(300 * 1024 + 5)
];
const direct = Buffer.concat(segs);
let merged = Buffer.alloc(0);
for (const seg of segs) {
  const w = await Sv.writeSpool(new Uint8Array(seg), 'hls');
  ok(w.bytes === seg.length, 'HLS 分片写 spool 长度一致（' + seg.length + 'B）');
  const back = Buffer.from(await Sv.readSpool(w.path));
  merged = Buffer.concat([merged, back]);
  Sv.deleteSpool(w.path);
}
ok(merged.equals(direct), 'HLS 分片经 spool 通道合并 = 直接下载（逐字节）');
eq(sha256(merged), sha256(direct), 'HLS 分片经 spool 通道合并 = 直接下载（SHA-256）');
ok(merged.length > THRESHOLD, 'HLS 合并断言覆盖 >256KB 分片');
ok(stats.maxSpoolWriteChunkChars < THRESHOLD && stats.maxSpoolChunkChars < THRESHOLD,
  'HLS 分片块 Base64 均 < 阈值');
ok(stats.spoolDeletes > 0, 'HLS spool 临时文件已清理');

/* ---- 运行时 / Python / 隐藏 WebView 的大正文回传 ---- */
resetStats();
const bigView = JSON.stringify({ id: 'x', ok: true, view: { html: '<div>' + '大正文'.repeat(120000) + '</div>' } });
rtSpoolPath = spoolPathOf('rt', ++nextSpool);
spoolFiles.set(rtSpoolPath, Buffer.from(bigView, 'utf8'));
const rtRes = await sandbox.Runtime.dispatch('node', { id: 'x', op: 'parse' }, 5000);
eq(rtRes.view.html, '<div>' + '大正文'.repeat(120000) + '</div>', 'Runtime 大结果经 spool 信封读回一致');
ok(stats.spoolReads >= 1 && stats.maxRtCbChars < THRESHOLD,
  'Runtime __rtCb 只回调小信封（' + stats.maxRtCbChars + ' 字符）');
ok(!spoolFiles.has(rtSpoolPath), 'Runtime spool 临时文件已清理');
rtSpoolPath = '';
rtInlinePayload = JSON.stringify({ id: 'y', ok: true, view: { html: '<p>small</p>' } });
const rtSmall = await sandbox.Runtime.dispatch('node', { id: 'y', op: 'parse' }, 5000);
eq(rtSmall.view.html, '<p>small</p>', 'Runtime 小结果仍走旧内联回调');

resetStats();
const pyHtmlBig = '<div>' + 'Python正文'.repeat(100000) + '</div>';
const pyBig = { ok: true, data: { ok: true, data: { html: pyHtmlBig }, out: '' } };
pySpoolPath = spoolPathOf('py', ++nextSpool);
spoolFiles.set(pySpoolPath, Buffer.from(JSON.stringify(pyBig), 'utf8'));
const pyRes = await sandbox.Py.dispatch('site', 'https://t/py', ' ');
ok(pyRes && pyRes.ok && pyRes.data.html === pyHtmlBig, 'Python 大结果经 spool 信封读回一致');
ok(stats.spoolReads >= 1 && stats.maxPyCbChars < THRESHOLD,
  'Python __pyCb 只回调小信封（' + stats.maxPyCbChars + ' 字符）');
ok(!spoolFiles.has(pySpoolPath), 'Python spool 临时文件已清理');
pySpoolPath = '';
pyInlinePayload = JSON.stringify({ ok: true, data: { ok: true, data: { html: '<p>py-small</p>' }, out: '' } });
const pySmall = await sandbox.Py.dispatch('site', 'https://t/py', ' ');
eq(pySmall.data.html, '<p>py-small</p>', 'Python 小结果仍走旧内联回调');

resetStats();
const wfBig = '<html>' + '网页正文'.repeat(100000) + '</html>';
wfSpoolPath = spoolPathOf('wf', ++nextSpool);
spoolFiles.set(wfSpoolPath, Buffer.from(wfBig, 'utf8'));
const wfRes = await Net.webFetch('https://t/wf-big', { timeout: 5000 });
eq(wfRes.txt, wfBig, '隐藏 WebView 大 HTML 经 spool 读回一致');
ok(stats.spoolReads >= 1 && stats.maxWebFetchCbChars < THRESHOLD,
  'WebFetch 回调不内联大 HTML（' + stats.maxWebFetchCbChars + ' 字符）');
ok(!spoolFiles.has(wfSpoolPath), 'WebFetch spool 临时文件已清理');
wfSpoolPath = '';
wfInlineHtml = '<html>wf-small</html>';
const wfSmall = await Net.webFetch('https://t/wf-small', { timeout: 5000 });
eq(wfSmall.txt, '<html>wf-small</html>', '隐藏 WebView 小 HTML 仍走旧内联回调');

/* ============================ 2. host JVM ============================ */
const javaOut = A('build/qa-sync-bridge');
fs.rmSync(javaOut, { recursive: true, force: true });
fs.mkdirSync(javaOut, { recursive: true });
const jdkBin = 'C:\\Users\\one\\apkdev\\tools\\jdk17\\bin';
const exe = process.platform === 'win32' ? '.exe' : '';
const javac = fs.existsSync(path.join(jdkBin, 'javac' + exe)) ? path.join(jdkBin, 'javac' + exe) : 'javac';
const java = fs.existsSync(path.join(jdkBin, 'java' + exe)) ? path.join(jdkBin, 'java' + exe) : 'java';
const javaSources = [
  A('app/src/main/java/com/rou/parser/BridgePolicy.java'),
  A('app/src/main/java/com/rou/parser/SpoolStore.java'),
  A('app/src/main/java/com/rou/parser/HlsMerger.java'),
  A('qa/tmp/SyncBridgeLargeTest.java')
];
const cmp = spawnSync(javac, ['-encoding', 'UTF-8', '-d', javaOut, ...javaSources], { cwd: root, encoding: 'utf8' });
if (cmp.error) console.error('javac error:', cmp.error.message);
if (cmp.status !== 0) {
  if (cmp.stdout) process.stdout.write(cmp.stdout);
  if (cmp.stderr) process.stderr.write(cmp.stderr);
}
ok(cmp.status === 0, 'JVM 断言类编译通过（BridgePolicy/SpoolStore/HlsMerger）');
if (cmp.status === 0) {
  const run = spawnSync(java, ['-cp', javaOut, 'SyncBridgeLargeTest'], { cwd: root, encoding: 'utf8' });
  if (run.error) console.error('java error:', run.error.message);
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  ok(run.status === 0 && /ALL OK/.test(run.stdout || ''), 'JVM：阈值/分块写读/HLS 合并一致性全部通过');
}

/* ============================ 3. 源码静态断言 ============================ */
const netClientSrc = readText('app/src/main/java/com/rou/parser/NetClient.java');
const jsBridgeSrc = readText('app/src/main/java/com/rou/parser/JsBridge.java');
const hlsSrc = readText('app/src/main/java/com/rou/parser/HlsDownloader.java');
const bridgeJs = readText('app/src/main/assets/js/bridge-channel.js');
const netJs = readText('app/src/main/assets/js/net.js');
const indexHtml = readText('app/src/main/assets/index.html');

ok(/BridgePolicy\.isLarge\(bytes\.length\)/.test(netClientSrc), 'NetClient 大响应按阈值写 spool');
ok(/out\.put\("spool", true\)/.test(netClientSrc) && /spoolKind/.test(netClientSrc),
  'NetClient 回调只带 spool 摘要');
ok(/spoolRead\(final String id, final String path\)/.test(jsBridgeSrc), 'JsBridge 暴露异步 spoolRead');
ok(/spoolWriteChunk\(String id, int seq, String b64\)/.test(jsBridgeSrc), 'JsBridge 暴露分块 spoolWriteChunk');
ok(/cacheGetToFile\(final String cbId, final String key\)/.test(jsBridgeSrc), 'JsBridge 暴露异步 cacheGetToFile');
ok(/cacheSetFromFile\(/.test(jsBridgeSrc) && /new Thread\(/.test(jsBridgeSrc),
  'Cache 大正文异步导入在后台线程执行');
ok(/HlsMerger\.merge\(partFiles, writeFile\)/.test(hlsSrc), 'HlsDownloader 用本地文件 HlsMerger 合并');
ok(/out\.put\("path"/.test(hlsSrc) && /out\.put\("sha256"/.test(hlsSrc),
  'HlsDownloader 只回传路径/摘要字段');
ok(!/out\.put\("b64"/.test(hlsSrc) && !/out\.put\("txt"/.test(hlsSrc),
  'HlsDownloader 回调不含分片负载');
ok(/new Thread\(/.test(hlsSrc) && /__hlsDl/.test(hlsSrc) && /pr\.put\("progress", true\)/.test(hlsSrc),
  'HLS 在后台线程运行并进度事件化');
ok(/__mediaProg/.test(jsBridgeSrc) && /window\.__mediaDl/.test(jsBridgeSrc),
  '内置下载进度/完成事件化（不把文件内容回传）');
ok(/public String downloadHls\(/.test(jsBridgeSrc) && /HlsDownloader\.start\(/.test(jsBridgeSrc),
  'downloadHls 立即返回启动摘要');
ok(/d\.spool && d\.spoolPath/.test(netJs) && /readSpool\(/.test(netJs),
  'Net._cb 对 spool 走异步分块读');
const runtimeRouterSrc = readText('app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java');
ok(/__svSpool/.test(runtimeRouterSrc) && /SpoolStore\.writeBytes/.test(runtimeRouterSrc),
  'RuntimeRouter 大结果写 spool 信封');
ok(/spoolEnvelopeIfLarge/.test(jsBridgeSrc) && /__svSpool/.test(jsBridgeSrc),
  'pyAsync 大结果写 spool 信封');
ok(/__svSpool/.test(readText('app/src/main/assets/js/runtime.js')),
  'runtime.js __rtCb 识别 spool 信封');
ok(/__svSpool/.test(readText('app/src/main/assets/js/pyr.js')),
  'pyr.js __pyCb 识别 spool 信封');
ok(/spoolPath/.test(netJs) && /__svWebFetchResult/.test(netJs),
  'net.js __svWebFetchResult 支持 spool 大 HTML');
ok(/THRESHOLD = 256 \* 1024/.test(bridgeJs) && /CHUNK = 64 \* 1024/.test(bridgeJs),
  'bridge-channel.js 阈值/分块常量与 Java 一致');
ok(/LARGE_THRESHOLD = 256 \* 1024/.test(readText('app/src/main/java/com/rou/parser/BridgePolicy.java')) &&
  /CHUNK_BYTES = 64 \* 1024/.test(readText('app/src/main/java/com/rou/parser/BridgePolicy.java')),
  'BridgePolicy.java 阈值/分块常量正确');
const bi = indexHtml.indexOf('js/bridge-channel.js');
const ni = indexHtml.indexOf('js/net.js');
ok(bi >= 0 && ni >= 0 && bi < ni, 'index.html 在 net.js 之前加载 bridge-channel.js');

/* ============================ 汇总 ============================ */
console.log('');
if (failures.length) {
  console.error('SYNC-BRIDGE-LARGE FAILED: ' + failures.length + ' 项未通过');
  failures.forEach((f) => console.error(' - ' + f));
  process.exit(1);
}
console.log('SYNC-BRIDGE-LARGE PASSED: ' + passed + ' 项断言');
