/* site-update.js — 站点脚本热更新（**与 App 资源热更新是两件事**：不碰 HotAssets / settings-update.js）
 *
 * 用户口径：
 *   「站点热更新也做，双份，以代码 api 为主，如站点脚本未设置，以站点配置为主，
 *     所有站点脚本 api 配置最后都统一同步到站点配置显示」
 *
 * 双份存储（site.update.api / site.update.config，生效值 + from 由 DB.resolveUpdate 解析）：
 *   ① 脚本 API：SV.site.update({ source, mode })  → 写 api 层，并清掉 UI 覆盖（以代码 api 为主）
 *   ② 站点配置：脚本详情「脚本更新」里的源/模式   → 写 config 层（覆盖 api 层，from='config'）
 *   生效值：config 层存在 → config（from='config'）；否则 api 层（from='api'）；都没有 → 默认 prompt。
 *   冲突矩阵（qa/tmp/site-update-api.mjs）：
 *     仅 API 设            → 生效=API，from='api'，UI 显示「脚本设置」
 *     仅配置设             → 生效=配置，from='config'，脚本 updateInfo() 读到配置
 *     API 设过 + UI 改     → 以 UI 为准，from='config'，脚本读回新值
 *     API 设过 + UI 清空   → 回到 API 值，from='api'
 *     重新导入 / zip 覆盖  → 配置（双份）保留，hash 按新脚本实时重算
 *
 * 网络（docs/SITE-UPDATE.md）：
 *   - 条件请求：If-None-Match / If-Modified-Since 优先，304 不下载；
 *   - 清单 JSON hash 次之；最后内容 sha256 比对（同内容不替换）；
 *   - 请求必带 UA（站点 ua > 全局 ua > 默认），超时 25s；
 *   - 失败退避：同一 URL 连续失败按 30s→1m→2m→5m→10m…（上限 60m）跳过自动检查；
 *   - 并发保护：同一站点同时只跑一个检查，重复调用复用同一个 Promise。
 *
 * 安全替换：先存 site._prev = {script, files, entry, hash, at}，新脚本先过编译校验
 *   （JS：Engine.validate / validateBundle；Python：Py.check → ast.parse，退化到入口形状检查），
 *   通过才替换；失败保留旧脚本并记录错误。回滚只保留 1 版。
 *
 * 可观测：site.update.lastResult / lastAt / error / failCount / nextTryAt；
 *   站点详情显示「上次检查 / 结果 / 失败原因」，过程写 Log 面板（[site-update]）。
 *
 * 执行位置：
 *   - WebView 执行链（legacy）：SV.site 直接读写 DB + 网络（本文件）；
 *   - Node / Python 原生运行时：bootstrap.js / sv.py 提供同名 sv.site 查询与写入桥，
 *     写入落到 <filesDir>/home/site-update/<id>.json，由 SiteUpdate.consumePending() 落库。
 *
 * 断言：qa/tmp/site-update-*.mjs / -py.py / -server.mjs
 * 文档：docs/SITE-UPDATE.md
 */
