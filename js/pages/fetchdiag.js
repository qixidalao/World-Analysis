/* fetchdiag.js — 抓取诊断（站点脚本"解析不到卡片"时用）
   目的：区分三种失败，并把可复制的证据带回来：
     ① 被风控/验证页替换（Cloudflare / 安全验证 / 登录页）
     ② 站点改版（HTML 正常，但卡片选择器命中 0）
     ③ 请求本身失败（状态码/超时/编码）
   入口：设置 → 开发设置 → 抓取诊断。
   不参与正常浏览逻辑，出问题只影响这一页。 */
(function () {
  'use strict';

  /* 常见风控/验证页特征（小写比较） */
  var CHALLENGE = [
    ['cloudflare-challenge', 'cf-browser-verification'],
    ['cloudflare-just-a-moment', 'just a moment'],
    ['cloudflare-attention', 'attention required'],
    ['cf-ray', 'cf-ray'],
    ['recaptcha', 'recaptcha'],
    ['hcaptcha', 'hcaptcha'],
    ['turnstile', 'turnstile'],
    ['ddos-guard', 'ddos-guard'],
    ['安全验证', '安全验证'],
    ['人机验证', '人机验证'],
    ['访问验证', '访问验证'],
    ['请稍候', '请稍候'],
    ['滑动验证', '滑动验证'],
    ['robot check', 'are you a robot'],
    ['access denied', 'access denied'],
    ['403 forbidden', '403 forbidden']
  ];

  /* 卡片容器常见选择器：命中数能直接判断"结构变了"还是"根本没内容" */
  var CARD_SEL = [
    ['article', 'article'],
    ['li.item', 'li[class*="item"]'],
    ['div.item', 'div[class*="item"]'],
    ['div.card', 'div[class*="card"]'],
    ['div.post', 'div[class*="post"]'],
    ['div.video', 'div[class*="video"]'],
    ['a[href]', 'a[href]'],
    ['img', 'img'],
    ['figure', 'figure'],
    ['section', 'section']
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function analyse(html, meta) {
    var out = {
      status: meta.status,
      url: meta.url,
      bytes: meta.bytes != null ? meta.bytes : (html ? html.length : 0),
      ms: meta.ms,
      title: '',
      challenge: [],
      counts: [],
      textHead: '',
      hasNav: false,
      charset: meta.charset || ''
    };
    try {
      var doc = (typeof DOMParser !== 'undefined') ? new DOMParser().parseFromString(html || '', 'text/html') : null;
      if (doc) {
        var t = doc.querySelector('title');
        out.title = t ? String(t.textContent || '').trim().slice(0, 120) : '';
        CARD_SEL.forEach(function (pair) {
          var n = 0;
          try { n = doc.querySelectorAll(pair[1]).length; } catch (e) { n = -1; }
          out.counts.push([pair[0], n]);
        });
        try { out.hasNav = !!doc.querySelector('nav,header,[role="navigation"]'); } catch (e) { }
        var body = doc.body;
        if (body) {
          var txt = String(body.textContent || '').replace(/\s+/g, ' ').trim();
          out.textHead = txt.slice(0, 300);
        }
      }
    } catch (e) { out.parseErr = String(e && e.message || e); }
    var low = String(html || '').toLowerCase();
    CHALLENGE.forEach(function (pair) {
      if (low.indexOf(pair[1]) >= 0) out.challenge.push(pair[0]);
    });
    return out;
  }

  function verdict(a) {
    if (!a.status || a.status >= 400) return '请求失败：HTTP ' + a.status + '（不是脚本问题，先解决状态码/网络/防盗链）';
    if (a.challenge.length) return '疑似风控/验证页：命中 ' + a.challenge.join('、') + '。需要先在 App 内用网页调试完成验证，再重试。';
    var best = a.counts.reduce(function (m, x) { return x[1] > m[1] ? x : m; }, ['', 0]);
    if (best[1] === 0) return 'HTML 拿到了但没有任何卡片/链接结构：可能返回了空页或被拦截的中间页（看下方正文前 300 字）。';
    if (best[1] < 3) return '结构很稀疏（' + best[0] + '=' + best[1] + '）：站点可能改版，或返回的是详情/错误页而不是列表页。';
    return 'HTML 结构正常（' + best[0] + '=' + best[1] + '）：说明问题在脚本的选择器/正则没匹配上——把这份报告发我，我按结构改脚本。';
  }

  function report(a, site, url) {
    var L = [];
    L.push('源界 抓取诊断报告');
    L.push('时间：' + new Date().toLocaleString());
    L.push('App：' + (App.info && App.info.version));
    L.push('站点：' + (site ? (site.name + ' / ' + site.id) : '(未选)'));
    L.push('请求：GET ' + url);
    L.push('HTTP：' + a.status + '　字节：' + a.bytes + '　耗时：' + (a.ms == null ? '?' : a.ms + 'ms'));
    L.push('最终 URL：' + a.url);
    L.push('标题：' + (a.title || '(空)'));
    L.push('编码：' + (a.charset || '自动'));
    L.push('风控特征：' + (a.challenge.length ? a.challenge.join('、') : '无'));
    L.push('结构命中：' + a.counts.map(function (x) { return x[0] + '=' + x[1]; }).join('  '));
    L.push('有 nav/header：' + (a.hasNav ? '是' : '否'));
    L.push('');
    L.push('诊断结论：' + verdict(a));
    L.push('');
    L.push('正文前 300 字：');
    L.push(a.textHead || '(空)');
    if (a.parseErr) { L.push(''); L.push('DOM 解析异常：' + a.parseErr); }
    return L.join('\n');
  }

  function render(root) {
    root.innerHTML = '';
    var body = Kit.el('div', 'page-pad');
    root.appendChild(body);

    var sites = [];
    try { sites = DB.sites() || []; } catch (e) { }
    var curSite = App.siteId || (sites[0] && sites[0].id) || '';

    body.appendChild(Kit.el('div', 'st-grp', { text: '抓取诊断' }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '用站点自己的 UA / Cookie / 代理抓一次页面，判断"解析不到卡片"是被风控、还是站点改版、还是脚本选择器没匹配上。只读，不改任何数据。'
    }));

    /* 站点选择：应用内 picker，不再用原生 select */
    var siteSel = document.createElement('button');
    siteSel.type = 'button';
    siteSel.className = 'input';
    siteSel.setAttribute('aria-haspopup', 'listbox');
    siteSel.dataset.value = curSite;
    function siteLabel(id) {
      var hit = sites.filter(function (x) { return x.id === id; })[0];
      return (hit && (hit.name || hit.id)) || id || '选择站点';
    }
    function drawSiteSel() { siteSel.textContent = siteLabel(siteSel.dataset.value) + ' ▾'; }
    drawSiteSel();
    siteSel.onclick = function () {
      if (!sites.length) { UI.toast('还没有站点'); return; }
      UI.picker({
        title: '选择站点', value: siteSel.dataset.value, anchor: siteSel,
        options: sites.map(function (x) { return { value: x.id, label: (x.name || x.id), hint: x.id === curSite ? '当前站点' : x.id }; }),
        onPick: function (v) { siteSel.dataset.value = v; drawSiteSel(); }
      });
    };
    body.appendChild(Kit.el('div', 'st-grp', { text: '站点' }));
    var selWrap = Kit.el('div', 'd1-pad');
    selWrap.appendChild(siteSel);
    body.appendChild(selWrap);

    /* URL 输入 */
    body.appendChild(Kit.el('div', 'st-grp', { text: 'URL' }));
    var inp = document.createElement('input');
    inp.className = 'input';
    inp.type = 'url';
    inp.placeholder = '要抓取的列表页地址';
    var s0 = null;
    try { s0 = DB.site(siteSel.dataset.value); } catch (e) { }
    inp.value = (s0 && s0.site) || '';
    var inpWrap = Kit.el('div', 'd1-pad');
    inpWrap.appendChild(inp);
    body.appendChild(inpWrap);

    var run = Kit.button({
      label: '抓取并诊断',
      variant: 'primary',
      onClick: function () { go(); }
    });
    var runWrap = Kit.el('div', 'd1-pad');
    runWrap.appendChild(run);
    body.appendChild(runWrap);

    var logEl = Kit.el('div', 'st-note', { text: '' });
    body.appendChild(logEl);
    function say(t) { logEl.textContent = t; }

    var reportBox = Kit.el('div', 'dlt-report');
    reportBox.hidden = true;   /* 空报告不占位：Kit.el 会塞空文本节点，:empty 选择器不生效 */
    body.appendChild(reportBox);

    body.appendChild(Kit.el('div', 'st-note', {
      text: '说明：报告里只有状态码、字节数、标题、结构命中数和正文前 300 字，不含 Cookie。把报告整段复制发我即可定位。'
    }));

    async function go() {
      var url = String(inp.value || '').trim();
      if (!url) { UI.toast('先填 URL'); return; }
      var sid = siteSel.dataset.value;
      var site = null;
      try { site = DB.site(sid); } catch (e) { }
      run.disabled = true;
      say('正在抓取…');
      reportBox.textContent = '';
      reportBox.hidden = true;
      var t0 = Date.now();
      try {
        var opt = { site: sid, headers: Net.headersFor(sid), timeout: 20000 };
        var r = await Net.request('GET', url, opt);
        var html = String((r && (r.txt || r.text)) || '');
        var a = analyse(html, {
          status: (r && r.status) || 0,
          url: (r && r.url) || url,
          bytes: (r && r.bytes) || html.length,
          ms: Date.now() - t0,
          charset: (site && site.encoding) || ''
        });
        var text = report(a, site, url);
        var copy = Kit.button({
          label: '复制报告',
          variant: 'ghost',
          onClick: function () { UI.copyText(text, '报告已复制'); }
        });
        reportBox.hidden = false;
        reportBox.appendChild(copy);
        reportBox.appendChild(Kit.el('pre', 'dlt-pre', { text: text }));
        say('完成：HTTP ' + a.status + ' · ' + a.bytes + 'B');
        Log.ok('[抓取诊断] ' + url + ' → ' + a.status + ' ' + a.bytes + 'B 风控=' + (a.challenge.join(',') || '无'));
      } catch (e) {
        var msg = '抓取失败：' + ((e && e.message) || e);
        say(msg);
        reportBox.hidden = false;
        reportBox.appendChild(Kit.el('pre', 'dlt-pre', { text: msg + '\nURL: ' + url }));
        Log.err('[抓取诊断] ' + url + ' → ' + msg);
      } finally {
        run.disabled = false;
      }
    }

    /* 从列表页跳进来时自动填 URL 并直接跑一次 */
    var pre = (App.stacks[App.tab][App.stacks[App.tab].length - 1] || {}).params || {};
    if (pre.url) { inp.value = pre.url; go(); }
  }

  App.pages['fetchdiag'] = function (root) { render(root); };
})();
