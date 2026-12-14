/* modules.js — 模块商店（P-07）
 * 分类：
 *   我的商店   —— https://cloud.lenv.top/pub/jiexi/modules.json（我预编译/上传的第三方模块）
 *   官方商店   —— Chaquopy 官方 Android 预编译 + PyPI 纯 Python（纯原生）
 *   第三方商店 —— 用户自己添加的 modules.json 地址（可增删）
 *   已安装     —— 真实 pip 清单；可卸载 / 加载到当前会话 / 从会话移除
 *   反馈       —— 提交“需要什么模块”，写入云端反馈表
 * 约定：站点脚本执行时会自动挂载已安装模块（engine 首次解析时读取 installed.json，重启 App 自动恢复）；
 *       「加载到当前会话」只用于终端/交互式 Python 会话立即生效。
 * 目录格式见 docs/18-Pip运行时安装.md。
 *
 * 生命周期（本版加固）：
 *   - 安装队列/进行中的 pip 任务挂在文件级 RT 上，离开页面不会丢任务；回到页面可续看状态
 *   - 一个步骤失败即中止后续队列，避免“依赖失败但主包继续装”的半成品状态
 *   - 页面卸载时移除监听、清搜索定时器，后台安装完成只用 toast 提示，不写已卸载的 DOM
 *   - window.__pipEv 改为多路分发：与 terminal.js 的单槽写入共存，互不吞事件
 */
