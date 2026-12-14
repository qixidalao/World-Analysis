/* language-service.js — 轻量语言服务层（LSP 形状，非完整 LSP）
   UI 只依赖这层；正则实现先作为回退，以后可换 Lezer。 */
(function () {
  'use strict';

  function langOf(lang) { return lang === 'py' || lang === 'python' ? 'py' : 'js' }

  function RegexLanguageService() {
    this.id = 'regex';
  }
  RegexLanguageService.prototype.symbols = function (text, lang, file) {
    var list = (window.CodeIntel ? CodeIntel.extractSymbols(text, langOf(lang)) : []) || [];
    return list.map(function (s) {
      s.file = file || '';
      return s;
    });
  };
  RegexLanguageService.prototype.complete = function (text, pos, lang, extra) {
    if (!window.CodeIntel) return { start: pos, end: pos, prefix: '', items: [] };
    return CodeIntel.complete(text, pos, langOf(lang), extra || {});
  };
  RegexLanguageService.prototype.definition = function (text, name, lang, file) {
    if (!window.CodeIntel) return null;
    var s = CodeIntel.definition(text, name, langOf(lang));
    if (!s) return null;
    s.file = file || '';
    return s;
  };
  RegexLanguageService.prototype.hover = function (text, name, lang, file) {
    var s = this.definition(text, name, lang, file);
    if (s) return { contents: s.doc || '', range: { line: s.line, col: s.col }, file: file || '' };
    if (window.CodeIntel) {
      var d = CodeIntel.docFor(name, langOf(lang));
      if (d) return { contents: d, range: null, file: file || '' };
    }
    return null;
  };
  RegexLanguageService.prototype.diagnostics = function (text, lang) {
    /* 语法检查在保存/测试时由现有 JS/Python 引擎负责；这里只提供空诊断占位。 */
    return [];
  };

  function WorkspaceIndex() {
    this.files = {};
    this.current = '';
  }
  WorkspaceIndex.prototype.setFiles = function (files, current) {
    this.files = files && typeof files === 'object' ? files : {};
    this.current = current || '';
  };
  WorkspaceIndex.prototype.currentText = function () { return String(this.files[this.current] || ''); };
  WorkspaceIndex.prototype.symbols = function (service, lang, file) {
    return service.symbols(this.files[file || this.current] || '', lang, file || this.current);
  };
  WorkspaceIndex.prototype.findDefinition = function (service, name, lang) {
    var cur = service.definition(this.currentText(), name, lang, this.current);
    if (cur) return cur;
    var self = this;
    var hit = null;
    Object.keys(this.files).some(function (file) {
      if (file === self.current) return false;
      var s = service.definition(self.files[file], name, /\.py$/i.test(file) ? 'py' : 'js', file);
      if (s) { hit = s; return true; }
      return false;
    });
    return hit;
  };

  function fuzzyScore(query, text) {
    query = String(query || '').toLowerCase();
    text = String(text || '').toLowerCase();
    if (!query) return 1;
    if (!text) return -1;
    var qi = 0, score = 0, last = -1;
    for (var i = 0; i < text.length && qi < query.length; i++) {
      if (text.charAt(i) === query.charAt(qi)) {
        score += (i === last + 1 ? 4 : 1);
        if (i === 0) score += 2;
        last = i; qi++;
      }
    }
    return qi === query.length ? score - text.length * 0.01 : -1;
  }

  window.LanguageService = {
    regex: new RegexLanguageService(),
    workspace: new WorkspaceIndex(),
    langOf: langOf,
    fuzzyScore: fuzzyScore
  };
})();


/* command-palette.js — 移动端命令面板（VS Code 思路，无 Electron） */
(function () {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function open(items, onPick) {
    items = (items || []).filter(function (x) { return x && x.label; });
    var q = '';
    function score(it) {
      if (!q) return 1;
      var f = window.LanguageService && LanguageService.fuzzyScore ? LanguageService.fuzzyScore : null;
      var s = f ? f(q, it.label + ' ' + (it.detail || '')) : (it.label.toLowerCase().indexOf(q.toLowerCase()) >= 0 ? 1 : -1);
      return s;
    }
    function draw(pb) {
      var list = pb.querySelector('[data-cp-list]');
      var out = items.map(function (it) { return { it: it, s: score(it) }; })
        .filter(function (x) { return x.s >= 0; })
        .sort(function (a, b) { return b.s - a.s; })
        .slice(0, 30);
      if (!out.length) { list.innerHTML = '<div class="st-note" style="padding:18px 10px">没有匹配项</div>'; return; }
      var order = ['文件', '符号', '命令'];
      out.forEach(function (x) { var k = x.it.kind || '其他'; if (order.indexOf(k) < 0) order.push(k); });
      list.innerHTML = order.map(function (kind) {
        var rows = out.map(function (x, i) { return { x: x, i: i }; }).filter(function (r) { return (r.x.it.kind || '其他') === kind; });
        if (!rows.length) return '';
        return '<div class="cp-group">' + esc(kind) + '</div>' + rows.map(function (r) {
          var it = r.x.it;
          return '<button type="button" class="row tap" data-cp-i="' + r.i + '">' +
            '<div class="t"><div class="nm">' + esc(it.label) + '</div>' +
            '<div class="ds">' + esc(it.detail || '') + '</div></div>' +
            '<div class="arw">›</div></button>';
        }).join('');
      }).join('');
      Array.prototype.forEach.call(list.querySelectorAll('[data-cp-i]'), function (b) {
        b.onclick = function () {
          var it = out[+b.dataset.cpI].it;
          UI.closeSheet();
          if (typeof onPick === 'function') onPick(it);
          else if (typeof it.run === 'function') it.run();
        };
      });
    }
    UI.sheet('<div class="sheet-hd">命令面板</div>' +
      '<div style="padding:0 14px 8px"><input class="input" data-cp-q placeholder="搜索 文件 / 符号 / 命令"></div>' +
      '<div class="rows" data-cp-list></div>', {
      onOpen: function (pb) {
        var input = pb.querySelector('[data-cp-q]');
        draw(pb);
        input.oninput = function () { q = input.value; draw(pb); };
        input.focus();
      }
    });
  }
  window.CommandPalette = { open: open };
})();

