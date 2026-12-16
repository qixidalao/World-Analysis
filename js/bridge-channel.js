/* bridge-channel.js — 大负载文件通道（0.8.3）
 *
 * 同步桥（@JavascriptInterface 同步返回 / evaluateJavascript 一次性回传）只走控制面。
 * 超过 256KB 的数据面（HLS 分片、大正文 / 大 HTML、Cache 大 body）统一走：
 *   1) Java → JS：Java 写 filesDir/spool 临时文件，回调只带 spoolPath/摘要；
 *      JS 调 Native.spoolRead(id, path)，Java 后台线程按 64KB 分块推
 *      window.__spoolCb(id, seq, b64, eof, err)。块 Base64 约 87KB，单次跨桥 < 阈值。
 *   2) JS → Java：JS 用 Native.spoolWriteChunk(id, seq, b64) 分块写 spool 文件
 *      （每块 64KB 原始字节），再走异步 cacheSetFile / 缓存导入。
 *   3) 读完由 JS 调 Native.spoolDelete(path) 清理；Java 侧另有 1h TTL 兜底清理。
 *
 * 阈值必须与 Java BridgePolicy.LARGE_THRESHOLD 一致（qa/tmp/sync-bridge-large.mjs 断言）。
 * 旧的小负载路径（内联 b64/txt / cacheGet / cacheSet）保持不变；没有新桥方法时自动回退。
 */
