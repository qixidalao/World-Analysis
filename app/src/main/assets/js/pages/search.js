/* search.js — 搜索入口（引擎只提供输入框与历史，不提供任何搜索结果页面）
   ============================================================
   职责：输入关键词 → 用脚本自己的 search(kw) 拼出地址 → 打开通用页面容器（list）。
   结果页长什么样由站点脚本 render(ctx) 决定；引擎不再抓首页分类当「热门」，
   也不渲染任何默认结果模板。
   参数：{ site, q }
   ============================================================ */
(function () {
  'use strict';

  /* DB 没有「删单条历史」接口：用公开 API 重建（保持原有顺序：最旧先 pushSearch） */
  function removeHist(kw) {
    const keep = DB.searchHist().filter(function (x) { return x !== kw; });
    DB.clearSearch();
    for (let i = keep.length - 1; i >= 0; i--) DB.pushSearch(keep[i]);
  }

  App.pages['search'] = function (root, params, st) {
    params = params || {};
    const siteId = params.site || App.siteId;
    const inst = { key: st ? st.key : 0, root: root, dead: false };
    if (st) st.cleanup = function () { inst.dead = true; };

    root.innerHTML = '';

    /* ---------- 顶部：搜索框 + 搜索按钮 + 取消（容器交互，不是站点页面） ---------- */
    const top = Kit.el('div', 'p3-top');
    const field = Kit.el('div', 'p3-field');
    const input = Kit.input({ type: 'search', placeholder: '输入关键词' });
    input.id = 'p3kw';
    input.classList.add('p3-inp');
    input.setAttribute('inputmode', 'search');
    input.setAttribute('autofocus', '1');
    field.appendChild(input);
    const go = Kit.el('button', 'p3-go', { type: 'button', text: '搜索' });
    field.appendChild(go);
    top.appendChild(field);
    const cancel = Kit.el('div', 'p3-cancel', { text: '取消' });
    cancel.setAttribute('role', 'button');
    top.appendChild(cancel);
    root.appendChild(top);

    if (params.q) input.value = String(params.q);
    cancel.onclick = function () { App.back(); };
    go.onclick = function () { submit(input.value); };
    input.addEventListener('keydown', function (e) {
      /* 中文输入法选词回车：isComposing / keyCode 229 时不能当成提交（F3） */
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); submit(input.value); }
    });
    setTimeout(function () { try { input.focus(); } catch (e) { } }, 80);

    const body = Kit.el('div', 'p3-body');
    ['p3hint', 'p3hist', 'p3empty'].forEach(function (id) {
      const d = Kit.el('div');
      d.id = id;
      body.appendChild(d);
    });
    root.appendChild(body);

    if (!siteId) {
      body.innerHTML = '';
      UI.state(body, 'invalid', { msg: '还没有可用站点，先去脚本管理添加' });
      return;
    }
    const rec = DB.site(siteId);
    if (rec && rec.enabled === false) {
      body.innerHTML = '';
      UI.state(body, 'invalid', { msg: '该站点已停用' });
      return;
    }

    function alive() {
      if (inst.dead || !root.isConnected) return false;
      const stack = App.stacks[App.tab];
      const top = stack && stack.length ? stack[stack.length - 1] : null;
      return !!top && top.key === inst.key;
    }

    /* ---------- 提交：交给通用页面容器（list）由脚本 render 结果页 ---------- */
    function submit(raw) {
      const kw = String(raw == null ? '' : raw).trim();
      if (!kw) { UI.toast('输入关键词'); try { input.focus(); } catch (e) { } return; }
      if (!siteId) { UI.toast('还没有可用站点'); return; }
      const s = DB.site(siteId);
      if (s && s.enabled === false) { UI.toast('站点已停用'); return; }
      const url = Engine.searchUrl(siteId, kw);
      if (!url) { UI.toast('站点不支持搜索'); return; }
      DB.pushSearch(kw);
      Log.info('搜索：' + kw);
      App.replace('list', { site: siteId, url: url, title: '搜索：' + kw });
    }

    /* ---------- 离线提示（历史仍可用） ---------- */
    function renderHint() {
      const box = $('#p3hint', body);
      if (!box) return;
      if (navigator.onLine === false && DB.searchHist().length) {
        box.innerHTML = '<div class="p3-hint"><span>📵 网络不可用</span><b data-net>去设置网络</b></div>';
        const b = $('[data-net]', box);
        if (b) b.onclick = function () { App.go('settings.net'); };
      } else {
        box.innerHTML = '';
      }
    }

    /* ---------- 搜索历史（本地 UI 状态，单条删除 + 清空确认） ---------- */
    function renderHist() {
      const box = $('#p3hist', body);
      if (!box) return;
      const hist = DB.searchHist();
      if (!hist.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="sec"><div class="sec-h"><h3>搜索历史</h3>' +
        '<s class="more" data-clear>清空</s></div><div class="p3-hist">' +
        hist.map(function (k, i) {
          return '<div class="p3-hrow" data-i="' + i + '">' +
            '<span class="p3-hico">🕘</span><span class="p3-htxt">' + esc(k) + '</span>' +
            '<span class="p3-hdel" data-del="' + i + '">✕</span></div>';
        }).join('') + '</div></div>';

      $$('.p3-hrow', box).forEach(function (el) {
        const kw = hist[+el.dataset.i];
        el.onclick = function () { input.value = kw; submit(kw); };
        const x = $('[data-del]', el);
        if (x) x.onclick = function (e) {
          e.stopPropagation();
          removeHist(kw);
          renderAll();
        };
      });
      const clr = $('[data-clear]', box);
      if (clr) clr.onclick = function (e) {
        e.stopPropagation();
        UI.dialog({
          title: '清空搜索历史',
          msg: '清空后无法恢复',
          okText: '清空',
          danger: true,
          onOk: function () {
            DB.clearSearch();
            renderAll();
            UI.toast('已清空');
          }
        });
      };
    }

    function updateEmpty() {
      const box = $('#p3empty', body);
      if (!box) return;
      const hist = DB.searchHist();
      if (hist.length) { box.innerHTML = ''; return; }
      if (navigator.onLine === false) UI.state(box, 'offline');
      else UI.state(box, 'empty', { msg: '输入关键词开始搜索', noBtn: true });
    }

    function renderAll() {
      try {
        renderHint();
        renderHist();
        updateEmpty();
      } catch (e) {
        try { Log.err('搜索页渲染失败：' + ((e && e.message) || e)); } catch (x) { }
        body.innerHTML = '';
        UI.state(body, 'error', {
          msg: '搜索页渲染失败：' + String((e && e.message) || '未知错误').slice(0, 80),
          retry: function () { App.refresh(); }
        });
      }
    }

    renderAll();
  };

  App.pages['search']._util = { removeHist: removeHist };
})();
