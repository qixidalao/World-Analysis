/* plugins.js — 1.8.0 Pack Registry（生命周期加固版）
 *
 * 目标：核心不写死语言/组件/主题；pack 用 manifest 声明贡献点。
 *
 * 生命周期约定（本版重点）：
 *   - activate 前先 deactivate：重复激活不会重复注册（语法/组件/主题/页面/模板）
 *   - 激活抛错时回滚该包已注册的贡献，失败只影响该包，不拖垮 Packs.init()
 *   - 停用/卸载统一走 purge()：语法、组件、主题、页面、布局、解析模板全部释放
 *   - 命名冲突（重复 ID / 页面 key / 组件名 / 主题名 / 语法扩展名）先到先得，
 *     冲突跳过并记录到 warnings，不静默覆盖别人
 *   - 页面卸载时执行 dispose/onDispose/unmount，并兼容 Kernel.cleanup
 *
 * 安全说明：JS pack 仍运行在 WebView 同一上下文，权限是声明式的，
 * 不是强沙箱；只安装可信来源的包。
 */
(function () {
  'use strict';

  var CORE = (window.App && App.info && App.info.version) || '1.9.3';
  var KEY = 'packs';
  /* 保留命名空间：第三方包不得冒用核心/运行时前缀，也不得与内置包同 ID */
  var RESERVED_ID = /^(core|system|rouparser|app)(\.|$)/;
  var THEME_VARS = ['accent', 'bg', 'bg2', 'bg3', 'txt', 'txt2', 'txt3', 'line', 'surface', 'surface2'];

  var builtin = [];
  var active = {};
  var langs = {};
  var templates = [];
  var themes = {};
  var pages = {};
  var layouts = {};
  var owned = { syntax: {}, components: {}, themes: {}, pages: {}, layouts: {} };
  var warnings = {};
  var errors = {};
  var overridden = {};       // ext -> {id, profile}：自定义语法覆盖扩展包语法时的备份
  var initialized = false;

  function errMsg(e) { return (e && e.message) || String(e == null ? '' : e) || '未知错误'; }

  function store() {
    try {
      var v = DB._get(KEY, {});
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      return v;
    } catch (e) { return {}; }
  }
  function save(v) {
    try {
      DB._set(KEY, v);
      /* 扩展开关/安装影响主页与设置页的计数：统一走数据变更入口 */
      try { if (window.App && App.dataChanged) App.dataChanged('settings'); } catch (e) { }
      return true;
    } catch (e) { return false; }
  }

  function parseVer(v) {
    var m = String(v == null ? '' : v).match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function cmpVer(a, b) {
    a = a || [0, 0, 0]; b = b || [0, 0, 0];
    for (var i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] - b[i]; }
    return 0;
  }
  function semverOk(range) {
    if (!range) return true;
    var cur = parseVer(CORE) || [0, 0, 0];
    var groups = String(range).split('||');
    for (var g = 0; g < groups.length; g++) {
      var terms = groups[g].trim().split(/[\s,]+/).filter(Boolean);
      if (!terms.length) continue;
      var all = true;
      for (var i = 0; i < terms.length && all; i++) all = semverTerm(cur, terms[i]);
      if (all) return true;
    }
    return false;
  }
  function semverTerm(cur, expr) {
    var m = String(expr || '').match(/^(>=|<=|>|<|=|\^|~)?\s*v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/);
    if (!m) return true; // 旧 manifest / 非标准写法不误杀
    function num(x) { return (x == null || /^[xX*]$/.test(x)) ? null : parseInt(x, 10); }
    var op = m[1] || '';
    var a = num(m[2]), b = num(m[3]), c = num(m[4]);
    if (a == null) return true;
    var lo = [a, b == null ? 0 : b, c == null ? 0 : c];
    function atLeast(x) { return cmpVer(cur, x) >= 0; }
    function below(x) { return cmpVer(cur, x) < 0; }
    if (op === '>=') return atLeast(lo);
    if (op === '>') return cmpVer(cur, lo) > 0;
    if (op === '<=') return cmpVer(cur, lo) <= 0;
    if (op === '<') return below(lo);
    if (op === '=') return cmpVer(cur, lo) === 0;
    if (op === '^') {
      var hi;
      if (a > 0) hi = [a + 1, 0, 0];
      else if (b != null && b > 0) hi = [0, b + 1, 0];
      else hi = [0, 0, (c == null ? 0 : c) + 1];
      return atLeast(lo) && below(hi);
    }
    if (op === '~') {
      var hi2 = (b == null) ? [a + 1, 0, 0] : [a, b + 1, 0];
      return atLeast(lo) && below(hi2);
    }
    // 无操作符：完整版本精确匹配；带 x/* 缺省段按范围
    if (b == null) return atLeast(lo) && below([a + 1, 0, 0]);
    if (c == null) return atLeast(lo) && below([a, b + 1, 0]);
    return cmpVer(cur, lo) === 0;
  }

  function validate(m) {
    if (!m || typeof m !== 'object') return 'manifest 为空';
    if (!/^[a-z][a-z0-9_.-]{2,63}$/.test(String(m.id || ''))) return 'id 不合法';
    if (!m.version) return '缺少 version';
    if (!m.engines || !m.engines.jiexi) return '缺少 engines.jiexi';
    if (!semverOk(m.engines.jiexi)) return '不兼容当前版本 ' + CORE;
    if (!m.contributes || typeof m.contributes !== 'object' || Array.isArray(m.contributes)) return '缺少 contributes';
    return '';
  }

  /* 冲突记录：不覆盖、不抛错，跳过并留痕（settings-packs / audit 可展示） */
  function note(id, msg) {
    if (!msg) return;
    var list = warnings[id] || (warnings[id] = []);
    if (list.indexOf(msg) < 0) list.push(msg);
    try { Log.info('[pack ' + id + '] ' + msg); } catch (e) { }
  }

  function claim(id, kind, key) {
    var k = String(key == null ? '' : key).trim();
    if (!k) return false;
    var map = owned[kind];
    var cur = map[k];
    if (cur && cur !== id) {
      note(id, kind + ' 命名冲突：' + k + ' 已由 ' + cur + ' 占用，已跳过');
      return false;
    }
    map[k] = id;
    return true;
  }

  function guarded(fn) {
    if (typeof fn !== 'function') return fn;
    return function () {
      var self = this, args = arguments;
      if (window.UI && UI.withRestrictedNative) {
        return UI.withRestrictedNative(function () { return fn.apply(self, args); });
      }
      return fn.apply(self, args);
    };
  }

  /* ---------------- 扩展页面：错误隔离 + 卸载清理 ---------------- */
  function makePackPage(id, def) {
    return function (root, params, st) {
      var disposed = false;
      function dispose() {
        if (disposed) return;
        disposed = true;
        var fn = def && (def.dispose || def.onDispose || def.unmount);
        if (typeof fn === 'function') {
          try { fn(root, params || {}); } catch (e) {
            try { Log.err('扩展页面清理失败 ' + id + '：' + errMsg(e)); } catch (x) { }
          }
        }
      }
      /* Kernel.mount 期间注册的清理函数会在返回/切页时执行；无 Kernel 时退回 st.cleanup */
      if (window.Kernel && typeof Kernel.cleanup === 'function') {
        try { Kernel.cleanup(dispose); } catch (e) { if (st) st.cleanup = dispose; }
      } else if (st) {
        st.cleanup = dispose;
      }

      root.innerHTML = '';
      var body = document.createElement('div');
      body.className = 'page';
      function fail(e) {
        try { Log.err('扩展页面渲染失败 ' + id + '：' + errMsg(e)); } catch (x) { }
        try {
          body.innerHTML = (window.UI && UI.stateHTML)
            ? UI.stateHTML('error', { msg: '扩展页面渲染失败：' + errMsg(e) })
            : '<div class="st-note">扩展页面渲染失败</div>';
        } catch (x) { body.textContent = '扩展页面渲染失败'; }
      }
      try {
        if (def && def.title && window.UI && UI.topbar) root.appendChild(UI.topbar({ title: def.title }));
        root.appendChild(body);
      } catch (e) { fail(e); return Promise.resolve(); }

      try {
        if (!def || typeof def.render !== 'function') throw new Error('页面缺少 render 函数');
        var ret = guarded(def.render)(body, params || {}, st);
        if (ret && typeof ret.then === 'function') {
          return ret.then(function () {
            try { if (window.UI && UI.externalLinks) UI.externalLinks(body); } catch (e) { }
          }, fail);
        }
        try { if (window.UI && UI.externalLinks) UI.externalLinks(body); } catch (e) { }
        return Promise.resolve();
      } catch (e) {
        fail(e);
        return Promise.resolve();
      }
    };
  }

  /* ---------------- 贡献点 API（每次激活创建新实例，按包记录归属） ---------------- */
  function apiFor(id) {
    return {
      version: CORE,
      addSyntax: function (name, profile) {
        var n = String(name || '').toLowerCase().trim();
        if (!n) return false;
        if (langs[n] && langs[n].pack && langs[n].pack !== id) {
          note(id, '语法 ' + n + ' 已被 ' + (langs[n].pack === 'custom' ? '用户自定义语法' : ('扩展包 ' + langs[n].pack)) + ' 占用，已跳过');
          return false;
        }
        if (!claim(id, 'syntax', n)) return false;
        langs[n] = { pack: id, profile: profile || {} };
        try {
          if (window.CodeEditor && CodeEditor.registerLanguage) CodeEditor.registerLanguage(n, profile || {});
        } catch (e) { note(id, '注册语法 ' + n + ' 失败：' + errMsg(e)); }
        return true;
      },
      addComponent: function (type, fn) {
        var t = String(type || '').trim();
        if (!t || typeof fn !== 'function') return false;
        if (owned.components[t] && owned.components[t] !== id) {
          note(id, '组件 命名冲突：' + t + ' 已由 ' + owned.components[t] + ' 占用，已跳过');
          return false;
        }
        if (window.UI && UI.components && UI.components[t] && owned.components[t] !== id) {
          note(id, '组件 ' + t + ' 已被其他注册方占用，已跳过');
          return false;
        }
        if (!claim(id, 'components', t)) return false;
        try {
          if (window.UI && UI.registerComponent) UI.registerComponent(t, guarded(fn));
        } catch (e) {
          delete owned.components[t];
          note(id, '注册组件 ' + t + ' 失败：' + errMsg(e));
          return false;
        }
        return true;
      },
      addParserTemplate: function (t) {
        if (!t || typeof t !== 'object' || !t.rule) return false;
        var name = String(t.name || '模板');
        /* 重复激活时同名模板去重，避免模板列表无限增长 */
        for (var i = 0; i < templates.length; i++) {
          if (templates[i].pack === id && templates[i].name === name) return true;
        }
        templates.push({ pack: id, name: name, desc: t.desc || '', rule: t.rule });
        return true;
      },
      addTheme: function (name, tokens) {
        var n = String(name || '').toLowerCase().trim();
        if (!n || !tokens || typeof tokens !== 'object') return false;
        if (themes[n] && themes[n].pack !== id) {
          note(id, '主题 命名冲突：' + n + ' 已由 ' + themes[n].pack + ' 占用，已跳过');
          return false;
        }
        if (!claim(id, 'themes', n)) return false;
        themes[n] = { pack: id, tokens: tokens };
        return true;
      },
      addPage: function (name, def) {
        if (!window.App || !App.pages) return false;
        var n = String(name || '').toLowerCase().replace(/[^a-z0-9_]/g, '_');
        if (!n) return false;
        var key = 'pack_' + id.replace(/[^a-z0-9_]/g, '_') + '_' + n;
        if (pages[n] && pages[n].id !== id) {
          note(id, '页面名 ' + n + ' 已由 ' + pages[n].id + ' 占用，已跳过');
          return false;
        }
        if (owned.pages[key] && owned.pages[key].id !== id) {
          note(id, '页面 key 冲突：' + key + '，已跳过');
          return false;
        }
        if (App.pages[key] && !(owned.pages[key] && owned.pages[key].id === id)) {
          note(id, '页面 key 冲突：' + key + ' 已被 App.pages 占用，已跳过');
          return false;
        }
        /* Kernel 页面表没有卸载接口：已注册为内核页面的 key 不允许被扩展包覆盖 */
        if (window.Kernel && typeof Kernel.page === 'function' && Kernel.page(key) && !(owned.pages[key] && owned.pages[key].id === id)) {
          note(id, '页面 key 与内核页面冲突：' + key + '，已跳过');
          return false;
        }
        pages[n] = { id: id, key: key, title: (def && def.title) || name };
        owned.pages[key] = { id: id, name: n };
        App.pages[key] = makePackPage(id, def);
        return key;
      },
      addLayout: function (name, def) {
        var n = String(name || '').toLowerCase().trim();
        if (!n || !def || typeof def.render !== 'function') return false;
        if (layouts[n] && layouts[n].pack !== id) {
          note(id, '布局 命名冲突：' + n + ' 已由 ' + layouts[n].pack + ' 占用，已跳过');
          return false;
        }
        if (!claim(id, 'layouts', n)) return false;
        layouts[n] = { pack: id, name: n, render: guarded(def.render), title: def.title || name };
        return true;
      },
      log: function (msg) { try { Log.info('[pack ' + id + '] ' + msg); } catch (e) { } }
    };
  }

  /* ---------------- 激活 / 停用 ---------------- */
  function activateRecord(id, rec, isBuiltin) {
    /* 幂等：先释放该包上一次注册的贡献，重复激活不产生重复项 */
    purge(id);
    active[id] = false;
    warnings[id] = [];
    errors[id] = '';
    try {
      var v = validate(rec && rec.manifest);
      if (v) throw new Error(v);
      var code = rec && rec.code;
      if (typeof code !== 'function' && typeof code !== 'string') throw new Error('code 必须是字符串或函数');
      var run = function () {
        if (typeof code === 'function') code(apiFor(id));
        else if (code.trim()) {
          var fn = new Function('api', '"use strict";\n' + code);
          fn(apiFor(id));
        }
      };
      if (window.UI && UI.withRestrictedNative) UI.withRestrictedNative(run); else run();
      active[id] = true;
      /* 升级/重载后若该包主题仍被选中，重新套用 */
      try {
        var want = DB.cfg().themePack;
        if (want && themes[want] && themes[want].pack === id) applyTheme(want);
      } catch (e) { }
      return true;
    } catch (e) {
      var msg = errMsg(e);
      errors[id] = msg;
      active[id] = false;
      try { Log.err('扩展包激活失败 ' + id + '：' + msg); } catch (x) { }
      /* 回滚半注册贡献，避免失败包留下语法/组件/页面残片 */
      try { purge(id); } catch (x) { }
      return false;
    }
  }

  function deactivate(id) {
    purge(id);
    active[id] = false;
  }

  /* ---------------- 释放该包的全部贡献 ---------------- */
  function purge(id) {
    if (!id) return;

    Object.keys(owned.syntax).forEach(function (n) {
      if (owned.syntax[n] !== id) return;
      delete owned.syntax[n];
      var cur = langs[n];
      if (cur && cur.pack === id) {
        delete langs[n];
        try { if (window.CodeEditor && CodeEditor.unregisterLanguage) CodeEditor.unregisterLanguage(n); } catch (e) { }
      }
      /* 扩展语法被自定义语法覆盖时保留自定义覆盖，只是放弃恢复点 */
      if (overridden[n] && overridden[n].id === id) delete overridden[n];
    });

    Object.keys(owned.components).forEach(function (t) {
      if (owned.components[t] !== id) return;
      try { if (window.UI && UI.components) delete UI.components[t]; } catch (e) { }
      delete owned.components[t];
    });

    Object.keys(owned.layouts).forEach(function (n) {
      if (owned.layouts[n] !== id) return;
      delete layouts[n];
      delete owned.layouts[n];
    });

    Object.keys(owned.themes).forEach(function (n) {
      if (owned.themes[n] !== id) return;
      delete themes[n];
      delete owned.themes[n];
    });

    templates = templates.filter(function (t) { return t.pack !== id; });

    var st = window.App && App.stacks && App.stacks[App.tab];
    var top = (st && st.length) ? st[st.length - 1] : null;
    var topName = top ? (top.name || '') : '';
    var closedOpenPage = false;

    Object.keys(owned.pages).forEach(function (key) {
      var meta = owned.pages[key];
      if (!meta || meta.id !== id) return;
      if (topName && topName === key) closedOpenPage = true;
      try { if (window.App && App.pages) delete App.pages[key]; } catch (e) { }
      if (pages[meta.name] && pages[meta.name].id === id) delete pages[meta.name];
      delete owned.pages[key];
    });

    /* 当前正停留在这类扩展页面上：先跑页面清理，再退回 Tab 根，避免留下死页面 */
    if (closedOpenPage) {
      try { if (window.Kernel && top) Kernel.runCleanup(top); } catch (e) { }
      try { if (window.App && App.home) App.home(); } catch (e) { }
    }
  }

  /* 当前选中主题若来自扩展包：存在则重新套用（升级/重载后保持用户选择），
     不存在则回落到默认主题 */
  function reconcileTheme() {
    var applied = '';
    try { applied = DB.cfg().themePack || ''; } catch (e) { return; }
    if (!applied) return;
    if (themes[applied]) applyTheme(applied);
    else resetAppliedTheme();
  }

  function resetAppliedTheme() {
    try { DB.setCfg({ themePack: '' }); } catch (e) { }
    THEME_VARS.forEach(function (k) {
      try { document.documentElement.style.removeProperty('--' + k); } catch (e) { }
    });
    try { if (window.UI && UI.applyTheme) UI.applyTheme(); } catch (e) { }
  }

  function applyTheme(name) {
    var t = themes[name];
    if (!t || !t.tokens) return false;
    /* 先落配置（会触发 UI.applyTheme），再写 CSS 变量，避免扩展主题被默认强调色覆盖 */
    try { DB.setCfg({ themePack: name }); } catch (e) { }
    THEME_VARS.forEach(function (k) {
      if (t.tokens[k] != null) {
        try { document.documentElement.style.setProperty('--' + k, String(t.tokens[k])); } catch (e) { }
      }
    });
    return true;
  }

  /* ---------------- 内置包 ---------------- */
  function builtinDefs() {
    return [
      {
        manifest: {
          id: 'core.lang.markdown', name: 'Markdown 语法', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { syntax: ['md'] }
        },
        code: function (api) {
          api.addSyntax('md', {
            lineComment: '', blockComment: ['<!--', '-->'],
            quotes: ['"', "'"], keywords: []
          });
        }
      },
      {
        manifest: {
          id: 'core.lang.html', name: 'HTML 语法', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { syntax: ['html'] }
        },
        code: function (api) {
          api.addSyntax('html', {
            lineComment: '', blockComment: ['<!--', '-->'],
            quotes: ['"', "'"],
            keywords: ['html', 'head', 'body', 'div', 'span', 'a', 'img', 'script', 'style', 'link', 'meta', 'class', 'id']
          });
        }
      },
      {
        manifest: {
          id: 'core.lang.css', name: 'CSS 语法', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { syntax: ['css'] }
        },
        code: function (api) {
          api.addSyntax('css', {
            lineComment: '', blockComment: ['/*', '*/'],
            quotes: ['"', "'"],
            keywords: ['color', 'background', 'display', 'position', 'margin', 'padding', 'border', 'font', 'flex', 'grid', 'width', 'height']
          });
        }
      },
      {
        manifest: {
          id: 'core.ui.card', name: '卡片组件', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { components: ['pack-card'] }
        },
        code: function (api) {
          api.addComponent('pack-card', function (b) {
            var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] }) };
            var pic = b.pic || b.url || '';
            return '<div class="cb-pack-card">' + (pic ? '<img src="' + e(pic) + '" alt="">' : '') +
              '<div class="t"><div class="n">' + e(b.title || '') + '</div>' +
              '<div class="d">' + e(b.text || '') + '</div></div></div>';
          });
        }
      },
      {
        manifest: {
          id: 'core.theme.ocean', name: '海洋主题', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { themes: ['ocean'] }
        },
        code: function (api) {
          api.addTheme('ocean', { accent: '#3BA7FF', bg: '#08111E', bg2: '#111D30', bg3: '#182842', line: '#22344F', txt: '#EAF4FF', txt2: '#9CB4D0' });
        }
      },
      {
        manifest: {
          id: 'core.page.demo', name: '扩展示例页', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { pages: ['demo'] }
        },
        code: function (api) {
          api.addPage('demo', {
            title: '扩展示例页',
            render: function (body) {
              body.innerHTML = '<div class="st-note">这个页面不是内置页面，而是扩展包 <b>core.page.demo</b> 通过 <span class="mono">api.addPage()</span> 注册的。</div>' +
                '<div class="st-grp">它做了什么</div><div class="rows"><div class="row"><div class="t"><div class="nm">manifest.contributes.pages</div><div class="ds">声明页面名 demo</div></div></div>' +
                '<div class="row"><div class="t"><div class="nm">code: api.addPage(\'demo\', {render})</div><div class="ds">注册页面并指定标题/渲染函数</div></div></div></div>' +
                '<div class="st-note">你可以在 设置 → 扩展包 → 扩展包文档与示例 看到最小可用 JSON；页面代码与 App 同上下文，只安装可信来源。</div>';
            }
          });
        }
      },
      {
        manifest: {
          id: 'core.parser.basic', name: '基础规则模板', version: '1.0.0',
          engines: { jiexi: '>=0.1.0' }, permissions: [],
          contributes: { parsers: ['basic-list'] }
        },
        code: function (api) {
          api.addParserTemplate({
            name: '基础列表', desc: 'li + h3 + a + img',
            rule: { list: { item: 'li', title: 'h3', url: 'a', pic: 'img' } }
          });
          api.addParserTemplate({
            name: '文章列表', desc: 'article + h2 + a + img',
            rule: { list: { item: 'article', title: 'h2', url: 'a', pic: 'img' } }
          });
        }
      }
    ];
  }

  function installed() { return store(); }

  function list() {
    var out = [];
    builtin.forEach(function (b) {
      var id = b.manifest.id;
      out.push({
        id: id, manifest: b.manifest, builtin: true,
        enabled: active[id] === true,
        active: active[id] === true,
        error: errors[id] || '',
        warnings: (warnings[id] || []).slice()
      });
    });
    var ins = installed();
    Object.keys(ins).forEach(function (id) {
      var r = ins[id];
      if (!r || !r.manifest) return;
      out.push({
        id: id, manifest: r.manifest, builtin: false,
        enabled: !!r.enabled,
        active: active[id] === true,
        error: errors[id] || '',
        warnings: (warnings[id] || []).slice(),
        code: r.code
      });
    });
    return out;
  }

  /* ---------------- 初始化：每个包互相隔离 ---------------- */
  function init() {
    if (initialized) {
      Object.keys(active).forEach(function (id) { purge(id); });
      langs = {}; templates = []; themes = {}; pages = {}; layouts = {};
      owned = { syntax: {}, components: {}, themes: {}, pages: {}, layouts: {} };
      warnings = {}; errors = {}; overridden = {};
    }
    initialized = true;
    builtin = builtinDefs();
    builtin.forEach(function (b) {
      active[b.manifest.id] = false;
      activateRecord(b.manifest.id, b, true);
    });
    var ins = installed();
    Object.keys(ins).forEach(function (id) {
      var r = ins[id];
      if (!r || !r.manifest) return;
      if (r.enabled) {
        var ok = activateRecord(id, r, false);
        if (!ok) { r.enabled = false; save(ins); }
      } else {
        active[id] = false;
      }
    });
    try { initCustomSyntax(); } catch (e) {
      try { Log.err('自定义语法应用失败：' + errMsg(e)); } catch (x) { }
    }
    /* 初始化期间不逐包校正主题，等全部包就绪后再恢复用户选择（避免内置主题尚未注册就被清空） */
    try { reconcileTheme(); } catch (e) { }
  }

  function findBuiltin(id) {
    for (var i = 0; i < builtin.length; i++) if (builtin[i].manifest.id === id) return builtin[i];
    return null;
  }

  function setEnabled(id, on) {
    var b = findBuiltin(id);
    if (b) {
      if (on) {
        var okB = activateRecord(id, b, true);
        if (!okB) return { ok: false, err: '激活失败：' + (errors[id] || '未知错误') };
        reconcileTheme();
        return { ok: true, warnings: (warnings[id] || []).slice() };
      }
      deactivate(id);
      reconcileTheme();
      return { ok: true };
    }
    var ins = installed();
    if (!ins[id]) return { ok: false, err: '包不存在' };
    if (on) {
      ins[id].enabled = true;
      var ok = activateRecord(id, ins[id], false);
      if (!ok) {
        ins[id].enabled = false;
        save(ins);
        return { ok: false, err: '激活失败：' + (errors[id] || '未知错误') };
      }
      save(ins);
      reconcileTheme();
      return { ok: true, warnings: (warnings[id] || []).slice() };
    }
    ins[id].enabled = false;
    deactivate(id);
    save(ins);
    reconcileTheme();
    return { ok: true };
  }

  function install(payload) {
    var manifest = payload && payload.manifest;
    var code = payload && payload.code;
    var err = validate(manifest);
    if (err) return { ok: false, err: err };
    var id = manifest.id;
    if (RESERVED_ID.test(id)) return { ok: false, err: 'id 属于保留命名空间（' + id + '）' };
    if (findBuiltin(id)) return { ok: false, err: 'id 与内置包重复' };
    if (code != null && typeof code !== 'string') return { ok: false, err: 'code 必须是字符串' };
    var ins = installed();
    var upgraded = false;
    var oldRec = null;
    if (ins[id]) {
      var oldV = parseVer((ins[id].manifest || {}).version);
      var newV = parseVer(manifest.version);
      if (cmpVer(newV, oldV) <= 0) return { ok: false, err: '同 id 版本未升高' };
      oldRec = ins[id];
      deactivate(id);
      delete ins[id];
      upgraded = true;
    }
    ins[id] = { manifest: manifest, code: code || '', enabled: true };
    if (!save(ins)) {
      delete ins[id];
      if (oldRec) { ins[id] = oldRec; save(ins); }
      return { ok: false, err: '扩展包清单写入失败（存储不可用）' };
    }
    var ok = activateRecord(id, ins[id], false);
    if (!ok) {
      if (oldRec) {
        /* 升级失败：恢复旧版本，避免一次坏升级把可用包变成禁用状态 */
        ins[id] = oldRec;
        save(ins);
        activateRecord(id, oldRec, false);
      } else {
        ins[id].enabled = false;
        save(ins);
      }
      return { ok: false, err: '激活失败：' + (errors[id] || '未知错误') };
    }
    reconcileTheme();
    return { ok: true, upgraded: upgraded, warnings: (warnings[id] || []).slice() };
  }

  function remove(id) {
    if (findBuiltin(id)) return { ok: false, err: '内置包不能删除，只能停用' };
    var ins = installed();
    if (!ins[id]) return { ok: false, err: '只能删除已安装包' };
    deactivate(id);
    delete ins[id];
    delete active[id];
    delete errors[id];
    delete warnings[id];
    save(ins);
    reconcileTheme();
    return { ok: true };
  }

  /* ---------------- 自定义语法（用户级，优先级高于扩展包） ---------------- */
  function applySyntaxDef(def) {
    if (!def || !def.name || !def.exts) return;
    var profile = {
      keywords: def.keywords || [],
      types: def.types || [],
      constants: def.constants || [],
      functions: def.functions || [],
      lineComment: def.lineComment || '',
      blockComment: def.blockComment || null,
      quotes: def.quotes || ['"', "'"]
    };
    String(def.exts).split(/[,\s]+/).forEach(function (e) {
      e = e.replace(/^\./, '').toLowerCase();
      if (!e) return;
      if (langs[e] && langs[e].pack && langs[e].pack !== 'custom') {
        overridden[e] = { id: langs[e].pack, profile: langs[e].profile };
      }
      langs[e] = { pack: 'custom', profile: profile };
      try { if (window.CodeEditor && CodeEditor.registerLanguage) CodeEditor.registerLanguage(e, profile); } catch (x) { }
    });
  }

  function releaseCustomExts(def) {
    if (!def || !def.exts) return;
    String(def.exts).split(/[,\s]+/).forEach(function (e) {
      e = e.replace(/^\./, '').toLowerCase();
      if (!e) return;
      var ov = overridden[e];
      if (ov) {
        delete overridden[e];
        langs[e] = { pack: ov.id, profile: ov.profile || {} };
        try { if (window.CodeEditor && CodeEditor.registerLanguage) CodeEditor.registerLanguage(e, ov.profile || {}); } catch (x) { }
        return;
      }
      if (!langs[e] || langs[e].pack === 'custom') delete langs[e];
      try { if (window.CodeEditor && CodeEditor.unregisterLanguage) CodeEditor.unregisterLanguage(e); } catch (x) { }
    });
  }

  function customSyntax() {
    try { return DB.cfg().customSyntax || []; } catch (e) { return []; }
  }

  function initCustomSyntax() { customSyntax().forEach(applySyntaxDef); }

  function addCustomSyntax(def) {
    if (!def || !def.name || !def.exts) return false;
    var list = customSyntax().slice();
    var prev = null;
    list = list.filter(function (x) {
      if (x.name !== def.name) return true;
      prev = x;
      return false;
    });
    if (prev) releaseCustomExts(prev);
    list.push(def);
    DB.setCfg({ customSyntax: list });
    applySyntaxDef(def);
    return true;
  }

  function removeCustomSyntax(name) {
    var list = customSyntax();
    var hit = list.filter(function (x) { return x.name === name; })[0];
    list = list.filter(function (x) { return x.name !== name; });
    DB.setCfg({ customSyntax: list });
    if (hit) releaseCustomExts(hit);
    return true;
  }

  function langForFile(name) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    if (ext === 'md' || ext === 'markdown') return 'md';
    if (ext === 'html' || ext === 'htm') return 'html';
    if (ext === 'css') return 'css';
    if (ext === 'py') return 'py';
    if (ext === 'json') return 'json';
    if (ext && langs[ext]) return ext;
    return 'js';
  }

  window.Packs = {
    core: CORE,
    init: init,
    list: list,
    install: install,
    remove: remove,
    setEnabled: setEnabled,
    langForFile: langForFile,
    languages: function () { return Object.keys(langs); },
    parserTemplates: function () { return templates.slice(); },
    layouts: function () {
      return Object.keys(layouts).map(function (n) { return { name: n, pack: layouts[n].pack, title: layouts[n].title, render: layouts[n].render }; });
    },
    syntaxes: function () { return customSyntax(); },
    addCustomSyntax: addCustomSyntax,
    removeCustomSyntax: removeCustomSyntax,
    themes: function () {
      return Object.keys(themes).map(function (n) { return { name: n, pack: themes[n].pack, tokens: themes[n].tokens }; });
    },
    pages: function () {
      return Object.keys(pages).map(function (n) { return { name: n, pack: pages[n].id, key: pages[n].key, title: pages[n].title }; });
    },
    clearTheme: function () {
      resetAppliedTheme();
      return true;
    },
    applyTheme: function (name) { return applyTheme(name); },
    componentTypes: function () { return Object.keys((window.UI && UI.components) || {}); },
    /* 自检：注册表与所属关系快照；冲突/失败包在 warnings/errors 里可见 */
    audit: function () {
      var conflicts = [];
      Object.keys(warnings).forEach(function (id) {
        (warnings[id] || []).forEach(function (m) { conflicts.push({ pack: id, msg: m }); });
      });
      var errs = {};
      Object.keys(errors).forEach(function (id) { if (errors[id]) errs[id] = errors[id]; });
      return {
        core: CORE,
        active: Object.keys(active).filter(function (k) { return active[k]; }),
        languages: Object.keys(langs),
        components: Object.keys((window.UI && UI.components) || {}),
        parsers: templates.length,
        templates: templates.map(function (t) { return { pack: t.pack, name: t.name }; }),
        themes: Object.keys(themes),
        pages: Object.keys(pages),
        layouts: Object.keys(layouts),
        warnings: conflicts,
        errors: errs,
        ownership: {
          syntax: Object.keys(owned.syntax),
          components: Object.keys(owned.components),
          themes: Object.keys(owned.themes),
          pages: Object.keys(owned.pages),
          layouts: Object.keys(owned.layouts)
        }
      };
    }
  };
})();
