/* debug-hooks.js — 调试基础设施：日志采集钩子 + 站点页判定 + 旧接口兼容桩
 *
 * 0.6.2 起：原「悬浮日志面板」（devconsole.js）已并入内置调试面板（devtools.js）的
 * 「日志」tab。本文件不再渲染任何 DOM、不占屏幕、不吞触摸，只做四件事：
 *
 *   1) 钩 console.log/info/warn/error → Log.add(..., {site: 当前站点})，
 *      JS 日志统一进调试面板的日志 tab；带重入保护，Log.add 自己打的那行不会二次入库。
 *   2) 包装 Log.add，把每条新记录广播给订阅者（DebugHooks.subscribe）——
 *      devtools.js 用它在日志 tab 里实时追加；Python print（pyr.js 的 Log.add('py')）同样经过。
 *   3) 提供站点页判定 DebugHooks.isSitePage()（browse Tab 根 / 站点内容页），
 *      调试面板的 FAB 与脚本 API 都用它做作用域门禁，只按页面类型判断、不认具体站点。
 *   4) 旧接口兼容桩：window.DevDebug / SV.mark / ctx.mark / __SV_LINE__ /
 *      阶段调试（自动断点/时间线）的 UI 随浮层一起下线，这里保留不抛错的空实现，
 *      避免历史脚本调用 ctx.mark('A') 时报错；mark 改为写一条 info 日志，在日志 tab 可见。
 *
 * 站点页白名单（0.5.4 起沿用）：browse Tab 根，或栈顶为
 * list / detail / search / doc / player / book / images / audio。
 * 主页、设置、脚本管理、日志、终端、文件系统、编辑器一律不是站点页。
 */
