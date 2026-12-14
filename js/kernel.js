/* kernel.js — 应用内核 V2：服务、页面、事件、生命周期、错误边界。
   只提供契约，不依赖任何页面。旧 App/UI 通过 adapter 继续工作。 */
(function () {
  'use strict';

  const services = Object.create(null);
  const pages = Object.create(null);
  const listeners = Object.create(null);
  const cleanups = [];
  let activeCtx = null;

  const Kernel = {
    version: '2.0',

    registerService(name, service) {
      if (!name) throw new Error('Kernel.registerService: name required');
      services[name] = service;
      return service;
    },

    service(name) {
      return services[name];
    },

    hasService(name) {
      return !!services[name];
    },

    registerPage(name, page) {
      if (!name || typeof page !== 'function') throw new Error('Kernel.registerPage: invalid page');
      pages[name] = page;
      return page;
    },

    page(name) {
      return pages[name];
    },

    on(name, fn) {
      if (typeof fn !== 'function') throw new Error('Kernel.on: function required');
      (listeners[name] || (listeners[name] = [])).push(fn);
      return () => this.off(name, fn);
    },

    off(name, fn) {
      const list = listeners[name];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },

    emit(name, payload) {
      const list = listeners[name];
      if (!list) return;
      list.slice().forEach(fn => {
        try { fn(payload); } catch (e) { console.error('[Kernel] listener failed:', name, e); }
      });
    },

    /* 页面统一入口：同步/异步页面都经过同一个错误边界。
       每次 mount 建立独立 cleanup 上下文，页面卸载时按页执行。 */
    mount(page, root, params, st) {
      if (typeof page !== 'function') throw new Error('Kernel.mount: page required');
      const ctx = { cleanups: [] };
      activeCtx = ctx;
      const finish = () => {
        if (st) st.__kernelCleanups = ctx.cleanups;
        if (activeCtx === ctx) activeCtx = null;
      };
      Kernel.emit('page:before', { root, params });
      try {
        const r = page(root, params, st);
        if (r && typeof r.then === 'function') {
          return r.then(v => { finish(); Kernel.emit('page:ready', { root, params, value: v }); return v; },
                        e => { finish(); Kernel.emit('page:error', { root, params, error: e }); throw e; });
        }
        finish();
        Kernel.emit('page:ready', { root, params, value: r });
        return r;
      } catch (e) {
        finish();
        Kernel.emit('page:error', { root, params, error: e });
        throw e;
      }
    },

    /* 页面注册的清理函数；在 mount 期间归属当前页面，否则进入全局队列。 */
    cleanup(fn) {
      if (typeof fn !== 'function') return fn;
      if (activeCtx) activeCtx.cleanups.push(fn);
      else cleanups.push(fn);
      return fn;
    },

    runCleanup(st) {
      const list = st && st.__kernelCleanups;
      if (list) {
        delete st.__kernelCleanups;
        while (list.length) {
          const fn = list.pop();
          try { fn(); } catch (e) { console.error('[Kernel] cleanup failed:', e); }
        }
        return;
      }
      while (cleanups.length) {
        const fn = cleanups.pop();
        try { fn(); } catch (e) { console.error('[Kernel] cleanup failed:', e); }
      }
    },

    /* 兼容旧页面：返回一个带统一异常兜底的函数。 */
    guard(fn) {
      return function () {
        try { return fn.apply(this, arguments); }
        catch (e) { Kernel.emit('page:error', { error: e }); throw e; }
      };
    }
  };

  window.Kernel = Kernel;
})();

/* ---------- 全局错误边界：未捕获异常/未处理 Promise 的统一恢复入口 ---------- */
(function () {
  if (window.__svErrorBoundary) return;
  window.__svErrorBoundary = true;
  var lastAt = 0, lastKey = '';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function show(kind, msg, stack) {
    try {
      if (!document.body) { setTimeout(function () { show(kind, msg, stack); }, 60); return; }
      var old = document.getElementById('sv-err');
      if (old) old.remove();
      var el = document.createElement('div');
      el.id = 'sv-err';
      el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;padding:14px;box-sizing:border-box';
      el.innerHTML = '<div style="width:100%;max-height:72vh;overflow:auto;background:#17141c;color:#f4eef7;border:1px solid rgba(255,120,150,.4);border-radius:16px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.5)">' +
        '<div style="font:600 15px system-ui;margin-bottom:6px">' + esc(kind || '页面出错') + '</div>' +
        '<div style="font:12px/1.6 monospace;color:#ffb3c8;white-space:pre-wrap;word-break:break-word">' + esc(msg || '未知错误') + '</div>' +
        (stack ? '<pre style="margin:10px 0 0;max-height:26vh;overflow:auto;font:10px/1.5 monospace;color:#a99fae;white-space:pre-wrap">' + esc(String(stack).slice(0, 1800)) + '</pre>' : '') +
        '<div style="display:flex;gap:8px;margin-top:14px"><button data-e-copy style="flex:1;padding:9px;border-radius:10px;border:1px solid #51485a;background:transparent;color:#f4eef7">复制诊断</button>' +
        '<button data-e-reload style="flex:1;padding:9px;border-radius:10px;border:0;background:#ff6f91;color:#1a1117;font-weight:700">重载</button>' +
        '<button data-e-close style="flex:0 0 auto;padding:9px 12px;border-radius:10px;border:1px solid #51485a;background:transparent;color:#f4eef7">关闭</button></div></div>';
      document.body.appendChild(el);
      var report = kind + '\n' + msg + '\n' + (stack || '') + '\nroute=' + location.href + '\ntime=' + new Date().toISOString();
      el.querySelector('[data-e-copy]').onclick = function () {
        try { navigator.clipboard.writeText(report); } catch (e) { }
      };
      el.querySelector('[data-e-reload]').onclick = function () { location.reload(); };
      el.querySelector('[data-e-close]').onclick = function () { el.remove(); };
    } catch (e) { }
  }
  function report(kind, msg, stack) {
    var key = kind + '|' + msg;
    if (Date.now() - lastAt < 1200 && key === lastKey) return;
    lastAt = Date.now(); lastKey = key;
    try { console.error('[ErrorBoundary]', kind, msg, stack || ''); } catch (e) { }
    show(kind, msg, stack);
  }
  window.__svReportError = report;
  window.addEventListener('error', function (e) {
    if (!e || !e.message) return;
    report('页面脚本错误', e.message, e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    report('未处理的 Promise 错误', r && (r.message || r) || '未知', r && r.stack);
  });
})();
