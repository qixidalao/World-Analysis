(function () {
const RULE_FORM = [
  { g: '列表规则', f: [
    ['list.container', '列表容器', '可留空（用「每一项」即可）'],
    ['list.item', '每一项', 'li'],
    ['list.title', '标题', 'h3'],
    ['list.pic', '封面', 'img'],
    ['list.url', '链接', 'a']
  ] },
  { g: '详情与搜索', f: [
    ['detail.title', '详情标题', 'h1'],
    ['detail.playRe', '播放正则', 'm3u8\\?url=([^&]+)'],
    ['search.template', '搜索模板', 'https://example.com/search?q=**'],
    ['page.param', '分页参数', 'page']
  ] }
];
  function renderScriptEdit(root, params) {
    ensureStyles();
    const id = params ? params.id : '';
    const draftSite = params && params.draftSite ? params.draftSite : null;
    const site = draftSite || DB.site(id);
    root.innerHTML = '';
    if (!site) {
      root.appendChild(Kit.topbar({ title: '脚本编辑' }));
      const box = document.createElement('div');
      root.appendChild(box);
      UI.state(box, 'invalid', { msg: '脚本不存在或已删除' });
      return Promise.resolve();
    }

    const type = typeOf(site);
    let files = {}, entry = '', activeFile = '', treeSel = '';
    let folders = Array.isArray(site.folders) ? site.folders.slice() : [];
    let treeDir = '';
    /* 标签区 = 已打开文件集合（VS Code 工作区模型），不是 files 全量。
       首次进入只打开入口文件；之后按站点记忆（sv.editor.tabs.<siteId>）。 */
    let openFiles = [];
    /* 文件树展开状态：按站点记忆（sv.editor.tree.<siteId>），首次只展开入口目录链。 */
    let treeExpanded = {}, treeExpandedLoaded = false;
    let src = '';
    let rule = null;
    let mode = 'code';
    let initRuleError = '';
    if (type !== 'rule') {
      const ext = type === 'py' ? 'py' : 'js';
      if (site.files && Object.keys(site.files).length) {
        files = Object.assign({}, site.files);
        entry = resolveEntry(files, site.entry, ext);
      } else {
        const nm = 'index.' + ext;
        files[nm] = sourceOf(site) || Engine.template(type);
        entry = nm;
      }
      initOpenTabs();
      src = activeFile ? (files[activeFile] || '') : '';
    } else {
      src = sourceOf(site) || Engine.template('rule');
      const r = ruleFromScript(src);
      if (r.error) { mode = 'code'; initRuleError = '规则源码不是合法 JSON（' + r.error + '），已切到源码模式，修正后可切回表单。' }
      else { rule = r; mode = 'form'; src = JSON.stringify(r, null, 2) }
    }
    const dirtyFiles = {};

    let dirty = !!draftSite;
    let killed = false;
    let saveTimer = null;
    let autoSave = !!DB.cfg().editorAutoSave;
    let allowBack = false;
    let ceEd = null;
    let ceShell = null;

    const page = document.createElement('div');
    page.className = 'd1-edpage';
    root.appendChild(page);
    const bar = Kit.topbar({ title: site.name || id, sub: TYPE_NAME[type] });
    page.appendChild(bar);
    const actions = Kit.el('div', 'top-actions');
    const more = Kit.el('div', 'ico', { text: '⋯' });
    more.addEventListener('click', function () { openMore(); });
    actions.appendChild(more);
    bar.appendChild(actions);
    const saveBtn = null;
    const subEl = $('.tt small', bar);

    function fileLang(name) {
      if (window.Packs && Packs.langForFile) return Packs.langForFile(name);
      const ext = String(name || '').split('.').pop().toLowerCase();
      return ext === 'py' ? 'py' : (ext === 'json' ? 'json' : 'js');
    }
    function renderStrip() {
      if (ceShell && ceShell.refreshTabs) ceShell.refreshTabs();
    }

    /* ---------- 标签区：已打开文件集合（按站点记忆） ---------- */
    function tabsKey() { return 'sv.editor.tabs.' + id }
    function treeKey() { return 'sv.editor.tree.' + id }
    function loadTabsState() {
      try {
        var raw = localStorage.getItem(tabsKey());
        if (!raw) return null;
        var o = JSON.parse(raw);
        return (o && Array.isArray(o.open)) ? o : null;
      } catch (e) { return null }
    }
    function saveTabsState() {
      try { localStorage.setItem(tabsKey(), JSON.stringify({ open: openFiles.slice(), active: activeFile || '' })); } catch (e) { }
    }
    function isKeep(n) { return String(n || '').split('/').pop() === '.keep' }
    function visibleFileNames(map) {
      map = map || files;
      return Object.keys(map).filter(function (n) { return !isKeep(n) }).sort();
    }
    /* 入口解析：site.entry → files.json/site.json 里的 entry → index.* → 第一个文件 */
    function resolveEntry(map, declared, ext) {
      map = map || {};
      if (declared && map[declared]) return declared;
      var found = '';
      ['files.json', 'site.json'].some(function (m) {
        var txt = map[m];
        if (typeof txt !== 'string') return false;
        try {
          var o = JSON.parse(txt);
          if (o && typeof o.entry === 'string' && map[o.entry]) { found = o.entry; return true; }
        } catch (e) { }
        return false;
      });
      if (found) return found;
      var names = visibleFileNames(map);
      var idx = ['index.' + ext, 'index.mjs', 'index.cjs', 'index.js', 'index.py'];
      for (var i = 0; i < idx.length; i++) { if (map[idx[i]] && !isKeep(idx[i])) return idx[i]; }
      return names[0] || '';
    }
    function initOpenTabs() {
      var names = visibleFileNames();
      var saved = loadTabsState();
      var open = [], act = '';
      if (saved) {
        if (saved.open.length === 0) { open = []; act = ''; }
        else {
          open = saved.open.filter(function (n) { return names.indexOf(n) >= 0 });
          if (open.length) act = open.indexOf(saved.active) >= 0 ? saved.active : open[0];
          else { open = entry ? [entry] : []; act = entry || ''; }
        }
      } else {
        open = entry ? [entry] : [];
        act = entry || '';
      }
      openFiles = open;
      activeFile = act;
      saveTabsState();
    }
    function ensureOpen(n) {
      if (!n || !files[n] || isKeep(n)) return;
      if (openFiles.indexOf(n) < 0) openFiles.push(n);
    }
    function switchFile(n) {
      if (!files[n] || isKeep(n)) return;
      ensureOpen(n);
      if (n === activeFile) { saveTabsState(); renderStrip(); return; }
      syncActive();
      activeFile = n; src = files[n] || '';
      saveTabsState();
      renderStrip(); renderMode();
    }
    function fileNameOk(n) {
      n = String(n || '');
      if (n.length > 96 || n.charAt(0) === '/' || n.slice(-1) === '/' || n.indexOf('//') >= 0) return false;
      const segs = n.split('/');
      if (segs.some(function (x) { return !x || x === '.' || x === '..'; })) return false;
      const base = segs[segs.length - 1];
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,48}$/.test(base)) return false;
      const ext = base.split('.').pop().toLowerCase();
      if (/^(js|py|json|mjs|md|html|css|txt)$/.test(ext)) return true;
      return !!(window.Packs && Packs.languages && Packs.languages().indexOf(ext) >= 0);
    }
    function newFileTemplate(n) {
      const ext = String(n || '').split('.').pop().toLowerCase();
      if (n === 'config.json') {
        return JSON.stringify({
          config: [
            { key: 'cookie', label: 'Cookie', type: 'string', default: '', desc: '登录凭据' }
          ]
        }, null, 2) + '\n';
      }
      if (n === 'config.py') {
        return "# 站点参数：编辑器 ⋮ → 站点参数 会读取这里\nCONFIG = [\n    {'key': 'cookie', 'label': 'Cookie', 'type': 'string', 'default': ''}\n]\n";
      }
      if (n === 'config.js') {
        return "// 站点参数：编辑器 ⋮ → 站点参数 会读取这里\n" +
          "export const CONFIG = [\n" +
          "  { key: 'cookie', label: 'Cookie', type: 'string', default: '', desc: '登录凭据' }\n" +
          "];\n";
      }
      if (ext === 'json') return '{\n}\n';
      if (ext === 'py') return '# 新建文件\n';
      if (ext === 'md') return '# 新建文件\n';
      if (ext === 'html') return '<!doctype html>\n<html>\n<body>\n\n</body>\n</html>\n';
      if (ext === 'css') return '/* 新建文件 */\n';
      return '// 新建文件\n';
    }
    function normPath(p) {
      return String(p == null ? '' : p).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
        .split('/').filter(function (x) { return x && x !== '.' }).join('/');
    }
    function folderNameOk(n) {
      var p = normPath(n);
      if (!p || p.length > 96 || p.indexOf('..') >= 0) return false;
      return p.split('/').every(function (x) { return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,48}$/.test(x) });
    }
    function fileIcon(n) {
      var ext = String(n || '').split('.').pop().toLowerCase();
      if (ext === 'py') return '🐍';
      if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return '📜';
      if (ext === 'json') return '🧾';
      if (ext === 'md') return '📝';
      if (ext === 'css') return '🎨';
      if (ext === 'html') return '🌐';
      return '📄';
    }
    function addPathChain(set, p) {
      p = normPath(p);
      if (!p) return;
      var parts = p.split('/'), acc = '';
      parts.forEach(function (x) { acc = acc ? acc + '/' + x : x; set[acc] = true; });
    }
    function dirOf(n) {
      var p = String(n || '');
      var i = p.lastIndexOf('/');
      return i >= 0 ? p.slice(0, i) : '';
    }
    function parentOf(d) {
      var p = String(d || '').replace(/\/+$/, '');
      var i = p.lastIndexOf('/');
      return i >= 0 ? p.slice(0, i) : '';
    }
    function allFolders() {
      var set = {};
      folders.forEach(function (d) { addPathChain(set, d); });
      Object.keys(files).forEach(function (n) { addPathChain(set, dirOf(n)); });
      return set;
    }
    function ensureFolder(d) {
      var p = normPath(d);
      if (p && folders.indexOf(p) < 0) folders.push(p);
    }
    function dropKeep(d) {
      var p = normPath(d);
      if (!p) return;
      var k = p + '/.keep';
      if (Object.prototype.hasOwnProperty.call(files, k)) delete files[k];
    }
    function countFilesUnder(d) {
      d = normPath(d);
      var n = 0;
      visibleFileNames().forEach(function (f) {
        if (!d || f.indexOf(d + '/') === 0) n++;
      });
      return n;
    }
    function folderExists(d) {
      d = normPath(d);
      if (!d) return false;
      if (allFolders()[d]) return true;
      if (Object.prototype.hasOwnProperty.call(files, d)) return true;
      return Object.keys(files).some(function (n) { return n.indexOf(d + '/') === 0 });
    }
    function folderChildDirs(dir) {
      var fs = allFolders();
      return Object.keys(fs).filter(function (d) { return parentOf(d) === dir }).sort();
    }
    function folderFiles(dir) {
      return visibleFileNames().filter(function (n) { return dirOf(n) === dir });
    }
    /* ---------- 文件树展开状态（按站点记忆） ---------- */
    function loadTreeExpanded() {
      try {
        var raw = localStorage.getItem(treeKey());
        if (!raw) return null;
        var o = JSON.parse(raw);
        return (o && Array.isArray(o.expanded)) ? o.expanded : null;
      } catch (e) { return null }
    }
    function saveTreeExpanded() {
      try {
        var list = Object.keys(treeExpanded).filter(function (k) { return treeExpanded[k] });
        localStorage.setItem(treeKey(), JSON.stringify({ expanded: list, v: 1 }));
      } catch (e) { }
    }
    function defaultTreeExpanded() {
      var set = {};
      var d = dirOf(entry);
      while (d) { set[d] = true; d = parentOf(d); }
      return set;
    }
    function ensureTreeState() {
      if (treeExpandedLoaded) return;
      treeExpandedLoaded = true;
      var saved = loadTreeExpanded();
      if (saved) {
        saved.forEach(function (p) { p = normPath(p); if (p) treeExpanded[p] = true; });
      } else {
        treeExpanded = defaultTreeExpanded();
      }
    }
    function dismissSheets() {
      var s = document.getElementById('sheet');
      if (!s) return;
      try { UI._sheetStack = []; UI._sheetOpt = null; } catch (e) { }
      s.classList.remove('on');
      var body = s.querySelector ? s.querySelector('.pbody') : null;
      if (body) body.innerHTML = '';
    }
    function newFile(atDir) {
      var cur = normPath(atDir == null ? treeDir : atDir);
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">新建文件</div>' +
        '<div class="d1-note">位置：' + esc(cur || '站点根目录 /') + '</div>' +
        '<input class="input" data-fn placeholder="文件名，例如 util.js">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>创建</button></div></div>', {
        onOpen: function (pb) {
          var inp = $('[data-fn]', pb); inp.focus();
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-ok]', pb).onclick = function () {
            var n = String(inp.value || '').trim();
            if (!n || n.indexOf('/') >= 0) { UI.toast('只填文件名，不写路径'); return }
            if (!fileNameOk(n)) { UI.toast('文件名不合法'); return }
            var full = cur ? cur + '/' + n : n;
            if (files[full]) { UI.toast('文件已存在'); return }
            syncActive();
            files[full] = newFileTemplate(full);
            var p = cur;
            while (p) { ensureFolder(p); dropKeep(p); p = parentOf(p); }
            activeFile = full; ensureOpen(full); src = files[full] || ''; treeSel = full; dirtyFiles[full] = true;
            saveTabsState();
            dismissSheets(); renderStrip(); renderMode(); setDirty(true); save(true);
            if (cur) { treeDir = cur; treeExpanded[cur] = true; saveTreeExpanded(); }
            openFileTree();
          };
        }
      });
    }
    function newFolder(atDir) {
      var base = normPath(atDir == null ? treeDir : atDir);
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">新建文件夹</div>' +
        '<div class="d1-note">位置：' + esc(base || '站点根目录 /') + ' · 可直接写嵌套路径，如 backend/parse</div>' +
        '<input class="input" data-fn placeholder="文件夹名或嵌套路径">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>创建</button></div></div>', {
        onOpen: function (pb) {
          var inp = $('[data-fn]', pb); inp.focus();
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-ok]', pb).onclick = function () {
            var raw = normPath(String(inp.value || '').trim());
            if (!raw) { UI.toast('请输入文件夹名'); return }
            /* 带 / 视为从站点根目录起的完整路径；不带 / 建在当前目录下。 */
            var full = raw.indexOf('/') >= 0 ? raw : (base ? base + '/' + raw : raw);
            full = normPath(full);
            if (!folderNameOk(full)) { UI.toast('文件夹名不合法'); return }
            if (folderExists(full)) { UI.toast('文件夹已存在'); return }
            ensureFolder(full);
            var p = full;
            while (p) { dropKeep(p); p = parentOf(p); }
            /* 空目录占位：站点 files 是“路径→内容”map，用 .keep 保证空目录能落盘；
               UI / 标签 / 文件计数都不显示 .keep。 */
            if (countFilesUnder(full) === 0) files[full + '/.keep'] = '';
            var q = full;
            while (q) { treeExpanded[q] = true; q = parentOf(q); }
            saveTreeExpanded();
            treeDir = full;
            dismissSheets(); setDirty(true); save(true);
            UI.toast('已创建文件夹：' + full);
            openFileTree();
          };
        }
      });
    }
    function deleteFolder(d) {
      d = normPath(d);
      if (!d) return;
      var inside = visibleFileNames().filter(function (n) { return n.indexOf(d + '/') === 0 });
      if (visibleFileNames().length <= inside.length) { UI.toast('至少保留一个文件'); return }
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">删除文件夹</div>' +
        '<div class="d1-note">' + esc(d) + (inside.length ? ' 下有 ' + inside.length + ' 个文件，会一起删除，不可恢复。' : ' 是空文件夹。') + '</div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>删除</button></div></div>', {
        onOpen: function (pb) {
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-ok]', pb).onclick = function () {
            var left = visibleFileNames().filter(function (n) { return n.indexOf(d + '/') !== 0 });
            if (!left.length) { UI.toast('至少保留一个文件'); return }
            dismissSheets();
            var activeDeleted = !!activeFile && activeFile.indexOf(d + '/') === 0;
            var idx = openFiles.indexOf(activeFile);
            var near = idx >= 0 ? (openFiles[idx + 1] || openFiles[idx - 1] || '') : '';
            Object.keys(files).forEach(function (n) {
              if (n.indexOf(d + '/') === 0) { delete files[n]; delete dirtyFiles[n]; }
            });
            folders = folders.filter(function (p) { return p !== d && p.indexOf(d + '/') !== 0 });
            openFiles = openFiles.filter(function (n) { return n.indexOf(d + '/') !== 0 });
            Object.keys(treeExpanded).forEach(function (k) {
              if (k === d || k.indexOf(d + '/') === 0) delete treeExpanded[k];
            });
            saveTreeExpanded();
            if (!files[entry] || entry.indexOf(d + '/') === 0) {
              entry = left[0];
            }
            if (activeDeleted || !activeFile || (activeFile && !files[activeFile])) {
              activeFile = (near && files[near]) ? near : (openFiles[0] || '');
            }
            src = activeFile ? (files[activeFile] || '') : '';
            saveTabsState();
            /* 父目录若因此变空，用 .keep 保住它（空目录也要存在）。 */
            var par = parentOf(d);
            if (treeDir === d || treeDir.indexOf(d + '/') === 0) treeDir = par;
            if (par) {
              ensureFolder(par);
              if (countFilesUnder(par) === 0) files[par + '/.keep'] = '';
            }
            renderStrip(); renderMode(); setDirty(true); save(true);
            openFileTree();
            UI.toast('已删除文件夹：' + d);
          };
        }
      });
    }
    function openDirMenu(d) {
      d = normPath(d);
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(d) + '</div><div class="rows">' +
        '<div class="row tap" data-m="newfile"><div class="t"><div class="nm">在此新建文件</div><div class="ds">' + esc(d) + '/…</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="newfolder"><div class="t"><div class="nm">在此新建文件夹</div><div class="ds">支持继续嵌套</div></div><div class="arw">›</div></div>' +
        '<div class="row tap danger" data-m="del"><div class="t"><div class="nm">删除文件夹</div><div class="ds">有子文件会二次确认并一起删除</div></div><div class="arw">›</div></div>' +
        '</div></div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              var m = el.dataset.m;
              if (m === 'newfile') { newFile(d); return }
              if (m === 'newfolder') { newFolder(d); return }
              if (m === 'del') { deleteFolder(d); return }
            };
          });
        }
      });
    }
    function treeRowsHTML(dir, depth) {
      var out = '';
      folderChildDirs(dir).forEach(function (d) {
        var expanded = !!treeExpanded[d];
        var count = countFilesUnder(d);
        out += '<div class="ed-trow ed-tdir' + (expanded ? ' open' : '') + '" role="button" tabindex="0" data-dir="' + esc(d) + '" data-depth="' + depth + '" style="padding-left:' + (10 + depth * 12) + 'px">' +
          '<span class="ed-tarw">' + (expanded ? '▾' : '▸') + '</span>' +
          '<span class="ed-tico">' + (expanded ? '📂' : '📁') + '</span>' +
          '<span class="ed-tname">' + esc(d.split('/').pop()) + '</span>' +
          '<span class="ed-tcount">' + count + ' 个文件</span></div>';
        if (expanded) out += treeRowsHTML(d, depth + 1);
      });
      folderFiles(dir).forEach(function (n) {
        var opened = openFiles.indexOf(n) >= 0;
        var on = n === activeFile;
        out += '<div class="ed-trow ed-tfile' + (opened ? ' opened' : '') + (on ? ' on' : '') + (n === entry ? ' entry' : '') + '" role="button" tabindex="0" data-file="' + esc(n) + '" data-depth="' + depth + '" style="padding-left:' + (10 + depth * 12) + 'px">' +
          '<span class="ed-tico">' + fileIcon(n) + '</span>' +
          '<span class="ed-tname">' + (n === entry ? '★ ' : '') + esc(n.split('/').pop()) + '</span>' +
          (opened ? '<span class="ed-topen" title="已打开">●</span>' : '') +
          (on ? '<span class="ed-tactive">当前</span>' : '') + '</div>';
      });
      return out;
    }
    function bindTreeLongPress(el, fn) {
      var timer = null, fired = false, sx = 0, sy = 0;
      function clear() { if (timer) { clearTimeout(timer); timer = null; } }
      function start(e) {
        if (e && typeof e.button === 'number' && e.button !== 0) return;
        fired = false; clear();
        var p = e && e.touches && e.touches[0];
        sx = p ? p.clientX : (e && e.clientX) || 0;
        sy = p ? p.clientY : (e && e.clientY) || 0;
        timer = setTimeout(function () {
          timer = null; fired = true;
          setTimeout(function () { fired = false; }, 650);
          fn();
        }, 500);
      }
      function move(e) {
        var p = e && e.touches && e.touches[0];
        var x = p ? p.clientX : (e && e.clientX) || 0;
        var y = p ? p.clientY : (e && e.clientY) || 0;
        if (Math.abs(x - sx) > 10 || Math.abs(y - sy) > 10) clear();
      }
      el.addEventListener('touchstart', start, { passive: true });
      el.addEventListener('touchmove', move, { passive: true });
      el.addEventListener('touchend', clear, { passive: true });
      el.addEventListener('touchcancel', clear, { passive: true });
      el.addEventListener('mousedown', start);
      el.addEventListener('mousemove', move);
      el.addEventListener('mouseup', clear);
      el.addEventListener('mouseleave', clear);
      el.addEventListener('click', function (e) { if (!fired) return; fired = false; e.stopPropagation(); e.preventDefault(); }, true);
    }
    function openFileTree() {
      syncActive();
      ensureTreeState();
      saveTreeExpanded();
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">站点文件</div>' +
        '<div class="d1-note">入口 <span class="mono">' + esc(entry || '—') + '</span> · 点目录展开/收起，点文件在标签区打开，长按目录可新建/删除</div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-t="expand">全部展开</button>' +
        '<button class="btn ghost" data-t="collapse">全部收起</button></div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-t="newfile">新建文件</button>' +
        '<button class="btn ghost" data-t="newfolder">新建文件夹</button></div>' +
        '<div class="ed-tree" data-tree-box></div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-t="workdir">打开站点工作目录</button>' +
        '<button class="btn pri" data-t="close">关闭</button></div></div>', {
        onOpen: function (pb) {
          function paint() {
            var box = $('[data-tree-box]', pb);
            if (!box) return;
            var rootRow = '<div class="ed-trow ed-troot' + (treeDir ? '' : ' on') + '" role="button" tabindex="0" data-root="1">' +
              '<span class="ed-tico">🏠</span><span class="ed-tname">站点根目录 /</span>' +
              '<span class="ed-tcount">' + countFilesUnder('') + ' 个文件</span></div>';
            box.innerHTML = rootRow + (treeRowsHTML('', 0) || '<div class="ed-tree-empty">这个站点还没有文件。</div>');
            $('[data-root]', pb).onclick = function () { treeDir = ''; paint(); };
            $$('.ed-trow', pb).forEach(function (el) {
              el.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
              });
              if (el.dataset.root) return;
              if (el.dataset.dir) {
                var d = el.dataset.dir;
                el.onclick = function () {
                  treeDir = d;
                  treeExpanded[d] = !treeExpanded[d];
                  saveTreeExpanded();
                  paint();
                };
                bindTreeLongPress(el, function () { treeDir = d; openDirMenu(d); });
              } else if (el.dataset.file) {
                var n = el.dataset.file;
                el.onclick = function () { UI.closeSheet(); switchFile(n); };
                bindTreeLongPress(el, function () { openFileMenu(n); });
              }
            });
          }
          $('[data-t="close"]', pb).onclick = function () { UI.closeSheet() };
          $('[data-t="expand"]', pb).onclick = function () {
            var fs = allFolders();
            Object.keys(fs).forEach(function (d) { treeExpanded[d] = true });
            saveTreeExpanded(); paint();
          };
          $('[data-t="collapse"]', pb).onclick = function () {
            treeExpanded = {};
            saveTreeExpanded(); paint();
          };
          $('[data-t="newfile"]', pb).onclick = function () { newFile(treeDir) };
          $('[data-t="newfolder"]', pb).onclick = function () { newFolder(treeDir) };
          $('[data-t="workdir"]', pb).onclick = function () {
            save(true);
            var ws = {};
            try { ws = JSON.parse((window.Native && Native.siteWorkspace ? Native.siteWorkspace(id, type) : '') || '{}') } catch (e) { }
            dismissSheets();
            if (ws && ws.ok && ws.path) App.go('files', { path: ws.path });
            else { UI.toast('当前安装包不支持站点工作目录'); App.go('files'); }
          };
          paint();
        }
      });
    }
    function openFileMenu(n) {
      const isEntry = n === entry;
      const only = visibleFileNames().length <= 1;
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(n) + '</div><div class="rows">' +
        '<div class="row tap" data-m="entry"><div class="t"><div class="nm">' + (isEntry ? '已是入口文件' : '设为入口文件') + '</div><div class="ds">运行和测试使用这个文件</div></div><div class="arw">★</div></div>' +
        '<div class="row tap" data-m="rename"><div class="t"><div class="nm">重命名</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="dup"><div class="t"><div class="nm">复制文件</div></div><div class="arw">⧉</div></div>' +
        '<div class="row tap danger" data-m="del"><div class="t"><div class="nm">删除文件</div><div class="ds">' + (only ? '至少保留一个文件' : '不可恢复') + '</div></div><div class="arw">›</div></div>' +
        '</div></div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              const m = el.dataset.m;
              dismissSheets();
              if (m === 'entry') {
                if (!/\bparse\s*[:(]/.test(String(files[n] || ''))) { UI.toast('入口文件必须有 parse(url, html)'); return }
                entry = n; renderStrip(); setDirty(true); UI.toast('已设为入口'); return;
              }
              if (m === 'del') {
                if (only) { UI.toast('至少保留一个文件'); return }
                var dir = dirOf(n);
                var idx = openFiles.indexOf(n);
                var near = idx >= 0 ? (openFiles[idx + 1] || openFiles[idx - 1] || '') : '';
                delete files[n]; delete dirtyFiles[n];
                openFiles = openFiles.filter(function (x) { return x !== n });
                if (entry === n) entry = visibleFileNames()[0] || Object.keys(files)[0] || '';
                if (activeFile === n || !files[activeFile]) {
                  activeFile = (near && files[near]) ? near : (openFiles[0] || '');
                }
                src = activeFile ? (files[activeFile] || '') : '';
                if (dir && allFolders()[dir] && countFilesUnder(dir) === 0) files[dir + '/.keep'] = '';
                saveTabsState();
                renderStrip(); renderMode(); setDirty(true); save(true);
                openFileTree();
                return;
              }
              if (m === 'dup') {
                const dot = n.lastIndexOf('.');
                const stem = dot > 0 ? n.slice(0, dot) : n;
                const ext = dot > 0 ? n.slice(dot) : '';
                let k = stem + '_copy' + ext;
                let i = 2; while (files[k]) k = stem + '_copy' + (i++) + ext;
                files[k] = files[n]; activeFile = k; ensureOpen(k); src = files[k]; dirtyFiles[k] = true;
                saveTabsState();
                renderStrip(); renderMode(); setDirty(true); return;
              }
              if (m === 'rename') {
                UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">重命名</div>' +
                  '<input class="input" data-fn value="' + esc(n) + '">' +
                  '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>确定</button></div></div>', {
                  onOpen: function (p2) {
                    $('[data-c]', p2).onclick = function () { UI.closeSheet() };
                    $('[data-ok]', p2).onclick = function () {
                      const nn = String($('[data-fn]', p2).value || '').trim();
                      if (!fileNameOk(nn)) { UI.toast('文件名不合法'); return }
                      if (files[nn]) { UI.toast('文件已存在'); return }
                      files[nn] = files[n]; delete files[n];
                      if (dirtyFiles[n]) { dirtyFiles[nn] = true; delete dirtyFiles[n]; }
                      if (entry === n) entry = nn;
                      openFiles = openFiles.map(function (x) { return x === n ? nn : x });
                      if (activeFile === n) { activeFile = nn; src = files[nn]; }
                      if (dirOf(nn)) ensureFolder(dirOf(nn));
                      saveTabsState();
                      UI.closeSheet(); renderStrip(); renderMode(); setDirty(true); save(true);
                      openFileTree();
                    };
                  }
                });
              }
            };
          });
        }
      });
    }
    function discardTabEdits(n) {
      var savedSite = DB.site(id) || {};
      var savedFiles = savedSite.files || {};
      if (Object.prototype.hasOwnProperty.call(savedFiles, n)) files[n] = savedFiles[n];
      else delete files[n];
      delete dirtyFiles[n];
    }
    function syncDirtyFlag() {
      var any = false;
      Object.keys(dirtyFiles).forEach(function (k) { if (dirtyFiles[k] === true) any = true; });
      setDirty(any);
    }
    function applyCloseTabs(kind, n) {
      syncActive();
      var wasActive = activeFile === n;
      if (kind === 'one') {
        var idx = openFiles.indexOf(n);
        if (idx < 0) return;
        var near = openFiles[idx + 1] || openFiles[idx - 1] || '';
        openFiles.splice(idx, 1);
        if (wasActive) {
          activeFile = openFiles.length ? ((near && files[near]) ? near : openFiles[0]) : '';
        }
        if (activeFile && !files[activeFile]) activeFile = openFiles[0] || '';
        src = activeFile ? (files[activeFile] || '') : '';
        saveTabsState();
        renderStrip();
        if (wasActive) renderMode();
        return;
      }
      if (kind === 'others') {
        if (!files[n]) return;
        syncActive();
        openFiles = [n];
        activeFile = n;
      } else {
        openFiles = [];
        activeFile = '';
      }
      src = activeFile ? (files[activeFile] || '') : '';
      saveTabsState();
      renderStrip(); renderMode();
    }
    function confirmCloseTabs(kind, n) {
      var targets = kind === 'one' ? [n] : (kind === 'others'
        ? openFiles.filter(function (x) { return x !== n })
        : openFiles.slice());
      if (!targets.length) { UI.toast(kind === 'all' ? '没有已打开的标签' : '没有其他标签可关闭'); return }
      var dirtyTargets = targets.filter(function (x) { return dirtyFiles[x] === true });
      var run = function () { applyCloseTabs(kind, n) };
      if (!dirtyTargets.length) { run(); return }
      var names = dirtyTargets.slice(0, 3).join('、') + (dirtyTargets.length > 3 ? ' 等 ' + dirtyTargets.length + ' 个' : '');
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">有未保存修改</div>' +
        '<div class="d1-note">' + esc(names) + ' 还有没保存的修改（标签上有 dirty 标记）。关闭后这些改动会丢失。</div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-x="cancel">取消</button>' +
        '<button class="btn ghost" data-x="drop">不保存关闭</button>' +
        '<button class="btn pri" data-x="save">保存并关闭</button></div></div>', {
        onOpen: function (pb) {
          $('[data-x="cancel"]', pb).onclick = function () { UI.closeSheet() };
          $('[data-x="drop"]', pb).onclick = function () {
            UI.closeSheet();
            dirtyTargets.forEach(discardTabEdits);
            syncDirtyFlag();
            run();
          };
          $('[data-x="save"]', pb).onclick = function () {
            UI.closeSheet();
            if (save(true) === false) return;
            run();
          };
        }
      });
    }
    function openTabMenu(n) {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(n) + '</div><div class="rows">' +
        '<div class="row tap" data-m="close"><div class="t"><div class="nm">关闭</div><div class="ds">关闭这个标签，文件仍保留在文件树</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="others"><div class="t"><div class="nm">关闭其他</div><div class="ds">只保留当前标签</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="all"><div class="t"><div class="nm">关闭全部</div><div class="ds">回到空态，从文件树重新打开</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="copy"><div class="t"><div class="nm">复制路径</div><div class="ds mono">' + esc(n) + '</div></div><div class="arw">⧉</div></div>' +
        '</div></div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              var m = el.dataset.m;
              UI.closeSheet();
              if (m === 'copy') {
                if (typeof copyText === 'function') copyText(n, '已复制路径');
                else UI.toast(n);
                return;
              }
              confirmCloseTabs(m === 'close' ? 'one' : m, n);
            };
          });
        }
      });
    }

    if (type === 'py' && !(window.Py && Py.available())) {
      const w = document.createElement('div');
      w.className = 'd1-warn';
      w.style.margin = '0 var(--pad) var(--s2)';
      w.textContent = '当前安装包没有内置 Python：只能编辑/保存，安装 with-python 包后可语法检查与运行。';
      page.appendChild(w);
    }

    let seg = null;
    if (type === 'rule') {
      seg = Kit.el('div', 'd1-subseg');
      const inner = Kit.el('div', 'seg');
      [['form', '表单'], ['code', '源码']].forEach(function (x) {
        const b = Kit.el('b', mode === x[0] ? 'on' : '', { text: x[1] });
        b.dataset.mode = x[0];
        inner.appendChild(b);
      });
      seg.appendChild(inner);
      page.appendChild(seg);
    }

    const holder = document.createElement('div');
    holder.className = 'd1-holder';
    page.appendChild(holder);

    const resBox = document.createElement('div');
    resBox.className = 'd1-reswrap';
    resBox.style.display = 'none';
    page.appendChild(resBox);
    const errBox = document.createElement('div');
    errBox.className = 'd1-err';
    errBox.style.display = 'none';
    page.appendChild(errBox);

    function setDirty(d) {
      dirty = d;
      const state = draftSite ? (dirty ? '草稿 · 未保存' : '草稿') : (dirty ? '未保存' : '已保存');
      if (subEl) subEl.textContent = TYPE_NAME[type] + ' · ' + state;
      if (saveBtn) {
        saveBtn.textContent = draftSite ? '保存并启用' : '保存';
        saveBtn.disabled = !dirty && !draftSite;
      }
      if (d && autoSave && !draftSite) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () { if (dirty && !killed) save(true); }, 1500);
      }
    }
    setDirty(dirty);

    function confirmUnsaved() {
      const isDraft = !!draftSite;
      let h = '<div class="d1-pad"><div class="d1-sheet-h">' +
        (isDraft ? '保存草稿？' : '保存修改？') + '</div>' +
        '<div class="d1-note">' +
        (isDraft ? '保存后会加入主页并启用；不保存则丢弃这次草稿。' : '当前修改还没保存。') +
        '</div><div class="d1-steprow">' +
        '<button class="btn ghost" data-u="cancel">取消</button>' +
        '<button class="btn ghost" data-u="drop">' + (isDraft ? '不保存' : '放弃修改') + '</button>' +
        '<button class="btn pri" data-u="save">' + (isDraft ? '保存草稿' : '保存') + '</button>' +
        '</div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $('[data-u="cancel"]', pb).onclick = function () { UI.closeSheet() };
          $('[data-u="drop"]', pb).onclick = function () {
            /* allowBack 是一次性的：用掉立刻复位，否则会泄漏到之后的返回（静默丢修改） */
            allowBack = true;
            UI.closeSheet();
            App.back();
            setTimeout(function () { allowBack = false; }, 0);
          };
          $('[data-u="save"]', pb).onclick = function () {
            UI.closeSheet();
            if (isDraft) {
              allowBack = true;
              save();
            } else {
              save();
              setTimeout(function () {
                if (!dirty && !killed) { allowBack = true; App.back(); }
              }, 120);
            }
          };
        }
      });
    }

    window.__editGuardPage = 'scriptEdit';
    window.__editGuard = function () {
      if (!dirty || allowBack) return false;
      confirmUnsaved();
      return true;
    };

    function openMore() {
      const rows = '<div class="rows">' +
        '<div class="row tap" data-m="check"><div class="t"><div class="nm">语法检查</div><div class="ds">不运行，只检查语法</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="run"><div class="t"><div class="nm">测试运行</div><div class="ds">抓取首页并执行脚本</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="blocks"><div class="t"><div class="nm">组件库</div><div class="ds">预设 UI 组件与参数</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="cfg"><div class="t"><div class="nm">站点参数</div><div class="ds">脚本 config/CONFIG 自动生成表单</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="term"><div class="t"><div class="nm">在终端里跑</div><div class="ds">打开 shell / Python REPL</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="auto"><div class="t"><div class="nm">自动保存</div>' +
        '<div class="ds">' + (autoSave ? '已开启：编辑后 1.5 秒自动保存（草稿除外）' : '关闭中') + '</div></div>' +
        '<div class="switch' + (autoSave ? ' on' : '') + '"><i></i></div></div>' +
        '<div class="row tap" data-m="save"><div class="t"><div class="nm">立即保存</div><div class="ds">保存当前脚本</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="drop"><div class="t"><div class="nm">放弃修改</div><div class="ds">回到上次保存</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="close"><div class="t"><div class="nm">关闭编辑器</div><div class="ds">未保存会先询问</div></div><div class="arw">›</div></div>' +
        '</div>';
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">编辑器</div>' + rows + '</div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              const m = el.dataset.m;
              UI.closeSheet();
              if (m === 'check') { check(); return }
              if (m === 'run') { run(); return }
              if (m === 'blocks') { openBlocks(); return }
              if (m === 'cfg') { openConfig(); return }
              if (m === 'term') { toTerminal(); return }
              if (m === 'auto') {
                autoSave = !autoSave;
                DB.setCfg({ editorAutoSave: autoSave });
                UI.toast(autoSave ? '已开启自动保存' : '已关闭自动保存');
                openMore();
                return;
              }
              if (m === 'save') { save(); return }
              if (m === 'drop') {
                setDirty(false);
                allowBack = true;
                App.back();
                return;
              }
              if (m === 'close') {
                if (dirty) confirmUnsaved();
                else { allowBack = true; App.back(); }
              }
            };
          });
        }
      });
    }

    function showErr(msg) {
      errBox.textContent = msg ? String(msg) : '';
      errBox.style.display = msg ? 'block' : 'none';
    }
    function setResult(html, open) {
      resBox.style.display = 'block';
      resBox.innerHTML = '<details class="d1-result"' + (open ? ' open' : '') + '><summary>测试结果</summary>' +
        '<div class="d1-result-body">' + html + '</div></details>';
    }
    function hideResult() {
      resBox.style.display = 'none';
      resBox.innerHTML = '';
    }
    function showRunError(msg) {
      setResult('<pre class="d1-pre d1-pre-err">' + esc(msg) + '</pre>', true);
    }
    function showJson(data, meta) {
      let txt;
      try { txt = JSON.stringify(data, null, 1) } catch (e) { txt = String(data) }
      const lines = String(txt).split('\n');
      const bodyTxt = lines.slice(0, 80).join('\n');
      const more = lines.length > 80 ? '\n… 共 ' + lines.length + ' 行，已截断（只显示前 80 行）' : '';
      setResult('<div class="d1-okline">✓ ' + esc(meta) + '</div>' +
        '<pre class="d1-pre">' + esc(bodyTxt + more) + '</pre>', true);
    }

    /* ---------- 编辑器 ---------- */
    function showEmptyEditor() {
      holder.innerHTML = '<div class="ed-empty">' +
        '<div class="ed-empty-ico">🗂</div>' +
        '<div class="ed-empty-t">没有打开的文件</div>' +
        '<div class="ed-empty-d">从左侧文件树打开一个文件</div>' +
        '<button class="btn pri" data-empty-tree>打开文件树</button></div>';
      var b = $('[data-empty-tree]', holder);
      if (b) b.onclick = function () { openFileTree(); };
    }
    function buildEditor() {
      if (bar) bar.style.display = 'none';
      if (ceShell) { try { ceShell.destroy(); } catch (e) { } ceShell = null; ceEd = null; }
      holder.innerHTML = '';
      if (type !== 'rule' && !activeFile) { showEmptyEditor(); return; }
      const lang = type === 'rule' ? 'json' : fileLang(activeFile);
      if (window.EditorShell) {
        ceShell = window.EditorShell(holder, {
          value: src,
          lang: lang,
          filename: activeFile,
          draftKey: 'script-' + id + '-' + activeFile,
          getFiles: function () { return files; },
          fileTabs: {
            files: function () { return openFiles.filter(function (n) { return !!files[n] && !isKeep(n) }); },
            active: function () { return activeFile; },
            entry: function () { return entry; },
            dirty: function () { return dirtyFiles; },
            onSelect: function (n) { switchFile(n); },
            onAdd: function () { openFileTree(); },
            onTree: function () { openFileTree(); },
            onLongPress: function (n) { openTabMenu(n); }
          },
          onBack: function () {
            if (dirty) { confirmUnsaved(); return; }
            allowBack = true; App.back();
          },
          extraActions: [
            { label: '内置 API 目录', onClick: function () { if (ceShell && ceShell.openApi) ceShell.openApi(); else UI.toast('当前编辑器不支持 API 面板'); } },
            { label: '组件库', onClick: openBlocks },
            { label: '语法检查', onClick: check },
            { label: '测试运行', onClick: run },
            { label: '站点参数', onClick: openConfig },
            { label: '在终端里跑', onClick: toTerminal },
            { label: '关闭编辑器', onClick: function () { if (dirty) confirmUnsaved(); else { allowBack = true; App.back(); } } }
          ],
          getFiles: function () {
            var out = {};
            Object.keys(files).forEach(function (n) { out[n] = files[n] || ''; });
            if (ceShell) out[activeFile] = ceShell.getValue();
            return out;
          },
          onOpenFile: function (name, start, len) {
            if (!Object.prototype.hasOwnProperty.call(files, name)) return;
            if (ceShell) files[activeFile] = ceShell.getValue();
            ensureOpen(name);
            if (name !== activeFile) {
              activeFile = name;
              src = files[name] || '';
              saveTabsState();
              renderStrip();
              renderMode();
            } else {
              saveTabsState();
            }
            setTimeout(function () { if (ceShell) ceShell.select(start || 0, len || 0); }, 80);
          },
          onFilesChange: function (map) {
            Object.keys(map || {}).forEach(function (k) { files[k] = map[k]; });
            src = files[activeFile] || '';
            showErr('');
            renderMode();
          },
          onChange: function () {
            src = ceShell.getValue();
            files[activeFile] = src;
            dirtyFiles[activeFile] = true;
            showErr('');
            setDirty(true);
          },
          onFocus: function () {
            hideResult();
            showErr('');
          },
          onAutoSave: function () {
            src = ceShell.getValue();
            files[activeFile] = src;
            /* 新建脚本还没落盘：不要假报“已自动保存”，让外壳显示真实状态。
               （旧代码这里什么都不做，外壳却照样显示「已自动保存」。） */
            if (draftSite) return '新脚本：点保存后才会写入';
            const ok = save(true);
            return ok === false ? '未保存（有错误，见上方提示）' : '已自动保存';
          },
          onSave: function () { save(); }
        });
        ceEd = ceShell.editor;
        return;
      }
      holder.innerHTML = '<div class="d1-edwrap"><div class="d1-gutter"></div>' +
        '<textarea class="d1-ed" spellcheck="false" autocapitalize="off" autocorrect="off" wrap="off"></textarea></div>';
      const ta = $('.d1-ed', holder);
      const gut = $('.d1-gutter', holder);
      ta.value = src;
      const nums = function () {
        const n = ta.value.split('\n').length;
        let x = '';
        for (let i = 1; i <= n; i++) x += i + '\n';
        gut.textContent = x;
      };
      nums();
      ta.addEventListener('input', function () {
        src = ta.value; files[activeFile] = ta.value; dirtyFiles[activeFile] = true; showErr(''); nums(); setDirty(true);
      });
      ta.addEventListener('scroll', function () { gut.scrollTop = ta.scrollTop; });
      ceEd = { getValue: function () { return ta.value }, setValue: function (v) { ta.value = v }, focus: function () { ta.focus(); } };
    }

    /* ---------- rule 表单 ---------- */
    function buildRuleJSON() {
      const base = rule ? JSON.parse(JSON.stringify(rule)) : emptyRule();
      base.name = site.name || base.name || id;
      base.id = id;
      base.site = site.site || base.site || '';
      base.icon = site.icon || base.icon || '';
      base.group = site.group || base.group || '';
      if (!base.encoding) base.encoding = site.encoding || 'utf-8';
      base.page = base.page || {};
      base.page.start = parseInt(base.page.start, 10) || 1;
      return base;
    }
    function buildForm() {
      if (bar) bar.style.display = '';
      let h = '<div class="d1-form">';
      for (let i = 0; i < RULE_FORM.length; i++) {
        const grp = RULE_FORM[i];
        h += '<div class="rows"><div class="grp">' + grp.g + '</div>';
        for (let j = 0; j < grp.f.length; j++) {
          const f = grp.f[j];
          h += '<div class="d1-field"><div class="lb">' + f[1] + '</div>' +
            '<input data-p="' + f[0] + '" value="' + esc(getPath(rule, f[0])) + '" placeholder="' + esc(f[2]) + '" spellcheck="false" autocapitalize="off"></div>';
        }
        h += '</div>';
      }
      h += '<div class="d1-expr" id="expr">等价表达式：' + esc(exprOf(rule) || '（填完选择器后生成）') + '</div>';
      h += '<div class="d1-note">规则以 JSON 保存；rule 站点由 JS 规则执行器解析（DOMParser + CSS 选择器）：' +
        '「测试运行」只用浏览器 CSS 选择器做前端预览，结果仅供参考。</div>';
      h += '</div>';
      holder.innerHTML = h;
      $$('input[data-p]', holder).forEach(function (el) {
        el.addEventListener('input', function () {
          let v = el.value;
          if (el.dataset.p === 'page.start') v = parseInt(v, 10) || 1;
          setPath(rule, el.dataset.p, v);
          const ex = $('#expr', holder);
          if (ex) ex.textContent = '等价表达式：' + (exprOf(rule) || '（填完选择器后生成）');
          setDirty(true);
        });
      });
    }
    function renderMode() {
      if (seg) {
        $$('[data-mode]', seg).forEach(function (b) {
          b.classList.toggle('on', b.dataset.mode === mode);
        });
      }
      hideResult();
      if (mode === 'form') buildForm();
      else buildEditor();
    }
    if (seg) {
      $$('[data-mode]', seg).forEach(function (b) {
        b.onclick = function () {
          if (b.dataset.mode === mode) return;
          if (mode === 'form' && b.dataset.mode === 'code') {
            src = JSON.stringify(buildRuleJSON(), null, 2);
          }
          if (mode === 'code' && b.dataset.mode === 'form') {
            const r = ruleFromScript(src);
            if (r.error) { showErr('规则 JSON 解析失败：' + r.error); return }
            rule = r;
            mode = 'form';
            setDirty(true);
            renderMode();
            return;
          }
          mode = b.dataset.mode;
          setDirty(true);
          renderMode();
        };
      });
    }

    /* ---------- 四个动作 ---------- */
    function openConfig() {
      const s = DB.site(id) || draftSite;
      if (!s) { UI.toast('站点不存在'); return }
      let r;
      if (type === 'rule') r = { ok: true, config: [] };
      else if (type === 'py') r = (window.Py && Py.configFromSource) ? Py.configFromSource(files['config.py'] || src) : Engine.config(id);
      else r = Engine.configFromSource(src, files, entry);
      const schema = (r && r.ok === false) ? [] : ((r && r.config) || []);
      if (!schema.length) {
        const cfgName = type === 'py' ? 'config.py' : 'config.js';
        const has = !!files[cfgName];
        UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">站点参数</div>' +
          '<div class="d1-note">当前脚本没有读到参数声明。可以在 <span class="mono">' + cfgName + '</span> 里写参数' +
          (type === 'py' ? '（CONFIG）' : '（export const CONFIG）') + '，JS 也可以放 config.json；参数文件不需要被入口 import。</div>' +
          '<div class="d1-steprow"><button class="btn ghost" data-cc>取消</button>' +
          '<button class="btn pri" data-cg>' + (has ? '打开 ' + cfgName : '创建 ' + cfgName + ' 示例') + '</button></div></div>', {
          onOpen: function (pb) {
            $('[data-cc]', pb).onclick = function () { UI.closeSheet() };
            $('[data-cg]', pb).onclick = function () {
              if (!files[cfgName]) files[cfgName] = newFileTemplate(cfgName);
              activeFile = cfgName; ensureOpen(cfgName); src = files[activeFile];
              dirtyFiles[activeFile] = true;
              saveTabsState();
              UI.closeSheet(); renderStrip(); renderMode(); setDirty(true);
              UI.toast('编辑 CONFIG 后保存，再点 ⚙');
            };
          }
        });
        return;
      }
      const val = Object.assign({}, s.config || {});
      const field = (f, i) => {
        const k = f.key || f.name;
        const type = f.type || 'string';
        const v = val[k] != null ? val[k] : (f.default != null ? f.default : '');
        let input;
        if (type === 'boolean') {
          input = '<div class="switch' + ((v === true || v === 'true') ? ' on' : '') + '" data-cfg="' + i + '" data-type="bool"><i></i></div>';
        } else if (type === 'select') {
          input = '<div class="ed-menu-row" data-cfg="' + i + '" data-type="select">' +
            (f.options || []).map(o => {
              const ov = typeof o === 'string' ? o : o.value;
              const ol = typeof o === 'string' ? o : (o.label || o.value);
              return '<button type="button" data-val="' + esc(ov) + '" class="' + (String(ov) === String(v) ? 'on' : '') + '">' + esc(ol) + '</button>';
            }).join('') + '</div>';
        } else if (type === 'textarea') {
          input = '<textarea class="input" rows="3" data-cfg="' + i + '" data-type="string">' + esc(v) + '</textarea>';
        } else {
          input = '<input class="input" type="' + (type === 'password' ? 'password' : type === 'number' ? 'number' : 'text') +
            '" data-cfg="' + i + '" data-type="' + esc(type) + '" value="' + esc(v) + '">';
        }
        return '<div class="d1-cfg-row"><div class="d1-cfg-l"><b>' + esc(f.label || k) + '</b>' +
          (f.desc ? '<span>' + esc(f.desc) + '</span>' : '') + '</div>' + input + '</div>';
      };
      let h = '<div class="d1-pad"><div class="d1-sheet-h">站点参数 · ' + esc(s.name || id) + '</div>' +
        '<div class="d1-note">脚本里声明 config/CONFIG，App 自动生成表单；运行时 JS 读 CFG.key，Python 读 CFG["key"]。</div>' +
        schema.map(field).join('') +
        '<div class="d1-steprow"><button class="btn ghost" data-cfgc>取消</button>' +
        '<button class="btn pri" data-cfgs>保存参数</button></div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-cfg][data-type="bool"]', pb).forEach(el => {
            el.onclick = function () { el.classList.toggle('on') };
          });
          $$('[data-cfg][data-type="select"] button', pb).forEach(function (b) {
            b.onclick = function () { Array.from(b.parentNode.children).forEach(function (x) { x.classList.toggle('on', x === b); }); };
          });
          $('[data-cfgc]', pb).onclick = function () { UI.closeSheet() };
          $('[data-cfgs]', pb).onclick = function () {
            const cfg = {};
            schema.forEach(function (f, i) {
              const k = f.key || f.name;
              const el = $('[data-cfg="' + i + '"]', pb);
              if (!el) return;
              if (el.dataset.type === 'bool') cfg[k] = el.classList.contains('on');
              else if (el.dataset.type === 'select') {
                const on = el.querySelector('button.on');
                cfg[k] = on ? on.dataset.val : '';
              } else if (el.dataset.type === 'number') cfg[k] = el.value === '' ? '' : Number(el.value);
              else cfg[k] = el.value;
            });
            if (draftSite) {
              draftSite.config = cfg;
              UI.closeSheet();
              UI.toast('参数已保存到草稿');
              return;
            }
            try { DB.saveSite({ id: id, config: cfg }) } catch (e) { UI.toast('保存失败'); return }
            Engine.invalidate(id);
            UI.closeSheet();
            UI.toast('参数已保存');
          };
        }
      });
    }

    /* ================= 组件库：组件卡片式目录 =================
       数据来源（真实渲染逻辑，不凭空造字段）：
       · core.js  UI.block() 的 switch 分支（text/title/image/card/list/row/section/divider…）
       · component-lib.js 注册到 UI.components 的类型（callout/code/table/tabs/accordion/
         steps/timeline/split/quote/button），index.html:443-444 先 core 后 component-lib，
         所以同名分支会被注册渲染器覆盖——下面按“当前实际生效的渲染器”列字段。
       面板本身只用内联 style，不改 css。 */
      /* ================= 组件库（manifest 驱动 · 默认收起 · 全量示例） =================
         用户要求：①示例文档要是"所有组件"的示例，不是一个；
                  ②组件列表默认收起、可展开查阅，不然太长太乱；
                  ③参数要全。参数与示例都来自 js/blocks-manifest.js（59 类型 1250 字段）。 */
      function blocksM() {
        const M = window.BlocksManifest;
        return (M && M.types && M.types.length) ? M : null;
      }
      function libIsPy() { return type === 'py'; }
      /* 自己的 JSON 美化：页面里的 pretty() 在另一个作用域，这里直接用会 ReferenceError */
      function libPretty(o) { try { return JSON.stringify(o, null, 2); } catch (e) { return String(o); } }
      function libExample(d) {
        return libIsPy() ? String(d.pyExample || '') : libPretty(d.example);
      }
      function libFieldRows(ps) {
        return ps.map(function (p) {
          const nm = esc(p.name) + (p.alias && p.alias.length ? '<i class="lib-al"> / ' + esc(p.alias.join(' / ')) + '</i>' : '');
          const dv = (p.def !== undefined && p.def !== '' && p.def !== null) ? '<i class="lib-al"> 默认 ' + esc(String(p.def)) + '</i>' : '';
          return '<tr><td class="lib-pn">' + nm + '</td><td class="lib-pt">' + esc(p.type || '') + '</td>' +
            '<td class="lib-pr">' + (p.required ? '<b>是</b>' : '') + '</td>' +
            '<td class="lib-pd">' + esc(p.doc || '') + dv + '</td></tr>';
        }).join('');
      }
      function libFields(d) {
        const M = blocksM();
        const all = d.params || [];
        const own = (M && M.ownParams) ? M.ownParams(d.type) : all;
        const common = (M && M.common) ? M.common : [];
        /* 通用参数（id/CSS/间距/圆角…）20 个几乎每个组件都有，收进一个折叠区，
           组件自己的表只列专有参数——否则每个组件都重复 20 行。 */
        const ownTable = own.length
          ? '<table class="lib-tb"><thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead><tbody>' +
            libFieldRows(own) + '</tbody></table>'
          : '<div class="lib-doc">没有专有参数，只有通用参数。</div>';
        const cmn = (common.length && (all.length - own.length) > 0)
          ? '<details class="lib-cmn"><summary>通用参数 ' + common.length + ' 个（id / CSS / 间距 / 圆角 / 阴影 …）</summary>' +
            '<table class="lib-tb"><thead><tr><th>参数</th><th>类型</th><th>必填</th><th>说明</th></tr></thead><tbody>' +
            libFieldRows(common) + '</tbody></table></details>'
          : '';
        return ownTable + cmn;
      }
      function libItem(d) {
        const kw = [d.type, d.name, d.doc, d.group]
          .concat((d.params || []).map(function (p) { return p.name + ' ' + (p.doc || ''); }))
          .join(' ').toLowerCase();
        return '<details class="lib-item" data-t="' + esc(d.type) + '" data-kw="' + esc(kw) + '">' +
          '<summary class="lib-sum">' +
            '<span class="lib-ic">' + (d.icon || '▪') + '</span>' +
            '<b class="lib-nm">' + esc(d.name) + '</b>' +
            '<code class="lib-ty">' + esc(d.type) + '</code>' +
            '<span class="lib-ct">' + (blocksM() && blocksM().ownCount ? blocksM().ownCount(d.type) : (d.params || []).length) + ' 专有</span>' +
          '</summary>' +
          '<div class="lib-body">' +
            '<div class="lib-doc">' + esc(d.doc || '') + '</div>' +
            libFields(d) +
            '<div class="lib-exlab">示例（' + (libIsPy() ? 'Python' : 'JS') + '）</div>' +
            '<pre class="lib-ex">' + esc(libExample(d)) + '</pre>' +
            '<div class="lib-acts">' +
              '<button type="button" class="btn pri" data-insert>插入到 detail.blocks</button>' +
              '<button type="button" class="btn ghost" data-copy>复制</button>' +
              '<button type="button" class="btn ghost" data-pv>预览</button>' +
            '</div>' +
            '<div class="lib-pv" hidden></div>' +
          '</div>' +
        '</details>';
      }

      function openLibrary() {
        const M = blocksM();
        if (!M) { return openBlocksLegacy(); }
        const totalFields = M.types.reduce(function (a, d) { return a + (d.params || []).length; }, 0);
        const groups = [];
        M.types.forEach(function (d) { const g = d.group || '其他'; if (groups.indexOf(g) < 0) groups.push(g); });
        const listHTML = groups.map(function (g) {
          const items = M.types.filter(function (d) { return (d.group || '其他') === g; });
          return '<div class="lib-g"><div class="lib-gt">' + esc(g) + ' <em>' + items.length + '</em></div>' +
            items.map(libItem).join('') + '</div>';
        }).join('');
        const h = '<div class="d1-pad" style="padding-bottom:0">' +
          '<div class="lib-hd">' +
            '<div class="d1-sheet-h" style="padding:0;flex:1">组件库 <em class="lib-cnt">' + M.types.length + ' 类型 · ' + totalFields + ' 参数</em></div>' +
            '<button type="button" class="lib-docbtn" data-lib-doc>组件文档 ›</button>' +
          '</div>' +
          '<div class="lib-note">插入位置：脚本 <code>parse()</code> 返回的 <code>detail.blocks</code> 数组。' +
            '也可用 <code>W.Button(\'文字\').icon(...).build()</code>（JS）或 <code>import widgets</code>（Python）在代码里构建。<br>' +
            'CSS 美化：没写 <code>id</code> 的组件会自动得到 <code>sv-&lt;type&gt;-&lt;序号&gt;</code>（如 <code>#sv-image-0</code>），' +
            '写了 <code>id</code> 就用你的；<code>cssId</code> 会额外加 <code>data-css-id</code> 与 <code>.ui-css-&lt;名字&gt;</code>。</div>' +
          '<div class="lib-tools">' +
            '<input class="lib-q" data-lib-q type="search" placeholder="搜索组件 / 参数名" autocomplete="off">' +
            '<button type="button" class="lib-tog" data-lib-tog>全部展开</button>' +
          '</div>' +
          '<div class="lib-list" data-lib-list>' + listHTML + '</div>' +
          '<div class="lib-empty" data-lib-empty hidden>没有匹配的组件。</div>' +
          '<div style="height:86px"></div>' +
          '<div class="lib-foot">' +
            '<span class="lib-sel" data-lib-sel></span>' +
            '<button type="button" class="btn ghost" data-lib-done style="flex:0 0 96px">完成</button>' +
          '</div></div>';

        UI.sheet(h, {
          onOpen: function (pb) {
            const q = pb.querySelector('[data-lib-q]');
            const list = pb.querySelector('[data-lib-list]');
            const empty = pb.querySelector('[data-lib-empty]');
            const sel = pb.querySelector('[data-lib-sel]');
            const tog = pb.querySelector('[data-lib-tog]');
            let expandedAll = false;
            function markSel(it, label) {
              Array.prototype.forEach.call(pb.querySelectorAll('.lib-item.on'), function (n) { n.classList.remove('on'); });
              if (it) it.classList.add('on');
              if (sel) sel.textContent = label || '';
            }
            list.addEventListener('toggle', function (e) {
              const it = e.target;
              if (!it || !it.classList || !it.classList.contains('lib-item')) return;
              if (!it.open) return;
              const ty = it.querySelector('.lib-ty');
              markSel(it, '当前：' + (ty ? ty.textContent : '') + ' · 点「插入」追加到数组末尾');
            }, true);
            list.addEventListener('click', function (e) {
              const it = e.target.closest ? e.target.closest('.lib-item') : null;
              if (!it) return;
              const d = M.byType ? M.byType(it.getAttribute('data-t')) : null;
              if (!d) return;
              if (e.target.closest('[data-copy]')) { UI.copyText(libExample(d), '已复制示例'); return; }
              if (e.target.closest('[data-insert]')) {
                insertBlock({ name: d.name, sample: d.example, literal: libIsPy() ? d.pyExample : '' });
                return;
              }
              const pvBtn = e.target.closest('[data-pv]');
              if (pvBtn) {
                const box = it.querySelector('.lib-pv');
                if (!box) return;
                if (!box.hidden) { box.hidden = true; pvBtn.textContent = '预览'; return; }
                try {
                  box.innerHTML = '<div class="blk">' + UI.blocks([d.example]) + '</div>';
                  box.hidden = false;
                  pvBtn.textContent = '收起预览';
                } catch (err) {
                  UI.toast('预览失败：' + ((err && err.message) || err));
                }
              }
            });
            if (q) q.addEventListener('input', function () {
              const v = String(q.value || '').trim().toLowerCase();
              let shown = 0;
              Array.prototype.forEach.call(list.querySelectorAll('.lib-item'), function (n) {
                const hit = !v || (n.getAttribute('data-kw') || '').indexOf(v) >= 0;
                n.hidden = !hit;
                if (hit) shown++;
              });
              Array.prototype.forEach.call(list.querySelectorAll('.lib-g'), function (g) {
                let any = false;
                Array.prototype.forEach.call(g.querySelectorAll('.lib-item'), function (n) { if (!n.hidden) any = true; });
                g.hidden = !any;
              });
              if (empty) empty.hidden = shown > 0;
            });
            if (tog) tog.onclick = function () {
              expandedAll = !expandedAll;
              Array.prototype.forEach.call(list.querySelectorAll('.lib-item'), function (n) { n.open = expandedAll; });
              tog.textContent = expandedAll ? '全部收起' : '全部展开';
            };
            const docBtn = pb.querySelector('[data-lib-doc]');
            /* 文档入口走远程（一次访问永久缓存，之后按设置自动/手动更新）；
               远程不可用且没有缓存时，退回本机生成的「全部示例」。 */
            if (docBtn) docBtn.onclick = function () {
              if (window.DocsRemote && typeof DocsRemote.open === 'function') {
                UI.closeSheet();
                DocsRemote.open('blocks');
                return;
              }
              UI.closeSheet();
              openLibraryDoc();
            };
            const done = pb.querySelector('[data-lib-done]');
            if (done) done.onclick = function () { UI.closeSheet(); };
          }
        });
      }

      /* 全部组件示例：一次看完所有组件，JS / PY 两个版本（用户要求"示例文档是所有组件示例"） */
      function openLibraryDoc() {
        const M = blocksM();
        if (!M) { return openBlocksDoc(); }
        const js = !libIsPy();
        const body = M.types.map(function (d) {
          return '<div class="lb-item"><div class="lb-hd"><b>' + esc(d.name) + '</b><code>' + esc(d.type) + '</code>' +
            '<span>' + (d.params || []).length + ' 参数</span></div>' +
            '<div class="lb-doc">' + esc(d.doc || '') + '</div>' +
            '<pre class="lb-ex">' + esc(js ? libPretty(d.example) : String(d.pyExample || '')) + '</pre></div>';
        }).join('');
        const usage = js
          ? "用构建器（推荐）：\nvar btn = W.Button('保存').icon('💾').tooltip('保存草稿').onClick('save');\n" +
            "return { type: 'detail', detail: { blocks: [ btn.build() ] } };\n\n" +
            "直接写对象也行：\nreturn { type: 'detail', detail: { blocks: [ { type: 'button', text: '保存', action: 'save' } ] } };"
          : "用构建器（推荐）：\nfrom widgets import Button, Image, row\n\nbtn = Button('保存').icon('💾').tooltip('保存草稿').onClick('save')\n" +
            "return {'type': 'detail', 'detail': {'blocks': [btn.build()]}}\n\n" +
            "直接写字典也行：\nreturn {'type': 'detail', 'detail': {'blocks': [{'type': 'button', 'text': '保存', 'action': 'save'}]}}";
        const h = '<div class="d1-pad" style="padding-bottom:0">' +
          '<div class="lib-hd"><div class="d1-sheet-h" style="padding:0;flex:1">组件库示例（全部 ' + M.types.length + ' 个）</div>' +
          '<button type="button" class="lib-docbtn" data-lb-lang>' + (js ? '切换到 Python' : '切换到 JS') + '</button></div>' +
          '<div class="lib-note">下面是全部组件的可直接使用示例（含全部参数），都能被 <code>UI.blocks()</code> 直接渲染。</div>' +
          '<pre class="lb-usage">' + esc(usage) + '</pre>' +
          '<div class="lb-list">' + body + '</div>' +
          '<div style="height:70px"></div>' +
          '<div class="lib-foot"><span class="lib-sel">' + (js ? 'JS 版本' : 'Python 版本') + '</span>' +
          '<button type="button" class="btn ghost" data-lb-copy style="flex:0 0 96px">复制全部</button>' +
          '<button type="button" class="btn ghost" data-lb-done style="flex:0 0 80px">关闭</button></div></div>';
        UI.sheet(h, {
          onOpen: function (pb) {
            const lang = pb.querySelector('[data-lb-lang]');
            if (lang) lang.onclick = function () { UI.closeSheet(); openLibraryDoc(); };
            const cp = pb.querySelector('[data-lb-copy]');
            if (cp) cp.onclick = function () {
              const all = M.types.map(function (d) {
                return '# ' + d.type + ' · ' + d.name + '\n' + (js ? libPretty(d.example) : String(d.pyExample || ''));
              }).join('\n\n');
              UI.copyText(all, '已复制全部示例');
            };
            const dn = pb.querySelector('[data-lb-done]');
            if (dn) dn.onclick = function () { UI.closeSheet(); };
          }
        });
      }

    function openBlocks() {
      /* 有 manifest 时走新的折叠式组件库；否则退回旧的 24 组件卡片 */
      if (blocksM()) return openLibrary();
      return openBlocksLegacy();
    }

    function openBlocksLegacy() {
      if (!ceEd) { UI.toast('编辑器未就绪'); return }
      const py = type === 'py';
      const qs = (s) => py ? ("'" + String(s).replace(/'/g, "\\'") + "'") : JSON.stringify(s);
      const lit = (v) => {
        if (Array.isArray(v)) return '[' + v.map(lit).join(', ') + ']';
        if (v && typeof v === 'object') {
          return '{' + Object.keys(v).map(k => qs(k) + ': ' + lit(v[k])).join(', ') + '}';
        }
        if (typeof v === 'string') return qs(v);
        if (typeof v === 'boolean') return py ? (v ? 'True' : 'False') : String(v);
        return String(v);
      };
      const pretty = (v, ind) => {
        ind = ind || 0;
        const pad = '  '.repeat(ind), pad2 = '  '.repeat(ind + 1);
        if (Array.isArray(v)) {
          if (!v.length) return '[]';
          return '[\n' + v.map(x => pad2 + pretty(x, ind + 1)).join(',\n') + '\n' + pad + ']';
        }
        if (v && typeof v === 'object') {
          const ks = Object.keys(v);
          if (!ks.length) return '{}';
          return '{\n' + ks.map(k => pad2 + qs(k) + ': ' + pretty(v[k], ind + 1)).join(',\n') + '\n' + pad + '}';
        }
        return lit(v);
      };

      /* 每项：[字段名, 类型, 是否必填, 说明]；字段名与 core.js / component-lib.js 的读取键一致。 */
      const catalog = [
        {
          type: 'text', icon: '📝', name: '段落', group: '文本',
          desc: '一段正文，可弱化、限制行数。',
          fields: [
            ['text', 'string', true, '正文内容（纯文本，换行用 \\n）'],
            ['size', 'string', false, 'xs / sm / md / lg，默认 md'],
            ['muted', 'boolean', false, 'true 时用次要文字色'],
            ['lines', 'number', false, '最大显示行数 1–30，默认 6'],
            ['color', 'color', false, '#hex / rgb() / var(--x)'],
            ['lineHeight', 'number', false, '行高倍数 1–3']
          ],
          sample: { type: 'text', text: '这里是一段说明文字，支持换行和弱化样式。', muted: false, lines: 3 }
        },
        {
          type: 'title', icon: '🔠', name: '标题', group: '文本',
          desc: '详情/分区标题，按字号层级显示。',
          fields: [
            ['text', 'string', true, '标题文字（纯文本）'],
            ['size', 'string', false, 'xs / sm / md / lg / xl / xxl，默认 lg'],
            ['weight', 'string', false, '400 / 600 / 700 / 800 / 900'],
            ['color', 'color', false, '#hex / rgb() / var(--x)']
          ],
          sample: { type: 'title', text: '分区标题', size: 'lg' }
        },
        {
          type: 'badge', icon: '🏷', name: '标签', group: '文本',
          desc: '小号胶囊标签，适合评分、年份、状态。',
          fields: [['text', 'string', true, '标签文字']],
          sample: { type: 'badge', text: '9.0 分' }
        },
        {
          type: 'chips', icon: '🔖', name: '标签组', group: '文本',
          desc: '一排可换行的圆角小标签。',
          fields: [
            ['items', 'array', true, '字符串，或 {text, on, action}'],
            ['items[].text', 'string', false, '单个标签文字'],
            ['items[].on', 'boolean', false, 'true 时高亮'],
            ['items[].action', 'object', false, '{type,url,name,args} 点击动作']
          ],
          sample: { type: 'chips', items: ['连载中', '2026', '治愈'] }
        },
        {
          type: 'divider', icon: '➖', name: '分隔线', group: '布局',
          desc: '一条可调粗细/虚线/缩进的分隔线。',
          fields: [
            ['thickness', 'number', false, '1–6px，默认 1'],
            ['dashed', 'boolean', false, 'true 为虚线'],
            ['inset', 'number', false, '左侧缩进 0–80px']
          ],
          sample: { type: 'divider' }
        },
        {
          type: 'spacer', icon: '⬍', name: '空白间距', group: '布局',
          desc: '插入一段固定高度的空白。',
          fields: [['height', 'number', false, '0–300px，默认 12']],
          sample: { type: 'spacer', height: 16 }
        },
        {
          type: 'image', icon: '🖼', name: '图片', group: '图文',
          desc: '按比例或固定高度展示图片，可加图注。',
          fields: [
            ['url', 'string', true, '图片地址（也接受 src）；空串显示占位块'],
            ['ratio', 'number', false, '宽高比 0.3–4，默认 1.5'],
            ['height', 'number', false, '固定高度 20–600px；设了忽略 ratio'],
            ['fit', 'string', false, 'cover / contain / fill / none / scale-down'],
            ['position', 'string', false, 'center / top / bottom / left / right'],
            ['caption', 'string', false, '图注文字'],
            ['captionPos', 'string', false, 'overlay（默认）/ below'],
            ['overlay', 'boolean', false, '底部黑色渐变，便于白字'],
            ['link', 'string', false, '点击打开的详情 URL'],
            ['alt', 'string', false, '替代文本']
          ],
          sample: { type: 'image', url: 'https://picsum.photos/seed/cover/640/400', ratio: 1.6, caption: '封面图' }
        },
        {
          type: 'hero', icon: '🌄', name: '头图', group: '图文',
          desc: '大图 + 标题/简介的头部横幅。',
          fields: [
            ['url', 'string', true, '图片地址（也接受 src）'],
            ['title', 'string', false, '图上的大标题'],
            ['desc', 'string', false, '图上的简介'],
            ['height', 'number', false, '100–600px，默认 200'],
            ['link', 'string', false, '点击打开的详情 URL']
          ],
          sample: { type: 'hero', url: 'https://picsum.photos/seed/hero/800/400', title: '主标题', desc: '一句话简介', height: 200 }
        },
        {
          type: 'gallery', icon: '🌁', name: '图集', group: '图文',
          desc: '多图网格，可设列数、间距、圆角。',
          fields: [
            ['items', 'array', true, '字符串 URL，或 {url, link}'],
            ['cols', 'number', false, '每行 1–6 张，默认 3'],
            ['gap', 'number', false, '0–30px，默认 6'],
            ['radius', 'number', false, '0–40px，默认 8'],
            ['ratio', 'number', false, '单图宽高比 0.3–4，默认 1']
          ],
          sample: { type: 'gallery', cols: 3, items: ['https://picsum.photos/seed/g1/300/300', 'https://picsum.photos/seed/g2/300/300', 'https://picsum.photos/seed/g3/300/300'] }
        },
        {
          type: 'card', icon: '🃏', name: '卡片', group: '布局',
          desc: '带标题/内容/页脚的容器，children 里放子组件。',
          fields: [
            ['title', 'string', false, '卡片标题'],
            ['children', 'array', true, '子组件数组（blocks）'],
            ['footer', 'string', false, '底部说明文字']
          ],
          sample: { type: 'card', title: '卡片标题', children: [{ type: 'text', text: '卡片里的内容' }], footer: '底部说明' }
        },
        {
          type: 'section', icon: '📚', name: '分区', group: '布局',
          desc: '标题 + 子组件的分组容器。',
          fields: [
            ['title', 'string', true, '分区标题'],
            ['more', 'string', false, '右侧文字，如“更多”'],
            ['items', 'array', true, '子组件数组（blocks）']
          ],
          sample: { type: 'section', title: '推荐', more: '更多', items: [{ type: 'text', text: '分区内容' }] }
        },
        {
          type: 'row', icon: '↔', name: '横排', group: '布局',
          desc: '子组件横向平均排列。',
          fields: [
            ['items', 'array', true, '子组件数组（也接受 children）'],
            ['gap', 'number', false, '0–40px，默认 8']
          ],
          sample: { type: 'row', gap: 8, items: [{ type: 'image', url: 'https://picsum.photos/seed/r1/200/200', ratio: 1 }, { type: 'text', text: '横排说明' }] }
        },
        {
          type: 'grid', icon: '▦', name: '网格', group: '布局',
          desc: '子组件按列网格排列。',
          fields: [
            ['items', 'array', true, '子组件数组（也接受 children）'],
            ['cols', 'number', false, '1–6 列，默认 2'],
            ['gap', 'number', false, '0–40px，默认 8']
          ],
          sample: { type: 'grid', cols: 2, gap: 8, items: [{ type: 'text', text: '左' }, { type: 'text', text: '右' }] }
        },
        {
          type: 'list', icon: '📃', name: '列表', group: '列表与交互',
          desc: '带封面/标题/描述的列表项。',
          fields: [
            ['items', 'array', true, '列表项数组'],
            ['items[].title', 'string', false, '标题'],
            ['items[].desc', 'string', false, '描述'],
            ['items[].pic', 'string', false, '封面图片地址'],
            ['items[].url', 'string', false, '点击打开的详情 URL'],
            ['items[].action', 'object', false, '{type,url,name,args} 点击动作']
          ],
          sample: { type: 'list', items: [{ title: '第一项', desc: '描述文字', url: 'https://example.com/1' }, { title: '第二项', desc: '描述文字' }] }
        },
        {
          type: 'button', icon: '▶', name: '按钮', group: '列表与交互', registered: true,
          desc: '可跳转/加载/触发脚本动作的按钮（由 component-lib 注册渲染）。',
          note: '当前构建里 button 走 component-lib.js 的 C.button：只认 text/label、href 与 action 对象；core.js 分支里的 style/size/action:"play" 已被覆盖，不生效。',
          fields: [
            ['text', 'string', true, '按钮文字（也接受 label）'],
            ['href', 'string', false, '点击跳转的详情 URL'],
            ['action', 'object', false, '{type:"load"|"detail"|"external"|"fn", url, name, args}'],
            ['id', 'string', false, '实例 id，可用于事件/局部更新'],
            ['cssId', 'string', false, '对应 UI.injectStyles 的样式 id']
          ],
          sample: { type: 'button', text: '打开链接', action: { type: 'load', url: 'https://example.com/list' } }
        },
        {
          type: 'link', icon: '🔗', name: '链接行', group: '列表与交互',
          desc: '一行可点击链接，右侧箭头。',
          fields: [
            ['url', 'string', true, '链接地址'],
            ['text', 'string', false, '显示文字；为空显示 URL'],
            ['icon', 'string', false, '左侧图标，默认 ↗']
          ],
          sample: { type: 'link', text: '打开原站', url: 'https://example.com' }
        },
        {
          type: 'notice', icon: '💡', name: '提示条', group: '列表与交互',
          desc: 'info/warn/err/ok 四种状态的提示条。',
          fields: [
            ['text', 'string', true, '提示文字'],
            ['kind', 'string', false, 'info / warn / err / ok，默认 info'],
            ['icon', 'string', false, '左侧 emoji']
          ],
          sample: { type: 'notice', text: '资源来自网络，仅供学习', kind: 'warn' }
        },
        {
          type: 'tabs', icon: '🗂', name: '标签页', group: '列表与交互', registered: true,
          desc: '多标签页切换内容（由 component-lib 注册渲染）。',
          fields: [
            ['items', 'array', true, '页签数组'],
            ['items[].title', 'string', false, '页签标题'],
            ['items[].text', 'string', false, '纯文本内容'],
            ['items[].html', 'string', false, 'HTML 内容（优先于 text）']
          ],
          sample: { type: 'tabs', items: [{ title: '简介', text: '第一页内容' }, { title: '详情', text: '第二页内容' }] }
        },
        {
          type: 'accordion', icon: '📂', name: '折叠面板', group: '列表与交互', registered: true,
          desc: '可展开/收起的条目，第一个默认展开。',
          fields: [
            ['items', 'array', true, '条目数组'],
            ['items[].title', 'string', false, '条目标题'],
            ['items[].text', 'string', false, '纯文本内容'],
            ['items[].html', 'string', false, 'HTML 内容（优先于 text）']
          ],
          sample: { type: 'accordion', items: [{ title: '第一章', text: '展开后的内容' }] }
        },
        {
          type: 'steps', icon: '🪜', name: '步骤', group: '列表与交互', registered: true,
          desc: '带序号的分步说明。',
          fields: [
            ['items', 'array', true, '步骤数组'],
            ['items[].title', 'string', false, '步骤标题'],
            ['items[].desc', 'string', false, '步骤说明']
          ],
          sample: { type: 'steps', items: [{ title: '第一步', desc: '说明' }, { title: '第二步', desc: '说明' }] }
        },
        {
          type: 'code', icon: '⌨', name: '代码块', group: '数据与代码', registered: true,
          desc: '只展示/复制、不执行的代码卡片。',
          note: '由 component-lib.js 的 C.code 渲染；会显示语言、行数与复制按钮。',
          fields: [
            ['code', 'string', true, '代码内容（也接受 text）'],
            ['lang', 'string', false, '语言名，默认 text'],
            ['lineNumbers', 'boolean', false, 'true 时多行逐行显示']
          ],
          sample: { type: 'code', code: 'console.log("hi")', lang: 'js' }
        },
        {
          type: 'table', icon: '▤', name: '表格', group: '数据与代码', registered: true,
          desc: '表头 + 数据行的表格。',
          fields: [
            ['headers', 'array', true, '表头字符串数组'],
            ['rows', 'array', true, '二维数组，每行与 headers 对齐'],
            ['editable', 'boolean', false, 'true 时单元格可编辑']
          ],
          sample: { type: 'table', headers: ['名称', '数量'], rows: [['甲', 1], ['乙', 2]] }
        },
        {
          type: 'quote', icon: '❝', name: '引用', group: '数据与代码', registered: true,
          desc: '引用/提示块（注册实现复用 callout）。',
          note: '注册实现是 C.callout：kind 默认 info；core.js 分支里的 author 不生效。',
          fields: [
            ['text', 'string', true, '引用文字'],
            ['title', 'string', false, '标题，默认“引用”'],
            ['kind', 'string', false, 'info / success / warn / danger']
          ],
          sample: { type: 'quote', text: '一句话引用', title: '引用' }
        },
        {
          type: 'progress', icon: '▰', name: '进度条', group: '数据与代码',
          desc: '带标签和百分比的进度条。',
          fields: [
            ['value', 'number', true, '当前值'],
            ['max', 'number', false, '最大值，默认 100'],
            ['label', 'string', false, '左侧文字'],
            ['color', 'color', false, '进度颜色'],
            ['height', 'number', false, '2–20px，默认 6'],
            ['showValue', 'boolean', false, 'false 隐藏右侧百分比']
          ],
          sample: { type: 'progress', value: 7, max: 14, label: '已看 7 集' }
        }
      ];

      let selected = 0;
      const cards = [];
      let qEl = null, countEl = null, emptyEl = null, selEl = null, insBtn = null, copyBtn = null;

      function fieldsHTML(def) {
        return def.fields.map(function (f) {
          return '<tr>' +
            '<td style="padding:3px 4px 3px 0;border-top:1px solid var(--line);font-family:var(--mono-font);color:var(--txt);word-break:break-all">' + esc(f[0]) + '</td>' +
            '<td style="padding:3px 4px;border-top:1px solid var(--line);color:var(--txt3)">' + esc(f[1]) + '</td>' +
            '<td style="padding:3px 4px;border-top:1px solid var(--line)">' + (f[2] ? '<b style="color:var(--accent)">是</b>' : '否') + '</td>' +
            '<td style="padding:3px 0;border-top:1px solid var(--line)">' + esc(f[3]) + '</td>' +
            '</tr>';
        }).join('');
      }

      function cardHTML(def, i) {
        const code = pretty(def.sample);
        return '<section data-blk-card="' + i + '" style="border:1px solid var(--line);border-radius:10px;background:var(--surface);overflow:hidden">' +
          '<div data-blk-head="' + i + '" style="display:flex;align-items:flex-start;gap:8px;padding:7px 10px;cursor:pointer">' +
            '<div style="flex:0 0 20px;font-size:16px;line-height:1.2;text-align:center">' + def.icon + '</div>' +
            '<div style="flex:1;min-width:0">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                '<b style="font:600 13px/1.25 var(--font);color:var(--txt)">' + esc(def.name) + '</b>' +
                '<code style="font:11px/1.4 var(--mono-font);color:var(--accent)">' + esc(def.type) + '</code>' +
                (def.registered ? '<span style="font:10px/1.4 var(--font);color:var(--txt3);border:1px solid var(--line);border-radius:6px;padding:0 4px">已注册</span>' : '') +
                '<span style="font:10px/1.4 var(--font);color:var(--txt3);margin-left:auto">' + esc(def.group) + '</span>' +
              '</div>' +
              '<div style="font:10.5px/1.4 var(--font);color:var(--txt3);margin-top:1px">' + esc(def.desc) + '</div>' +
            '</div>' +
            '<div data-blk-pick="' + i + '" style="flex:0 0 auto;width:18px;text-align:center;color:var(--txt3);font-size:15px;line-height:24px">○</div>' +
          '</div>' +
          '<div style="padding:0 10px 8px">' +
            '<table style="width:100%;border-collapse:collapse;table-layout:fixed;font:10.5px/1.35 var(--font);color:var(--txt2)">' +
              '<thead><tr>' +
                '<th style="text-align:left;padding:2px 4px 4px 0;color:var(--txt3);font-weight:400;width:27%">字段</th>' +
                '<th style="text-align:left;padding:2px 4px 4px;color:var(--txt3);font-weight:400;width:15%">类型</th>' +
                '<th style="text-align:left;padding:2px 4px 4px;color:var(--txt3);font-weight:400;width:11%">必填</th>' +
                '<th style="text-align:left;padding:2px 0 4px;color:var(--txt3);font-weight:400;width:47%">说明</th>' +
              '</tr></thead><tbody>' + fieldsHTML(def) + '</tbody>' +
            '</table>' +
            (def.note ? '<div style="margin-top:6px;font:var(--cap);color:var(--warn);line-height:1.55">' + esc(def.note) + '</div>' : '') +
            '<div style="margin-top:8px;font:10px/1.4 var(--font);color:var(--txt3)">示例（' + (py ? 'Python dict' : 'JS 对象') + '，可直接插入）</div>' +
            '<pre style="margin:3px 0 0;padding:6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--surface2);color:var(--txt2);font:10.5px/1.45 var(--mono-font);white-space:pre-wrap;word-break:break-word;max-height:88px;overflow:auto">' + esc(code) + '</pre>' +
            '<div style="display:flex;align-items:center;gap:8px;margin-top:8px">' +
              '<button type="button" class="btn ghost" data-blk-pv="' + i + '" style="flex:0 0 auto;height:26px;min-height:26px;min-width:56px;padding:0 10px;font-size:11.5px">预览</button>' +
              '<span style="font:10px/1.4 var(--font);color:var(--txt3)">点“预览”才用 UI.blocks 实际渲染</span>' +
            '</div>' +
            '<div data-blk-preview="' + i + '" style="display:none;margin-top:8px;padding:10px;border:1px dashed var(--line);border-radius:8px;background:var(--bg);overflow:hidden"></div>' +
          '</div>' +
        '</section>';
      }

      function setSelected(i) {
        if (!catalog[i]) return;
        selected = i;
        catalog.forEach(function (def, k) {
          const card = cards[k];
          if (!card) return;
          const on = k === i;
          card.style.borderColor = on ? 'var(--accent)' : 'var(--line)';
          card.style.background = on ? 'color-mix(in srgb, var(--accent) 7%, var(--surface))' : 'var(--surface)';
          const dot = card.querySelector('[data-blk-pick]');
          if (dot) { dot.textContent = on ? '●' : '○'; dot.style.color = on ? 'var(--accent)' : 'var(--txt3)'; }
        });
        selEl.textContent = '当前：' + catalog[i].name + ' · ' + catalog[i].type;
        if (insBtn) insBtn.disabled = false;
        if (copyBtn) copyBtn.disabled = false;
      }

      function applyFilter() {
        const q = String(qEl.value || '').trim().toLowerCase();
        const vis = [];
        catalog.forEach(function (def, i) {
          const hay = [def.name, def.type, def.desc, def.group, def.note || ''].concat(
            def.fields.map(function (f) { return f[0] + ' ' + f[1] + ' ' + f[3]; })
          ).join(' ').toLowerCase();
          const ok = !q || hay.indexOf(q) >= 0;
          cards[i].style.display = ok ? '' : 'none';
          if (ok) vis.push(i);
        });
        countEl.textContent = q
          ? ('匹配 ' + vis.length + ' / ' + catalog.length + ' 个组件')
          : (catalog.length + ' 个组件 · 字段来自当前 UI.block()/注册渲染器');
        emptyEl.style.display = vis.length ? 'none' : '';
        if (!vis.length) {
          if (insBtn) insBtn.disabled = true;
          if (copyBtn) copyBtn.disabled = true;
          selEl.textContent = '没有匹配的组件';
          return;
        }
        setSelected(vis.indexOf(selected) >= 0 ? selected : vis[0]);
      }

      function renderPreview(i, box) {
        const def = catalog[i];
        if (!window.UI || typeof UI.blocks !== 'function') {
          box.innerHTML = '<div style="font:var(--cap);color:var(--txt3)">当前环境没有 UI.blocks，无法预览</div>';
          return;
        }
        try {
          box.innerHTML = UI.blocks([def.sample]);
          if (typeof UI.bindBlocks === 'function') {
            UI.bindBlocks(box, {
              open: function (u) { UI.toast('预览链接：' + (u || '')); },
              load: function (u) { UI.toast('预览链接：' + (u || '')); },
              play: function () { UI.toast('预览：play（真实页面会播放）'); }
            });
          }
        } catch (e) {
          box.innerHTML = '<div style="font:var(--cap);color:var(--err)">预览失败：' + esc((e && e.message) || e) + '</div>';
        }
      }

      function togglePreview(i, btn) {
        const card = cards[i];
        if (!card) return;
        const box = card.querySelector('[data-blk-preview]');
        if (!box) return;
        if (box.style.display !== 'none') {
          box.style.display = 'none';
          btn.textContent = '预览';
          return;
        }
        if (!box.dataset.rendered) {
          box.dataset.rendered = '1';
          renderPreview(i, box);
        }
        box.style.display = 'block';
        btn.textContent = '收起预览';
      }

      /* 兼容 detail: { blocks: [...] }、detail["blocks"] = [...]、detail.blocks = [...] */
      function blocksRange(text) {
        text = String(text || '');
        var re = /["']?blocks["']?\s*:\s*\[|(?:\.\s*blocks|\[\s*["']blocks["']\s*\]|\bblocks)\s*=\s*\[/g, m, best = null;
        while ((m = re.exec(text)) !== null) {
          var start = text.indexOf('[', m.index);
          if (start < 0) continue;
          var depth = 0, quote = '', esc = false, end = -1;
          for (var i = start; i < text.length; i++) {
            var c = text.charAt(i);
            if (quote) {
              if (esc) { esc = false; continue; }
              if (c === '\\') { esc = true; continue; }
              if (c === quote) quote = '';
              continue;
            }
            if (c === '"' || c === "'") { quote = c; continue; }
            if (c === '[') depth++;
            else if (c === ']') { depth--; if (depth === 0) { end = i; break; } }
          }
          if (end > start) best = { start: start, end: end, lineStart: text.lastIndexOf('\n', start) + 1 };
        }
        return best;
      }

      /* 组件库示例文档：JS / Python 两版并排，说明 blocks 放在哪里。
         完整版在仓库 docs/BLOCKS.md（同一份内容，方便离线查阅）。 */
      function openBlocksDoc() {
        const jsEx = [
          "export default {",
          "  name: 'demo', site: 'https://example.com',",
          "  async parse(url, html) {",
          "    return {",
          "      type: 'detail',",
          "      detail: {",
          "        title: '示例标题',",
          "        blocks: [",
          "          { type: 'title', text: '正文标题' },",
          "          { type: 'text',  text: '一段说明文字。' },",
          "          { type: 'image', url: 'https://x/cover.jpg', caption: '图注' },",
          "          { type: 'btn',   text: '打开原站', url: SITE + '/a/1' }",
          "        ]",
          "      }",
          "    };",
          "  }",
          "};"
        ].join('\n');
        const pyEx = [
          "NAME = 'demo'",
          "SITE = 'https://example.com'",
          "",
          "def parse(url, html):",
          "    return {",
          "        'type': 'detail',",
          "        'detail': {",
          "            'title': '示例标题',",
          "            'blocks': [",
          "                {'type': 'title', 'text': '正文标题'},",
          "                {'type': 'text',  'text': '一段说明文字。'},",
          "                {'type': 'image', 'url': 'https://x/cover.jpg', 'caption': '图注'},",
          "                {'type': 'btn',   'text': '打开原站', 'url': SITE + '/a/1'},",
          "            ],",
          "        },",
          "    }"
        ].join('\n');
        const code = function (t) {
          return '<pre style="margin:6px 0 0;padding:9px 10px;background:var(--surface2);border-radius:9px;overflow:auto;font:11px/1.6 var(--mono);white-space:pre">' + esc(t) + '</pre>';
        };
        UI.sheet(
          '<div class="d1-pad">' +
          '<div class="d1-sheet-h">组件库示例文档</div>' +
          '<div style="font:var(--cap);color:var(--txt3);line-height:1.7">' +
          '组件是 <b>普通字典对象</b>，放在 <code>parse()</code> 返回值的 <code>detail.blocks</code> 数组里；' +
          'App 用 <code>UI.blocks()</code> 按 <code>type</code> 渲染。' +
          '<br>JS 与 Python 的写法只差引号与逗号，字段名完全一样。' +
          '</div>' +
          '<div class="sh-grp">JavaScript</div>' + code(jsEx) +
          '<div class="sh-grp">Python</div>' + code(pyEx) +
          '<div style="font:var(--cap);color:var(--txt3);margin-top:8px;line-height:1.7">' +
          '完整字段表（24 个组件、93 个字段）：仓库 <code>docs/BLOCKS.md</code>；' +
          '面板里点「预览」可以直接看渲染效果。' +
          '</div>' +
          '<div class="btn-row"><button class="btn ghost" data-doc-close>关闭</button></div></div>',
          {
            onOpen: function (pb) {
              const c = $('[data-doc-close]', pb);
              if (c) c.onclick = function () { UI.closeSheet(); };
            }
          }
        );
      }


      /* 找不到 detail.blocks 时：说清"它是什么、写在哪"，并直接把组件代码给到手
         （用户反馈：只弹一句「仍没找到 detail.blocks 数组」完全不知道前置条件）。 */
      function showBlocksMissingHelp(def) {
        const pyNow = type === 'py';
        const sample = def ? pretty(def.sample) : '';
        const where = pyNow
          ? "放在 parse() 返回的字典里：\nreturn {'type': 'detail', 'detail': {'blocks': [ …这里… ]}}"
          : "放在 parse() 返回的对象里：\nreturn { type: 'detail', detail: { blocks: [ …这里… ] } }";
        UI.sheet(
          '<div class="d1-pad"><div class="d1-sheet-h">组件要插到哪里？</div>' +
          '<div class="d1-note">组件库插入的是 <b>detail.blocks</b> 数组里的一项。' +
          '这个数组不是全局变量，它必须作为 parse() 返回值的 detail.blocks 存在——当前脚本里没找到它，所以没有可插入的位置。</div>' +
          '<div class="d1-note" style="margin-top:8px">写法：</div>' +
          '<pre style="margin:4px 0 0;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--surface2);font:10.5px/1.5 var(--mono-font);white-space:pre-wrap;word-break:break-word">' + esc(where) + '</pre>' +
          (sample ? '<div class="d1-note" style="margin-top:8px">刚才选的组件代码（可直接粘进去）：</div>' +
            '<pre style="margin:4px 0 0;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--surface2);font:10.5px/1.5 var(--mono-font);white-space:pre-wrap;word-break:break-word;max-height:120px;overflow:auto">' + esc(sample) + '</pre>' : '') +
          '<div class="btn-row" style="margin-top:10px">' +
            (sample ? '<button class="btn pri" data-copy>复制组件代码</button>' : '') +
            '<button class="btn ghost" data-doc>看示例文档（JS/PY）</button>' +
          '</div></div>',
          {
            onOpen: function (pb) {
              const cp = pb.querySelector('[data-copy]');
              if (cp) cp.onclick = function () {
                UI.closeSheet();
                UI.copyText(sample, '已复制，粘到 detail.blocks 数组里即可');
              };
              const dc = pb.querySelector('[data-doc]');
              if (dc) dc.onclick = function () { UI.closeSheet(); openBlocksDoc(); };
            }
          }
        );
      }

      /* 插入到当前 detail.blocks 数组末尾；用 replaceRange 保留撤销并定位光标。 */
      function insertBlock(def) {
        if (!ceEd) { UI.toast('编辑器未就绪'); return }
        const text = String(ceEd.getValue() || '');
        const r = blocksRange(text);
        if (!r) {
          showBlocksMissingHelp(def);
          return;
        }
        const line = text.slice(r.lineStart, r.start);
        const indent = (line.match(/^\s*/) || [''])[0];
        const inner = text.slice(r.start + 1, r.end);
        /* py 脚本要插 Python 字面量，js 脚本插 JS 对象字面量（由调用方给 literal） */
        const body = def && def.literal ? String(def.literal) : pretty(def.sample);
        const trimmed = inner.trim();
        const hasContent = !!trimmed;
        /* 旧数组最后一项已带逗号时不再补逗号；插在最后一项之后、替换尾部空白，避免出现 "\n,"。 */
        const needComma = hasContent && !/,$/.test(trimmed);
        const tail = /\s*$/.exec(inner);
        const at = hasContent ? r.end - (tail ? tail[0].length : 0) : r.start + 1;
        const lead = indent + '  ';
        const add = (needComma ? ',\n' : '\n') + lead + body.split('\n').join('\n' + lead) + '\n' + indent;
        const bodyStart = at + (needComma ? 2 : 1) + lead.length;
        try {
          if (typeof ceEd.replaceRange === 'function') {
            ceEd.replaceRange(at, r.end, add, bodyStart, bodyStart);
          } else {
            const next = text.slice(0, at) + add + text.slice(r.end);
            ceEd.setValue(next);
            if (ceShell && ceShell.select) ceShell.select(bodyStart, 0);
            else if (ceEd.focus) ceEd.focus();
          }
        } catch (e) {
          UI.toast('插入失败：' + ((e && e.message) || e));
          return;
        }
        setDirty(true);
        UI.closeSheet();
        /* 关掉面板后再定位：光标放到刚插入的片段开头，并滚动到可见位置。 */
        setTimeout(function () {
          if (ceShell && ceShell.select) { try { ceShell.select(bodyStart, 0) } catch (e) { } }
          else if (ceEd && ceEd.focus) { try { ceEd.focus() } catch (e) { } }
        }, 60);
        UI.toast('已插入「' + def.name + '」到 detail.blocks 末尾');
      }

      const cardsHTML = catalog.map(function (def, i) { return cardHTML(def, i); }).join('');
      const h = '<div style="padding-bottom:0">' +
        '<div style="padding:10px var(--pad) 0;display:flex;align-items:baseline;gap:8px">' +
          '<div class="d1-sheet-h" style="padding:0;flex:1">组件库</div>' +
          /* 用户要求的「右上角一行」：一行说明 + 示例文档入口（JS / Python 两版） */
          '<button type="button" data-blk-doc style="border:0;background:none;color:var(--accent);font:var(--cap);padding:2px 0">示例文档（JS / PY）</button>' +
        '</div>' +
        '<div style="padding:2px var(--pad) 8px;font:var(--cap);color:var(--txt3);line-height:1.55">插入位置：脚本 <code>parse()</code> 返回的 <code>detail.blocks</code> 数组。点卡片选中，底部「插入」追加到数组末尾。</div>' +
        '<details style="margin:0 var(--pad) 8px;border:1px solid var(--line);border-radius:10px;background:var(--surface2)">' +
          '<summary style="padding:8px 10px;font:var(--cap);color:var(--txt2);cursor:pointer">通用字段与三种写法</summary>' +
          '<div style="padding:0 10px 10px;font:var(--cap);color:var(--txt3);line-height:1.7">' +
            '<div>放在 detail 返回值的 blocks 数组里：<code>detail: { blocks: [ ... ] }</code>（JS）或 <code>return {"blocks": [ ... ]}</code>（Python）。</div>' +
            '<div style="margin-top:4px">core 渲染的组件都支持通用外观：<code>mt mb padding bg border borderColor radius shadow width(half|third) align(center|right)</code>；通用属性：<code>id cssId className style tip on</code>。</div>' +
            '<div style="margin-top:4px">标「已注册」的类型由 component-lib.js 覆盖渲染：支持自己的字段与 <code>id cssId className style on</code>，但不吃上面的 mt/mb/… 外观字段。</div>' +
          '</div>' +
        '</details>' +
        '<div style="position:sticky;top:0;z-index:3;background:var(--bg);padding:0 var(--pad) 8px">' +
          '<input data-blk-q class="input" type="search" placeholder="搜索组件名 / 用途 / 字段名" autocomplete="off" style="width:100%;box-sizing:border-box;height:38px;padding:0 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface2);color:var(--txt);font:13px/1.4 var(--font);outline:0">' +
        '</div>' +
        '<div data-blk-count style="padding:0 var(--pad) 8px;font:var(--cap);color:var(--txt3)"></div>' +
        '<div data-blk-list style="padding:0 var(--pad);display:flex;flex-direction:column;gap:10px">' + cardsHTML + '</div>' +
        '<div data-blk-empty style="display:none;padding:24px var(--pad);text-align:center;font:var(--cap);color:var(--txt3)">没有匹配的组件，换个关键词试试。</div>' +
        '<div style="height:10px"></div>' +
        '<div style="position:sticky;bottom:0;z-index:3;background:var(--bg);border-top:1px solid var(--line);padding:8px var(--pad) calc(8px + env(safe-area-inset-bottom))">' +
          '<div data-blk-sel style="font:var(--cap);color:var(--txt3);margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">当前：段落 · text</div>' +
          '<div class="d1-steprow" style="margin:0">' +
            '<button type="button" class="btn pri" data-blk-insert style="flex:1">插入</button>' +
            '<button type="button" class="btn ghost" data-blk-copy style="flex:1">复制</button>' +
            '<button type="button" class="btn ghost" data-blk-done style="flex:0 0 88px">完成</button>' +
          '</div>' +
        '</div>' +
        '</div>';

      UI.sheet(h, {
        onOpen: function (pb) {
          cards.length = 0;
          $$('[data-blk-card]', pb).forEach(function (n) { cards.push(n); });
          qEl = $('[data-blk-q]', pb);
          countEl = $('[data-blk-count]', pb);
          emptyEl = $('[data-blk-empty]', pb);
          selEl = $('[data-blk-sel]', pb);
          insBtn = $('[data-blk-insert]', pb);
          copyBtn = $('[data-blk-copy]', pb);
          const docBtn = $('[data-blk-doc]', pb);
          if (docBtn) docBtn.onclick = function () { openBlocksDoc(); };

          cards.forEach(function (card) {
            card.addEventListener('click', function (e) {
              const pv = e.target.closest ? e.target.closest('[data-blk-pv]') : null;
              if (pv) { togglePreview(Number(pv.dataset.blkPv), pv); return; }
              if (e.target.closest && e.target.closest('a,button,input,select,textarea')) return;
              setSelected(Number(card.dataset.blkCard));
            });
          });
          qEl.addEventListener('input', applyFilter);
          insBtn.onclick = function () { insertBlock(catalog[selected]); };
          copyBtn.onclick = function () {
            const def = catalog[selected];
            UI.copyText(pretty(def.sample), '已复制「' + def.name + '」示例代码');
          };
          $('[data-blk-done]', pb).onclick = function () { UI.closeSheet(); };
          setSelected(0);
          applyFilter();
        }
      });
    }

    function check() {
      hideResult();
      if (type === 'rule' && mode === 'form') {
        const r = buildRuleJSON();
        const l = r.list || {};
        if (!l.item || !l.url) {
          showErr('规则不完整：至少需要「每一项」和「链接」两个选择器');
          return;
        }
        showErr('');
        UI.toast('语法通过');
        return;
      }
      if (type === 'py') {
        if (!window.Py || !window.Py.available()) {
          showErr('Python 运行时未内置（安装 with-python 包后可用）');
          return;
        }
        showErr('');
        window.Py.check(src).then(r => {
          if (r.ok) { showErr(''); UI.toast('语法通过'); }
          else showErr('Python 语法错误：' + (r.error || r.err || '未知'));
        });
        return;
      }
      if (type === 'rule') {
        try { JSON.parse(src) } catch (e) { showErr('规则 JSON 解析失败：' + e.message); return false }
        showErr('');
        UI.toast('语法通过');
        return;
      }
      try {
        validateCurrent();
        showErr('');
        UI.toast('语法通过');
      } catch (e) {
        showErr(e.message);
      }
    }

    function syncActive() {
      if (type === 'rule' || !activeFile) return;
      var v = null;
      try { if (ceShell && ceShell.getValue) v = ceShell.getValue(); } catch (e) { }
      if (v == null && ceEd && ceEd.getValue) { try { v = ceEd.getValue(); } catch (e) { } }
      if (v != null) { files[activeFile] = v; src = v; }
    }
    function compileCurrent() {
      syncActive();
      if (type !== 'js') return Engine.compile(src);
      /* 0.8.1：只要站点有 files 清单（哪怕只有 1 个文件）就走多文件打包路径，
         与引擎运行时 Engine.get 的判定保持一致，避免「编辑器能跑、站点跑的不是同一份」。 */
      if (files && Object.keys(files).length > 0) return Engine.compileBundle(files, entry);
      return Engine.compile(files[entry] || src);
    }
    /* 语法检查/自动保存专用：只编译，不执行用户脚本。
       旧实现用 Engine.compile（内部 new Function(...)() 会真的跑模块体），
       等于编辑时自动保存一次就跑用户脚本两次（保存校验 + 元数据），必须禁止。 */
    function validateCurrent() {
      syncActive();
      if (type !== 'js') return true;
      if (files && Object.keys(files).length > 0) {
        if (typeof Engine.validateBundle !== 'function') return true;  /* 宁可不校验，也不执行 */
        return Engine.validateBundle(files, entry);
      }
      if (typeof Engine.validate !== 'function') return true;
      return Engine.validate(files[entry] || src, 'editor-check');
    }
    function save(silent) {
      syncActive();
      let text = (type === 'rule') ? src : (files[entry] || '');
      if (type === 'rule' && mode === 'form') text = JSON.stringify(buildRuleJSON(), null, 2);
      if (!String(text || '').trim()) { showErr('脚本为空，无法保存'); return false }
      if (type === 'js') {
        /* 保存只做静态语法校验，绝不执行用户脚本（自动保存也会走这里）。 */
        try { validateCurrent(); } catch (e) { showErr('保存失败：' + e.message); return false }
      }
      if (type === 'py') {
        /* 0.8.2：纯 re-export 入口（from backend.api import parse）合法，不能再用
           /def parse\\(/ 文本门禁误杀。JS 侧只做宽松形状检查；真正的 AST / callable
           校验在 engine.py 的 check_entry / set_files / _require_parse。 */
        const okPy = (window.ImportPack && typeof ImportPack.pyEntryLooksLikeParse === 'function')
          ? ImportPack.pyEntryLooksLikeParse(text)
          : /(?:^|\n)\s*(?:async\s+)?def\s+parse\s*\(|(?:^|\n)\s*parse\s*(?::[^=\n]+)?=(?!=)|(?:^|\n)\s*from\s+[.\w]+\s+import\s+(?:[^\n#]*\bparse\b|\*)/.test(text);
        if (!okPy) {
          showErr('保存失败：入口未导出 parse(url, html)（需 def parse / parse = ... / from x import parse）');
          return false;
        }
      }
      /* py 语法校验：缩进错误（Tab/空格混用、def 后未缩进）是最常见的坑，保存前直接拦下 */
      if (type === 'py' && window.Native && window.Native.pyCheck) {
        try {
          const ck = JSON.parse(window.Native.pyCheck(text) || '{}');
          if (ck && ck.ok === false) {
            showErr('保存失败：Python 语法错误\n' + String(ck.err || ck.error || '').split('\n').slice(0, 4).join('\n'));
            return false;
          }
        } catch (e) { }
      }
      const recBase = (type === 'rule') ? { script: text } : { script: text, files: files, entry: entry, folders: folders };
      /* 代码元数据 → 站点配置：name / icon / site / group。
         只在代码里显式写了该字段时覆盖；站点详情里的手动编辑仍可改，最后保存者生效。 */
      let metaPatch = {};
      const RUNTIMES = { node: 1, python: 1, webview: 1 };
      function metaField(k, v, allowEmpty) {
        if (typeof v !== 'string') return;
        v = v.trim();
        if (!v && !allowEmpty) return;
        if (k === 'runtime' && v && !RUNTIMES[v]) return;
        metaPatch[k] = v;
      }
      if (type === 'js') {
        /* 元数据改成静态提取（只读字符串，不执行脚本）：
           以前这里再 compile 一次取 mod.name/icon/site/group，等于保存时又跑一遍用户代码。 */
        try {
          const meta = (window.Engine && typeof Engine.metaFromSource === 'function')
            ? (Engine.metaFromSource(files[entry] || src) || {})
            : {};
          if (Object.prototype.hasOwnProperty.call(meta, 'name')) metaField('name', meta.name, false);
          if (Object.prototype.hasOwnProperty.call(meta, 'icon')) metaField('icon', meta.icon, true);
          if (Object.prototype.hasOwnProperty.call(meta, 'site')) metaField('site', meta.site, true);
          if (Object.prototype.hasOwnProperty.call(meta, 'group')) metaField('group', meta.group, true);
          if (Object.prototype.hasOwnProperty.call(meta, 'runtime')) metaField('runtime', meta.runtime, false);
        } catch (e) { }
      } else if (type === 'py') {
        /* Python 元数据直接读入口源码：比启动解释器再 import 更稳，
           也不会因为 _load 缓存/语法错误导致站点名称完全不更新。 */
        var pyKeys = ['NAME', 'SITE', 'ICON', 'GROUP', 'RUNTIME'];
        pyKeys.forEach(function (k) {
          var re = new RegExp('^\\s*' + k + '\\s*=\\s*([\'"])([\\s\\S]*?)\\1', 'm');
          var mm = re.exec(String(text || ''));
          if (mm) metaField(k.toLowerCase(), mm[2], k !== 'NAME');
        });
      } else if (type === 'rule') {
        try {
          const rr = ruleFromScript(text);
          if (rr && !rr.error) {
            if (Object.prototype.hasOwnProperty.call(rr, 'name')) metaField('name', rr.name, false);
            if (Object.prototype.hasOwnProperty.call(rr, 'icon')) metaField('icon', rr.icon, true);
            if (Object.prototype.hasOwnProperty.call(rr, 'site')) metaField('site', rr.site, true);
            if (Object.prototype.hasOwnProperty.call(rr, 'group')) metaField('group', rr.group, true);
          }
        } catch (e) { }
      }
      var syncedSig = '';
      function syncPyMeta() {
        if (type !== 'py' || !window.Py || !Py.available() || typeof Py.meta !== 'function') return;
        Py.meta(id).then(function (j) {
          if (!j || !j.ok || !j.meta) return;
          var p = {};
          ['name', 'icon', 'site', 'group'].forEach(function (k) {
            var v = j.meta[k];
            if (typeof v !== 'string' || !v.trim()) return;
            p[k] = v.trim();
          });
          if (!Object.keys(p).length) return;
          try {
            /* 只有真的改动了才提示，而且同一组改动只提示一次：
               自动保存每 1.5 秒跑一遍，以前 site 还是建页时的快照，
               于是每次都判成"变了"，toast 一直刷屏。 */
            var cur = DB.site(id) || site || {};
            var changed = {};
            Object.keys(p).forEach(function (k) { if (String(cur[k] || '') !== String(p[k] || '')) changed[k] = p[k]; });
            DB.saveSite(Object.assign({ id: id }, p));
            if (p.name) site.name = p.name;
            App.invalidateHome();
            var keys = Object.keys(changed);
            if (keys.length) {
              var sigNow = keys.sort().map(function (k) { return k + '=' + p[k]; }).join('|');
              if (sigNow !== syncedSig) {
                syncedSig = sigNow;
                UI.toast('已同步站点配置：' + keys.map(function (k) { return p[k]; }).join(' · '));
              }
            }
          } catch (e) {
            if (e && e.code === 'DUPLICATE_NAME') UI.toast(e.message);
          }
        }).catch(function () { });
      }
      try { DB.saveSite(Object.assign({ id: id }, recBase, metaPatch)) } catch (e) { showErr((e && e.code === 'DUPLICATE_NAME' ? '站点名称冲突：' : '保存失败：') + e.message); return false }
      if (Object.keys(metaPatch).length) {
        if (metaPatch.name) site.name = metaPatch.name;
        App.invalidateHome();
      }
      if (draftSite) {
        const rec = Object.assign({}, draftSite, recBase, metaPatch, { enabled: true });
        try { DB.saveSite(rec) } catch (e) { showErr((e && e.code === 'DUPLICATE_NAME' ? '站点名称冲突：' : '保存失败：') + e.message); return false }
        if (type === 'py' && window.Py && window.Py.available()) {
          if (window.Py.putFiles) window.Py.putFiles(id, files, entry).then(syncPyMeta).catch(function () { });
          else window.Py.put(id, text).then(syncPyMeta).catch(function () { });
        }
        Engine.invalidate(id);
        try { App.cachePageClear(id) } catch (e) { }
        App.siteId = id;
        DB._set('lastSite', id);
        UI.toast('已保存并启用');
        App.home();
        App.setTab('home');
        return true;
      }
      /* py 站点：把源码落盘到 filesDir/py，引擎执行时用最新版 */
      if (type === 'py' && window.Py && window.Py.available()) {
        if (window.Py.putFiles) window.Py.putFiles(id, files, entry).then(function (w) { if (w && !w.ok) showErr('保存到 Python 目录失败：' + (w.error || w.err || '')); syncPyMeta(); });
        else window.Py.put(id, text).then(function (w) { if (!w.ok) showErr('保存到 Python 目录失败：' + (w.error || w.err || '')); syncPyMeta(); });
      }
      Engine.invalidate(id);
      try { App.cachePageClear(id) } catch (e) { }
      src = text;
      dirtyFiles[activeFile] = false;
      Object.keys(dirtyFiles).forEach(function (k) { delete dirtyFiles[k] });
      renderStrip();
      if (type === 'rule' && mode === 'form') {
        const r = ruleFromScript(text);
        if (!r.error) rule = r;
      }
      setDirty(false);
      showErr('');
      if (!silent) UI.toast('已保存，回浏览页刷新生效');
      return true;
    }

    function safeHome() {
      let h = '';
      if (type === 'js') {
        try {
          const mod = compileCurrent();
          if (mod && typeof mod.home === 'function') h = mod.home();
        } catch (e) { }
      }
      if (!h) {
        try { h = Engine.homeUrl(id) } catch (e) { }
      }
      return h || site.site || '';
    }

    async function runRulePreview(r, home) {
      if (!Net.native() || navigator.onLine === false) {
        setResult('<div class="d1-note">' +
          (navigator.onLine === false ? '网络不可用' : '当前没有 Java 网络桥（桌面预览）') +
          '，未做真实抓取，因此没有运行规则预览。</div>', true);
        return;
      }
      setResult('<div class="d1-note">正在抓取 ' + esc(home) + ' …</div>', true);
      let html;
      try { html = await Net.get(home, { site: id }) } catch (e) {
        if (!killed) showRunError('抓取失败：' + e.message + '\n提示：example.com 需在设置里配置代理或 DoH');
        return;
      }
      if (killed) return;
      const t0 = Date.now();
      const out = previewRule(r, html, home);
      const ms = Date.now() - t0;
      if (out.error) { showRunError(out.error); return }
      const titles = out.cards.slice(0, 3).map(function (c, i) { return (i + 1) + '. ' + (c.title || '(无标题)') });
      setResult('<div class="d1-okline">✓ 前端预览抓到 ' + out.cards.length + ' 条 · 耗时 ' + ms + 'ms</div>' +
        '<div class="d1-test-b">' + titles.map(function (t) { return '<div class="d1-test-row">' + esc(t) + '</div>' }).join('') + '</div>' +
        '<div class="d1-note">这里用浏览器 CSS 选择器预览（与 App 内规则执行器同源）。编码按 UTF-8 解码，GBK 站点会乱码。</div>', true);
    }

    async function run() {
      hideResult();
      showErr('');
      if (type === 'py') {
        if (!window.Py || !window.Py.available()) { showErr('Python 运行时未内置（安装 with-python 包后可用）'); return }
        const pyHome = safeHome() || site.site || '';
        if (!pyHome) { showErr('缺少站点地址，无法测试'); return }
        setResult('<div class="d1-note">正在抓取 ' + esc(pyHome) + ' …</div>', true);
        let pyHtml = '';
        try { pyHtml = await Net.get(pyHome, { site: id }) } catch (e) { showRunError('抓取失败：' + e.message); return false }
        if (killed) return;
        const t0py = Date.now();
        setResult('<div class="d1-note">Python 执行中…</div>', true);
        syncActive();
        let res;
        if (window.Py.putFiles) {
          /* 0.8.1：多文件与单文件统一走「putFiles + dispatch」，和站点运行同一条通道。
             旧实现只把入口 src 传给 Py.run，多文件包里的 import backend.* 必然失败。 */
          const w = await window.Py.putFiles(id, files, entry);
          if (!w || !w.ok) {
            showRunError('写入脚本目录失败：' + ((w && (w.error || w.err)) || '未知错误'));
            return false;
          }
          try { if (window.Py.setConfig) await window.Py.setConfig(id, (site && site.config) || {}); } catch (e) { }
          res = await window.Py.dispatch(id, pyHome, pyHtml);
        } else {
          res = await window.Py.run(src, pyHome, pyHtml);
        }
        if (killed) return;
        if (res.ok) showJson(res.data, 'Python · 抓取 ' + pyHtml.length + 'B · 解析 ' + (Date.now() - t0py) + 'ms');
        else showRunError('Python 执行失败：' + res.err + (res.trace ? '\n' + String(res.trace).split('\n').slice(0, 6).join('\n') : ''));
        return;
      }
      const home = type === 'rule' ? (site.site || '') : safeHome();
      if (!home) { showErr('缺少站点地址，无法测试'); return }

      if (type === 'rule') {
        let r = null;
        if (mode === 'form') r = buildRuleJSON();
        else {
          const parsed = ruleFromScript(src);
          if (!parsed.error) r = parsed;
        }
        if (!r) { showErr('规则 JSON 无法解析，先修正后再测试'); return }
        await runRulePreview(r, home);
        return;
      }

      /* js：当前脚本（未保存也行）→ 真实抓取 → parse */
      let mod;
      try { mod = compileCurrent() } catch (e) { showErr('编译失败：' + e.message); return false }
      if (!Net.native() || navigator.onLine === false) {
        setResult('<div class="d1-note">' +
          (navigator.onLine === false ? '网络不可用' : '当前没有 Java 网络桥（桌面预览）') +
          '，未做真实抓取，因此没有执行 parse。语法检查已通过。\n' +
          '请在 App 内联网后重试；离线自测可用电脑上的 fixtures/home.html 传给 parse(url, html)。</div>', true);
        return;
      }
      setResult('<div class="d1-note">正在抓取 ' + esc(home) + ' …</div>', true);
      const t0 = Date.now();
      let html;
      try {
        html = await Net.get(home, { site: id });
      } catch (e) {
        if (!killed) showRunError('抓取失败：' + e.message + '\n提示：example.com 需在设置里配置代理或 DoH');
        return;
      }
      if (killed) return;
      try {
        const t1 = Date.now();
        const data = await mod.parse(home, html);
        if (killed) return;
        showJson(data, '抓取 ' + html.length + 'B · 解析 ' + (Date.now() - t1) + 'ms · 总 ' + (Date.now() - t0) + 'ms');
      } catch (e) {
        if (killed) return;
        showRunError('parse 执行失败：' + e.message +
          (e.stack ? '\n' + String(e.stack).split('\n').slice(0, 4).join('\n') : ''));
      }
    }

    function toTerminal() {
      const home = safeHome() || site.site || '';
      let prefill;
      if (type === 'py') {
        prefill = 'python';
        App.go('terminal', { prefill: prefill, autoPy: src });
        return;
      } else if (type === 'rule') {
        prefill = 'rou parse ' + id + ' ' + home;
      } else {
        prefill = 'rou parse ' + id + ' ' + home;
      }
      App.go('terminal', { prefill: prefill, autoRun: true });
    }

    const st = curStack();
    if (st) st.cleanup = function () {
      killed = true; clearTimeout(saveTimer);
      window.__editGuard = null;
    window.__editGuardPage = null;
      if (ceEd) { try { ceEd.destroy() } catch (e) { } ceEd = null; }
    };

    renderMode();
    renderStrip();
    if (initRuleError) showErr(initRuleError);
    return Promise.resolve();
  }
  var page = function (root, params) {
    try { return renderScriptEdit(root, params); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('scriptEdit', params); } }); }
  };
  App.pages['scriptEdit'] = page;
  if (window.Kernel) Kernel.registerPage('scriptEdit', page);
})();
