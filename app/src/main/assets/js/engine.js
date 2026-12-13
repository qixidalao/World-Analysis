/* engine.js — JS 脚本引擎（docs/02 契约的 JS 实现）
   脚本 = 一个站点；形式：{ name, icon, site, group, tabs, home(), parse(url,html), search?(kw), fetch?(url) }
   Java/Python 后端后续接入时，同一 JSON 契约不变（docs/01 §1）。 */

/* engineTimeout — 给任意 Promise 加超时护栏。
   超时 reject 的 Error 带 code='timeout'（B 统一错误码），并且主动取消底层请求，
   避免「12 秒到了但 socket 还在跑」和「计时器泄漏」。 */
function engineTimeout(p, ms, msg, url) {
  if (!p || typeof p.then !== 'function') return Promise.resolve(p);
  const limit = Number(ms) > 0 ? Number(ms) : 12000;
  return new Promise(function (resolve, reject) {
    let done = false;
    const timer = setTimeout(function () {
      if (done) return;
      done = true;
      try { if (p && typeof p.cancel === 'function') p.cancel(); } catch (e) { }
      const err = new Error(msg || '网络请求超时');
      err.code = 'timeout';
      if (url) err.url = String(url);
      reject(err);
    }, limit);
    p.then(function (v) {
      if (done) return;
      done = true;
      try { clearTimeout(timer) } catch (e) { }
      resolve(v);
    }, function (e) {
      if (done) return;
      done = true;
      try { clearTimeout(timer) } catch (e) { }
      reject(e);
    });
  });
}
const Engine = {
  builtin: {},          // id -> source（来自 index.html 的 <script type="text/plain">）
  _mods: {},            // id -> 已编译对象

  /* ---------------- 统一错误对象（B 契约） ----------------
     run() 失败一律返回 {ok:false, error, code, trace?, status?, url?, ms?}
     错误码：timeout | dns | tls | http | connect | cancel | script | parse | py | unknown
     error/trace 保持不变（A 现有页面已在用），code 是新增字段。 */
  errorCode(e) {
    if (typeof Net !== 'undefined' && Net && Net.classify) return Net.classify(e);
    return (e && e.code) || 'unknown';
  },

  errObj(e, extra) {
    let out;
    if (typeof Net !== 'undefined' && Net && Net.errObj) out = Net.errObj(e);
    else out = { ok: false, error: (e && e.message) || String(e || '未知错误'), code: this.errorCode(e), trace: (e && e.stack) || '' };
    if (!out.code) out.code = 'unknown';
    if (extra) {
      for (const k in extra) {
        if (extra[k] === undefined || k === 'ok') continue;
        out[k] = extra[k];
      }
    }
    return out;
  },

  /* 带 code 的 Error（脚本/规则/解析类错误用，便于上层区分展示） */
  _tag(e, code) {
    try { if (e && !e.code && code) e.code = code } catch (x) { }
    return e;
  },

  init() {
    $$('script[type="text/plain"][data-script]').forEach(el => { this.builtin[el.dataset.script] = el.textContent });
    return this;
  },

  /* 取脚本源码：本地 DB 优先，其次内置 */
  source(id) {
    const s = DB.site(id);
    if (s && s.script) return s.script;
    return this.builtin[id] || '';
  },

  /* 只做语法检查，不执行脚本（编辑器专用）。
     注意：上面的 compile() 结尾是 (new Function(...))()，会**真的跑**脚本；
     编辑器如果拿它当语法检查，就等于每次检查都把用户脚本执行一遍
     （顶层 Net/DB 调用、定时器、死循环全都会发生）。这里只构造不调用。 */
  validate(src, id) {
    let s = String(src || '').trim();
    if (!s) throw this._tag(new Error('脚本为空'), 'script');
    s = s.replace(/(^|;)\s*export\s+default\s+/m, '$1var __rouDefault = ');
    s = s.replace(/(^|;)\s*export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '$1');
    s += '\n;if(!__rouDefault)__rouDefault={};return __rouDefault;';
    let reqHelp = 'const require = function (name) { throw new Error("单文件脚本不支持 require（模块 " + name + "）；请拆成多文件脚本"); };\n';
    try {
      /* 只编译，不执行（不加末尾的调用括号） */
      new Function('"use strict";\n' + reqHelp + s + '\n');
    } catch (e) {
      throw this._tag(new Error('脚本语法错误: ' + e.message), 'script');
    }
    return true;
  },

  /* 编译：去掉 export default，包进 IIFE，返回脚本对象
     @deprecated engine-v2：这里用 new Function 在 WebView 里执行用户脚本。
                 新链路在 Node 运行时里执行，本方法只服务旧引擎兼容开关。 */
  compile(src, id) {
    const raw = String(src == null ? '' : src);
    if (!raw.trim()) throw this._tag(new Error('脚本为空'), 'script');
    /* 行号追踪开启时做保守插桩（行内前缀、不增行，行号与原脚本一致）。
       未开启时保持原来的 trim 行为，零额外开销。 */
    let s = raw;
    if (window.DevDebug && DevDebug.instrumenting && DevDebug.instrumenting()) {
      s = DevDebug.instrumentSource(raw, id) || raw;
    } else {
      s = raw.trim();
    }
    s = s.replace(/(^|;)\s*export\s+default\s+/m, '$1var __rouDefault = ');
    s = s.replace(/(^|;)\s*export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '$1');
    let obj;
    try {
      s += '\n;if(!__rouDefault)__rouDefault={};if(!__rouDefault.config&&typeof CONFIG!==\'undefined\')__rouDefault.config=CONFIG;return __rouDefault;';
      /* 给编译后的用户脚本一个稳定 URL（仅用于日志/诊断定位，不再用于断点） */
      try {
        var _safeId = String(id == null ? '' : id).replace(/[^\w.-]/g, '_');
        s += '\n//# sourceURL=sv-user-' + _safeId + '.js';
      } catch (e) { }
      var reqHelp = 'const require = function (name) { throw new Error("单文件脚本不支持 require（模块 " + name + "）；请拆成多文件脚本"); };\n';
      obj = (new Function('"use strict";\n' + reqHelp + s + '\n'))();
    } catch (e) {
      throw this._tag(new Error('脚本语法错误: ' + e.message), 'script');
    }
    if (!obj || typeof obj.parse !== 'function') throw this._tag(new Error('脚本缺少 parse(url, html)'), 'script');
    obj.__id = id;
    return obj;
  },

  /* 多文件 JS：轻量打包（相对 import / export default / 命名导出）
     只生成打包后的源码，不执行；compileBundle/validateBundle 共用。
     @deprecated engine-v2：JS 站点默认走 Node 运行时（真 ESM / 真 require）。
                 本方法只服务「旧 JS 引擎（兼容）」开关（0.7.1 行为），保留一版后删除。 */
  bundleCode(files, entry) {
    files = files || {};
    const names = Object.keys(files);
    if (!names.length) throw new Error('没有文件');
    entry = entry && files[entry] ? entry : names[0];
    /* 多文件打包会重排行号，行号追踪只对单文件脚本承诺；这里明确提示一次 */
    if (window.DevDebug && DevDebug.instrumenting && DevDebug.instrumenting() && DevDebug.lineUnsupported) {
      DevDebug.lineUnsupported('多文件脚本暂不支持精确行号追踪（仍可看阶段/函数/mark）');
    }
    const transformed = {};
    for (const name of names) {
      let src = String(files[name] == null ? '' : files[name]);
      const codeFile = /\.(m?js|cjs)$/i.test(name);
      const exports = [];
      if (codeFile) {
      let impN = 0;
      src = src.replace(/^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm, (m, what, spec) => {
        what = what.trim();
        const tmp = '__im' + (++impN);
        const out = ['const ' + tmp + ' = __req(' + JSON.stringify(spec) + ');'];
        if (what.startsWith('*')) {
          const ns = what.split(/\s+as\s+/)[1];
          out.push('const ' + ns + ' = ' + tmp + ';');
          return out.join(' ');
        }
        let def = '';
        let rest = what;
        const comma = what.indexOf(',');
        if (comma >= 0 && !what.startsWith('{')) {
          def = what.slice(0, comma).trim();
          rest = what.slice(comma + 1).trim();
        }
        if (def) out.push('const ' + def + ' = ' + tmp + '.default;');
        if (rest.startsWith('*')) {
          const ns = rest.split(/\s+as\s+/)[1];
          out.push('const ' + ns + ' = ' + tmp + ';');
        } else if (rest.startsWith('{')) {
          const body = rest.slice(1, -1).trim();
          if (body) {
            const parts = body.split(',').map(s => s.trim()).filter(Boolean).map(p => {
              const mm = p.split(/\s+as\s+/);
              return mm.length > 1 ? mm[0] + ': ' + mm[1] : p;
            });
            out.push('const { ' + parts.join(', ') + ' } = ' + tmp + ';');
          }
        } else if (rest) {
          out.push('const ' + rest + ' = ' + tmp + '.default;');
        }
        return out.join(' ');
      });
      src = src.replace(/^\s*import\s+['"]([^'"]+)['"]\s*;?/gm, (m, spec) => '__req(\'' + spec + '\');');
      src = src.replace(/\bimport\s*\(([^()]*)\)/g, (m, arg) => 'Promise.resolve(__req(' + arg + '))');
      src = src.replace(/\brequire\s*\(/g, '__reqCjs(');
      src = src.replace(/\bmodule\.exports\s*=/g, '__exports.default =');
      src = src.replace(/\bexports\./g, '__exports.');
      src = src.replace(/(^|;)\s*export\s+default\s+/gm, '$1__exports.default = ');
      src = src.replace(/(^|;)\s*export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/gm, (m, p, a, n) => { exports.push([n, n]); return p + (a || '') + 'function ' + n; });
      src = src.replace(/(^|;)\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, p, k, n) => { exports.push([n, n]); return p + k + ' ' + n; });
      src = src.replace(/(^|;)\s*export\s*\{([^}]+)\}\s*;?/gm, (m, prefix, list) => {
        list.split(',').forEach(x => {
          const parts = x.trim().split(/\s+as\s+/);
          if (parts[0]) exports.push([parts[0], parts[1] || parts[0]]);
        });
        return prefix;
      });
      if (exports.length) src += '\n' + exports.map(p => '__exports[' + JSON.stringify(p[1]) + '] = ' + p[0] + ';').join('\n');
      }
      transformed[name] = src;
    }
    const code = 'var __files = ' + JSON.stringify(transformed) + ';\n' +
      'var __cache = {};\n' +
      'function __norm(from, req) {\n' +
      '  if (!req) return req;\n' +
      '  if (req.charAt(0) !== ".") return req;\n' +
      '  var parts = from.split("/"); parts.pop();\n' +
      '  var segs = (parts.join("/") + "/" + req).split("/");\n' +
      '  var out = [];\n' +
      '  for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (!s || s === ".") continue; if (s === "..") out.pop(); else out.push(s); }\n' +
      '  return out.join("/");\n' +
      '}\n' +
      'function __builtin(name, from) {\n' +
      '  if (name === "fs") return { readFileSync: function (p) { var n = __norm(from || "index.js", String(p)); if (!__files[n]) throw new Error("文件不存在: " + n); return __files[n]; }, existsSync: function (p) { return !!__files[__norm(from || "index.js", String(p))]; }, readdirSync: function (p) { var n = __norm(from || "index.js", String(p)); var pre = n ? n.replace(/\\/$/, "") + "/" : ""; var out = []; for (var k in __files) { if (k.indexOf(pre) === 0) { var rest = k.slice(pre.length); if (rest && rest.indexOf("/") < 0) out.push(rest); } } return out; } };\n' +
      '  if (name === "path") return { join: function () { var a = []; for (var i = 0; i < arguments.length; i++) a.push(String(arguments[i])); var j = a.join("/"); return __norm("x.js", j.charAt(0) === "/" ? j : "./" + j); }, resolve: function () { return this.join.apply(this, arguments); }, basename: function (p) { return String(p).split("/").pop(); }, dirname: function (p) { var a = String(p).split("/"); a.pop(); return a.join("/"); }, extname: function (p) { var b = String(p).split("/").pop(); var i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; } };\n' +
      '  return null;\n' +
      '}\n' +
      'function __load(name, from) {\n' +
      '  var b = __builtin(name, from); if (b) { if (!b.default) b.default = b; return b; }\n' +
      '  if (__cache[name]) return __cache[name];\n' +
      '  if (!__files[name]) {\n' +
      '    var cands = [name + ".js", name + ".mjs", name + ".cjs", name + "/index.js", name + "/index.mjs"];\n' +
      '    for (var ci = 0; ci < cands.length; ci++) { if (__files[cands[ci]]) { name = cands[ci]; break; } }\n' +
      '  }\n' +
      '  if (!__files[name]) throw new Error("模块不存在: " + name + "（内置仅 fs/path）");\n' +
      '  var exports = {}; __cache[name] = exports;\n' +
      '  var fn = new Function("__exports", "__req", "__reqCjs", __files[name]);\n' +
      '  function __req(s) { return __load(__norm(name, s), name); }\n' +
      '  function __reqCjs(s) { var m = __req(s); return m && m.default !== undefined ? m.default : m; }\n' +
      '  fn(exports, __req, __reqCjs);\n' +
      '  return exports;\n' +
      '}\n' +
      'var __entry = __load(' + JSON.stringify(entry) + ');\n' +
      'return __entry && (__entry.default || __entry);';
    return code;
  },

  /* 多文件脚本：只做语法检查，不执行任何模块体（编辑器自动保存/语法检查专用）。 */
  validateBundle(files, entry) {
    const code = this.bundleCode(files, entry);
    try {
      /* 只编译，不加末尾调用括号：模块体不会被执行 */
      new Function(code);
    } catch (e) {
      throw new Error('脚本语法错误: ' + e.message);
    }
    return true;
  },

  compileBundle(files, entry, noValidate) {
    const code = this.bundleCode(files, entry);
    let obj;
    try { obj = (new Function(code))(); } catch (e) { throw new Error('脚本语法错误: ' + e.message) }
    if (!noValidate && (!obj || typeof obj.parse !== 'function')) throw new Error('入口文件缺少 parse(url, html)');
    return obj;
  },

  configFromSource(src, files, entry) {
    try {
      if (files) {
        if (files['config.json']) {
          let j;
          try { j = JSON.parse(files['config.json']); } catch (e) { j = null; }
          if (Array.isArray(j)) return { ok: true, config: j };
          if (j && Array.isArray(j.config)) return { ok: true, config: j.config };
        }
        if (files['config.js'] || files['config.mjs']) {
          const nm = files['config.js'] ? 'config.js' : 'config.mjs';
          const m = this.compileBundle(files, nm, true);
          const c = (m && (m.config || m.CONFIG)) || [];
          if (Array.isArray(c) && c.length) return { ok: true, config: c };
        }
      }
      let mod;
      if (files && Object.keys(files).length > 1) mod = this.compileBundle(files, entry);
      else mod = this.compile(src);
      return { ok: true, config: (mod && mod.config) || [] };
    } catch (e) { return { ok: false, err: e.message }; }
  },

  /* 静态元数据提取：只读源码字符串，不执行、不 new Function 执行用户代码。
     覆盖 export default { name: 'x', icon: 'y', site: 'z', group: 'g' } 的字符串字面量写法；
     动态值/非字面量一律返回缺省（保留站点原有值），绝不为了读元数据运行脚本。 */
  metaFromSource(src) {
    const out = {};
    /* 先去掉注释再找 export default：脚本头部注释里常写 “export default { name, site, … }”
       的契约说明，直接正则会把注释里的例子当成真对象。 */
    const s = this._stripComments(String(src == null ? '' : src));
    const m = /\bexport\s+default\s*/.exec(s);
    if (!m) return out;
    let i = m.index + m[0].length;
    while (i < s.length && /\s/.test(s.charAt(i))) i++;
    if (s.charAt(i) !== '{') return out;
    const end = this._matchBrace(s, i);
    if (end < 0) return out;
    const want = { name: 1, icon: 1, site: 1, group: 1, runtime: 1 };
    const parts = this._splitTop(s.slice(i + 1, end));
    for (let k = 0; k < parts.length; k++) {
      const pm = /^\s*([A-Za-z_$][\w$]*)\s*:\s*(['"`])([\s\S]*)\2\s*$/.exec(parts[k]);
      if (!pm || !want[pm[1]]) continue;
      out[pm[1]] = this._unescape(pm[3]);
    }
    return out;
  },

  /* 注释替换成等长空白（保留换行与偏移）：只用于静态元数据扫描。 */
  _stripComments(src) {
    const s = String(src == null ? '' : src);
    const out = s.split('');
    let i = 0, q = '', esc = false;
    while (i < s.length) {
      const c = s.charAt(i), n = s.charAt(i + 1);
      if (q) {
        if (esc) { esc = false; i++; continue; }
        if (c === '\\') { esc = true; i++; continue; }
        if (c === q) q = '';
        i++;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { q = c; i++; continue; }
      if (c === '/' && n === '/') {
        let j = i + 2;
        while (j < s.length && s.charAt(j) !== '\n') { out[j] = ' '; j++; }
        i = j;
        continue;
      }
      if (c === '/' && n === '*') {
        let j = i + 2;
        out[i] = ' '; out[i + 1] = ' ';
        while (j < s.length && !(s.charAt(j) === '*' && s.charAt(j + 1) === '/')) {
          if (s.charAt(j) !== '\n') out[j] = ' ';
          j++;
        }
        if (j < s.length) { out[j] = ' '; out[j + 1] = ' '; }
        i = j + 2;
        continue;
      }
      i++;
    }
    return out.join('');
  },

  /* 从 start 处的 { 找到匹配的 }，跳过字符串/模板/注释。 */
  _matchBrace(s, start) {
    let depth = 0, q = '', esc = false, line = false, block = false;
    for (let i = start; i < s.length; i++) {
      const c = s.charAt(i), n = s.charAt(i + 1);
      if (line) { if (c === '\n') line = false; continue; }
      if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
      if (q) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if (c === q) q = '';
        continue;
      }
      if (c === '/' && n === '/') { line = true; i++; continue; }
      if (c === '/' && n === '*') { block = true; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (!depth) return i; }
    }
    return -1;
  },

  /* 顶层逗号切分（括号/字符串/注释内的逗号不切）。 */
  _splitTop(body) {
    const out = [];
    let start = 0, depth = 0, q = '', esc = false, line = false, block = false;
    for (let i = 0; i < body.length; i++) {
      const c = body.charAt(i), n = body.charAt(i + 1);
      if (line) { if (c === '\n') line = false; continue; }
      if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
      if (q) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if (c === q) q = '';
        continue;
      }
      if (c === '/' && n === '/') { line = true; i++; continue; }
      if (c === '/' && n === '*') { block = true; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; continue; }
      if (c === '{' || c === '[' || c === '(') depth++;
      else if (c === '}' || c === ']' || c === ')') depth = Math.max(0, depth - 1);
      else if (c === ',' && depth === 0) { out.push(body.slice(start, i)); start = i + 1; }
    }
    out.push(body.slice(start));
    return out;
  },

  _unescape(s) {
    return String(s).replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, function (m, g) {
      if (g.charAt(0) === 'u') {
        const h = g.replace(/[u{}]/g, '');
        const n = parseInt(h, 16);
        try { return String.fromCodePoint(n); } catch (e) { return ''; }
      }
      if (g.charAt(0) === 'x') return String.fromCharCode(parseInt(g.slice(1), 16) || 0);
      switch (g) {
        case 'n': return '\n'; case 'r': return '\r'; case 't': return '\t';
        case 'b': return '\b'; case 'f': return '\f'; case 'v': return '\v';
        case '0': return '\0'; case '\\': return '\\'; case "'": return "'";
        case '"': return '"'; case '`': return '`'; case '\n': return '';
        default: return g;
      }
    });
  },

  /* blocks 按钮/交互回调：JS 脚本调 mod.actions[name](args, ctx)，Python 脚本调 action_<name>(args)。
     返回 {ok, result}；result 可以是 URL 字符串、{url}、{data}（重新渲染）或任意值。 */
  async callAction(id, name, args, ctx) {
    const site = DB.site(id);
    if (site && site.type === 'py') {
      if (!window.Py || typeof Py.action !== 'function') return { ok: false, error: 'Python 运行时不可用' };
      const r = Py.action(id, name, args || {});
      if (!r || !r.ok) return { ok: false, error: (r && (r.error || r.err)) || 'Python action 失败' };
      return { ok: true, result: r.result };
    }
    try {
      const m = this.get(id);
      const f = m && m.actions && m.actions[name];
      if (typeof f !== 'function') return { ok: false, error: 'actions.' + name + ' 未定义' };
      const r = await f(args || {}, ctx || { siteId: id });
      return { ok: true, result: r };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  },

  get(id) {
    if (this._mods[id]) return this._mods[id];
    const site = DB.site(id);
    let mod;
    if (site && site.type === 'rule') {
      mod = this.ruleModule(site);
    } else {
      if (site && site.files && Object.keys(site.files).length > 1) {
        mod = this.compileBundle(site.files, site.entry);
      } else {
        const src = this.source(id);
        if (!src) throw this._tag(new Error('脚本不存在: ' + id), 'script');
        mod = this.compile(src, id);
      }
    }
    this._mods[id] = mod;
    return mod;
  },
  invalidate(id) { delete this._mods[id] },
  /* 清空所有已编译模块（清缓存 = 连脚本编译缓存一起清；下次按需重编译） */
  invalidateAll() {
    const n = Object.keys(this._mods || {}).length;
    this._mods = {};
    return n;
  },

  /* 硬解规则（docs/02 §1.5.1）：用 DOMParser + CSS 选择器执行，无需 Java/Jsoup */
  ruleModule(site) {
    let rule = site.rule;
    if (!rule) {
      try { rule = JSON.parse(site.script || '{}') } catch (e) { rule = null }
    }
    if (!rule || (!rule.list && !rule.detail)) throw this._tag(new Error('规则为空或格式不对'), 'script');
    const self = this;
    return {
      __id: site.id, __rule: rule, name: rule.name || site.name, site: rule.site || site.site,
      home() { return (rule.site || site.site || '').replace(/\/+$/, '') + (rule.home || '') },
      search(kw) {
        const tpl = (rule.search && rule.search.template) || ((rule.site || site.site) + '/search?q=**');
        return tpl.replace(/\*\*/g, encodeURIComponent(kw));
      },
      parse(url, html) { return self.ruleParse(rule, url, html) }
    };
  },

  ruleParse(rule, url, html) {
    const base = (rule.site || (String(url).match(/^https?:\/\/[^\/]+/) || [''])[0]).replace(/\/+$/, '');
    const abs = u => {
      if (!u) return '';
      if (/^https?:\/\//.test(u)) return u;
      if (u.startsWith('//')) return 'https:' + u;
      if (u.startsWith('/')) return base + u;
      return base + '/' + u;
    };
    let doc;
    try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html') } catch (e) { doc = null }
    if (!doc) throw this._tag(new Error('HTML 解析失败'), 'parse');

    const selAttr = (v, dflt) => {
      const s = String(v || '');
      const i = s.indexOf('&&');
      return i < 0 ? [s, dflt] : [s.slice(0, i), s.slice(i + 2)];
    };
    const pick = (root, v, dflt, isUrl) => {
      const [sel, attr] = selAttr(v, dflt);
      if (!sel) return '';
      let node = null;
      try { node = root.querySelector(sel) } catch (e) { return '' }
      if (!node && root.matches) { try { if (root.matches(sel)) node = root } catch (e) { } }
      if (!node) return '';
      if (attr === 'Text' || attr === 'text' || attr === '') return (node.textContent || '').replace(/\s+/g, ' ').trim();
      let val = node.getAttribute(attr) || '';
      /* meta 等标签用 content；src 取不到时也退化到 content */
      if (!val && node.getAttribute) val = node.getAttribute('content') || '';
      return isUrl ? abs(val) : String(val).trim();
    };
    const meta = name => {
      const n = doc.querySelector('meta[property="' + name + '"],meta[name="' + name + '"]');
      return n ? (n.getAttribute('content') || '') : '';
    };

    const norm = u => String(u || '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    const homeUrl = norm(((rule.site || base).replace(/\/+$/, '')) + (rule.home || ''));
    const isHome = norm(url) === homeUrl || norm(url) === norm(base);

    /* 详情优先：playRe 命中且不是站点首页时才视为详情页 */
    const det = rule.detail || {};
    let play = '';
    if (det.playRe) {
      try {
        const m = new RegExp(det.playRe, 'i').exec(String(html || ''));
        if (m) {
          play = m[1] || m[0];
          try { play = decodeURIComponent(play) } catch (e) { }
        }
      } catch (e) { }
    }
    if (play && det.playFrom !== 'js' && !isHome) {
      let title = pick(doc, det.title, 'Text') || meta('og:title') || (doc.title || '');
      let pic = pick(doc, det.pic, 'src', true) || meta('og:image');
      return {
        type: 'detail', detail: {
          title: String(title).replace(/\s*[-–—|].*$/, '').trim(), pic: pic,
          desc: meta('description'), play: abs(play), kind: 'video', episodes: [], tags: []
        }
      };
    }

    /* 列表 */
    const list = rule.list || {};
    const items = [];
    if (list.item) {
      const scope = list.container ? (doc.querySelector(list.container) || doc) : doc;
      let nodes = [];
      try { nodes = Array.from(scope.querySelectorAll(list.item)) } catch (e) { nodes = [] }
      nodes.forEach(n => {
        const title = pick(n, list.title, 'Text');
        const href = pick(n, list.url, 'href', true);
        if (!title || !href) return;
        items.push({ title, pic: pick(n, list.pic, 'src', true), desc: pick(n, list.desc, 'Text'), url: href });
      });
    }
    if (!items.length) throw this._tag(new Error('规则没匹配到任何条目（检查容器/条目选择器）'), 'parse');

    if (isHome) {
      return { type: 'home', heroes: [], cats: [], sections: [{ title: rule.name || '推荐', cards: items, more: '' }] };
    }
    let title = '';
    try { title = decodeURIComponent(String(url).split('?')[0].split('/').pop() || '') } catch (e) { }
    return { type: 'list', title: title || (rule.name || '列表'), cards: items };
  },

  /* 脚本清单（P-04）：DB 站点 + 内置（未落库时） */
  list() {
    const db = DB.sites();
    const seen = new Set(db.map(s => s.id));
    const out = db.map(s => ({ id: s.id, name: s.name, type: s.type || 'js', site: s.site, icon: s.icon, enabled: s.enabled !== false, lines: (s.script || this.builtin[s.id] || '').split('\n').length }));
    for (const id in this.builtin) if (!seen.has(id)) out.push({ id, name: id, type: 'js', builtin: true, enabled: false, lines: this.builtin[id].split('\n').length });
    return out;
  },

  /* 统一执行入口（对齐 docs/02 §2 dispatch）
     opts: {html, site, timeout, signal}
       成功 → {ok:true, data, ms, py?, mod?}
       失败 → {ok:false, error, code, trace?, status?, url?, ms}
     opts.signal（AbortSignal）：页面切走时中止 GET，返回 code='cancel'，不再空等 12 秒。
     opts.timeout：毫秒，默认 12000。
     py 站点：优先走 Java 的 Native.pyDispatch（APK 内置 Chaquopy 时才有），否则退回 JS 脚本 */
  async run(id, url, opts = {}) {
    const t0 = Date.now();
    const self = this;
    /* 行号追踪开启时强制重新编译：避免拿到调试开启前缓存的未插桩模块。
       关闭时完全跳过（零开销）。 */
    if (window.DevDebug && DevDebug.instrumenting && DevDebug.instrumenting()) {
      try { this.invalidate(id); } catch (e) { }
    }
    /* 阶段调试：只有 DevDebug 开启时 this._dbg 才存在；关闭时这里只是一次属性判断 */
    const dbg = function (name, info) { return self._dbg ? self._dbg(name, info) : Promise.resolve('pass'); };
    const dbgSum = function (d) {
      try { return (window.DevDebug && DevDebug.summarize) ? DevDebug.summarize(d) : {}; }
      catch (e) { return {}; }
    };
    const site = DB.site(id);
    /* 超时优先级：调用方 opts.timeout > 站点 net.timeout > 脚本 net.timeout > 默认 12s。
       以前只认 opts.timeout：站点里配了 net.timeout=45s，Net 层放开了，
       但这里的 engineTimeout 仍按 12s 取消 → Python 站点首包慢就必然报"未知错误"。 */
    const _siteNet = (site && site.net) || {};
    /* engine-v2：先决定运行时。走原生运行时时绝不能调用 Engine.get()——
       那会在 WebView 里 new Function 执行用户脚本，违背「WebView 只渲染」。 */
    const _rtKind = (typeof Runtime !== 'undefined' && Runtime && typeof Runtime.pick === 'function')
      ? Runtime.pick(site, opts) : 'webview';
    let _mod0 = null;
    if (_rtKind === 'webview') {
      try { _mod0 = this.get(id); } catch (e) { }
    }
  const _scriptNet0 = (_mod0 && (_mod0.net || (_mod0.meta && _mod0.meta.net))) || {};
    const _cfgTimeout = Number(_siteNet.timeout || _scriptNet0.timeout || 0);
    const timeoutMs = Number(opts.timeout) > 0
      ? Number(opts.timeout)
      : (_cfgTimeout > 0 ? _cfgTimeout + 5000 : 12000);
    if (opts.signal && opts.signal.aborted) {
      return this.errObj({ code: 'cancel', message: '请求已取消（页面已离开）' }, { ms: 0 });
    }
    let netOpt = { site: opts.site || id, headers: Net.headersFor(opts.site || id) };
    if (opts.signal) netOpt.signal = opts.signal;
    let target = String(url == null ? '' : url);
    /* 相对地址（脚本返回 /path 或空串）补成绝对地址，避免脚本按域名校验时误判 */
    if (target && !/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      try {
        const base = (site && site.site) || '';
        if (base) target = new URL(target, base).href;
      } catch (e) { }
    } else if (!target) {
      try { if (site && site.site) target = String(site.site); } catch (e) { }
    }
    const wantIntent = opts.intent || '';
    /* engine-v2：不回归优先。
       默认（兼容模式开启）_rtKind='webview'，走下方 0.7.1 原路径；
       站点显式 runtime:'node'/'python' 或关闭兼容模式时才进原生运行时。
       原生运行时失败 → 本次请求自动回退旧引擎并 toast，不让页面白屏/空列表。 */
    if (_rtKind !== 'webview') {
      const rr = await this._runRuntime(id, site, target, opts, _rtKind, timeoutMs, t0);
      if (rr.ok) return rr;
      this._fallbackFromRuntime(id, _rtKind, rr);
      try { _mod0 = this.get(id); } catch (e) { }
    } else if (typeof Runtime !== 'undefined' && Runtime && Runtime.legacyEnabled && Runtime.legacyEnabled()) {
      this._warnLegacy(id);
    }
    let reqMethod = 'GET';   /* 脚本 net.method 可覆盖（下方 try 块里赋值） */
    const fetchHtml = async function () {
      if (self._dbg) await dbg('fetch', { url: target, method: reqMethod, fn: 'fetch' });
      try {
        const r = await engineTimeout(Net.request(reqMethod, target, netOpt), timeoutMs, '网络请求超时（' + target + '）', target);
        Log.info(reqMethod + ' ' + target.slice(0, 90) + ' → ' + r.status + ' ' + ((r.txt || '').length) + 'B ' + (Date.now() - t0) + 'ms');
        return r;
      } catch (e) {
        /* DoH 兜底：站点自定义 DoH（如 223.5.5.5）会把某些站点解析到连不上的 IP，
           表现为 ERR_CONNECTION_CLOSED / TIMED_OUT。关掉 DoH 直连再试一次。 */
        const cfg0 = (Net.cfg ? Net.cfg() : {}) || {};
        const msg0 = String((e && e.message) || e);
        const dohRetry = !!cfg0.doh && /CONNECTION|TIMED_OUT|SSL|ECONNRESET|unable|refused|Failed/i.test(msg0);
        if (!dohRetry) throw e;
        Log.info('DoH 疑似解析问题，关闭 DoH 重试：' + target.slice(0, 90));
        const saved0 = cfg0.doh;
        Net.config({ doh: '' });
        try {
          const r2 = await engineTimeout(Net.request(reqMethod, target, netOpt), timeoutMs, '网络请求超时（' + target + '）', target);
          Log.info('DoH 重试成功 → ' + r2.status + ' ' + ((r2.txt || '').length) + 'B');
          return r2;
        } catch (e2) {
          Log.err('DoH 重试仍失败：' + String((e2 && e2.message) || e2));
          throw e2;
        } finally {
          Net.config({ doh: saved0 });
        }
      }
    };
    /* 语言自动识别：导入的 Python 脚本即使被存成 js 站点，也按 Python 执行 */
    const _src = String((site && site.script) || '');
    const looksPy = /def\s+parse\s*\(/.test(_src) && /(^|\n)\s*(?:import\s+\w|from\s+\w|NAME\s*=|SITE\s*=)/.test(_src);
    const isPy = !!site && (site.type === 'py' || looksPy);
    if (isPy) {
      /* @deprecated engine-v2：Python 站点默认走统一协议（Runtime.dispatch → runtime_server）。
         这一段只服务「旧 JS 引擎（兼容）」开关或降级回退，保留一版后删除。 */
      /* Python 站点：源码在 DB（用户在 P-05 编辑）→ 落到 filesDir/py/<id>.py → Native.pyDispatch */
      if (!window.Py || !window.Py.available()) {
        return { ok: false, error: 'Python 运行时未内置（请安装 with-python 包，或用 build.ps1 -WithPython 出包）', code: 'py', trace: '', ms: Date.now() - t0, py: true };
      }
      if (!String(site.script || '').trim()) {
        return { ok: false, error: 'Python 脚本为空：请重新导入或编辑保存', code: 'py', trace: '', ms: Date.now() - t0, py: true };
      }
      try {
        if (site.script) {
          /* 去掉导入/粘贴带进来的 BOM 与 NUL：Python 会报
             「encoding not supported …」或 source contains null bytes */
          const cleanSrc = String(site.script).replace(/^\uFEFF+/, '').replace(/\u0000/g, '');
          const w = await window.Py.put(id, cleanSrc);
          if (!w || !w.ok) throw this._tag(new Error('脚本落盘失败：' + ((w && w.err) || '')), 'py');
        }
        let html = opts.html;
        let finalUrl = target;
        /* Python 脚本可写 OFFLINE = True；示例/离线数据包不请求网络。
           dispatch 用空 html 会自行 fetch，所以这里传一个空格哨兵，只走 parse。 */
        let pySource = String(site.script || '');
        if (site.files) Object.keys(site.files).forEach(function (k) { pySource += '\n' + String(site.files[k] || '') });
        const pyOffline = /^\s*OFFLINE\s*=\s*True\b/m.test(pySource);
        /* Python 分支之前不认站点的 UA / 超时：bad.news 这类站点会按 UA 拒请求，
           表现为 net::ERR_CONNECTION_CLOSED 或空错误。这里在抓取前补上。 */
        try {
          if (site && site.ua) netOpt.headers["User-Agent"] = String(site.ua);
          const _pn = (site && site.net) || {};
          if (Number(_pn.timeout) > 0) netOpt.timeout = Number(_pn.timeout);
          if (_pn.headers && typeof _pn.headers === "object") Object.assign(netOpt.headers, _pn.headers);
        } catch (e) { }
        if (html == null && !pyOffline) {
          try {
            const r = await fetchHtml();
            html = r.txt; finalUrl = r.url || target;
            /* Cloudflare 挑战页：原生拿到了但内容不可解析，改用 WebView 再取一次 */
            if (/Just a moment|cf-chl|challenge-platform|Enable JavaScript|Attention Required|访问验证/i.test(html || '')) {
              const wr = await Net.webFetch(target, { timeout: 22000, ua: site && site.ua });
              if (wr && wr.txt) { html = wr.txt; finalUrl = wr.url || target; }
            }
          } catch (e) {
            /* Python 站点同样需要 WebView 兜底：example.com 的 TLS 会被 Cloudflare 重置 */
            Log.err('Python 原生抓取失败，尝试 WebView ' + String((e && e.message) || e));
            let wr = null;
            try { wr = await Net.webFetch(target, { timeout: 22000, ua: site && site.ua }); }
            catch (e2) { Log.err('WebView 抓取失败 ' + String((e2 && e2.message) || e2)); }
            if (wr && wr.txt) {
              html = wr.txt; finalUrl = wr.url || target;
              Log.info('WebView GET ' + target.slice(0, 90) + ' → ' + wr.txt.length + 'B');
            } else throw e;
          }
        }
        if (html == null) html = pyOffline ? ' ' : '';
        if (self._dbg) await dbg('response', { url: finalUrl, htmlLen: String(html || '').length, py: true, via: 'native', fn: 'response' });
        try { window.Py.info(true); } catch (e) { }
        if (site && site.files && window.Py.putFiles) {
          try { await window.Py.putFiles(id, site.files, site.entry); } catch (e) { }
        }
        try { await window.Py.setConfig(id, (site && site.config) || {}); } catch (e) { }
        if (self._dbg) await dbg('parse', { url: finalUrl, htmlLen: String(html || '').length, py: true, fn: 'dispatch' });
        const res = await window.Py.dispatch(id, finalUrl, html || (pyOffline ? ' ' : ''));
        if (!res || !res.ok) throw this._tag(new Error((res && res.err) || 'Python 执行失败'), 'py');
        if (self._dbg) { const _ps2 = dbgSum(res.data); _ps2.fn = 'dispatch'; _ps2.py = true; await dbg('parse-after', _ps2); }
        return { ok: true, data: res.data, ms: Date.now() - t0, py: true };
      } catch (e) {
        if (self._dbg) { try { await dbg('error', { message: String((e && e.message) || e).slice(0, 200), py: true, fn: 'error' }); } catch (_) { } }
        Log.err('Python 解析失败 ' + id + ': ' + ((e && e.message) || e));
        return this.errObj(e, { ms: Date.now() - t0, py: true });
      }
    }
    try {
      const mod = this.get(id);
      /* 运行时请求参数：脚本 net 覆盖站点配置，不再把 UA/代理/超时写进 APK。 */
      const scriptNet = (mod && (mod.net || (mod.meta && mod.meta.net))) || {};
      const profileUa = scriptNet.ua || (site && site.ua) || '';
      if (site && profileUa) site.ua = profileUa;
      netOpt.headers = Object.assign({}, netOpt.headers || {}, scriptNet.headers || {});
      if (profileUa) netOpt.headers['User-Agent'] = profileUa;
      netOpt.net = Object.assign({}, (site && site.net) || {}, scriptNet);
      if (Number(scriptNet.timeout) > 0) netOpt.timeout = Number(scriptNet.timeout);
      /* 请求方法 / 请求体：脚本 net.method / net.body（对象自动 JSON），也可由站点 site.net 提供。
         默认 GET；body 存在时按内容给一个 Content-Type，脚本里的 headers 优先。 */
      const siteNetCfg = (site && site.net) || {};
      reqMethod = String(scriptNet.method || siteNetCfg.method || 'GET').toUpperCase();
      const bodyRaw = (scriptNet.body != null) ? scriptNet.body : siteNetCfg.body;
      const reqBody = (bodyRaw == null) ? '' : (typeof bodyRaw === 'string' ? bodyRaw : JSON.stringify(bodyRaw));
      netOpt.method = reqMethod;
      netOpt.body = reqBody;
      if (reqBody && !netOpt.headers['Content-Type'] && !netOpt.headers['content-type']) {
        netOpt.headers['Content-Type'] = /^\s*[\{\[]/.test(reqBody)
          ? 'application/json; charset=utf-8'
          : 'application/x-www-form-urlencoded; charset=utf-8';
      }
      /* offline/demo 解析器：首页、详情都由脚本本地返回，不请求网络。
         用于示例脚本、离线数据包和可复现测试；普通站点不设置即可。 */
      const offline = !!(mod && (mod.offline === true || mod.demo === true));
      let html = opts.html;
      let finalUrl = target;
      let usedWeb = false;
      const looksBlocked = function (h) {
        h = String(h || '');
        return !h || h.length < 240 || /Just a moment|cf-chl|challenge-platform|Enable JavaScript|Attention Required|请稍候|访问验证/i.test(h);
      };
      const webFetchHtml = async function (force) {
        if (usedWeb || offline || !Net.webFetch) return null;
        /* WebView 回退不走应用代理：普通情况下代理模式直接跳过，避免误导性失败；
           force=true 是「原生已 TLS/连接失败」的最后兜底，此时宁可直连 WebView 也要拿到页面。 */
        try {
          const gc = (typeof DB !== 'undefined' && DB.netCfg) ? DB.netCfg() : {};
          const sn = (site && site.net) || {};
          const nm = (sn.mode && sn.mode !== 'global') ? sn.mode : (gc.mode || 'direct');
          if (!force && (nm === 'proxy' || nm === 'both') && (sn.proxy || gc.proxy)) {
            Log.info('已启用代理，跳过 WebView 回退');
            return null;
          }
          if (force) Log.info('原生失败，强制 WebView 兜底（代理配置不作用于 WebView）');
        } catch (e) { }
        try {
          const wr = await Net.webFetch(target, { timeout: 22000, ua: site && site.ua });
          if (wr && wr.txt) {
            usedWeb = true;
            Log.info('WebView GET ' + target.slice(0, 90) + ' → ' + wr.txt.length + 'B');
            return wr;
          }
        } catch (e) {
          Log.err('WebView 抓取失败 ' + String((e && e.message) || e));
        }
        try {
          const cookie = Net.cookies ? Net.cookies(target) : '';
          if (cookie) {
            const h = Object.assign({}, netOpt.headers || {}, { Cookie: cookie });
            const r = await engineTimeout(Net.request('GET', target, Object.assign({}, netOpt, { headers: h })), timeoutMs, 'Cookie 重试超时', target);
            if (r && r.txt && !looksBlocked(r.txt)) {
              usedWeb = true;
              Log.info('Cookie GET ' + target.slice(0, 90) + ' → ' + r.txt.length + 'B');
              return r;
            }
          }
        } catch (e2) {
          Log.err('Cookie 重试失败 ' + String((e2 && e2.message) || e2));
        }
        return null;
      };
      if (html == null && !offline) {
        try {
          const r = await fetchHtml();
          html = r.txt; finalUrl = r.url || target;
          if (looksBlocked(html)) {
            const wr = await webFetchHtml();
            if (wr) { html = wr.txt; finalUrl = wr.url || target; }
          }
        } catch (e) {
          /* 原生请求 TLS/连接失败时，仍要用 WebView 兜底，而不是直接报错。 */
          Log.err('原生抓取失败，尝试 WebView ' + String((e && e.message) || e));
          const wr = await webFetchHtml(true);
          if (wr) { html = wr.txt; finalUrl = wr.url || target; }
          else throw e;
        }
      }
      if (html == null) html = '';
      if (self._dbg) await dbg('response', { url: finalUrl, htmlLen: String(html || '').length, via: usedWeb ? 'webview' : 'native', fn: 'response' });
      window.CFG = (site && site.config) || {};
  const isEmptyData = function (d) {
    if (!d) return true;
    /* 视图模式优先：render / html / blocks 都是脚本自己的页面，
       即使没有 type 字段也算"有内容"（Python 脚本就是直接返回 {html, css}）。 */
    if (typeof d.render === "function") return false;
    if (d.html && String(d.html).trim()) return false;
    if (Array.isArray(d.blocks) && d.blocks.length) return false;
    if (!d.type) return true;
    if (d.type === "home") return !(d.sections || []).some(function (s) { return s && s.cards && s.cards.length; });
    if (d.type === "list") return !(d.cards || []).length && !(d.cats || []).length && !(d.tags || []).length;
    if (d.type === "detail") return !(d.detail && (d.detail.play || (d.detail.blocks || []).length));
    return false;
  };
      /* 视图模式搬运：脚本把 render/css/html/blocks 挂在 export default 上，
     引擎把这几项搬到 parse() 的返回值上，browse 侧只认 data.render 即可。
     这样脚本不用改写法，引擎也不用给任何站点写特判。 */
  const attachView = function (data) {
    try {
      if (!data || !mod) return data;
      if (typeof mod.render === 'function' && typeof data.render !== 'function') data.render = mod.render.bind(mod);
      if (mod.css && !data.css) data.css = mod.css;
      if (mod.html && !data.html) data.html = mod.html;
      if (mod.styles && !data.styles) data.styles = mod.styles;
    } catch (e) { }
    return data;
  };
  const parseHtml = function (h, u) {
    return Promise.resolve(mod.parse(u, h, window.CFG)).then(function (d) { return attachView(d); });
  };
      let manualTried = false;
      const manualFetch = async function () {
        if (manualTried || offline || !Net.webOpen) return null;
        /* 不自动弹出验证窗口：自动弹窗会盖住应用，造成“卡死/变暗”。
           只有站点显式开启 net.manualAuth 时才自动探测。 */
        if (!(site && site.net && site.net.manualAuth)) return null;
        manualTried = true;
        try {
          await Net.webOpen(target);
          const cookie = Net.cookies ? Net.cookies(target) : '';
          const h = Object.assign({}, netOpt.headers || {}, cookie ? { Cookie: cookie } : {});
          const r = await engineTimeout(Net.request('GET', target, Object.assign({}, netOpt, { headers: h })), timeoutMs, '登录后重试超时', target);
          if (r && r.txt && !looksBlocked(r.txt)) {
            usedWeb = true;
            Log.info('手动验证后 GET ' + target.slice(0, 90) + ' → ' + r.txt.length + 'B');
            return r;
          }
        } catch (e) {
          Log.err('手动验证失败 ' + String((e && e.message) || e));
        }
        return null;
      };
      if (self._dbg) await dbg('parse', { url: finalUrl, htmlLen: String(html || '').length, fn: 'parse' });
      let data;
      try {
        data = await parseHtml(html, finalUrl);
      } catch (e) {
        if (!usedWeb && !offline) {
          const wr = await webFetchHtml();
          if (wr) {
            html = wr.txt; finalUrl = wr.url || target;
            data = await parseHtml(html, finalUrl);
          } else {
            const mr = await manualFetch();
            if (mr) { html = mr.txt; finalUrl = mr.url || target; data = await parseHtml(html, finalUrl); }
            else throw e;
          }
        } else throw e;
      }
      if (!usedWeb && !offline && isEmptyData(data)) {
        const wr = await webFetchHtml();
        if (wr) {
          try { data = await parseHtml(wr.txt, wr.url || target); } catch (e) { }
        }
      }
      if (self._dbg) { const _ps = dbgSum(data); _ps.fn = 'parse'; await dbg('parse-after', _ps); }
      /* 列表页的子分类：从当前页导航提取，渲染在列表上方。 */
      if (data && data.type === 'list' && !offline) {
        try {
          const doc = (typeof DOMParser !== 'undefined') ? new DOMParser().parseFromString(html, 'text/html') : null;
          const tree = this.navTree(doc, finalUrl || target) || [];
          /* 完整分类树 + 当前地址：浏览页据此渲染 1..N 级分类行 */
          data.nav = { tree: tree, url: finalUrl || target };
          /* 页面有汉堡/侧边菜单按钮时，额外给一个「☰ 全部分类」入口（通用启发式） */
          if (tree.length && doc.querySelector('[aria-controls*="menu"],[aria-controls*="sidebar"],[aria-label*="menu"],[class*="hamburger"],[class*="menu-btn"],[class*="menu-toggle"],[class*="navbar-toggler"]')) data.menuAuto = true;
          const pagePath = (function (u) { try { return new URL(u, target).pathname.replace(/\/+$/, '') || '/'; } catch (e) { return '/'; } })(finalUrl || target);
          let node = tree.find(function (x) { try { return new URL(x.url, target).pathname.replace(/\/+$/, '') === pagePath; } catch (e) { return false; } });
          if (!node) node = tree.find(function (x) { return x.url && pagePath.indexOf((function (u) { try { return new URL(u, target).pathname.replace(/\/+$/, ''); } catch (e) { return ''; } })(x.url) + '/') === 0; });
          const nextCats = (node && node.children) || [];
          if (!Array.isArray(data.cats) || !data.cats.length) data.cats = nextCats;
          else data.cats = this._fillCatChildren(data.cats, tree);
        } catch (e) { data.cats = []; }
      }
      /* 首页分类统一交给通用导航树；站点解析器只负责内容，不决定分类层级。 */
      if (data && data.type === 'home' && !offline) {
        try {
          const doc = (typeof DOMParser !== 'undefined') ? new DOMParser().parseFromString(html, 'text/html') : null;
          const tree = this.navTree(doc, finalUrl || target) || [];
          /* 完整分类树 + 当前地址：浏览页据此渲染 1..N 级分类行 */
          data.nav = { tree: tree, url: finalUrl || target };
          /* 顶级导航可由脚本声明（站点数据），层级仍由通用 navTree 提供。 */
          const tabs = (mod && mod.tabs) || [];
          const ownCats = Array.isArray(data.cats) && data.cats.length;
          if (tabs && tabs.length) {
            data.cats = tabs.map(function (t) {
              const m = tree.find(function (x) { return x.url === t.url || x.title === t.title; });
              return { title: t.title, url: t.url, children: (m && m.children) || [] };
            });
          } else if (!ownCats && tree && tree.length) data.cats = tree;
          /* 脚本只写了顶级 cats 时，用 navTree 给每一项补一层 children（多级分类） */
          if (ownCats) data.cats = this._fillCatChildren(data.cats, tree);
          /* 首页没有轮播时，用通用轮播提取补上（不影响脚本自带 heroes） */
          if (!Array.isArray(data.heroes) || !data.heroes.length) {
            const gh = this.genericHeroes(doc, finalUrl || target);
            if (gh.length) data.heroes = gh;
          }
          if (tree.length && doc.querySelector('[aria-controls*="menu"],[aria-controls*="sidebar"],[aria-label*="menu"],[class*="hamburger"],[class*="menu-btn"],[class*="menu-toggle"],[class*="navbar-toggler"]')) data.menuAuto = true;
        } catch (e) { }
      }
      if (!offline && isEmptyData(data)) {
        const mr = await manualFetch();
        if (mr) {
          try { data = await parseHtml(mr.txt, mr.url || target); } catch (e) { }
        }
      }
      if (!offline && isEmptyData(data)) {
        try {
          const g = this.genericExtract(html, finalUrl, wantIntent);
          if (g && !isEmptyData(g)) data = g;
        } catch (e) { }
      }
      if (!offline && isEmptyData(data)) {
        throw this._tag(new Error('页面已抓取但未识别到内容（HTML ' + String(html || '').length + ' 字节）；可能被反爬页/登录页拦截'), 'parse');
      }
      return { ok: true, data, ms: Date.now() - t0, mod, webview: usedWeb };
    } catch (e) {
      if (self._dbg) { try { await dbg('error', { message: String((e && e.message) || e).slice(0, 200), fn: 'error' }); } catch (_) { } }
      Log.err('解析失败 ' + (id || '') + ': ' + ((e && e.message) || e));
      return this.errObj(e, { ms: Date.now() - t0 });
    }
  },

  /* 旧引擎使用提示：同一站点 10 分钟内只记一次，避免每页刷屏。 */
  _warnLegacy(id) {
    try {
      this._legacyWarned = this._legacyWarned || {};
      const now = Date.now();
      const key = String(id || '');
      if (this._legacyWarned[key] && now - this._legacyWarned[key] < 10 * 60 * 1000) return;
      this._legacyWarned[key] = now;
      Log.add('warn', '兼容模式（legacy）：脚本在 WebView 内执行，与 0.7.1 一致；可在 设置 → 运行时 关闭', { site: key });
    } catch (e) { }
  },

  /* 原生运行时失败 → 自动回退旧引擎的提示（同站点同运行时 10 分钟内只 toast 一次）。
     文案明确原因：16KB 页 / lean 无 Node / 无 Python / 连续崩溃 / 其他错误。 */
  _fallbackFromRuntime(id, kind, rr) {
    try {
      const now = Date.now();
      this._fallbackWarned = this._fallbackWarned || {};
      const key = String(id || '') + '|' + String(kind || '');
      const code = String((rr && rr.code) || '');
      let msg;
      let st = {};
      try { st = (typeof Runtime !== 'undefined' && Runtime.status) ? Runtime.status() : {}; } catch (e) { st = {}; }
      const node = (st && st.node) || {};
      if (code === 'no-node') {
        if (node.pageSize === 16384 || node.pageSupported === false) {
          msg = '本设备 16KB 页，Node 暂不支持，已用兼容模式';
        } else {
          msg = '本安装包未带 Node（lean），已用兼容模式；需要 Node 请安装全量包';
        }
      } else if (code === 'no-python') {
        msg = '本安装包未内置 Python，已用兼容模式';
      } else if (code === 'degraded') {
        msg = 'Node 连续崩溃，已降级为兼容模式';
      } else {
        const detail = String((rr && (rr.error || rr.trace)) || '未知错误').replace(/\s+/g, ' ').slice(0, 90);
        msg = (kind === 'node' ? 'Node' : 'Python') + ' 运行失败，已回退兼容模式：' + detail;
      }
      if (this._fallbackWarned[key] && now - this._fallbackWarned[key] < 10 * 60 * 1000) return;
      this._fallbackWarned[key] = now;
      try { Log.add('warn', msg, { site: id }); } catch (e) { }
      /* degraded 由 Runtime.__rtDegraded 统一提示，避免双 toast */
      if (code !== 'degraded') {
        try { UI.toast(msg, 3200); } catch (e) { }
      }
    } catch (e) { }
  },

  /* ============================================================
     engine-v2：原生运行时执行链（Node / Python）     ------------------------------------------------------------
     统一协议见 docs/NODE_RUNTIME.md：
       RuntimeRequest  {id, op, siteId, url, html, opts:{files,entry,config,net,intent,timeoutMs}}
       RuntimeResponse {id, ok, view, logs[], stats, error:{stage,message,stack?,context?}}
     HTML 仍由前端 Net 层抓（共享 Cookie/UA/代理/WebView 兜底），
     脚本在原生运行时里执行；view 拿回现有渲染层。
     ============================================================ */
  async _runRuntime(id, site, target, opts, rtKind, timeoutMs, t0) {
    const self = this;
    const isPy = rtKind === 'python';
    const siteFiles = (site && site.files && typeof site.files === 'object') ? site.files : {};
    const files = {};
    Object.keys(siteFiles).forEach(function (k) { files[k] = siteFiles[k]; });
    let entry = String((site && site.entry) || '');
    if (!Object.keys(files).length) {
      const src = String((site && site.script) || '');
      if (!src.trim()) {
        return this.errObj({ message: '脚本为空：请重新导入或编辑保存', code: 'script' }, { ms: 0, runtime: rtKind });
      }
      entry = entry || (isPy ? 'index.py' : 'index.mjs');
      files[entry] = src;
    } else if (!entry) {
      entry = isPy ? 'index.py' : 'index.mjs';
    }
    let source = '';
    Object.keys(files).forEach(function (k) { source += '\n' + String(files[k] == null ? '' : files[k]); });
    const offline = /^\s*OFFLINE\s*=\s*True\b/m.test(source);
    const siteNet = (site && site.net) || {};
    let headers = {};
    try { headers = Net.headersFor(id) || {}; } catch (e) { headers = {}; }
    const ua = String((site && site.ua) || siteNet.ua || '');
    if (ua) headers['User-Agent'] = ua;
    if (siteNet.headers && typeof siteNet.headers === 'object') Object.assign(headers, siteNet.headers);
    let netCfg = {};
    try { netCfg = Net.cfg() || {}; } catch (e) { netCfg = {}; }
    let proxy = '';
    try {
      const mode = siteNet.mode || netCfg.mode || 'direct';
      if (mode === 'proxy' || mode === 'both') proxy = String(siteNet.proxy || netCfg.proxy || '');
    } catch (e) { }
    const net = {
      headers: headers,
      ua: ua,
      timeout: Number(siteNet.timeout || netCfg.timeout || 20) || 20,
      proxy: proxy,
    };

    let html = opts.html;
    let finalUrl = target;
    const looksBlocked = function (h) {
      h = String(h || '');
      return !h || h.length < 240 || /Just a moment|cf-chl|challenge-platform|Enable JavaScript|Attention Required|请稍候|访问验证/i.test(h);
    };
    if (html == null && !offline) {
      const reqMethod = String(siteNet.method || 'GET').toUpperCase();
      const bodyRaw = siteNet.body;
      const body = (bodyRaw == null) ? '' : (typeof bodyRaw === 'string' ? bodyRaw : JSON.stringify(bodyRaw));
      try {
        const r = await engineTimeout(
          Net.request(reqMethod, target, { headers: headers, body: body, site: id, timeout: net.timeout }),
          timeoutMs, '网络请求超时（' + target + '）', target);
        html = r.txt;
        finalUrl = r.url || target;
        if (looksBlocked(html) && Net.webFetch) {
          try {
            const wr = await Net.webFetch(target, { timeout: 22000, ua: ua });
            if (wr && wr.txt) { html = wr.txt; finalUrl = wr.url || target; }
          } catch (e) { }
        }
      } catch (e) {
        /* 原生 TLS/连接失败时用 WebView 兜底一次（与旧路径一致） */
        let wr = null;
        try { wr = Net.webFetch ? await Net.webFetch(target, { timeout: 22000, ua: ua }) : null; } catch (e2) { wr = null; }
        if (wr && wr.txt) { html = wr.txt; finalUrl = wr.url || target; }
        else {
          Log.err('原生抓取失败 ' + String((e && e.message) || e));
          return this.errObj(e, { ms: Date.now() - t0, runtime: rtKind });
        }
      }
    }
    if (html == null) html = offline ? ' ' : '';

    let jobTimeout = 60000;
    try { jobTimeout = Number((Runtime.status() || {}).jobTimeoutMs) || 60000; } catch (e) { }
    const op = (opts.intent === 'detail' || opts.intent === 'home' || opts.intent === 'list' || opts.intent === 'search')
      ? opts.intent : 'parse';
    const req = {
      id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      op: op,
      siteId: id,
      url: finalUrl || target,
      html: String(html == null ? '' : html),
      opts: {
        files: files,
        entry: entry,
        config: (site && site.config) || {},
        net: net,
        intent: opts.intent || '',
        timeoutMs: Math.max(jobTimeout, 5000),
      },
    };
    let res;
    try {
      res = await Runtime.dispatch(rtKind, req, Math.max(jobTimeout, 5000));
    } catch (e) {
      return this.errObj(e, { ms: Date.now() - t0, runtime: rtKind });
    }
    Runtime.emitLogs(rtKind, res.logs, id);
    if (!res.ok) {
      const err = res.error || {};
      Runtime.logError(rtKind, err, id);
      const code = res.code || err.stage || 'unknown';
      const out = this.errObj({ message: err.message || '原生运行时解析失败', code: code, stack: err.stack }, {
        ms: (res.stats && res.stats.ms) || (Date.now() - t0),
        runtime: rtKind,
      });
      out.code = code;
      if (err.context) out.context = err.context;
      return out;
    }
    if (res.view == null) {
      return this.errObj({ message: '运行时没有返回 view 数据', code: 'parse' }, { ms: Date.now() - t0, runtime: rtKind });
    }
    return {
      ok: true,
      data: res.view,
      ms: (res.stats && res.stats.ms) || (Date.now() - t0),
      runtime: rtKind,
      logs: res.logs || [],
      stats: res.stats || {},
    };
  },

  /* 通用 DOM 兜底：站点解析器没给出内容时，从已渲染 HTML 提取可见卡片/视频。
     不针对某个站点写死；失败返回空结构，由调用方决定是否报错。 */
  /* 通用分类树：从页面导航/筛选区提取任意层级，不写死站点和层数。
     顶层来自 nav2/nav-head/header/menu；其余导航按 URL 路径前缀挂到父节点。
     没有父路径的 /tag/ 链接归到当前页的“标签”组，作为第三级。 */
  /* 用 navTree 给脚本声明的 cats 补 children：脚本只写顶级分类也能展示多级 */
  _fillCatChildren(cats, tree) {
    const norm = function (u) {
      try { const x = new URL(String(u || ''), 'https://cat.invalid'); return x.pathname.replace(/\/+$/, ''); } catch (e) { return String(u || '').replace(/\/+$/, ''); }
    };
    const list = Array.isArray(tree) ? tree : [];
    return (cats || []).map(function (c) {
      if (!c) return c;
      if (Array.isArray(c.children) && c.children.length) return c;
      const key = norm(c.url);
      if (!key) return c;
      const m = list.find(function (n) { return n && n.url && norm(n.url) === key; });
      return (m && Array.isArray(m.children) && m.children.length) ? Object.assign({}, c, { children: m.children }) : c;
    });
  },

  navTree(doc, url) {
    if (!doc) return [];
    const base = (String(url || '').match(/^https?:\/\/[^\/]+/) || [''])[0];
    const abs = function (u) {
      u = String(u || '').trim();
      if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
      if (/^https?:\/\//i.test(u)) return u;
      if (u.indexOf('//') === 0) return 'https:' + u;
      if (u.charAt(0) === '/') return base + u;
      return base + '/' + u.replace(/^\/+/, '');
    };
    const txt = function (el) { return String(el && el.textContent || '').replace(/\s+/g, ' ').trim(); };
    const pathOf = function (u) { try { return new URL(u, base).pathname.replace(/\/+$/, '') || '/'; } catch (e) { return '/'; } };
    const skip = /^(?:首页|主页|登录|注册|更多|下一页|上一页|下载|评论|分享|收藏|搜索|设置|菜单|返回|展开|收起|广告|APP|客户端|全部|按热度|按时间|按得分|精选|排序)$/i;
    const seen = {}, records = [];
    const add = function (container, top) {
      if (!container) return;
      Array.prototype.slice.call(container.querySelectorAll('a[href]')).forEach(function (a) {
        const u = abs(a.getAttribute('href')), t = txt(a);
        if (!u || !t || t.length > 14 || skip.test(t) || /\/page-\d+|page=\d+|\/sort-|sort=|[#]/.test(u)) return;
        const path = pathOf(u);
        if (!path || path === '/' || path.length > 90) return;
        if (seen[u]) return;
        seen[u] = 1;
        records.push({ title: t, url: u, path: path, children: [], top: !!top });
      });
    };
    /* 主分类优先 nav2，其次 header/nav；nav-head 是排序筛选，不能当顶层。 */
    const top = doc.querySelector('.nav2') || doc.querySelector('header nav') || doc.querySelector('header') ||
      doc.querySelector('nav') || doc.querySelector('[class*="menu"]') || doc.querySelector('[class*="channel"]');
    add(top, true);
    Array.prototype.slice.call(doc.querySelectorAll('nav,[class*="nav"],[class*="menu"],[class*="channel"],[class*="filter"],[class*="cat"],.tabmenu,[class*="tabmenu"],[role="tablist"],aside,[class*="sidebar"],[id*="sidebar"],[class*="drawer"],[class*="offcanvas"]')).forEach(function (c) {
      if (c !== top) add(c, false);
    });
    if (!records.length) return [];
    let roots = records.filter(function (r) {
      return r.top || r.path.split('/').filter(Boolean).length <= 1;
    });
    if (!roots.length) roots = [records[0]];
    /* 顶级链接之间如果存在父子关系，只保留父级为 root。 */
    roots = roots.filter(function (r) {
      return !roots.some(function (p) {
        return p !== r && p.path && r.path.indexOf(p.path + '/') === 0;
      });
    });
    const inTree = {};
    roots.forEach(function (r) { inTree[r.url] = r; });
    const pagePath = pathOf(String(url || ''));
    const pageRoot = roots.find(function (r) { return pagePath === r.path || pagePath.indexOf(r.path + '/') === 0; }) || roots[0];
    const findParent = function (r) {
      let best = null;
      const walk = function (nodes) {
        (nodes || []).forEach(function (p) {
          if (!p || p === r || !p.path || p.path === '/') return;
          if (r.path !== p.path && r.path.indexOf(p.path + '/') === 0) {
            if (!best || p.path.length > best.path.length) best = p;
          }
          if (p.children && p.children.length) walk(p.children);
        });
      };
      walk(roots);
      return best;
    };
    const addNode = function (parent, r) {
      if (!parent || parent === r) return;
      if (parent.children.some(function (x) { return x.url === r.url || x.path === r.path; })) return;
      // 限制异常深/异常宽的导航，防止把整站地图塞进来
      let depth = 1, p = parent;
      while (p && depth < 8) { p = p._parent; depth++; }
      if (depth >= 8 || parent.children.length >= 40) return;
      r._parent = parent;
      parent.children.push({ title: r.title, url: r.url, path: r.path, children: r.children, _parent: parent });
    };
    const rest = records.filter(function (r) { return roots.indexOf(r) < 0; });
    // 先按路径短的挂，保证父节点已经进树
    rest.sort(function (a, b) { return a.path.split('/').length - b.path.split('/').length; });
    rest.forEach(function (r) {
      let parent = findParent(r);
      if (!parent && /\/tag\//i.test(r.path) && pageRoot) {
        let tag = pageRoot.children.find(function (x) { return /标签|tag/i.test(x.title); });
        if (!tag) {
          tag = { title: '标签', url: '', path: pageRoot.path + '/tag', children: [], _parent: pageRoot };
          pageRoot.children.push(tag);
          inTree[tag.url || ('tag:' + pageRoot.path)] = tag;
        }
        parent = tag;
      }
      if (!parent) parent = pageRoot;
      addNode(parent, r);
    });
    function clean(n) {
      return { title: n.title, url: n.url || '', children: (n.children || []).map(clean) };
    }
    return roots.map(clean);
  },

  /* 通用页面提取：不按站点名写死。
     目标：普通列表页/详情页即使没有专用解析器，也能出卡片与播放源。
     intent 由调用方传入：home | list | detail；缺省按 URL/结构推断。 */
  genericExtract(html, url, intent) {
    const h = String(html || '');
    const base = (String(url || '').match(/^https?:\/\/[^\/]+/) || [''])[0];
    const abs = function (u) {
      u = String(u || '').trim();
      if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
      if (/^https?:\/\//i.test(u)) return u;
      if (u.indexOf('//') === 0) return 'https:' + u;
      if (u.charAt(0) === '/') return base + u;
      return base + '/' + u.replace(/^\/+/, '');
    };
    const text = function (s) {
      return String(s || '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    };
    const attr = function (tag, name) {
      const m = new RegExp(name + '\\s*=\\s*["\\\']([^"\\\']*)["\\\']', 'i').exec(String(tag || ''));
      return m ? m[1] : '';
    };
    let doc = null;
    try { if (typeof DOMParser !== 'undefined') doc = new DOMParser().parseFromString(h, 'text/html'); } catch (e) { }
    const meta = function (prop) {
      if (doc) {
        const el = doc.querySelector('meta[property="' + prop + '"],meta[name="' + prop + '"]');
        if (el) return el.getAttribute('content') || '';
      }
      const re = new RegExp('<meta[^>]+(?:property|name)=["\\\']' + prop + '["\\\'][^>]+content=["\\\']([^"\\\']*)["\\\']', 'i');
      return (re.exec(h) || [])[1] || '';
    };
    let title = meta('og:title');
    if (!title && doc) {
      const h1 = doc.querySelector('h1');
      if (h1) title = text(h1.textContent);
    }
    if (!title) {
      const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h);
      if (tm) title = text(tm[1]).replace(/\s*[-–—|｜].*$/, '').trim();
    }
    const ogImage = meta('og:image') || meta('twitter:image');
    const ogVideo = meta('og:video') || meta('og:video:url') || meta('twitter:player:stream');

    /* JSON-LD：VideoObject / Movie / Article 的通用字段。 */
    let ld = null;
    if (doc) {
      const scripts = Array.prototype.slice.call(doc.querySelectorAll('script[type="application/ld+json"]'));
      for (let i = 0; i < scripts.length && !ld; i++) {
        try {
          const j = JSON.parse(scripts[i].textContent || '{}');
          const arr = Array.isArray(j) ? j : (j['@graph'] || [j]);
          for (let k = 0; k < arr.length; k++) {
            const x = arr[k] || {};
            const ty = String(x['@type'] || '');
            if (/VideoObject|Movie|TVEpisode|Article|NewsArticle/i.test(ty)) { ld = x; break; }
          }
        } catch (e) { }
      }
    }
    let play = '';
    let pic = ogImage;
    if (ld) {
      play = String(ld.contentUrl || ld.embedUrl || '');
      pic = pic || String(ld.thumbnailUrl || (ld.image && (ld.image.url || ld.image)) || '');
      title = title || String(ld.name || ld.headline || '');
    }
    if (!play && doc) {
      const vs = Array.prototype.slice.call(doc.querySelectorAll('video,source'));
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        const src = v.getAttribute('data-source') || v.getAttribute('src') || v.getAttribute('data-src') || '';
        if (src && !/^blob:/i.test(src)) { play = abs(src); pic = pic || abs(v.getAttribute('poster') || ''); if (play) break; }
      }
    }
    if (!play) play = ogVideo ? abs(ogVideo) : '';
    if (!play) {
      const m = /https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?/i.exec(h);
      if (m) play = m[0];
    }
    const path = String(url || '').replace(/[?#].*$/, '');
    const detailPath = /\/t\/\d+|\/video\/|\/watch\/|\/post\/\d+|\/p\/\d+/i.test(path);
    const wantDetail = intent === 'detail' || (intent !== 'home' && intent !== 'list' && detailPath);
    if (wantDetail && (play || (ld && /VideoObject|Movie/i.test(String(ld['@type'] || ''))))) {
      return { type: 'detail', detail: {
        kind: 'video', title: title || '视频', pic: pic || '', desc: meta('description') || '',
        play: play || '', url: url
      } };
    }

    /* 卡片：先看重复结构，再看普通链接；按“标题 + 图 + 重复容器”打分。 */
    const cards = [], seen = {};
    const skipText = /^(?:首页|主页|登录|注册|更多|下一页|上一页|下载|评论|分享|收藏|搜索|设置|菜单|返回|展开|收起|广告|APP|客户端|site stats|stats|统计|关于我们|联系方式|隐私政策|使用条款)$/i;
    const skipUrl = /(?:login|signin|signup|register|passport|account|user|search|tag|category|cat\/|sort|page\/|about|privacy|terms|download|share|comment|javascript|stats|statistics|domain|\/site\/|contact|dmca|faq)/i;
    const extBad = /\.(?:css|js|png|jpe?g|gif|webp|svg|ico|zip|rar|7z|pdf|apk)(?:$|\?)/i;
    const addCard = function (u, t, p, score) {
      u = abs(u);
      if (!u || !/^https?:/i.test(u) || seen[u] || extBad.test(u)) return;
      const k = u.replace(/#.*$/, '');
      if (seen[k]) return;
      const tt = String(t || '').replace(/\s+/g, ' ').trim();
      if (!tt || tt.length < 3 || tt.length > 120 || skipText.test(tt)) return;
      if (skipUrl.test(u)) return;
      if (/^https?:\/\/[^/]+\/?$/i.test(u)) return;
      const host = base.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase();
      if (host && tt.toLowerCase() === host) return;
      if (/\/(?:t|p|post|video|article|watch)\/\d+/i.test(u)) score = (score || 0) + 4;
      const old = cards.find(function (x) { return x.url === u; });
      if (old) {
        if (tt.length > old.title.length) old.title = tt;
        if (!old.pic && p) old.pic = abs(p);
        return;
      }
      seen[u] = seen[k] = 1;
      cards.push({ title: tt, url: u, pic: p ? abs(p) : '', desc: '', _score: score || 0 });
    };
    if (doc) {
      const anchors = Array.prototype.slice.call(doc.querySelectorAll('a[href]'));
      anchors.forEach(function (a) {
        const u = abs(a.getAttribute('href'));
        if (!u) return;
        const img = a.querySelector('img');
        let t = text(a.textContent) || a.getAttribute('title') || (img && (img.getAttribute('alt') || img.getAttribute('title'))) || '';
        const p = img ? (img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-echo') || '') : '';
        /* 图片链接的可见文本常常是站点名；向上找同卡片的标题链接，取更长的文本。 */
        if (t.length < 5) {
          let box = a;
          for (let up = 0; up < 3 && box; up++) {
            box = box.parentElement;
            if (!box) break;
            const cand = Array.prototype.slice.call(box.querySelectorAll('a[href]')).map(function (x) { return text(x.textContent); })
              .filter(function (x) { return x && x.length > t.length && x.length <= 120 && !/^(?:首页|更多|下载|评论|分享|Lvv2|site stats)$/i.test(x); });
            if (cand.length) { cand.sort(function (x, y) { return y.length - x.length; }); t = cand[0]; break; }
          }
        }
        let score = 1;
        const par = a.parentElement;
        if (par) {
          const cls = String(par.className || '');
          if (/(?:card|item|post|video|twi|midcol|list|entry|article|media|thumb)/i.test(cls)) score += 3;
          if (par.parentElement && par.parentElement.children && par.parentElement.children.length > 2) score += 2;
        }
        if (img) score += 2;
        if (a.getAttribute('title')) score += 1;
        if (/\d{2,}/.test(u)) score += 1;
        addCard(u, t, p, score);
      });
      /* 一些站点把标题放在容器里，链接只包图片；用容器整体文本补标题。 */
      const blocks = Array.prototype.slice.call(doc.querySelectorAll('article,li,.card,.item,.post,.video,.twi,.entry,[data-id]'));
      blocks.forEach(function (b) {
        const a = b.querySelector('a[href]');
        const img = b.querySelector('img');
        if (!a) return;
        const t = text(b.querySelector('h1,h2,h3,h4,.title,.name,.nm') ? b.querySelector('h1,h2,h3,h4,.title,.name,.nm').textContent : b.textContent);
        const p = img ? (img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-original') || '') : '';
        addCard(a.getAttribute('href'), t, p, 4);
      });
    }
    if (!cards.length) {
      const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(h)) !== null) {
        const t = text(m[2]);
        addCard(m[1], t, '', 0);
        if (cards.length >= 60) break;
      }
    }
    cards.sort(function (a, b) { return (b._score || 0) - (a._score || 0); });
    const cleanCards = cards.slice(0, 30).map(function (x) { return { title: x.title, pic: x.pic, desc: x.desc, url: x.url }; });

    /* 分类/筛选：通用导航树，任意层级。 */
    const cats = this.navTree(doc, url);
    let more = '';
    if (doc) {
      const nx = doc.querySelector('a[rel="next"],link[rel="next"]');
      if (nx) more = abs(nx.getAttribute('href'));
      if (!more) {
        const as = Array.prototype.slice.call(doc.querySelectorAll('a[href]'));
        const hit = as.find(function (a) { return /^(?:下一页|下页|next|more|更多)$/i.test(text(a.textContent)); });
        if (hit) more = abs(hit.getAttribute('href'));
      }
    }
    const listIntent = intent === 'list' || (intent !== 'home' && cleanCards.length >= 3 && /\/(?:list|page|category|cat|tag|search|sort)\b|[?&](?:page|p|cat|type)=/i.test(url));
    if (listIntent) {
      return { type: 'list', title: title || '列表', cards: cleanCards, more: more };
    }
    return {
      type: 'home', heroes: this.genericHeroes(doc, url), cats: cats.slice(0, 12),
      sections: cleanCards.length ? [{ title: '页面内容', cards: cleanCards, more: more }] : []
    };
  },

  /* 通用轮播/头图：从常见轮播容器（slider/swiper/carousel/banner/hero…）里提取
     「图片 + 链接」，不认站点名；没有容器时退回 JSON-LD 的 image/url。 */
  genericHeroes(doc, url) {
    if (!doc) return [];
    const base = (String(url || '').match(/^https?:\/\/[^\/]+/) || [''])[0];
    const abs = function (u) {
      u = String(u || '').trim();
      if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
      if (/^https?:\/\//i.test(u)) return u;
      if (u.indexOf('//') === 0) return 'https:' + u;
      if (u.charAt(0) === '/') return base + u;
      return base + '/' + u.replace(/^\/+/, '');
    };
    const avoid = /blank|placeholder|avatar|logo|icon|spacer|loading\.(?:gif|svg)|1x1/i;
    const picOf = function (n) {
      const img = n.querySelector('img');
      if (img) {
        const s = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-original') ||
          img.getAttribute('data-lazy') || img.getAttribute('data-echo') || '';
        if (s && !avoid.test(s)) return s;
        const ss = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
        if (ss) { const first = ss.split(',')[0].trim().split(/\s+/)[0]; if (first && !avoid.test(first)) return first; }
      }
      const m = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(String(n.getAttribute('style') || ''));
      if (m && m[1] && !avoid.test(m[1])) return m[1];
      const bg = n.querySelector('[style*="background"]');
      if (bg) {
        const m2 = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(bg.getAttribute('style') || '');
        if (m2 && m2[1] && !avoid.test(m2[1])) return m2[1];
      }
      return '';
    };
    const out = [], seen = {};
    const push = function (a, pic) {
      const u = abs(a.getAttribute('href') || '');
      const p = abs(pic);
      if (!u || !p || seen[u]) return;
      seen[u] = 1;
      const img = a.querySelector('img');
      const t = String(a.getAttribute('title') || a.getAttribute('aria-label') ||
        (img && img.getAttribute('alt')) || '').replace(/\s+/g, ' ').trim();
      out.push({ title: t || '', url: u, pic: p, desc: '' });
    };
    const boxes = doc.querySelectorAll('[class*="slider"],[class*="swiper"],[class*="carousel"],[class*="banner"],[class*="hero"],[class*="slide"],[class*="glide"],[class*="owl"],[class*="slick"],[id*="slider"],[id*="banner"],[id*="carousel"],[id*="hero"],.hero,.banner,.swiper,.carousel,.slider');
    Array.prototype.slice.call(boxes).slice(0, 12).forEach(function (c) {
      Array.prototype.slice.call(c.querySelectorAll('a[href]')).slice(0, 12).forEach(function (a) {
        const p = picOf(a);
        if (p) push(a, p);
      });
    });
    if (!out.length) {
      try {
        Array.prototype.slice.call(doc.querySelectorAll('script[type="application/ld+json"]')).forEach(function (s) {
          let j = null; try { j = JSON.parse(s.textContent || '{}'); } catch (e) { return; }
          const arr = Array.isArray(j) ? j : (j['@graph'] || [j]);
          arr.forEach(function (x) {
            if (!x || !x.image || !x.url) return;
            const img = typeof x.image === 'string' ? x.image : (x.image && (x.image.url || x.image[0])) || '';
            if (img) out.push({ title: String(x.name || x.headline || ''), url: abs(x.url), pic: abs(img), desc: '' });
          });
        });
      } catch (e) { }
    }
    return out.filter(function (x) { return x && x.url && x.pic; }).slice(0, 8);
  },

  config(id) {
    const site = DB.site(id);
    if (site && site.type === 'py' && window.Py) return window.Py.config(id);
    try { const m = this.get(id); return { ok: true, config: m.config || [] }; }
    catch (e) { return { ok: false, err: e.message }; }
  },

  homeUrl(id) {
    /* Python 脚本的 SITE 在脚本里；站点记录可能是导入时的旧地址。
       优先问 Python 模块的 home()，再退回 JS parser / 记录地址。 */
    try {
      const site = DB.site(id);
      if (site && site.type === 'py' && window.Py && typeof Py.homeUrl === 'function') {
        const pyHome = Py.homeUrl(id);
        if (pyHome) return pyHome;
      }
    } catch (e) { }
    try { const m = this.get(id); return m.home ? m.home() : (m.site || '') } catch (e) { return '' }
  },
  searchUrl(id, kw) {
    try {
      const m = this.get(id);
      if (m.search) return m.search(kw);
      return (m.site || '') + '/search?q=' + encodeURIComponent(kw);
    } catch (e) { return '' }
  },

  /* 新建脚本模板（P-19） */
  template(type) {
    if (type === 'rule') return RULE_TEMPLATE;
    if (type === 'py') return PY_TEMPLATE;
    return JS_TEMPLATE;
  }
};

const JS_TEMPLATE = `/* ============================================================
   新建站点脚本模板 · JavaScript
   ------------------------------------------------------------
   契约（App 只认这几项）：
     export default {
       name, site,            // 站点名与主域名（相对地址按 site 补全）
       home(),                // 返回首页 URL 字符串
       search(kw),            // 可选：返回搜索 URL 字符串
       parse(url, html)       // 必须：把 HTML 解析成下面四种结构之一
     }

   parse 返回（任选其一）：
     { type: "home",   heroes: [], cats: [], sections: [] }
     { type: "list",   title: "",  cards: [] }
     { type: "detail", detail: { title, pic, desc, play, eps, tags, blocks, content, chapters } }
     { type: "player", play: "https://…/a.m3u8" }

   卡片字段：{ title, pic, desc, url }（url 用绝对地址，或能被 base 补全的相对地址）
   更多能力：detail.blocks 组件、tryit 尝试一下、Net.request 自定义请求，见 docs/SCRIPT_API.md
   ============================================================ */

/* SITE：站点根地址。所有相对链接都基于它补全，换站点只改这一行。 */
const SITE = "https://example.com";

/* T()：把 HTML 片段转成纯文本。
   做法：去掉所有标签 → 连续空白压成一个空格 → 去首尾空格。
   用途：标题、简介这类"只要文字"的字段，避免把 <span> 之类带进 UI。 */
function T(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")              /* 去掉所有 <...> 标签 */
    .replace(/[ \t\r\n]+/g, " ")          /* 连续空白压成一个空格 */
    .trim();                                /* 去掉首尾空格 */
}

/* abs()：把相对链接补成绝对链接。
   规则：已是 http(s) 原样返回；// 开头补 https:；/ 开头接站点根；其余按 base 拼。 */
function abs(u, base) {
  if (!u) return "";                                    /* 空链接直接返回空串 */
  if (/^https?:/i.test(u)) return u;                    /* 已是绝对地址 */
  if (u.slice(0, 2) === "//") return "https:" + u;      /* 协议相对地址 */
  return base + (u[0] === "/" ? u : "/" + u);           /* 其余按 base 拼接 */
}

export default {
  /* name：站点显示名（站点列表、首页标题会用）。 */
  name: "新站点",

  /* site：主域名。home()/search() 里可直接用 this.site。 */
  site: SITE,

  /* home()：返回首页地址。打开站点时先请求它，再交给 parse()。 */
  home() {
    return this.site + "/";
  },

  /* search(kw)：返回搜索地址。kw 是用户原始输入，必须 encode。 */
  search(kw) {
    return this.site + "/search?q=" + encodeURIComponent(String(kw || ""));
  },

  /* parse(url, html)：唯一入口，必须返回四种结构之一。
     url  = 本次请求的最终地址（可能被重定向过）
     html = 服务端返回的完整 HTML 文本 */
  parse(url, html) {
    /* base：取出 "https://域名" 部分，供 abs() 补全相对链接。 */
    const m = String(url || "").match(/^https?:\/\/[^\/]+/);
    const base = m ? m[0] : SITE;

    /* ---------- 分支 1：详情页 ---------- */
    if (/\/v\/|\/video\/|\/detail\//.test(url)) {
      const t = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];                      /* 标题 HTML */
      const og = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1];      /* 封面地址 */
      return {
        type: "detail",
        detail: {
          title: T(t),                    /* 纯文本标题 */
          pic: og ? abs(og, base) : "",   /* 封面绝对地址 */
          desc: "",                       /* 简介，没有就留空 */
          play: "",                       /* 直接播放地址；没有则用 eps */
          eps: [],                        /* 剧集/分P：[{ title, url }] */
          blocks: []                      /* 需要图文混排时填组件数组 */
        }
      };
    }

    /* ---------- 分支 2：列表页 ---------- */
    if (/[?&](page|p)=|\/list\/|\/page\//.test(url)) {
      const cards = [];
      /* 一次扫出所有 <a href="…">…</a>：m[1] 是链接，m[2] 是标签内 HTML（标题常在里面）。 */
      const re = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,500}?)<\/a>/g;
      let mm;
      while ((mm = re.exec(html)) && cards.length < 20) {
        const title = T(mm[2]);
        if (!title) continue;             /* 没有文字的链接不是卡片，跳过 */
        cards.push({
          title: title,
          pic: "",                        /* 有封面就在附近再抓一个 <img src> */
          desc: "",
          url: abs(mm[1], base)
        });
      }
      return { type: "list", title: "列表", cards: cards };
    }

    /* ---------- 分支 3：首页（兜底） ---------- */
    return { type: "home", heroes: [], cats: [], sections: [] };
  }
};`;

const PY_TEMPLATE = `# ============================================================
#   新建站点脚本模板 · Python（内置 CPython，可执行）
#   ------------------------------------------------------------
#   契约（App 只认这几项）：
#     NAME / SITE      站点名与主域名
#     CONFIG           可选：参数声明，App 自动生成设置表单
#     home()           返回首页 URL
#     search(kw)       可选：返回搜索 URL
#     parse(url, html) 必须：返回 home / list / detail / player 之一
#   ============================================================

# NAME：站点显示名。
NAME = "新站点"

# SITE：站点根地址，所有相对链接基于它。
SITE = "https://example.com"

# CONFIG：参数声明列表；留空表示没有可配置项。
# 例：CONFIG = [{"key": "ua", "label": "自定义 UA", "default": ""}]
CONFIG = []


def home():
    """返回首页地址。"""
    return SITE + "/"


def search(kw):
    """返回搜索地址；kw 需要 URL 编码。"""
    from urllib.parse import quote          # 局部导入，避免无搜索需求时多加载模块
    return SITE + "/search?q=" + quote(str(kw or ""))


def parse(url, html):
    """入口函数：按 url 判断页面类型并返回对应结构。

    url  = 本次请求的最终地址
    html = 服务端返回的完整 HTML
    """
    # 首页兜底：真实脚本应在这里判断列表页/详情页并解析条目。
    return {"type": "home", "heroes": [], "cats": [], "sections": []}`;

const RULE_TEMPLATE = `{
  "_说明": "规则脚本：不写代码，只填选择器；字段留空表示不使用该规则。",
  "name": "新站点",
  "id": "new_site",
  "site": "https://example.com",
  "list": {
    "_说明": "列表页：container 是每条卡片的容器选择器，其余字段相对容器取。",
    "container": "",
    "item": "",
    "title": "",
    "pic": "",
    "url": ""
  },
  "detail": {
    "_说明": "详情页：title/pic 取元素；playRe 是从 HTML 抠播放地址的正则。",
    "title": "",
    "pic": "",
    "playRe": "",
    "playFrom": "html"
  },
  "search": {
    "_说明": "搜索地址模板，** 会被替换成关键词。",
    "template": "https://example.com/search?q=**"
  },
  "page": {
    "_说明": "分页：参数名与起始页。",
    "param": "page",
    "start": 1
  }
}`;
