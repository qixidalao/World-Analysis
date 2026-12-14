/* hot.js — App 资源库热更新的脚本侧只读入口（SV.hot）。
 *
 * 用户明确要求：App 自己的 JS/CSS/文档资源热更新不走「脚本站点」那套，也不给站点脚本
 * 任何写权限。所以这里**只暴露两个方法**：
 *   SV.hot.status()  → 同步返回状态快照（{auto,current,builtin,latest,state,...}）
 *   SV.hot.check()   → Promise；触发一次只读检查（只拉清单验签，不下载、不生效）
 *
 * 站点脚本拿不到：清单源（固定服务器地址）、下载/落地、apply、rollback。
 * 设置页用的是 Native.hotAssets* 受控入口，与这里无关。
 *
 * 原生事件：Native 侧在检查/下载/回滚完成后调用 window.__hotAssetsEvent(json)，
 * 这里解析后写入 DB._set('hotAssets', status)，并派发 window 事件 sv:hot-assets
 * 给设置页刷新。 */
(function () {
  'use strict';

  var DB_KEY = 'hotAssets';
  var STATE_TIMEOUT_MS = 25000;
  var waiters = [];

  function parse(raw) {
    try { return JSON.parse(raw || '{}') || {}; } catch (e) { return { ok: false, error: 'bad json' }; }
  }

  function persist(st) {
    if (!st || st.ok === false) return;
    try { if (window.DB && DB._set) DB._set(DB_KEY, st); } catch (e) { }
  }

  function nativeStatus() {
    if (!window.Native || typeof Native.hotAssetsStatus !== 'function') return null;
    try { return parse(Native.hotAssetsStatus()); } catch (e) { return null; }
  }

  function snapshot() {
    var st = nativeStatus();
    if (!st) return { ok: false, state: 'unsupported', error: '当前环境不支持 App 资源库热更新' };
    persist(st);
    return st;
  }

  function settle(ev) {
    if (!ev || typeof ev !== 'object') return;
    persist(ev.status);
    var keep = [];
    waiters.forEach(function (w) {
      var hit = !w.event || !ev.event || w.event === ev.event || w.event === '*';
      if (!hit) { keep.push(w); return; }
      if (w.timer) clearTimeout(w.timer);
      try { w.resolve(ev); } catch (e) { }
    });
    waiters = keep;
    try {
      window.dispatchEvent(new CustomEvent('sv:hot-assets', { detail: ev }));
    } catch (e) { }
  }

  /* 原生唯一回调入口（先到先得，settings 页也监听 sv:hot-assets 事件） */
  window.__hotAssetsEvent = function (raw) {
    settle(parse(raw));
  };

  function request(event, nativeName, timeoutMs) {
    return new Promise(function (resolve) {
      var w = { event: event, resolve: resolve, timer: 0 };
      waiters.push(w);
      var finish = function (val) {
        if (w.timer) clearTimeout(w.timer);
        waiters = waiters.filter(function (x) { return x !== w; });
        resolve(val);
      };
      try {
        if (!window.Native || typeof Native[nativeName] !== 'function') {
          throw new Error('当前环境不支持 App 资源库热更新');
        }
        var raw = parse(Native[nativeName]());
        persist(raw && raw.status ? raw.status : raw);
        /* 已有检查/下载任务在跑：原生返回 started=false，直接复用，不重复排队也不傻等超时。 */
        if (raw && raw.started === false) {
          finish({ ok: true, reused: true, busy: String(raw.busy || ''), status: raw.status || {},
            message: raw.message || '已有任务进行中' });
          return;
        }
      } catch (e) {
        finish({ ok: false, error: String(e && e.message || e) });
        return;
      }
      w.timer = setTimeout(function () {
        waiters = waiters.filter(function (x) { return x !== w; });
        resolve({ ok: false, timeout: true, error: '检查超时，请稍后重试' });
      }, timeoutMs || STATE_TIMEOUT_MS);
    });
  }

  window.SV = window.SV || {};
  var api = {
    status: snapshot,
    check: function () { return request('check', 'hotAssetsCheck', STATE_TIMEOUT_MS); }
  };
  try { Object.freeze(api); } catch (e) { }
  window.SV.hot = api;

  /* ---------------- 生效自检（probe） ----------------
     真机问题：file:///android_asset 的子资源请求不保证回调 shouldInterceptRequest，
     热文件会被静默忽略。原生在 onPageFinished 调 __hotProbeInit 传期望版本/origin；
     这里加载只有「热版本存在时」才存在的 __hot_probe.js，实测拦截链路真的生效，
     结果回报 Native.hotAssetsProbeReport（记 error / 自动修复一次 / 设置页展示）。 */
  var PROBE_TIMEOUT_MS = 2500;

  function persistProbe(p) {
    try { if (window.DB && DB._set) DB._set('hotAssetsProbe', p); } catch (e) { }
  }

  function reportProbe(p) {
    if (!p || p.reported) return;
    p.reported = true;
    if (!p.at) p.at = Date.now();
    persistProbe(p);
    try {
      if (window.Native && Native.hotAssetsProbeReport) {
        Native.hotAssetsProbeReport(JSON.stringify(p));
      }
    } catch (e) { }
  }

  function runProbe(p) {
    try {
      var active = String(p.current || '');
      var required = String(p.requiredOrigin || '');
      var origin = String((window.location && location.origin) || '');
      p.origin = origin;
      p.originOk = !active || (!!required && origin === required);
      if (!active) {
        p.applied = true;
        p.reason = 'no_hot';
        p.assetLoaded = false;
        reportProbe(p);
        return;
      }
      if (!p.originOk) {
        /* 有热版本但页面不在 asset origin：热文件不可能被稳定拦截，直接判未生效。 */
        p.applied = false;
        p.reason = 'origin_file';
        p.assetLoaded = false;
        reportProbe(p);
        return;
      }
      var s = document.createElement('script');
      s.src = '__hot_probe.js?t=' + Date.now();
      s.onload = function () {
        var a = window.__HOT_APPLIED || {};
        p.assetLoaded = !!(a && a.active);
        p.assetActive = a && a.active ? String(a.active) : '';
        p.assetTag = a && a.tag ? String(a.tag) : '';
        p.applied = !!p.originOk && p.assetLoaded
          && p.assetActive === active
          && (!p.expectedTag || !p.assetTag || p.assetTag === p.expectedTag);
        p.reason = p.applied ? 'applied'
          : (!p.originOk ? 'origin_file'
            : (!p.assetLoaded ? 'probe_missing'
              : (p.assetActive !== active ? 'version_mismatch' : 'tag_mismatch')));
        reportProbe(p);
      };
      s.onerror = function () {
        p.applied = false;
        p.assetLoaded = false;
        p.reason = 'probe_error';
        reportProbe(p);
      };
      (document.head || document.documentElement).appendChild(s);
      setTimeout(function () {
        var cur = window.__hotProbe;
        if (!cur || cur.reported) return;
        cur.applied = false;
        cur.reason = cur.assetLoaded ? 'report_timeout' : 'probe_timeout';
        reportProbe(cur);
      }, PROBE_TIMEOUT_MS);
    } catch (e) {
      try {
        p.applied = false;
        p.reason = 'probe_exception';
        reportProbe(p);
      } catch (ignored) { }
    }
  }

  window.__hotProbeInit = function (init) {
    var p = {};
    try {
      for (var k in (init || {})) if (Object.prototype.hasOwnProperty.call(init, k)) p[k] = init[k];
    } catch (e) { }
    var st = snapshot();
    p.current = st.current || '';
    p.effective = st.effective || '';
    if (!p.expected) p.expected = p.current;
    if (!p.expectedTag) p.expectedTag = st.cacheTag || '';
    window.__hotProbe = p;
    runProbe(p);
  };

  /* 脚本侧只读承诺（文档同步）：不允许脚本指定清单源或触发生效。 */
  try {
    Object.defineProperty(window.SV, 'hotReadOnly', { value: true, enumerable: false });
  } catch (e) { }

  /* 启动补一次状态快照：设置页/主页状态行首屏不用等桥；顺带弹出原生回滚提示。 */
  var st0 = snapshot();
  if (st0 && st0.notice) {
    try { if (window.UI && UI.toast) UI.toast(st0.notice, 4200); } catch (e) { }
    try { if (window.Native && Native.hotAssetsClearNotice) Native.hotAssetsClearNotice(); } catch (e) { }
  }
})();
