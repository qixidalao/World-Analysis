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
  _job: '',             // 当前 job 的站点 id（跨 job 状态隔离，0.8.1）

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
    if (typeof window !== 'undefined' && window.DevDebug && DevDebug.instrumenting && DevDebug.instrumenting()) {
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
    if (!/\.(m?js|cjs)$/i.test(entry)) throw new Error('多文件脚本入口必须是 JS 文件：' + entry);
    /* 多文件打包会重排行号，行号追踪只对单文件脚本承诺；这里明确提示一次 */
    if (typeof window !== 'undefined' && window.DevDebug && DevDebug.instrumenting && DevDebug.instrumenting() && DevDebug.lineUnsupported) {
      DevDebug.lineUnsupported('多文件脚本暂不支持精确行号追踪（仍可看阶段/函数/mark）');
    }
    const transformed = {};
    const jsonMods = {};
    const rawOf = {};
    const eng = this;
    /* JSON：打包期就先解析。合法 JSON 当模块返回对象（import d from './d.json'）；
       非法 JSON 当场带 文件名:行:列 报错，绝不留给运行期 Unexpected token ':'。 */
    for (const name of names) {
      rawOf[name] = String(files[name] == null ? '' : files[name]);
      if (!/\.json$/i.test(name)) continue;
      try { jsonMods[name] = JSON.parse(rawOf[name]); }
      catch (e) {
        const pos = eng._jsonErrorPos(rawOf[name], e);
        throw new Error('多文件脚本 JSON 解析失败（' + name + ':' + pos.line + ':' + pos.col + '）：' + ((e && e.message) || e));
      }
    }
    for (const name of names) {
      if (!/\.(m?js|cjs)$/i.test(name)) { transformed[name] = rawOf[name]; continue; }
      let src = eng._cleanModuleText(rawOf[name]);
      const exports = [];
      let metaUsed = false;
      let impN = 0;
      const line = (at) => eng._lineOf(src, at);
      /* import.meta：换成模块私有 __svMeta，避免 new Function 直接语法错误。 */
      src = eng._subCode(src, /\bimport\.meta\b/g, 'import', () => { metaUsed = true; return '__svMeta'; });
      /* 静态 import：前缀 (^|;) 让同一行第二条 import 也能改写；
         _subCode 只改代码区，字符串/注释里的 import 原样保留。 */
      src = eng._subCode(src, /(^|;)\s*import\s+([\s\S]*?)\s+from\s*['"]([^'"]+)['"]\s*/gm, 'import', (m, prefix, what, spec, at) => {
        eng._requireTop(src, at, 'import', name);
        eng._checkBundleSpec(name, spec, line(at), files);
        what = String(what || '').trim();
        if (!what) throw new Error(eng._bundleErr(name, src, at, 'import 缺少绑定'));
        const tmp = '__im' + (++impN);
        const out = ['const ' + tmp + ' = __req(' + JSON.stringify(spec) + ');'];
        if (what.startsWith('*')) {
          const ns = what.split(/\s+as\s+/)[1];
          if (!ns) throw new Error(eng._bundleErr(name, src, at, 'import * 缺少 as 名称'));
          out.push('const ' + ns + ' = ' + tmp + ';');
          return prefix + out.join(' ');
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
          if (!ns) throw new Error(eng._bundleErr(name, src, at, 'import * 缺少 as 名称'));
          out.push('const ' + ns + ' = ' + tmp + ';');
        } else if (rest.startsWith('{')) {
          const body = rest.slice(1, -1).trim();
          if (body) {
            const parts = body.split(',').map(s => s.trim()).filter(Boolean).map(p => {
              const mm = p.split(/\s+as\s+/);
              return mm.length > 1 ? mm[0].trim() + ': ' + mm[1].trim() : p;
            });
            out.push('const { ' + parts.join(', ') + ' } = ' + tmp + ';');
          }
        } else if (rest) {
          out.push('const ' + rest + ' = ' + tmp + '.default;');
        }
        return prefix + out.join(' ');
      });
      src = eng._subCode(src, /(^|;)\s*import\s*['"]([^'"]+)['"]\s*/gm, 'import', (m, prefix, spec, at) => {
        eng._requireTop(src, at, 'import', name);
        eng._checkBundleSpec(name, spec, line(at), files);
        return prefix + '__req(' + JSON.stringify(spec) + ');';
      });
      /* 动态 import()：手写括号匹配，支持 import(pick()) 这种嵌套括号。 */
      src = eng._rewriteDynamicImports(src, name, files);
      src = eng._subCode(src, /\brequire\s*\(/g, 'require', () => '__reqCjs(');
      src = eng._subCode(src, /\bmodule\.exports\s*=/g, 'module', () => '__exports.default =');
      src = eng._subCode(src, /\bexports\./g, 'exports', () => '__exports.');
      /* 再导出：* as / * / {…} from 必须排在普通 export {} 前面。 */
      src = eng._subCode(src, /(^|;)\s*export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]([^'"]+)['"]\s*/gm, 'export', (m, prefix, ns, spec, at) => {
        eng._requireTop(src, at, 'export', name);
        eng._checkBundleSpec(name, spec, line(at), files);
        return prefix + '__exports[' + JSON.stringify(ns) + '] = __req(' + JSON.stringify(spec) + ');';
      });
      src = eng._subCode(src, /(^|;)\s*export\s+\*\s+from\s*['"]([^'"]+)['"]\s*/gm, 'export', (m, prefix, spec, at) => {
        eng._requireTop(src, at, 'export', name);
        eng._checkBundleSpec(name, spec, line(at), files);
        return prefix + '(function (m, e) { if (!m || typeof m !== "object") return; for (var k in m) { if (k === "default") continue; if (!Object.prototype.hasOwnProperty.call(e, k)) e[k] = m[k]; } })(__req(' + JSON.stringify(spec) + '), __exports);';
      });
      src = eng._subCode(src, /(^|;)\s*export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*/gm, 'export', (m, prefix, list, spec, at) => {
        eng._requireTop(src, at, 'export', name);
        eng._checkBundleSpec(name, spec, line(at), files);
        const parts = String(list || '').split(',').map(s => s.trim()).filter(Boolean);
        const out = parts.map(p => {
          const mm = p.split(/\s+as\s+/);
          const orig = mm[0].trim(), alias = (mm[1] || mm[0]).trim();
          return '__exports[' + JSON.stringify(alias) + '] = __req(' + JSON.stringify(spec) + ')[' + JSON.stringify(orig) + '];';
        });
        return prefix + out.join(' ');
      });
      src = eng._subCode(src, /(^|;)\s*export\s+default\s+/gm, 'export', (m, prefix, at) => {
        eng._requireTop(src, at, 'export', name);
        return prefix + '__exports.default = ';
      });
      src = eng._subCode(src, /(^|;)\s*export\s+(async\s+)?function(\s*\*)?\s+([A-Za-z_$][\w$]*)/gm, 'export', (m, prefix, a, star, n, at) => {
        eng._requireTop(src, at, 'export', name);
        exports.push([n, n]);
        return prefix + (a || '') + 'function' + (star || ' ') + n;
      });
      src = eng._subCode(src, /(^|;)\s*export\s+class\s+([A-Za-z_$][\w$]*)/gm, 'export', (m, prefix, n, at) => {
        eng._requireTop(src, at, 'export', name);
        exports.push([n, n]);
        return prefix + 'class ' + n;
      });
      src = eng._subCode(src, /(^|;)\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm, 'export', (m, prefix, k, n, at) => {
        eng._requireTop(src, at, 'export', name);
        exports.push([n, n]);
        return prefix + k + ' ' + n;
      });
      src = eng._subCode(src, /(^|;)\s*export\s*\{([^}]*)\}\s*/gm, 'export', (m, prefix, list, at) => {
        eng._requireTop(src, at, 'export', name);
        String(list || '').split(',').forEach(x => {
          const parts = x.trim().split(/\s+as\s+/);
          if (parts[0]) exports.push([parts[0], parts[1] || parts[0]]);
        });
        return prefix;
      });
      if (metaUsed) {
        const dir = name.indexOf('/') >= 0 ? name.split('/').slice(0, -1).join('/') : '.';
        src = 'var __svMeta = ' + JSON.stringify({
          url: 'sv-bundle:///' + name.split('/').map(encodeURIComponent).join('/'),
          filename: name,
          dirname: dir
        }) + ';\n' + src;
      }
      if (exports.length) src += '\n' + exports.map(p => '__exports[' + JSON.stringify(p[1]) + '] = ' + p[0] + ';').join('\n');
      eng._precheckModule(name, src);
      transformed[name] = src;
    }
    const code = `var __files = ${JSON.stringify(transformed)};
var __json = ${JSON.stringify(jsonMods)};
var __cache = {};
var __loading = [];
var __cycles = [];
function __has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function __norm(from, req) {
  if (!req) return req;
  if (req.charAt(0) !== ".") return req;
  var parts = from.split("/"); parts.pop();
  var segs = (parts.join("/") + "/" + req).split("/");
  var out = [];
  for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (!s || s === ".") continue; if (s === "..") out.pop(); else out.push(s); }
  return out.join("/");
}
function __builtin(name, from) {
  var bare = String(name || "");
  if (bare.indexOf("node:") === 0) bare = bare.slice(5);
  var rel = from || "index.js";
  function __read(p) { var n = __norm(rel, String(p)); if (!__has(__files, n)) throw new Error("文件不存在: " + n); return __files[n]; }
  function __exists(p) { return __has(__files, __norm(rel, String(p))); }
  function __ls(p) {
    var n = __norm(rel, String(p));
    var pre = n ? n.replace(/\\/$/, "") + "/" : "";
    var out = [];
    for (var k in __files) {
      if (k.indexOf(pre) === 0) {
        var rest = k.slice(pre.length);
        if (rest && rest.indexOf("/") < 0) out.push(rest);
      }
    }
    return out;
  }
  function __stat(p) {
    var n = __norm(rel, String(p));
    if (__has(__files, n)) return { isFile: function () { return true; }, isDirectory: function () { return false; }, size: String(__files[n]).length };
    if (__ls(n).length) return { isFile: function () { return false; }, isDirectory: function () { return true; }, size: 0 };
    throw new Error("文件不存在: " + n);
  }
  if (bare === "fs" || bare === "fs/promises") {
    var sync = { readFileSync: __read, existsSync: __exists, readdirSync: __ls, statSync: __stat };
    sync.promises = {
      readFile: function (p) { return Promise.resolve().then(function () { return __read(p); }); },
      readdir: function (p) { return Promise.resolve().then(function () { return __ls(p); }); },
      stat: function (p) { return Promise.resolve().then(function () { return __stat(p); }); },
      access: function (p) { return Promise.resolve().then(function () { if (!__exists(p)) throw new Error("文件不存在: " + __norm(rel, String(p))); }); },
      writeFile: function () { return Promise.reject(new Error("bundle 虚拟文件系统只读：不支持 fs/promises.writeFile")); },
      mkdir: function () { return Promise.reject(new Error("bundle 虚拟文件系统只读：不支持 fs/promises.mkdir")); },
      rm: function () { return Promise.reject(new Error("bundle 虚拟文件系统只读：不支持 fs/promises.rm")); },
      unlink: function () { return Promise.reject(new Error("bundle 虚拟文件系统只读：不支持 fs/promises.unlink")); }
    };
    if (bare === "fs/promises") return sync.promises;
    sync.default = sync;
    return sync;
  }
  if (bare === "path") return { join: function () { var a = []; for (var i = 0; i < arguments.length; i++) a.push(String(arguments[i])); var j = a.join("/"); return __norm("x.js", j.charAt(0) === "/" ? j : "./" + j); }, resolve: function () { return this.join.apply(this, arguments); }, basename: function (p) { return String(p).split("/").pop(); }, dirname: function (p) { var a = String(p).split("/"); a.pop(); return a.join("/"); }, extname: function (p) { var b = String(p).split("/").pop(); var i = b.lastIndexOf("."); return i > 0 ? b.slice(i) : ""; } };
  return null;
}
function __jsonMod(name) {
  var parsed = __json[name];
  var jm = { default: parsed };
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) { for (var k in parsed) jm[k] = parsed[k]; }
  __cache[name] = jm;
  return jm;
}
function __load(name, from) {
  var b = __builtin(name, from); if (b) { if (!b.default) b.default = b; return b; }
  if (__cache[name]) {
    if (__loading.indexOf(name) >= 0) {
      var __cyc = __loading.slice(__loading.indexOf(name)).concat([name]).join(" -> ");
      __cycles.push(__cyc);
      try { console.warn("[sourceverse:bundle] 循环依赖：" + __cyc); } catch (e) { }
    }
    return __cache[name];
  }
  if (__has(__json, name)) return __jsonMod(name);
  if (!__has(__files, name)) {
    var cands = [name + ".js", name + ".mjs", name + ".cjs", name + ".json", name + "/index.js", name + "/index.mjs"];
    for (var ci = 0; ci < cands.length; ci++) { if (__has(__files, cands[ci])) { name = cands[ci]; break; } }
    if (__has(__json, name)) return __jsonMod(name);
  }
  if (!__has(__files, name)) throw new Error("模块不存在: " + name + "（内置仅 fs/path/fs/promises；JSON 需在文件表里）");
  if (!/\\.(m?js|cjs)$/i.test(name)) throw new Error("不是 JS 模块: " + name + "（请用 fs.readFileSync 读取，或 import 指向 .js/.json）");
  var exports = {}; __cache[name] = exports;
  var fn = new Function("__exports", "__req", "__reqCjs", __files[name]);
  function __req(s) { return __load(__norm(name, s), name); }
  function __reqCjs(s) { var m = __req(s); return m && m.default !== undefined ? m.default : m; }
  __loading.push(name);
  try { fn(exports, __req, __reqCjs); } finally { __loading.pop(); }
  return exports;
}
var __entry = __load(${JSON.stringify(entry)}, "index.js");
var __ret = __entry && (__entry.default || __entry);
if (__cycles.length) { try { if (__entry && typeof __entry === "object") __entry.__cycles = __cycles; if (__ret && typeof __ret === "object") __ret.__cycles = __cycles; } catch (e) { } }
return __ret;`;
    return code;
  },

  /* ---------- bundle 语法矩阵辅助（0.8.2）：支持或确定性报错，禁止静默错 ---------- */

  _lineOf(src, at) {
    const s = String(src == null ? '' : src);
    const n = Math.max(0, Number(at) || 0);
    let line = 1;
    for (let i = 0; i < n && i < s.length; i++) if (s.charAt(i) === '\n') line++;
    return line;
  },

  _bundleErr(name, src, at, msg) {
    return '多文件脚本 ' + name + ':' + this._lineOf(src, at) + '：' + msg;
  },

  /* import/export 声明只允许在模块顶层；嵌套在函数/块里是无效 ESM，
     这里在打包期直接报错（带文件与行号），不再改写成能跑但语义不对的代码。 */
  _requireTop(src, at, kind, name) {
    const mask = this._maskCode(src);
    let depth = 0;
    for (let i = 0; i < at && i < mask.length; i++) {
      const c = mask.charAt(i);
      if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
    }
    if (depth > 0) throw new Error(this._bundleErr(name, src, at, kind + ' 语句必须在模块顶层'));
  },

  _cleanModuleText(src) {
    let s = String(src == null ? '' : src);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    s = s.replace(/\u0000/g, '');
    if (s.slice(0, 2) === '#!') s = '//' + s.slice(2);
    return s;
  },

  /* 非法 JSON 的行列号：V8 的报错是 "position N" 或 "line L column C"，都归一成 1 基行列。 */
  _jsonErrorPos(raw, e) {
    const msg = String((e && e.message) || '');
    let m = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
    if (m) return { line: parseInt(m[1], 10), col: parseInt(m[2], 10) };
    m = /position\s+(\d+)/i.exec(msg);
    const text = String(raw == null ? '' : raw);
    if (m) {
      const before = text.slice(0, Math.max(0, parseInt(m[1], 10))).split('\n');
      return { line: before.length, col: before[before.length - 1].length + 1 };
    }
    return { line: 1, col: 1 };
  },

  /* 静态 import/export 说明符白名单：相对路径 + fs/path/fs/promises（可带 node:）；
     其余内置/第三方模块在打包期报错，绝不留给运行期 "模块不存在"。 */
  _checkBundleSpec(name, spec, line, files) {
    const s = String(spec || '');
    const bare = s.indexOf('node:') === 0 ? s.slice(5) : s;
    if (bare === 'fs' || bare === 'path' || bare === 'fs/promises') return;
    if (s.charAt(0) === '.') return;
    const cands = [s, s + '.js', s + '.mjs', s + '.cjs', s + '.json', s + '/index.js', s + '/index.mjs'];
    for (let i = 0; i < cands.length; i++) {
      if (files && files[cands[i]] != null) return;
    }
    throw new Error('多文件脚本 不支持模块 "' + s + '"（' + name + ':' + line + '）：bundle 仅支持相对路径、fs、path、fs/promises（可带 node: 前缀）');
  },

  _literalSpec(expr) {
    const t = String(expr == null ? '' : expr).trim();
    const m = /^'([^']*)'$/.exec(t) || /^"([^"]*)"$/.exec(t);
    return m ? m[1] : null;
  },

  /* 动态 import()：手写括号匹配，支持 import(pick())；字符串/注释里的 import 已被 _maskCode 排除。 */
  _rewriteDynamicImports(src, name, files) {
    let s = String(src == null ? '' : src);
    for (let guard = 0; guard < 500; guard++) {
      const mask = this._maskCode(s);
      const re = /\bimport\b/g;
      let found = null, m;
      while ((m = re.exec(mask))) {
        const at = m.index;
        const prev = at > 0 ? mask.charAt(at - 1) : '';
        if (/[\w$.]/.test(prev)) continue;
        let j = at + 6;
        while (j < mask.length && /\s/.test(mask.charAt(j))) j++;
        if (mask.charAt(j) !== '(') continue;
        found = { at: at, open: j };
        break;
      }
      if (!found) return s;
      let depth = 0, close = -1;
      for (let k = found.open; k < mask.length; k++) {
        const c = mask.charAt(k);
        if (c === '(') depth++;
        else if (c === ')') { depth--; if (depth === 0) { close = k; break; } }
      }
      if (close < 0) throw new Error(this._bundleErr(name, s, found.at, '动态 import() 括号不完整'));
      let inner = s.slice(found.open + 1, close);
      if (!inner.trim()) throw new Error(this._bundleErr(name, s, found.at, '动态 import() 参数为空'));
      inner = this._rewriteDynamicImports(inner, name, files);
      const lit = this._literalSpec(inner);
      if (lit != null) this._checkBundleSpec(name, lit, this._lineOf(s, found.at), files);
      const repl = 'Promise.resolve(__req(' + inner + '))';
      s = s.slice(0, found.at) + repl + s.slice(close + 1);
    }
    throw new Error(this._bundleErr(name, s, 0, '动态 import 改写次数过多'));
  },

  /* 每个模块体都先只编译不执行：
     - 转换后残留的 import/export → 明确报错（带文件行号）；
     - 顶层 await → 明确报错（loader 是同步 new Function，无法承载顶层 await）；
     - 其它语法错误 → 带文件名报错。 */
  _precheckModule(name, src) {
    const text = String(src == null ? '' : src);
    const mask = this._maskCode(text);
    const re = /\b(import|export)\b/g;
    let m;
    while ((m = re.exec(mask))) {
      const at = m.index;
      let j = at + m[0].length;
      while (j < mask.length && /\s/.test(mask.charAt(j))) j++;
      const next = mask.charAt(j);
      let bad = false;
      if (m[0] === 'import') {
        if (next === '(' || next === '.') bad = true;
        else if (/['"{*A-Za-z_$]/.test(next)) bad = true;
      } else {
        const rest = mask.slice(j, j + 12);
        bad = /^[{\*]/.test(next) || /^(default|const|let|var|function|class|async)\b/.test(rest);
      }
      if (!bad) continue;
      let k = at - 1;
      while (k >= 0 && /\s/.test(mask.charAt(k))) k--;
      const prev = k >= 0 ? mask.charAt(k) : '';
      /* 属性名 obj.import 与正则字面量 /export default/ 不误判 */
      if (/[\w$./]/.test(prev)) continue;
      throw new Error(this._bundleErr(name, text, at, '不支持的模块语法 ' + m[0] + '（转换后仍残留）'));
    }
    const awaitAt = mask.search(/\bawait\b/);
    try {
      new Function('__exports', '__req', '__reqCjs', text);
    } catch (e) {
      if (awaitAt >= 0) {
        throw new Error(this._bundleErr(name, text, awaitAt, '不支持顶层 await（请把 await 放进 async 函数，或改成同步逻辑）'));
      }
      throw new Error(this._bundleErr(name, text, 0, '语法错误：' + ((e && e.message) || e)));
    }
  },

  /* 把字符串/注释内容替换为等长空格（保留换行与偏移）：只用于判断 token 是否在代码区。
     模板字面量整体视为字符串（${} 里的表达式不参与改写），这是保守取舍：
     宁可少改一处，也不改坏用户字符串里的 import('./a.js')。 */
  _maskCode(src) {
    const s = String(src == null ? '' : src);
    const out = s.split('');
    let i = 0, q = '', esc = false;
    const regexKeywords = /^(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;
    /* 正则字面量 /.../flags 里的 { } 不是代码花括号：/_requireTop 用它算顶层深度，
       不掩掉的话 "/(?:\\{.../" 这类正则会让 export 被误判成「非模块顶层」。 */
    const looksRegex = function (pos) {
      let j = pos - 1;
      while (j >= 0 && /\s/.test(s.charAt(j))) j--;
      if (j < 0) return true;
      const p = s.charAt(j);
      if (/[\w$)\]]/.test(p)) {
        if (/[A-Za-z_$]/.test(p)) {
          const m = /[A-Za-z_$][\w$]*$/.exec(s.slice(Math.max(0, j - 12), j + 1));
          return !!(m && regexKeywords.test(m[0]));
        }
        return false;
      }
      return true;
    };
    while (i < s.length) {
      const c = s.charAt(i), n = s.charAt(i + 1);
      if (q) {
        if (esc) { esc = false; if (c !== '\n') out[i] = ' '; i++; continue; }
        if (c === '\\') { esc = true; out[i] = ' '; i++; continue; }
        if (c === q) { out[i] = ' '; q = ''; i++; continue; }
        if (c !== '\n') out[i] = ' ';
        i++;
        continue;
      }
      if (c === '/' && n === '/') {
        while (i < s.length && s.charAt(i) !== '\n') { out[i] = ' '; i++; }
        continue;
      }
      if (c === '/' && n === '*') {
        out[i] = ' '; out[i + 1] = ' '; i += 2;
        while (i < s.length && !(s.charAt(i) === '*' && s.charAt(i + 1) === '/')) {
          if (s.charAt(i) !== '\n') out[i] = ' ';
          i++;
        }
        if (i < s.length) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
        continue;
      }
      if (c === '/' && looksRegex(i)) {
        let k = i + 1, inCls = false, closed = -1;
        while (k < s.length && s.charAt(k) !== '\n') {
          const ch = s.charAt(k);
          if (ch === '\\') { k += 2; continue; }
          if (ch === '[') inCls = true;
          else if (ch === ']') inCls = false;
          else if (ch === '/' && !inCls) { closed = k; break; }
          k++;
        }
        if (closed > i) {
          let f = closed + 1;
          while (f < s.length && /[a-z]/i.test(s.charAt(f))) f++;
          for (let t = i; t < f; t++) { if (s.charAt(t) !== '\n') out[t] = ' '; }
          i = f;
          continue;
        }
      }
      if (c === '"' || c === "'" || c === '`') { q = c; out[i] = ' '; i++; continue; }
      i++;
    }
    return out.join('');
  },

  /* 只在代码区执行正则替换：锚点词（import/require/export/...）落在字符串或注释里时原样保留。 */
  _subCode(src, re, word, fn) {
    const s = String(src == null ? '' : src);
    const mask = this._maskCode(s);
    let out = '', last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(s))) {
      const at = word ? s.indexOf(word, m.index) : m.index;
      const inCode = at >= 0 && at < mask.length && mask.charAt(at) !== ' ' && mask.charAt(at) !== '';
      if (!inCode) { if (m[0].length === 0) re.lastIndex++; continue; }
      /* 额外把锚点词下标 at 与匹配起点传给回调：bundle 改写要用它算行号/嵌套深度。 */
      out += s.slice(last, m.index) + fn.apply(null, m.concat([at, m.index]));
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    return last ? out + s.slice(last) : s;
  },

  /* 多文件脚本：只做语法检查，不执行任何模块体（编辑器自动保存/语法检查专用）。 */
  validateBundle(files, entry) {
    const code = this.bundleCode(files, entry);
    /* bundleCode 把模块体以字符串放进 __files；new Function(code) 只编译 loader，
       不会编译模块体。这里取回每个模块体逐个只编译（不执行），
       否则入口/子模块语法错误会被漏掉，保存后到运行才炸。 */
    const m = /var __files = ([\s\S]*?);\nvar __json = /.exec(code);
    if (m) {
      let map = null;
      try { map = JSON.parse(m[1]); } catch (e) { map = null; }
      if (map) {
        for (const name in map) {
          if (!/\.(m?js|cjs)$/i.test(name)) continue;
          try { new Function('__exports', '__req', '__reqCjs', String(map[name])); }
          catch (e) { throw new Error('脚本语法错误（' + name + '）：' + e.message); }
        }
      }
    }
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
      if (files && Object.keys(files).length > 0) mod = this.compileBundle(files, entry);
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
      if (site && site.files && Object.keys(site.files).length > 0) {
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
  /* job 边界（0.8.1）：上一 job 的站点模块/模块内单例状态不能带进下一个 job。
     站点没变时保留编译缓存；站点变了只清上一站点的模块（模块对象里有脚本级状态）。 */
  beginJob(id) {
    id = String(id == null ? '' : id);
    const prev = String(this._job || '');
    if (prev && id && prev !== id) {
      try { this.invalidate(prev); } catch (e) { }
    }
    this._job = id;
    return prev;
  },
  endJob(id) {
    if (!id || String(this._job) === String(id)) this._job = '';
  },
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
    /* job 边界：切到别的站点时清掉上一站的编译模块，避免模块级状态串味。 */
    try { this.beginJob(id); } catch (e) { }
    /* 脚本侧 SV.site.* 归属本次运行的站点（不是「碰巧 App 当前选中的站点」）：
       docs/SITE-UPDATE.md —— SV.site 在 WebView 执行链里直接读写 DB。 */
    try { if (window.SV) SV.__site = String(id == null ? '' : id); } catch (e) { }
    /* 原生运行时的 sv.site.update()/applyUpdate() 没有 DB，写入落到
       <filesDir>/home/site-update/<id>.json；这里在每次运行前落库同步到站点配置。 */
    try { if (window.SiteUpdate && SiteUpdate.consumePending) SiteUpdate.consumePending(id); } catch (e) { }
    /* 超时优先级：调用方 opts.timeout > 站点 net.timeout > 脚本 net.timeout > 默认 12s。
       以前只认 opts.timeout：站点里配了 net.timeout=45s，Net 层放开了，
       但这里的 engineTimeout 仍按 12s 取消 → Python 站点首包慢就必然报"未知错误"。
       注意：timeoutMs 只管「引擎等待 + Net 请求」；旧 Python 兼容链
       （window.Py.dispatch → JsBridge.pyDispatch）另有 Java 侧固定 15s 看门狗，
       不随 site.net.timeout 放大，单次 parse 必须 <15s（docs/SCRIPT_API.md §10）。 */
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
    /* 本次 parse 输入 html 实际使用的 UA（引擎覆盖值）：会随 data.meta.ua 暴露给视图，
       让脚本自抓时能对齐，避免同一选择器遇到两套 DOM（docs/SCRIPT_API.md §10）。 */
    let usedUa = '';
    /* 相对地址（脚本返回 /path 或空串）补成绝对地址，避免脚本按域名校验时误判 */
    if (target && !/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      try {
        const base = (site && site.site) || '';
        if (base) target = new URL(target, base).href;
      } catch (e) { }
    } else if (!target) {
      try { if (site && site.site) target = String(site.site); } catch (e) { }
    }
    /* 引擎不猜意图、不按 type 做页面分发；intent 只是给脚本/运行时的提示。 */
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
    /* 登录页识别：只在「发生了重定向且目标像登录页、原地址不像」时判定，
       避免把站点首页本身就是登录页的站点误报成 auth。 */
    const loginLike = function (u) {
      return /(?:^|[\/.?_=&-])(?:login|log-in|signin|sign-in|sign_in|sso|passport|authorize|session)(?:[\/.?_=&-]|$)/i.test(String(u || ''));
    };
    const absUrl = function (u, base) {
      try { return new URL(String(u || ''), base).href; } catch (e) { return ''; }
    };
    const authStage = function (r) {
      const fu = String((r && (r.finalUrl || r.url)) || target);
      if (fu && fu !== target && loginLike(fu) && !loginLike(target)) {
        return { ok: false, error: '站点跳转到登录页，需要登录/验证后才能解析：' + fu,
          code: 'auth', stage: 'auth', status: Number(r && r.status) || 0, finalUrl: fu, url: fu, ms: Date.now() - t0 };
      }
      return null;
    };
    const fetchHtml = async function () {
      if (self._dbg) await dbg('fetch', { url: target, method: reqMethod, fn: 'fetch' });
      const fetchOnce = async function (u) {
        return engineTimeout(Net.request(reqMethod, u, netOpt), timeoutMs, '网络请求超时（' + u + '）', u);
      };
      try {
        /* 3xx 显式处理：跟随 Location 并记录 finalUrl；没有 Location 的 3xx 直接报错，
           绝不再把 302 的空 body 当页面内容喂给解析器（0.8.1 静默失败修复）。 */
        let cur = target, redirects = 0, r = null;
        for (let hop = 0; hop <= 5; hop++) {
          r = await fetchOnce(cur);
          const st = Number(r && r.status) || 0;
          if (st >= 300 && st < 400) {
            const h = (r && r.headers) || {};
            const loc = h.location || h.Location || (r && r.location) || '';
            if (!loc) {
              throw self._tag(new Error('HTTP ' + st + ' 重定向缺少 Location（' + cur + '）'), 'http');
            }
            const next = absUrl(loc, cur);
            if (!next) throw self._tag(new Error('HTTP ' + st + ' 重定向地址非法：' + loc), 'http');
            if (hop >= 5) throw self._tag(new Error('重定向次数过多（>5）：' + target), 'http');
            redirects++;
            Log.info('HTTP ' + st + ' 跟随重定向 → ' + next.slice(0, 90));
            cur = next;
            continue;
          }
          if (st >= 400) {
            throw Net.err('http', 'HTTP ' + st + ' ' + cur, { status: st, url: cur, body: r && r.txt });
          }
          r.finalUrl = String((r && r.url) || cur);
          r.redirects = redirects;
          Log.info(reqMethod + ' ' + target.slice(0, 90) + ' → ' + st + ' ' + ((r.txt || '').length) + 'B ' + (Date.now() - t0) + 'ms');
          return r;
        }
        throw self._tag(new Error('重定向次数过多（>5）：' + target), 'http');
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
          const r2 = await fetchOnce(target);
          r2.finalUrl = String((r2 && r2.url) || target);
          r2.redirects = 0;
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
    /* 解析结果 metadata：status/finalUrl/redirects/webview 是排查「302 当成功」的关键证据，
       统一挂在 data.meta，不改变原有 type/detail/cards 等字段。 */
    const attachFetchMeta = function (d, status, fu, redirects, webview, ua) {
      if (!d || typeof d !== 'object') return d;
      const prev = (d.meta && typeof d.meta === 'object') ? d.meta : {};
      d.meta = Object.assign({}, prev, {
        status: Number(status) || 0,
        finalUrl: String(fu || ''),
        redirects: Number(redirects) || 0,
        webview: !!webview,
        /* 引擎抓页 UA 覆盖值；'' = 未覆盖（系统/WebView 默认） */
        ua: String(ua == null ? '' : ua)
      });
      return d;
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
      var __hasFiles = !!(site.files && Object.keys(site.files).length);
      if (!String(site.script || '').trim() && !__hasFiles) {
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
        let fetchStatus = 0, fetchRedirects = 0, viaWeb = false;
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
        /* 旧 Python 兼容链：引擎 UA = site.ua（或全局 UA），随 meta.ua / ctx.ua 暴露 */
        usedUa = String(netOpt.headers['User-Agent'] || netOpt.headers['user-agent'] || '');
        if (html == null && !pyOffline) {
          try {
            const r = await fetchHtml();
            html = r.txt; finalUrl = r.finalUrl || r.url || target;
            fetchStatus = Number(r.status) || 0; fetchRedirects = Number(r.redirects) || 0;
            /* Cloudflare 挑战页：原生拿到了但内容不可解析，改用 WebView 再取一次 */
            if (/Just a moment|cf-chl|challenge-platform|Enable JavaScript|Attention Required|访问验证/i.test(html || '')) {
              const wr = await Net.webFetch(target, { timeout: 22000, ua: site && site.ua });
              if (wr && wr.txt) { html = wr.txt; finalUrl = wr.url || target; fetchStatus = 200; viaWeb = true; }
            }
          } catch (e) {
            /* Python 站点同样需要 WebView 兜底：example.com 的 TLS 会被 Cloudflare 重置 */
            Log.err('Python 原生抓取失败，尝试 WebView ' + String((e && e.message) || e));
            let wr = null;
            try { wr = await Net.webFetch(target, { timeout: 22000, ua: site && site.ua }); }
            catch (e2) { Log.err('WebView 抓取失败 ' + String((e2 && e2.message) || e2)); }
            if (wr && wr.txt) {
              html = wr.txt; finalUrl = wr.url || target; fetchStatus = 200; viaWeb = true;
              Log.info('WebView GET ' + target.slice(0, 90) + ' → ' + wr.txt.length + 'B');
            } else throw e;
          }
        }
        if (html == null) html = pyOffline ? ' ' : '';
        /* 登录跳转在解析前判定：302 到 /login 的空 body 绝不能进 parse。 */
        const _authPy = authStage({ finalUrl: finalUrl, status: fetchStatus, url: finalUrl });
        if (_authPy) return _authPy;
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
        attachFetchMeta(res.data, fetchStatus, finalUrl, fetchRedirects, viaWeb, usedUa);
        return { ok: true, data: res.data, ms: Date.now() - t0, py: true,
          meta: { status: fetchStatus, finalUrl: finalUrl, redirects: fetchRedirects, ua: usedUa } };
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
      /* 引擎 UA（脚本 net.ua 优先于 site.ua）；抓到的 html 与它绑定，见 docs/SCRIPT_API.md §10 */
      usedUa = String(netOpt.headers['User-Agent'] || netOpt.headers['user-agent'] || '');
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
      let fetchStatus = 0, fetchRedirects = 0;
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
          html = r.txt; finalUrl = r.finalUrl || r.url || target;
          fetchStatus = Number(r.status) || 0; fetchRedirects = Number(r.redirects) || 0;
          if (looksBlocked(html)) {
            const wr = await webFetchHtml();
            if (wr) { html = wr.txt; finalUrl = wr.url || target; fetchStatus = 200; }
          }
        } catch (e) {
          /* 原生请求 TLS/连接失败时，仍要用 WebView 兜底，而不是直接报错。 */
          Log.err('原生抓取失败，尝试 WebView ' + String((e && e.message) || e));
          const wr = await webFetchHtml(true);
          if (wr) { html = wr.txt; finalUrl = wr.url || target; fetchStatus = 200; }
          else throw e;
        }
      }
      if (html == null) html = '';
      /* 登录跳转在解析前判定：302 到 /login 的空 body 绝不能进 parse。 */
      const _authJs = authStage({ finalUrl: finalUrl, status: fetchStatus, url: finalUrl });
      if (_authJs) return _authJs;
      if (self._dbg) await dbg('response', { url: finalUrl, htmlLen: String(html || '').length, via: usedWeb ? 'webview' : 'native', fn: 'response' });
      window.CFG = (site && site.config) || {};
      /* 视图字段搬运：脚本把 render/css/html/blocks 挂在 export default 上，
     引擎把这几项搬到 parse() 的返回值上，容器侧只认 data.render / html / blocks。
     引擎不判断内容类型、不生成任何页面。 */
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
  /* 调试摘要的 empty 标记：只看当前视图契约（render / html / blocks / content 兜底），
     不再读 0.7.x 的页面分发字段（type/kind 等）。
     引擎不会用这个结果决定重抓/兜底/报错（页面归脚本 render）。 */
  const isEmptyData = function (d) {
    if (!d) return true;
    if (typeof d.render === "function") return false;
    if (d.html && String(d.html).trim()) return false;
    if (Array.isArray(d.blocks) && d.blocks.length) return false;
    const body = (d.detail && d.detail.content != null) ? d.detail.content : d.content;
    if (body != null && String(body).trim()) return false;
    return true;
  };
      if (self._dbg) await dbg('parse', { url: finalUrl, htmlLen: String(html || '').length, fn: 'parse' });
      let data;
      try {
        data = await parseHtml(html, finalUrl);
      } catch (e) {
        /* 解析抛错时才用 WebView 再抓一次（Cloudflare/登录页等）；仍失败就如实报错。 */
        if (!usedWeb && !offline) {
          const wr = await webFetchHtml();
          if (!wr) throw e;
          html = wr.txt; finalUrl = wr.url || target; fetchStatus = 200;
          data = await parseHtml(html, finalUrl);
        } else throw e;
      }
      /* 容器结构：不按「判空 → 再抓 → 通用抽取」替脚本补页面，也不因判空报错。 */
      if (self._dbg) { const _ps = dbgSum(data); _ps.fn = 'parse'; await dbg('parse-after', _ps); }
      /* 引擎不替脚本判断「内容够不够」：parse() 返回什么就交给页面容器。
         没有 render/html/blocks 时由容器显示最小空态（该站点未实现页面）。
         也不再从 HTML 里做任何通用抽取/导航树/轮播兜底。 */
      if (!data || typeof data !== 'object') {
        throw this._tag(new Error('parse() 必须返回对象；脚本没有提供页面视图'), 'parse');
      }
      if (self._dbg) { const _ps = dbgSum(data); _ps.fn = 'parse'; _ps.empty = isEmptyData(data); await dbg('parse-after', _ps); }
      /* 引擎不替脚本判断「内容够不够」：parse() 返回什么就交给页面容器。
         没有 render/html/blocks 时由容器显示最小空态（该站点未实现页面）。
         也不再从 HTML 里做任何通用抽取/导航树/轮播兜底。 */
      if (!data || typeof data !== 'object') {
        throw this._tag(new Error('parse() 必须返回对象；脚本没有提供页面视图'), 'parse');
      }
      /* 3xx/抓取事实只附加到 data.meta 与返回值 meta（排查「302 当成功」的证据），
         不改 data 的页面语义，也不生成任何页面。 */
      attachFetchMeta(data, fetchStatus, finalUrl, fetchRedirects, usedWeb, usedUa);
      return { ok: true, data, ms: Date.now() - t0, mod, webview: usedWeb, html: String(html || ''),
        meta: { status: fetchStatus, finalUrl: finalUrl, redirects: fetchRedirects, ua: usedUa } };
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
        if (node.nativeErr && String(node.nativeErr).indexOf('16KB') >= 0) {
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
        /* 原生运行时 sv.site.updateInfo() 的查询来源（docs/SITE-UPDATE.md） */
        siteUpdate: (site && site.update) || null,
      },
    };
    let res;
    try {
      res = await Runtime.dispatch(rtKind, req, Math.max(jobTimeout, 5000));
    } catch (e) {
      return this.errObj(e, { ms: Date.now() - t0, runtime: rtKind });
    }
    /* sv.site.update()/applyUpdate() 在原生运行时里写 pending 文件，这里立刻同步到站点配置 */
    try { if (window.SiteUpdate && SiteUpdate.consumePending) SiteUpdate.consumePending(id); } catch (e) { }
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
    /* UA 交接：parse 收到的 html 是引擎用 site.ua/site.net.ua 抓的；
       把同一个值挂到 view.meta.ua，容器侧 ctx.ua 与缓存/诊断都读它。 */
    try {
      if (res.view && typeof res.view === 'object') {
        const prevMeta = (res.view.meta && typeof res.view.meta === 'object') ? res.view.meta : {};
        res.view.meta = Object.assign({}, prevMeta, { ua: String(ua || '') });
      }
    } catch (e) { }
    return {
      ok: true,
      data: res.view,
      html: String(html == null ? '' : html),
      ms: (res.stats && res.stats.ms) || (Date.now() - t0),
      runtime: rtKind,
      logs: res.logs || [],
      stats: res.stats || {},
      meta: { ua: String(ua || '') }
    };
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
   新建站点脚本模板 · JavaScript（0.8.1 纯容器契约）
   ------------------------------------------------------------
   引擎只提供：容器 + 内置 API + 可选组件库。
   一级/二级/三级页面全部由脚本 render(ctx) 决定；
   脚本不提供 render 时，App 只显示「该站点未实现页面」，不会套任何模板。

   export default {
     name, site,            // 站点名与主域名
     home(),                // 首页 URL
     search(kw),            // 可选：搜索 URL
     parse(url, html),      // 必须：取数据，返回任意对象
     render(ctx),           // 必须：画页面
     css                    // 可选：站点样式
   }

   render 可以返回：
     · { html, css }   —— 整页 HTML（引擎负责挂载、绑事件、sanitize）
     · blocks 数组     —— 组件库（ctx.S / ctx.C / ctx.blocks）
     · HTML 字符串     —— 等价于 { html }
   也可以直接往 ctx.root 里画（兼容写法，异步重绘用 ctx.mount）。
   导航：ctx.open(url) 压栈；ctx.page(url) / ctx.load(url) 原地换地址。
   完整 ctx 成员表见 docs/VIEW-API.md。
   ============================================================ */

/* SITE：站点根地址。 */
const SITE = "https://example.com";

/* T()：HTML 片段 → 纯文本。 */
function T(s) {
  return String(s || "").replace(/<[^>]+>/g, " ").replace(/[ 	
]+/g, " ").trim();
}

/* abs()：相对链接补成绝对链接。 */
function abs(u, base) {
  if (!u) return "";
  if (/^https?:/i.test(u)) return u;
  if (u.slice(0, 2) === "//") return "https:" + u;
  return base + (u.charAt(0) === "/" ? u : "/" + u);
}

export default {
  name: "新站点",
  site: SITE,

  home() { return this.site + "/"; },

  search(kw) { return this.site + "/search?q=" + encodeURIComponent(String(kw || "")); },

  /* parse(url, html)：取数据。返回对象会放进 render(ctx).data。 */
  parse(url, html) {
    const base = (String(url || "").match(/^https?:\/\/[^\/]+/) || [""])[0] || SITE;
    /* 详情页示例 */
    if (/\/v\/|\/video\/|\/detail\//.test(url)) {
      const t = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];
      const og = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1];
      return { page: "item", title: T(t), pic: og ? abs(og, base) : "", url: url };
    }
    /* 列表页示例 */
    const cards = [];
    const re = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,500}?)<\/a>/g;
    let m;
    while ((m = re.exec(html)) && cards.length < 30) {
      const title = T(m[2]);
      if (!title) continue;
      cards.push({ title: title, url: abs(m[1], base) });
    }
    return { page: "list", cards: cards };
  },

  /* render(ctx)：唯一页面入口。返回 { html, css }；也可返回 blocks 或直接画 ctx.root。
     点击协议：data-u（压栈打开脚本页）/ data-page（原地换地址）。 */
  render(ctx) {
    const d = ctx.data || {};
    const cards = d.cards || d.items || [];
    const html = '<div class="ex-wrap">' +
      '<h1 class="ex-title">' + ctx.esc(d.title || "我的站点") + '</h1>' +
      '<div class="ex-list">' + cards.map(function (c) {
        return '<div class="ex-row" data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</div>';
      }).join('') + '</div></div>';
    return {
      html: html,
      css: '.ex-wrap{padding:12px}.ex-title{font-size:16px}.ex-row{padding:10px 12px;border-bottom:1px solid #333}'
    };
  }
};`;

const PY_TEMPLATE = `# ============================================================
#   新建站点脚本模板 · Python（内置 CPython，可执行）
#   ------------------------------------------------------------
#   引擎只提供容器；页面全部由脚本产出。
#   Python 脚本不能导出 JS 函数，因此用 parse() 返回：
#     {"html": "整页 HTML", "css": "站点样式"}
#   也可以返回任意数据对象——但没有 HTML 时页面会显示最小空态。
#   一级/二级/三级页面：在 HTML 里写 data-u（压栈）或 data-page（原地换地址）。
#     NAME / SITE      站点名与主域名
#     CONFIG           可选：参数声明
#     home()           首页 URL
#     search(kw)       可选：搜索 URL
#     parse(url, html) 必须：返回 {"html","css"} 或数据
#   ============================================================

NAME = "新站点"
SITE = "https://example.com"
CONFIG = []


def home():
    return SITE + "/"


def search(kw):
    from urllib.parse import quote
    return SITE + "/search?q=" + quote(str(kw or ""))


def parse(url, html):
    # 示例：从抓到的 HTML 里取标题，然后自己画整页。
    import re
    from html import escape
    m = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", html or "", re.I)
    title = re.sub(r"<[^>]+>", " ", m.group(1)).strip() if m else "我的站点"
    body = (
        '<div class="py-wrap">'
        '<h1 class="py-title">' + escape(title) + "</h1>"
        '<div class="py-row">由 Python 脚本 render 的页面</div>'
        "</div>"
    )
    return {
        "html": body,
        "css": ".py-wrap{padding:12px}.py-title{font-size:16px}.py-row{padding:10px;border:1px solid #333;border-radius:8px}",
    }`;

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