(function () {
  'use strict';

  var MODES = ['auto', 'prompt', 'off'];
  var MODE_NAME = { auto: '自动（静默更新）', prompt: '提示（询问后更新）', off: '关闭（不检查）' };
  var FROM_NAME = { api: '脚本设置', config: '站点配置' };
  var RESULT_NAME = { ok: '已检查', new: '有新版', current: '已是最新版', fail: '检查失败', invalid: '新版脚本不可用' };
  var CHECK_EVERY_MS = 10 * 60 * 1000;       /* 打开站点时的最小检查间隔（手动检查不受限） */
  var FAIL_BASE_MS = 30 * 1000;              /* 失败退避起步 30s */
  var FAIL_MAX_MS = 60 * 60 * 1000;          /* 退避上限 60min */
  var REQ_TIMEOUT_MS = 25000;                /* 单次下载超时 */
  var MAX_BYTES = 4 * 1024 * 1024;
  var DEFAULT_UA = 'SourceVerse-SiteUpdate/1.0';

  var lastFetch = {};    /* id -> {cand, at}：检查时抓到的内容，apply 直接复用，避免重复下载 */
  var inflight = {};     /* id -> Promise：同站点并发保护（复用同一个检查） */

  function now() { return Date.now(); }
  function plain(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function str(v) { return String(v == null ? '' : v); }
  function hashHex(h) { var s = str(h); return s.indexOf('sha256:') === 0 ? s.slice(7) : s; }
  function hash8(h) { return hashHex(h).slice(0, 8); }
  function withPrefix(hex) { return hex ? 'sha256:' + hashHex(hex) : ''; }

  function plog(level, msg, id) {
    try {
      var line = '[site-update] ' + str(msg);
      if (level === 'err') Log.err(line, { site: str(id) });
      else if (level === 'warn') Log.add('warn', line, { site: str(id) });
      else Log.info(line, { site: str(id) });
    } catch (e) { }
  }

  /* ---------------- sha256（纯 JS：WebView / headless / 任何没有 crypto.subtle 的环境同结果） ---------------- */
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256HexBytes(bytes) {
    var l = bytes.length;
    var total = ((l + 9 + 63) >>> 6) << 6;
    var buf = new Uint8Array(total);
    buf.set(bytes);
    buf[l] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(l / 0x20000000));
    dv.setUint32(total - 4, (l * 8) >>> 0);
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Uint32Array(64);
    for (var off = 0; off < total; off += 64) {
      var i;
      for (i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (i = 16; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        var s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
        var s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = '';
    for (var k = 0; k < 8; k++) out += ('00000000' + H[k].toString(16)).slice(-8);
    return out;
  }
  function textBytes(s) {
    var t = str(s);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(t);
    var out = [];
    for (var i = 0; i < t.length; i++) {
      var cp = t.charCodeAt(i);
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
      else if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < t.length) {
        var lo = t.charCodeAt(++i);
        var v = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        out.push(0xf0 | (v >> 18), 0x80 | ((v >> 12) & 63), 0x80 | ((v >> 6) & 63), 0x80 | (v & 63));
      } else out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
    return new Uint8Array(out);
  }
  function sha256Hex(text) { return withPrefix(sha256HexBytes(textBytes(text))); }

  /* 脚本内容指纹：单文件 = sha256(text)；多文件 = sha256(entry + 排序后的 name\0content)。
     同一函数用于本地脚本与远端候选，保证「同内容 → 同 hash」可以静默跳过。 */
  function bundleHash(script, files, entry) {
    if (plain(files) && Object.keys(files).length) {
      var names = Object.keys(files).sort();
      var src = 'bundle\n' + str(entry) + '\n';
      for (var i = 0; i < names.length; i++) src += names[i] + '\u0000' + str(files[names[i]]) + '\n';
      return sha256Hex(src);
    }
    return sha256Hex(script);
  }

  function decodeBytes(bytes) {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); } catch (e) { }
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (e2) { return s; }
  }

  function hget(headers, name) {
    if (!headers || typeof headers !== 'object') return '';
    var want = name.toLowerCase();
    for (var k in headers) {
      if (String(k).toLowerCase() === want) return str(headers[k]);
    }
    return '';
  }

  /* 版本号：清单 version/latest → 响应头 → 源码里的 @version / version: 'x' / VERSION = 'x' */
  function versionOf(src) {
    var s = str(src).slice(0, 8000);
    var m = /@version\s+v?([0-9][\w.\-+]*)/i.exec(s);
    if (m) return m[1];
    m = /(?:^|[\s,{])version\s*[:=]\s*['"]([^'"]+)['"]/.exec(s);
    if (m) return m[1];
    m = /^\s*VERSION\s*=\s*['"]([^'"]+)['"]/m.exec(s);
    if (m) return m[1];
    return '';
  }

  function guessType(files, entry, hint) {
    var t = str(hint).toLowerCase();
    if (t === 'js' || t === 'py') return t;
    if (entry && /\.py$/i.test(entry)) return 'py';
    if (entry && /\.(m?js|cjs)$/i.test(entry)) return 'js';
    var names = files ? Object.keys(files) : [];
    return names.some(function (n) { return /\.py$/i.test(n); }) ? 'py' : 'js';
  }

  function pickEntry(files, hint, type) {
    var h = str(hint);
    if (h && files && files[h]) return h;
    var order = type === 'py'
      ? ['index.py', 'main.py', 'app.py']
      : ['index.js', 'index.mjs', 'main.js', 'app.js'];
    for (var i = 0; i < order.length; i++) if (files && files[order[i]]) return order[i];
    var names = files ? Object.keys(files) : [];
    var want = type === 'py' ? /\.py$/i : /\.(m?js|cjs)$/i;
    for (var j = 0; j < names.length; j++) if (want.test(names[j])) return names[j];
    return names[0] || '';
  }

  /* ---------------- 数据读写（双份：api / config） ---------------- */

  function norm(u) {
    if (typeof DB !== 'undefined' && DB.normUpdate) return DB.normUpdate(u);
    var d = {
      source: '', mode: 'prompt', from: 'config', hash: '', checkedAt: 0, latest: '', latestHash: '',
      pending: false, etag: '', lastMod: '', api: null, config: null,
      lastResult: '', lastAt: 0, error: '', failCount: 0, nextTryAt: 0
    };
    if (plain(u)) {
      d.api = plain(u.api) ? u.api : null;
      d.config = plain(u.config) ? u.config : null;
      if (d.config) { d.source = str(d.config.source); d.mode = str(d.config.mode); d.from = 'config'; }
      else if (d.api) { d.source = str(d.api.source); d.mode = str(d.api.mode); d.from = 'api'; }
      d.hash = str(u.hash);
      d.checkedAt = isFinite(+u.checkedAt) ? +u.checkedAt : 0;
      d.latest = str(u.latest);
      d.latestHash = str(u.latestHash);
      d.pending = !!u.pending;
      d.etag = str(u.etag);
      d.lastMod = str(u.lastMod);
      d.lastResult = str(u.lastResult);
      d.lastAt = isFinite(+u.lastAt) ? +u.lastAt : 0;
      d.error = str(u.error);
      d.failCount = isFinite(+u.failCount) ? +u.failCount : 0;
      d.nextTryAt = isFinite(+u.nextTryAt) ? +u.nextTryAt : 0;
    }
    return d;
  }

  function siteOf(id) {
    try { return id ? DB.site(String(id)) : null; } catch (e) { return null; }
  }

  function get(id) {
    var site = siteOf(id);
    return norm(site && site.update);
  }

  function curSiteId() {
    /* 脚本运行时优先用引擎标注的站点（脚本属于它），其次才是 App 当前站点。 */
    try { if (window.SV && SV.__site) return String(SV.__site); } catch (e) { }
    try { return App.siteId ? String(App.siteId) : ''; } catch (e) { return ''; }
  }

  function localHash(site) {
    return bundleHash(site && site.script, site && site.files, site && site.entry);
  }

  function savePatch(id, patch, assumeFrom) {
    var site = siteOf(id);
    if (!site) return null;
    var cur = DB.normUpdate(site.update);
    var next = DB.normUpdate(Object.assign({}, cur, patch || {}));
    if (assumeFrom) next.from = assumeFrom;
    DB.saveSite({ id: String(id), update: next });
    notify(id);
    return next;
  }

  function writeLayers(id, layers, extra) {
    var site = siteOf(id);
    if (!site) return null;
    var cur = DB.normUpdate(site.update);
    var next = DB.normUpdate(Object.assign({}, cur, extra || {}, {
      api: layers.api === undefined ? cur.api : layers.api,
      config: layers.config === undefined ? cur.config : layers.config
    }));
    DB.saveSite({ id: String(id), update: next });
    notify(id);
    return next;
  }

  function notify(id) {
    try {
      if (typeof CustomEvent === 'function') {
        document.dispatchEvent(new CustomEvent('sv:site-update', { detail: { id: String(id) } }));
      }
    } catch (e) { }
    try { if (typeof App !== 'undefined' && App.dataChanged) App.dataChanged('sites'); } catch (e) { }
  }

  function infoOf(id) {
    var site = siteOf(id);
    var u = norm(site && site.update);
    var live = site ? localHash(site) : '';
    return {
      source: u.source, mode: u.mode, from: u.from,
      hash: live, hash8: hash8(live),
      checkedAt: u.checkedAt, latest: u.latest, latestHash: u.latestHash, latestHash8: hash8(u.latestHash),
      pending: u.pending, prevHash: (site && site._prev && site._prev.hash) || '',
      api: u.api, config: u.config,
      lastResult: u.lastResult, lastAt: u.lastAt, error: u.error,
      failCount: u.failCount, nextTryAt: u.nextTryAt
    };
  }

  /* ---------------- 网络 + 候选脚本 ---------------- */

  function uaFor(id) {
    try {
      var site = siteOf(id);
      if (site && site.ua) return String(site.ua);
      var c = DB.cfg();
      if (c && c.ua) return String(c.ua);
    } catch (e) { }
    return DEFAULT_UA;
  }

  /* 唯一的网络出口（断言里替换它即可离线跑）：必须带 UA（服务端常按 UA 返回不同内容）。 */
  function fetchSource(url, opt) {
    var o = opt || {};
    var headers = Object.assign({}, o.headers || {});
    var hasUa = false;
    for (var k in headers) {
      if (String(k).toLowerCase() === 'user-agent') { hasUa = true; break; }
    }
    if (!hasUa) headers['User-Agent'] = uaFor(o.siteId);
    if (!headers.Accept) headers.Accept = 'application/javascript, application/zip, application/json, text/plain, */*';
    return Net.request('GET', String(url), {
      headers: headers, site: o.siteId,
      timeout: Number(o.timeout) || Math.round(REQ_TIMEOUT_MS / 1000),
      binary: true
    });
  }

  /* 把响应体解析成候选脚本 {script, files, entry, type, version, latest, hash, declaredHash}。 */
  async function candidateOf(resp, sourceUrl) {
    var bytes = resp && resp.bytes ? resp.bytes : null;
    var text = resp && resp.txt != null ? str(resp.txt) : (bytes ? decodeBytes(bytes) : '');
    var urlPath = str(sourceUrl).split('?')[0].split('#')[0];

    /* zip：多文件包（.zip / PK 头），交给 import-pack 的解压器，和「导入 zip」同一套校验 */
    if ((bytes && bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b) || /\.zip$/i.test(urlPath)) {
      if (!window.ImportPack || typeof ImportPack.readZip !== 'function') throw new Error('当前环境不支持 zip 解压（DecompressionStream 缺失）');
      var z = await ImportPack.readZip(bytes && bytes.length ? bytes : textBytes(text));
      var mf = z.manifest || {};
      var typ = guessType(z.files, mf.entry, mf.type);
      var entry = pickEntry(z.files, mf.entry, typ);
      if (!entry) throw new Error('zip 里找不到入口（index.js / index.py）');
      var declared = str(mf.hash || '');
      return {
        script: str(z.files[entry]), files: z.files, entry: entry, type: typ,
        version: str(mf.version || mf.latest || ''), latest: str(mf.version || mf.latest || ''),
        hash: bundleHash(z.files[entry], z.files, entry), declaredHash: declared, meta: mf
      };
    }

    /* 清单 JSON：{ version/hash, script | files+entry | url } */
    if (text.length && text.trim().charAt(0) === '{') {
      var m = null;
      try { m = JSON.parse(text); } catch (e) { m = null; }
      if (m && plain(m)) {
        var declared2 = str(m.hash || '');
        var latest2 = str(m.version || m.latest || '');
        if (m.script != null || m.files != null) {
          var f2 = plain(m.files) ? m.files : null;
          var e2 = str(m.entry || '');
          var t2 = guessType(f2, e2, m.type);
          if (!e2) e2 = pickEntry(f2, '', t2);
          var sc2 = m.script != null ? str(m.script) : str(f2 && f2[e2]);
          return {
            script: sc2, files: f2 || {}, entry: e2, type: t2, version: latest2, latest: latest2,
            hash: bundleHash(sc2, f2, e2), declaredHash: declared2, meta: m
          };
        }
        if (m.url) {
          var r2 = await API.fetchSource(new URL(str(m.url), sourceUrl).href, { siteId: openSiteId });
          var sub = await candidateOf(r2, str(m.url));
          sub.declaredHash = declared2 || sub.declaredHash;
          sub.version = latest2 || sub.version;
          sub.latest = latest2 || sub.latest;
          if (!sub.meta) sub.meta = m;
          return sub;
        }
        throw new Error('清单 JSON 缺少 script / files / url');
      }
    }

    /* 单文件 .js / .py */
    var isPy = /\.py$/i.test(urlPath) || /(?:^|\n)\s*(?:async\s+)?def\s+parse\s*\(/.test(text);
    return {
      script: text, files: {}, entry: '', type: isPy ? 'py' : 'js',
      version: versionOf(text), latest: versionOf(text),
      hash: sha256Hex(text), declaredHash: ''
    };
  }

  var openSiteId = '';   /* candidateOf 里的二次抓取需要站点上下文（UA/网络配置） */

  /* ---------------- 编译校验：坏脚本绝不覆盖本地可用脚本 ---------------- */

  async function validateCandidate(cand) {
    if (!cand) return { ok: false, error: '空脚本' };
    if (cand.type === 'py') {
      /* 1) 真 AST：走编辑器同一个 pyCheck → Python ast.parse */
      if (window.Py && typeof Py.check === 'function') {
        try {
          var j = await Py.check(cand.script);
          if (j && j.ok === false) {
            return { ok: false, error: 'Python 语法错误：' + str(j.err || j.error || j.msg || '未知') };
          }
        } catch (e) { /* 无 Python 桥（headless/lean）→ 退化到形状检查 */ }
      }
      /* 2) 形状检查：入口必须可能导出 parse(url, html) */
      if (window.ImportPack && typeof ImportPack.pyEntryLooksLikeParse === 'function'
        && !ImportPack.pyEntryLooksLikeParse(cand.script)) {
        return { ok: false, error: 'Python 入口未导出 parse(url, html)' };
      }
      return { ok: true };
    }
    /* JS：与导入/编辑器同一套静态编译校验（不执行用户代码） */
    if (typeof Engine === 'undefined') return { ok: true };
    try {
      if (cand.files && Object.keys(cand.files).length) {
        if (typeof Engine.validateBundle === 'function') Engine.validateBundle(cand.files, cand.entry);
        else Engine.validate(cand.script, 'site-update');
      } else {
        Engine.validate(cand.script, 'site-update');
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: '新脚本编译失败：' + str((e && e.message) || e) };
    }
  }

  /* ---------------- 失败退避 + 结果记录 ---------------- */

  function noteFail(id, msg, code) {
    var u = get(id);
    var failCount = (u.failCount || 0) + 1;
    var lastAt = now();
    var delay = Math.min(FAIL_MAX_MS, FAIL_BASE_MS * Math.pow(2, Math.min(failCount - 1, 6)));
    var nextTryAt = lastAt + delay;
    savePatch(id, {
      lastResult: 'fail', lastAt: lastAt, error: str(msg).slice(0, 400),
      failCount: failCount, nextTryAt: nextTryAt
    });
    plog('err', '检查失败（连续 ' + failCount + ' 次）：' + msg + '；' + Math.round(delay / 1000) + 's 内不再自动检查', id);
    return { ok: false, error: str(msg), code: code || '', failCount: failCount, nextTryAt: nextTryAt };
  }

  function noteResult(id, result, extra) {
    var patch = Object.assign({
      lastResult: result, lastAt: now(), error: '', failCount: 0, nextTryAt: 0
    }, extra || {});
    return savePatch(id, patch);
  }

  /* ---------------- 检查 / 更新 / 回滚 ---------------- */

  /**
   * 检查远端是否有新版。304 时只更新 checkedAt（不下载）。
   * @returns {ok, hasUpdate, notModified, latestHash, latest, status, source, checkedAt, error?, failCount?}
   */
  function check(id, opts) {
    var k = str(id);
    if (inflight[k]) return inflight[k];
    var p = _check(id, opts);
    inflight[k] = p.then(function (v) { delete inflight[k]; return v; }, function (e) { delete inflight[k]; throw e; });
    return inflight[k];
  }

  async function _check(id, opts) {
    var o = opts || {};
    var site = siteOf(id);
    if (!site) return { ok: false, error: '站点不存在：' + str(id) };
    var u = norm(site.update);
    if (!u.source) return { ok: false, noSource: true, error: '未设置更新源（source）' };
    openSiteId = String(id);

    var headers = {};
    if (!o.forceFull) {
      if (u.etag) headers['If-None-Match'] = u.etag;
      if (u.lastMod) headers['If-Modified-Since'] = u.lastMod;
    }
    var resp;
    try {
      resp = await API.fetchSource(u.source, { headers: headers, siteId: String(id) });
    } catch (e) {
      return noteFail(id, str(e && (e.message || e)), (e && e.code) || 'fetch');
    }
    var status = Number(resp && resp.status) || 0;
    if (status === 304) {
      var next304 = noteResult(id, 'ok', { checkedAt: now() });
      plog('info', '条件请求 304，无更新（源 ' + u.source + '）', id);
      return {
        ok: true, hasUpdate: false, notModified: true, status: 304, source: u.source,
        latestHash: next304.latestHash, latest: next304.latest, checkedAt: next304.checkedAt
      };
    }
    if (status >= 400) return noteFail(id, 'HTTP ' + status, 'http');

    var cand;
    try {
      cand = await candidateOf(resp, u.source);
    } catch (e) {
      return noteFail(id, '解析更新源失败：' + str((e && e.message) || e), 'parse');
    }

    var local = localHash(site);
    var remote = cand.hash;
    var declared = str(cand.declaredHash).replace(/^sha256:/i, '');
    var hasUpdate = hashHex(remote) !== hashHex(local);
    /* 清单 hash 优先作为「同版本」判据 */
    if (hasUpdate && declared && declared === hashHex(local)) hasUpdate = false;

    var etag = hget(resp && resp.headers, 'etag') || u.etag || '';
    var lastMod = hget(resp && resp.headers, 'last-modified') || u.lastMod || '';
    var checkedAt = now();
    var patch = {
      checkedAt: checkedAt, etag: etag, lastMod: lastMod,
      hash: local, latestHash: remote, latest: cand.latest || cand.version || '',
      pending: !!hasUpdate
    };
    noteResult(id, hasUpdate ? 'new' : 'current', patch);
    lastFetch[String(id)] = { cand: cand, at: checkedAt };
    plog('info', hasUpdate
      ? '检查到新版 ' + (cand.latest || hash8(remote)) + '（本地 ' + hash8(local) + '）'
      : '已是最新版（本地 ' + hash8(local) + '）', id);

    return {
      ok: true, hasUpdate: !!hasUpdate, notModified: false, status: status, source: u.source,
      latestHash: remote, latest: cand.latest || cand.version || '', checkedAt: checkedAt,
      localHash: local, version: cand.latest || cand.version || ''
    };
  }

  /* 下载并替换本地脚本。保留旧版（site._prev）以支持回滚；新脚本先过编译校验。 */
  function apply(id, opts) {
    var k = str(id);
    if (inflight[k]) return inflight[k].then(function () { return _apply(id, opts); });
    var p = _apply(id, opts);
    inflight[k] = p.then(function (v) { delete inflight[k]; return v; }, function (e) { delete inflight[k]; throw e; });
    return inflight[k];
  }

  async function _apply(id, opts) {
    var o = opts || {};
    var site = siteOf(id);
    if (!site) return { ok: false, error: '站点不存在：' + str(id) };
    var u = norm(site.update);
    if (!u.source) return { ok: false, noSource: true, error: '未设置更新源（source）' };
    openSiteId = String(id);

    var cached = lastFetch[String(id)];
    var cand = (cached && cached.cand && !o.force) ? cached.cand : null;

    if (!cand) {
      var resp;
      try {
        resp = await API.fetchSource(u.source, { headers: (u.etag ? { 'If-None-Match': u.etag } : {}), siteId: String(id) });
      } catch (e) {
        return noteFail(id, str(e && (e.message || e)), (e && e.code) || 'fetch');
      }
      var status = Number(resp && resp.status) || 0;
      if (status === 304) {
        noteResult(id, 'ok', { checkedAt: now() });
        return { ok: true, updated: false, notModified: true, hash: localHash(site), latest: u.latest };
      }
      if (status >= 400) return noteFail(id, 'HTTP ' + status, 'http');
      try { cand = await candidateOf(resp, u.source); } catch (e) {
        return noteFail(id, '解析更新源失败：' + str((e && e.message) || e), 'parse');
      }
    }

    var local = localHash(site);
    if (hashHex(cand.hash) === hashHex(local)) {
      var same = noteResult(id, 'current', {
        hash: local, latestHash: cand.hash, latest: cand.latest || cand.version || u.latest,
        checkedAt: now(), pending: false
      });
      lastFetch[String(id)] = { cand: cand, at: now() };
      return { ok: true, updated: false, sameContent: true, hash: same.hash, latest: same.latest };
    }

    /* 安全替换：坏脚本不落库（旧脚本保持可运行） */
    var v = await validateCandidate(cand);
    if (!v.ok) {
      savePatch(id, { lastResult: 'invalid', lastAt: now(), error: str(v.error).slice(0, 400), pending: true });
      plog('err', '拒绝替换：' + v.error + '（保留旧脚本）', id);
      return { ok: false, error: v.error, code: 'invalid' };
    }

    var prev = {
      script: str(site.script), files: plain(site.files) ? site.files : {},
      entry: str(site.entry), hash: local, at: now()
    };
    var rec = {
      id: String(id),
      script: cand.script,
      files: cand.files || {},
      entry: cand.entry || '',
      type: cand.type || site.type || 'js',
      update: norm(Object.assign({}, u, {
        hash: cand.hash, latestHash: cand.hash, latest: cand.latest || cand.version || '',
        checkedAt: now(), pending: false,
        lastResult: 'ok', lastAt: now(), error: '', failCount: 0, nextTryAt: 0
      })),
      _prev: prev
    };
    /* 脚本元数据是站点配置的真源（docs/SITE-CONFIG.md）：JS 静态读 export default，清单优先 */
    var meta = {};
    if (cand.type === 'js' && typeof Engine !== 'undefined' && typeof Engine.metaFromSource === 'function') {
      try { meta = Engine.metaFromSource(cand.script) || {}; } catch (e) { meta = {}; }
    }
    if (plain(cand.meta)) {
      ['name', 'site', 'icon', 'group'].forEach(function (kk) {
        if (cand.meta[kk]) meta[kk] = cand.meta[kk];
      });
    }
    ['name', 'site', 'icon', 'group'].forEach(function (kk) {
      if (meta[kk]) rec[kk] = str(meta[kk]);
    });
    if (meta.runtime) rec.runtime = str(meta.runtime);

    try {
      DB.saveSite(rec);
    } catch (e) {
      if (e && e.code === 'DUPLICATE_NAME') {
        delete rec.name;
        DB.saveSite(rec);
      } else {
        return { ok: false, error: '保存脚本失败：' + str((e && e.message) || e) };
      }
    }
    try { if (typeof Engine !== 'undefined' && Engine.invalidate) Engine.invalidate(String(id)); } catch (e) { }
    lastFetch[String(id)] = { cand: cand, at: now() };
    notify(id);
    plog('info', '脚本已更新到 ' + (cand.latest || hash8(cand.hash)) + '（旧版已存为回滚快照）', id);
    return {
      ok: true, updated: true, hash: cand.hash, prevHash: local,
      latest: cand.latest || cand.version || ''
    };
  }

  /* 回滚到上一版（site._prev，只保留 1 版）。返回恢复后的 hash。 */
  function rollback(id) {
    var site = siteOf(id);
    if (!site) return { ok: false, error: '站点不存在：' + str(id) };
    var prev = (typeof DB !== 'undefined' && DB.normPrev) ? DB.normPrev(site._prev) : null;
    if (!prev) return { ok: false, error: '没有可回滚的上一版' };
    var u = norm(site.update);
    var rec = {
      id: String(id),
      script: prev.script, files: prev.files || {}, entry: prev.entry || '',
      update: norm(Object.assign({}, u, {
        hash: prev.hash, pending: true, checkedAt: now(),
        lastResult: 'ok', lastAt: now(), error: '', failCount: 0, nextTryAt: 0
      })),
      _prev: null
    };
    try { DB.saveSite(rec); } catch (e) { return { ok: false, error: str((e && e.message) || e) }; }
    try { if (typeof Engine !== 'undefined' && Engine.invalidate) Engine.invalidate(String(id)); } catch (e) { }
    notify(id);
    plog('warn', '已回滚到上一版 ' + hash8(prev.hash), id);
    return { ok: true, updated: true, hash: prev.hash, latest: u.latest };
  }

  function unchangedToast(id, r) {
    try { UI.toast('站点脚本已是最新版' + (r && r.latest ? '（' + r.latest + '）' : '')); } catch (e) { }
  }

  /** 按 mode 执行：auto 静默更新 / prompt 弹卡片 / off 跳过。手动检查传 {force:true}。 */
  async function checkForSite(id, opts) {
    var o = opts || {};
    var site = siteOf(id);
    if (!site) return { ok: false, skipped: true, error: '站点不存在' };
    var u = norm(site.update);
    if (!u.source) return { ok: false, skipped: true, noSource: true, error: '该站点未设置脚本更新源' };
    if (u.mode === 'off' && !o.force) return { ok: false, skipped: true, reason: 'off', mode: 'off' };
    if (!o.force && u.nextTryAt && now() < u.nextTryAt) {
      return { ok: false, skipped: true, reason: 'backoff', mode: u.mode, nextTryAt: u.nextTryAt, error: u.error };
    }
    try {
      var r = await check(id, o);
      if (!r.ok) return r;
      if (!r.hasUpdate) {
        if (o.manual) unchangedToast(id, r);
        return Object.assign({}, r, { mode: u.mode });
      }
      var label = r.latest || ('#' + hash8(r.latestHash));
      if (u.mode === 'off') {
        /* off 只在手动检查时走到这里：把结果交回 UI，不自动弹「更新」框 */
        return Object.assign({}, r, { mode: 'off', label: label });
      }
      if (u.mode === 'auto') {
        var a = await apply(id);
        if (a.ok && a.updated) {
          try { UI.toast('站点脚本已更新到 ' + (a.latest || label)); } catch (e) { }
        } else if (!a.ok) {
          try { UI.toast('站点脚本更新失败：' + str(a.error || '未知错误')); } catch (e) { }
        }
        return Object.assign({}, a, { mode: 'auto', hasUpdate: true, checked: r });
      }
      /* prompt：提示卡片（带「更新」按钮）；pending 已由 check 落库，UI 会显示 */
      try {
        UI.dialog({
          title: '站点脚本有更新',
          msg: '「' + str(site.name || id) + '」有新版本 ' + label +
            (r.localHash ? '（当前 ' + hash8(r.localHash) + ' → 最新 ' + hash8(r.latestHash) + '）' : ''),
          okText: '更新',
          cancelText: '稍后',
          onOk: async function () {
            var b = await apply(id);
            if (b.ok && b.updated) UI.toast('站点脚本已更新到 ' + (b.latest || label));
            else if (!b.ok) UI.toast('更新失败：' + str(b.error || '未知错误'));
            else unchangedToast(id, b);
          }
        });
      } catch (e) { }
      return Object.assign({}, r, { mode: 'prompt', promptShown: true, label: label });
    } catch (e) {
      return noteFail(id, str((e && e.message) || e), 'check');
    }
  }

  /* 打开站点时（browse 渲染 / 站点切换）调用：off 跳过、失败退避、成功按最小间隔节流。 */
  function onSiteOpen(id, opts) {
    var o = opts || {};
    var sid = str(id == null ? '' : id);
    if (!sid) return Promise.resolve({ skipped: true });
    var u = get(sid);
    if (!u.source) return Promise.resolve({ skipped: true, noSource: true });
    if (u.mode === 'off' && !o.force) return Promise.resolve({ skipped: true, reason: 'off' });
    if (!o.force && u.nextTryAt && now() < u.nextTryAt) {
      return Promise.resolve({ skipped: true, reason: 'backoff', nextTryAt: u.nextTryAt, error: u.error });
    }
    if (!o.force && u.checkedAt && (now() - u.checkedAt) < CHECK_EVERY_MS) {
      return Promise.resolve({ skipped: true, throttled: true, checkedAt: u.checkedAt });
    }
    return checkForSite(sid, o);
  }

  /* ---------------- Node / Python 原生运行时的写入桥消费 ----------------
     原生运行时没有 DB，sv.site.update/applyUpdate 把变更写到
     <filesDir>/home/site-update/<id>.json；WebView 在这里落库并同步站点配置。 */
  var PENDING_DIR = 'site-update';

  function pendingPath(id) {
    return PENDING_DIR + '/' + String(id).replace(/[^A-Za-z0-9._-]/g, '_') + '.json';
  }

  function readPending(id) {
    try {
      if (!window.Native || typeof Native.termRead !== 'function') return null;
      var raw = Native.termRead(pendingPath(id), '', 256 * 1024);
      var j = null;
      try { j = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { j = null; }
      if (!j || !j.ok || !j.text) return null;
      try { return JSON.parse(j.text); } catch (e) { return null; }
    } catch (e) { return null; }
  }

  function dropPending(id) {
    try { if (window.Native && typeof Native.termDelete === 'function') Native.termDelete(pendingPath(id), ''); } catch (e) { }
  }

  async function consumePending(id) {
    var sid = str(id == null ? '' : id);
    if (!sid) return { ok: false, skipped: true };
    var p = readPending(sid);
    if (!p) return { ok: false, skipped: true };
    /* 文件内容可能来自 Node/Python 两个运行时：patch（配置）/ apply（替换脚本） */
    if (p.patch && plain(p.patch)) {
      var r = set(sid, p.patch, 'api');
      if (r.ok) {
        dropPending(sid);
        plog('info', '原生运行时写入的更新配置已同步到站点配置：' + r.value.source + ' / ' + r.value.mode, sid);
      }
      return r;
    }
    if (p.apply && plain(p.apply) && p.apply.script != null) {
      var site = siteOf(sid);
      if (!site) { dropPending(sid); return { ok: false, error: '站点不存在' }; }
      /* 和 WebView 替换走同一条安全校验 */
      var cand = {
        script: str(p.apply.script), files: plain(p.apply.files) ? p.apply.files : {},
        entry: str(p.apply.entry || ''), type: str(p.apply.type || 'js'),
        hash: str(p.apply.hash)
      };
      var v = await validateCandidate(cand);
      if (!v.ok) {
        savePatch(sid, { lastResult: 'invalid', lastAt: now(), error: str(v.error).slice(0, 400), pending: true });
        plog('err', '拒绝原生运行时替换：' + v.error + '（保留旧脚本）', sid);
        dropPending(sid);
        return { ok: false, error: v.error, code: 'invalid' };
      }
      var u = norm(site.update);
      var local = localHash(site);
      var hash = str(p.apply.hash) || bundleHash(cand.script, cand.files, cand.entry);
      var prev = { script: str(site.script), files: plain(site.files) ? site.files : {}, entry: str(site.entry), hash: local, at: now() };
      var rec = {
        id: sid, script: cand.script, files: cand.files, entry: cand.entry,
        update: norm(Object.assign({}, u, {
          hash: hash, latestHash: hash, latest: str(p.apply.latest || ''),
          checkedAt: now(), pending: false, lastResult: 'ok', lastAt: now(), error: '', failCount: 0, nextTryAt: 0
        })),
        _prev: prev
      };
      try { DB.saveSite(rec); } catch (e) { dropPending(sid); return { ok: false, error: str((e && e.message) || e) }; }
      try { if (typeof Engine !== 'undefined' && Engine.invalidate) Engine.invalidate(sid); } catch (e) { }
      dropPending(sid);
      notify(sid);
      plog('info', '原生运行时的脚本替换已落库（' + hash8(hash) + '）', sid);
      return { ok: true, updated: true, hash: hash, from: 'native' };
    }
    return { ok: false, skipped: true };
  }

  /* ---------------- 对外 API ---------------- */

  /**
   * 写入站点更新配置。
   *   from='api'    → 写 api 层，清掉 UI 覆盖（以代码 api 为主），from='api'
   *   from='config' → 写 config 层（覆盖 api 层），from='config'；source 传空 = 清空覆盖回到 api
   *   {clear:true}  → 等价清空 config 层
   * 返回 {ok, value}。
   */
  function set(id, cfg, from) {
    var site = siteOf(id);
    if (!site) return { ok: false, error: '站点不存在：' + str(id) };
    var c = plain(cfg) ? cfg : {};
    if (c.clear === true) return clearConfig(id);
    var u = norm(site.update);
    var cur = (typeof DB !== 'undefined' && DB.resolveUpdate)
      ? DB.resolveUpdate(u.api, u.config) : { source: u.source, mode: u.mode };
    var source = cur.source, mode = cur.mode;
    if (c.source !== undefined) {
      var src = str(c.source).trim();
      if (src && !/^https?:\/\//i.test(src)) return { ok: false, error: 'source 必须是 http(s) 地址' };
      source = src;
    }
    if (c.mode !== undefined) {
      var m = str(c.mode).trim().toLowerCase();
      if (MODES.indexOf(m) < 0) return { ok: false, error: 'mode 只能是 auto / prompt / off' };
      mode = m;
    }
    if (from === 'api') {
      var nextApi = writeLayers(id, {
        api: { source: source, mode: mode, at: now() },
        config: null   /* API 为主：脚本设置后旧的 UI 覆盖失效（用户再改会重新建 config 层） */
      }, { hash: c.hash !== undefined ? str(c.hash) : u.hash });
      if (!nextApi) return { ok: false, error: '保存失败' };
      plog('info', 'SV.site.update() 写入：' + source + ' / ' + mode + '（from=api，已同步站点配置）', id);
      return { ok: true, value: infoOf(id) };
    }
    /* UI 配置：清空 source = 清除配置覆盖，回到脚本设置（冲突矩阵第 4 条） */
    if (!source) return clearConfig(id);
    var nextCfg = writeLayers(id, {
      config: { source: source, mode: mode, at: now() }
    }, { hash: c.hash !== undefined ? str(c.hash) : u.hash });
    if (!nextCfg) return { ok: false, error: '保存失败' };
    plog('info', '站点配置写入：' + source + ' / ' + mode + '（from=config）', id);
    return { ok: true, value: infoOf(id) };
  }

  /* 清空站点配置覆盖：api 层还在就回到脚本设置（from='api'），否则回默认。 */
  function clearConfig(id) {
    var site = siteOf(id);
    if (!site) return { ok: false, error: '站点不存在：' + str(id) };
    var u = norm(site.update);
    var next = writeLayers(id, { config: null });
    if (!next) return { ok: false, error: '保存失败' };
    var eff = (typeof DB !== 'undefined' && DB.resolveUpdate) ? DB.resolveUpdate(next.api, next.config) : next;
    plog('info', '已清除站点配置覆盖，生效值回到 ' + (eff.from === 'api' ? '脚本设置' : '默认'), id);
    return { ok: true, value: infoOf(id), cleared: true };
  }

  var API = {
    MODES: MODES,
    MODE_NAME: MODE_NAME,
    FROM_NAME: FROM_NAME,
    RESULT_NAME: RESULT_NAME,
    CHECK_EVERY_MS: CHECK_EVERY_MS,
    FAIL_BASE_MS: FAIL_BASE_MS,
    FAIL_MAX_MS: FAIL_MAX_MS,
    sha256Hex: sha256Hex,
    bundleHash: bundleHash,
    hash8: hash8,
    get: get,
    info: infoOf,
    set: set,
    clearConfig: clearConfig,
    check: check,
    apply: apply,
    rollback: rollback,
    validate: validateCandidate,
    checkForSite: checkForSite,
    onSiteOpen: onSiteOpen,
    consumePending: consumePending,
    pendingPath: pendingPath,
    currentSite: curSiteId,
    /* 测试注入点：替换网络出口（默认 Net.request） */
    fetchSource: fetchSource,
    _last: lastFetch,
    _inflight: inflight
  };

  window.SiteUpdate = API;

  /* SV.site —— 脚本侧入口（WebView 执行链）。Node/Python 侧同名桥见 bootstrap.js / sv.py */
  var siteApi = {
    update: function (cfg) {
      var id = curSiteId();
      if (!id) return { ok: false, error: '没有当前站点（脚本未绑定站点）' };
      return set(id, cfg, 'api');
    },
    updateInfo: function () {
      var id = curSiteId();
      if (!id) return { source: '', mode: 'prompt', from: 'config', hash: '', checkedAt: 0, latest: '' };
      return infoOf(id);
    },
    checkUpdate: function (opts) {
      var id = curSiteId();
      if (!id) return Promise.resolve({ ok: false, error: '没有当前站点' });
      return check(id, opts);
    },
    applyUpdate: function (opts) {
      var id = curSiteId();
      if (!id) return Promise.resolve({ ok: false, error: '没有当前站点' });
      return apply(id, opts);
    },
    rollback: function () {
      var id = curSiteId();
      if (!id) return { ok: false, error: '没有当前站点' };
      return rollback(id);
    },
    clearConfig: function () {
      var id = curSiteId();
      if (!id) return { ok: false, error: '没有当前站点' };
      return clearConfig(id);
    }
  };
  window.SV = window.SV || {};
  window.SV.site = siteApi;
})();