(function () {
  'use strict';

  /* ---------- 跨页面实例的任务状态（离开页面不丢） ---------- */
  var RT = {
    job: null,
    busy: false,
    queue: [],
    pendingLoads: [],
    status: '',
    installed: [],
    listeners: [],
    myStore: null,
    mineError: '',
    mineLoading: false,
    minePromise: null,
    thirdStores: [],
    thirdData: []
  };

  function msgOf(e) { return (e && e.message) || String(e == null ? '' : e); }
  function normId(x) { return String(x == null ? '' : x).toLowerCase().replace(/-/g, '_'); }

  /* PyPI 纯 Python 模块清单（页面与商店来源判定共用） */
  var PURE = [
    ['requests', 'HTTP 客户端（纯 Python）'],
    ['beautifulsoup4', 'HTML 解析（纯 Python，推荐）'],
    ['html5lib', 'HTML5 解析器（纯 Python）'],
    ['cssselect', 'CSS 选择器转 XPath（纯 Python）'],
    ['httpx', '现代 HTTP 客户端（纯 Python）'],
    ['idna', '国际化域名（纯 Python）'],
    ['urllib3', 'HTTP 底层库（纯 Python）'],
    ['certifi', 'CA 证书包（纯 Python）'],
    ['charset-normalizer', '字符集检测（纯 Python）']
  ];

  function notify() {
    RT.listeners.slice().forEach(function (fn) {
      try { fn(); } catch (e) { }
    });
  }
  function toast(t) { try { if (window.UI && UI.toast) UI.toast(t); } catch (e) { } }

  function call(fn, args) {
    try {
      if (!window.Native || typeof window.Native[fn] !== 'function') return { ok: false, err: 'no-bridge' };
      return js(window.Native[fn].apply(window.Native, args || []));
    } catch (e) { return { ok: false, err: String(e.message || e) } }
  }
  function js(x) { try { return JSON.parse(x || '{}') } catch (e) { return {} } }

  function loadInstalled() {
    var r = call('pipList');
    RT.installed = (r && Array.isArray(r.packages)) ? r.packages : [];
    notify();
    /* 安装/卸载都会经过这里：主页「模块」计数等界面数据统一失效并合并重绘 */
    try { if (window.App && App.dataChanged) App.dataChanged('modules'); } catch (e) { }
  }
  function installedOf(id) {
    var k = normId(id);
    for (var i = 0; i < RT.installed.length; i++) {
      if (RT.installed[i] && normId(RT.installed[i].pkg) === k) return RT.installed[i];
    }
    return null;
  }

  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('请求超时')) }, ms || 12000);
      p.then(function (v) { clearTimeout(t); resolve(v); },
        function (e) { clearTimeout(t); reject(e); });
    });
  }

  function fetchJson(url) {
    return Net.get(url).then(function (txt) {
      var d = JSON.parse(txt);
      if (!d || typeof d !== 'object' || !Array.isArray(d.modules)) throw new Error('目录格式不对（缺 modules 数组）');
      return d;
    });
  }
  function cacheCatalog(d) {
    try { localStorage.setItem('rouparser.moduleCatalog', JSON.stringify(d)) } catch (e) { }
  }
  function cachedCatalog() {
    try { return JSON.parse(localStorage.getItem('rouparser.moduleCatalog') || 'null') } catch (e) { return null }
  }

  /* 目录字段归一：坏条目丢弃，缺省字段补空数组，避免页面渲染/安装时抛错 */
  function normalizeCatalog(d) {
    if (!d || typeof d !== 'object') return { modules: [] };
    var base = typeof d.base === 'string' ? d.base : '';
    var list = Array.isArray(d.modules) ? d.modules : [];
    d.modules = list.filter(function (m) { return m && typeof m === 'object' && m.id; }).map(function (m) {
      if (!m.__base) m.__base = base;
      if (!Array.isArray(m.deps)) m.deps = [];
      if (!Array.isArray(m.files)) m.files = [];
      if (!Array.isArray(m.abi)) m.abi = (typeof m.abi === 'string' && m.abi) ? m.abi.split(/[,\s]+/) : [];
      m.deps = m.deps.filter(function (x) { return x && typeof x === 'object'; });
      m.files = m.files.filter(function (x) { return x && typeof x === 'object'; });
      return m;
    });
    return d;
  }

  function stores() {
    try { return DB._get('moduleStores', []) || [] } catch (e) { return [] }
  }
  function saveStores(list) { try { DB._set('moduleStores', list) } catch (e) { } }

  function abi() {
    try {
      var ti = window.Native && Native.termInfo ? JSON.parse(Native.termInfo()) : null;
      return ti && ti.abi ? ti.abi.replace(/-/g, '_') : 'arm64_v8a';
    } catch (e) { return 'arm64_v8a'; }
  }

  function fileFor(mod) {
    if (!mod || typeof mod !== 'object') return null;
    var a = abi();
    var base = typeof mod.__base === 'string' ? mod.__base : '';
    var files = Array.isArray(mod.files) ? mod.files : [];
    for (var i = 0; i < files.length; i++) {
      if (files[i] && files[i].abi === a && files[i].wheel) return { url: base + files[i].wheel, file: files[i] };
    }
    return null;
  }

  function srcOf(p) {
    var m = modFor(p.pkg);
    if (m) {
      if (RT.myStore && (RT.myStore.modules || []).indexOf(m) >= 0) {
        return (m.__base && m.__base.indexOf('cloud.lenv.top') < 0) ? '第三方' : '开发者商店';
      }
      return '第三方商店';
    }
    for (var i = 0; i < PURE.length; i++) if (normId(PURE[i][0]) === normId(p.pkg)) return 'PyPI 官方';
    return '依赖/其他';
  }
  function allModules() {
    var out = [];
    if (RT.myStore) out = out.concat(RT.myStore.modules || []);
    RT.thirdData.forEach(function (g) { out = out.concat((g && g.modules) || []); });
    return out;
  }
  function modFor(pkg) {
    var k = normId(pkg);
    var list = allModules();
    for (var i = 0; i < list.length; i++) {
      if (normId(list[i].id) === k) return list[i];
    }
    return null;
  }
  function findMod(id) {
    var list = allModules();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function verCmp(a, b) {
    var pa = String(a || '').split('.'), pb = String(b || '').split('.');
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var va = parseInt(pa[i], 10) || 0, vb = parseInt(pb[i], 10) || 0;
      if (va !== vb) return va - vb;
    }
    return 0;
  }
  /* pip 自动带出来的依赖（catalog 里没有 deps 声明的那些），只列常见的几组，
     避免把 requests 的 urllib3/idna/certifi/charset_normalizer 误算成"模块"。 */
  var PIP_DEPS = {
    requests: ['urllib3', 'idna', 'certifi', 'charset_normalizer'],
    lxml: [],
    beautifulsoup4: ['soupsieve'],
    'beautifulsoup4': ['soupsieve']
  };

  function depSet() {
    var set = {};
    allModules().forEach(function (m) { (m.deps || []).forEach(function (d) { set[normId(d.name || d)] = 1; }); });
    /* 已安装包自带的 pip 依赖也算依赖 */
    (RT.installed || []).forEach(function (p) {
      var k = normId(p && p.pkg);
      var list = PIP_DEPS[k];
      if (!list) return;
      list.forEach(function (d) { if (normId(d) !== k) set[normId(d)] = 1; });
    });
    return set;
  }
  function updates() {
    var out = [];
    RT.installed.forEach(function (p) {
      var m = modFor(p.pkg);
      if (m && m.version && verCmp(m.version, p.version) > 0) out.push({ p: p, mod: m });
    });
    return out;
  }

  /* ---------- pip 安装队列（页面无关；失败即中止剩余队列） ---------- */
  function pipCall(spec, opts, loads) {
    /* 安装前拍快照：失败回滚只删"这次新装的"，不会把已有包全卸掉
       （没有快照时旧代码 before={} 会把所有已装包当成新增）。 */
    if (!RT.installBefore) {
      RT.installBefore = {};
      (RT.installed || []).forEach(function (p) { if (p && p.pkg) RT.installBefore[normId(p.pkg)] = 1; });
    }
    RT.queue.push({ spec: spec, opts: opts || { deps: true } });
    if (loads && loads.length) RT.pendingLoads = RT.pendingLoads.concat(loads);
    pump();
  }

  function pump() {
    if (RT.busy) return;
    if (!RT.queue.length) {
      if (RT.pendingLoads.length) loadPending();
      else notify();
      return;
    }
    if (!window.Native || typeof Native.pipInstall !== 'function') {
      RT.queue = [];
      RT.pendingLoads = [];
      RT.status = '当前包没有 pip 桥';
      toast(RT.status);
      notify();
      return;
    }
    var q = RT.queue.shift();
    if (/^https?:\/\//i.test(q.spec)) q.opts.store = true;
    RT.busy = true;
    RT.status = '准备安装 ' + q.spec + '…';
    var job = 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    RT.job = job;
    var r = call('pipInstall', [job, q.spec, JSON.stringify(q.opts)]);
    if (!r.ok) {
      RT.busy = false;
      RT.job = null;
      RT.queue = [];
      RT.pendingLoads = [];
      RT.status = '启动失败：' + (r.err || '');
      toast(RT.status);
    }
    notify();
  }

  function loadPackages(list) {
    window.__loaded = window.__loaded || {};
    var failed = [];
    (list || []).forEach(function (pkg) {
      var k = normId(pkg);
      if (!k) return;
      var r = call('pipLoad', [k]);
      if (r && r.ok) window.__loaded[k] = true;
      else failed.push(String(pkg) + (r && r.err ? '（' + r.err + '）' : ''));
    });
    if (failed.length) toast('已安装但加载会话失败：' + failed.join('，'));
  }

  function loadPending() {
    var list = RT.pendingLoads.slice();
    RT.pendingLoads = [];
    loadPackages(list);
    loadInstalled();
    notify();
  }

  function pipEvent(e) {
    if (!e || typeof e !== 'object') return;
    if (!RT.job || e.j !== RT.job) return;
    if (e.t === 'log') { RT.status = String(e.m || ''); notify(); return; }
    if (e.t === 'prog') {
      if (e.total > 0) { RT.status = '下载 ' + Math.floor(e.got * 100 / e.total) + '%'; notify(); }
      return;
    }
    if (e.t !== 'done') return;

    RT.job = null;
    RT.busy = false;
    if (e.ok) {
      RT.status = '✓ 已安装 ' + (e.pkg || '') + (e.version ? ' ' + e.version : '');
      loadInstalled();
      if (RT.queue.length) {
        pump();
      } else if (RT.pendingLoads.length) {
        loadPending();
      } else {
        notify();
      }
    } else {
      /* 失败隔离：清空后续队列与待加载列表，避免半安装状态继续扩散 */
      RT.queue = [];
      RT.pendingLoads = [];
      var rollbackMsg = '';
      try {
        var before = RT.installBefore;
        if (!before) {
          /* 没有快照就不回滚：宁可留着半装状态让用户手动删，也不能把已有包一起卸掉 */
          rollbackMsg = '；未回滚（没有安装前快照）';
        } else {
          loadInstalled();
          var added = RT.installed.filter(function (p) { return p && p.pkg && !before[normId(p.pkg)]; });
          added.forEach(function (p) { try { call('pipRemove', [p.pkg]); } catch (x) { } });
          if (added.length) rollbackMsg = '；已回滚 ' + added.map(function (p) { return p.pkg; }).join('、');
        }
      } catch (x) { }
      RT.installBefore = null;
      RT.status = '安装失败：' + (e.error || '未知错误') + rollbackMsg;
      toast(RT.status);
      notify();
    }
    if (!RT.listeners.length) toast(RT.status);
  }

  /* ---------- App 栈辅助：页面/root 是否仍在使用（用于释放旧处理器/监听） ---------- */
  function topPageName() {
    try {
      var st = window.App && App.stacks && App.stacks[App.tab];
      return (st && st.length) ? (st[st.length - 1].name || '') : '';
    } catch (e) { return ''; }
  }
  function pageStillMounted(name) {
    if (!name) return false;
    try {
      var stacks = (window.App && App.stacks) || {};
      for (var k in stacks) {
        var st = stacks[k] || [];
        for (var i = 0; i < st.length; i++) {
          if (st[i] && st[i].name === name) return true;
        }
      }
    } catch (e) { }
    return false;
  }
  function rootStillRetained(root) {
    if (!root) return false;
    try {
      var stacks = (window.App && App.stacks) || {};
      for (var k in stacks) {
        var st = stacks[k] || [];
        for (var i = 0; i < st.length; i++) if (st[i] && st[i].node === root) return true;
      }
    } catch (e) { }
    return false;
  }

  /* ---------- window.__pipEv 多路分发（与 terminal.js 共存） ----------
   * 属性访问器让 terminal.js 的单槽赋值变成“外部处理器”，事件同时转发给两边。
   * terminal.js 卸载时的 `window.__pipEv === pipEvent` 判断在访问器下不成立，
   * 因此这里提供两条明确清理路径：
   *   1) HUB.releaseStale()：写入处理器的页面已离开页面栈时自动清空；
   *   2) window.__pipEvHub.release()：显式清空外部处理器（供后续重构/诊断使用）。
   * 仍挂载（含被压栈、其它 Tab）的页面处理器保留，避免吞掉终端正在等待的 pip 事件。 */
  var HUB = (function () {
    var foreign = null;
    var foreignPage = '';
    var installed = false;
    var dispatch = function (e) {
      try { pipEvent(e); } catch (err) { }
      if (foreign && foreign !== dispatch) {
        try { foreign(e); } catch (err) { }
      }
    };
    function clearForeign() {
      if (!foreign && !foreignPage) return;
      foreign = null;
      foreignPage = '';
      /* 通过 setter 回写 null，保持 window.__pipEv 的外部语义（getter 仍返回 dispatch） */
      try { window.__pipEv = null; } catch (e) { }
    }
    function releaseStale() {
      if (!foreign || !foreignPage) return;
      if (!pageStillMounted(foreignPage)) clearForeign();
    }
    function install() {
      if (installed) return;
      installed = true;
      try {
        var desc = Object.getOwnPropertyDescriptor(window, '__pipEv');
        if (desc && !desc.configurable) { window.__pipEv = dispatch; return; }
        Object.defineProperty(window, '__pipEv', {
          configurable: true,
          enumerable: false,
          get: function () { return dispatch; },
          set: function (fn) {
            if (fn === dispatch) return;
            foreign = (typeof fn === 'function') ? fn : null;
            foreignPage = foreign ? topPageName() : '';
          }
        });
      } catch (e) {
        try { window.__pipEv = dispatch; } catch (x) { }
      }
    }
    return { install: install, dispatch: dispatch, release: clearForeign, releaseStale: releaseStale };
  })();
  HUB.install();
  try { window.__pipEvHub = { dispatch: HUB.dispatch, release: HUB.release }; } catch (e) { }

  /* ---------- 页面 ---------- */
  App.pages['module'] = function (root, params, st) {
    var MY_STORE = localStorage.getItem('rouparser.storeUrl') || 'https://cloud.lenv.top/pub/jiexi/modules.json';
    var FEEDBACK = 'https://cloud.lenv.top/api/feedback';

    var cat = 'mine';
    var q = '';
    var alive = true;
    var searchTimer = 0;

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '模块商店' }));
    var body = document.createElement('div');
    body.className = 'ms-body';
    root.appendChild(body);

    var statusEl = null;

    function status(t) {
      RT.status = t;
      if (!statusEl) return;
      statusEl.textContent = t;
      statusEl.hidden = !t;
    }

    function promptSheet(title, placeholder, onOk) {
      UI.sheet('<div class="st-grp">' + esc(title) + '</div>' +
        '<input class="input tm-pin" placeholder="' + esc(placeholder || '') + '">' +
        '<div class="tm-facts"><button class="btn ghost" data-c>取消</button>' +
        '<button class="btn pri" data-o>确定</button></div>', {
        onOpen: function (pb) {
          var inp = $('.tm-pin', pb);
          setTimeout(function () { try { inp.focus() } catch (e) { } }, 60);
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-o]', pb).onclick = function () {
            var v = String(inp.value || '').trim();
            if (!v) return;
            UI.closeSheet();
            onOk(v);
          };
        }
      });
    }

    function hit(p) {
      var s = q.trim().toLowerCase();
      if (!s) return true;
      return (String(p.name || p.id || p.pkg) + ' ' + String(p.summary || '')).toLowerCase().indexOf(s) >= 0;
    }

    function installMod(mod, opts) {
      if (!mod || typeof mod !== 'object') return;
      var f = fileFor(mod);
      if (!f) {
        toast(mod.level === 'android' || (mod.abi && mod.abi.length)
          ? '该模块需要预编译轮子，当前不下载安装'
          : ('没有适配 ' + abi() + ' 的轮子'));
        return;
      }
      var doInstall = function () {
        RT.installBefore = {};
        (RT.installed || []).forEach(function (p) { if (p && p.pkg) RT.installBefore[normId(p.pkg)] = 1; });
        var steps = [], loads = [];
        (mod.deps || []).forEach(function (d) {
          var a = abi();
          var dbase = (typeof d.__base === 'string' ? d.__base : '') || (typeof mod.__base === 'string' ? mod.__base : '');
          var df = (d.files || []).filter(function (x) { return x && x.abi === a && x.wheel; })[0];
          if (df) { steps.push(dbase + df.wheel); loads.push(d.name || d.id || df.wheel); }
        });
        steps.push(f.url);
        loads.push(mod.id);
        /* 记下来源（官方/作者/第三方）：装完后「已安装」列表按这个显示标签 */
        try {
          var srcTag = cat === 'official' ? 'official' : cat === 'mine' ? 'mine' : cat === 'third' ? 'third' : 'pip';
          var map = JSON.parse(localStorage.getItem('sv.modsrc') || '{}') || {};
          loads.forEach(function (n) { if (n) map[normId(n)] = srcTag; });
          localStorage.setItem('sv.modsrc', JSON.stringify(map));
        } catch (e) { }
        steps.forEach(function (u, i) {
          pipCall(u, { deps: false, src: (cat === 'official' ? 'official' : cat === 'mine' ? 'mine' : cat === 'third' ? 'third' : 'pip') }, i === steps.length - 1 ? loads : null);
        });
      };
      /* 批量更新时跳过逐个确认：旧实现给每个模块各弹一个 UI.dialog，
         弹框层叠后只看得见最后一个，用户点「安装」实际只装了最后一个模块。 */
      if (opts && opts.silent) { doInstall(); return; }
      UI.dialog({
        title: '安装模块',
        msg: '模块：' + (mod.name || mod.id) + (mod.version ? ' ' + mod.version : '') +
          '\n来源：PyPI / 本地模块清单\n依赖：' + ((mod.deps || []).length ? (mod.deps || []).map(function (d) { return d.name || d.id; }).join('、') : '无') +
          '\n安装后可在 Python 会话中加载；卸载不会自动回滚依赖。',
        okText: '安装',
        onOk: doInstall
      });
    }

    function card(mod) {
      var f = fileFor(mod);
      var inst = installedOf(mod.id);
      var can = !!f;
      var up = !!(inst && mod.version && verCmp(mod.version, inst.version) > 0);
      var meta = (mod.level === 'android' ? '预编译' : '纯 Python') + ' · ' + (mod.version || '') +
        ' · ' + ((mod.abi || []).join('/') || '') + ((mod.deps && mod.deps.length) ? (' · 依赖 ' + mod.deps.length) : '');
      return '<div class="row"><div class="t"><div class="nm">' + esc(mod.name || mod.id) +
        (inst ? ' <span class="tag">已装</span>' : '') +
        (up ? ' <span class="tag">可更新 ' + esc(mod.version) + '</span>' : '') + '</div>' +
        '<div class="ds">' + esc(mod.summary || '') + '</div>' +
        '<div class="ds mono">' + esc(meta) + '</div></div>' +
        (inst
          ? ((up && can ? '<button class="btn pri" data-in="' + esc(mod.id) + '">更新</button>' : '') +
             '<button class="btn ghost" data-un="' + esc(inst.pkg) + '">卸载</button>')
          : (can ? '<button class="btn pri" data-in="' + esc(mod.id) + '">安装</button>'
            : '<span class="tag">无本机 ABI</span>')) +
        '</div>';
    }

    function userCard(p) {
      var inst = installedOf(p.id);
      var loaded = window.__loaded && window.__loaded[normId(p.id)];
      return '<div class="row"><div class="t"><div class="nm">' + esc(p.name || p.id) +
        (inst ? ' <span class="tag">已装</span>' : '') + '</div>' +
        '<div class="ds">' + esc(p.summary || '') + '</div></div>' +
        (inst
          ? '<button class="btn ghost" data-unload="' + esc(inst.pkg) + '">' + (loaded ? '移除会话' : '加载') + '</button>' +
            '<button class="btn ghost" data-un="' + esc(inst.pkg) + '">卸载</button>'
          : '<button class="btn pri" data-pure="' + esc(p.id) + '">安装</button>') +
        '</div>';
    }

    function render() {
      if (!alive) return;
      var h = '';
      h += '<div class="seg ms-seg">' + [
        ['official', '官方'], ['mine', '作者'], ['third', '第三方'], ['installed', '已安装'], ['feedback', '反馈']
      ].map(function (x) {
        return '<b data-cat="' + x[0] + '" class="' + (cat === x[0] ? 'on' : '') + '">' + x[1] + '</b>';
      }).join('') + '</div>';
      h += '<div class="ms-status mono" hidden></div>';
      if (cat === 'mine' || cat === 'official' || cat === 'third' || cat === 'installed') {
        h += '<div class="ms-search"><input class="input" id="msSearch" placeholder="搜索模块 / 说明" value="' + esc(q) + '"></div>';
      }
      var ups = updates();
      if (ups.length) {
        h += '<div class="ms-upd">发现 ' + ups.length + ' 个模块可更新 ' +
          '<button class="btn pri" data-upall>全部更新</button></div>';
        if (!window.__updNotified) {
          window.__updNotified = true;
          setTimeout(function () { if (alive) UI.toast('模块商店：' + ups.length + ' 个模块可更新') }, 300);
        }
      }

      if (cat === 'mine') {
        h += '<div class="st-grp">我的商店 · 预编译模块（用户主动安装）</div>';
        if (RT.mineError) h += '<div class="ms-empty">' + esc(RT.mineError) +
          '<br><button class="btn ghost" data-retrycat>重试</button></div>';
        if (!RT.myStore) h += (RT.mineError ? '' : '<div class="ms-empty">正在读取 ' + esc(MY_STORE) + '</div>');
        else if (!RT.myStore.modules.length) h += '<div class="ms-empty">我的商店还没有模块</div>';
        else h += RT.myStore.modules.filter(hit).map(card).join('');
        h += '<div class="st-note">来源：' + esc(MY_STORE) + ' · 安装后自动加载到当前 Python 会话。</div>';
      } else if (cat === 'official') {
        h += '<div class="st-grp">官方 · 纯 Python（PyPI）</div>';
        h += PURE.filter(function (x) { return hit({ id: x[0], name: x[0], summary: x[1] }); }).map(function (x) { return userCard({ id: x[0], name: x[0], summary: x[1] }); }).join('');
        h += '<div class="st-grp">官方 · Android 预编译（Chaquopy 仓库）</div>';
        h += '<div class="ms-empty">lxml 这类带 C 扩展的包请去「作者商店」安装（Chaquopy 编译版 + libxml2/libxslt companion，' +
          '实测 lxml 6.1.3 可在本机 import 并跑 XPath）；纯 Python 的替代品有 beautifulsoup4 / html5lib。</div>';
      } else if (cat === 'third') {
        h += '<div class="st-grp">第三方商店 · 自定义 modules.json</div>';
        h += RT.thirdStores.map(function (u, i) {
          return '<div class="row"><div class="t"><div class="ds mono lines2">' + esc(u) + '</div></div>' +
            '<button class="btn ghost" data-delstore="' + i + '">删除</button></div>';
        }).join('') || '<div class="ms-empty">还没有第三方商店地址</div>';
        h += '<div class="row tap" data-addstore><div class="t"><div class="nm">＋ 添加第三方商店</div>' +
          '<div class="ds">填一个返回 modules.json 的 https 地址</div></div><div class="arw">›</div></div>';
        h += RT.thirdData.map(function (g) {
          var mods = ((g && g.modules) || []).filter(hit);
          return mods.length ? '<div class="st-grp">' + esc(g.name) + '</div>' + mods.map(card).join('') : '';
        }).join('');
      } else if (cat === 'installed') {
        /* 一个列表、按来源打标签。
           以前拆成「已安装 / 直接安装 / 依赖」三段：那只是"直接装的 vs 被当依赖带的"，
           用户看不懂（连我自己都要想一下），干脆合成一张表，来源与是否依赖都在标签里。 */
        var dep = depSet();
        /* 来源标签：安装时记一笔（官方/作者/第三方），没有记录就看目录来源。
           这样「已安装」里每个包都说得清是"从哪个商店装的"还是"手动 pip 装的"。 */
        function srcRecorded() {
          try { return JSON.parse(localStorage.getItem('sv.modsrc') || '{}') || {}; } catch (e) { return {}; }
        }
        var REC = srcRecorded();
        function srcLabel(p) {
          if (p.registered === false) return '本地目录';
          var k = normId(p.pkg);
          var r = REC[k];
          /* 标签直接写"来源商店"，用户才知道这个包是从哪儿装的 */
          if (r === 'official') return '官方商店';
          if (r === 'mine') return '作者商店';
          if (r === 'third') return '第三方商店';
          if (r) return 'pip 安装';
          var m = modFor(p.pkg);
          if (m && m.id) {
            if (RT.myStore && (RT.myStore.modules || []).some(function (x) { return normId(x.id) === k; })) return '作者商店';
            var third = RT.thirdData || [];
            for (var i = 0; i < third.length; i++) {
              if (((third[i] && third[i].modules) || []).some(function (x) { return normId(x.id) === k; })) return '第三方商店';
            }
          }
          return 'pip 安装';
        }
        /* 分类：新数据看 root 标记（安装时写入），旧数据没有 root 就用 depSet 兜底 */
        function isDepRecord(p) {
          if (p && typeof p.root === 'boolean') return !p.root;
          return !!dep[normId(p.pkg)];
        }
        var direct = RT.installed.filter(function (p) { return !isDepRecord(p); });
        var deps = RT.installed.filter(function (p) { return isDepRecord(p); });
        /* 用户要求：模块与依赖分成两个收纳盒，可收起展开（状态记住） */
        function fold(key, title, list) {
          var open = true;
          try { open = localStorage.getItem('sv.mods.fold.' + key) !== '0'; } catch (e) { }
          var matched = list.filter(hit);
          return '<details class="ms-fold" data-fold="' + key + '"' + (open ? ' open' : '') + '>' +
            '<summary><b>' + title + '</b><em>' + matched.length + ' 个' +
            (matched.length !== list.length ? ' / 共 ' + list.length : '') + '</em></summary>' +
            '<div class="ms-fold-body">' +
            (matched.length ? matched.map(instRow).join('') : '<div class="ms-empty">' + (q ? '没有匹配的模块' : '没有') + '</div>') +
            '</div></details>';
        }
        if (!RT.installed.length) {
          h += '<div class="ms-empty">还没有安装任何第三方模块<br>用上面的搜索安装，或到「官方 / 作者 / 第三方」页挑一个。</div>';
        } else {
          h += fold('direct', '模块 · 你主动装的', direct);
          h += fold('deps', '依赖 · 随模块自动装的', deps);
        }
        function instRow(p) {
          var loaded = window.__loaded && window.__loaded[normId(p.pkg)];
          var m = modFor(p.pkg);
          var up = !!(m && m.version && verCmp(m.version, p.version) > 0);
          var isDep = !!dep[normId(p.pkg)];
          /* 路径太长会折成两三行（截图里 idna 的路径就断在最后一段），
             这里只显示 files/py/site/<目录>，完整路径放 title。 */
          var shortPath = String(p.path || '').replace(/^.*?(\/files\/)/, 'files/');
          /* 标签最多两个：来源 + 一个状态（依赖/会话中/可更新），再多就会挤到第二行 */
          /* 依赖已经在「依赖」收纳盒里，不再重复打标签；只留来源 + 一个状态 */
          var tags = ['<span class="tag tag-src">' + esc(srcLabel(p)) + '</span>'];
          if (!isDep && loaded) tags.push('<span class="tag">会话中</span>');
          else if (!isDep && up) tags.push('<span class="tag">可更新 ' + esc(m.version) + '</span>');
          return '<div class="row ms-mod"><div class="t"><div class="nm">' +
            '<span class="pkg">' + esc(p.pkg) + '</span>' + tags.join('') + '</div>' +
            '<div class="ds mono" title="' + esc(p.path || '') + '">' + esc(p.version || '版本未知') +
            ' · ' + esc(shortPath || '') + '</div></div>' +
            (up ? '<button class="btn pri" data-in="' + esc(m.id) + '">更新</button>' : '') +
            '<button class="btn ghost" data-load="' + esc(p.pkg) + '">' + (loaded ? '移出' : '加载') + '</button>' +
            '<button class="btn ghost" data-un="' + esc(p.pkg) + '">卸载</button></div>';
        }
        /* 注意：这里不要再平铺渲染一遍 RT.installed —— 那会让收纳盒下面多出一整份列表
           （0.3.45 的 bug：两个盒子收起来了，下面还是把 6 个模块全列了一遍）。 */
        h += '<div class="st-note">「安装」把包写入模块目录；站点脚本执行时会自动读取 installed.json 并挂载，重启 App 也会自动恢复。「加载」只用于让当前交互式 Python 会话立即 import。</div>';
        /* 用户困惑：「模块库一个都没装，脚本里的 requests/lxml 怎么跑起来的？」
           这里把 Python 环境摊开说清楚：内置 stdlib / pip 安装 / 模块包三种来源。 */
        h += '<div class="st-grp">Python 环境</div>' +
          '<div class="row tap" data-pip-add><div class="t"><div class="nm">安装 pip 包…</div>' +
          '<div class="ds">输入包名（如 requests、lxml==5.2.1），装到与商店同一个目录</div></div><div class="arw">›</div></div>' +
          '<div class="row tap" data-pyenv><div class="t"><div class="nm">查看 Python 环境</div>' +
          '<div class="ds">版本、sys.path、已装 pip 包、脚本能 import 哪些库</div></div><div class="arw">›</div></div>' +
          '<div class="st-note">这个列表 = <strong>所有第三方模块</strong>（商店安装的 + pip 目录里的），' +
          '都可以在这里卸载；解释器自带的标准库（json/urllib/re/html.parser…）<strong>不在</strong>这里，' +
          '它们随 APK 内置、任何脚本直接 import。<br>' +
          '装包：用上面的商店搜索安装，或在终端 → Python REPL 里 ' +
          '<span class="mono">import pipinst; pipinst.install("requests")</span>（装完回这个页面刷新即可看到）。</div>';
      } else {
        h += '<div class="st-grp">反馈 · 需要什么模块？</div>' +
          '<div class="ms-form"><input class="input" id="fbModel" placeholder="模块名，如 lxml / numpy / pandas">' +
          '<input class="input" id="fbContact" placeholder="联系方式（可选）">' +
          '<textarea class="input" id="fbReason" rows="4" placeholder="用途 / 版本要求 / 设备"></textarea>' +
          '<button class="btn pri" id="fbSend">提交反馈</button></div>' +
          '<div class="st-note">反馈会写入云端 <span class="mono">/api/feedback</span>，用于后续预编译排期。</div>';
      }
      body.innerHTML = h;
      statusEl = $('.ms-status', body);
      if (RT.status) status(RT.status);
      bind();
    }

    function unloadPkg(pkg) {
      var k = normId(pkg);
      var r = call('pipUnload', [k]);
      if (r && r.ok) {
        if (window.__loaded) delete window.__loaded[k];
        return true;
      }
      return false;
    }

    /* Py.eval 返回 { ok, repr }。这里只取「单行字符串」结果再用分隔符拆开：
       绝不让它返回列表/字典 —— repr 里带引号时 JSON 解析必挂（0.3.42 就崩在这里，
       用户看到的是「读取失败：解析 Python 输出失败」）。 */
    function pyStr(expr) {
      return Py.eval(expr).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.err) || 'Python 调用失败');
        var s = String(r.repr == null ? '' : r.repr);
        if (s.length >= 2) {
          var q = s.charAt(0);
          if ((q === "'" || q === '"') && s.charAt(s.length - 1) === q) {
            s = s.slice(1, -1);
            s = s.replace(/\\\\/g, '\u0001')
              .replace(new RegExp('\\\\' + q, 'g'), q)
              .replace(/\u0001/g, '\\');
          }
        }
        return s;
      });
    }
    function pyList(expr) {
      return pyStr(expr).then(function (s) { return s ? s.split('|') : []; })
        .catch(function () { return []; });
    }

    /* 「脚本里的第三方模块怎么跑起来的」——把 Python 环境摊开 */
    function openPyEnv() {
      if (!window.Py || !Py.available()) { UI.toast('Python 运行时不可用（lean 包不含 Python）'); return; }
      UI.toast('正在读取 Python 环境…');
      var mods = ['requests', 'lxml', 'bs4', 'pyquery', 'urllib3', 'certifi'];
      pyStr("__import__('sys').version.split()[0]").then(function (ver) {
        return pyStr("__import__('pipinst').pkg_dir()").catch(function () { return ''; })
          .then(function (pkgdir) {
            return Promise.all([
              pyList("__import__('sys').path") ,
              pyList("'|'.join(sorted(__import__('os').listdir(__import__('pipinst').pkg_dir())))"),
              Promise.all(mods.map(function (m) {
                return pyStr("getattr(__import__('" + m + "'), '__version__', 'installed')")
                  .then(function (v) { return m + ' ' + v; }, function () { return null; });
              })),
            ]).then(function (res) {
              var paths = (res[0] || []).filter(Boolean);
              var pkgs = (res[1] || []).filter(Boolean);
              var probe = res[2] || [];
              var ok = probe.filter(Boolean);
              var miss = mods.filter(function (m, i) { return !probe[i]; });
              var dump = 'Python ' + ver + '\npkgdir ' + pkgdir +
                '\n已装: ' + (pkgs.join(', ') || '无') +
                '\n可 import: ' + (ok.join(', ') || '无') +
                '\n缺失: ' + (miss.join(', ') || '无') +
                '\nsys.path:\n' + paths.join('\n');
              var h = '<div class="d1-pad"><div class="d1-sheet-h">Python 环境</div>' +
                '<div class="st-grp">运行时</div>' +
                '<div class="st-note mono">Python ' + esc(ver) + '：APK 内置 CPython，标准库直接 import</div>' +
                '<div class="st-grp">第三方包目录</div>' +
                '<div class="st-note mono">' + esc(pkgdir || '（未初始化）') + '</div>' +
                (pkgs.length
                  ? '<div class="st-note mono">' + pkgs.map(esc).join('<br>') + '</div>'
                  : '<div class="ms-empty">还没有装任何第三方包</div>') +
                '<div class="st-grp">脚本能 import 的库</div>' +
                (ok.length ? '<div class="st-note mono">✓ ' + ok.map(esc).join('<br>✓ ') + '</div>' : '<div class="ms-empty">都没有</div>') +
                (miss.length ? '<div class="st-note">✗ 缺失：' + miss.map(esc).join('、') + '</div>' : '') +
                '<div class="st-grp">sys.path</div>' +
                '<div class="st-note mono">' + (paths.length ? paths.map(esc).join('<br>') : '（空）') + '</div>' +
                '<div class="st-note">lxml 这类带 C 扩展的包在当前 Python 3.14 / Android arm64 上没有预编译轮子，' +
                '装不上属于正常；脚本请用 requests + 标准库解析（example.com 脚本已改成两者独立）。</div>' +
                '<div class="st-btnwrap"><button class="btn ghost" id="pyenvCopy">复制诊断</button></div>' +
                '<pre class="mono" id="pyenvDump" style="display:none;white-space:pre-wrap">' + esc(dump) + '</pre></div>';
              UI.sheet(h, {
                onOpen: function (pb) {
                  var cp = pb.querySelector('#pyenvCopy');
                  if (cp) cp.onclick = function () { UI.copyText(pb.querySelector('#pyenvDump').textContent, '已复制 Python 环境诊断'); };
                }
              });
            });
          });
      }).catch(function (e) {
        UI.toast('读取失败：' + ((e && e.message) || e));
      });
    }

    function bind() {
      /* 收纳盒的开合状态写回 localStorage（之前只读不写，文案说"会记住"其实没记住） */
      Array.prototype.forEach.call(body.querySelectorAll('.ms-fold'), function (d) {
        var key = d.getAttribute('data-fold');
        if (!key || d.__foldBound) return;
        d.__foldBound = true;
        d.addEventListener('toggle', function () {
          try { localStorage.setItem('sv.mods.fold.' + key, d.open ? '1' : '0'); } catch (e) { }
        });
      });
      /* Python 环境面板：把「脚本为什么能 import 到东西」摊开 */
      var pyenv = body.querySelector('[data-pyenv]');
      if (pyenv) pyenv.onclick = function () { openPyEnv(); };
      var pipAdd = body.querySelector('[data-pip-add]');
      if (pipAdd) pipAdd.onclick = function () {
        /* 用带输入框的 ask（不是 dialog：dialog 不支持输入） */
        var ask = (window.KitOverlay && KitOverlay.ask) || (window.UI && UI.ask);
        var onOk = function (v) {
          var spec = String(v || '').trim();
          if (!spec) { UI.toast('包名不能为空'); return; }
          pipCall(spec, { deps: true, src: 'pip' }, [spec.split('==')[0].split('[')[0]]);
          UI.toast('已加入安装队列：' + spec);
          RT.status = '准备安装 ' + spec + '…';
        };
        if (ask) {
          ask({
            title: '安装 pip 包',
            value: 'requests',
            placeholder: '包名 或 包名==版本',
            hint: '纯 Python 包直接装；带 C 扩展的包需要 Chaquopy 有对应轮子。装完会出现在上面的列表里。',
            onOk: onOk
          });
        } else {
          UI.dialog({
            title: '安装 pip 包',
            msg: '在终端 → Python REPL 里执行：import pipinst; pipinst.install("包名")',
            okText: '知道了'
          });
        }
      };
      var search = $('#msSearch', body);
      if (search) {
        search.oninput = function () {
          q = search.value;
          var pos = search.selectionStart;
          clearTimeout(searchTimer);
          searchTimer = setTimeout(function () {
            if (!alive) return;
            render();
            var s2 = $('#msSearch', body);
            if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) { } }
          }, 120);
        };
      }
      $$('[data-cat]', body).forEach(function (b) {
        b.onclick = function () { cat = b.dataset.cat; render(); };
      });
      var retry = $('[data-retrycat]', body);
      if (retry) retry.onclick = function () {
        RT.myStore = null; RT.mineError = ''; render();
        loadMine();
      };
      $$('[data-in]', body).forEach(function (b) {
        b.onclick = function () {
          var mod = findMod(b.dataset.in);
          if (mod) installMod(mod);
        };
      });
      var upall = $('[data-upall]', body);
      if (upall) upall.onclick = function () {
        var list = updates();
        if (!list.length) return;
        UI.dialog({
          title: '更新 ' + list.length + ' 个模块？',
          msg: list.map(function (u) {
            var m = u.mod || {};
            return '· ' + (m.name || m.id) + (u.version ? ' → ' + u.version : '') +
              ((m.deps || []).length ? '（含 ' + m.deps.length + ' 个依赖）' : '');
          }).join('\n') + '\n\n按顺序排队安装，全部完成后可重新加载。',
          okText: '全部更新',
          onOk: function () {
            toast('开始排队更新 ' + list.length + ' 个模块');
            list.forEach(function (u) { installMod(u.mod, { silent: true }); });
          }
        });
      };
      $$('[data-pure]', body).forEach(function (b) {
        b.onclick = function () {
          var pkg = b.dataset.pure;
          pipCall(pkg, { deps: true }, [normId(pkg)]);
        };
      });
      $$('[data-un]', body).forEach(function (b) {
        b.onclick = function () {
          if (RT.busy) { toast('安装任务进行中，稍后再卸载'); return; }
          var pkg = b.dataset.un;
          var k = normId(pkg);
          var rec = instOf(pkg) || {};
          var needers = (rec.requiredBy || []).filter(Boolean);
          var done = function () {
            /* 先移出会话，再删目录，避免 sys.path 指向已删除的包 */
            if (window.__loaded && window.__loaded[k]) unloadPkg(pkg);
            var r = call('pipRemove', [pkg]);
            if (r && r.ok) {
              var extra = (r.cascaded && r.cascaded.length) ? '；一并移除无人使用的依赖：' + r.cascaded.join('、') : '';
              toast('已卸载 ' + pkg + extra);
              loadInstalled();
            } else toast('卸载失败：' + ((r && r.err) || ''));
          };
          /* 危险操作：一律二次确认（依赖 / 普通模块都拦一次） */
          UI.dialog({
            title: (needers.length ? '卸载依赖 ' : '卸载 ') + pkg + '？',
            msg: needers.length
              ? ('这些模块需要它：' + needers.join('、') + '\n卸载后它们可能无法运行。')
              : '会删除这个包的目录与登记信息，之后需要重新安装。',
            okText: needers.length ? '仍然卸载' : '卸载', cancelText: '取消', danger: true,
            onOk: done
          });
        };
      });
      $$('[data-load]', body).forEach(function (b) {
        b.onclick = function () {
          if (RT.busy) { toast('安装任务进行中，稍后再操作'); return; }
          var pkg = b.dataset.load;
          var k = normId(pkg);
          window.__loaded = window.__loaded || {};
          var on = !!window.__loaded[k];
          var r = call(on ? 'pipUnload' : 'pipLoad', [k]);
          if (r && r.ok) {
            if (on) delete window.__loaded[k]; else window.__loaded[k] = true;
            toast(on ? '已从会话移除' : '已加载到当前会话');
            render();
          } else toast('操作失败：' + ((r && r.err) || ''));
        };
      });
      var add = $('[data-addstore]', body);
      if (add) add.onclick = function () {
        promptSheet('添加第三方商店', 'https://example.com/modules.json', function (u) {
          if (!/^https?:\/\//.test(u)) { toast('需要 http(s) 地址'); return }
          if (RT.thirdStores.indexOf(u) >= 0) { toast('这个地址已经添加过'); return }
          RT.thirdStores.push(u);
          saveStores(RT.thirdStores);
          loadThird();
        });
      };
      $$('[data-delstore]', body).forEach(function (b) {
        b.onclick = function () {
          RT.thirdStores.splice(Number(b.dataset.delstore), 1);
          saveStores(RT.thirdStores);
          loadThird();
        };
      });
      var send = $('#fbSend', body);
      if (send) send.onclick = function () {
        var model = String(($('#fbModel', body) || {}).value || '').trim();
        var reason = String(($('#fbReason', body) || {}).value || '').trim();
        var contact = String(($('#fbContact', body) || {}).value || '').trim();
        if (!model) { toast('填一下模块名'); return }
        var u = FEEDBACK + '?module=' + encodeURIComponent(model) +
          '&reason=' + encodeURIComponent(reason) + '&contact=' + encodeURIComponent(contact);
        send.disabled = true;
        Net.get(u).then(function () {
          if (!alive) return;
          send.disabled = false;
          toast('反馈已提交');
          $('#fbModel', body).value = '';
          $('#fbReason', body).value = '';
        }, function (e) {
          if (!alive) return;
          send.disabled = false;
          toast('提交失败：' + msgOf(e));
        });
      };
    }

    function loadMine() {
      if (RT.mineLoading) return RT.minePromise || Promise.resolve();
      RT.mineLoading = true;
      RT.minePromise = withTimeout(fetchJson(MY_STORE), 12000).then(function (d) {
        d.base = d.base || MY_STORE.replace(/modules\.json$/, '');
        RT.myStore = normalizeCatalog(d);
        RT.mineError = '';
        cacheCatalog(d);
      }, function (e) {
        var c = cachedCatalog();
        if (c) {
          c.base = c.base || MY_STORE.replace(/modules\.json$/, '');
          RT.myStore = normalizeCatalog(c);
          RT.mineError = '实时目录读取失败，显示缓存：' + msgOf(e);
        } else {
          RT.myStore = { modules: [] };
          RT.mineError = '目录读取失败：' + msgOf(e);
        }
      }).then(function () {
        RT.mineLoading = false;
        RT.minePromise = null;
        notify();
      });
      return RT.minePromise;
    }

    function loadThird() {
      RT.thirdStores = stores();
      var list = RT.thirdStores.slice();
      var seq = (RT.thirdSeq = (RT.thirdSeq || 0) + 1);
      return Promise.all(list.map(function (u) {
        return fetchJson(u).then(function (d) {
          d.base = d.base || u.replace(/modules\.json$/, '');
          normalizeCatalog(d);
          return { name: u, modules: d.modules };
        }, function () { return { name: u, modules: [] }; });
      })).then(function (out) {
        if (seq !== RT.thirdSeq) return;   /* 后发请求优先，旧响应不覆盖新列表 */
        RT.thirdData = out;
        notify();
      });
    }

    function dispose() {
      if (!alive) return;
      alive = false;
      RT.listeners = RT.listeners.filter(function (fn) { return fn !== sync; });
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
      try { HUB.releaseStale(); } catch (e) { }
    }
    function sync() {
      /* 页面被压栈隐藏时 root 会离开文档但 DOM 仍被页面栈复用：继续更新；
         被 App.refresh/替换后旧 root 既不在文档也不在页面栈：停止重绘 */
      if (!alive) return;
      if (root.isConnected === false && !rootStillRetained(root)) return;
      render();
    }
    sync.__root = root;
    /* App.refresh 会直接重跑页面函数而不触发旧实例 dispose：
       先移除同一 root 的旧监听，以及已既不在文档、也不在页面栈的旧页面监听，防止累积 */
    RT.listeners = RT.listeners.filter(function (fn) {
      if (fn === sync) return false;
      var r = fn.__root;
      if (!r || r === root) return false;
      if (r.isConnected === false && !rootStillRetained(r)) return false;
      return true;
    });
    RT.listeners.push(sync);
    try { HUB.releaseStale(); } catch (e) { }
    if (window.Kernel && typeof Kernel.cleanup === 'function') {
      try { Kernel.cleanup(dispose); } catch (e) { if (st) st.cleanup = dispose; }
    } else if (st) {
      st.cleanup = dispose;
    }

    render();
    loadInstalled();
    loadMine();
    loadThird();
    return Promise.resolve();
  };
})();
