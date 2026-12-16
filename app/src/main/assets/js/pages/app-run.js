/* app-run.js — 应用运行时：源码在 App 内加载，不安装 APK。 */
(function () {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  }); }

  function appHtml(site) {
    var app = site.app || {};
    /* 1) 站点文件里的 HTML 入口：真正的 webapp 工程 */
    if (app.entry && site.files && typeof site.files[app.entry] === 'string') {
      return { html: site.files[app.entry], from: app.entry };
    }
    /* 2) 兼容已有脚本应用：当前契约读顶层 embed；
       保留旧详情的 embed 字段兼容 0.7.x 导入的旧脚本应用（历史兼容，不再宣传）。 */
    if (app.mode === 'embed' || app.source === 'site-script') {
      try {
        var mod = Engine.get(site.id);
        var data = mod && mod.parse(site.site || 'https://app.local/', '');
        if (data && data.embed && data.embed.html) {
          return { html: String(data.embed.html), from: 'site-script' };
        }
        if (data && data.detail && data.detail.embed && data.detail.embed.html) {
          return { html: String(data.detail.embed.html), from: 'site-script' };
        }
      } catch (e) { }
    }
    return null;
  }

  function bridgeScript() {
    return '<script>(function(){' +
      'function send(m,a){try{parent.postMessage({sv:1,method:m,args:a||[]},"*")}catch(e){}}' +
      'window.SV={toast:function(t){send("toast",[String(t)])},close:function(){send("close",[])},' +
      'haptic:function(){send("haptic",[])},' +
      'storage:{get:function(k){try{return localStorage.getItem("sv.app."+k)}catch(e){return null}},' +
      'set:function(k,v){try{localStorage.setItem("sv.app."+k,String(v))}catch(e){}}}};' +
      '})();<\/script>';
  }

  function injectBridge(html) {
    html = String(html || '');
    var b = bridgeScript();
    if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, function (m) { return m + b; });
    if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, function (m) { return m + b; });
    return b + html;
  }

  function renderApp(root, params) {
    root.innerHTML = '';
    var id = params && params.id;
    var site = id ? DB.site(id) : null;
    var bar = Kit.topbar({ title: (site && site.name) || '应用', back: true, right: [
      { i: '源码', act: 'src' }, { i: '导出', act: 'export' }, { i: '重载', act: 'reload' }
    ] });
    root.appendChild(bar);
    if (!site) {
      var b = document.createElement('div'); root.appendChild(b);
      UI.state(b, 'invalid', { msg: '应用不存在或已删除' });
      return;
    }
    var app = site.app || {};
    var found = appHtml(site);
    var body = document.createElement('div');
    body.className = 'app-run';
    root.appendChild(body);

    if (!found) {
      UI.state(body, 'invalid', { msg: '这个应用没有可运行的 HTML 入口。请在站点文件里加 app.html，或在脚本 detail 里返回 embed。' });
      return;
    }

    var perms = Array.isArray(app.permissions) ? app.permissions.filter(Boolean) : [];
    var consentKey = DB.NS + 'appconsent.' + id + '|' + perms.join(',');
    if (perms.length && localStorage.getItem(consentKey) !== '1') {
      var labels = { storage: '本地存储', network: '网络访问', files: '文件读取', terminal: '终端命令', python: 'Python 运行', notifications: '通知' };
      UI.sheet('<div class="sheet-hd">应用权限</div><div class="d1-note" style="padding:0 14px 10px">运行前确认这个应用需要的能力。拒绝后不会加载应用。</div>' +
        '<div class="rows">' + perms.map(function (p) {
          return '<div class="row"><div class="t"><div class="nm">' + esc(labels[p] || p) + '</div><div class="ds">' + esc(p) + '</div></div><div class="arw">✓</div></div>';
        }).join('') + '</div>' +
        '<div class="d1-steprow"><button class="btn ghost" data-perm-no>返回</button><button class="btn pri" data-perm-ok>允许并运行</button></div>', {
        onOpen: function (pb) {
          pb.querySelector('[data-perm-no]').onclick = function () { UI.closeSheet(); App.back(); };
          pb.querySelector('[data-perm-ok]').onclick = function () {
            try { localStorage.setItem(consentKey, '1'); } catch (e) { }
            UI.closeSheet();
            renderApp(root, params);
          };
        }
      });
      return;
    }

    var frame = document.createElement('iframe');
    frame.className = 'app-frame';
    /* 用户自写 webapp：trusted，保留脚本与 Native（与旧行为一致）。 */
    var appPolicy = window.SandboxHtml
      ? SandboxHtml.build(found.html, { trust: 'trusted' })
      : { html: found.html, sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock allow-popups' };
    frame.setAttribute('sandbox', appPolicy.sandbox);
    if (appPolicy.allow) frame.setAttribute('allow', appPolicy.allow);
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.srcdoc = injectBridge(appPolicy.html);
    body.appendChild(frame);

    var info = document.createElement('div');
    info.className = 'st-note app-runtime-note';
    info.textContent = '源界应用运行时 · ' + (app.type || 'webapp') + ' · ' + found.from + ' · 不经过 APK 安装';
    body.appendChild(info);

    function onMsg(e) {
      if (!e || e.source !== frame.contentWindow) return;
      var d = e.data || {};
      if (d.sv !== 1) return;
      var m = String(d.method || '');
      var a = Array.isArray(d.args) ? d.args : [];
      if (m === 'toast') UI.toast(String(a[0] || ''));
      else if (m === 'close') App.back();
      else if (m === 'haptic') { try { if (Native.haptic) Native.haptic(); } catch (x) { } }
      else if (m === 'storage.get') { /* localStorage 在应用 iframe 内 */ }
    }
    window.addEventListener('message', onMsg);

    var src = bar.querySelector('[data-act="src"]');
    if (src) src.onclick = function () { App.go('scriptEdit', { id: id }); };
    var reload = bar.querySelector('[data-act="reload"]');
    if (reload) reload.onclick = function () { renderApp(root, params); };
    var exp = bar.querySelector('[data-act="export"]');
    if (exp) exp.onclick = function () {
      try {
        if (!window.AppProjects) { UI.toast('工程导出未加载'); return; }
        UI.copyText(AppProjects.exportProject(id), '已复制源码工程');
      } catch (e) { UI.toast('导出失败：' + e.message); }
    };
  }

  App.pages['appRun'] = function (root, params) {
    try { renderApp(root, params); }
    catch (e) {
      root.innerHTML = '';
      UI.state(root, 'error', { msg: e.message, retry: function () { App.pages['appRun'](root, params); } });
    }
  };
  if (window.Kernel) Kernel.registerPage('appRun', App.pages['appRun']);
})();
