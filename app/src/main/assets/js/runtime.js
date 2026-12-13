/* runtime.js — engine-v2 前端派发层（Node / Python 原生运行时 + 旧 JS 引擎回退）。
 *
 * 职责：
 *   1) Runtime.pick(site, opts) 决定一个请求走 node / python / webview(legacy)；
 *   2) Runtime.dispatch(kind, request) 走 Native.runtimeDispatch → window.__rtCb；
 *   3) 状态/自检/重启/超时配置 → 设置页；
 *   4) window.__rtApp：原生运行时请求的 app 动作（toast/open/play/download）交回 UI 实现；
 *   5) window.__rtDegraded：Node 连续崩溃 3 次后的降级提示。
 *
 * 协议（与 docs/NODE_RUNTIME.md 一致）：
 *   RuntimeRequest  {id, op, siteId, url, html, opts:{files,entry,config,net,intent,timeoutMs}}
 *   RuntimeResponse {id, ok, view, logs[], stats, capabilities?, degraded?, degradedReasons?,
 *                    error:{stage,message,stack?,context?}}
 *   error.code 额外用于回退判断：no-node | no-python | degraded | timeout | legacy | restart-requires-app-restart
 *   capabilities（fs/http/crypto/worker/dom…）与 degraded 由 NodeRuntime hello/result 透传，
 *   站点脚本可读 sv.capabilities / sv.has() 降级；设置页状态卡读 node.degraded 显示降级原因。
 */
