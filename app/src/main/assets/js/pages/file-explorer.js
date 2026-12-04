/* 文件系统：APK 终端 HOME（默认）+ 手机系统目录；图片/视频/音乐预览，文本编辑。 */
(function () {
  'use strict';
  const S = { root: '', path: '', home: '', tab: 'apk', entries: [], clip: null, body: null };
  /* 文本编辑分级：<= 上限正常编辑；上限 ~ 4MB 提示后可临时完整编辑；> 4MB 只读预览。
     上限存在 localStorage，可在“文件较大”弹层里调整。 */
  const TEXT_LIMIT_KEY = 'fs.textLimitBytes';
  const TEXT_LIMIT_DEFAULT = 2 * 1024 * 1024;
  const TEXT_LIMIT_MAX = 4 * 1024 * 1024;
  const TEXT_LIMIT_MIN = 64 * 1024;
  const PREVIEW_BYTES = 256 * 1024;
  const IMG = /\.(png|jpe?g|gif|webp|bmp|ico|heic|heif|avif)$/i;
  const VID = /\.(mp4|mkv|webm|mov|avi|flv|m4v|3gp|ts|m3u8)$/i;
  const AUD = /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i;
  const TXT = /\.(txt|md|markdown|js|mjs|cjs|jsx|ts|tsx|py|json|html?|css|scss|less|xml|yml|yaml|sh|bash|zsh|ini|conf|log|csv|svg|vue|svelte|sql|java|kt|gradle|properties)$/i;
  const ARCH = /\.(zip|jar|7z|rar|tar|gz|tgz|bz2|xz)$/i;
  const BIN = /\.(apk|aab|jar|dex|so|dll|exe|zip|rar|7z|gz|tgz|bz2|xz|tar|pdf|db|sqlite|bin|dat|class|pyc|wasm|woff2?|ttf|otf|eot)$/i;

  function parse(j) { try { return JSON.parse(j || '{}'); } catch (e) { return {}; } }
  function sizeText(n) { n = Number(n || 0); if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'; return (n / 1048576).toFixed(1) + ' MB'; }
  function extOf(n) { const m = String(n || '').match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ''; }
  function kindOf(n) {
    if (IMG.test(n)) return 'img'; if (VID.test(n)) return 'video'; if (AUD.test(n)) return 'audio';
    if (BIN.test(n)) return 'bin'; if (TXT.test(n)) return 'text'; return 'file';
  }
  function colorOf(e) {
    return ({ py: '#4fc3f7', js: '#ffd166', mjs: '#ffd166', ts: '#5aa9ff', json: '#c792ea', html: '#ff8a65', htm: '#ff8a65', css: '#4dd0a8', md: '#b0bec5', sh: '#9ccc65', txt: '#b0bec5', xml: '#ffb74d', yml: '#ffb74d', yaml: '#ffb74d' })[e] || '#90a4ae';
  }
  function fileUrl(path) {
    return 'file://' + String(path || '').split('/').map(function (x) { return encodeURIComponent(x); }).join('/');
  }
  function info() { try { return parse(Native.termInfo()); } catch (e) { return {}; } }
  function toast(t) { UI.toast(t); }

  App.pages['files'] = function (root, params) {
    root.innerHTML = '';
    const inf = info(); S.home = inf.home || '/data/user/0/com.rou.parser/files/home';
    /* 允许从站点编辑器带路径进入：当前站点工作区，而不是 APK HOME。 */
    if (params && params.path) S.path = String(params.path);
    /* 同一次 App 运行内保留上次目录；真正重启后 JS 重新加载，S.path 为空，回到 HOME。 */
    if (!S.path) S.path = S.home;
    S.tab = S.path.indexOf('/sdcard') === 0 ? 'sys' : 'apk';
    const top = Kit.topbar({ title: '文件系统', back: true, right: [{ i: '粘贴', act: 'paste' }, { i: '新建', act: 'new' }, { i: '刷新', act: 'refresh' }] });
    root.appendChild(top);
    const backBtn = top.querySelector('[data-back]');
    if (backBtn) backBtn.onclick = function () { leaveFiles(); };
    const body = document.createElement('div');
    S.body = body;
    root.appendChild(body);
    body.innerHTML =
      '<div data-fs-perm></div>' +
      '<div class="fs-tabs"><button data-fs-tab="apk">APK 目录</button><button data-fs-tab="sys">系统目录</button></div>' +
      '<div class="fs-path"><button data-fs-up aria-label="上一级">↑</button><span data-fs-crumb></span></div>' +
      '<div class="fs-list" data-fs-list></div>';
    renderPermission(body);
    const refresh = top.querySelector('[data-act=refresh]');
    if (refresh) refresh.onclick = function () { load(body); };
    const mk = top.querySelector('[data-act=new]');
    if (mk) mk.onclick = function () { newFolder(body); };
    const paste = top.querySelector('[data-act=paste]');
    if (paste) paste.onclick = function () { pasteClip(body); };
    $$('[data-fs-tab]', body).forEach(function (b) {
      b.onclick = function () {
        S.tab = b.dataset.fsTab;
        S.path = S.tab === 'apk' ? S.home : '/sdcard';
        load(body);
      };
    });
    body.querySelector('[data-fs-up]').onclick = function () { upOne(); };
    load(body);
  };

  function renderPermission(body) {
    const box = body.querySelector('[data-fs-perm]');
    if (!box) return;
    let st = {};
    try { st = parse(Native.storageState ? Native.storageState() : '{"all":true}'); } catch (e) { st = { all: true }; }
    if (st.all === true || st.read === true) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="fs-perm"><div class="t"><b>需要文件访问权限</b><span>否则系统目录只能看到部分目录，读不到文件。</span></div><button data-fs-grant>授权</button></div>';
    const b = box.querySelector('[data-fs-grant]');
    if (b) b.onclick = function () {
      try { Native.requestStorage(); toast('请打开“所有文件访问”后返回'); } catch (e) { toast('无法打开授权页面'); }
    };
  }

  window.__storageChanged = function () {
    const top = App.stacks && App.stacks[App.tab];
    const cur = top && top.length ? top[top.length - 1] : null;
    if (cur && cur.name === 'files') { try { App.refresh(); } catch (e) { } }
  };

  function upOne() {
    if (!S.path || S.path === S.home || S.path === '/sdcard' || S.path === '/') return false;
    const p = S.path.replace(/\/+$/, ''); const i = p.lastIndexOf('/');
    S.path = i <= 0 ? '/' : p.slice(0, i);
    if (S.body) load(S.body);
    return true;
  }

  function leaveFiles() {
    const hook = window.__pageBack;
    window.__pageBack = null;
    try { App.back(); } finally { window.__pageBack = hook; }
  }

  window.__pageBack = function () {
    const top = App.stacks && App.stacks[App.tab];
    const cur = top && top.length ? top[top.length - 1] : null;
    if (!cur || cur.name !== 'files') return false;
    return upOne();
  };

  function load(body) {
    const crumb = body.querySelector('[data-fs-crumb]');
    const list = body.querySelector('[data-fs-list]');
    if (crumb) crumb.textContent = S.path;
    $$('[data-fs-tab]', body).forEach(function (b) { b.classList.toggle('on', b.dataset.fsTab === S.tab); });
    const j = parse(Native.termList(S.path, ''));
    if (!j.ok) {
      list.innerHTML = '<div class="fs-empty">读取失败：' + esc(j.err || '没有权限') + '</div>';
      return;
    }
    S.entries = (j.entries || []).filter(function (x) { return x && x.n; }).sort(function (a, b) {
      if (a.d !== b.d) return a.d ? -1 : 1;
      return String(a.n).localeCompare(String(b.n));
    });
    list.innerHTML = '';
    if (!S.entries.length) { list.innerHTML = '<div class="fs-empty">空目录</div>'; return; }
    S.entries.forEach(function (it) {
      const row = document.createElement('div');
      row.className = 'fs-row';
      row.dataset.path = it.p; row.dataset.name = it.n; row.dataset.dir = it.d ? '1' : '';
      const thumb = document.createElement('div'); thumb.className = 'fs-thumb';
      const e = extOf(it.n), k = it.d ? 'dir' : kindOf(it.n);
      if (it.d) thumb.innerHTML = '<div class="fs-ico dir">📁</div>';
      else {
        let image = '';
        if (k === 'img' || k === 'video' || k === 'audio') {
          try {
            const t = parse(Native.termThumb(it.p, S.path, 96));
            if (t.ok && t.data) image = '<img class="fs-thumbimg" src="' + t.data + '" alt="">';
          } catch (err) { }
        }
        thumb.innerHTML = image || '<div class="fs-ico ext" style="--c:' + colorOf(e) + '">' + esc((e || 'FILE').toUpperCase().slice(0, 4)) + '</div>';
        if (k === 'video') thumb.innerHTML += '<span class="fs-badge">▶</span>';
        if (k === 'audio') thumb.innerHTML += '<span class="fs-badge">♪</span>';
      }
      row.appendChild(thumb);
      const main = document.createElement('div'); main.className = 'fs-main';
      main.innerHTML = '<div class="fs-name">' + esc(it.n) + '</div><div class="fs-meta">' +
        (it.d ? '文件夹' : (e ? e.toUpperCase() + ' · ' : '') + sizeText(it.size)) + '</div>';
      row.appendChild(main);
      row.appendChild(Kit.el('div', 'fs-arrow', { text: '›' }));
      row.onclick = function () {
        if (it.d) { S.path = it.p; load(body); return }
        openFile(it.p, it.n);
      };
      bindLongPress(row, it, body);
      list.appendChild(row);
    });
  }

  function newFolder(body) {
    Kit.ask({ title: '新建文件夹', placeholder: '文件夹名', onOk: function (name) {
      name = String(name || '').trim(); if (!name) return;
      const p = S.path.replace(/\/+$/, '') + '/' + name;
      const r = parse(Native.termMkdir(p, S.path));
      if (!r.ok) { toast('创建失败：' + (r.err || '')); return }
      UI.closeSheet(); toast('已创建'); load(body);
    } });
  }

  function bindLongPress(row, it, body) {
    let timer = null, lp = false, sx = 0, sy = 0;
    const stop = function () { clearTimeout(timer); timer = null; };
    row.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; lp = false; stop();
      timer = setTimeout(function () { lp = true; openItemMenu(it, body); }, 520);
    }, { passive: true });
    row.addEventListener('touchmove', function (e) {
      if (!e.touches || !e.touches.length) return;
      if (Math.abs(e.touches[0].clientX - sx) + Math.abs(e.touches[0].clientY - sy) > 9) stop();
    }, { passive: true });
    row.addEventListener('touchend', stop);
    row.addEventListener('touchcancel', stop);
    row.addEventListener('contextmenu', function (e) { e.preventDefault(); lp = true; openItemMenu(it, body); });
    const old = row.onclick;
    row.onclick = function (e) {
      if (lp) { lp = false; e.preventDefault(); e.stopPropagation(); return; }
      old(e);
    };
  }

  function mimeText(path) {
    try { const m = parse(Native.termMime(path, S.path)); return m.ok ? String(m.mime || '') : ''; } catch (e) { return ''; }
  }

  function detailText(it) {
    const type = it.d ? '文件夹' : (extOf(it.n) ? extOf(it.n).toUpperCase() + ' 文件' : '文件');
    const date = it.mtime ? new Date(it.mtime).toLocaleString() : '未知';
    const mime = it.d ? '' : (mimeText(it.p) || '未知');
    return '名称：' + it.n + '\n路径：' + it.p + '\n类型：' + type +
      (mime ? '\nMIME：' + mime : '') +
      '\n大小：' + (it.d ? '—' : sizeText(it.size)) + '\n修改：' + date + (it.link ? '\n链接：' + (it.to || '是') : '');
  }

  function setClip(mode, it) {
    S.clip = { mode: mode, path: it.p, name: it.n };
    toast(mode === 'cut' ? '已剪切，去目标目录点“粘贴”' : '已复制，去目标目录点“粘贴”');
  }

  function clipboardDest() {
    const dir = S.path.replace(/\/+$/, '');
    return dir + '/' + S.clip.name;
  }

  function pasteClip(body) {
    if (!S.clip) { toast('剪贴板没有文件，先长按文件选“复制”或“剪切”'); return }
    const dest = clipboardDest();
    if (dest === S.clip.path) { toast('源和目标是同一位置'); return }
    const base = S.clip.mode === 'cut' ? 'termMove' : 'termCopy';
    let r;
    try { r = parse(Native[base](S.clip.path, dest, S.path)); } catch (e) { r = { ok: false, err: String(e) }; }
    if (r.ok) { finishPaste(base, r, body); return }
    if (r.code === 'E_EXISTS') { askConflict(base, dest, body); return }
    toast('操作失败：' + (r.err || '未知错误'), 2600);
  }

  function finishPaste(base, r, body) {
    const isMove = base === 'termMove';
    const n = S.clip ? S.clip.name : '';
    let extra = '';
    if (r.files) extra += ' · ' + r.files + ' 个文件';
    if (r.bytes) extra += ' · ' + sizeText(r.bytes);
    if (r.skipped) extra += ' · 已跳过';
    if (r.warn) extra += ' · ' + r.warn;
    S.clip = null;
    toast((isMove ? '已移动 ' : '已复制 ') + n + extra, 2200);
    load(body);
  }

  /* 目标已存在：明确三选一（覆盖 / 跳过 / 取消），默认不覆盖。 */
  function askConflict(base, dest, body) {
    const clip = S.clip;
    if (!clip) return;
    const isMove = base === 'termMove';
    UI.sheet('<div class="d1-sheet-h">目标已存在</div>' +
      '<div class="st-note">「' + esc(clip.name) + '」在目标目录里已存在。覆盖会先递归删除目标，不可恢复。</div>' +
      '<div class="rows">' +
      '<div class="row tap danger" data-fs-conflict="overwrite"><div class="t"><div class="nm">覆盖</div><div class="ds">删除目标后' + (isMove ? '移动' : '复制') + '</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-fs-conflict="skip"><div class="t"><div class="nm">跳过</div><div class="ds">不改动任何文件</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-fs-conflict="cancel"><div class="t"><div class="nm">取消</div><div class="ds">保留剪贴板</div></div><div class="arw">›</div></div>' +
      '</div>', { onOpen: function (pb) {
        $$('[data-fs-conflict]', pb).forEach(function (row) {
          row.onclick = function () {
            const how = row.dataset.fsConflict;
            UI.closeSheet();
            if (how === 'cancel') return;
            if (how === 'skip') { toast('已跳过「' + clip.name + '」'); return; }
            const ex = base + 'Ex';
            if (typeof Native[ex] !== 'function') { toast('当前版本不支持覆盖（需要新版 APK）', 2600); return; }
            let r;
            try { r = parse(Native[ex](clip.path, dest, S.path, 'overwrite')); } catch (e) { r = { ok: false, err: String(e) }; }
            if (!r.ok) { toast('覆盖失败：' + (r.err || '未知错误'), 2800); return; }
            finishPaste(base, r, body);
          };
        });
      } });
  }

  function openItemMenu(it, body) {
    const e = extOf(it.n), isApk = e === 'apk', isArc = ARCH.test(it.n);
    const rows = [
      '<div class="row tap" data-fs-act="open"><div class="t"><div class="nm">' + (it.d ? '进入文件夹' : '打开') + '</div><div class="ds">' + (it.d ? '浏览目录' : '预览或编辑') + '</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="path"><div class="t"><div class="nm">复制路径</div><div class="ds">' + esc(it.p) + '</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="copyname"><div class="t"><div class="nm">复制文件名</div><div class="ds">' + esc(it.n) + '</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="copydetail"><div class="t"><div class="nm">复制详细信息</div><div class="ds">名称、路径、大小、时间</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="copy"><div class="t"><div class="nm">复制到剪贴板</div><div class="ds">到目标目录点粘贴</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="cut"><div class="t"><div class="nm">剪切到剪贴板</div><div class="ds">移动文件或文件夹</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="detail"><div class="t"><div class="nm">详细信息</div><div class="ds">大小、类型、时间、链接</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="rename"><div class="t"><div class="nm">重命名</div><div class="ds">修改文件名</div></div><div class="arw">›</div></div>',
      '<div class="row tap" data-fs-act="zip"><div class="t"><div class="nm">压缩为 ZIP</div><div class="ds">同目录生成 zip</div></div><div class="arw">›</div></div>',
      '<div class="row tap danger" data-fs-act="delete"><div class="t"><div class="nm">删除</div><div class="ds">不可恢复</div></div><div class="arw">›</div></div>'
    ];
    if (isApk) rows.splice(1, 0, '<div class="row tap" data-fs-act="install"><div class="t"><div class="nm">安装 APK</div><div class="ds">交给系统安装器</div></div><div class="arw">›</div></div>');
    if (isApk || isArc) rows.splice(isApk ? 2 : 1, 0, '<div class="row tap" data-fs-act="extract"><div class="t"><div class="nm">解压</div><div class="ds">内置或外部解压器</div></div><div class="arw">›</div></div>');
    if (!it.d) rows.push('<div class="row tap" data-fs-act="share"><div class="t"><div class="nm">分享</div><div class="ds">发送到其他应用</div></div><div class="arw">›</div></div>');
    if (!it.d) rows.push('<div class="row tap" data-fs-act="external"><div class="t"><div class="nm">用其他应用打开</div><div class="ds">系统应用选择器</div></div><div class="arw">›</div></div>');
    UI.sheet('<div class="d1-sheet-h">' + esc(it.n) + '</div><div class="rows">' + rows.join('') + '</div>', { onOpen: function (pb) {
      $$('[data-fs-act]', pb).forEach(function (r) {
        r.onclick = function () {
          const act = r.dataset.fsAct; UI.closeSheet();
          if (act === 'open') { if (it.d) { S.path = it.p; load(body); } else openFile(it.p, it.n); return }
          if (act === 'path') { UI.copyText(it.p, '已复制路径'); return }
          if (act === 'copyname') { UI.copyText(it.n, '已复制文件名'); return }
          if (act === 'copydetail') { UI.copyText(detailText(it), '已复制详细信息'); return }
          if (act === 'copy') { setClip('copy', it); return }
          if (act === 'cut') { setClip('cut', it); return }
          if (act === 'detail') { showDetails(it); return }
          if (act === 'zip') {
            let x; try { x = parse(Native.termZip(it.p, S.path)); } catch (e) { x = { ok: false, err: String(e) }; }
            if (!x.ok) { toast('压缩失败：' + (x.err || '未知错误'), 2600); return }
            let msg = '已压缩为 ' + x.name;
            if (x.count != null) msg += '（' + x.count + ' 项）';
            if (x.skippedLinks) msg += '，跳过 ' + x.skippedLinks + ' 个链接';
            toast(msg, 2400);
            load(body);
            return;
          }
          if (act === 'share') { const x = parse(Native.shareFile(it.p)); if (!x.ok) toast('分享失败：' + (x.err || '')); return }
          if (act === 'rename') { renameItem(it, body); return }
          if (act === 'delete') { deleteItem(it, body); return }
          if (act === 'install') { const x = parse(Native.installApk(it.p)); toast(x.ok ? '已交给系统安装器' : '安装失败：' + (x.err || '')); return }
          if (act === 'extract') { archiveMenu(it.p, it.n); return }
          if (act === 'external') {
            /* 兼容旧 native（热更新 JS 跑在旧 APK 上时没有 openWith）。 */
            const openFn = (typeof Native.openWith === 'function')
              ? function (p) { return Native.openWith(p); }
              : function (p) { return Native.openArchive(p, ''); };
            const x = parse(openFn(it.p));
            if (!x.ok) toast('打开失败：' + (x.err || '未知错误'));
          }
        };
      });
    } });
  }

  function showDetails(it) {
    const type = it.d ? '文件夹' : (extOf(it.n) ? extOf(it.n).toUpperCase() + ' 文件' : '文件');
    const date = it.mtime ? new Date(it.mtime).toLocaleString() : '未知';
    const txt = detailText(it);
    UI.sheet('<div class="d1-sheet-h">详细信息</div><div class="d1-pad"><div class="fs-detail">' + esc(txt).replace(/\n/g, '<br>') + '</div>' +
      '<div class="d1-sheet-acts"><button class="btn ghost" data-fs-cp>复制路径</button><button class="btn pri" data-fs-cd>复制详情</button></div></div>', {
      onOpen: function (pb) {
        $('[data-fs-cp]', pb).onclick = function () { UI.copyText(it.p, '已复制路径'); };
        $('[data-fs-cd]', pb).onclick = function () { UI.copyText(txt, '已复制详细信息'); };
      }
    });
  }

  function renameItem(it, body) {
    Kit.ask({ title: '重命名', value: it.n, placeholder: it.n, onOk: function (name) {
      name = String(name || '').trim(); if (!name || name === it.n) return;
      const r = parse(Native.termRename(it.p, name, S.path));
      if (!r.ok) { toast('重命名失败：' + (r.err || '')); return }
      UI.closeSheet(); toast('已重命名'); load(body);
    } });
  }

  function deleteItem(it, body) {
    UI.dialog({ title: '删除', msg: '确定删除「' + it.n + '」？文件夹会递归删除，不可恢复。', danger: true, okText: '删除', onOk: function () {
      const r = parse(Native.termDelete(it.p, S.path));
      if (!r.ok) { toast('删除失败：' + (r.err || '')); return }
      toast('已删除'); load(body);
    } });
  }

  function openFile(path, name) {
    const e = extOf(name);
    if (e === 'apk') return apkMenu(path, name);
    if (ARCH.test(name)) return archiveMenu(path, name);
    const k = kindOf(name);
    if (k === 'bin') { toast('二进制文件不支持编辑'); return; }
    if (k === 'img') return viewImage(path, name);
    if (k === 'video' || k === 'audio') return playMedia(path, name, k);
    openText(path, name);
  }

  function apkMenu(path, name) {
    UI.sheet('<div class="d1-sheet-h">' + esc(name) + '</div><div class="rows">' +
      '<div class="row tap" data-apk="install"><div class="t"><div class="nm">安装 APK</div><div class="ds">交给系统安装器</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-apk="extract"><div class="t"><div class="nm">解压 APK</div><div class="ds">内置快速解压</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-apk="external"><div class="t"><div class="nm">用其他解压器打开</div><div class="ds">MT 管理器 / 系统选择</div></div><div class="arw">›</div></div>' +
      '</div>', { onOpen: function (pb) {
        $$('[data-apk]', pb).forEach(function (r) {
          r.onclick = function () {
            UI.closeSheet();
            if (r.dataset.apk === 'install') {
              const x = parse(Native.installApk(path));
              toast(x.ok ? '已交给系统安装器' : '安装失败：' + (x.err || ''));
            } else if (r.dataset.apk === 'extract') {
              doExtract(path, name);
            } else {
              archiveMenu(path, name);
            }
          };
        });
      } });
  }

  function archiveMenu(path, name) {
    const e = extOf(name);
    const inner = (e === 'zip' || e === 'jar' || e === 'apk');
    UI.sheet('<div class="d1-sheet-h">解压 · ' + esc(name) + '</div><div class="rows">' +
      (inner ? '<div class="row tap" data-arc="inner"><div class="t"><div class="nm">内置快速解压</div><div class="ds">解压到同目录 ' + esc(name.replace(/\.[^.]+$/, '')) + '_extracted</div></div><div class="arw">›</div></div>' : '') +
      '<div class="row tap" data-arc="mt"><div class="t"><div class="nm">MT 管理器</div><div class="ds">用 MT 的解压器打开</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-arc="other"><div class="t"><div class="nm">选择其他解压器</div><div class="ds">系统应用选择器</div></div><div class="arw">›</div></div>' +
      '</div>', { onOpen: function (pb) {
        $$('[data-arc]', pb).forEach(function (r) {
          r.onclick = function () {
            UI.closeSheet();
            if (r.dataset.arc === 'inner') return doExtract(path, name);
            const pkg = r.dataset.arc === 'mt' ? 'bin.mt.plus' : '';
            const x = parse(Native.openArchive(path, pkg));
            if (!x.ok) toast('打开解压器失败：' + (x.err || ''));
          };
        });
      } });
  }

  function doExtract(path, name) {
    let x;
    try { x = parse(Native.extractArchive(path, S.path)); } catch (e) { x = { ok: false, err: '桥接异常：' + e }; }
    if (!x.ok) {
      const codes = {
        E_TRAVERSAL: '路径越界', E_ZIPBOMB: '疑似 zip bomb', E_TOOMANY: '条目过多',
        E_TOOBIG: '超出大小限制', E_SPACE: '空间不足', E_UNSUPPORTED: '格式不支持'
      };
      const prefix = codes[x.code] ? codes[x.code] + ' · ' : '';
      toast('解压失败：' + prefix + (x.err || '未知错误'), x.code ? 3600 : 2400);
      return;
    }
    let msg = '已解压 ' + (x.count || 0) + ' 个文件到 ' + String(x.dir || '').split('/').pop();
    if (x.skipped) msg += '（跳过 ' + x.skipped + ' 项）';
    toast(msg, 2600);
    if (x.warnings && x.warnings.length) {
      const txt = x.warnings.slice(0, 10).join('\n');
      UI.sheet('<div class="d1-sheet-h">解压完成（有警告）</div><div class="d1-pad">' +
        '<div class="fs-detail">' + esc(txt).replace(/\n/g, '<br>') + '</div>' +
        '<div class="d1-sheet-acts"><button class="btn pri" data-close>知道了</button></div></div>', {
        onOpen: function (pb) {
          const b = $('[data-close]', pb);
          if (b) b.onclick = function () { UI.closeSheet(); };
        }
      });
    }
    setTimeout(function () { try { App.refresh(); } catch (e) { } }, 300);
  }

  function overlay(html, cls) {
    const ov = document.createElement('div'); ov.className = 'fs-view ' + (cls || '');
    ov.innerHTML = html; document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov || (e.target && e.target.hasAttribute && e.target.hasAttribute('data-fs-close'))) ov.remove(); });
    return ov;
  }

  function viewImage(path, name) {
    let src = fileUrl(path);
    try { const t = parse(Native.termThumb(path, S.path, 1600)); if (t.ok && t.data) src = t.data; } catch (e) { }
    const ov = overlay('<div class="fs-view-bar"><b>' + esc(name) + '</b><button data-fs-close>关闭</button></div><img class="fs-view-img" src="' + src + '" alt="">');
    const b = ov.querySelector('[data-fs-close]'); if (b) b.onclick = function () { ov.remove() };
  }

  function playMedia(path, name, kind) {
    const src = fileUrl(path);
    const tag = kind === 'video' ? '<video class="fs-view-media" src="' + src + '" controls autoplay playsinline></video>' : '<audio class="fs-view-audio" src="' + src + '" controls autoplay></audio>';
    const ov = overlay('<div class="fs-view-bar"><b>' + esc(name) + '</b><button data-fs-close>关闭</button></div>' + tag);
    const media = ov.querySelector(kind === 'video' ? 'video' : 'audio');
    if (media) { const pr = media.play(); if (pr && pr.catch) pr.catch(function () { }); }
    const b = ov.querySelector('[data-fs-close]'); if (b) b.onclick = function () { ov.remove() };
  }

  function looksBinaryText(txt) {
    const s = String(txt || '').slice(0, 8192);
    if (s.indexOf('\u0000') >= 0) return true;
    let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 8 || (c > 13 && c < 32)) n++; }
    return n > Math.max(8, s.length / 20);
  }

  function textLimit() {
    let n = 0;
    try { n = parseInt(localStorage.getItem(TEXT_LIMIT_KEY), 10); } catch (e) { n = 0; }
    if (!n || isNaN(n)) n = TEXT_LIMIT_DEFAULT;
    return Math.max(TEXT_LIMIT_MIN, Math.min(TEXT_LIMIT_MAX, n));
  }

  function setTextLimit(n) {
    n = parseInt(n, 10);
    if (!n || isNaN(n)) return false;
    n = Math.max(TEXT_LIMIT_MIN, Math.min(TEXT_LIMIT_MAX, n));
    try { localStorage.setItem(TEXT_LIMIT_KEY, String(n)); } catch (e) { }
    return true;
  }

  function textLimitSheet(path, name, size) {
    const mb = Math.round(textLimit() / 1048576 * 100) / 100;
    UI.sheet('<div class="d1-sheet-h">编辑上限</div>' +
      '<div class="st-note">当前上限 ' + sizeText(textLimit()) + '（可设 ' + sizeText(TEXT_LIMIT_MIN) + ' – ' + sizeText(TEXT_LIMIT_MAX) + '），文件 ' + sizeText(size) + '。</div>' +
      '<div class="d1-pad"><input class="input" id="fs-limit-mb" inputmode="decimal" value="' + mb + '" spellcheck="false">' +
      '<div class="d1-note">单位 MB；改大后会自动重新打开该文件。</div>' +
      '<div class="d1-sheet-acts"><button class="btn ghost" data-cancel>取消</button><button class="btn pri" data-save>保存并继续</button></div></div>', {
      onOpen: function (pb) {
        const inp = $('#fs-limit-mb', pb);
        $('[data-cancel]', pb).onclick = function () { UI.closeSheet(); };
        $('[data-save]', pb).onclick = function () {
          const v = parseFloat(inp.value);
          if (!(v > 0)) { toast('请输入有效数字'); return; }
          setTextLimit(Math.round(v * 1048576));
          UI.closeSheet();
          toast('编辑上限已改为 ' + sizeText(textLimit()));
          openText(path, name);
        };
      }
    });
  }

  function openText(path, name) {
    if (!TXT.test(name) && !/\.[a-z0-9]+$/i.test(name)) { toast('不支持打开该文件'); return; }
    let st;
    try { st = parse(Native.termStat(path, S.path)); } catch (e) { st = {}; }
    if (!st.ok || !st.exists) { toast('文件不存在：' + name); return; }
    if (st.dir) { toast('这是文件夹，不能当文本编辑'); return; }
    const size = Number(st.size || 0);
    const limit = textLimit();
    if (size > TEXT_LIMIT_MAX) { largeFileSheet(path, name, size); return; }
    if (size > limit) { overLimitSheet(path, name, size, limit); return; }
    editText(path, name, size);
  }

  function overLimitSheet(path, name, size, limit) {
    UI.sheet('<div class="d1-sheet-h">文件较大</div>' +
      '<div class="st-note">「' + esc(name) + '」有 ' + sizeText(size) + '，超过当前编辑上限 ' + sizeText(limit) + '。直接打开会被截断，请选一种方式。</div>' +
      '<div class="rows">' +
      '<div class="row tap" data-fs-big="preview"><div class="t"><div class="nm">只读预览</div><div class="ds">读取前 ' + sizeText(Math.min(size, PREVIEW_BYTES)) + '，不修改原文件</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-fs-big="edit"><div class="t"><div class="nm">临时完整编辑</div><div class="ds">本次读取完整文件（≤ ' + sizeText(TEXT_LIMIT_MAX) + '），不改上限</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-fs-big="limit"><div class="t"><div class="nm">调整编辑上限</div><div class="ds">当前 ' + sizeText(limit) + '，最大 ' + sizeText(TEXT_LIMIT_MAX) + '</div></div><div class="arw">›</div></div>' +
      '</div>', { onOpen: function (pb) {
        $$('[data-fs-big]', pb).forEach(function (row) {
          row.onclick = function () {
            const how = row.dataset.fsBig;
            UI.closeSheet();
            if (how === 'preview') previewText(path, name, Math.min(size, PREVIEW_BYTES));
            else if (how === 'edit') editText(path, name, size);
            else textLimitSheet(path, name, size);
          };
        });
      } });
  }

  function largeFileSheet(path, name, size) {
    UI.sheet('<div class="d1-sheet-h">文件过大</div>' +
      '<div class="st-note">「' + esc(name) + '」有 ' + sizeText(size) + '，超过编辑器硬上限 ' + sizeText(TEXT_LIMIT_MAX) + '。不会加载全文，也不会写回原文件。</div>' +
      '<div class="rows">' +
      '<div class="row tap" data-fs-big="preview"><div class="t"><div class="nm">只读预览</div><div class="ds">读取前 ' + sizeText(PREVIEW_BYTES) + '</div></div><div class="arw">›</div></div>' +
      '<div class="row tap" data-fs-big="cancel"><div class="t"><div class="nm">取消</div><div class="ds">关闭</div></div><div class="arw">›</div></div>' +
      '</div>', { onOpen: function (pb) {
        $$('[data-fs-big]', pb).forEach(function (row) {
          row.onclick = function () {
            const how = row.dataset.fsBig;
            UI.closeSheet();
            if (how === 'preview') previewText(path, name, PREVIEW_BYTES);
          };
        });
      } });
  }

  function editText(path, name, size) {
    let j;
    try { j = parse(Native.termRead(path, S.path, Math.max(Number(size || 0) + 1, 1))); }
    catch (e) { toast('打开失败：' + (e && e.message ? e.message : '桥接异常')); return; }
    if (!j.ok) { toast('打开失败：' + (j.err || '未知错误')); return; }
    if (j.binary) { toast('不支持打开二进制文件'); return; }
    if (looksBinaryText(j.text)) { toast('不支持打开二进制文件'); return; }
    if (j.truncated) { previewText(path, name, Number(j.read || PREVIEW_BYTES), j, '文件在打开时被截断'); return; }
    if (j.lossy) { previewText(path, name, Number(j.read || PREVIEW_BYTES), j, '编码无法安全识别'); return; }
    let enc = j.charset || 'UTF-8';
    const lang = /\.py$/i.test(name) ? 'py' : (/\.(html?|css|json|md)$/i.test(name) ? extOf(name) : 'js');
    UI.openCodeEditor({
      title: name, filename: name, lang: lang, value: j.text,
      draftKey: 'fs:' + path,
      extraActions: [{ label: '编码 ' + enc, onClick: function () { askEncoding(path, name, function () { return enc }, function (v) { enc = v }) } }],
      onSave: function (v) {
        if (j.truncated) throw new Error('文件是截断读取的，保存会写坏原文件，已阻止');
        let r;
        try {
          if (enc === 'UTF-8') r = parse(Native.termWrite(path, v, S.path));
          else r = parse(Native.termWriteCharset(path, v, enc, S.path));
        } catch (e) { r = { ok: false, err: String(e) }; }
        if (!r.ok) {
          const msg = '保存失败：' + (r.err || '未知错误');
          toast(msg, 3200);
          throw new Error(msg);
        }
        let t = '已保存 · ' + enc;
        if (r.backup) t += ' · 备份 ' + String(r.backup).split('/').pop();
        toast(t, 2200);
      }
    });
  }

  /* 只读预览：大文件 / 编码不可靠 / 截断时使用，绝不提供保存入口。 */
  function previewText(path, name, bytes, meta, suffix) {
    let j = meta;
    if (!j) {
      try { j = parse(Native.termRead(path, S.path, Math.max(1, Number(bytes || PREVIEW_BYTES)))); }
      catch (e) { toast('预览失败：' + (e && e.message ? e.message : '桥接异常')); return; }
    }
    if (!j.ok) { toast('预览失败：' + (j.err || '未知错误')); return; }
    const shown = Number(j.read || (j.text ? j.text.length : 0));
    const total = Number(j.size || 0);
    const enc = j.charset || 'UTF-8';
    let tag = '只读预览';
    if (j.truncated) tag += ' · 已截断';
    const note = [];
    note.push('显示 ' + sizeText(shown) + (total ? ' / 共 ' + sizeText(total) : ''));
    note.push('编码 ' + enc + (j.confidence ? '（' + j.confidence + '）' : ''));
    if (j.lossy) note.push('有 ' + (j.replacements || 0) + ' 个字节无法解码，已用占位符代替；禁止编辑以免写坏文件');
    if (j.truncated) note.push('只读，不会保存回原文件');
    if (suffix) note.push(suffix);
    const ov = overlay(
      '<div class="fs-view-bar"><b>' + esc(name) + '</b><span style="font-size:11px;opacity:.75">' + esc(tag) + '</span><button data-fs-close>关闭</button></div>' +
      '<div style="width:100%;margin-top:54px;color:#fff;font-size:11px;line-height:1.6;opacity:.85;padding:0 2px 8px">' + esc(note.join(' · ')) + '</div>' +
      '<pre style="width:100%;max-height:78%;overflow:auto;margin:0;padding:12px;border-radius:10px;background:#111c;color:#d8e0ea;font:12px/1.65 monospace;white-space:pre-wrap;word-break:break-word;user-select:text;-webkit-user-select:text">' + esc(j.text || '') + '</pre>'
    );
    const b = ov.querySelector('[data-fs-close]');
    if (b) b.onclick = function () { ov.remove() };
  }

  function askEncoding(path, name, getEnc, setEnc) {
    const cur = (UI._codeOverlay && UI._codeOverlay.editor && UI._codeOverlay.editor.getValue) ? UI._codeOverlay.editor.getValue() : '';
    let target = getEnc() || 'UTF-8';
    const items = ['UTF-8', 'GBK', 'BIG5', 'UTF-16LE', 'ISO-8859-1'];
    function html() {
      return '<div class="d1-sheet-h">编码转换</div><div class="st-note">当前保存编码：' + esc(getEnc()) + '。转换会先完整编码，失败则保留原文件。</div><div class="rows">' +
        items.map(function (x) { return '<div class="row tap" data-enc="' + x + '"><div class="t"><div class="nm">' + x + '</div><div class="ds">目标编码</div></div><div class="arw">' + (x === target ? '✓' : '') + '</div></div>' }).join('') +
        '</div><div class="d1-pad"><button class="btn" data-enc-save>转换并保存</button> <button class="btn ghost" data-enc-only>仅切换保存编码</button></div>';
    }
    UI.sheet(html(), { onOpen: function (pb) {
      function bind() {
        $$('[data-enc]', pb).forEach(function (r) { r.onclick = function () { target = r.dataset.enc; pb.innerHTML = html(); bind() } });
        const save = $('[data-enc-save]', pb), only = $('[data-enc-only]', pb);
        if (save) save.onclick = function () {
          if (target === getEnc()) { UI.closeSheet(); toast('当前已经是 ' + target + '，无需转换'); return; }
          let r;
          try { r = parse(Native.termWriteCharset(path, cur, target, S.path)); } catch (e) { r = { ok: false, err: String(e) }; }
          if (!r.ok) {
            const msg = String(r.err || '未知错误');
            UI.sheet('<div class="d1-sheet-h">转换失败</div><div class="d1-pad">' +
              '<div class="fs-detail">' + esc(msg) + '</div>' +
              '<div class="d1-note">原文件未改动' + (r.backup ? '；已有备份 ' + esc(String(r.backup).split('/').pop()) : '') + '。</div>' +
              '<div class="d1-sheet-acts"><button class="btn pri" data-close>知道了</button></div></div>', {
              onOpen: function (p2) {
                const b2 = $('[data-close]', p2);
                if (b2) b2.onclick = function () { UI.closeSheet(); };
              }
            });
            return;
          }
          setEnc(target);
          UI.closeSheet();
          toast('已按 ' + target + ' 保存' + (r.backup ? ' · 备份 ' + String(r.backup).split('/').pop() : ''), 2400);
        };
        if (only) only.onclick = function () { setEnc(target); UI.closeSheet(); toast('后续保存将使用 ' + target + '（尚未写盘）'); };
      }
      bind();
    } });
  }

  /* 兼容旧文件选择器回调：仍可把 SAF 文件交给编辑器 */
  window.__docPicked = function (uri, req) {
    if (!uri) return;
    if (req === 1002) { const n = decodeURIComponent(String(uri).split('/').pop() || 'file'); openText(uri, n); }
  };
})();
