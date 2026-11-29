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
