/* 文件系统：APK 终端 HOME（默认）+ 手机系统目录；图片/视频/音乐预览，文本编辑。 */
(function () {
  'use strict';
  const S = { root: '', path: '', home: '', tab: 'apk', entries: [], clip: null, body: null };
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

  App.pages['files'] = function (root) {
    root.innerHTML = '';
    const inf = info(); S.home = inf.home || '/data/user/0/com.rou.parser/files/home';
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
      '<div class="fs-path"><button data-fs-up>↑</button><span data-fs-crumb></span></div>' +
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

  function detailText(it) {
    const type = it.d ? '文件夹' : (extOf(it.n) ? extOf(it.n).toUpperCase() + ' 文件' : '文件');
    const date = it.mtime ? new Date(it.mtime).toLocaleString() : '未知';
    return '名称：' + it.n + '\n路径：' + it.p + '\n类型：' + type + '\n大小：' + (it.d ? '—' : sizeText(it.size)) + '\n修改：' + date + (it.link ? '\n链接：' + (it.to || '是') : '');
  }

  function setClip(mode, it) {
    S.clip = { mode: mode, path: it.p, name: it.n };
    toast(mode === 'cut' ? '已剪切，去目标目录点“粘贴”' : '已复制，去目标目录点“粘贴”');
  }

  function pasteClip(body) {
    if (!S.clip) { toast('剪贴板没有文件，先长按文件选“复制”或“剪切”'); return }
    const dest = S.path.replace(/\/+$/, '') + '/' + S.clip.name;
    if (dest === S.clip.path) { toast('源和目标是同一位置'); return }
    const mode = S.clip.mode === 'cut' ? 'termMove' : 'termCopy';
    const r = parse(Native[mode](S.clip.path, dest, S.path));
    if (!r.ok) { toast('操作失败：' + (r.err || '')); return }
    const n = S.clip.name; S.clip = null; toast('已' + (mode === 'termMove' ? '移动' : '复制') + ' ' + n); load(body);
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
          if (act === 'zip') { const x = parse(Native.termZip(it.p, S.path)); toast(x.ok ? '已压缩为 ' + x.name : '压缩失败：' + (x.err || '')); if (x.ok) load(body); return }
          if (act === 'share') { const x = parse(Native.shareFile(it.p)); if (!x.ok) toast('分享失败：' + (x.err || '')); return }
          if (act === 'rename') { renameItem(it, body); return }
          if (act === 'delete') { deleteItem(it, body); return }
          if (act === 'install') { const x = parse(Native.installApk(it.p)); toast(x.ok ? '已交给系统安装器' : '安装失败：' + (x.err || '')); return }
          if (act === 'extract') { archiveMenu(it.p, it.n); return }
          if (act === 'external') { const x = parse(Native.openArchive(it.p, '')); if (!x.ok) toast('打开失败：' + (x.err || '')); }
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
    const x = parse(Native.extractArchive(path, S.path));
    if (!x.ok) { toast('解压失败：' + (x.err || '')); return }
    toast('已解压 ' + x.count + ' 个文件到 ' + x.dir);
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

  function openText(path, name) {
    if (!TXT.test(name) && !/\.[a-z0-9]+$/i.test(name)) { toast('不支持打开该文件'); return; }
    let j; try { j = parse(Native.termRead(path, S.path, 2 * 1024 * 1024)); } catch (e) { toast('打开失败'); return; }
    if (!j.ok) { toast('打开失败：' + (j.err || '')); return; }
    if (looksBinaryText(j.text)) { toast('不支持打开二进制文件'); return; }
    let enc = 'UTF-8';
    const lang = /\.py$/i.test(name) ? 'py' : (/\.(html?|css|json|md)$/i.test(name) ? extOf(name) : 'js');
    UI.openCodeEditor({
      title: name, filename: name, lang: lang, value: j.text,
      draftKey: 'fs:' + path,
      extraActions: [{ label: '编码转换', onClick: function () { askEncoding(path, name, function () { return enc }, function (v) { enc = v }) } }],
      onSave: function (v) {
        let r;
        if (enc === 'UTF-8') r = parse(Native.termWrite(path, v, S.path));
        else r = parse(Native.termWriteCharset(path, v, enc, S.path));
        if (!r.ok) throw new Error(r.err || '写入失败');
        toast('已保存 · ' + enc);
      }
    });
  }

  function askEncoding(path, name, getEnc, setEnc) {
    const cur = (UI._codeOverlay && UI._codeOverlay.editor && UI._codeOverlay.editor.getValue) ? UI._codeOverlay.editor.getValue() : '';
    let target = getEnc() || 'UTF-8';
    const items = ['UTF-8', 'GBK', 'BIG5', 'UTF-16LE', 'ISO-8859-1'];
    function html() {
      return '<div class="d1-sheet-h">编码转换</div><div class="st-note">当前：' + esc(getEnc()) + '</div><div class="rows">' +
        items.map(function (x) { return '<div class="row tap" data-enc="' + x + '"><div class="t"><div class="nm">' + x + '</div><div class="ds">目标编码</div></div><div class="arw">' + (x === target ? '✓' : '') + '</div></div>' }).join('') +
        '</div><div class="d1-pad"><button class="btn" data-enc-save>转换并保存</button> <button class="btn ghost" data-enc-only>只转换不保存</button></div>';
    }
    UI.sheet(html(), { onOpen: function (pb) {
      function bind() {
        $$('[data-enc]', pb).forEach(function (r) { r.onclick = function () { target = r.dataset.enc; pb.innerHTML = html(); bind() } });
        const save = $('[data-enc-save]', pb), only = $('[data-enc-only]', pb);
        if (save) save.onclick = function () {
          let r; try { r = parse(Native.termWriteCharset(path, cur, target, S.path)); } catch (e) { r = {}; }
          if (!r.ok) { toast('转换保存失败：' + (r.err || '未知错误')); return }
          setEnc(target); UI.closeSheet(); toast('已按 ' + target + ' 保存');
        };
        if (only) only.onclick = function () { setEnc(target); UI.closeSheet(); toast('后续保存使用 ' + target); };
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
