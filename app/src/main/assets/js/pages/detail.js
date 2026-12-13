/* detail.js — P-02 详情（kind: video/audio/image/novel 分发）
   数据源：Engine.run(site, url) → {type:'detail', detail:{kind,title,pic,desc,play,episodes,tags,series}}
   失败：B 给 {ok:false, error, code, trace?}；页面只展示「简短原因 + 重试」，trace 只写日志。
   辅助函数用 dt* 前缀，避免和别的页面脚本里的同名全局函数互相覆盖。 */
const DT_ERR_CODE = {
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
function dtClipMsg(msg, n) {
  const s = String(msg == null ? '' : msg).trim();
  const max = n || 120;
  return s.length > max ? s.slice(0, max) + '…' : s;
}
/* 只取给用户看的一句话：首行 + 限长，绝不带 trace */
function dtErrReason(res) {
  const r = res || {};
  let msg = r.error != null ? r.error : r.err;
  if (msg && typeof msg === 'object') msg = msg.message || '';
  const s = String(msg == null ? '' : msg).trim();
  const i = s.indexOf('\n');
  msg = (i >= 0 ? s.slice(0, i) : s).trim().replace(/^Error:\s*/i, '');
  const code = String(r.code || '').toLowerCase();
  let mapped = '';
  if (code) {
    if (DT_ERR_CODE[code]) mapped = DT_ERR_CODE[code];
    else for (const k in DT_ERR_CODE) if (code.indexOf(k) === 0) { mapped = DT_ERR_CODE[k]; break }
  }
  if (!msg) msg = mapped || '未知错误';
  else if (mapped && !/[\u4e00-\u9fa5]/.test(msg)) msg = mapped;
  return dtClipMsg(msg) || '未知错误';
}
function dtLogErr(where, res) {
  try {
    const tr = res && res.trace ? String(res.trace).replace(/\s+/g, ' ').slice(0, 400) : '';
    Log.err(where + '：' + dtErrReason(res) + (tr ? ' | ' + tr : ''));
  } catch (e) { }
}

App.pages['detail'] = function (root, params) {
  const siteId = params.site || App.siteId;
  const url = params.url;
  root.innerHTML = '';
  const back = Kit.topbar({ title: '', solid: false });
  back.style.position = 'absolute'; back.style.left = '0'; back.style.right = '0';
  back.style.zIndex = '20';
  root.appendChild(back);
  /* 正常态顶栏是透明的、标题留空（大图上不需要标题）；
     但出错/缺地址时没有大图，顶栏不能空着，否则只剩一个返回箭头。 */
  function setTitle(t) {
    try { const tt = back.querySelector(".tt"); if (tt && !tt.textContent.trim() && t) tt.textContent = String(t).slice(0, 18); } catch (e) { }
  }
  function errTitle() {
    try {
      const tt = back.querySelector('.tt');
      if (tt && !tt.textContent.trim()) {
        const s0 = (DB.site && siteId) ? DB.site(siteId) : null;
        tt.textContent = (s0 && s0.name) || '详情';
      }
    } catch (e) { }
  }
  const body = document.createElement('div');
  body.innerHTML = UI.skeleton('rows');
  root.appendChild(body);

  if (!url) { body.innerHTML = ''; errTitle(); UI.state(body, 'error', { msg: '缺少详情地址' }); return }

  let killed = false;
  const st = App.stacks[App.tab][App.stacks[App.tab].length - 1];
  if (st) st.cleanup = () => { killed = true };

  function openPlayer(d, epIndex) {
    /* 取集：脚本给的字段名历史上两种都有（episodes / eps），都认。 */
    const eps = d.episodes || d.eps || [];
    const ep = epIndex || 0;
    const target = eps[ep] || null;
    /* 只有第 1 集才带 d.play。换集时如果还沿用 d.play，播放器就会播第 1 集的片子，
       选集点了「第 2 集」却放第 1 集（实测 rou 剧集）。其余集交给播放器按该集 URL 解析。 */
    const play = (!target || ep === 0) ? (d.play || '') : '';
    App.go('player', {
      site: siteId, url: target ? target.url : url, detailUrl: url, id: (d.id || idOfUrl(url) || url),
      ep: ep, play: play, title: d.title || '', series: d.series || '',
      episodes: eps, lines: d.lines || [], related: d.related || [], startPos: params.startPos || 0
    });
  }

  function idOfUrl(u) {
    const m = String(u || '').match(/\/(?:v|hls)\/([0-9a-zA-Z]{6,48})/);
    return m ? m[1] : '';
  }

  function render(d) {
    const eps = d.episodes || d.eps || [], related = d.related || [];
    /* 标签契约允许字符串数组（docs/SCRIPT_API 里就是 tags: ['标签']）。
       以前只认 {title,url}，字符串标签会渲染成空心「#」（实测 rou / bad.news）。 */
    const tags = (d.tags || []).map(function (t) {
      return (t && typeof t === 'object') ? t : { title: String(t == null ? '' : t) };
    }).filter(function (t) { return t && t.title; });
    /* 进度/历史的键必须和播放器写的一致：openPlayer 用的是 d.id || idOfUrl(url) || url，
       这里以前只取 idOfUrl(url) || url，脚本给了 d.id 时就永远读不到自己的进度。 */
    const pid = d.id || idOfUrl(url) || url;
    const prog = DB.lastProgress(siteId, pid);
    /* 看完的也要能「继续」就说不通了：接近片尾（<10s）不再提示续播。 */
    const resumable = !!(prog && prog.pos > 30 && DB.cfg().play.resume &&
      (!prog.dur || prog.pos < prog.dur - 10));
    /* 没有封面/封面加载失败时，顶栏留空会让人以为还是上一页 → 用标题补上 */
    if (!d.pic) setTitle(d.title);
    const meta = (d.desc || '').split('\n')[0].slice(0, 90);
    const showDesc = (d.desc || '').length > 110;

    /* 脚本预设 UI：detail.blocks 存在时按组件块渲染，不再套默认详情模板 */
    if (Array.isArray(d.blocks) && d.blocks.length) {
      body.innerHTML = '<div class="cb-wrap">' + UI.blocks(d.blocks) + '</div><div style="height:24px"></div>';
      UI.bindBlocks(body, {
        play: () => openPlayer(d, 0),
        open: (u) => App.go('detail', { url: u, site: siteId })
      });
      DB.pushHist({ site: siteId, id: pid, title: d.title, pic: d.pic, url: url });
      return;
    }

    body.innerHTML = `
      <div class="dt-hero${d.pic ? '' : ' noimg'}">
        ${d.pic ? `<img src="${esc(d.pic)}" alt="" onerror="this.parentNode.classList.add('noimg');this.style.display='none'">` : ''}
        <div class="dt-mask"></div>
      </div>
      <div class="dt-main">
        <h1 class="dt-title">${esc(d.title || '未命名')}</h1>
        ${meta ? `<div class="dt-meta">${esc(meta)}</div>` : ''}
        ${showDesc ? `<div class="dt-desc lines3" id="desc">${esc(d.desc)}</div><div class="dt-more" id="descMore">展开</div>` : ''}
        <button class="btn pri block dt-play" id="play" ${d.play || eps.length ? '' : 'disabled'}>
          ${d.play || eps.length ? '▶ 立即播放' : '暂无播放源'}
        </button>
        ${resumable ? `<div class="dt-resume" id="resume">上次看到 ${fmtTime(prog.pos)} · 继续播放</div>` : ''}
        <div class="dt-acts">
          <button class="btn ghost" id="fav">${DB.isFav(url) ? '♥ 已收藏' : '♡ 收藏'}</button>
          <button class="btn ghost" id="share">⤴ 分享</button>
        </div>
      </div>
      ${eps.length ? `<div class="sec"><div class="sec-h"><h3>选集</h3><s>共 ${eps.length} 集</s></div>
        <div class="eps">${eps.map((e, i) => `<b data-ep="${i}" class="${i === 0 ? 'on' : ''}">${esc(e.title || ('第' + (i + 1) + '集'))}</b>`).join('')}</div></div>` : ''}
      ${related.length ? `<div class="sec"><div class="sec-h"><h3>相关视频</h3><s>${related.length} 个</s></div>${UI.grid(related.slice(0, 6).map(x => Object.assign({ site: siteId }, x)))}</div>` : ''}
      ${tags.length ? `<div class="sec"><div class="sec-h"><h3>相关标签</h3></div>
        <div class="eps">${tags.slice(0, 16).map(t => `<b data-tag="${esc(t.url || '')}"># ${esc(t.title)}</b>`).join('')}</div></div>` : ''}
      <div style="height:24px"></div>`;

    const dm = $('#descMore', body);
    if (dm) dm.onclick = () => {
      const el = $('#desc', body);
      const open = el.classList.contains('lines3');
      el.classList.toggle('lines3', !open);
      dm.textContent = open ? '收起' : '展开';
    };
    $('#play', body).onclick = () => openPlayer(d, 0);
    const rs = $('#resume', body);
    if (rs) rs.onclick = () => {
      const ep = prog.ep || 0;
      App.go('player', {
        site: siteId, url: (eps[ep] && eps[ep].url) || url, detailUrl: url, id: (d.id || idOfUrl(url) || url),
        ep: ep, play: d.play, title: d.title, series: d.series, episodes: eps, related: d.related || [], startPos: prog.pos
      });
    };
    $('#fav', body).onclick = e => {
      const on = DB.toFav({ site: siteId, title: d.title, pic: d.pic, url: url });
      e.target.textContent = on ? '♥ 已收藏' : '♡ 收藏';
      UI.toast(on ? '已收藏' : '已取消收藏');
    };
    $('#share', body).onclick = () => {
      const txt = d.title + ' ' + url;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => UI.toast('已复制链接'), () => UI.toast('复制失败'));
      else UI.toast('复制失败：请长按地址手动复制');
    };
    $$('[data-tag]', body).forEach(el => el.onclick = () => {
      const u = el.dataset.tag;
      if (u) App.go('list', { site: siteId, url: u, title: el.textContent.replace(/^#\s*/, '') });
    });
    $$('[data-ep]', body).forEach(el => el.onclick = () => {
      $$('[data-ep]', body).forEach(x => x.classList.remove('on'));
      el.classList.add('on');
      openPlayer(d, +el.dataset.ep);
    });
    UI.bindCards(body);

    DB.pushHist({ site: siteId, id: pid, title: d.title, pic: d.pic, url: url });
  }

  async function load() {
    Log.info('详情请求 ' + url);
    let res;
    const cached = await App.cachePageGet(siteId, url);
    if (cached) res = { ok: true, data: cached, cached: true };
    else {
      const ep = App.cacheEpoch();
      try {
        res = await Engine.run(siteId, url, { intent: 'detail', timeout: 45000 });
        if (res && res.ok && res.data) App.cachePagePut(siteId, url, res.data, ep);
      } catch (e) {
        /* Engine.run 自己会兜错；万一它抛了（站点数据损坏等）也要落到错误态，
           否则详情页会永远停在骨架屏、没有重试入口。 */
        res = { ok: false, error: (e && e.message) || String(e || ''), trace: (e && e.stack) || '' };
      }
    }
    if (killed) return;
    if (!res) res = { ok: false, error: '未知错误' };
    if (!res.ok) {
      dtLogErr('详情失败 ' + url, res);
      if (navigator.onLine === false) { body.innerHTML = ''; return UI.state(body, 'offline'); }
      /* 只给简短原因 + 重试；trace 不再上屏 */
      errTitle();
    return UI.state(body, 'error', { msg: dtErrReason(res), retry: load });
    }
    const data = res.data || {};
    if (data.type === 'player') {
      /* 用 replace 而不是 go：go 会把播放器压在详情页上面，
         而详情页此时只画了骨架、渲染被这个 return 中断了，
         用户从播放器返回就会看到一个永远是骨架的详情页。 */
      return App.replace('player', { site: siteId, url: url, detailUrl: url, play: data.play, title: data.title || '' });
    }
    const d = data.detail || (data.type === 'detail' ? data.detail : data);
    if (!d) { body.innerHTML = ''; return UI.state(body, 'empty', { msg: '没有解析到内容' }); }
    Log.info('详情结果 ' + (d.title || '(无标题)') + ' play=' + (d.play ? 'yes' : 'no') + ' eps=' + ((d.episodes || []).length));

    /* 媒体类型分发（docs/09 §1） */
    const kind = d.kind || 'video';
    if (kind === 'doc' || kind === 'document') return App.replace('doc', { detail: d, site: siteId, url: url });
    if (kind === 'image' || kind === 'images') return App.replace('images', { detail: d, site: siteId });
    if (kind === 'audio') return App.replace('audio', { detail: d, site: siteId });
    if (kind === 'novel' || kind === 'book') return App.replace('book', { detail: d, site: siteId, url: url });

    var doRender = function () {
      try {
        render(d);
      } catch (e) {
        /* 数据形状异常时给错误态，不要停在骨架屏 */
        dtLogErr('详情渲染失败 ' + url, { error: (e && e.message) || String(e || ''), trace: (e && e.stack) || '' });
        body.innerHTML = '';
        errTitle();
      UI.state(body, 'error', { msg: '详情渲染失败：' + dtClipMsg((e && e.message) || '未知错误', 80), retry: load });
      }
    };
    /* 阶段调试：详情页同样在 render 前/后暂停；关闭时同步直渲染 */
    var DD = window.DevDebug;
    if (DD && typeof DD.active === 'function' && DD.active()) {
      DD.stage('render', { page: 'detail', title: d.title || '', kind: kind, fn: 'render' }).then(function () {
        doRender();
        try { return DD.stage('render-after', { page: 'detail', kind: kind, fn: 'render' }); } catch (e) { }
      }).catch(function () { doRender(); });
    } else {
      doRender();
    }
  }

  load();
};
