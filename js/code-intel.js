/* code-intel.js — 轻量本地代码智能（不引入 LSP / Monaco）
   只做三件事：符号索引、补全候选、注释说明。 */
(function () {
  'use strict';

  var API = {
    js: {
      parse: 'parse(url, html) — 解析页面，返回站点数据',
      home: 'home() — 返回站点首页 URL',
      search: 'search(keyword) — 搜索入口（可选）',
      fetch: 'fetch(url) — 脚本自带抓取（可选）',
      CONFIG: 'CONFIG — 脚本配置字段声明',
      NAME: 'NAME — 站点名称元数据',
      SITE: 'SITE — 站点地址元数据',
      ICON: 'ICON — 站点图标元数据',
      GROUP: 'GROUP — 站点分组元数据',
      CFG: 'CFG — 运行时配置值'
    },
    py: {
      parse: 'parse(url, html) — 解析页面，返回站点数据',
      home: 'home() — 返回站点首页 URL',
      search: 'search(kw) — 搜索入口（可选）',
      fetch: 'fetch(url) — 脚本自带抓取（可选）',
      CONFIG: 'CONFIG — 脚本配置字段声明',
      NAME: 'NAME — 站点名称元数据',
      SITE: 'SITE — 站点地址元数据',
      ICON: 'ICON — 站点图标元数据',
      GROUP: 'GROUP — 站点分组元数据',
      CFG: 'CFG — 运行时配置值'
    }
  };

  var KEYWORDS = {
    js: 'const let var function return if else for while class new async await import export default true false null undefined this try catch throw switch case break continue'.split(' '),
    py: 'def class return if elif else for while import from as try except finally with lambda True False None and or not in is pass break continue yield async await'.split(' ')
  };

  function langOf(lang) { return lang === 'py' || lang === 'python' ? 'py' : 'js' }

  function cleanComment(s) {
    s = String(s || '').trim();
    s = s.replace(/^\/\*+|\*+\/$/g, '');
    s = s.replace(/^'''+|'''+$/g, '').replace(/^\"\"\"+|\"\"\"+$/g, '');
    s = s.replace(/^\s*\/\/\s?/, '').replace(/^\s*#\s?/, '').replace(/^\s*\*\s?/, '');
    return s.trim();
  }

  function inlineDoc(text, line) {
    var l = lineAt(text, line);
    var m = /(?:\/\*([\s\S]*?)\*\/|'''([\s\S]*?)'''|\"\"\"([\s\S]*?)\"\"\")/.exec(l);
    if (!m) return '';
    return cleanComment(m[1] || m[2] || m[3] || '');
  }

  function lineStarts(text) {
    var out = [0], i = 0;
    while ((i = text.indexOf('\n', i)) >= 0) { out.push(i + 1); i++; }
    return out;
  }

  function lineAt(text, line) {
    var starts = lineStarts(text);
    var s = starts[Math.max(0, line - 1)];
    var e = text.indexOf('\n', s);
    return text.slice(s, e < 0 ? text.length : e);
  }

  function collectBlock(s) {
    var m = /(?:\/\*([\s\S]*?)\*\/|'''([\s\S]*?)'''|\"\"\"([\s\S]*?)\"\"\")/.exec(String(s || ''));
    return m ? cleanComment(m[1] || m[2] || m[3] || '') : '';
  }

  function commentAfter(text, line) {
    var l = lineAt(text, line + 1).trim();
    if (!l) return '';
    if (/^(\/\/|#)/.test(l)) return cleanComment(l);
    if (/^(\/\*|'''|\"\"\")/.test(l)) {
      var buf = [];
      for (var n = line + 1; n <= line + 14; n++) {
        var x = lineAt(text, n);
        if (x === undefined) break;
        buf.push(x);
        var j = buf.join('\n');
        if (/\/\*[\s\S]*?\*\/|'''[\s\S]*?'''|\"\"\"[\s\S]*?\"\"\"/.test(j)) break;
      }
      var doc = collectBlock(buf.join('\n'));
      if (doc) return doc;
    }
    return '';
  }

  function commentBefore(text, line) {
    var buf = [];
    for (var n = line - 1; n >= 1 && n >= line - 14; n--) {
      var raw = lineAt(text, n);
      var l = String(raw || '').trim();
      if (!l) break;
      if (/^(\/\/|#|\/\*|\*|\*\/|'''|\"\"\")/.test(l)) { buf.unshift(raw); continue; }
      break;
    }
    var joined = buf.join('\n');
    var block = collectBlock(joined);
    if (block) return block;
    return buf.map(cleanComment).filter(Boolean).join(' ');
  }

  function pythonDocstring(text, line) {
    var l = lineAt(text, line + 1).trim();
    var m = /^([\'\"]{3}|[\'\"])(.*)\1/.exec(l);
    if (m && m[2]) return m[2].trim();
    if (/^[\'\"]{3}/.test(l)) {
      var buf = [];
      for (var n = line + 2; n <= line + 8; n++) {
        var x = lineAt(text, n);
        if (x === undefined) break;
        if (/[\'\"]{3}/.test(x)) { buf.push(x.replace(/[\'\"]{3}.*/, '').trim()); break; }
        buf.push(x.trim());
      }
      return buf.join(' ').trim();
    }
    return '';
  }

  function docOf(text, line, lang) {
    var after = commentAfter(text, line);
    if (!after && langOf(lang) === 'py') after = pythonDocstring(text, line);
    var before = commentBefore(text, line);
    return after || before || '';
  }

  function pushSymbol(out, text, lang, name, kind, line, col, signature) {
    if (!name || /^\d/.test(name)) return;
    out.push({
      name: name, kind: kind, line: line, col: col,
      signature: signature || name,
      doc: docOf(text, line, lang)
    });
  }

  function extractSymbols(text, lang) {
    text = String(text == null ? '' : text);
    lang = langOf(lang);
    var out = [], lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i], line = i + 1, m;
      if (lang === 'py') {
        m = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(l);
        if (m) { pushSymbol(out, text, lang, m[2], 'function', line, m[1].length, ('def ' + m[2] + '(' + m[3] + ')').trim()); continue; }
        m = /^(\s*)class\s+([A-Za-z_]\w*)/.exec(l);
        if (m) { pushSymbol(out, text, lang, m[2], 'class', line, m[1].length, ('class ' + m[2])); continue; }
        m = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(l);
        if (m) {
          var val = String(m[2] || '').trim();
          pushSymbol(out, text, lang, m[1], 'variable', line, 0, (m[1] + ' = ' + val).slice(0, 80));
          continue;
        }
      } else {
        m = /^(\s*)(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$]\w*)\s*\(([^)]*)\)/.exec(l);
        if (m) { pushSymbol(out, text, lang, m[2], 'function', line, m[1].length, ('function ' + m[2] + '(' + m[3] + ')').trim()); continue; }
        m = /^(\s*)(?:export\s+)?class\s+([A-Za-z_$]\w*)/.exec(l);
        if (m) { pushSymbol(out, text, lang, m[2], 'class', line, m[1].length, ('class ' + m[2])); continue; }
        m = /^(\s*)(?:const|let|var)\s+([A-Za-z_$]\w*)\s*=\s*(.*)$/.exec(l);
        if (m) {
          var v = String(m[3] || '').trim().replace(/;$/, '');
          pushSymbol(out, text, lang, m[2], 'variable', line, m[1].length, (m[2] + ' = ' + v).slice(0, 80));
        }
      }
    }
    return out;
  }

  function wordAt(text, pos) {
    text = String(text || '');
    pos = Math.max(0, Math.min(text.length, pos || 0));
    var a = pos, b = pos;
    while (a > 0 && /[A-Za-z0-9_$]/.test(text.charAt(a - 1))) a--;
    while (b < text.length && /[A-Za-z0-9_$]/.test(text.charAt(b))) b++;
    return { word: text.slice(a, b), start: a, end: b };
  }

  /* 粗略词法判断：光标是否在注释/字符串里。补全不应在那里弹。 */
  function inCode(text, pos, lang) {
    text = String(text || '');
    pos = Math.max(0, Math.min(text.length, pos || 0));
    lang = langOf(lang);
    if (lang === 'js') {
      var lastOpen = text.lastIndexOf('/*', pos);
      var lastClose = text.lastIndexOf('*/', pos);
      if (lastOpen > lastClose) return false;
    }
    if (lang === 'py') {
      var t1 = (text.slice(0, pos).match(/'''/g) || []).length;
      var t2 = (text.slice(0, pos).match(/\"\"\"/g) || []).length;
      if (t1 % 2 === 1 || t2 % 2 === 1) return false;
    }
    var lineStart = text.lastIndexOf('\n', pos - 1) + 1;
    var seg = text.slice(lineStart, pos);
    var quote = '';
    for (var i = 0; i < seg.length; i++) {
      var c = seg.charAt(i);
      if (quote) {
        if (c === '\\') { i++; continue; }
        if (c === quote) quote = '';
        continue;
      }
      if (lang === 'py' && c === '#') return false;
      if (lang === 'js' && c === '/' && seg.charAt(i + 1) === '/') return false;
      if (c === '"' || c === "'" || (lang === 'js' && c === '`')) quote = c;
    }
    return !quote;
  }

  /* ---- 内置模块清单缓存（api-manifest.js） ----
     清单是静态数据：按 version + 模块数做键，命中后按键只做过滤，不重建大数组。 */
  var MANIFEST_STATE = { key: '', modules: [], byName: {} };
  var MEMBER_ITEMS = {};

  function manifestState() {
    var mf = window.ApiManifest;
    if (!mf || !mf.modules) return null;
    var key = String(mf.version || '') + '#' + mf.modules.length;
    if (MANIFEST_STATE.key === key) return MANIFEST_STATE;
    var modules = [], byName = {};
    for (var i = 0; i < mf.modules.length; i++) {
      var mod = mf.modules[i] || {};
      var name = String(mod.name || '');
      if (!name) continue;
      var doc = String(mod.doc || '');
      modules.push({ label: name, name: name, detail: doc, doc: doc, kind: 'module' });
      var arr = [], ms = mod.methods || [];
      for (var j = 0; j < ms.length; j++) {
        var m = ms[j] || {};
        var label = String(m.name || '');
        if (!label) continue;
        var example = String(m.example || '');
        var info = String(m.doc || '');
        if (example) info += '\n例：' + example;
        arr.push({
          label: label, name: label,
          detail: String(m.sig || (name + '.' + label)),
          doc: info, kind: 'api', file: ''
        });
      }
      byName[name.toLowerCase()] = arr;
    }
    MANIFEST_STATE.key = key;
    MANIFEST_STATE.modules = modules;
    MANIFEST_STATE.byName = byName;
    MEMBER_ITEMS = {};
    return MANIFEST_STATE;
  }

  /* 统一的模糊匹配评分（越小越靠前）：0 完全相等 / 1 原样前缀 / 2 忽略大小写前缀 /
     3 首字母缩写（lc → LIST_CATS）/ 4 忽略分隔符的前缀（listc → LIST_CATS）/
     5 子序列（lst → LIST_CATS）/ 6 任意位置包含 / -1 不匹配。
     以前只有前三种，且 UI. 的成员路径只做前缀，所以 lis / listc / lst 都匹配不到。 */
  function matchScore(name, prefix) {
    name = String(name == null ? '' : name);
    prefix = String(prefix == null ? '' : prefix);
    if (!name) return -1;
    if (!prefix) return 1;
    if (name === prefix) return 0;
    if (name.indexOf(prefix) === 0) return 1;
    var low = name.toLowerCase(), lowP = prefix.toLowerCase();
    if (low.indexOf(lowP) === 0) return 2;
    var parts = name.split(/[_\-\s]+|(?=[A-Z])/).filter(Boolean);
    var initials = parts.map(function (w) { return w.charAt(0).toLowerCase(); }).join('');
    if (initials && initials.indexOf(lowP) === 0) return 3;
    var compact = low.replace(/[_\-\s]+/g, '');
    var compactP = lowP.replace(/[_\-\s]+/g, '');
    if (compactP && compact.indexOf(compactP) === 0) return 4;
    /* 子序列只对 3 个字符以上的前缀启用：否则 "to" 会把 skeleton（s-k-e-l-e-t-o-n）也算命中 */
    if (compactP.length >= 3 && compactP.length <= compact.length && compact.length - compactP.length <= 12) {
      var j = 0;
      for (var i = 0; i < compact.length && j < compactP.length; i++) {
        if (compact.charAt(i) === compactP.charAt(j)) j++;
      }
      if (j === compactP.length) return 5;
    }
    if (lowP.length >= 3 && low.indexOf(lowP) > 0) return 6;
    return -1;
  }

  /* 模块成员补全：UI. / UI.to 只列该模块的方法，结果按「模块.前缀」缓存。 */
  function manifestMembers(moduleName, prefix) {
    var state = manifestState();
    if (!state) return null;
    var key = String(moduleName || '').toLowerCase() + '.' + String(prefix || '').toLowerCase();
    if (MEMBER_ITEMS[key]) return MEMBER_ITEMS[key];
    var arr = state.byName[String(moduleName || '').toLowerCase()];
    if (!arr) return null;
    var pre = String(prefix || '');
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var sc = matchScore(arr[i].name, pre);
      if (sc < 0 && pre) continue;
      out.push({ it: arr[i], s: sc < 0 ? 1 : sc, i: i });
    }
    out.sort(function (a, b) { return a.s !== b.s ? a.s - b.s : a.i - b.i; });
    var res = out.map(function (x) { return x.it; });
    MEMBER_ITEMS[key] = res;
    return res;
  }

  function complete(text, pos, lang, extra) {
    text = String(text || '');
    lang = langOf(lang);
    var start = Math.max(0, Math.min(text.length, pos || 0));
    while (start > 0 && /[A-Za-z0-9_$]/.test(text.charAt(start - 1))) start--;
    var prefix = text.slice(start, pos);
    /* 光标前是「模块名.」：改用内置模块清单补全，detail 为签名、doc 为说明+示例。 */
    var dotAt = start > 0 && text.charAt(start - 1) === '.' ? start - 1 : -1;
    if (dotAt >= 0) {
      var owner = /([A-Za-z_$][\w$]*)\s*$/.exec(text.slice(0, dotAt));
      if (owner) {
        var members = manifestMembers(owner[1], prefix);
        if (members && members.length) {
          /* 命中缓存时直接复用同一数组，避免每次按键复制大列表。 */
          return { start: start, end: pos, prefix: prefix, items: members.length > 60 ? members.slice(0, 60) : members };
        }
      }
    }
    if (!prefix) return { start: start, end: pos, prefix: '', items: [] };
    var seen = {}, items = [];
    /* 匹配强度见 matchScore：0 相等 / 1 原样前缀 / 2 忽略大小写前缀 /
       3 首字母缩写 / 4 忽略分隔符前缀 / 5 子序列 / 6 包含。 */
    function scoreOf(name) { return matchScore(name, prefix); }
    function add(name, kind, doc, file, detail) {
      if (!name || seen[name]) return;
      var sc = scoreOf(name);
      if (sc < 0) return;
      seen[name] = 1;
      items.push({ label: name, name: name, kind: kind, doc: doc || '', detail: detail || '', file: file || '', _s: sc });
    }
    extractSymbols(text, lang).forEach(function (s) { add(s.name, s.kind, s.doc, '', s.signature); });
    Object.keys(API[lang] || {}).forEach(function (n) { add(n, 'api', API[lang][n], '', API[lang][n]); });
    /* 内置模块名也作为候选：UI / Net / DB …，detail 是模块说明。 */
    var state = manifestState();
    if (state) state.modules.forEach(function (m) { add(m.name, 'module', m.doc, '', m.detail); });
    (KEYWORDS[lang] || []).forEach(function (n) { add(n, 'keyword', '', '', ''); });
    extra = extra || {};
    Object.keys(extra).forEach(function (file) {
      if (!file || !extra[file] || file === (extra.__current || '')) return;
      var fileLang = /\.py$/i.test(file) ? 'py' : 'js';
      extractSymbols(extra[file], fileLang).forEach(function (s) { add(s.name, s.kind, s.doc, file, s.signature); });
    });
    items.sort(function (a, b) {
      if (a._s !== b._s) return a._s - b._s;             /* 先按匹配强度 */
      var af = a.file ? 1 : 0, bf = b.file ? 1 : 0;
      if (af !== bf) return af - bf;                     /* 当前文件优先 */
      return a.name.length - b.name.length;              /* 短的更可能想要 */
    });
    var out = items.slice(0, 24).map(function (x) {
      delete x._s;
      return x;
    });
    return { start: start, end: pos, prefix: prefix, items: out };
  }

  function definition(text, name, lang) {
    var symbols = extractSymbols(text, lang);
    for (var i = 0; i < symbols.length; i++) if (symbols[i].name === name) return symbols[i];
    return null;
  }

  function docFor(name, lang) {
    name = String(name || '');
    if (!name) return '';
    var api = API[langOf(lang)] || {};
    if (api[name]) return api[name];
    return '';
  }

  window.CodeIntel = {
    extractSymbols: extractSymbols,
    complete: complete,
    definition: definition,
    docFor: docFor,
    wordAt: wordAt,
    inCode: inCode,
    API: API,
    keywords: KEYWORDS
  };
})();
