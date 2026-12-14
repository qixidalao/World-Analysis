/* tryit.js — 菜鸟教程「尝试一下」在线示例的本地沙箱预览。
 * 文档页遇到 /try/try.php?filename=… 时进入此页；抓取 textareaCode，
 * 放进 sandbox iframe 里运行，不把远端脚本注入 App 的 WebView 上下文。
 */
(function () {
  'use strict';

  function decode(s) {
    return String(s == null ? '' : s)
      .replace(/&#x([0-9a-f]+);/gi, function (_, n) { try { return String.fromCodePoint(parseInt(n, 16)) } catch (e) { return '' } })
      .replace(/&#(\d+);/g, function (_, n) { try { return String.fromCodePoint(+n) } catch (e) { return '' } })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&amp;/gi, '&');
  }

  function extractCode(html, selector) {
    const raw = String(html || '');
    const sel = String(selector || '').trim();
    if (typeof DOMParser !== 'undefined') {
      try {
        const doc = new DOMParser().parseFromString(raw, 'text/html');
        const node = sel ? doc.querySelector(sel) : doc.querySelector('textarea[data-code], textarea.code, textarea, pre code');
        if (node) {
          if (node.tagName === 'TEXTAREA') return node.value || node.textContent || '';
          return node.textContent || '';
        }
      } catch (e) { }
    }
    if (sel) {
      const escSel = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = raw.match(new RegExp('<[^>]+(?:id|class)=["\'][^"\']*' + escSel + '[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/', 'i'));
      if (m) return decode(m[1]);
    }
    const m = raw.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/i);
    return m ? decode(m[1]) : '';
  }

  App.pages['tryit'] = async function (root, params) {
    const siteId = (params && params.site) || App.siteId;
    const url = (params && params.url) || '';
    const selector = (params && params.selector) || '';
    const directCode = (params && params.code) || '';
    root.innerHTML = '';
    const bar = Kit.topbar({
      title: (params && params.title) || '尝试一下',
      right: [
        { i: '浏览器', act: 'open' },
        { i: '复制', act: 'copy' }
      ]
    });
    root.appendChild(bar);
    const body = Kit.el('div', 'tryit-page');
    root.appendChild(body);
    body.innerHTML = '<div class="doc-loading">正在加载示例…</div>';

    let code = directCode;
    const copy = bar.querySelector('[data-act=copy]');
    const open = bar.querySelector('[data-act=open]');
    if (open) open.onclick = function () {
      if (!url) return UI.toast('没有可打开的示例地址');
      try { if (window.Native && Native.openUrl) Native.openUrl(url); else window.open(url, '_blank'); } catch (e) { UI.toast('无法打开浏览器'); }
    };
    if (copy) copy.onclick = function () { UI.copyText(code, '已复制示例代码'); };

    try {
      let r = null;
      if (!code && url && !/^file:/i.test(url)) {
        r = await Net.request('GET', url, { site: siteId, headers: Net.headersFor(siteId) });
        if (r && (r.ok === false || (r.status && r.status >= 400))) throw new Error((r.err || r.error) || ('HTTP ' + r.status));
      }
      if (!code) code = r ? extractCode(r.txt || r.text || '', selector) : '';
      if (!code) throw new Error('示例页没有找到可运行代码');
      /* 外部教程代码：脚本仍运行（预览需要），但先删掉本页的 Native 桥，
         并加 meta CSP 收紧子 frame/object/base/form。 */
      const policy = window.SandboxHtml
        ? SandboxHtml.build(code, { trust: 'untrusted' })
        : { html: code, sandbox: 'allow-forms allow-modals allow-popups', allow: '' };
      body.innerHTML = '<div class="tryit-meta">沙箱预览 · 外部代码 · 已移除本页 Native 桥 · 不共享 App 登录态</div>' +
        '<iframe class="tryit-frame" referrerpolicy="no-referrer"></iframe>';
      const frame = body.querySelector('.tryit-frame');
      frame.setAttribute('sandbox', policy.sandbox);
      if (policy.allow) frame.setAttribute('allow', policy.allow);
      frame.srcdoc = policy.html;
    } catch (e) {
      try { Log.err('尝试一下加载失败 ' + url + '：' + (e.message || e), { site: siteId }); } catch (x) { }
      body.innerHTML = '<div class="doc-error"><b>示例加载失败</b><p>' + esc(String(e.message || e)) + '</p>' +
        '<button type="button" class="btn ghost" data-retry>重试</button></div>';
      const retry = body.querySelector('[data-retry]');
      if (retry) retry.onclick = function () { App.refresh(); };
    }
  };
})();