(function () {
  'use strict';

  var THRESHOLD = 256 * 1024;
  var CHUNK = 64 * 1024;
  var READ_TIMEOUT_MS = 30000;

  var pending = new Map();
  var readSeq = 0;
  var writeSeq = 0;

  function native() {
    try { return (window.Native && typeof window.Native === 'object') ? window.Native : null; } catch (e) { return null; }
  }

  function canReadSpool() {
    var n = native();
    return !!(n && typeof n.spoolRead === 'function');
  }
  function canWriteSpool() {
    var n = native();
    return !!(n && typeof n.spoolWriteChunk === 'function' && typeof n.spoolRead === 'function');
  }
  function hasSpool() { return canReadSpool() && canWriteSpool(); }

  function isLarge(n) { return Number(n) > THRESHOLD; }

  function byteLength(s) {
    var str = String(s == null ? '' : s);
    if (typeof TextEncoder !== 'undefined') {
      try { return new TextEncoder().encode(str).length; } catch (e) { }
    }
    try { return unescape(encodeURIComponent(str)).length; } catch (e) { return str.length * 2; }
  }

  function textBytes(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(s == null ? '' : s));
    var bin = unescape(encodeURIComponent(String(s == null ? '' : s)));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
    return out;
  }

  function decodeText(u8) {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(u8 || new Uint8Array(0)); } catch (e) {
      var s = '';
      var a = u8 || new Uint8Array(0);
      for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
      try { return decodeURIComponent(escape(s)); } catch (e2) { return s; }
    }
  }

  function base64Encode(u8) {
    var u = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || 0);
    var bin = '';
    var STEP = 0x8000;
    for (var i = 0; i < u.length; i += STEP) {
      bin += String.fromCharCode.apply(null, u.subarray(i, Math.min(i + STEP, u.length)));
    }
    return btoa(bin);
  }

  function base64Decode(str) {
    var bin = atob(String(str || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
    return out;
  }

  /* ---------------- 读：Java 分块推 → JS 拼 ---------------- */
  function armTimer(rec, id) {
    if (rec.timer) { try { clearTimeout(rec.timer); } catch (e) { } }
    rec.timer = setTimeout(function () {
      var cur = pending.get(id);
      if (!cur || cur.done) return;
      cur.done = true;
      pending.delete(id);
      try { cur.reject(new Error('读取临时文件超时')); } catch (e) { }
    }, READ_TIMEOUT_MS);
  }

  function finishError(rec, id, msg) {
    if (rec.done) return;
    rec.done = true;
    if (rec.timer) { try { clearTimeout(rec.timer); } catch (e) { } }
    pending.delete(id);
    try { rec.reject(new Error(String(msg || '读取临时文件失败'))); } catch (e) { }
  }

  function readSpool(path) {
    return new Promise(function (resolve, reject) {
      var n = native();
      if (!n || typeof n.spoolRead !== 'function') {
        reject(new Error('当前安装包不支持异步文件通道'));
        return;
      }
      var id = 'r' + (++readSeq).toString(36) + '_' + Date.now().toString(36);
      var rec = { parts: [], next: 0, total: 0, timer: 0, done: false, resolve: resolve, reject: reject };
      pending.set(id, rec);
      armTimer(rec, id);
      try {
        n.spoolRead(id, String(path == null ? '' : path));
      } catch (e) {
        finishError(rec, id, '发起读取失败：' + ((e && e.message) || e));
      }
    });
  }

  function onSpoolCallback(id, seq, b64, eof, err) {
    var key = String(id == null ? '' : id);
    var rec = pending.get(key);
    if (!rec || rec.done) return;
    if (err) {
      finishError(rec, key, err);
      return;
    }
    if (Number(seq) !== rec.next) {
      finishError(rec, key, '临时文件分块顺序错误（期望 ' + rec.next + '，实际 ' + seq + '）');
      return;
    }
    if (b64) {
      var u8;
      try { u8 = base64Decode(b64); } catch (e) {
        finishError(rec, key, '临时文件分块 Base64 解码失败');
        return;
      }
      rec.parts.push(u8);
      rec.total += u8.length;
    }
    rec.next++;
    if (eof) {
      var out = new Uint8Array(rec.total);
      var off = 0;
      for (var i = 0; i < rec.parts.length; i++) {
        out.set(rec.parts[i], off);
        off += rec.parts[i].length;
      }
      rec.done = true;
      if (rec.timer) { try { clearTimeout(rec.timer); } catch (e) { } }
      pending.delete(key);
      try { rec.resolve(out); } catch (e) { }
    } else {
      armTimer(rec, key);
    }
  }

  window.__spoolCb = onSpoolCallback;

  /* ---------------- 写：JS 分块 → Java spool 文件 ---------------- */
  function yieldToUi() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  async function writeSpool(u8, prefix) {
    var n = native();
    if (!n || typeof n.spoolWriteChunk !== 'function') throw new Error('当前安装包不支持异步文件写入');
    var bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || 0);
    var id = (prefix ? String(prefix).replace(/[^A-Za-z0-9_-]/g, '_') : 'w') +
      '_' + (++writeSeq).toString(36) + '_' + Date.now().toString(36) +
      '_' + Math.random().toString(36).slice(2, 8);
    var chunks = Math.ceil(bytes.length / CHUNK);
    var path = '';
    if (chunks === 0) {
      var r0 = n.spoolWriteChunk(id, 0, '');
      var o0 = null;
      try { o0 = typeof r0 === 'string' ? JSON.parse(r0) : r0; } catch (e) { o0 = null; }
      if (!o0 || !o0.ok) throw new Error('写临时文件失败：' + ((o0 && (o0.error || o0.err)) || 'unknown'));
      return { id: id, path: o0.path || '', bytes: 0 };
    }
    for (var i = 0; i < chunks; i++) {
      var sub = bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK));
      var r = n.spoolWriteChunk(id, i, base64Encode(sub));
      var o = null;
      try { o = typeof r === 'string' ? JSON.parse(r) : r; } catch (e) { o = null; }
      if (!o || !o.ok) throw new Error('写临时文件失败（块 ' + i + '）：' + ((o && (o.error || o.err)) || 'unknown'));
      path = o.path || path;
      if ((i & 3) === 3 && i + 1 < chunks) await yieldToUi();
    }
    return { id: id, path: path, bytes: bytes.length };
  }

  function readSpoolText(path) {
    return readSpool(path).then(function (u8) { return decodeText(u8); });
  }

  function writeSpoolText(str) {
    return writeSpool(textBytes(str), 'wt');
  }

  function deleteSpool(path) {
    var p = String(path == null ? '' : path);
    if (!p) return false;
    try {
      var n = native();
      if (!n || typeof n.spoolDelete !== 'function') return false;
      var r = n.spoolDelete(p);
      var o = null;
      try { o = typeof r === 'string' ? JSON.parse(r) : r; } catch (e) { o = null; }
      return !!(o && o.ok);
    } catch (e) { return false; }
  }

  window.SvBridge = {
    THRESHOLD: THRESHOLD,
    CHUNK: CHUNK,
    READ_TIMEOUT_MS: READ_TIMEOUT_MS,
    isLarge: isLarge,
    byteLength: byteLength,
    textBytes: textBytes,
    decodeText: decodeText,
    base64Encode: base64Encode,
    base64Decode: base64Decode,
    canReadSpool: canReadSpool,
    canWriteSpool: canWriteSpool,
    hasSpool: hasSpool,
    readSpool: readSpool,
    readSpoolText: readSpoolText,
    writeSpool: writeSpool,
    writeSpoolText: writeSpoolText,
    deleteSpool: deleteSpool
  };
})();