(function () {
  'use strict';

  var pending = {};
  var seq = 0;
  var statusCache = { at: 0, v: null };
  var degradedNotified = false;

  function native() {
    return (window.Native && typeof window.Native.runtimeDispatch === 'function') ? window.Native : null;
  }

  function cfgRuntime() {
    try {
      var c = DB.cfg();
      return (c && c.runtime) || {};
    } catch (e) {
      return {};
    }
  }

  function status(force) {
    var now = Date.now();
    if (!force && statusCache.v && now - statusCache.at < 1500) return statusCache.v;
    var v = { ok: false, node: null, python: null, legacy: false, degraded: false, crashStreak: 0 };
    try {
      var n = native();
      if (n && typeof n.runtimeStatus === 'function') {
        v = JSON.parse(n.runtimeStatus() || '{}') || v;
      } else {
        v.error = 'no-bridge';
      }
    } catch (e) {
      v = { ok: false, node: null, python: null, legacy: false, degraded: false, crashStreak: 0, error: String((e && e.message) || e) };
    }
    statusCache = { at: now, v: v };
    return v;
  }

  function legacyEnabled() {
    return !!cfgRuntime().legacy;
  }

  function syncNativeLegacy() {
    try {
      if (Native && typeof Native.runtimeLegacy === 'function') Native.runtimeLegacy(legacyEnabled());
    } catch (e) { }
  }

  function setLegacy(on) {
    try { DB.setCfg({ runtime: { legacy: !!on } }); } catch (e) { }
    syncNativeLegacy();
    statusCache.at = 0;
  }

  function setJobTimeout(ms) {
    var v = Math.max(5000, Math.min(300000, Number(ms) || 60000));
    try { Native.runtimeConfig(JSON.stringify({ jobTimeoutMs: v })); } catch (e) { }
    statusCache.at = 0;
    return v;
  }

  function available(kind) {
    var s = status();
    if (kind === 'node') return !!(s.node && s.node.native && s.node.bundled);
    if (kind === 'python') return !!(s.python && s.python.ok);
    return false;
  }

  /** Node 进程能力降级（与连续崩溃降级是两件事）：状态卡可见的一行摘要。 */
  function nodeDegradedSuffix(n) {
    if (!n || !n.degraded) return '';
    var rs = n.degradedReasons || [];
    var caps = [];
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i] || {};
      var v = String(r.capability || '');
      if (v && caps.indexOf(v) < 0) caps.push(v);
    }
    return ' · 降级' + (caps.length ? '（' + caps.join('/') + ' 缺失）' : '');
  }

  function nodeStateText() {
    var s = status();
    var n = s.node || {};
    if (n.pageSize === 16384 || n.pageSupported === false) return '本设备 16KB 页，Node 暂不支持，已用兼容模式';
    if (!n.native) return '本包未带 Node';
    if (n.ok) return '就绪 · ' + (n.node || '') + ' · ' + (n.startMs || 0) + 'ms' + nodeDegradedSuffix(n);
    if (n.state === 'starting') return '启动中…';
    if (n.state === 'failed') return '失败：' + (n.error || '') + nodeDegradedSuffix(n);
    return '未启动';
  }

  /**
   * 选择运行时（不回归优先）。
   *  - 显式 opts.runtime / 站点 runtime 字段：尊重（node/python/webview）；
   *  - 否则「兼容模式」开启（默认）→ webview，行为与 0.7.1 完全一致；
   *  - 兼容模式关闭 → 按类型自动：python→python、rule→webview、其他→node；
   *  - lean/16KB 包不悄悄回 WebView：显式 node 会先尝试、失败后由 Engine 自动回退并 toast。
   */
  function pick(site, opts) {
    syncNativeLegacy();
    var o = opts || {};
    var want = o.runtime || (site && site.runtime) || '';
    if (want === 'webview' || o._forceLegacy) return 'webview';
    if (want === 'python') return 'python';
    if (want === 'node') return 'node';
    if (legacyEnabled()) return 'webview';
    if (site && site.type === 'rule') return 'webview';
    if (site && site.type === 'py') return 'python';
    return 'node';
  }

  function dispatch(kind, req, timeoutMs) {
    return new Promise(function (resolve) {
      var n = native();
      if (!n) {
        resolve({ ok: false, code: 'no-bridge', error: { stage: 'bridge', message: '当前安装包没有运行时桥' } });
        return;
      }
      var cbId = 'rt' + (++seq).toString(36) + Date.now().toString(36);
      var done = false;
      var limit = Math.max(5000, Number(timeoutMs) || 60000);
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        delete pending[cbId];
        resolve({ ok: false, code: 'timeout', error: { stage: 'timeout', message: '运行时无响应（' + Math.round(limit / 1000) + 's）' } });
      }, limit + 5000);
      pending[cbId] = function (json) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        delete pending[cbId];
        var r;
        try { r = JSON.parse(json || '{}'); } catch (e) {
          r = { ok: false, code: 'protocol', error: { stage: 'protocol', message: String((e && e.message) || e) } };
        }
        if (!r || typeof r !== 'object') r = { ok: false, error: { stage: 'protocol', message: '空响应' } };
        resolve(r);
      };
      try {
        n.runtimeDispatch(kind, JSON.stringify(req), cbId);
      } catch (e) {
        done = true;
        clearTimeout(timer);
        delete pending[cbId];
        resolve({ ok: false, code: 'bridge', error: { stage: 'bridge', message: String((e && e.message) || e) } });
      }
    });
  }

  function selftest(kind) {
    return new Promise(function (resolve) {
      var n = native();
      if (!n || typeof n.runtimeSelftest !== 'function') {
        resolve({ ok: false, code: 'no-bridge', error: { stage: 'bridge', message: '当前安装包没有运行时桥' } });
        return;
      }
      var cbId = 'sel' + (++seq).toString(36);
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        delete pending[cbId];
        resolve({ ok: false, code: 'timeout', error: { stage: 'timeout', message: '自检超时' } });
      }, 70000);
      pending[cbId] = function (json) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        delete pending[cbId];
        try { resolve(JSON.parse(json || '{}')); } catch (e) {
          resolve({ ok: false, error: { stage: 'protocol', message: String(e) } });
        }
      };
      try { n.runtimeSelftest(kind, cbId); } catch (e) {
        done = true;
        clearTimeout(timer);
        delete pending[cbId];
        resolve({ ok: false, code: 'bridge', error: { stage: 'bridge', message: String(e) } });
      }
    });
  }

  /**
   * 重启运行时。P0：Node 的 node::Start 进程内只能调用一次，已启动过时返回
   * {ok:false, code:'restart-requires-app-restart'}；UI 应改为「重启 App 生效」。
   */
  function restart(kind) {
    statusCache.at = 0;
    try {
      var n = native();
      if (n && typeof n.runtimeRestart === 'function') {
        var raw = n.runtimeRestart(kind);
        if (raw) {
          try {
            var r = JSON.parse(raw);
            if (r && typeof r === 'object') {
              if (r.ok) degradedNotified = false;
              statusCache.at = 0;
              return r;
            }
          } catch (e) { }
        }
        return { ok: true };
      }
    } catch (e) {
      return { ok: false, code: 'bridge', error: { stage: 'bridge', message: String((e && e.message) || e) } };
    }
    return { ok: false, code: 'bridge', error: { stage: 'bridge', message: '重启接口不可用' } };
  }

  /** P0：一键重启 App（Node 恢复的唯一方式；新进程 = 新的一次 node::Start）。 */
  function restartApp() {
    try {
      if (Native && typeof Native.restartApp === 'function') { Native.restartApp(); return true; }
    } catch (e) { }
    return false;
  }

  function diagnostics() {
    try {
      if (Native && typeof Native.runtimeDiagnostics === 'function') return Native.runtimeDiagnostics();
    } catch (e) { }
    return JSON.stringify({ error: 'diagnostics unavailable', status: status(true) });
  }

  /* 运行时日志：Node 统一分类 'node'，Python 保留 'py'。 */
  function emitLogs(kind, logs, siteId) {
    if (!logs || !logs.length) return;
    var cat = kind === 'python' ? 'py' : 'node';
    for (var i = 0; i < logs.length; i++) {
      var L = logs[i] || {};
      var lv = String(L.level || 'i').toLowerCase();
      var msg = String(L.msg == null ? '' : L.msg);
      if (cat === 'node' && lv && lv !== 'i' && lv !== 'info' && lv !== 'node') msg = '[' + lv + '] ' + msg;
      try { Log.add(cat, msg, { site: (L.site || siteId || '') }); } catch (e) { }
    }
  }

  function logError(kind, err, siteId) {
    try {
      var msg = (err && (err.message || err.error)) || String(err || '未知错误');
      var stage = (err && err.stage) || 'runtime';
      Log.err('[' + kind + '/' + stage + '] ' + msg, { site: siteId || '' });
    } catch (e) { }
  }

  /* ---------------- 全局回调 ---------------- */

  window.__rtCb = function (cbId, json) {
    var f = pending[cbId];
    if (f) f(json);
  };

  window.__rtLog = function (level, msg, site) {
    try { Log.add(level === 'warn' ? 'warn' : (level === 'err' || level === 'e' || level === 'error') ? 'err' : 'node', String(msg || ''), { site: site || '' }); } catch (e) { }
  };

  window.__rtDegraded = function (reason) {
    if (degradedNotified) return;
    degradedNotified = true;
    try { Log.err('Node 连续崩溃 3 次，已临时降级为旧 JS 引擎：' + String(reason || '')); } catch (e) { }
    try { UI.toast('Node 连续崩溃 3 次，已降级为旧 JS 引擎；Node 进程内不能重启，请重启 App 恢复'); } catch (e) { }
    statusCache.at = 0;
  };

  /* 原生运行时的 app 动作：toast / open / play / download。 */
  window.__rtApp = function (json) {
    var p;
    try { p = JSON.parse(json || '{}'); } catch (e) { return; }
    var a = p.args || {};
    try {
      if (p.op === 'toast') { UI.toast(String(a.msg || '')); return; }
      if (p.op === 'open') {
        if (a.url) App.go('detail', { url: String(a.url), site: App.siteId });
        return;
      }
      if (p.op === 'play') {
        if (a.url) App.go('player', { play: String(a.url), url: String(a.url), detailUrl: String(a.url), title: String(a.title || ''), site: App.siteId });
        return;
      }
      if (p.op === 'download') {
        if (!a.url) return;
        var r = null;
        try { r = Native.downloadMedia(String(a.url), String(a.name || ''), '{}'); } catch (e) { }
        UI.toast(r ? '已加入下载' : '下载失败');
        return;
      }
    } catch (e) {
      try { Log.err('运行时 app 动作失败: ' + ((e && e.message) || e)); } catch (x) { }
    }
  };

  window.Runtime = {
    status: status,
    available: available,
    legacyEnabled: legacyEnabled,
    setLegacy: setLegacy,
    setJobTimeout: setJobTimeout,
    pick: pick,
    dispatch: dispatch,
    selftest: selftest,
    restart: restart,
    restartApp: restartApp,
    diagnostics: diagnostics,
    emitLogs: emitLogs,
    logError: logError,
    nodeStateText: nodeStateText,
  };
})();
