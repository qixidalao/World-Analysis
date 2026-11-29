/* Shared editor shell: one toolbar, find/replace, autosave and bottom command bar.
 * Used by the full-screen editor overlay and the site script editor. */
(function () {
  function EditorShell(mount, opt) {
    opt = opt || {};
    const root = document.createElement('div');
    root.className = 'editor-shell';
    const bar = document.createElement('div');
    bar.className = 'code-actionbar';
    const filebar = document.createElement('div');
    filebar.className = 'ed-filebar';
    const findbar = document.createElement('div');
    findbar.className = 'ed-findbar';
    findbar.hidden = true;
    const host = document.createElement('div');
    host.className = 'editor-shell-host';
    const bottom = document.createElement('div');
    bottom.className = 'ed-bottom';
    root.appendChild(bar); root.appendChild(filebar); root.appendChild(findbar);
    root.appendChild(host); root.appendChild(bottom);
    mount.innerHTML = ''; mount.appendChild(root);

    const filename = opt.filename || 'index.js';
    let lang = opt.lang || 'js';
    function renderFileBar() {
      filebar.innerHTML = '';
      if (opt.fileTabs && typeof opt.fileTabs.files === 'function') {
        const tabs = opt.fileTabs;
        const names = tabs.files() || [];
        const active = tabs.active ? tabs.active() : '';
        const entry = tabs.entry ? tabs.entry() : '';
        const dirty = tabs.dirty ? tabs.dirty() : {};
        names.forEach(function (n) {
          const tab = document.createElement('button');
          tab.type = 'button';
          tab.className = 'ed-filetab' + (n === active ? ' on' : '');
          if (dirty[n]) tab.appendChild(document.createElement('i')).className = 'dot';
          if (n === entry) tab.appendChild(document.createTextNode('★ '));
          tab.appendChild(document.createTextNode(n));
          tab.addEventListener('click', function () { if (tabs.onSelect) tabs.onSelect(n); });
          if (typeof bindLongPress === 'function' && tabs.onLongPress) bindLongPress(tab, function () { tabs.onLongPress(n); });
          filebar.appendChild(tab);
        });
        const add = document.createElement('button');
        add.type = 'button'; add.className = 'ed-fileadd'; add.title = '新建文件'; add.textContent = '+';
        add.addEventListener('click', function () { if (tabs.onAdd) tabs.onAdd(); });
        filebar.appendChild(add);
        const state = document.createElement('small');
        state.dataset.edFileState = '1';
        state.textContent = autoOn ? '自动保存' : '手动保存';
        filebar.appendChild(state);
      } else {
        filebar.innerHTML = '<span class="star">★</span><b>' + esc(filename) + '</b><small data-ed-file-state>就绪</small>';
      }
    }
    let ed = null, ta = null, autoTimer = 0;
    let autoOn = true;
    try { autoOn = localStorage.getItem('rouparser.editor.auto') !== '0'; } catch (e) { }
    renderFileBar();
    const draftKey = 'rouparser.draft.' + (opt.draftKey || filename || 'editor');

    function lineCol() {
      const v = ta ? ta.value : (ed ? ed.getValue() : '');
      const pos = ta ? ta.selectionStart : 0;
      const b = v.slice(0, pos).split('\n');
      return { line: b.length, col: b[b.length - 1].length + 1 };
    }
    function status(text) {
      const el = $('[data-ed-state]', root);
      if (el) el.textContent = text;
      const fs = $('[data-ed-file-state]', root);
      if (fs) fs.textContent = text;
    }
    function caret() {
      const p = lineCol();
      const el = $('[data-ed-pos]', root);
      if (el) el.textContent = '行 ' + p.line + ' · 列 ' + p.col;
    }
    function notify() {
      caret();
      if (opt.onChange) { try { opt.onChange(getValue()); } catch (e) { } }
      if (autoTimer) clearTimeout(autoTimer);
      if (!autoOn) { status('手动保存'); return; }
      status('编辑中…');
      autoTimer = setTimeout(function () {
        const v = getValue();
        try {
          if (opt.onAutoSave) { opt.onAutoSave(v); status('已自动保存'); }
          else { localStorage.setItem(draftKey, v); status('草稿已自动保存'); }
        } catch (e) { status('自动保存失败'); }
      }, 800);
    }
    function getValue() { return ed && ed.getValue ? ed.getValue() : (ta ? ta.value : ''); }
    function setValue(v) {
      if (ed && ed.setValue) ed.setValue(v);
      else if (ta) ta.value = v;
      notify();
    }
    function setAll(v) { setValue(v); }

    function save() {
      const cfg = fmtCfg();
      if (cfg.formatOnSave) { try { formatCurrent(true); } catch (e) { } }
      const v = getValue();
      try { localStorage.removeItem(draftKey); } catch (e) { }
      if (opt.onSave) { try { opt.onSave(v); } catch (e) { UI.toast('保存失败：' + e.message); } }
      else UI.toast('已读取当前内容');
    }

    function selectionLines(fn) {
      if (!ta) { UI.toast('当前编辑器不支持'); return; }
      const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
      const ls = v.lastIndexOf('\n', a - 1) + 1;
      let le = v.indexOf('\n', b); if (le < 0) le = v.length;
      const next = fn(v.slice(ls, le));
      if (next == null) return;
      const nv = v.slice(0, ls) + next + v.slice(le);
      if (ed && ed.setValue) ed.setValue(nv); else ta.value = nv;
      ta.focus();
      try { ta.setSelectionRange(ls, ls + next.length); } catch (e) { }
      notify();
    }
function indentBlock(out) {
      selectionLines(function (x) { return x.split('\n').map(function (l) { return l ? (out ? l.replace(/^ {1,2}/, '') : '  ' + l) : l; }).join('\n'); });
    }
function toggleComment() {
      if (!ta) return;
      selectionLines(function (block) {
        const mark = lang === 'py' ? '# ' : (lang === 'html' ? '<!-- ' : '// ');
        const end = lang === 'html' ? ' -->' : '';
        const lines = block.split('\n');
        const all = lines.every(function (x) { return !x.trim() || x.trim().indexOf(mark.trim()) === 0; });
        return lines.map(function (x) {
          if (!x.trim()) return x;
          if (all) return x.replace(new RegExp('^(\\s*)' + mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '$1').replace(new RegExp(end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '');
          return x.replace(/^(\s*)/, '$1' + mark) + end;
        }).join('\n');
      });
    }
    function duplicateLine() {
      if (!ta) return;
      const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
      const ls = v.lastIndexOf('\n', a - 1) + 1;
      let le = v.indexOf('\n', b); if (le < 0) le = v.length;
      const line = v.slice(ls, le);
      setAll(v.slice(0, le) + '\n' + line + v.slice(le));
      try { ta.setSelectionRange(le + 1, le + 1 + line.length); } catch (e) { }
    }
    function moveCaret(where) {
      if (!ta) return;
      const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
      const ls = v.lastIndexOf('\n', a - 1) + 1;
      let le = v.indexOf('\n', b); if (le < 0) le = v.length;
      let p = a;
      if (where === 'home') p = ls;
      else if (where === 'end') p = le;
      else if (where === 'left') p = Math.max(0, a - 1);
      else if (where === 'right') p = Math.min(v.length, b + 1);
      ta.focus(); ta.setSelectionRange(p, p); caret();
    }

    let findState = { q: '', r: '', total: 0 };
    function findNext(back, query) {
      if (!ta) return;
      const q = String(query == null ? findState.q : query).trim();
      findState.q = q;
      if (!q) return;
      const hay = ta.value.toLowerCase(), needle = q.toLowerCase();
      let idx = back
        ? ta.value.slice(0, Math.max(0, ta.selectionStart - 1)).toLowerCase().lastIndexOf(needle)
        : hay.indexOf(needle, ta.selectionEnd);
      if (!back && idx < 0) idx = hay.indexOf(needle);
      findState.total = hay.split(needle).length - 1;
      if (idx < 0) { UI.toast('未找到：' + q); return; }
      ta.focus(); ta.setSelectionRange(idx, idx + q.length);
      const line = ta.value.slice(0, idx).split('\n').length;
      const lh = Math.max(16, Math.round(ta.scrollHeight / Math.max(1, ta.value.split('\n').length)));
      ta.scrollTop = Math.max(0, (line - 4) * lh);
      caret();
    }
    function replaceOne(pb) {
      if (!ta || !findState.q) return;
      const a = ta.selectionStart, b = ta.selectionEnd;
      if (ta.value.slice(a, b).toLowerCase() !== findState.q.toLowerCase()) { findNext(false); return; }
      ta.setRangeText(findState.r, a, b, 'end'); notify(); findNext(false);
      const c = $('[data-fcount]', pb); if (c) c.textContent = '已替换 1 处';
    }
    function replaceAll(pb) {
      if (!ta || !findState.q) return;
      const re = new RegExp(findState.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      const n = (ta.value.match(re) || []).length;
      if (!n) { UI.toast('没有匹配'); return; }
      setAll(ta.value.replace(re, findState.r));
      const c = $('[data-fcount]', pb); if (c) c.textContent = '已替换 ' + n + ' 处';
    }
    function closeFind() {
      findbar.hidden = true;
      findbar.innerHTML = '';
    }
    function openFind() {
      const sel = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
      const canGlobal = typeof opt.getFiles === 'function';
      findbar.innerHTML = '<div class="ed-find-row">' +
          '<input class="input" data-fq placeholder="查找内容" value="' + esc(sel) + '">' +
          '<button class="ed-k" data-find-close title="关闭">✕</button></div>' +
        '<div class="ed-find-row">' +
          '<input class="input" data-fr placeholder="替换为（可空）">' +
          '<button class="ed-k" data-find-prev title="上一个">↑</button>' +
          '<button class="ed-k" data-find-next title="下一个">↓</button>' +
          '<button class="ed-k" data-find-replace title="替换">替</button>' +
          '<button class="ed-k" data-find-all title="全部替换">全</button>' +
          (canGlobal ? '<button class="ed-k" data-find-global title="同站点全局查找">站</button>' : '') + '</div>' +
        '<div class="ed-find-row"><span class="ed-find-count" data-fcount>输入内容后逐个或全部替换</span></div>';
      findbar.hidden = false;
      const fq = $('[data-fq]', findbar), fr = $('[data-fr]', findbar);
      const refresh = function () {
        findState.q = fq.value; findState.r = fr.value;
        const n = (fq.value && ta) ? (ta.value.toLowerCase().split(fq.value.toLowerCase()).length - 1) : 0;
        $('[data-fcount]', findbar).textContent = fq.value ? ('找到 ' + n + ' 处') : '输入内容后逐个或全部替换';
      };
      fq.oninput = refresh; fr.oninput = refresh; refresh();
      $('[data-find-prev]', findbar).onclick = function () { findNext(true, fq.value); refresh(); };
      $('[data-find-next]', findbar).onclick = function () { findNext(false, fq.value); refresh(); };
      $('[data-find-replace]', findbar).onclick = function () { findState.q = fq.value; findState.r = fr.value; replaceOne(findbar); refresh(); };
      $('[data-find-all]', findbar).onclick = function () { findState.q = fq.value; findState.r = fr.value; replaceAll(findbar); refresh(); };
      $('[data-find-close]', findbar).onclick = closeFind;
      const g = $('[data-find-global]', findbar);
      if (g) g.onclick = function () { closeFind(); openGlobalSearch(fq.value); };
      fq.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeFind(); });
      fr.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeFind(); });
      fq.focus();
    }
    function openGlobalSearch(initial) {
      if (typeof opt.getFiles !== 'function') return;
      UI.sheet('<div class="sheet-hd">同站点全局查找</div>' +
        '<input class="input" data-gq placeholder="查找内容 / 文件名" value="' + esc(initial || '') + '">' +
        '<div class="ed-menu-row"><button data-g-global class="on">同站点全部文件</button></div>' +
        '<div class="ed-menu-row"><button data-g-target="content" class="on">文件内容</button><button data-g-target="name">文件名</button></div>' +
        '<div class="ed-menu-row"><button data-g-mode="fuzzy" class="on">模糊</button><button data-g-mode="exact">全匹配</button><button data-g-mode="regex">正则</button></div>' +
        '<div class="ed-search-results" data-gres><div class="st-note">输入后自动搜索；点结果跳转。</div></div>' +
        '<div class="btn-row"><button class="btn ghost" data-gclose>关闭</button></div>', {
          onOpen: function (pb) {
            const q = $('[data-gq]', pb);
            const res = $('[data-gres]', pb);
            let timer = 0, globalOn = true, targetVal = 'content', modeVal = 'fuzzy';
            const g = $('[data-g-global]', pb);
            if (g) g.onclick = function () { globalOn = !globalOn; g.classList.toggle('on', globalOn); run(); };
            $$('[data-g-target]', pb).forEach(function (b) {
              b.onclick = function () { targetVal = b.dataset.gTarget; $$('[data-g-target]', pb).forEach(function (x) { x.classList.toggle('on', x === b); }); run(); };
            });
            $$('[data-g-mode]', pb).forEach(function (b) {
              b.onclick = function () { modeVal = b.dataset.gMode; $$('[data-g-mode]', pb).forEach(function (x) { x.classList.toggle('on', x === b); }); run(); };
            });
            function run() {
              const query = String(q.value || '');
              if (!query) { res.innerHTML = '<div class="st-note">输入后自动搜索；点结果跳转。</div>'; return; }
              let all = opt.getFiles() || {};
              let names = Object.keys(all);
              if (!globalOn) names = names.filter(function (n) { return n === filename; });
              if (targetVal === 'name') {
                const hits = names.filter(function (n) { return matchText(n, query, modeVal); });
                res.innerHTML = '<div class="st-note">文件名匹配 ' + hits.length + ' 个</div>' + hits.map(function (n) {
                  return '<div class="ed-g-hit" data-gfile="' + esc(n) + '" data-gstart="0"><b>' + esc(n) + '</b><small>文件名</small></div>';
                }).join('');
              } else {
                let out = [], total = 0;
                names.forEach(function (n) {
                  const text = String(all[n] || '');
                  const hits = findHits(text, query, modeVal);
                  total += hits.length;
                  hits.slice(0, 40).forEach(function (h) {
                    const line = text.slice(0, h.start).split('\n').length;
                    const lineText = text.slice(text.lastIndexOf('\n', h.start - 1) + 1, text.indexOf('\n', h.start) < 0 ? text.length : text.indexOf('\n', h.start)).trim();
                    out.push('<div class="ed-g-hit" data-gfile="' + esc(n) + '" data-gstart="' + h.start + '" data-glen="' + h.length + '"><b>' + esc(n) + ':' + line + '</b><small>' + esc(lineText.slice(0, 90) || '(空行)') + '</small></div>');
                  });
                });
                res.innerHTML = '<div class="st-note">共 ' + total + ' 处' + (total > out.length ? '，显示前 ' + out.length + ' 处' : '') + '</div>' + (out.join('') || '<div class="st-note">没有匹配</div>');
              }
              $$('.ed-g-hit', res).forEach(function (row) {
                row.onclick = function () {
                  UI.closeSheet();
                  if (opt.onOpenFile) opt.onOpenFile(row.dataset.gfile, Number(row.dataset.gstart || 0), Number(row.dataset.glen || 0));
                };
              });
            }
            q.oninput = function () { clearTimeout(timer); timer = setTimeout(run, 160); };
                        $('[data-gclose]', pb).onclick = function () { UI.closeSheet(); };
            run(); q.focus();
          }
        });
    }
    function matchText(text, q, mode) {
      if (!q) return false;
      if (mode === 'regex') { try { return new RegExp(q).test(text); } catch (e) { return false; } }
      if (mode === 'exact') return String(text).indexOf(q) >= 0;
      return String(text).toLowerCase().indexOf(String(q).toLowerCase()) >= 0;
    }
    function findHits(text, q, mode) {
      const out = [];
      if (!q) return out;
      if (mode === 'regex') {
        let re;
        try { re = new RegExp(q, 'g'); } catch (e) { return out; }
        let m;
        while ((m = re.exec(text)) && out.length < 200) {
          if (m[0].length === 0) { re.lastIndex++; continue; }
          out.push({ start: m.index, length: m[0].length });
        }
        return out;
      }
      const hay = mode === 'fuzzy' ? text.toLowerCase() : text;
      const needle = mode === 'fuzzy' ? q.toLowerCase() : q;
      let at = 0;
      while (out.length < 200) {
        const i = hay.indexOf(needle, at);
        if (i < 0) break;
        out.push({ start: i, length: q.length });
        at = i + Math.max(1, q.length);
      }
      return out;
    }
    function fmtCfg() {
      try { return DB.cfg().editor || {}; } catch (e) { return {}; }
    }
    function reindentText(text, lang, unit) {
      let src = String(text || '').replace(/\r/g, '');
      if (lang === 'json') {
        try { return JSON.stringify(JSON.parse(src), null, unit.length); } catch (e) { return src; }
      }
      if (lang === 'css') src = src.replace(/\s*\{\s*/g, ' {\n').replace(/;\s*/g, ';\n').replace(/\s*\}\s*/g, '\n}\n');
      if (lang === 'html') src = src.replace(/>\s*</g, '>\n<');
      if (lang === 'py' || lang === 'md') src = src.replace(/\t/g, unit);
      const lines = src.split('\n'); let depth = 0; const out = [];
      for (let i = 0; i < lines.length; i++) {
        let t = lines[i].trim();
        if (!t) { out.push(''); continue; }
        if (/^[}\])]/.test(t)) depth = Math.max(0, depth - 1);
        out.push(unit.repeat(depth) + t);
        const opens = (t.match(/[{[(]/g) || []).length;
        const closes = (t.match(/[}\])]/g) || []).length;
        depth = Math.max(0, depth + opens - closes);
      }
      return out.join('\n');
    }
    function formatCurrent(silent) {
      const cfg = fmtCfg();
      const unit = cfg.useTabs ? '\t' : ' '.repeat(Math.max(1, Math.min(8, cfg.indent || 2)));
      let v = getValue();
      if (cfg.trim !== false) v = v.replace(/[ \t]+$/gm, '');
      v = reindentText(v, lang, unit);
      if (v !== getValue()) setAll(v);
      if (!silent) UI.toast('已按 ' + String(lang).toUpperCase() + ' 格式化');
    }
    function closeMenu() {
      const old = $('.ed-menu', root);
      if (old) old.remove();
    }
    function showMenu(html, onOpen) {
      const old = $('.ed-menu', root);
      if (old) { old.remove(); return; }
      const menu = document.createElement('div');
      menu.className = 'ed-menu';
      menu.innerHTML = html;
      root.appendChild(menu);
      try { menu.style.top = (bar.offsetTop + bar.offsetHeight + 4) + 'px'; } catch (e) { }
      if (onOpen) onOpen(menu);
    }
    function openLangMenu() {
      closeFind();
      const langs = ['js', 'py', 'html', 'css', 'json', 'md'];
      showMenu('<div class="ed-menu-h">语法</div><div class="ed-menu-row">' +
        langs.map(function (x) { return '<button data-lang="' + x + '" class="' + (x === lang ? 'on' : '') + '">' + x.toUpperCase() + '</button>'; }).join('') +
        '</div>', function (menu) {
          $$('[data-lang]', menu).forEach(function (b) {
            b.onclick = function () { setLang(b.dataset.lang); closeMenu(); };
          });
        });
    }
    function openMore() {
      closeFind();
      let html = '<div class="ed-menu-h">编辑操作</div><div class="ed-menu-row">' +
          '<button data-mo="dup">复制当前行</button><button data-mo="comment">切换注释</button></div>' +
        '<div class="ed-menu-row"><button data-mo="in">增加缩进</button><button data-mo="out">减少缩进</button></div>' +
        '<div class="ed-menu-row"><button data-mo="all">全选</button><button data-ed-diag2>屏幕诊断</button></div>';
      if (opt.extraActions && opt.extraActions.length) {
        html += '<div class="ed-menu-h">脚本</div><div class="ed-menu-row">' +
          opt.extraActions.map(function (a, i) { return '<button data-extra="' + i + '">' + esc(a.label) + '</button>'; }).join('') +
          '</div>';
      }
      showMenu(html, function (menu) {
          $$('[data-mo]', menu).forEach(function (b) {
            b.onclick = function () {
              closeMenu();
              if (b.dataset.mo === 'dup') duplicateLine();
              else if (b.dataset.mo === 'comment') toggleComment();
              else if (b.dataset.mo === 'in') indentBlock(false);
              else if (b.dataset.mo === 'out') indentBlock(true);
              else if (b.dataset.mo === 'all') { if (ta) { ta.focus(); ta.select(); } }
            };
          });
          const dg2 = $('[data-ed-diag2]', menu); if (dg2) dg2.onclick = function () { closeMenu(); openDiag(); };
          $$('[data-extra]', menu).forEach(function (b) {
            b.onclick = function () {
              closeMenu();
              const a = opt.extraActions[Number(b.dataset.extra)];
              if (a && a.onClick) a.onClick();
            };
          });
        });
    }

    const BOTTOM_CAT = [
      { id: 'brace', label: '{ }', open: '{', close: '}' }, { id: 'paren', label: '( )', open: '(', close: ')' },
      { id: 'bracket', label: '[ ]', open: '[', close: ']' }, { id: 'dq', label: '" "', open: '"', close: '"' },
      { id: 'sq', label: "''", open: "'", close: "'" }, { id: 'colon', label: ':', ins: ':' },
      { id: 'semi', label: ';', ins: ';' }, { id: 'eq', label: '=', ins: '=' },
      { id: 'hash', label: '#', ins: '#' }, { id: 'dollar', label: '$', ins: '$' },
      { id: 'pipe', label: '|', ins: '|' }, { id: 'and', label: '&&', ins: '&&' },
      { id: 'arrow', label: '->', ins: '->' }, { id: 'under', label: '_', ins: '_' },
      { id: 'tab', label: '⇥', ins: '  ' }, { id: 'undo', label: '↶', act: 'undo' },
      { id: 'redo', label: '↷', act: 'redo' }, { id: 'save', label: '✓', act: 'save' },
      { id: 'find', label: '⌕', act: 'find' }, { id: 'format', label: '≡', act: 'format' },
      { id: 'comment', label: '//', act: 'comment' }, { id: 'dup', label: '⧉', act: 'dup' },
      { id: 'in', label: '→', act: 'indent' }, { id: 'out', label: '←', act: 'outdent' },
      { id: 'left', label: '‹', act: 'left' }, { id: 'right', label: '›', act: 'right' },
      { id: 'home', label: '⌂', act: 'home' }, { id: 'end', label: '⇥', act: 'end' }
    ];
    const DEFAULT_BOTTOM = ['brace', 'paren', 'bracket', 'dq', 'sq', 'colon', 'semi', 'eq', 'hash', 'dollar', 'pipe', 'and', 'arrow', 'under'];
    let bottomIds = DEFAULT_BOTTOM.slice();
    try {
      const sv = JSON.parse(localStorage.getItem('rouparser.editor.bottom') || 'null');
      if (Array.isArray(sv)) bottomIds = sv.filter(function (x) { return BOTTOM_CAT.some(function (d) { return d.id === x; }); });
    } catch (e) { }
    function bottomDef(id) { return BOTTOM_CAT.filter(function (d) { return d.id === id; })[0]; }
    function doBottom(d) {
      if (!d) return;
      if (d.act === 'undo') { if (!ed.undo || !ed.undo()) UI.toast('没有可撤销的编辑'); return; }
      if (d.act === 'redo') { if (!ed.redo || !ed.redo()) UI.toast('没有可重做的编辑'); return; }
      if (d.act === 'save') { save(); return; }
      if (d.act === 'find') { openFind(); return; }
      if (d.act === 'format') { formatCurrent(); return; }
      if (d.act === 'comment') { toggleComment(); return; }
      if (d.act === 'dup') { duplicateLine(); return; }
      if (d.act === 'indent') { indentBlock(false); return; }
      if (d.act === 'outdent') { indentBlock(true); return; }
      if (['left', 'right', 'home', 'end'].indexOf(d.act) >= 0) { moveCaret(d.act); return; }
      if (d.open) { ed.wrap(d.open, d.close); return; }
      if (d.ins && ed.insert) { ed.insert(d.ins); notify(); }
    }
    function openDiag() {
      const a = $('.code-actionbar', root), s = $('.ed-symbols', bottom);
      const rect = function (el) { try { const r = el.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); } catch (e) { return '-'; } };
      const lines = [
        '版本: ' + ((App.info && App.info.version) || '?') + ' / ' + ((App.info && App.info.versionCode) || '?'),
        'innerWidth x innerHeight: ' + innerWidth + ' x ' + innerHeight,
        'devicePixelRatio: ' + devicePixelRatio,
        'visualViewport: ' + (window.visualViewport ? (Math.round(visualViewport.width) + 'x' + Math.round(visualViewport.height)) : '-'),
        'screen: ' + screen.width + 'x' + screen.height,
        '顶栏: client=' + (a ? a.clientWidth : '-') + ' scroll=' + (a ? a.scrollWidth : '-') + ' rect=' + (a ? rect(a) : '-'),
        '底部: client=' + (s ? s.clientWidth : '-') + ' scroll=' + (s ? s.scrollWidth : '-') + ' left=' + (s ? s.scrollLeft : '-'),
        '箭头: ' + $$('.ed-scroll', bottom).length,
        'UA: ' + (navigator.userAgent || '')
      ];
      UI.sheet('<div class="sheet-hd">屏幕诊断</div>' +
        '<pre class="doc-code" data-diag-text>' + esc(lines.join('\n')) + '</pre>' +
        '<div class="btn-row"><button class="btn" data-diag-copy>复制诊断</button><button class="btn ghost" data-diag-close>关闭</button></div>', {
        onOpen: function (pb) {
          $('[data-diag-copy]', pb).onclick = function () { UI.copyText(lines.join('\n'), '诊断已复制'); };
          $('[data-diag-close]', pb).onclick = function () { UI.closeSheet(); };
        }
      });
    }

    function renderBottom() {
      const picked = bottomIds.map(bottomDef).filter(Boolean);
      bottom.innerHTML = '<div class="ed-symwrap">' +
        '<button type="button" class="ed-scroll" data-scroll="left" title="向左滚动">‹</button>' +
        '<div class="ed-symbols">' +
        picked.map(function (d) { return '<b data-b="' + d.id + '">' + esc(d.label) + '</b>'; }).join('') +
        '<b class="ed-custom" data-e="customize" title="自定义底部栏">⚙</b></div>' +
        '<button type="button" class="ed-scroll" data-scroll="right" title="向右滚动">›</button></div>' +
        '<div class="ed-status"><span data-ed-pos>行 1 · 列 1</span><i></i><span>' + esc(lang.toUpperCase()) + '</span><i></i><span data-ed-state>' + (autoOn ? '自动保存 开' : '手动保存') + '</span><button type="button" class="ed-diag" data-ed-diag title="屏幕诊断">ⓘ</button></div>';
      $$('[data-b]', bottom).forEach(function (b) { b.onclick = function () { doBottom(bottomDef(b.dataset.b)); }; });
      const symbols = $('.ed-symbols', bottom);
      if (symbols) symbols.addEventListener('wheel', function (e) {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        symbols.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      if (symbols) {
        let down = null, dragged = false;
        symbols.addEventListener('pointerdown', function (e) {
          if (e.pointerType === 'mouse') return;
          down = { x: e.clientX, left: symbols.scrollLeft };
          dragged = false;
          try { symbols.setPointerCapture(e.pointerId); } catch (err) { }
        });
        symbols.addEventListener('pointermove', function (e) {
          if (!down) return;
          const dx = e.clientX - down.x;
          if (Math.abs(dx) > 3) dragged = true;
          if (dragged) {
            symbols.scrollLeft = down.left - dx;
            e.preventDefault();
          }
        });
        const end = function () { down = null; setTimeout(function () { dragged = false; }, 30); };
        symbols.addEventListener('pointerup', end);
        symbols.addEventListener('pointercancel', end);
        symbols.addEventListener('click', function (e) {
          if (dragged) { e.preventDefault(); e.stopPropagation(); }
        }, true);
        const scrollBy = function (dx) { symbols.scrollLeft += dx; };
        $$('[data-scroll]', bottom).forEach(function (b) {
          b.onclick = function () { scrollBy(b.dataset.scroll === 'left' ? -160 : 160); };
        });
        const updateArrows = function () {
          const l = $('[data-scroll="left"]', bottom), r = $('[data-scroll="right"]', bottom);
          if (l) l.disabled = symbols.scrollLeft <= 2;
          if (r) r.disabled = symbols.scrollLeft >= symbols.scrollWidth - symbols.clientWidth - 2;
        };
        symbols.addEventListener('scroll', updateArrows);
        updateArrows();
        let tStart = null;
        symbols.addEventListener('touchstart', function (e) {
          if (!e.touches || !e.touches.length) return;
          tStart = { x: e.touches[0].clientX, left: symbols.scrollLeft };
        }, { passive: true });
        symbols.addEventListener('touchmove', function (e) {
          if (!tStart || !e.touches || !e.touches.length) return;
          const dx = e.touches[0].clientX - tStart.x;
          if (Math.abs(dx) > 3) {
            symbols.scrollLeft = tStart.left - dx;
            e.preventDefault();
          }
        }, { passive: false });
        symbols.addEventListener('touchend', function () { tStart = null; });
      }
      const c = $('[data-e=customize]', bottom); if (c) c.onclick = openBottomCustomize;
      const dg = $('[data-ed-diag]', bottom); if (dg) dg.onclick = openDiag;
      caret();
    }
    function openBottomCustomize() {
      const chosen = {}; bottomIds.forEach(function (id) { chosen[id] = true; });
      const list = BOTTOM_CAT.map(function (d) {
        return '<button type="button" class="ed-cat' + (chosen[d.id] ? ' on' : '') + '" data-add="' + d.id + '"><span>' + esc(d.label) + '</span><small>' + esc(d.id) + '</small></button>';
      }).join('');
      UI.sheet('<div class="sheet-hd">自定义底部栏</div><div class="st-note">勾选需要的按键；可加入撤销、重做、保存、查找、整理、注释、缩进和光标移动。</div><div class="ed-cat-grid">' + list + '</div>' +
        '<div class="btn-row"><button class="btn ghost" data-bottom-reset>恢复默认</button><button class="btn" data-bottom-save>保存</button></div>', {
          onOpen: function (pb) {
            $$('[data-add]', pb).forEach(function (b) { b.onclick = function () { b.classList.toggle('on'); }; });
            $('[data-bottom-reset]', pb).onclick = function () { bottomIds = DEFAULT_BOTTOM.slice(); renderBottom(); UI.closeSheet(); };
            $('[data-bottom-save]', pb).onclick = function () {
              const ids = []; $$('[data-add]', pb).forEach(function (x) { if (x.classList.contains('on')) ids.push(x.dataset.add); });
              bottomIds = ids.length ? ids : ['brace'];
              try { localStorage.setItem('rouparser.editor.bottom', JSON.stringify(bottomIds)); } catch (e) { }
              renderBottom(); UI.closeSheet(); UI.toast('底部栏已保存');
            };
          }
        });
    }

    function setLang(v) {
      lang = v || 'js';
      if (ed.setLang) ed.setLang(lang);
      const s = $('[data-e="lang"]', bar); if (s) s.textContent = String(lang).toUpperCase();
      status('语法 ' + lang.toUpperCase());
      renderBottom();
    }

    bar.innerHTML = (opt.onBack ? '<button class="ed-k ed-back" data-e="back" title="返回">‹</button>' : '') +
      '<button class="ed-k" data-e="undo" title="撤销">↶</button>' +
      '<button class="ed-k" data-e="redo" title="重做">↷</button>' +
      '<button class="ed-k ed-save" data-e="save" title="保存" aria-label="保存">✓</button>' +
      '<button class="ed-auto' + (autoOn ? ' on' : '') + '" data-ed-auto title="自动保存">自动</button>' +
      '<button class="ed-k" data-e="find" title="查找替换">⌕</button>' +
      '<button class="ed-k" data-e="format" title="整理/格式化">≡</button>' +
      '<button class="ed-k ed-lang" data-e="lang" title="语法">' + lang.toUpperCase() + '</button>' +
      '<button class="ed-k" data-e="more" title="更多">⋯</button>';

    try {
      ed = window.CodeEditor(host, { value: opt.value || '', lang: lang, onChange: notify });
    } catch (e) {
      host.innerHTML = '<textarea class="input" spellcheck="false" wrap="off" style="height:100%;border-radius:0"></textarea>';
      ta = host.querySelector('textarea'); ta.value = opt.value || '';
      ta.addEventListener('input', notify);
      ed = { getValue: function () { return ta.value }, setValue: function (v) { ta.value = v; notify(); }, undo: function () { return false }, redo: function () { return false }, wrap: function (a, b) { ta.value += a + b; notify(); }, insert: function (t) { ta.value += t; notify(); }, setLang: function () { } };
    }
    ta = host.querySelector('textarea');
    if (ta) ['keyup', 'click', 'select', 'input'].forEach(function (ev) { ta.addEventListener(ev, caret); });

    bar.querySelectorAll('[data-e]').forEach(function (b) {
      b.onclick = function () {
        const k = b.dataset.e;
        if (k === 'back') { opt.onBack(); return; }
        if (k === 'undo') { if (!ed.undo || !ed.undo()) UI.toast('没有可撤销的编辑'); return; }
        if (k === 'redo') { if (!ed.redo || !ed.redo()) UI.toast('没有可重做的编辑'); return; }
        if (k === 'save') { save(); return; }
        if (k === 'find') { openFind(); return; }
        if (k === 'format') { formatCurrent(); return; }
        if (k === 'lang') { openLangMenu(); return; }
        if (k === 'more') { openMore(); return; }
      };
    });
    const auto = $('[data-ed-auto]', bar);
    if (auto) auto.onclick = function () {
      autoOn = !autoOn;
      auto.classList.toggle('on', autoOn);
      try { localStorage.setItem('rouparser.editor.auto', autoOn ? '1' : '0'); } catch (e) { }
      status(autoOn ? '自动保存 开' : '手动保存');
      if (autoOn) notify();
    };

    renderBottom();
    return {
      root: root,
      editor: ed,
      getValue: getValue,
      setValue: setValue,
      focus: function () { if (ta) ta.focus(); },
      select: function (start, len) { if (!ta) return; ta.focus(); const a = Math.max(0, Math.min(ta.value.length, start || 0)); ta.setSelectionRange(a, Math.min(ta.value.length, a + (len || 0))); const line = ta.value.slice(0, a).split('\n').length; const lh = Math.max(16, Math.round(ta.scrollHeight / Math.max(1, ta.value.split('\n').length))); ta.scrollTop = Math.max(0, (line - 4) * lh); caret(); },
      setLang: setLang,
      refreshTabs: renderFileBar,
      destroy: function () { if (autoTimer) clearTimeout(autoTimer); try { if (ed && ed.destroy) ed.destroy(); } catch (e) { } root.remove(); },
      shell: true
    };
  }
  window.EditorShell = EditorShell;
})();