(function () {
  'use strict';

  /* 只按页面类型判断，不认任何具体站点 id / 域名 */
  var SITE_PAGES = {
    list: 1, detail: 1, search: 1, doc: 1, player: 1,
    book: 1, images: 1, audio: 1
  };

  var H = {
    hooked: false,
    depth: 0,        /* Log.add 重入深度：>0 时 console.* 钩子不再入库 */
    subs: [],        /* 日志订阅者 */
    lastMark: null
  };

  /* ---------------- 站点/页面判定 ---------------- */
  function curSite() {
    try { return String((window.App && App.siteId) || ''); } catch (e) { return ''; }
  }

  /* 当前页面类型：Tab 根（#home/#browse/…）或栈顶页面名。 */
  function pageName() {
    try {
      var st = (App.stacks[App.tab] || []);
      var top = st[st.length - 1];
      return top ? String(top.name || '') : ('#' + String(App.tab || ''));
    } catch (e) { return ''; }
  }

  /* 站点页面判定：browse Tab 根，或栈顶是站点内容页。
     编辑器/主页/设置/日志/终端等均为 false。 */
  function isSitePage() {
    try {
      var st = (App.stacks[App.tab] || []);
      if (st.length) return !!SITE_PAGES[String(st[st.length - 1].name || '')];
      return App.tab === 'browse';
    } catch (e) { return false; }
  }

  /* ---------------- 日志订阅 ---------------- */
  function subscribe(fn) {
    if (typeof fn !== 'function' || H.subs.indexOf(fn) >= 0) return function () { };
    H.subs.push(fn);
    return function () { unsubscribe(fn); };
  }

  function unsubscribe(fn) {
    var i = H.subs.indexOf(fn);
    if (i >= 0) H.subs.splice(i, 1);
  }

  function emit(rec) {
    if (!rec) return;
    H.subs.slice().forEach(function (fn) {
      try { fn(rec); } catch (e) { }
    });
  }

  /* ---------------- console.* → Log.add ---------------- */
  function fmtArgs(args) {
    return Array.prototype.map.call(args, function (a) {
      if (typeof a === 'string') return a;
      if (a instanceof Error || Object.prototype.toString.call(a) === '[object Error]') return a.message || String(a);
      if (a === null) return 'null';
      if (a === undefined) return 'undefined';
      if (typeof a === 'object') {
        try {
          var j = JSON.stringify(a);
          return j && j.length > 400 ? j.slice(0, 400) + '…' : (j || String(a));
        } catch (e) { return String(a); }
      }
      return String(a);
    }).join(' ').slice(0, 4000);
  }

  function installHooks() {
    if (H.hooked) return;
    H.hooked = true;

    /* 1) 包装 Log.add：拿每条新记录向外广播；期间深度 +1，
         让 Log.add 内部自己的 console.log 不被下面的 console 钩子二次入库。 */
    try {
      var origAdd = Log.add;
      Log.add = function (level, msg, opt) {
        var rec;
        H.depth++;
        try { rec = origAdd.apply(this, arguments); } finally { H.depth--; }
        emit(rec);
        return rec;
      };
      Log.add.__dbgHook = true;
    } catch (e) { }

    /* 2) console.* 钩子：保留原控制台行为；只在重入深度为 0 时入库。
         始终采集（不依赖面板是否打开），这样打开日志 tab 能看到之前的输出。 */
    var lvMap = { log: 'info', info: 'info', warn: 'warn', error: 'err' };
    ['log', 'info', 'warn', 'error'].forEach(function (fn) {
      var orig = console[fn];
      if (typeof orig !== 'function' || orig.__dbgHook) return;
      var wrapped = function () {
        if (!H.depth) {
          try {
            var text = fmtArgs(arguments);
            if (text) Log.add(lvMap[fn], text, { site: curSite() });
          } catch (e) { }
        }
        return orig.apply(console, arguments);
      };
      wrapped.__dbgHook = true;
      try { console[fn] = wrapped; } catch (e) { }
    });
  }

  /* ---------------- 旧接口兼容 ---------------- */
  /* 「走到哪」标记：旧面板把它显示在「位置」行；现在改为一条 info 日志，
     在调试面板的日志 tab 里可见。返回 { name, t, site }，不抛错。 */
  function mark(name) {
    var site = curSite();
    H.lastMark = {
      name: String(name == null ? '' : name).slice(0, 60),
      t: Date.now(),
      site: site
    };
    try { Log.add('info', '★ mark ' + H.lastMark.name, { site: site }); } catch (e) { }
    return H.lastMark;
  }

  function noop() { }

  /* 阶段调试器（自动断点/时间线）的 UI 随悬浮面板下线；引擎里对这些入口都有
     `if (window.DevDebug && …)` 保护，保留同名空实现可避免历史脚本报错。 */
  try {
    window.DevDebug = {
      stage: function () { return Promise.resolve('pass'); },
      active: function () { return false; },
      setAuto: noop,
      clear: noop,
      continueRun: noop,
      step: noop,
      mark: mark,
      line: noop,
      position: function () { return ''; },
      setLineTracking: noop,
      lineTracking: function () { return false; },
      instrumenting: function () { return false; },
      instrumentSource: function (src) { return String(src == null ? '' : src); },
      instrumentInfo: function () { return null; },
      lineUnsupported: noop,
      currentSnapshot: function () { return null; },
      isWaiting: function () { return false; },
      setWaitTimeout: function () { return 0; },
      snapshot: function () { return { retired: true }; },
      frame: function () { return null; },
      summarize: function () { return {}; },
      labels: {}
    };
  } catch (e) { }

  /* 插桩代码里的全局入口：本版不再插桩，保留空实现。 */
  try { window.__SV_LINE__ = noop; } catch (e) { }
  try {
    window.SV = window.SV || {};
    window.SV.mark = function (name) { return mark(name); };
    window.SV.__line = noop;
  } catch (e) { }

  /* ---------------- 对外 ---------------- */
  installHooks();
  window.DebugHooks = {
    isSitePage: isSitePage,
    pageName: pageName,
    curSite: curSite,
    subscribe: subscribe,
    unsubscribe: unsubscribe,
    mark: mark,
    /* 调试/自测用：当前钩子与订阅状态 */
    state: function () {
      return {
        hooked: H.hooked,
        subscribers: H.subs.length,
        lastMark: H.lastMark,
        sitePage: isSitePage(),
        page: pageName(),
        site: curSite()
      };
    }
  };
})();
