/* mcp.js — 源界内置 MCP 服务的 JSON-RPC 工具层。
 *
 * 两个工具模块：
 *   data_*  直接调用 App/Engine/DB/Log 的数据能力（不模拟点击）
 *   ui_*    仿人类操作：列出控件、点击文字/选择器、坐标点击、输入、滚动、返回、打开页面
 *
 * Java 的 McpServer 负责 HTTP/鉴权；结果通过 Native.mcpResult 回传。
 */
(function () {
  'use strict';

  var PROTOCOL = '2024-11-05';
  var SERVER = { name: '源界 MCP', version: (window.App && App.info && App.info.version) || '1.10.131' };

  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    n = n || 500;
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function siteId(v) { return String(v || App.siteId || ''); }
  function siteInfo(id) {
    try {
      var s = DB.site(id);
      return s ? { id: s.id, name: s.name || s.id, site: s.site || '', type: s.type || 'js', enabled: s.enabled !== false } : null;
    } catch (e) { return null; }
  }
  /* 「完全权限」的真源在原生 SharedPreferences，不在 DB.cfg()。
     以前这里读的是 JS 配置，任何同上下文脚本（站点脚本/扩展包/嵌入页）都能
     自己写 DB.setCfg({dev:{mcp:{full:true}}}) 把门打开。 */
  var _fullCache = null;
  function fullAllowed() {
    if (_fullCache === null) {
      var got = null;
      try {
        if (window.Native && typeof Native.mcpFullGet === 'function') {
          var j = JSON.parse(Native.mcpFullGet() || '{}');
          if (j && j.ok) got = j.full === true;
        }
      } catch (e) { }
      if (got === null) {
        /* 老安装包没有原生开关：退回 JS 配置，并在日志里标注（不静默） */
        try { got = !!(DB.cfg().dev && DB.cfg().dev.mcp && DB.cfg().dev.mcp.full === true); } catch (e) { got = false; }
        try { Log.info('MCP 完全权限：本包无原生开关，回退 JS 配置'); } catch (e) { }
      }
      _fullCache = got;
    }
    return !!_fullCache;
  }
  function setFull(on) {
    _fullCache = !!on;
    try { if (window.Native && typeof Native.mcpFullSet === 'function') Native.mcpFullSet(!!on); } catch (e) { }
    try { DB.setCfg({ dev: { mcp: { full: !!on } } }); } catch (e) { }   /* 仅作 UI 回显兼容 */
    return !!on;
  }

  /* 异步 shell：termExecAsync 立即返回，结果走 window.__svExecResult 回填。
     同步版 termExecSync 会占住 JavaBridge 线程最长 ~62s，整页 Native.* 跟着卡死。 */
  var _execPending = {};
  function execAsync(cmd, cwd, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var n = window.Native;
      if (!n || typeof n.termExecAsync !== 'function') {
        try { resolve(String(n.termExecSync(cmd, cwd, timeoutMs))); } catch (e) { reject(e); }
        return;
      }
      var id = 'ex' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      var ms = Math.max(1000, Number(timeoutMs) || 15000);
      var timer = setTimeout(function () {
        delete _execPending[id];
        reject(new Error('命令超时（' + Math.round(ms / 1000) + 's）'));
      }, ms + 5000);
      _execPending[id] = function (raw) {
        clearTimeout(timer);
        resolve(String(raw == null ? '' : raw));
      };
      try { n.termExecAsync(String(cmd || ''), String(cwd || ''), ms, id); }
      catch (e) { clearTimeout(timer); delete _execPending[id]; reject(e); }
    });
  }
  window.__svExecResult = function (id, raw) {
    var f = _execPending[id];
    if (!f) return;
    delete _execPending[id];
    try { f(raw); } catch (e) { }
  };
  /* 设置页用：读写原生开关 */
  window.__mcpFull = { get: fullAllowed, set: setFull };
  function textResult(obj, isError) {
    return {
      content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
      isError: !!isError
    };
  }
  function fail(msg) { return textResult(String(msg || '执行失败'), true); }

  /* data_parse 摘要：规则/旧脚本仍可能返回 0.7.x 形状（保留兼容，不宣传）；
     当前 render/视图脚本没有 type，走下方通用视图字段摘要。 */
  function summarize(d) {
    if (!d || typeof d !== 'object') return { type: 'unknown', text: clip(d, 1000) };
    if (d.type === 'home') {
      return {
        type: 'home', title: d.title || '',
        heroes: (d.heroes || []).slice(0, 20).map(function (x) { return { title: x.title || '', url: x.url || '' } }),
        sections: (d.sections || []).slice(0, 20).map(function (s) {
          return { title: s.title || '', cards: (s.cards || []).slice(0, 20).map(function (c) { return { title: c.title || '', url: c.url || '' } }) };
        }),
        blocks: Array.isArray(d.blocks) ? d.blocks.length : 0
      };
    }
    if (d.type === 'list') {
      return {
        type: 'list', title: d.title || '',
        cards: (d.cards || []).slice(0, 30).map(function (c) { return { title: c.title || '', desc: clip(c.desc || '', 160), url: c.url || '' } }),
        blocks: Array.isArray(d.blocks) ? d.blocks.length : 0
      };
    }
    if (d.type === 'detail') {
      var x = d.detail || {};
      return {
        type: 'detail', kind: x.kind || 'detail', title: x.title || '',
        desc: clip(x.desc || '', 300),
        content: clip(x.content || x.html || '', 1500),
        chapters: (x.chapters || []).slice(0, 200).map(function (c) { return { title: c.title || '', url: c.url || '' } }),
        terminal: x.terminal || null,
        tags: x.tags || []
      };
    }
    if (d.type === 'player') return { type: 'player', title: d.title || '', play: d.play || '', eps: (d.episodes || d.eps || []).length };
    /* 当前容器契约：摘要视图字段与脚本自产数据，不要求 type。 */
    const view = {};
    if (typeof d.render === 'function') view.render = true;
    if (typeof d.html === 'string' && d.html.trim()) view.html = d.html.length;
    if (Array.isArray(d.blocks)) view.blocks = d.blocks.length;
    const cards = Array.isArray(d.cards) ? d.cards : (Array.isArray(d.items) ? d.items : null);
    if (cards) view.cards = cards.slice(0, 30).map(function (c) { return { title: c.title || '', desc: clip(c.desc || '', 160), url: c.url || '' } });
    if (Array.isArray(d.groups)) view.groups = d.groups.length;
    if (d.content != null) view.content = clip(String(d.content), 1500);
    if (Object.keys(view).length) return Object.assign({ type: 'view', title: d.title || '' }, view);
    return { type: d.type || 'unknown', keys: Object.keys(d).slice(0, 30) };
  }

  var DATA_TOOLS = [
    {
      name: 'data_status',
      description: '[数据] 查看源界版本、活动站点、站点数量、Python、MCP 服务状态。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_sites',
      description: '[数据] 列出已保存的站点/解析器。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_parse',
      description: '[数据] 用指定站点 parser 解析 URL，返回结构化摘要。',
      inputSchema: {
        type: 'object', properties: {
          site: { type: 'string', description: '站点 id；省略时用当前活动站点' },
          url: { type: 'string', description: 'http(s) URL' }
        }, required: ['url'], additionalProperties: false
      }
    },
    {
      name: 'data_search',
      description: '[数据] 用指定站点 search() 搜索关键词并解析结果。',
      inputSchema: {
        type: 'object', properties: {
          site: { type: 'string', description: '站点 id；省略时用当前活动站点' },
          keyword: { type: 'string', description: '关键词' }
        }, required: ['keyword'], additionalProperties: false
      }
    },
    {
      name: 'data_logs',
      description: '[数据] 读取最近运行日志，诊断网络/解析失败。',
      inputSchema: {
        type: 'object', properties: {
          site: { type: 'string' },
          limit: { type: 'number', description: '默认 30，最大 200' }
        }, additionalProperties: false
      }
    },
    {
      name: 'data_page',
      description: '[数据] 当前 Tab、页面栈、路由参数、滚动位置，不做点击。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_favorites',
      description: '[数据] 收藏列表。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_history',
      description: '[数据] 浏览历史。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_modules',
      description: '[数据] 已安装模块/扩展包。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'data_cache',
      description: '[数据] 缓存统计；传 clear=true 才清理，传 selftest=true 跑一次原生缓存自检。',
      inputSchema: {
        type: 'object', properties: {
          clear: { type: 'boolean' },
          cats: { type: 'array', items: { type: 'string' } },
          selftest: { type: 'boolean' }
        }, additionalProperties: false
      }
    },
    {
      name: 'data_files',
      description: '[完全权限] App 私有目录文件操作：list/read/write/mkdir/delete/rename/copy/move/share/mime。',
      inputSchema: {
        type: 'object', properties: {
          op: { type: 'string', enum: ['list', 'read', 'write', 'mkdir', 'delete', 'rename', 'copy', 'move', 'share', 'mime'] },
          path: { type: 'string' }, dest: { type: 'string' }, name: { type: 'string' },
          text: { type: 'string' }, cwd: { type: 'string' }, limit: { type: 'number' }
        }, required: ['op', 'path'], additionalProperties: false
      }
    },
    {
      name: 'data_config',
      description: '[完全权限] 读取/写入 App 配置；set 时 patch 为 JSON 对象。',
      inputSchema: {
        type: 'object', properties: {
          op: { type: 'string', enum: ['get', 'set'] },
          patch: { type: 'object' }
        }, required: ['op'], additionalProperties: false
      }
    },
    {
      name: 'data_script',
      description: '[完全权限] 读取/保存站点脚本源码。',
      inputSchema: {
        type: 'object', properties: {
          op: { type: 'string', enum: ['get', 'save'] },
          site: { type: 'string' }, script: { type: 'string' }
        }, required: ['op', 'site'], additionalProperties: false
      }
    },
    {
      name: 'data_terminal',
      description: '[完全权限] 在 App 沙箱执行 sh 命令并返回 stdout/stderr/退出码。',
      inputSchema: {
        type: 'object', properties: {
          command: { type: 'string' }, cwd: { type: 'string' }, timeoutMs: { type: 'number' }
        }, required: ['command'], additionalProperties: false
      }
    },
    {
      name: 'data_player',
      description: '[数据] 播放器控制：open/state/play/pause/seek/rate/volume/fullscreen/next。',
      inputSchema: {
        type: 'object', properties: {
          action: { type: 'string', enum: ['open', 'state', 'play', 'pause', 'seek', 'rate', 'volume', 'fullscreen', 'next'] },
          play: { type: 'string' }, url: { type: 'string' }, title: { type: 'string' },
          seconds: { type: 'number' }, rate: { type: 'number' }, volume: { type: 'number' }
        }, required: ['action'], additionalProperties: false
      }
    }
  ];

  var UI_TOOLS = [
    {
      name: 'ui_controls',
      description: '[仿人类] 列出当前页面可点击控件、输入框、链接及坐标，先看这个再点击。',
      inputSchema: {
        type: 'object', properties: {
          limit: { type: 'number', description: '默认 80，最大 200' },
          filter: { type: 'string', description: '只返回文字/选择器包含此字符串的控件' }
        }, additionalProperties: false
      }
    },
    {
      name: 'ui_click',
      description: '[仿人类] 通过文字或 CSS 选择器点击控件；会依次触发 pointer/mouse 事件。',
      inputSchema: {
        type: 'object', properties: {
          text: { type: 'string', description: '按可见文字匹配，优先精确匹配' },
          selector: { type: 'string', description: 'CSS 选择器；与 text 二选一' },
          index: { type: 'number', description: '多个匹配时选第几个，默认 0' },
          exact: { type: 'boolean', description: '文字是否精确匹配，默认 false' }
        }, additionalProperties: false
      }
    },
    {
      name: 'ui_tap',
      description: '[仿人类] 按视口坐标点击；适合脚本生成的自定义按钮。',
      inputSchema: {
        type: 'object', properties: {
          x: { type: 'number' }, y: { type: 'number' }
        }, required: ['x', 'y'], additionalProperties: false
      }
    },
    {
      name: 'ui_type',
      description: '[仿人类] 向输入框/文本域填入文本（不发 Android 输入法，触发 input/change）。',
      inputSchema: {
        type: 'object', properties: {
          text: { type: 'string', description: '要输入的文字' },
          selector: { type: 'string', description: '目标控件选择器；默认当前聚焦元素' },
          index: { type: 'number', description: '多个匹配时选第几个，默认 0' },
          clear: { type: 'boolean', description: '先清空，默认 true' }
        }, required: ['text'], additionalProperties: false
      }
    },
    {
      name: 'ui_scroll',
      description: '[仿人类] 滚动页面；正数向下，负数向上。',
      inputSchema: {
        type: 'object', properties: {
          dy: { type: 'number', description: '像素，默认 600' },
          selector: { type: 'string', description: '滚动容器，默认 #pageview' }
        }, additionalProperties: false
      }
    },
    {
      name: 'ui_back',
      description: '[仿人类] 执行 App 返回上一页。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'ui_open',
      description: '[仿人类] 让 App 打开指定详情页。',
      inputSchema: {
        type: 'object', properties: {
          site: { type: 'string' },
          url: { type: 'string' }
        }, required: ['url'], additionalProperties: false
      }
    },
    {
      name: 'ui_tab',
      description: '[仿人类] 切换底部 Tab：home / browse / fav / me（以 App 实际 Tab 名为准）。',
      inputSchema: {
        type: 'object', properties: { tab: { type: 'string' } }, required: ['tab'], additionalProperties: false
      }
    },
    {
      name: 'ui_state',
      description: '[观察] 当前路由/页面栈/滚动/可见控件；每次点击后用它确认结果。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'ui_wait',
      description: '[观察] 等待文字或选择器出现，确认异步渲染完成。',
      inputSchema: {
        type: 'object', properties: {
          text: { type: 'string' },
          selector: { type: 'string' },
          timeoutMs: { type: 'number', description: '默认 3000，最大 10000' }
        }, additionalProperties: false
      }
    },
    {
      name: 'ui_screenshot',
      description: '[观察] 截取当前 WebView 画面，返回 PNG base64；可自动保存到 files/screenshots。',
      inputSchema: { type: 'object', properties: { save: { type: 'boolean', description: '是否保存 PNG，默认 false' } }, additionalProperties: false }
    },
    {
      name: 'ui_longpress',
      description: '[仿人类] 长按控件（文字或选择器）。',
      inputSchema: {
        type: 'object', properties: { text: { type: 'string' }, selector: { type: 'string' }, index: { type: 'number' }, ms: { type: 'number' } }, additionalProperties: false
      }
    },
    {
      name: 'ui_swipe',
      description: '[仿人类] 在视口内滑动；x1/y1/x2/y2 为 CSS 坐标。',
      inputSchema: {
        type: 'object', properties: {
          x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, ms: { type: 'number' }
        }, required: ['x1', 'y1', 'x2', 'y2'], additionalProperties: false
      }
    }
  ];

  var TOOLS = DATA_TOOLS.concat(UI_TOOLS);

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    var s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity || 1) > 0.01;
  }
  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }
  function selectorOf(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + CSS.escape(el.id);
    var ds = el.dataset || {};
    for (var k in ds) {
      if (k && /^[a-zA-Z][\w-]*$/.test(k)) return el.tagName.toLowerCase() + '[data-' + k.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }) + ']';
    }
    var cls = Array.prototype.slice.call(el.classList || []).filter(function (c) { return c && c.length < 40; }).slice(0, 2);
    return el.tagName.toLowerCase() + (cls.length ? '.' + cls.join('.') : '');
  }
  function textOf(el) {
    return String((el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') + '').replace(/\s+/g, ' ').trim();
  }
  function humanClick(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { }
    var c = center(el);
    var opts = { bubbles: true, cancelable: true, composed: true, clientX: c.x, clientY: c.y, button: 0, buttons: 1 };
    function fire(type) {
      try {
        if (type.indexOf('pointer') === 0 && typeof PointerEvent !== 'undefined') el.dispatchEvent(new PointerEvent(type, opts));
        else el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), opts));
      } catch (e) { }
    }
    try { el.focus(); } catch (e) { }
    fire('pointerdown'); fire('mousedown'); fire('pointerup'); fire('mouseup');
    try { el.click(); } catch (e) { fire('click'); }
    return true;
  }
  function findControls() {
    var root = document.body;
    var all = root.querySelectorAll('button,a[href],input,textarea,select,[role="button"],[data-cb-url],[data-ui-href],[data-act],[data-tile],.row.tap,.card,.tile,.btn');
    var out = [];
    var seen = new Set();
    Array.prototype.forEach.call(all, function (el) {
      if (!isVisible(el)) return;
      if (el.tagName === 'A' && !String(el.getAttribute('href') || '').trim()) return;
      var key = selectorOf(el) + '|' + textOf(el) + '|' + JSON.stringify(center(el));
      if (seen.has(key)) return;
      seen.add(key);
      var c = center(el);
      out.push({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        text: clip(textOf(el), 120),
        selector: selectorOf(el),
        x: c.x, y: c.y,
        disabled: !!el.disabled,
        href: el.getAttribute('href') || el.getAttribute('data-cb-url') || el.getAttribute('data-ui-href') || ''
      });
    });
    return out;
  }
  function findOne(args) {
    args = args || {};
    var el = null;
    if (args.selector) {
      try {
        var list = document.querySelectorAll(args.selector);
        el = list[Number(args.index) || 0] || null;
      } catch (e) { return { err: '选择器无效：' + e.message }; }
    } else if (args.text != null) {
      var want = String(args.text).trim();
      var exact = args.exact === true;
      var matches = findControls().filter(function (c) {
        return exact ? c.text === want : c.text.indexOf(want) >= 0;
      });
      var pick = matches[Number(args.index) || 0];
      if (!pick) return { err: '没有找到文字：' + want };
      try {
        var nodes = document.querySelectorAll(pick.selector);
        for (var i = 0; i < nodes.length; i++) {
          if (isVisible(nodes[i]) && textOf(nodes[i]).indexOf(want) >= 0) { el = nodes[i]; break; }
        }
      } catch (e) { }
      if (!el) return { err: '控件已失效，请重新 ui_controls' };
    } else return { err: '需要 text 或 selector' };
    if (!el) return { err: '没有找到控件' };
    return { el: el };
  }

  function pageState() {
    var st = [];
    try { st = (App.stacks && App.stacks[App.tab] || []).map(function (p) { return { name: p.name, params: p.params || {} }; }); } catch (e) { }
    var top = st[st.length - 1] || null;
    var scroller = document.getElementById('pageview');
    return {
      tab: App.tab || '',
      route: top ? top.name : '',
      params: top ? top.params : {},
      stack: st,
      scrollTop: scroller ? scroller.scrollTop : 0,
      scrollHeight: scroller ? scroller.scrollHeight : 0,
      title: (document.querySelector('.topbar .tt, #topbar .tt') || {}).textContent || '',
      controls: findControls().slice(0, 24)
    };
  }

  async function callData(name, args) {
    args = args || {};
    if (name === 'data_status') {
      var mcp = {};
      try { mcp = JSON.parse(Native.mcpStatus() || '{}'); } catch (e) { }
      return {
        version: (App.info && App.info.version) || '?',
        versionCode: (App.info && App.info.versionCode) || 0,
        package: (App.info && App.info.packageName) || 'com.rou.parser',
        activeSite: siteInfo(App.siteId),
        siteCount: (function () { try { return (DB.sites() || []).length; } catch (e) { return 0; } })(),
        python: !!(window.Py && Py._info && Py._info.ok),
        mcp: mcp
      };
    }
    if (name === 'data_sites') {
      var list = [];
      try {
        list = (DB.sites() || []).map(function (s) {
          return { id: s.id, name: s.name || s.id, site: s.site || '', type: s.type || 'js', enabled: s.enabled !== false };
        });
      } catch (e) { }
      return { count: list.length, sites: list };
    }
    if (name === 'data_parse' || name === 'data_search') {
      var sid = siteId(args.site);
      if (!sid) return fail('没有活动站点，请传 site');
      var u = name === 'data_search' ? Engine.searchUrl(sid, args.keyword || '') : String(args.url || '');
      if (!/^https?:\/\//i.test(u)) return fail('需要 http(s) URL');
      var res = await Engine.run(sid, u);
      if (!res || !res.ok) return fail('解析失败：' + ((res && (res.error || res.err)) || '未知错误'));
      return { site: sid, url: u, data: summarize(res.data) };
    }
    if (name === 'data_logs') {
      var sid2 = siteId(args.site);
      var limit = Math.max(1, Math.min(200, Number(args.limit) || 30));
      var rows = sid2 ? Log.bySite(sid2) : Log.all();
      return { site: sid2, count: rows.length, logs: rows.slice(-limit).map(function (r) {
        return { t: r.t || r.time || '', level: r.level || '', msg: clip(r.msg || '', 500) };
      }) };
    }
    if (name === 'data_page') return pageState();
    if (name === 'data_favorites') {
      var fav = [];
      try { fav = (DB.fav() || []).map(function (x) { return { title: x.title || x.name || '', url: x.url || '', site: x.site || '' }; }); } catch (e) { }
      return { count: fav.length, favorites: fav };
    }
    if (name === 'data_history') {
      var hist = [];
      try { hist = (DB.hist() || []).map(function (x) { return { title: x.title || x.name || '', url: x.url || '', site: x.site || '', t: x.t || x.time || '' }; }); } catch (e) { }
      return { count: hist.length, history: hist.slice(-100) };
    }
    if (name === 'data_modules') {
      var mods = [];
      try { mods = (DB.installed() || []).map(function (m) { return { id: m.id, name: m.name || m.id, version: m.version || '', enabled: m.enabled !== false }; }); } catch (e) { }
      return { count: mods.length, modules: mods };
    }
    if (name === 'data_cache') {
      var stats = {};
      try { stats = DB.cacheStats() || {}; } catch (e) { }
      if (args.selftest === true) {
        var sr = { ok: false, error: 'no_native' };
        try { sr = (window.Cache && Cache.selfTest) ? Cache.selfTest() : sr; } catch (e) { sr = { ok: false, error: String((e && e.message) || e) }; }
        return { selftest: sr };
      }
      if (args.clear === true) {
        /* 与设置页一致：Cache.clear 会把 HLS/文档/模块/WebView 一起清掉 */
        try {
          if (window.Cache && Cache.clear) Cache.clear(args.cats && args.cats.length ? args.cats : undefined);
          else DB.clearCache(args.cats && args.cats.length ? args.cats : undefined);
        } catch (e) { }
      }
      return { cleared: args.clear === true, stats: stats };
    }
    if (name === 'data_files') {
      if (!fullAllowed()) return fail('需要开启“完全权限”才能操作文件');
      var op = String(args.op || '');
      var path = String(args.path || '');
      var cwd = String(args.cwd || '');
      /* 边界：只允许 <filesDir>/home 及其子目录；canonical 化后再比较，
         防止 ../、绝对路径和已存在的符号链接逃逸。 */
      function safePath(p) {
        try {
          if (!Native.termHome || !Native.termCanonical) return null;
          var home = String(Native.termHome() || '');
          var j = JSON.parse(Native.termCanonical(p, cwd) || '{}');
          var abs = String(j.path || '');
          if (!home || !abs) return null;
          if (abs === home || abs.indexOf(home + '/') === 0) return abs;
        } catch (e) { }
        return null;
      }
      var absPath = safePath(path);
      if (!absPath) return fail('路径超出 App 文件目录（只允许 files/home 下）');
      path = absPath;
      if (op === 'copy' || op === 'move') {
        var absDest = safePath(String(args.dest || ''));
        if (!absDest) return fail('目标路径超出 App 文件目录');
        args.dest = absDest;
      }
      if (op === 'rename') {
        var nn = String(args.name || '');
        if (!nn || nn === '.' || nn === '..' || /[\\/]/.test(nn)) return fail('重命名只允许文件名，不允许路径');
      }
      var raw = '';
      try {
        if (op === 'list') raw = Native.termList(path, cwd);
        else if (op === 'read') raw = Native.termRead(path, cwd, Math.min(500000, Number(args.limit) || 200000));
        else if (op === 'write') {
      var wtxt = args.text == null ? (args.content == null ? '' : args.content) : args.text;
      raw = Native.termWrite(path, String(wtxt), cwd);
    }
        else if (op === 'mkdir') raw = Native.termMkdir(path, cwd);
        else if (op === 'delete') raw = Native.termDelete(path, cwd);
        else if (op === 'rename') raw = Native.termRename(path, String(args.name || ''), cwd);
        else if (op === 'copy') raw = Native.termCopyEx(path, String(args.dest || ''), cwd, 'overwrite');
        else if (op === 'move') raw = Native.termMoveEx(path, String(args.dest || ''), cwd, 'overwrite');
        else if (op === 'share') raw = Native.shareFile(path);
        else if (op === 'mime') raw = Native.termMime(path, cwd);
        else return fail('未知文件操作：' + op);
      } catch (e) { return fail('文件操作失败：' + e.message); }
      try { return JSON.parse(raw || '{}'); } catch (e) { return { raw: raw }; }
    }
    if (name === 'data_config') {
      if (!fullAllowed()) return fail('需要开启“完全权限”才能修改配置');
      if (args.op === 'set') {
        try { DB.setCfg(args.patch || {}); } catch (e) { return fail('写入配置失败：' + e.message); }
        return { ok: true, cfg: DB.cfg() };
      }
      return { ok: true, cfg: DB.cfg() };
    }
    if (name === 'data_script') {
      if (!fullAllowed()) return fail('需要开启“完全权限”才能读写脚本');
      var sidS = String(args.site || '');
      var sS = DB.site(sidS);
      if (!sS) return fail('站点不存在：' + sidS);
      if (args.op === 'save') {
        try { DB.saveSite({ id: sidS, script: String(args.script || '') }); } catch (e) { return fail('保存失败：' + e.message); }
        return { ok: true, site: sidS, saved: true };
      }
      return { site: sidS, type: sS.type || 'js', script: sS.script || '' };
    }
    if (name === 'data_terminal') {
      if (!fullAllowed()) return fail('需要开启“完全权限”才能执行命令');
      var rawT = '';
      try { rawT = await execAsync(String(args.command || ''), String(args.cwd || ''), Number(args.timeoutMs) || 15000); }
      catch (e) { return fail('终端执行失败：' + (e && e.message ? e.message : e)); }
      try { return JSON.parse(rawT || '{}'); } catch (e) { return { raw: rawT }; }
    }
    if (name === 'data_player') {
      var actP = String(args.action || 'state');
      if (actP === 'open') {
        var purl = String(args.play || args.url || '');
        if (!purl) return fail('需要 play/url');
        App.go('player', { play: purl, url: purl, title: String(args.title || '播放'), site: App.siteId });
        return { ok: true, opened: purl };
      }
      var v = document.getElementById('pv');
      if (!v) return fail('当前不在播放器页面，先 action=open');
      if (actP === 'play') { try { v.play(); } catch (e) { } }
      else if (actP === 'pause') { try { v.pause(); } catch (e) { } }
      else if (actP === 'seek') { try { v.currentTime = Math.max(0, Number(args.seconds) || 0); } catch (e) { } }
      else if (actP === 'rate') { try { v.playbackRate = Math.max(0.25, Math.min(4, Number(args.rate) || 1)); } catch (e) { } }
      else if (actP === 'volume') { try { v.volume = Math.max(0, Math.min(1, Number(args.volume) == null ? 1 : Number(args.volume))); } catch (e) { } }
      else if (actP === 'fullscreen') { var bf = document.getElementById('pbfull'); if (bf) humanClick(bf); else return fail('全屏按钮不存在'); }
      else if (actP === 'next') { var bn = document.querySelector('[data-nextgo]'); if (bn) humanClick(bn); else return fail('没有下一集按钮'); }
      return {
        action: actP,
        paused: !!v.paused,
        time: v.currentTime || 0,
        duration: v.duration || 0,
        rate: v.playbackRate || 1,
        volume: v.volume == null ? 1 : v.volume,
        src: v.currentSrc || v.src || ''
      };
    }
    return fail('未知数据工具：' + name);
  }

  async function callUi(name, args) {
    args = args || {};
    if (name === 'ui_controls') {
      var limit = Math.max(1, Math.min(200, Number(args.limit) || 80));
      var filter = String(args.filter || '').trim().toLowerCase();
      var all = findControls().filter(function (c) {
        return !filter || (c.text + ' ' + c.selector + ' ' + c.href).toLowerCase().indexOf(filter) >= 0;
      });
      return { count: all.length, controls: all.slice(0, limit), truncated: all.length > limit };
    }
    if (name === 'ui_click') {
      var f = findOne(args);
      if (f.err) return fail(f.err);
      var text = (textOf(f.el) || selectorOf(f.el)).slice(0, 100);
      humanClick(f.el);
      return { clicked: true, text: text, selector: selectorOf(f.el), center: center(f.el), state: pageState() };
    }
    if (name === 'ui_tap') {
      var x = Number(args.x), y = Number(args.y);
      if (!isFinite(x) || !isFinite(y)) return fail('需要数字 x/y');
      var el = document.elementFromPoint(x, y);
      if (!el) return fail('坐标处没有元素');
      humanClick(el);
      return { tapped: true, x: x, y: y, tag: el.tagName.toLowerCase(), text: clip(textOf(el), 120), state: pageState() };
    }
    if (name === 'ui_type') {
      var el2 = null;
      if (args.selector) {
        try { el2 = document.querySelectorAll(args.selector)[Number(args.index) || 0] || null; } catch (e) { return fail('选择器无效'); }
      } else {
        el2 = document.activeElement;
      }
      if (!el2 || !/^(INPUT|TEXTAREA)$/.test(el2.tagName)) return fail('需要 INPUT/TEXTAREA 或先聚焦输入框');
      try { el2.focus(); } catch (e) { }
      if (args.clear !== false) el2.value = '';
      try {
        var proto = Object.getPrototypeOf(el2);
        var setter = Object.getOwnPropertyDescriptor(proto, 'value') && Object.getOwnPropertyDescriptor(proto, 'value').set;
        if (setter) setter.call(el2, String(args.text || ''));
        else el2.value = String(args.text || '');
      } catch (e) { el2.value = String(args.text || ''); }
      el2.dispatchEvent(new Event('input', { bubbles: true }));
      el2.dispatchEvent(new Event('change', { bubbles: true }));
      return { typed: true, selector: selectorOf(el2), length: String(args.text || '').length, state: pageState() };
    }
    if (name === 'ui_scroll') {
      var target = args.selector ? document.querySelector(args.selector) : (document.getElementById('pageview') || document.scrollingElement);
      if (!target) return fail('没有滚动容器');
      var dy = Number(args.dy) || 600;
      target.scrollBy({ top: dy, behavior: 'smooth' });
      return { scrolled: true, dy: dy, top: target.scrollTop, state: pageState() };
    }
    if (name === 'ui_back') {
      App.back();
      return { back: true, state: pageState() };
    }
    if (name === 'ui_open') {
      var sid = siteId(args.site);
      var url = String(args.url || '');
      if (!/^https?:\/\//i.test(url)) return fail('需要 http(s) URL');
      App.go('detail', { url: url, site: sid });
      return { opened: true, site: sid, url: url, state: pageState() };
    }
    if (name === 'ui_tab') {
      var tab = String(args.tab || '');
      if (!tab) return fail('需要 tab');
      App.setTab(tab);
      return { tab: tab, ok: true, state: pageState() };
    }
    if (name === 'ui_state') return pageState();
    if (name === 'ui_wait') {
      var until = Date.now() + Math.max(200, Math.min(10000, Number(args.timeoutMs) || 3000));
      var textWant = String(args.text || '');
      var selWant = String(args.selector || '');
      while (Date.now() < until) {
        if (selWant) {
          try { if (document.querySelector(selWant)) return { found: true, selector: selWant, state: pageState() }; } catch (e) { return fail('选择器无效'); }
        } else if (textWant) {
          var hit = findControls().filter(function (c) { return c.text.indexOf(textWant) >= 0; })[0];
          if (hit) return { found: true, text: textWant, control: hit, state: pageState() };
        } else return fail('需要 text 或 selector');
        await new Promise(function (r) { setTimeout(r, 150); });
      }
      return { found: false, text: textWant, selector: selWant, state: pageState() };
    }
    if (name === 'ui_screenshot') {
      if (!window.Screenshot) return fail('当前安装包不支持软件内截图');
      var shot;
      try { shot = await Screenshot.capture({ save: args.save === true }); }
      catch (e) { return fail('截图失败：' + e.message); }
      return {
        content: [
          { type: 'image', data: shot.base64, mimeType: 'image/png' },
          { type: 'text', text: JSON.stringify({ state: pageState(), path: shot.path, bytes: shot.bytes }) }
        ]
      };
    }
    if (name === 'ui_longpress') {
      var fl = findOne(args);
      if (fl.err) return fail(fl.err);
      var elL = fl.el;
      var cL = center(elL);
      var optsL = { bubbles: true, cancelable: true, clientX: cL.x, clientY: cL.y, button: 0, buttons: 1 };
      try { elL.dispatchEvent(new PointerEvent('pointerdown', optsL)); } catch (e) { }
      try { elL.dispatchEvent(new MouseEvent('mousedown', optsL)); } catch (e) { }
      await new Promise(function (r) { setTimeout(r, Math.max(300, Math.min(3000, Number(args.ms) || 700))); });
      try { elL.dispatchEvent(new PointerEvent('pointerup', optsL)); } catch (e) { }
      try { elL.dispatchEvent(new MouseEvent('mouseup', optsL)); } catch (e) { }
      try { elL.dispatchEvent(new MouseEvent('click', optsL)); } catch (e) { }
      return { longpressed: true, text: clip(textOf(elL), 120), state: pageState() };
    }
    if (name === 'ui_swipe') {
      var x1 = Number(args.x1), y1 = Number(args.y1), x2 = Number(args.x2), y2 = Number(args.y2);
      var ms = Math.max(100, Math.min(3000, Number(args.ms) || 400));
      var startEl = document.elementFromPoint(x1, y1);
      if (!startEl) return fail('起点没有元素');
      function ev(elS, type, x, y, buttons) {
        try {
          var o = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: buttons };
          elS.dispatchEvent(new PointerEvent(type, o));
        } catch (e) { }
      }
      ev(startEl, 'pointerdown', x1, y1, 1);
      var steps = 8;
      for (var i = 1; i <= steps; i++) {
        await new Promise(function (r) { setTimeout(r, Math.max(10, ms / steps)); });
        ev(startEl, 'pointermove', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, 1);
      }
      ev(startEl, 'pointerup', x2, y2, 0);
      if (startEl.tagName === 'HTML' || startEl.tagName === 'BODY' || startEl.id === 'pageview' || startEl.id === 'tabview') {
        try { startEl.scrollBy({ top: y1 - y2, behavior: 'smooth' }); } catch (e) { }
      }
      return { swiped: true, from: [x1, y1], to: [x2, y2], state: pageState() };
    }
    return fail('未知仿人类工具：' + name);
  }

  async function callTool(name, args) {
    if (name.indexOf('data_') === 0) return callData(name, args);
    if (name.indexOf('ui_') === 0) return callUi(name, args);
    return fail('未知工具：' + name);
  }

  async function handle(raw) {
    var req;
    try { req = JSON.parse(raw); } catch (e) {
      return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } };
    }
    if (Array.isArray(req)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'batch not supported' } };
    var id = req && req.id != null ? req.id : null;
    var method = req && req.method ? String(req.method) : '';
    var params = (req && req.params) || {};
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0', id: id,
          result: {
            protocolVersion: params.protocolVersion || PROTOCOL,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER,
            instructions: '两套工具：data_* 直接读数据/解析；ui_* 仿人类点击、输入、滚动、返回。先 ui_controls 找控件。'
          }
        };
      }
      if (method === 'notifications/initialized' || method === 'initialized') return ''; // JSON-RPC notification: no response body
      if (method === 'ping') return { jsonrpc: '2.0', id: id, result: {} };
      if (method === 'tools/list') return { jsonrpc: '2.0', id: id, result: { tools: TOOLS } };
      if (method === 'tools/call') {
        var name = String(params.name || '');
        var out = await callTool(name, params.arguments || {});
        /* MCP tools/call 必须是 CallToolResult：{content:[...],isError}。
           裸业务对象会让 Kotlin SDK 报 Cannot determine RequestResult type。 */
        var wrapped = (out && Array.isArray(out.content)) ? out : {
          content: [{ type: 'text', text: JSON.stringify(out == null ? {} : out, null, 2) }],
          isError: false
        };
        return { jsonrpc: '2.0', id: id, result: wrapped };
      }
      return { jsonrpc: '2.0', id: id, error: { code: -32601, message: 'method not found: ' + method } };
    } catch (e) {
      return { jsonrpc: '2.0', id: id, error: { code: -32603, message: String(e && e.message || e) } };
    }
  }

  window.__mcpHandle = function (id, raw) {
    Promise.resolve(handle(raw)).then(function (resp) {
      try { Native.mcpResult(id, resp === '' || resp == null ? '' : JSON.stringify(resp)); } catch (e) { }
    }).catch(function (e) {
      try { Native.mcpResult(id, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: String(e && e.message || e) } })); } catch (x) { }
    });
  };

  function autoStart() {
    try {
      var c = (DB.cfg().dev || {}).mcp || {};
      if (!c.enabled || !window.Native || typeof Native.mcpStart !== 'function') return;
      var token = c.token || '';
      if (!token) return;
      Native.mcpStart(Number(c.port) || 8765, c.lan === true, token);
    } catch (e) { }
  }
  setTimeout(autoStart, 1500);
})();
