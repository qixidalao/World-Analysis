/* search.js — P-03 搜索
   参数：{site, q}
     site 脚本 id（显式传，params.site 优先，其次 App.siteId）
     q    可选初始关键词（只回填输入框，等用户回车/点搜索再提交）
   职责：搜索框 + 历史 + 热门；结果统一走 P-01（App.replace('list', {...})），本页不渲染结果。
   7 态：loading（热门块骨架）/ ready / empty（无历史且无热门：提示输入关键词）
         / error（热门失败静默隐藏 = partial，不让整页报错）/ offline（无历史时整页离线态，有历史时顶部提示 + 历史可用）
         / invalid（无站点/站点停用/脚本损坏）/ partial（历史可用但热门加载失败被隐藏） */
(function () {
  'use strict';

  function firstLine(msg) {
    const s = String(msg == null ? '' : msg).trim();
    const i = s.indexOf('\n');
    return (i >= 0 ? s.slice(0, i) : s).trim();
  }
  function isInvalidMsg(msg) {
    return /脚本不存在|脚本为空|缺少\s*parse|语法错误/.test(String(msg || ''));
  }
  /* B 的错误对象 {ok:false,error,code,trace?}：只取一句给用户看的话，不上屏堆栈 */
  const ERR_CODE = {
    timeout: '网络请求超时，请稍后重试',
    offline: '网络不可用',
    connect: '无法连接服务器',
    cancel: '请求已取消',
    dns: '域名解析失败，请检查网络或 DNS 设置',
    tls: '证书校验失败，无法安全连接该站点',
    http: '服务器返回错误',
    parse: '页面解析失败，站点结构可能已变动',
    script: '脚本执行失败',
    py: 'Python 执行失败',
    invalid: '站点脚本已失效',
    storage: '本地存储不可用'
  };
  function errReason(res) {
    const r = res || {};
    let msg = r.error != null ? r.error : r.err;
    if (msg && typeof msg === 'object') msg = msg.message || '';
    msg = firstLine(msg).replace(/^Error:\s*/i, '');
    const code = String(r.code || '').toLowerCase();
    let mapped = '';
    if (code) {
      if (ERR_CODE[code]) mapped = ERR_CODE[code];
      else for (const k in ERR_CODE) if (code.indexOf(k) === 0) { mapped = ERR_CODE[k]; break }
    }
    if (!msg) msg = mapped || '未知错误';
    else if (mapped && !/[\u4e00-\u9fa5]/.test(msg)) msg = mapped;
    return msg.length > 120 ? msg.slice(0, 120) + '…' : msg;
  }
  /* DB 没有「删单条历史」接口：用公开 API 重建（保持原有顺序：最旧先 pushSearch） */
  function removeHist(kw) {
    const keep = DB.searchHist().filter(function (x) { return x !== kw; });
    DB.clearSearch();
    for (let i = keep.length - 1; i >= 0; i--) DB.pushSearch(keep[i]);
  }

  App.pages['search'] = function (root, params, st) {
    params = params || {};
    const siteId = params.site || App.siteId;          // 站点显式，不依赖隐式「当前站点」
    const inst = { key: st ? st.key : 0, root: root, dead: false };
    if (st) st.cleanup = function () { inst.dead = true; };

    root.innerHTML = '';

    /* ---------- 顶部：搜索框 + 搜索按钮 + 取消 ---------- */
    const top = Kit.el('div', 'p3-top');
    const field = Kit.el('div', 'p3-field');
    const input = Kit.input({ type: 'search', placeholder: '搜索内容 / 演员' });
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
      if (e.key === 'Enter') { e.preventDefault(); submit(input.value); }
    });
    setTimeout(function () { try { input.focus(); } catch (e) { } }, 80);

    const body = Kit.el('div', 'p3-body');
    ['p3hint', 'p3hist', 'p3hot', 'p3empty'].forEach(function (id) {
      const d = Kit.el('div');
      d.id = id;
      body.appendChild(d);
    });
    root.appendChild(body);

    const rec = siteId ? DB.site(siteId) : null;
    /* 没有任何站点：只保留可返回的搜索栏，主体 invalid（去脚本管理由 UI.state 绑定） */
    if (!siteId) {
      body.innerHTML = '';
      UI.state(body, 'invalid', { msg: '还没有可用站点，先去脚本管理添加' });
      return;
    }
    if (rec && rec.enabled === false) {
      body.innerHTML = '';
      UI.state(body, 'invalid', { msg: '该站点已停用' });
      return;
    }

    let cats = [];            // 热门标签（来自站点首页 cats）
    let hotState = 'loading'; // loading | ready | hidden | invalid
    let hotErr = '';

    function alive() {
      if (inst.dead || !root.isConnected) return false;
      const stack = App.stacks[App.tab];
      const top = stack && stack.length ? stack[stack.length - 1] : null;
      return !!top && top.key === inst.key;
    }

    /* ---------- 提交：统一交给 P-01 ---------- */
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
      App.replace('list', {
        site: siteId,
        url: url,
        title: '搜索：' + kw,
        emptyText: '没有找到相关内容'
      });
    }

    /* ---------- 离线提示（有历史时保留历史，只在顶部提示） ---------- */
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

    /* ---------- 搜索历史（单条删除 + 清空二次确认） ---------- */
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

    /* ---------- 热门标签（Engine.homeUrl → cats；失败隐藏 = partial） ---------- */
    function renderHot() {
      const box = $('#p3hot', body);
      if (!box) return;
      if (hotState === 'loading') {
        box.innerHTML = '<div class="sec"><div class="sec-h"><h3>热门</h3></div><div class="p3-chips">' +
          '<div class="sk p3-chip-sk"></div>'.repeat(4) + '</div></div>';
      } else if (hotState === 'ready' && cats.length) {
        box.innerHTML = '<div class="sec"><div class="sec-h"><h3>热门</h3></div><div class="p3-chips">' +
          cats.map(function (c, i) {
            return '<b class="p3-chip" data-i="' + i + '">' + esc(c.title) + '</b>';
          }).join('') + '</div></div>';
        $$('.p3-chip', box).forEach(function (el) {
          const c = cats[+el.dataset.i];
          el.onclick = function () {
            if (c.url) {
              App.go('list', { site: siteId, url: c.url, title: c.title || '', emptyText: '没有找到相关内容' });
            } else {
              input.value = c.title || '';
              submit(c.title);
            }
          };
        });
      } else if (hotState === 'invalid') {
        box.innerHTML = '';
        UI.state(box, 'invalid', { msg: hotErr || '该站点脚本已失效' });
      } else {
        box.innerHTML = '';
      }
    }

    /* ---------- 空态 / 离线态（整页唯一主体为空时） ---------- */
    function updateEmpty() {
      const box = $('#p3empty', body);
      if (!box) return;
      const hist = DB.searchHist();
      if (hotState === 'loading' || cats.length || hotState === 'invalid' || hist.length) {
        box.innerHTML = '';
        return;
      }
      if (navigator.onLine === false) UI.state(box, 'offline');
      else UI.state(box, 'empty', { msg: '输入关键词开始搜索', noBtn: true });
    }

    function renderAll() {
      /* 本页数据都在本地（历史），只有热门是远程；这里兜底极端的渲染/存储异常 → error 态 */
      try {
        renderHint();
        renderHist();
        renderHot();
        updateEmpty();
      } catch (e) {
        /* 只展示简短原因；堆栈只进日志（之前会把整段 JS 堆栈铺在页面上） */
        try {
          Log.err('搜索页渲染失败：' + ((e && e.message) || e) + (e && e.stack ? ' | ' + String(e.stack).replace(/\s+/g, ' ').slice(0, 300) : ''));
        } catch (x) { }
        body.innerHTML = '';
        UI.state(body, 'error', {
          msg: '搜索页渲染失败：' + String(firstLine(e && e.message) || '未知错误').slice(0, 80),
          retry: function () { App.refresh(); }
        });
      }
    }

    /* ---------- 拉热门 ---------- */
    async function loadHot() {
      if (navigator.onLine === false) {
        hotState = 'hidden';
        renderAll();
        return;
      }
      const home = Engine.homeUrl(siteId) || ((DB.site(siteId) || {}).site || '');
      if (!home) {
        hotState = 'hidden';
        renderAll();
        return;
      }
      let res;
      try {
        res = await Engine.run(siteId, home, { intent: 'list' });
      } catch (e) {
        res = { ok: false, error: e && e.message ? e.message : String(e) };
      }
      if (!alive()) return;

      if (res && res.ok && res.data && Array.isArray(res.data.cats)) {
        cats = res.data.cats.filter(function (c) { return c && c.title; }).slice(0, 20);
        hotState = cats.length ? 'ready' : 'hidden';
      } else {
        const msg = (res && res.error) || '';
        const code = String((res && res.code) || '').toLowerCase();
        if (res && res.ok) hotState = 'hidden';          // 结构不对：静默隐藏（partial）
        else if (isInvalidMsg(msg) || code === 'invalid') { hotErr = errReason(res); hotState = 'invalid'; }
        else hotState = 'hidden';                        // 网络/解析失败：隐藏热门块，不整页报错
      }
      renderAll();
    }

    renderAll();
    loadHot();                                           // 不 return Promise：避免页面被 replace 后 core 再改滚动
  };

  App.pages['search']._util = {
    removeHist: removeHist,
    isInvalidMsg: isInvalidMsg,
    errReason: errReason
  };
})();