/* ---------- Lezer 语言包（按需加载，AST 增强） ---------- */
(function () {
  'use strict';
  var loading = false, ready = false, queue = [];
  function load(cb) {
    if (ready) { if (cb) cb(true); return; }
    if (cb) queue.push(cb);
    if (loading) return;
    loading = true;
    var s = document.createElement('script');
    s.src = 'lang/lezer-lang.js';
    s.onload = function () {
      ready = !!(window.LezerLangs && window.LezerLangs.js && window.LezerLangs.py);
      loading = false;
      queue.splice(0).forEach(function (f) { try { f(ready) } catch (e) { } });
    };
    s.onerror = function () {
      ready = false; loading = false;
      queue.splice(0).forEach(function (f) { try { f(false) } catch (e) { } });
    };
    document.head.appendChild(s);
  }
  function lineOf(text, pos) {
    var n = 1, i = 0;
    while ((i = text.indexOf('\n', i)) >= 0 && i < pos) { n++; i++; }
    return n;
  }
  function colOf(text, pos) {
    var i = text.lastIndexOf('\n', pos - 1);
    return pos - i - 1;
  }
  function textOf(text, node) { return text.slice(node.from, node.to); }
  function childName(node) {
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (c.name === 'VariableDefinition' || c.name === 'VariableName' || c.name === 'PropertyName' || c.name === 'CallExpression') return c;
    }
    return null;
  }
  function docFor(text, name, line) {
    if (!window.CodeIntel) return '';
    var list = CodeIntel.extractSymbols(text, /^\s*(def|class)\s/m.test(text) ? 'py' : 'js');
    for (var i = 0; i < list.length; i++) if (list[i].name === name && Math.abs(list[i].line - line) <= 1) return list[i].doc || '';
    return '';
  }
  function symbols(text, lang) {
    text = String(text || '');
    if (!ready || !window.LezerLangs) return [];
    var parser = lang === 'py' ? LezerLangs.py : LezerLangs.js;
    var tree;
    try { tree = parser.parse(text); } catch (e) { return []; }
    var out = [], seen = {};
    function walk(node) {
      var kind = '';
      if (lang === 'py') {
        if (node.name === 'FunctionDefinition') kind = 'function';
        else if (node.name === 'ClassDefinition') kind = 'class';
        else if (node.name === 'AssignStatement') kind = 'variable';
      } else {
        if (node.name === 'FunctionDeclaration' || node.name === 'MethodDeclaration') kind = 'function';
        else if (node.name === 'ClassDeclaration') kind = 'class';
        else if (node.name === 'VariableDeclaration') kind = 'variable';
      }
      if (kind) {
        var n = childName(node);
        if (n) {
          var name = textOf(text, n);
          var line = lineOf(text, n.from);
          var key = kind + ':' + name + ':' + line;
          if (!seen[key]) {
            seen[key] = 1;
            out.push({
              name: name, kind: kind,
              line: line, col: colOf(text, n.from),
              signature: text.slice(node.from, Math.min(node.to, node.from + 100)).split('\n')[0].trim(),
              doc: docFor(text, name, line)
            });
          }
        }
      }
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
    }
    walk(tree.topNode);
    return out;
  }
  function folding(text, lang) {
    text = String(text || '');
    if (!ready || !window.LezerLangs) return [];
    var parser = lang === 'py' ? LezerLangs.py : LezerLangs.js;
    var tree;
    try { tree = parser.parse(text); } catch (e) { return []; }
    var out = [], seen = {};
    function walk(node) {
      if (node.from < node.to) {
        var a = lineOf(text, node.from), b = lineOf(text, node.to);
        if (b - a >= 1) {
          var key = a + ':' + b;
          if (!seen[key]) { seen[key] = 1; out.push({ from: a, to: b, label: node.name }); }
        }
      }
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
    }
    walk(tree.topNode);
    return out.slice(0, 80);
  }
  window.LanguageService.lezer = { load: load, symbols: symbols, folding: folding, ready: function () { return ready } };
  window.LanguageService.ensureLezer = load;
  window.LanguageService.symbols = function (text, lang, file) {
    if (ready) {
      return symbols(text, lang).map(function (s) { s.file = file || ''; return s; });
    }
    return window.LanguageService.regex.symbols(text, lang, file);
  };
})();
