/* fav.js — T-3 收藏（收藏 / 历史 两段切换）
   数据源：本地 DB.fav() / DB.hist() / DB.lastProgress()，**不发网络请求**。
   收藏段：两列网格（C-05/C-06），点 → 详情，长按 → 取消收藏（二次确认）。
   历史段：行式列表（缩略图 92×58 + 标题 + 「看到 12:34」+ ▶ 继续），清空需二次确认。
   7 态：本页纯本地数据 → loading / offline / invalid 不适用；
        ready、empty（无收藏 / 无历史）、error（渲染异常）、partial（缩略图失败降级为占位块）已实现。 */
(function () {
  const SEG_KEY = 'rouparser.favSeg';   // 记住上次分段；与 home.js「继续观看 → 全部」共用
  const LONG_PRESS = 480;               // 长按判定阈值（ms）
  let marked = {};                      // 左滑标记待删除：url -> true
  let markedType = 'fav';

  const LS = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } }
  };

  function firstLine(s) { return String(s == null ? '' : s).split('\n')[0].slice(0, 120) }
  function idOfUrl(u) {
    const m = String(u || '').match(/\/(?:v|hls)\/([0-9a-zA-Z_-]{6,48})/);
    return m ? m[1] : '';
  }
  function progressOf(it) {
    if (!it) return null;
    try {
      if (it.pos > 0) return { pos: it.pos, dur: it.dur || 0 };
      const site = it.site || App.siteId;
      const id = it.id || idOfUrl(it.url);
      if (!site || !id) return null;
      const p = DB.lastProgress(site, id);
      return p && p.pos > 0 ? p : null;
    } catch (e) { return null }
  }

  /* ---------------- 注册 Tab ---------------- */
  App.tabs['fav'] = function (root) {
    root.innerHTML = '';
    try {
      render(root);
    } catch (e) {
      Log.err('收藏页渲染失败: ' + e.message);
      root.innerHTML = '';
      UI.state(root, 'error', { msg: '收藏页加载失败：' + firstLine(e.message), retry: () => App.renderTab() });
    }
  };

  function render(root) {
    const seg = LS.get(SEG_KEY) === 'hist' ? 'hist' : 'fav';
    const fav = DB.fav();
    const hist = DB.hist();
    const isHist = seg === 'hist';

    /* 顶栏：多选；历史段额外提供清空。 */
    const right = [];
    if (isHist && hist.length) right.push({ i: '清空', act: 'clear', cls: 'txtico', on: askClearHist });
    root.appendChild(Kit.topbar({ back: false, title: isHist ? '历史' : '收藏', right: right }));

    const body = document.createElement('div');
    root.appendChild(body);
    body.innerHTML =
      '<div class="seg lg"><b data-seg="fav" class="' + (isHist ? '' : 'on') + '">收藏 ' + fav.length + '</b>' +
      '<b data-seg="hist" class="' + (isHist ? 'on' : '') + '">历史 ' + hist.length + '</b></div>' +
      '<div data-pane></div><div class="tab-end"></div>';

    $$('[data-seg]', body).forEach(b => {
      b.onclick = () => {
        const next = b.dataset.seg;
        if (next === seg) return;
        LS.set(SEG_KEY, next);
        marked = {};
        App.renderTab();      // 重渲染（顶栏「清空」按钮也跟着变）
      };
    });

    const pane = $('[data-pane]', body);
    if (isHist) renderHist(pane, hist);
    else renderFav(pane, fav);
    markedType = isHist ? 'hist' : 'fav';
    syncMarkBar(markedType);
  }

  /* ---------------- 收藏段：两列网格 + 长按取消 ---------------- */
  function renderFav(pane, fav) {
    if (!fav.length) {
      UI.state(pane, 'empty', { title: '还没有收藏', msg: '看到喜欢的就点个♥，这里会攒起来', btn: '去逛逛', retry: () => App.setTab('browse') });
      return;
    }
    pane.innerHTML = '<div class="pad">' + UI.grid(fav) + '</div>';
    UI.bindCards(pane);                 // 点卡片 → App.go('detail', {url, site})
    bindLongPress(pane, fav);
    wrapAll(pane, 'fav');
  }

  /* ---------- 左滑删除 / 多选 ---------- */
  function wrapAll(pane, type) {
    const sel = type === 'fav' ? '.card[data-u]' : '.hrow[data-u]';
    $$(sel, pane).forEach(function (node) {
      wrapItem(node, type);
    });
  }

  function wrapItem(node, type) {
    if (!node || !node.parentNode || node.parentNode.classList.contains('swipe-body')) return;
    const wrap = document.createElement('div');
    wrap.className = 'swipe-item ' + type + '-swipe';
    wrap.dataset.url = node.dataset.u || '';
    wrap.dataset.type = type;
    const mark = document.createElement('div');
    mark.className = 'swipe-mark';
    mark.textContent = '待移除';
    const body = document.createElement('div');
    body.className = 'swipe-body';
    node.parentNode.insertBefore(wrap, node);
    body.appendChild(node);
    wrap.appendChild(mark);
    wrap.appendChild(body);
    if (marked[wrap.dataset.url]) wrap.classList.add('marked');
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'mark-badge';
    badge.textContent = '移除';
    badge.title = '取消移除标记';
    badge.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      unmark(wrap.dataset.url);
    });
    wrap.appendChild(badge);
    wrap.addEventListener('click', function (e) {
      if (wrap._suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
      if (wrap.classList.contains('marked')) { e.preventDefault(); e.stopPropagation(); unmark(wrap.dataset.url); }
    }, true);
    bindSwipe(wrap, body, type);
  }

  /* 桌面鼠标拖拽只注册一次全局监听，通过 swipeCtl 分发到当前条目。
     旧实现是每个条目各注册一对 window mousemove/mouseup 且从不注销：
     500 条收藏 = 一次渲染 1000 个 window 监听，切分段/取消一次收藏还会再叠加一轮，
     闭包一直持有已被移除的 DOM。 */
  let swipeCtl = null;
  let swipeBound = false;
  function bindSwipeGlobals() {
    if (swipeBound) return;
    swipeBound = true;
    window.addEventListener('mousemove', function (e) {
      if (swipeCtl && swipeCtl.move) swipeCtl.move(e);
    });
    window.addEventListener('mouseup', function () {
      if (swipeCtl && swipeCtl.up) swipeCtl.up();
    });
  }

  function bindSwipe(wrap, body, type) {
    bindSwipeGlobals();
    let sx = 0, sy = 0, dx = 0, moved = false, active = false;
    const reset = function () {
      body.style.transform = ''; body.style.transition = '';
    };
    body.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; moved = false; active = true;
      body.style.transition = '';
    }, { passive: true });
    body.addEventListener('touchmove', function (e) {
      if (!active || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
        moved = true; dx = Math.max(-96, Math.min(96, mx));
        e.preventDefault();
        body.style.transform = 'translateX(' + dx + 'px)';
      }
    }, { passive: false });
    const end = function () {
      if (!active) return;
      active = false;
      if (!moved) { reset(); return; }
      reset();
      if (dx <= -42) mark(wrap.dataset.url, type);
      else if (dx >= 42) unmark(wrap.dataset.url);
      setTimeout(function () { moved = false; dx = 0; }, 0);
    };
    body.addEventListener('touchend', end);
    body.addEventListener('touchcancel', end);
    /* 桌面鼠标 */
    body.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; dx = 0; moved = false; active = true; body.style.transition = '';
      /* 只把当前条目挂到全局分发表上，不再各自注册 window 监听 */
      swipeCtl = { move: onMove, up: onUp };
    });
    function onMove(e) {
      if (!active) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my)) {
        moved = true; dx = Math.max(-96, Math.min(96, mx));
        body.style.transform = 'translateX(' + dx + 'px)';
      }
    }
    function onUp() {
      if (swipeCtl && swipeCtl.up === onUp) swipeCtl = null;
      end();
    }
    body.addEventListener('click', function (e) {
      if (moved) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  function mark(url, type) {
    if (!url) return;
    marked[url] = true;
    markedType = type || markedType;
    const wrap = document.querySelector('.swipe-item[data-url="' + (window.CSS && CSS.escape ? CSS.escape(url) : url) + '"]');
    if (wrap) { wrap.classList.add('marked'); wrap._suppressClick = true; setTimeout(function () { wrap._suppressClick = false; }, 350); }
    syncMarkBar(markedType);
  }
  function unmark(url) {
    if (!url) return;
    delete marked[url];
    const wrap = document.querySelector('.swipe-item[data-url="' + (window.CSS && CSS.escape ? CSS.escape(url) : url) + '"]');
    if (wrap) wrap.classList.remove('marked');
    syncMarkBar(markedType);
  }

  function segCount(type) {
    try { return type === 'fav' ? DB.fav().length : DB.hist().length; } catch (e) { return 0; }
  }
  function updateCounts() {
    const f = $('[data-seg="fav"]'), h = $('[data-seg="hist"]');
    if (f) f.textContent = '收藏 ' + segCount('fav');
    if (h) h.textContent = '历史 ' + segCount('hist');
  }

  function syncMarkBar(type) {
    type = type || markedType;
    const urls = Object.keys(marked);
    let bar = document.querySelector('.swipe-batch');
    if (!urls.length) {
      if (bar) bar.remove();
      return;
    }
    if (!bar) {
      const pane = document.querySelector('[data-pane]');
      const host = pane ? pane.parentNode : document.body;
      bar = document.createElement('div');
      bar.className = 'swipe-batch';
      host.appendChild(bar);
    }
    bar.innerHTML = '<span>已标记 ' + urls.length + ' 条待移除</span>' +
      '<button type="button" class="btn pri" data-mark-del>删除</button>' +
      '<button type="button" class="btn ghost" data-mark-cancel>取消标记</button>';
    $('[data-mark-cancel]', bar).onclick = function () {
      marked = {}; markedType = 'fav';
      $$('.swipe-item.marked').forEach(function (x) { x.classList.remove('marked'); });
      syncMarkBar();
    };
    $('[data-mark-del]', bar).onclick = function () {
      const list = Object.keys(marked);
      UI.dialog({
        title: '删除标记项', msg: '将删除 ' + list.length + ' 条，二次确认后不可恢复。', okText: '确认删除', danger: true,
        onOk: function () {
          if (type === 'fav') DB.removeFavs(list); else DB.removeHists(list);
          const pane = document.querySelector('[data-pane]');
          list.forEach(function (u) {
            const w = document.querySelector('.swipe-item[data-url="' + (window.CSS && CSS.escape ? CSS.escape(u) : u) + '"]');
            if (w) w.remove();
          });
          marked = {}; markedType = 'fav';
          syncMarkBar();
          updateCounts();
          if (pane && !pane.querySelector('.swipe-item')) {
            if (type === 'fav') renderFav(pane, []);
            else renderHist(pane, []);
          }
          UI.toast('已删除 ' + list.length + ' 条');
        }
      });
    };
  }

  function bindLongPress(pane, fav) {
    $$('.card[data-u]', pane).forEach(el => {
      const orig = el.onclick;
      /* 长按后短时间吞掉这次 click，避免弹完确认框又跳详情 */
      el.onclick = () => {
        if (el._longPress) { el._longPress = false; return }
        if (orig) orig();
      };
      let timer = null;
      const stop = () => clearTimeout(timer);
      el.addEventListener('touchstart', () => {
        stop();
        timer = setTimeout(() => {
          el._longPress = true;
          setTimeout(() => { el._longPress = false }, 700);
          askRemove(el.dataset.u, fav);
        }, LONG_PRESS);
      }, { passive: true });
      el.addEventListener('touchend', stop);
      el.addEventListener('touchmove', stop, { passive: true });
      el.addEventListener('touchcancel', stop);
      /* 桌面调试：右键等价长按 */
      el.addEventListener('contextmenu', e => {
        e.preventDefault();
        el._longPress = true;
        setTimeout(() => { el._longPress = false }, 700);
        askRemove(el.dataset.u, fav);
      });
    });
  }

  function askRemove(url, fav) {
    const it = (fav || DB.fav()).filter(x => x.url === url)[0] || {};
    UI.dialog({
      title: '取消收藏',
      msg: '「' + (it.title || '这个视频') + '」将从收藏里移除',
      okText: '取消收藏',
      danger: true,
      onOk: () => {
        DB.toFav({ url: url });       // toFav 是切换语义：已收藏 → 移除
        UI.toast('已取消收藏');
        App.renderTab();
      }
    });
  }

  /* ---------------- 历史段：行式列表 ---------------- */
  function renderHist(pane, hist) {
    if (!hist.length) {
      UI.state(pane, 'empty', { title: '暂无观看记录', msg: '看过的内容会出现在这里，方便继续', btn: '去逛逛', retry: () => App.setTab('browse') });
      return;
    }
    pane.innerHTML = hist.map(histRowHTML).join('');
    $$('[data-u]', pane).forEach(row => {
      row.onclick = () => openDetail(row);
      const pl = $('[data-play]', row);
      if (pl) pl.onclick = e => { e.stopPropagation(); openDetail(row); };
    });
    wrapAll(pane, 'hist');
  }

  function histRowHTML(it) {
    const p = progressOf(it);
    const pct = p && p.dur ? Math.min(100, Math.round(p.pos / p.dur * 100)) : 0;
    const pic = it.pic
      ? '<img loading="lazy" src="' + esc(it.pic) + '" alt="" onerror="this.style.display=\'none\'">'
      : '<div class="phg phg-full"></div>';
    const meta = p
      ? '看到 ' + fmtTime(p.pos) + (p.dur ? ' / ' + fmtTime(p.dur) : '')
      : '未开始 · ' + ago(it.at);
    return '<div class="hrow" data-u="' + esc(it.url || '') + '" data-site="' + esc(it.site || '') +
      '" data-pos="' + (p ? p.pos : 0) + '">' +
      '<div class="pic">' + pic + (p ? '<div class="prog"><i style="width:' + pct + '%"></i></div>' : '') + '</div>' +
      '<div class="t"><div class="nm lines2">' + esc(it.title || '未命名') + '</div>' +
      '<div class="ds">' + esc(meta) + '</div></div>' +
      '<div class="pl" data-play>▶</div></div>';
  }

  /* 点行 / 点 ▶：统一进详情；有进度时传 {resume:true, startPos}，详情页优先续播 */
  function openDetail(row) {
    const url = row.dataset.u;
    if (!url) return UI.toast('缺少详情地址');
    const pos = +row.dataset.pos || 0;
    const params = { url: url, site: row.dataset.site || App.siteId };
    if (pos > 0) { params.resume = true; params.startPos = pos }
    App.go('detail', params);
  }

  function askClearHist() {
    const n = DB.hist().length;
    /* 两个选项：只清历史 / 连播放进度一起清。
       以前只有一个「清空」，进度留在库里，用户清完发现详情页还提示续播。 */
    UI.sheet(
      '<div class="d1-pad"><div class="d1-sheet-h">清空历史</div>' +
      '<div class="d1-note">共 ' + n + ' 条观看记录，清空后不可恢复。<br>' +
      '「连播放进度一起清」会让详情页不再提示上次看到哪里。</div>' +
      '<div class="btn-row"><button class="btn ghost" data-just>只清历史</button>' +
      '<button class="btn danger" data-both>连播放进度一起清</button></div></div>',
      {
        onOpen: function (pb) {
          const doClear = function (withProgress) {
            DB.clearHist();
            if (withProgress) { try { DB.clearProgress(); } catch (e) { } }
            const pane = $('[data-pane]');
            if (pane) renderHist(pane, []);
            updateCounts();
            const clearBtn = $('[data-act="clear"]');
            if (clearBtn) clearBtn.remove();
            UI.toast(withProgress ? '已清空历史与播放进度' : '已清空历史');
          };
          const a = $('[data-just]', pb), b = $('[data-both]', pb);
          if (a) a.onclick = function () { UI.closeSheet(); doClear(false); };
          if (b) b.onclick = function () { UI.closeSheet(); doClear(true); };
        }
      }
    );
  }
})();
