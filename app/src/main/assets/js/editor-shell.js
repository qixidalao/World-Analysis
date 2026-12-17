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
    const draftbar = document.createElement('div');
    draftbar.className = 'ed-draftbar';
    draftbar.hidden = true;
    const intelbar = document.createElement('div');
    intelbar.className = 'ed-intel';
    intelbar.hidden = true;
    root.appendChild(bar); root.appendChild(filebar); root.appendChild(findbar);
    root.appendChild(draftbar);
    root.appendChild(host); root.appendChild(intelbar); root.appendChild(bottom);
    mount.innerHTML = ''; mount.appendChild(root);

    const filename = opt.filename || 'index.js';
    let lang = opt.lang || 'js';
    /* 标签长按（500ms）打开关闭菜单；横向滚动 > 8px 取消，避免误触。
       这是文件标签专用手势：编辑器正文/文件树各有自己的长按实现。 */
    function bindTabLongPress(el, fn) {
      let timer = null, fired = false, lastFire = 0, sx = 0, sy = 0;
      const clear = function () { if (timer) { clearTimeout(timer); timer = null; } };
      const start = function (e) {
        if (e && typeof e.button === 'number' && e.button !== 0) return;
        fired = false;
        clear();
        const p = e && e.touches && e.touches[0];
        sx = p ? p.clientX : (e && e.clientX) || 0;
        sy = p ? p.clientY : (e && e.clientY) || 0;
        timer = setTimeout(function () {
          timer = null; fired = true; lastFire = Date.now();
          setTimeout(function () { fired = false; }, 650);
          fn();
        }, 500);
      };
      const move = function (e) {
        const p = e && e.touches && e.touches[0];
        const x = p ? p.clientX : (e && e.clientX) || 0;
        const y = p ? p.clientY : (e && e.clientY) || 0;
        if (Math.abs(x - sx) > 8 || Math.abs(y - sy) > 8) clear();
      };
      el.addEventListener('touchstart', start, { passive: true });
      el.addEventListener('touchmove', move, { passive: true });
      el.addEventListener('touchend', clear, { passive: true });
      el.addEventListener('touchcancel', clear, { passive: true });
      el.addEventListener('mousedown', start);
      el.addEventListener('mousemove', move);
      el.addEventListener('mouseup', clear);
      el.addEventListener('mouseleave', clear);
      /* 桌面调试：右键等价长按（触屏长按本身已能触发） */
      el.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        if (Date.now() - lastFire < 800) return;
        clear();
        fired = true; lastFire = Date.now();
        setTimeout(function () { fired = false; }, 650);
        fn();
      });
      el.addEventListener('click', function (e) {
        if (!fired) return;
        fired = false;
        e.stopPropagation();
        e.preventDefault();
      }, true);
    }
    function revealActiveTab() {
      const el = filebar.querySelector('.ed-filetab.on');
      if (!el) return;
      try {
        const bar = filebar.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.left < bar.left) filebar.scrollLeft += r.left - bar.left - 8;
        else if (r.right > bar.right) filebar.scrollLeft += r.right - bar.right + 8;
      } catch (e) { }
    }
    function markActiveTabDirty() {
      const el = filebar.querySelector('.ed-filetab.on');
      if (!el || el.querySelector('.dot')) return;
      const dot = document.createElement('i');
      dot.className = 'dot';
      el.insertBefore(dot, el.firstChild);
    }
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
          tab.dataset.file = n;
          tab.title = n;
          tab.setAttribute('aria-label', n + (dirty[n] ? '（未保存）' : ''));
          if (dirty[n]) tab.appendChild(document.createElement('i')).className = 'dot';
          if (n === entry) tab.appendChild(document.createTextNode('★ '));
          tab.appendChild(document.createTextNode(n));
          tab.addEventListener('click', function () {
            if (tabs.onSelect) tabs.onSelect(n);
          });
          if (tabs.onLongPress) bindTabLongPress(tab, function () { tabs.onLongPress(n); });
          filebar.appendChild(tab);
        });
        if (tabs.onTree) {
          const tree = document.createElement('button');
          tree.type = 'button'; tree.className = 'ed-fileadd ed-filemenu'; tree.title = '文件'; tree.setAttribute('aria-label', '文件'); tree.textContent = '文件';
          tree.addEventListener('click', function () { tabs.onTree(); });
          filebar.appendChild(tree);
        }
        /* 不再放第二个“+”按钮：它和“文件”都打开同一个站点文件面板，纯重复。 */
        /* 自动补全是唯一主入口，不在文件标签旁放常驻“补全”按钮。 */
        const state = document.createElement('small');
        state.dataset.edFileState = '1';
        state.textContent = autoOn ? '自动保存' : '手动保存';
        filebar.appendChild(state);
        revealActiveTab();
        setTimeout(revealActiveTab, 0);
      } else {
        filebar.innerHTML = '<span class="star">★</span><b>' + esc(filename) + '</b><small data-ed-file-state>就绪</small>';
      }
    }
    let ed = null, ta = null, autoTimer = 0, dirty = false, destroyed = false;
    let intelState = { items: [], idx: 0, start: 0, end: 0, doc: null };
    let autoOn = true;
    try { autoOn = localStorage.getItem('rouparser.editor.auto') !== '0'; } catch (e) { }
    renderFileBar();
    const draftKey = 'rouparser.draft.' + (opt.draftKey || filename || 'editor');

    /* 行列定位：优先用编辑器内部行首偏移二分（O(log n)）。
       旧实现每次 `v.slice(0,pos).split('\n')` 会为每键分配 20KB 子串 + 数百元素数组。 */
    function lineCol() {
      if (ed && ed.getPos) {
        try { const q = ed.getPos(); return { line: q.line, col: q.col }; } catch (e) { }
      }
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
    /* 状态栏写入合并到一帧：每键两次写文本会触发样式/布局 */
    let caretRaf = 0;
    function caret() {
      if (caretRaf) return;
      caretRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(function () {
        caretRaf = 0;
        const q = lineCol();
        const el = $('[data-ed-pos]', root);
        if (el) el.textContent = '行 ' + q.line + ' · 列 ' + q.col;
      });
    }
    function notify() {
      dirty = true;
      markActiveTabDirty();
      caret();
      const valueNow = getValue();
      if (opt.onChange) { try { opt.onChange(valueNow); } catch (e) { } }
      if (autoTimer) clearTimeout(autoTimer);
      if (!autoOn) { status('手动保存'); return; }
      status('编辑中…');
      autoTimer = setTimeout(function () {
        if (destroyed) return;
        const v = getValue();
        try {
          if (opt.onAutoSave) {
            /* 宿主返回 false / 字符串时按“没存成”处理：
               以前无视返回值一律显示「已自动保存」，新建脚本（还没落盘）也会这么说。 */
            const r = opt.onAutoSave(v);
            if (r === false) status('未保存（点右上角保存）');
            else if (typeof r === 'string' && r) status(r);
            else status('已自动保存');
          } else {
            localStorage.setItem(draftKey, v);
            status('草稿已自动保存');
          }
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
      try { if (maybeAutoImport()) UI.toast('已自动补上缺失的 import'); } catch (e) { }
      const v = getValue();
      /* 先写盘再动草稿：保存失败时草稿和 dirty 都要留着，否则用户的内容就真丢了。
         宿主 onSave 返回 false 或抛错 = 失败；返回 undefined/null/true = 成功。 */
      if (opt.onSave) {
        let r;
        try {
          r = opt.onSave(v);
        } catch (e) {
          UI.toast('保存失败：' + ((e && e.message) || '写入失败'));
          status('保存失败');
          return false;
        }
        if (r === false) {
          UI.toast('保存失败：内容仍在编辑器里，可重试');
          status('保存失败');
          return false;
        }
      } else UI.toast('已读取当前内容');
      try { localStorage.removeItem(draftKey); } catch (e) { }
      dirty = false;
      hideDraftNotice();
      status('已保存');
      pushHistory(v);
      return true;
    }

    function historyStoreKey() { return 'rouparser.history.' + draftKey; }
    function readHistory() {
      try {
        var a = JSON.parse(localStorage.getItem(historyStoreKey()) || '[]');
        return Array.isArray(a) ? a : [];
      } catch (e) { return []; }
    }
    function pushHistory(v) {
      try {
        var a = readHistory();
        if (a.length && a[0].v === v) return;
        a.unshift({ t: Date.now(), v: v });
        a = a.slice(0, 20);
        localStorage.setItem(historyStoreKey(), JSON.stringify(a));
      } catch (e) { }
    }
    function diffLines(oldText, newText) {
      var a = String(oldText || '').split('\n'), b = String(newText || '').split('\n');
      if (a.length > 400) a = a.slice(0, 400);
      if (b.length > 400) b = b.slice(0, 400);
      var n = a.length, m = b.length;
      var dp = [];
      for (var i = 0; i <= n; i++) { dp[i] = []; for (var j = 0; j <= m; j++) dp[i][j] = 0; }
      for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
      var out = []; i = 0; j = 0;
      while (i < n && j < m) {
        if (a[i] === b[j]) { out.push({ t: ' ', text: a[i] }); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: '-', text: a[i++] }); }
        else out.push({ t: '+', text: b[j++] });
      }
      while (i < n) out.push({ t: '-', text: a[i++] });
      while (j < m) out.push({ t: '+', text: b[j++] });
      return out;
    }

    function showHistoryDiff(x) {
      var rows = diffLines(x.v, ta ? ta.value : '');
      var shown = rows.slice(0, 240);
      var html = '<div class="sheet-hd">历史 diff</div><div class="rows">' +
        shown.map(function (r) {
          var color = r.t === '+' ? '#7ee787' : r.t === '-' ? '#ff7b72' : 'var(--txt3)';
          return '<div style="display:flex;gap:8px;padding:3px 2px;border-bottom:1px solid var(--line);font:11px/1.5 var(--mono)">' +
            '<span style="color:' + color + ';flex:0 0 12px">' + (r.t === ' ' ? '·' : esc(r.t)) + '</span>' +
            '<span style="color:' + color + ';white-space:pre-wrap;word-break:break-word">' + esc(r.text || ' ') + '</span></div>';
        }).join('') +
        '</div><div class="d1-steprow"><button class="btn ghost" data-hc>关闭</button><button class="btn pri" data-hr>恢复此快照</button></div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          pb.querySelector('[data-hc]').onclick = function () { UI.closeSheet(); };
          pb.querySelector('[data-hr]').onclick = function () {
            UI.closeSheet();
            UI.dialog({
              title: '恢复历史', msg: '恢复到 ' + new Date(x.t).toLocaleString() + ' 的快照？当前未保存内容会被替换。',
              okText: '恢复', danger: true, onOk: function () {
                setAll(x.v); dirty = true; status('已恢复历史'); UI.toast('已恢复历史快照');
              }
            });
          };
        }
      });
    }

    function openHistory() {
      var a = readHistory();
      var html = '<div class="sheet-hd">本地历史</div><div class="rows">' +
        (a.length ? a.map(function (x, i) {
          var t = new Date(x.t);
          var hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
          return '<button type="button" class="row tap" data-hist="' + i + '"><div class="t">' +
            '<div class="nm">' + esc(hh + ' · ' + String(x.v || '').split('\n').length + ' 行') + '</div>' +
            '<div class="ds">' + esc(String(x.v || '').split('\n')[0].slice(0, 60)) + '</div></div><div class="arw">恢复</div></button>';
        }).join('') : '<div class="st-note" style="padding:18px 10px">还没有保存快照</div>') + '</div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          Array.prototype.forEach.call(pb.querySelectorAll('[data-hist]'), function (b) {
            b.onclick = function () {
              var x = a[+b.dataset.hist];
              if (!x) return;
              UI.closeSheet();
              showHistoryDiff(x);
            };
          });
        }
      });
    }

    /* ---------------- 本地草稿恢复 ----------------
       只有草稿和已保存内容不同才恢复；恢复过程不触发 onChange / 自动保存，
       并在编辑器顶部明确提示「已恢复草稿」，给一个「丢弃草稿」的显式入口，
       避免草稿被悄悄回写到站点脚本。 */
    function draftBaseValue() {
      return String(opt.value == null ? '' : opt.value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    }
    /* 只改编辑器内容，不触发 onChange / 自动保存 */
    function putValueNoNotify(v) {
      if (ed && ed.el && ed.setValue) { try { ed.setValue(v); return true; } catch (e) { } }
      if (ta) { ta.value = v; return true; }
      return false;
    }
    function hideDraftNotice() {
      draftbar.hidden = true;
      draftbar.innerHTML = '';
    }
    function discardDraft() {
      putValueNoNotify(draftBaseValue());
      hideDraftNotice();
      dirty = false;
      try { localStorage.removeItem(draftKey); } catch (e) { }
      status('已丢弃草稿');
      caret();
      UI.toast('已丢弃草稿，回到已保存内容');
    }
    function restoreDraft() {
      let saved = null;
      try { saved = localStorage.getItem(draftKey); } catch (e) { return; }
      if (saved == null) return;
      const base = draftBaseValue();
      if (saved === base) {                       // 内容一致：草稿没有信息量，直接清掉
        try { localStorage.removeItem(draftKey); } catch (e) { }
        return;
      }
      if (!putValueNoNotify(saved)) return;
      draftbar.hidden = false;
      draftbar.innerHTML = '<span class="ed-draft-tx">已恢复草稿：和已保存内容不同，尚未保存</span>' +
        '<button type="button" class="ed-draft-drop" data-draft-drop>丢弃草稿</button>';
      const drop = $('[data-draft-drop]', draftbar);
      if (drop) drop.onclick = discardDraft;
      dirty = true;
      caret();
      status('已恢复草稿');
    }

    function selectionLines(fn) {
      if (!ta) { UI.toast('当前编辑器不支持'); return; }
      const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
      const ls = v.lastIndexOf('\n', a - 1) + 1;
      let le = v.indexOf('\n', b); if (le < 0) le = v.length;
      const next = fn(v.slice(ls, le));
      if (next == null) return;
      /* 走 replaceRange：保留撤销历史与滚动位置（setValue 会清空撤销并跳回文首） */
      if (ed && ed.replaceRange) {
        ed.replaceRange(ls, le, next, ls, ls + next.length);
        return;
      }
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
      if (ed && ed.replaceRange) {
        ed.replaceRange(le, le, '\n' + line, le + 1, le + 1 + line.length);
        return;
      }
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
      if (back && idx < 0) idx = hay.lastIndexOf(needle);
      findState.total = hay.split(needle).length - 1;
      if (idx < 0) { UI.toast('未找到：' + q); return; }
      ta.setSelectionRange(idx, idx + q.length);
      const line = ta.value.slice(0, idx).split('\n').length;
      const lh = Math.max(16, Math.round(ta.scrollHeight / Math.max(1, ta.value.split('\n').length)));
      ta.scrollTop = Math.max(0, (line - 4) * lh);
      caret();
    }
    function replaceOne(pb) {
      if (!ta || !findState.q) return;
      let a = ta.selectionStart, b = ta.selectionEnd;
      /* 没有选中当前匹配时，先定位到下一个匹配再替换；
         不要出现“点了替换却只跳转、必须再点一次”的交互。 */
      if (ta.value.slice(a, b).toLowerCase() !== findState.q.toLowerCase()) {
        findNext(false);
        a = ta.selectionStart; b = ta.selectionEnd;
        if (ta.value.slice(a, b).toLowerCase() !== findState.q.toLowerCase()) return;
      }
      ta.setRangeText(findState.r, a, b, 'end'); notify(); findNext(false);
      const c = $('[data-fcount]', pb); if (c) c.textContent = '已替换 1 处';
    }
    function replaceAll(pb) {
      if (!ta || !findState.q) return;
      const re = new RegExp(findState.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      const n = (ta.value.match(re) || []).length;
      if (!n) { UI.toast('没有匹配'); return; }
      const v = ta.value;
      const nv = v.replace(re, findState.r);
      /* 全部替换也要能撤销，且不要把视图跳回文件开头 */
      if (ed && ed.replaceRange) {
        const a = ta.selectionStart;
        ed.replaceRange(0, v.length, nv, a, a);
      } else setAll(nv);
      const c = $('[data-fcount]', pb); if (c) c.textContent = '已替换 ' + n + ' 处';
    }
    function closeFind(restoreFocus) {
      const wasOpen = !findbar.hidden;
      findbar.hidden = true;
      findbar.innerHTML = '';
      /* 从查找栏退出时把焦点还给代码区，否则后续键入/返回都落在空处 */
      if (wasOpen && restoreFocus && ta) { try { ta.focus(); } catch (e) { } }
    }
    function openFind() {
      closeMenu();                       // 操作菜单是绝对定位的，会和查找栏叠在一起
      const sel = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
      const canGlobal = typeof opt.getFiles === 'function';
      findbar.innerHTML = '<div class="ed-find-row">' +
          '<input class="input" data-fq placeholder="查找内容" value="' + esc(sel) + '">' +
          '<button class="ed-k" data-find-clear title="清空">清空</button>' +
          '<button class="ed-k" data-find-close title="关闭">关闭</button></div>' +
        '<div class="ed-find-row">' +
          '<input class="input" data-fr placeholder="替换为（可空）">' +
          '<button class="ed-k" data-find-prev title="上一个" aria-label="上一个">↑</button>' +
          '<button class="ed-k" data-find-next title="下一个" aria-label="下一个">↓</button>' +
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
      /* 跳转时按“软键盘当前是否可见”决定焦点：
         可见→恢复到原来的输入框，键盘不闪退；
         不可见→绝不再 focus 输入框，避免跳转后自动弹出键盘。 */
      function imeIsVisible() {
        try {
          if (window.Native && Native.imeVisible) {
            const r = JSON.parse(Native.imeVisible() || '{}');
            if (r && r.ok) return !!r.visible;
          }
        } catch (e) { }
        return !!(window.visualViewport && window.visualViewport.height < innerHeight - 80);
      }
      let navReturn = null, navIme = false;
      findbar.addEventListener('pointerdown', function (e) {
        const t = e.target && e.target.closest ? e.target.closest('[data-find-prev],[data-find-next],[data-find-replace],[data-find-all]') : null;
        navReturn = (t && (document.activeElement === fq || document.activeElement === fr)) ? document.activeElement : null;
        navIme = imeIsVisible();
      }, true);
      const afterNav = function () {
        if (navReturn && navIme) { try { navReturn.focus({ preventScroll: true }); } catch (e) { try { navReturn.focus(); } catch (x) { } } }
        else if (!navIme && document.activeElement === ta) { try { ta.blur(); } catch (e) { } }
        navReturn = null; navIme = false;
      };
      $('[data-find-prev]', findbar).onclick = function () { findNext(true, fq.value); refresh(); afterNav(); };
      $('[data-find-next]', findbar).onclick = function () { findNext(false, fq.value); refresh(); afterNav(); };
      $('[data-find-replace]', findbar).onclick = function () { findState.q = fq.value; findState.r = fr.value; replaceOne(findbar); refresh(); afterNav(); };
      $('[data-find-all]', findbar).onclick = function () { findState.q = fq.value; findState.r = fr.value; replaceAll(findbar); refresh(); afterNav(); };
      $('[data-find-close]', findbar).onclick = function () { closeFind(true); };
      $('[data-find-clear]', findbar).onclick = function () { fq.value = ''; fr.value = ''; refresh(); fq.focus(); };
      const g = $('[data-find-global]', findbar);
      if (g) g.onclick = function () { closeFind(); openGlobalSearch(fq.value); };
      /* 键盘：Enter = 下一个（Shift+Enter 上一个），替换框里 Enter = 替换并跳到下一个，
         Esc = 关闭并把焦点还给代码区（软键盘不要被莫名收起后无法继续输入） */
      fq.addEventListener('keydown', function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          findNext(!!e.shiftKey, fq.value); refresh(); fq.focus();
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); closeFind(true); }
      });
      fr.addEventListener('keydown', function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          findState.q = fq.value; findState.r = fr.value;
          replaceOne(findbar); refresh(); fr.focus();
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); closeFind(true); }
      });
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
      const old = getValue();
      let v = old;
      if (cfg.trim !== false) v = v.replace(/[ \t]+$/gm, '');
      v = reindentText(v, lang, unit);
      if (v !== old) {
        /* 格式化同样要保留撤销历史与当前光标附近位置 */
        if (ed && ed.replaceRange && ta) {
          const a = Math.min(ta.selectionStart, v.length);
          ed.replaceRange(0, old.length, v, a, a);
        } else setAll(v);
      }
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
    function gotoOffset(off) {
      if (!ta) return;
      off = Math.max(0, Math.min(ta.value.length, off || 0));
      try { ta.focus(); ta.setSelectionRange(off, off); } catch (e) { }
      var line = ta.value.slice(0, off).split('\n').length;
      var lh = Math.max(16, Math.round(ta.scrollHeight / Math.max(1, ta.value.split('\n').length)));
      ta.scrollTop = Math.max(0, (line - 4) * lh);
      caret();
    }

    function lsSymbols() {
      if (window.LanguageService && typeof LanguageService.symbols === 'function') {
        return LanguageService.symbols(ta ? ta.value : '', lang, currentFileName());
      }
      return window.CodeIntel ? CodeIntel.extractSymbols(ta ? ta.value : '', lang) : [];
    }

    let problemList = [];
    let problemTimer = 0;
    let problemSeq = 0;

    function updateProblemBadge() {
      const b = $('[data-ed-problems]', bottom);
      if (!b) return;
      const n = problemList.length;
      b.textContent = n ? '问题 ' + n : '问题 0';
      b.classList.toggle('bad', n > 0);
    }

    function scheduleProblemCheck() {
      clearTimeout(problemTimer);
      problemTimer = setTimeout(function () {
        const idle = window.requestIdleCallback;
        if (idle) idle(function () { try { checkProblems(true); } catch (e) { } }, { timeout: 2000 });
        else checkProblems(true);
      }, 900);
    }

    /* 语法检查的成本随全文线性增长：超大文件直接跳过（编辑器里高亮更重要），
       内容没变则复用上次结果，避免每次停手都整篇复检。 */
    let problemSig = '';
    const PROBLEM_MAX_CHARS = 200000;
    const PROBLEM_MAX_LINES = 4000;
    function checkProblems(silent, onDone) {
      const seq = ++problemSeq;
      const text = ta ? ta.value : '';
      const finish = function (list) {
        if (seq !== problemSeq) return;
        problemList = list || [];
        updateProblemBadge();
        if (typeof onDone === 'function') onDone(problemList);
      };
      const lines = text.split('\n').length;
      if (text.length > PROBLEM_MAX_CHARS || lines > PROBLEM_MAX_LINES) {
        finish([]);
        return;
      }
      const sig = lang + ':' + text.length + ':' + lines + ':' + text.slice(0, 400) + ':' + text.slice(-400);
      if (sig === problemSig && typeof onDone !== 'function') { finish(problemList); return; }
      problemSig = sig;
      if (lang === 'py' && window.Py && Py.available && Py.available()) {
        Py.check(ta ? ta.value : '').then(function (j) {
          finish(j && j.ok === false ? [{ message: j.err || j.error || 'Python 语法错误', line: j.line || 1 }] : []);
        }, function () { finish([]); });
        return;
      }
      try {
        /* 硬约束：编辑器里的实时诊断只能用静态分析（validate 只编译不执行）。
           没有 validate 时宁可不检查，也绝不回退到 compile（它会执行脚本体，
           等于用户每敲一次代码就把网络请求/副作用/死循环跑一遍）。 */
        if (window.Engine && typeof Engine.validate === 'function') {
          Engine.validate(ta ? ta.value : '', 'editor-check');
        }
        finish([]);
      } catch (e) {
        finish([{ message: (e && e.message) || '语法错误', line: 1 }]);
      }
    }

    function openProblems() {
      UI.toast('正在检查当前文件…');
      checkProblems(false, function (list) {
        const rows = list.length ? list.map(function (p, i) {
          const line = Math.max(1, p.line || 1);
          const src = (ta ? ta.value : '').split('\n')[line - 1] || '';
          return '<button type="button" class="row tap" data-prob="' + i + '"><div class="t">' +
            '<div class="nm">' + esc(p.message || '错误') + '</div>' +
            '<div class="ds">第 ' + line + ' 行 · ' + esc(src.trim().slice(0, 60)) + '</div></div><div class="arw">›</div></button>';
        }).join('') : '<div class="st-note" style="padding:18px 10px">没有发现问题 · 已检查当前文件</div>';
        UI.sheet('<div class="sheet-hd">问题 · ' + list.length + '</div><div class="rows">' + rows + '</div>' +
          '<div class="btn-row"><button class="btn ghost" data-prob-recheck>重新检查</button><button class="btn ghost" data-prob-close>关闭</button></div>', {
          onOpen: function (pb) {
            Array.prototype.forEach.call(pb.querySelectorAll('[data-prob]'), function (b) {
              b.onclick = function () {
                const p = list[+b.dataset.prob];
                UI.closeSheet();
                gotoOffset(lineOffset(ta.value, p.line || 1, 0));
              };
            });
            const rc = pb.querySelector('[data-prob-recheck]');
            if (rc) rc.onclick = function () { UI.closeSheet(); setTimeout(openProblems, 120); };
            const cl = pb.querySelector('[data-prob-close]');
            if (cl) cl.onclick = function () { UI.closeSheet(); };
          }
        });
      });
    }

    function openOutline() {
      var syms = lsSymbols();
      var html = '<div class="sheet-hd">当前文件大纲</div><div class="rows">' +
        (syms.length ? syms.map(function (s, i) {
          return '<button type="button" class="row tap" data-ol="' + i + '"><div class="t">' +
            '<div class="nm">' + esc(s.name) + '</div><div class="ds">' + esc(s.kind || '') + ' · 第 ' + s.line + ' 行</div></div><div class="arw">›</div></button>';
        }).join('') : '<div class="st-note" style="padding:18px 10px">当前文件没有可识别符号</div>') +
        '</div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          Array.prototype.forEach.call(pb.querySelectorAll('[data-ol]'), function (b) {
            b.onclick = function () {
              var s = syms[+b.dataset.ol];
              UI.closeSheet();
              gotoOffset(lineOffset(ta.value, s.line, s.col || 0));
            };
          });
        }
      });
    }

    function currentWord() {
      if (!ta) return '';
      if (ta.selectionStart !== ta.selectionEnd) return String(ta.value.slice(ta.selectionStart, ta.selectionEnd) || '').trim();
      return String((window.CodeIntel ? CodeIntel.wordAt(ta.value, ta.selectionStart).word : '') || '');
    }

    function langOfFile(file) { return /\.py$/i.test(String(file || '')) ? 'py' : 'js'; }
    function codeOnly(file, text, offset) {
      try { return !window.CodeIntel || CodeIntel.inCode(String(text || ''), offset, langOfFile(file)); } catch (e) { return true; }
    }
    function replaceCodeOnly(file, text, re, replacement) {
      text = String(text || '');
      re.lastIndex = 0;
      var out = '', last = 0, m;
      while ((m = re.exec(text)) !== null) {
        if (!codeOnly(file, text, m.index)) continue;
        out += text.slice(last, m.index) + replacement;
        last = m.index + m[0].length;
        if (!re.global) break;
      }
      return out + text.slice(last);
    }

    function openReferences() {
      var name = currentWord();
      if (!name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) { UI.toast('先选中一个符号或把光标放在符号上'); return; }
      var files = (opt.getFiles && opt.getFiles()) || {};
      if (!Object.prototype.hasOwnProperty.call(files, currentFileName())) files[currentFileName()] = ta ? ta.value : '';
      var re = new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
      var hits = [];
      Object.keys(files).forEach(function (file) {
        var full = String(files[file] || '');
        var lines = full.split('\n');
        var base = 0;
        lines.forEach(function (line, i) {
          re.lastIndex = 0;
          var m;
          while ((m = re.exec(line)) !== null) {
            var abs = base + m.index;
            if (!codeOnly(file, full, abs)) continue;
            hits.push({ file: file, line: i + 1, col: m.index, text: line.trim().slice(0, 80) });
            if (hits.length > 200) break;
          }
          base += line.length + 1;
        });
      });
      var html = '<div class="sheet-hd">引用 · ' + esc(name) + '</div><div class="rows">' +
        (hits.length ? hits.map(function (h, i) {
          return '<button type="button" class="row tap" data-ref="' + i + '"><div class="t">' +
            '<div class="nm">' + esc(h.file) + ' : ' + h.line + '</div><div class="ds">' + esc(h.text) + '</div></div><div class="arw">›</div></button>';
        }).join('') : '<div class="st-note" style="padding:18px 10px">没有找到引用</div>') + '</div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          Array.prototype.forEach.call(pb.querySelectorAll('[data-ref]'), function (b) {
            b.onclick = function () {
              var h = hits[+b.dataset.ref];
              UI.closeSheet();
              var off = lineOffset(files[h.file] || '', h.line, h.col);
              if (h.file === currentFileName()) gotoOffset(off);
              else if (typeof opt.onOpenFile === 'function') opt.onOpenFile(h.file, off, name.length);
            };
          });
        }
      });
    }

    function openRename() {
      var oldName = currentWord();
      if (!oldName || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(oldName)) { UI.toast('先选中一个符号或把光标放在符号上'); return; }
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">重命名符号</div>' +
        '<div class="d1-note">当前：' + esc(oldName) + '；同站点所有文件一起替换。</div>' +
        '<input class="input" data-rn value="' + esc(oldName) + '">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>重命名</button></div></div>', {
        onOpen: function (pb) {
          var input = pb.querySelector('[data-rn]');
          pb.querySelector('[data-c]').onclick = function () { UI.closeSheet(); };
          pb.querySelector('[data-ok]').onclick = function () {
            var nn = String(input.value || '').trim();
            if (!nn || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(nn)) { UI.toast('名称不合法'); return; }
            if (nn === oldName) { UI.closeSheet(); return; }
            var re = new RegExp('\\b' + oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
            var files = (opt.getFiles && opt.getFiles()) || {};
            if (!Object.prototype.hasOwnProperty.call(files, currentFileName())) files[currentFileName()] = ta ? ta.value : '';
            Object.keys(files).forEach(function (f) { files[f] = replaceCodeOnly(f, files[f], re, nn); });
            UI.closeSheet();
            if (typeof opt.onFilesChange === 'function') {
              opt.onFilesChange(files);
              UI.toast('已重命名 ' + oldName + ' → ' + nn);
            } else {
              setAll(files[currentFileName()] || '');
              dirty = true;
              UI.toast('已重命名当前文件');
            }
          };
        }
      });
    }

    function openFolding() {
      var svc = window.LanguageService && LanguageService.lezer;
      if (!svc || !svc.ready || !svc.ready()) { UI.toast('AST 语言包还在加载'); return; }
      var ranges = svc.folding(ta ? ta.value : '', lang) || [];
      var html = '<div class="sheet-hd">结构范围</div><div class="rows">' +
        (ranges.length ? ranges.slice(0, 40).map(function (r, i) {
          return '<button type="button" class="row tap" data-fold="' + i + '"><div class="t">' +
            '<div class="nm">' + esc(r.label || 'block') + '</div><div class="ds">第 ' + r.from + ' – ' + r.to + ' 行</div></div><div class="arw">选中</div></button>';
        }).join('') : '<div class="st-note" style="padding:18px 10px">没有可折叠范围</div>') + '</div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          Array.prototype.forEach.call(pb.querySelectorAll('[data-fold]'), function (b) {
            b.onclick = function () {
              var r = ranges[+b.dataset.fold];
              UI.closeSheet();
              var s = lineOffset(ta.value, r.from, 0);
              var e = lineOffset(ta.value, r.to, 0);
              try { ta.focus(); ta.setSelectionRange(s, e); } catch (x) { }
              gotoOffset(s);
            };
          });
        }
      });
    }

    function matchBracketAt(text, pos) {
      var open = '([{', close = ')]}';
      var ch = text.charAt(pos), at = pos;
      if (open.indexOf(ch) < 0 && close.indexOf(ch) < 0) {
        ch = text.charAt(pos - 1); at = pos - 1;
      }
      var oi = open.indexOf(ch), ci = close.indexOf(ch);
      if (oi < 0 && ci < 0) return null;
      var target = oi >= 0 ? close.charAt(oi) : open.charAt(ci);
      var dir = oi >= 0 ? 1 : -1, depth = 0;
      for (var i = at; i >= 0 && i < text.length; i += dir) {
        if (window.CodeIntel && CodeIntel.inCode && !CodeIntel.inCode(text, i, lang)) continue;
        var c = text.charAt(i);
        if (c === ch) depth++;
        else if (c === target) {
          depth--;
          if (depth === 0) return i;
        }
      }
      return null;
    }

    function openBracketMatch() {
      if (!ta) return;
      var p = matchBracketAt(ta.value, ta.selectionStart);
      if (p == null) { UI.toast('光标不在括号上'); return; }
      var line = ta.value.slice(0, p).split('\n').length;
      gotoOffset(p);
      UI.toast('匹配括号：第 ' + line + ' 行');
    }

    function openFoldView() {
      var svc = window.LanguageService && LanguageService.lezer;
      if (!svc || !svc.ready || !svc.ready()) { UI.toast('AST 语言包还在加载'); return; }
      var ranges = svc.folding(ta ? ta.value : '', lang) || [];
      if (!ranges.length) { UI.toast('没有可折叠范围'); return; }
      var host = (ed && ed.el) || root;
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      var old = host.querySelector('.ce-foldview'); if (old) old.remove();
      var layer = document.createElement('div');
      layer.className = 'ce-foldview';
      layer.style.cssText = 'position:absolute;inset:0;z-index:40;overflow:auto;background:var(--bg);color:var(--txt);font:12px/1.7 var(--mono);padding:10px 12px;box-sizing:border-box';
      var folded = {};
      var byStart = {};
      ranges.forEach(function (r) {
        if (!byStart[r.from] || byStart[r.from].to < r.to) byStart[r.from] = r;
      });
      function draw() {
        var lines = String(ta ? ta.value : '').split('\n');
        var out = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font:600 12px var(--sans)">' +
          '<span>折叠视图（只读）</span><span><button type="button" data-fv-close style="background:transparent;border:1px solid var(--line);color:var(--txt2);border-radius:8px;padding:3px 9px">退出</button></span></div>';
        for (var i = 1; i <= lines.length; i++) {
          var r = byStart[i];
          if (folded[i] && r) {
            out += '<div style="display:flex;gap:8px;color:var(--txt3)"><button type="button" data-fv="' + i + '" style="background:transparent;border:0;color:var(--accent);font:12px var(--mono)">▸</button><span>' +
              esc(String(lines[i - 1] || '').slice(0, 80)) + ' … (' + Math.max(0, r.to - i) + ' 行)</span></div>';
            i = r.to;
            continue;
          }
          out += '<div style="display:flex;gap:8px"><span style="color:var(--txt3);min-width:28px;text-align:right">' + i + '</span>' +
            (r ? '<button type="button" data-fv="' + i + '" style="background:transparent;border:0;color:var(--accent);font:12px var(--mono)">▾</button>' : '<span style="min-width:12px"></span>') +
            '<span style="white-space:pre-wrap;word-break:break-word">' + esc(lines[i - 1]) + '</span></div>';
        }
        layer.innerHTML = out;
        layer.querySelector('[data-fv-close]').onclick = function () { layer.remove(); };
        Array.prototype.forEach.call(layer.querySelectorAll('[data-fv]'), function (b) {
          b.onclick = function () { var n = +b.dataset.fv; folded[n] = !folded[n]; draw(); };
        });
      }
      draw();
      host.appendChild(layer);
    }

    function ensureCM(cb) {
      if (window.SourceVerseCM) { cb(true); return; }
      var old = document.querySelector('script[data-cm6]');
      if (old) { old.addEventListener('load', function () { cb(!!window.SourceVerseCM); }); return; }
      var s = document.createElement('script');
      s.src = 'lang/cm6.js'; s.dataset.cm6 = '1';
      s.onload = function () { cb(!!window.SourceVerseCM); };
      s.onerror = function () { cb(false); };
      document.head.appendChild(s);
    }

    function openAdvancedEditor() {
      if (!ta) return;
      ensureCM(function (ok) {
        if (!ok) { UI.toast('CodeMirror 语言包加载失败'); return; }
        var CM = window.SourceVerseCM;
        var old = document.querySelector('.cm-adv');
        if (old) old.remove();
        var fnames = (opt.fileTabs && typeof opt.fileTabs.files === 'function') ? (opt.fileTabs.files() || []) : [];
        var curFile = currentFileName();
        if (!fnames.length) fnames = [curFile];
        if (fnames.indexOf(curFile) < 0) fnames.unshift(curFile);
        var layer = document.createElement('div');
        layer.className = 'cm-adv';
        /* 交互审核 P0：全屏编辑器是 1300，这里原来 120 会被完全盖住，点了没反应 */
    layer.style.cssText = 'position:fixed;inset:0;z-index:1400;background:var(--bg);display:flex;flex-direction:column';
        layer.innerHTML = '<style>' +
          '.cm-adv-bar{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line);background:var(--surface);flex-wrap:nowrap;min-height:54px;box-sizing:border-box}' +
          '.cm-adv-title{flex:0 0 auto;white-space:nowrap;font:600 13px var(--sans);color:var(--txt)}' +
          '.cm-adv-sub{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:10px var(--mono);color:var(--txt3)}' +
          '.cm-adv-actions{display:flex;gap:8px;flex:0 0 auto}' +
          '.cm-adv-actions .btn{white-space:nowrap;min-width:54px;min-height:34px;padding:5px 12px}' +
          '.cm-adv-subbar{display:flex;align-items:center;gap:6px;padding:5px 10px;border-bottom:1px solid var(--line);background:rgba(255,255,255,.02);min-height:36px;box-sizing:border-box;white-space:nowrap;overflow:hidden}' +
          '.cm-adv-file{font:11px var(--mono);color:var(--txt);overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0;background:transparent;border:0;outline:0;appearance:none;padding:2px 0}' +
          '.cm-adv-dirty{font:10px var(--mono);color:#ffb3c8;flex:0 0 auto;display:none}' +
          '.cm-adv-subbar .mini{border:1px solid var(--line);background:transparent;color:var(--txt2);border-radius:7px;padding:3px 8px;font:10px var(--mono);flex:0 0 auto}' +
          '.cm-fold-card{display:inline-flex;align-items:center;gap:6px;max-width:calc(100vw - 96px);' +
          'padding:2px 8px;margin:0 2px;border:1px solid rgba(255,110,150,.45);border-radius:8px;' +
          'background:rgba(255,110,150,.10);color:#ffb3c8;font:11px/1.5 var(--mono);vertical-align:middle;cursor:pointer}' +
          '.cm-fold-card b{font-weight:700;color:#ff8fb0}.cm-fold-card span{color:var(--txt2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
          '.cm-foldPlaceholder{display:inline-flex;align-items:center;padding:1px 7px;border:1px solid rgba(255,110,150,.45);border-radius:7px;background:rgba(255,110,150,.10);color:#ffb3c8;font:11px var(--mono)}' +
          '</style>' +
          '<div class="cm-adv-bar">' +
          '<b class="cm-adv-title">高级编辑</b><span class="cm-adv-sub">结构折叠 · 点折叠卡展开</span>' +
          '<div class="cm-adv-actions"><button type="button" data-cm-fold class="btn ghost">折叠</button><button type="button" data-cm-cancel class="btn ghost">取消</button><button type="button" data-cm-save class="btn pri">保存</button></div></div>' +
          '<div class="cm-adv-subbar"><button type="button" class="cm-adv-file" data-cm-file data-value="' + esc(curFile) + '">' + esc(curFile) + ' ▾</button><span class="cm-adv-dirty" data-cm-dirty>● 未保存</span>' +
          '<button type="button" class="mini" data-cm-undo>撤销</button><button type="button" class="mini" data-cm-redo>重做</button><button type="button" class="mini" data-cm-find>查找</button><button type="button" class="mini" data-cm-history>历史</button><button type="button" class="mini" data-cm-api>API</button></div>' +
          '<div data-cm-host style="flex:1;min-height:0;overflow:auto"></div>';
        document.body.appendChild(layer);
    /* 交互审核 R-03：这一层盖在编辑器上，返回应先关它；否则 boot.js 的
       __codeOverlayBack 会先把底层编辑器销毁，未保存内容静默丢失。 */
    window.__advEditBack = function () {
      if (!document.body.contains(layer)) { window.__advEditBack = null; return false; }
      /* 这一层里没有落盘的改动会在关闭时丢掉——返回键必须和「关闭」一样被拦一次。 */
      UI.dialog({
        title: '关闭高级编辑？',
        msg: '这一层里未保存的改动会丢失。',
        okText: '关闭', cancelText: '继续编辑', danger: true,
        onOk: function () { layer.remove(); window.__advEditBack = null; }
      });
      return true;
    };
        var host = layer.querySelector('[data-cm-host]');
        var langExt = [];
        try {
          if (lang === 'py') langExt = [CM.python()];
          else if (lang === 'js') langExt = [CM.javascript()];
        } catch (e) { }
        var semanticFold = CM.codeFolding({
          preparePlaceholder: function (state, range) {
            var a = state.doc.lineAt(range.from), b = state.doc.lineAt(range.to);
            var first = a.text.replace(/\s+/g, ' ').trim();
            var kind = /^\s*(export\s+default|function|class)\b/.test(a.text) ? '入口' : /\(/.test(a.text) ? '函数' : '块';
            return { kind: kind, lines: Math.max(1, b.number - a.number + 1), from: a.number, to: b.number, first: first.slice(0, 48) };
          },
          placeholderDOM: function (view, onclick, prep) {
            var el = document.createElement('span');
            el.className = 'cm-fold-card';
            el.title = prep.first || '';
            el.innerHTML = '<b>▸ ' + esc(prep.kind) + '</b><span>' + prep.lines + ' 行 · ' + prep.from + '–' + prep.to + '</span>';
            el.onclick = function (e) { e.preventDefault(); onclick(e); };
            return el;
          }
        });
        var cmDirty = false;
        var dirtyEl = layer.querySelector('[data-cm-dirty]');
        function markDirty() { cmDirty = true; if (dirtyEl) dirtyEl.style.display = 'inline'; }
        var view = new CM.EditorView({
          parent: host,
          state: CM.EditorState.create({
            doc: ta.value,
            extensions: [
              CM.basicSetup,
              langExt,
              semanticFold,
              CM.autocompletion({
                override: [function (ctx) {
                  try {
                    if (localStorage.getItem('rouparser.editor.complete') === '0') return null;
                    if (!window.CodeIntel) return null;
                    var text = ctx.state.doc.toString();
                    var p = ctx.pos;
                    if (!CodeIntel.inCode(text, p, lang)) return null;
                    var word = ctx.matchBefore(/[A-Za-z_$][A-Za-z0-9_$]*/);
                    if (!word || word.from === word.to) return null;
                    var files = (opt.getFiles && opt.getFiles()) || {};
                    files[currentFileName()] = text;
                    var res = CodeIntel.complete(text, p, lang, files);
                    if (!res || !res.items || !res.items.length) return null;
                    return {
                      from: res.start,
                      options: res.items.slice(0, 30).map(function (it) {
                        return { label: it.label, detail: it.detail || '', info: it.doc || '', type: it.kind || 'text', apply: it.label };
                      })
                    };
                  } catch (e) { return null; }
                }]
              }),
              CM.EditorView.updateListener.of(function (u) { if (u.docChanged) markDirty(); }),
              CM.EditorView.theme({
                '&': { height: '100%', background: 'var(--bg)', color: 'var(--txt)' },
                '.cm-content': { font: '12.5px/1.65 var(--mono)', padding: '10px 0' },
                '.cm-line': { padding: '0 10px' },
                '.cm-gutters': { background: 'var(--surface)', color: 'var(--txt3)', border: '0', minWidth: '42px', font: '10px/1.65 var(--mono)' },
                '.cm-activeLine': { background: 'rgba(255,255,255,.04)' },
                '.cm-activeLineGutter': { background: 'rgba(255,255,255,.04)' },
                '.cm-scroller': { overflow: 'auto', overscrollBehavior: 'contain' }
              }, { dark: true })
            ]
          })
        });
        var prevBack = window.__pageBack;
        var foldKey = 'rouparser.folds.' + draftKey;
        function saveFolds() {
          try {
            var ranges = [];
            var set = CM.foldedRanges(view.state);
            if (set && set.between) {
              set.between(0, view.state.doc.length, function (from, to) {
                ranges.push([view.state.doc.lineAt(from).number, view.state.doc.lineAt(to).number]);
              });
            }
            if (ranges.length) localStorage.setItem(foldKey, JSON.stringify(ranges.slice(0, 50)));
            else localStorage.removeItem(foldKey);
          } catch (e) { }
        }
        function restoreFolds() {
          try {
            var raw = localStorage.getItem(foldKey);
            if (!raw) return;
            var ranges = JSON.parse(raw);
            ranges.forEach(function (r) {
              var a = Number(r[0]), b = Number(r[1]);
              if (!(a >= 1 && b >= a && b <= view.state.doc.lines)) return;
              var from = view.state.doc.line(a).from;
              var to = view.state.doc.line(b).to;
              view.dispatch({ effects: CM.foldEffect.of({ from: from, to: to }) });
            });
          } catch (e) { }
        }
        setTimeout(restoreFolds, 80);
        function closeNow() {
          try { saveFolds(); } catch (e) { }
          try { if (window.__pageBack === backHook) window.__pageBack = prevBack; } catch (e) { }
          try { view.destroy(); } catch (e) { }
          layer.remove();
        }
        function requestClose() {
          if (!cmDirty) { closeNow(); return; }
          UI.dialog({
            title: '放弃修改？', msg: '高级编辑里还有未保存的修改。',
            okText: '放弃', danger: true, onOk: closeNow
          });
        }
        function backHook() { requestClose(); return true; }
        window.__pageBack = backHook;
        var fileSel = layer.querySelector('[data-cm-file]');
        if (fileSel) fileSel.onclick = function () {
          UI.picker({
            title: '选择文件', value: fileSel.dataset.value || curFile, anchor: fileSel,
            options: fnames.map(function (f) { return { value: f, label: f }; }),
            onPick: function (target) {
              if (!target || target === curFile) return;
              var doSwitch = function () {
                var files = (opt.getFiles && opt.getFiles()) || {};
                files[curFile] = view.state.doc.toString();
                if (typeof opt.onFilesChange === 'function') opt.onFilesChange(files);
                closeNow();
                if (opt.fileTabs && typeof opt.fileTabs.onSelect === 'function') opt.fileTabs.onSelect(target);
                setTimeout(function () { openAdvancedEditor(); }, 420);
              };
              if (!cmDirty) { doSwitch(); return; }
              UI.dialog({
                title: '切换文件', msg: '先保存当前修改，再切换到 ' + target + '？',
                okText: '保存并切换', onOk: doSwitch
              });
            }
          });
        };
        var foldBtn = layer.querySelector('[data-cm-fold]');
        if (foldBtn) foldBtn.onclick = function () { try { CM.foldAll(view); } catch (e) { UI.toast('当前文件不可折叠'); } };
        var undoBtn = layer.querySelector('[data-cm-undo]');
        if (undoBtn) undoBtn.onclick = function () { try { CM.undo(view); } catch (e) { } };
        var redoBtn = layer.querySelector('[data-cm-redo]');
        if (redoBtn) redoBtn.onclick = function () { try { CM.redo(view); } catch (e) { } };
        var findBtn = layer.querySelector('[data-cm-find]');
        if (findBtn) findBtn.onclick = function () { try { CM.openSearchPanel(view); } catch (e) { UI.toast('查找不可用'); } };
        var histBtn = layer.querySelector('[data-cm-history]');
        var apiBtn = layer.querySelector('[data-cm-api]');
        if (apiBtn) apiBtn.onclick = function () { openApiPanel(); };
        if (histBtn) histBtn.onclick = function () {
          var goHist = function () { closeNow(); openHistory(); };
          if (!cmDirty) { goHist(); return; }
          UI.dialog({ title: '查看历史', msg: '高级编辑里有未保存修改，放弃并查看历史？', okText: '放弃', danger: true, onOk: goHist });
        };
        layer.querySelector('[data-cm-cancel]').onclick = requestClose;
        layer.querySelector('[data-cm-save]').onclick = function () {
          var v = view.state.doc.toString();
          var caret = view.state.selection.main.head;
          closeNow();
          setAll(v);
          setTimeout(function () { try { gotoOffset(caret); } catch (e) { } }, 0);
          dirty = true;
          status('已从高级编辑更新');
          UI.toast('已更新内容，记得保存');
        };
      });
    }

    function openPalette() {
      if (!window.CommandPalette) { UI.toast('命令面板未加载'); return; }
      var items = [];
      var cur = currentFileName();
      var files = (opt.getFiles && opt.getFiles()) || {};
      Object.keys(files).forEach(function (f) {
        items.push({ label: f, kind: '文件', detail: f === cur ? '当前' : '', run: function () {
          if (f !== cur && opt.fileTabs && opt.fileTabs.onSelect) opt.fileTabs.onSelect(f);
        } });
      });
      lsSymbols().forEach(function (s) {
        items.push({ label: s.name, kind: '符号', detail: (s.kind || '') + ' · 第 ' + s.line + ' 行', run: function () {
          gotoOffset(lineOffset(ta.value, s.line, s.col || 0));
        } });
      });
      [
        { label: '查找 / 替换', kind: '命令', run: function () { openFind(); } },
        { label: '切换注释', kind: '命令', run: function () { toggleComment(); } },
        { label: '增加缩进', kind: '命令', run: function () { indentBlock(false); } },
        { label: '减少缩进', kind: '命令', run: function () { indentBlock(true); } },
        { label: '格式化当前文件', kind: '命令', run: function () { formatCurrent(); } },
        { label: '全选', kind: '命令', run: function () { if (ta) { ta.focus(); ta.select(); } } },
        { label: '复制当前行', kind: '命令', run: function () { duplicateLine(); } },
        { label: '当前文件大纲', kind: '命令', run: function () { openOutline(); } },
        { label: '结构范围', kind: '命令', run: function () { openFolding(); } },
        { label: '高级编辑（可折叠）', kind: '命令', run: function () { openAdvancedEditor(); } },
        { label: '折叠视图', kind: '命令', run: function () { openFoldView(); } },
        { label: '匹配括号', kind: '命令', run: function () { openBracketMatch(); } },
        { label: '查找引用', kind: '命令', run: function () { openReferences(); } },
        { label: '重命名符号', kind: '命令', run: function () { openRename(); } },
        { label: '本地历史', kind: '命令', run: function () { openHistory(); } },
        { label: '问题', kind: '命令', run: function () { openProblems(); } }
      ].forEach(function (x) { items.push(x); });
      CommandPalette.open(items);
    }

    function openMore() {
      closeFind();
      let html = '<div class="ed-menu-h">编辑操作</div><div class="ed-menu-row">' +
          '<button data-mo="palette">命令面板</button><button data-mo="outline">大纲</button></div>' +
          '<div class="ed-menu-row"><button data-mo="folding">结构范围</button><button data-mo="adv">高级编辑</button><button data-mo="foldview">折叠视图</button></div>' +
          '<div class="ed-menu-row"><button data-mo="problems">问题</button><button data-mo="history">本地历史</button><button data-mo="refs">引用</button><button data-mo="rename">重命名</button></div>' +
          '<div class="ed-menu-row"><button data-mo="dup">复制当前行</button><button data-mo="comment">切换注释</button></div>' +
        '<div class="ed-menu-row"><button data-mo="in">增加缩进</button><button data-mo="out">减少缩进</button></div>' +
        '<div class="ed-menu-row"><button data-mo="intel">语法补全：' + (completionEnabled() ? '开' : '关') + '</button><button data-ed-diag2>屏幕诊断</button></div>';
      if (opt.extraActions && opt.extraActions.length) {
        html += '<div class="ed-menu-h">脚本</div><div class="ed-menu-row">' +
          opt.extraActions.map(function (a, i) { return '<button data-extra="' + i + '">' + esc(a.label) + '</button>'; }).join('') +
          '</div>';
      }
      showMenu(html, function (menu) {
          $$('[data-mo]', menu).forEach(function (b) {
            b.onclick = function () {
              closeMenu();
              if (b.dataset.mo === 'palette') openPalette();
              else if (b.dataset.mo === 'outline') openOutline();
              else if (b.dataset.mo === 'folding') openFolding();
              else if (b.dataset.mo === 'adv') openAdvancedEditor();
              else if (b.dataset.mo === 'foldview') openFoldView();
              else if (b.dataset.mo === 'bracket') openBracketMatch();
              else if (b.dataset.mo === 'problems') openProblems();
              else if (b.dataset.mo === 'history') openHistory();
              else if (b.dataset.mo === 'refs') openReferences();
              else if (b.dataset.mo === 'rename') openRename();
              else if (b.dataset.mo === 'dup') duplicateLine();
              else if (b.dataset.mo === 'comment') toggleComment();
              else if (b.dataset.mo === 'in') indentBlock(false);
              else if (b.dataset.mo === 'out') indentBlock(true);
              else if (b.dataset.mo === 'intel') {
                var on = !completionEnabled();
                try { localStorage.setItem('rouparser.editor.complete', on ? '1' : '0'); } catch (e) { }
                if (!on) hideIntel();
                UI.toast(on ? '语法补全已开启' : '语法补全已关闭');
              }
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
      bottom.innerHTML = '<div class="ed-symrow"><button type="button" class="ed-scroll" data-scroll="-1" aria-label="向左滚动">‹</button><div class="ed-symbols">' +
        picked.map(function (d) { return '<b data-b="' + d.id + '">' + esc(d.label) + '</b>'; }).join('') +
        '<b class="ed-custom" data-e="customize" title="自定义底部栏">⚙</b></div><button type="button" class="ed-scroll" data-scroll="1" aria-label="向右滚动">›</button></div>' +
        '<div class="ed-status"><span data-ed-pos>行 1 · 列 1</span><i></i><span>' + esc(lang.toUpperCase()) + '</span><i></i><span data-ed-state>' + (autoOn ? '自动保存 开' : '手动保存') + '</span><button type="button" class="ed-problem" data-ed-problems title="检查问题">问题 0</button><button type="button" class="ed-diag" data-ed-diag title="屏幕诊断">ⓘ</button></div>';
      $$('[data-b]', bottom).forEach(function (b) { b.onclick = function () { doBottom(bottomDef(b.dataset.b)); }; });
      const symbols = $('.ed-symbols', bottom);
      $$('[data-scroll]', bottom).forEach(function (b) {
        b.onclick = function () {
          if (!symbols) return;
          symbols.scrollBy({ left: Number(b.dataset.scroll) * Math.max(120, symbols.clientWidth * 0.7), behavior: 'smooth' });
        };
      });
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
      const pb = $('[data-ed-problems]', bottom); if (pb) pb.onclick = openProblems;
      updateProblemBadge();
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

    function currentFileName() {
      return (opt.fileTabs && opt.fileTabs.active) ? String(opt.fileTabs.active() || '') : filename;
    }

    function extraFiles() {
      var out = {};
      if (typeof opt.getFiles !== 'function') return out;
      var all = opt.getFiles() || {};
      var cur = currentFileName();
      Object.keys(all).forEach(function (n) { if (n !== cur) out[n] = all[n]; });
      return out;
    }

    function hideIntel() {
      intelbar.hidden = true;
      intelbar.innerHTML = '';
      intelState = { items: [], idx: 0, start: 0, end: 0, doc: null };
    }

    function lineOffset(text, line, col) {
      var a = 0;
      for (var i = 1; i < line; i++) { var p = text.indexOf('\n', a); if (p < 0) return text.length; a = p + 1; }
      return Math.max(a, Math.min(text.length, a + (col || 0)));
    }

    function showIntelDoc(word) {
      if (!window.CodeIntel || !word) { hideIntel(); return; }
      var fileName = currentFileName();
      var sym = CodeIntel.definition(ta.value, word, lang);
      var doc = sym ? sym.doc : CodeIntel.docFor(word, lang);
      var file = fileName;
      if (!sym && !doc) {
        var all = extraFiles();
        Object.keys(all).some(function (n) {
          var s = CodeIntel.definition(all[n], word, /\.py$/i.test(n) ? 'py' : 'js');
          if (s) { sym = s; doc = s.doc; file = n; return true; }
          return false;
        });
      }
      if (!doc) doc = '这个符号上方没有注释；可在它上一行写注释，选中时就会显示在这里';
      intelState = { items: [], idx: 0, start: 0, end: 0, doc: { name: word, text: doc, file: file, line: sym ? sym.line : 0 } };
      intelbar.hidden = false;
      /* 这条栏是「光标停在某个符号上」的信息条。用户反馈"框里的块太大"，
         所以改成单行：符号名 · 说明（单行省略）· 位置 · 一排 22px 小按钮。 */
      var where = (sym && sym.line ? ':' + sym.line : '');
      intelbar.innerHTML =
        '<div class="ed-intel-doc">' +
          '<b>' + esc(word) + '</b>' +
          '<span>' + esc(doc) + '</span>' +
          '<em>' + esc(where) + '</em>' +
          '<i class="ed-intel-btns">' +
            '<button type="button" data-intel-find title="在文件中查找这个符号">⌕</button>' +
            '<button type="button" data-intel-comment title="对光标所在行（或选中多行）切换注释">#</button>' +
            '<button type="button" data-intel-indent title="增加一级缩进">⇥</button>' +
            '<button type="button" data-intel-def title="跳到它的定义处">→ 定义</button>' +
            '<button type="button" data-intel-close title="关闭">✕</button>' +
          '</i>' +
        '</div>';
      var all = $('[data-intel-all]', intelbar);
      if (all) all.onclick = function () { hideIntel(); try { ta.focus(); ta.setSelectionRange(0, ta.value.length); } catch (e) { } };
      var d = $('[data-intel-def]', intelbar);
      if (d) d.onclick = function () { jumpIntel(word); };
      var c = $('[data-intel-close]', intelbar);
      if (c) c.onclick = function () { hideIntel(); try { ta.focus() } catch (e) { } };
      var fi = $('[data-intel-find]', intelbar);
      if (fi) fi.onclick = function () { hideIntel(); openFind(); };
      var cm = $('[data-intel-comment]', intelbar);
      if (cm) cm.onclick = function () { hideIntel(); toggleComment(); };
      var ind = $('[data-intel-indent]', intelbar);
      if (ind) ind.onclick = function () { hideIntel(); indentBlock(false); };
    }

    /* ---------- 内置 API 目录（js/api-manifest.js 驱动） ----------
       之前编辑器只知道 parse/home/search 这几个钩子，用户在 UI./Net./DB. 后面能调什么、
       参数是什么全靠猜；组件库那边又只插一段字典。这里把内置模块变成可浏览、可搜索、
       点一下就插入调用模板的目录。 */
    function apiRowsHtml(q) {
      var M = window.ApiManifest;
      if (!M || !M.modules) return '<div class="d1-pad"><div class="st-note">API 目录未加载（js/api-manifest.js 缺失）</div></div>';
      var wantPy = lang === 'py';
      var kw = String(q || '').trim().toLowerCase();
      var out = '', n = 0;
      M.modules.forEach(function (mod) {
        if (wantPy && mod.kind === 'js') return;
        if (!wantPy && mod.kind === 'py') return;
        var rows = '';
        (mod.methods || []).forEach(function (m) {
          var hay = (mod.name + ' ' + (m.name || '') + ' ' + (m.sig || '') + ' ' + (m.doc || '')).toLowerCase();
          if (kw && hay.indexOf(kw) < 0) return;
          n++;
          rows += '<button type="button" class="api-row" data-api-mod="' + esc(mod.name) + '" data-api-name="' + esc(m.name || '') + '">' +
            '<code class="api-sig">' + esc(m.sig || (mod.name + '.' + (m.name || '') + '()')) + '</code>' +
            '<span class="api-doc">' + esc(m.doc || '') + '</span></button>';
        });
        if (!rows) return;
        out += '<div class="api-mod"><div class="api-mod-hd"><b>' + esc(mod.name) + '</b><span>' + esc(mod.doc || '') + '</span></div>' + rows + '</div>';
      });
      return n ? out : '<div class="d1-pad"><div class="st-note">没有匹配的 API</div></div>';
    }

    function insertApiCall(modName, methodName) {
      var M = window.ApiManifest;
      var m = null;
      (M && M.modules || []).forEach(function (x) {
        if (x.name !== modName) return;
        (x.methods || []).forEach(function (y) { if (y.name === methodName) m = y; });
      });
      if (!m) return;
      if (lang === 'py') { UI.toast(m.doc || m.sig || ''); return; }
      var params = (m.params || []).filter(function (p) { return p && p.name; });
      var first = params.length ? String(params[0].name) : '';
      var text = modName + '.' + methodName + '(' + first + ')';
      var a = ta.selectionStart;
      replaceIntelRange(text);
      if (first) {
        var s = a + text.length - 1 - first.length;
        try { ta.focus(); ta.setSelectionRange(s, s + first.length); } catch (e) { }
      }
    }

    function openApiPanel() {
      if (!window.ApiManifest) { UI.toast('API 目录未加载'); return; }
      UI.sheet(
        '<style>' +
        '.api-wrap{padding:0 0 10px}' +
        '.api-q{margin:10px 12px;width:calc(100% - 24px)}' +
        '.api-body{max-height:56vh;overflow:auto;-webkit-overflow-scrolling:touch}' +
        '.api-mod{padding:2px 0 6px}' +
        '.api-mod-hd{display:flex;gap:8px;align-items:baseline;padding:8px 12px 4px}' +
        '.api-mod-hd b{font:700 12px var(--mono);color:var(--accent2,#ff8fb0)}' +
        '.api-mod-hd span{font:11px var(--sans);color:var(--txt3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.api-row{display:block;width:100%;text-align:left;padding:7px 12px;border:0;background:transparent;color:var(--txt)}' +
        '.api-row:active{background:rgba(255,255,255,.06)}' +
        '.api-sig{display:block;font:600 11.5px var(--mono);color:var(--info,#7dd3fc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.api-doc{display:block;font:11px var(--sans);color:var(--txt2);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '</style>' +
        '<div class="api-wrap">' +
        '<div class="d1-sheet-h">内置 API 目录 <span style="font:11px var(--sans);color:var(--txt3)">点一行插入调用模板</span></div>' +
        '<input class="input api-q" placeholder="搜索：toast / 抓取 / 收藏 / 缓存 …">' +
        '<div class="api-body"></div>' +
        '<div class="btn-row" style="padding:8px 12px 0"><button class="btn ghost" data-api-close>关闭</button></div></div>',
        {
          onOpen: function (pb) {
            var qEl = pb.querySelector('.api-q');
            var body = pb.querySelector('.api-body');
            if (body) body.innerHTML = apiRowsHtml('');
            if (qEl) qEl.oninput = function () { if (body) body.innerHTML = apiRowsHtml(qEl.value); };
            if (body) body.onclick = function (e) {
              var btn = e.target && e.target.closest ? e.target.closest('[data-api-name]') : null;
              if (!btn) return;
              insertApiCall(btn.getAttribute('data-api-mod'), btn.getAttribute('data-api-name'));
              UI.closeSheet();
            };
            var cl = pb.querySelector('[data-api-close]');
            if (cl) cl.onclick = function () { UI.closeSheet(); };
          }
        }
      );
    }

    /* Python 缺 import 的检测：脚本里用了 lxml./json. 之类但顶部没有对应 import。
       JS 侧的内置模块（UI/Net/DB…）都是全局，不需要 import；Python 的第三方/标准库需要。 */
    function missingPyImports(src) {
      var s = String(src || '');
      var cands = ['lxml', 'bs4', 'requests', 'numpy', 'pandas', 'PIL', 'json', 're', 'time', 'urllib', 'html', 'os', 'sys'];
      var miss = [];
      cands.forEach(function (n) {
        var used = new RegExp('(^|[^\\w.])' + n + '\\.', 'm').test(s);
        if (!used) return;
        var imported = new RegExp('^\\s*(import\\s+' + n + '\\b|from\\s+' + n + '\\b)', 'm').test(s);
        if (!imported) miss.push(n);
      });
      return miss;
    }
    function importLineFor(n) {
      if (n === 'lxml') return 'import lxml.html';
      if (n === 'urllib') return 'import urllib.parse';
      if (n === 'PIL') return 'from PIL import Image';
      if (n === 'bs4') return 'from bs4 import BeautifulSoup';
      return 'import ' + n;
    }
    /* 保存前自动把缺的 import 补到文件顶部（用户要求：需要引入就自动顶部引入）。 */
    function maybeAutoImport() {
      if (lang !== 'py' || !ta) return false;
      var miss = missingPyImports(ta.value);
      if (!miss.length) return false;
      var text = miss.map(importLineFor).join('\n') + '\n';
      var cur = ta.selectionStart;
      var v = ta.value;
      var head = 0;
      var m = /^(#[^\n]*\n|\s*\n)+/.exec(v);
      if (m) head = m[0].length;
      ta.setSelectionRange(head, head);
      replaceIntelRange(text);
      try { ta.setSelectionRange(cur + text.length, cur + text.length); } catch (e) { }
      status('已自动补 import: ' + miss.join(', '));
      return true;
    }

    function replaceIntelRange(text) {
      if (!ta) return;
      var a = ta.selectionStart, b = ta.selectionEnd;
      if (ed && ed.replaceRange) ed.replaceRange(a, b, text, a, a + text.length);
      else {
        ta.setRangeText(text, a, b, 'end');
        try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
      }
      try { ta.focus(); ta.setSelectionRange(a + text.length, a + text.length); } catch (e) { }
      caret();
    }

    function copySelection(cut) {
      if (!ta) return;
      var a = ta.selectionStart, b = ta.selectionEnd;
      if (a === b) { UI.toast('先选中文字'); return; }
      var txt = ta.value.slice(a, b);
      var doCut = function () {
        if (!cut) return;
        if (ed && ed.replaceRange) ed.replaceRange(a, b, '', a, a);
        else { ta.setRangeText('', a, b, 'end'); try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { } }
        try { ta.focus(); ta.setSelectionRange(a, a); } catch (e) { }
        hideIntel(); caret();
      };
      var fallback = function () { UI.copyText(txt, cut ? '已剪切' : '已复制'); doCut(); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { UI.toast(cut ? '已剪切' : '已复制'); doCut(); }, fallback);
        } else fallback();
      } catch (e) { fallback(); }
    }

    function pasteAtCaret() {
      if (!ta) return;
      function insert(t) {
        if (!t) { UI.toast('剪贴板为空'); return; }
        replaceIntelRange(String(t)); hideIntel();
      }
      function fromWeb() {
        try {
          if (navigator.clipboard && navigator.clipboard.readText) {
            navigator.clipboard.readText().then(insert, function () { UI.toast('无法读取剪贴板'); });
            return;
          }
        } catch (e) { }
        UI.toast('当前 WebView 不允许读取剪贴板');
      }
      try {
        if (window.Native && Native.clipRead) {
          Promise.resolve(Native.clipRead()).then(function (raw) {
            var r = {}; try { r = JSON.parse(raw || '{}') } catch (e) { }
            if (r && r.ok && r.text) insert(r.text); else fromWeb();
          }, fromWeb);
        } else fromWeb();
      } catch (e) { fromWeb(); }
    }

    function showCompletion(force) {
      if (!window.CodeIntel || !ta) return;
      if (ta.selectionStart !== ta.selectionEnd) { showIntelDoc(ta.value.slice(ta.selectionStart, ta.selectionEnd).trim()); return; }
      var res = CodeIntel.complete(ta.value, ta.selectionStart, lang, extraFiles());
      if (!res.items.length) {
        if (force) UI.toast('在变量名前输入字母再补全');
        hideIntel();
        return;
      }
      res.items = res.items.slice(0, 8);
      intelState = { items: res.items, idx: 0, start: res.start, end: res.end, doc: null };
      intelbar.hidden = false;      intelbar.innerHTML = '<div class="ed-intel-head"><b>自动补全</b><span>' + esc(res.prefix) + ' · ' + res.items.length + ' 项</span></div>' +
        '<div class="ed-intel-list">' + res.items.map(function (it, i) {
          return '<button type="button" data-intel-i="' + i + '" class="' + (i === 0 ? 'on' : '') + '">' +
            '<b>' + esc(it.name || it.label) + '</b><small>' + esc(it.detail || it.kind || '') + (it.file ? ' · ' + esc(it.file) : '') + '</small>' +
            '<span>' + esc(it.doc || '') + '</span></button>';
        }).join('') + '</div>' +
        '<div class="ed-intel-actions"><button type="button" data-intel-def>定义</button>' +
        '<button type="button" data-intel-close>关闭</button></div>';
      $$('[data-intel-i]', intelbar).forEach(function (b) {
        b.onclick = function () { applyIntel(+b.dataset.intelI); };
      });
      var d = $('[data-intel-def]', intelbar);
      if (d) d.onclick = function () { jumpIntel(res.prefix); };
      var c = $('[data-intel-close]', intelbar);
      if (c) c.onclick = function () { hideIntel(); try { ta.focus() } catch (e) { } };
    }

    function applyIntel(i) {
      var it = intelState.items[i];
      if (!it || !ta) return;
      var start = Math.max(0, intelState.start), end = Math.max(start, intelState.end);
      var insert = it.name || it.label || '';
      if (ed && ed.replaceRange) ed.replaceRange(start, end, insert, start, start + insert.length);
      else {
        ta.setRangeText(insert, start, end, 'end');
        try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
      }
      try { ta.focus(); ta.setSelectionRange(start + insert.length, start + insert.length); } catch (e) { }
      hideIntel();
      caret();
    }

    function jumpIntel(name) {
      if (!window.CodeIntel || !ta) return;
      var sym = CodeIntel.definition(ta.value, name, lang);
      if (sym) {
        var off = lineOffset(ta.value, sym.line, sym.col || 0);
        try { ta.focus(); ta.setSelectionRange(off, off + name.length); } catch (e) { }
        hideIntel();
        caret();
        return;
      }
      var all = extraFiles();
      var hit = null;
      Object.keys(all).some(function (n) {
        var s = CodeIntel.definition(all[n], name, /\.py$/i.test(n) ? 'py' : 'js');
        if (s) { hit = { file: n, sym: s }; return true; }
        return false;
      });
      if (hit) {
        var off = lineOffset(all[hit.file] || '', hit.sym.line, hit.sym.col || 0);
        UI.toast('定义在 ' + hit.file + ':' + hit.sym.line);
        if (typeof opt.onOpenFile === 'function') opt.onOpenFile(hit.file, off, name.length);
        else if (opt.fileTabs && opt.fileTabs.onSelect) opt.fileTabs.onSelect(hit.file);
        hideIntel();
        return;
      }
      UI.toast('没有找到「' + name + '」的定义');
    }

    function onIntelKey(e) {
      if (intelbar.hidden || e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); hideIntel(); return; }
      if (!intelState.items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        intelState.idx = Math.min(intelState.items.length - 1, intelState.idx + 1);
        $$('[data-intel-i]', intelbar).forEach(function (b, i) { b.classList.toggle('on', i === intelState.idx); });
        var b = $('[data-intel-i="' + intelState.idx + '"]', intelbar);
        if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        intelState.idx = Math.max(0, intelState.idx - 1);
        $$('[data-intel-i]', intelbar).forEach(function (b, i) { b.classList.toggle('on', i === intelState.idx); });
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault(); applyIntel(intelState.idx);
      }
    }

    bar.innerHTML = (opt.onBack ? '<button class="ed-k ed-back" data-e="back" title="返回" aria-label="返回">‹</button>' : '') +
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
    if (ta) {
      const editorRefocus = function () {
        closeMenu();
        hideIntel();
        scheduleProblemCheck();
        if (typeof opt.onFocus === 'function') { try { opt.onFocus(); } catch (e) { } }
      };
      ta.addEventListener('pointerdown', editorRefocus);
      ta.addEventListener('click', editorRefocus);
      ta.addEventListener('focus', editorRefocus);
    }

    /* 轻量代码智能：输入补全 / 选中说明 / 当前文件与跨文件定义 */
    let intelTimer = 0;
    let composing = false;
    function completionEnabled() {
      try { return localStorage.getItem('rouparser.editor.complete') !== '0'; } catch (e) { return true; }
    }
    function onIntelInput() {
      if (!ta || composing) return;
      if (!completionEnabled()) { hideIntel(); return; }
      clearTimeout(intelTimer);
      scheduleProblemCheck();
      intelTimer = setTimeout(function () {
        if (!ta || composing || ta.selectionStart !== ta.selectionEnd) return;
        var v = ta.value, p = ta.selectionStart;
        var ch = v.charAt(p - 1);
        /* 输入 "UI." 之后光标前是点号，旧逻辑会直接 hideIntel()，
           于是"模块."后面永远弹不出成员列表——必须再敲一个字母才行。 */
        var tail = v.slice(Math.max(0, p - 64), p);
        var afterDot = /[A-Za-z_$][A-Za-z0-9_$]*\.$/.test(tail);
        if (!/[A-Za-z0-9_$]/.test(ch) && !afterDot) { hideIntel(); return; }
        if (window.CodeIntel && CodeIntel.inCode && !CodeIntel.inCode(v, p, lang)) { hideIntel(); return; }
        showCompletion(false);
      }, 140);
    }
    setTimeout(function () { try { checkProblems(true); } catch (e) { } }, 700);

    function onIntelSelect() {
      if (!ta) return;
      var a = ta.selectionStart, b = ta.selectionEnd;
      if (a === b) {
        if (intelState.doc) hideIntel();
        return;
      }
      var word = String(ta.value.slice(a, b) || '').trim();
      if (!word || word.length > 80 || /\s/.test(word)) { hideIntel(); return; }
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(word)) { hideIntel(); return; }
      showIntelDoc(word);
    }
    if (ta) {
      ta.addEventListener('input', onIntelInput);
      ta.addEventListener('select', onIntelSelect);
      ta.addEventListener('click', onIntelSelect);
      ta.addEventListener('keyup', onIntelSelect);
      ta.addEventListener('keydown', onIntelKey);
      ta.addEventListener('compositionstart', function () { composing = true; hideIntel(); });
      ta.addEventListener('compositionend', function () {
        composing = false;
        try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { }
      });
      document.addEventListener('selectionchange', function () {
        if (document.activeElement === ta) onIntelSelect();
      });
      if (window.LanguageService && LanguageService.ensureLezer) LanguageService.ensureLezer(function () { });
    }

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
    restoreDraft();          // 有和已保存内容不同的草稿时：明确提示 + 丢弃入口
    return {
      root: root,
      editor: ed,
      getValue: getValue,
      setValue: setValue,
      focus: function () { if (ta) ta.focus(); },
      select: function (start, len) { if (!ta) return; ta.focus(); const a = Math.max(0, Math.min(ta.value.length, start || 0)); ta.setSelectionRange(a, Math.min(ta.value.length, a + (len || 0))); const line = ta.value.slice(0, a).split('\n').length; const lh = Math.max(16, Math.round(ta.scrollHeight / Math.max(1, ta.value.split('\n').length))); ta.scrollTop = Math.max(0, (line - 4) * lh); caret(); },
      setLang: setLang,
      refreshTabs: renderFileBar,
      isDirty: function () { return dirty; },
      /* 返回键 / 关闭按钮先用它：查找栏开着时先关查找栏，而不是直接关掉整个编辑器。
         宿主（core.js 的 __codeOverlayBack）可：if (shell.isFinding && shell.isFinding()) { shell.closeFind(); return true } */
      isFinding: function () { return !findbar.hidden; },
      closeFind: function () { closeFind(true); return !findbar.hidden; },
      /* 宿主（script-edit 的 ⋮ 菜单 / 底部命令栏）也能打开内置 API 目录与补 import */
      openApi: function () { openApiPanel(); },
      addImports: function () { return maybeAutoImport(); },
      missingImports: function () { return missingPyImports(getValue()); },
      destroy: function () {
        destroyed = true;   /* 关掉页面后还在路上的 800ms 自动保存不能再写盘 */
        if (autoTimer) clearTimeout(autoTimer);
        try { if (ed && ed.destroy) ed.destroy(); } catch (e) { }
        root.remove();
      },
      shell: true
    };
  }
  window.EditorShell = EditorShell;
})();
