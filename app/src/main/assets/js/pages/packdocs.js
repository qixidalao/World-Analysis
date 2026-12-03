(function () {
  'use strict';
  App.pages['packdocs'] = function (root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '文档中心' }));
    var tabs = document.createElement('div');
    tabs.className = 'doc-tools';
    tabs.innerHTML = '<button class="btn ghost" data-doc="QUICKSTART">快速入门</button>' +
      '<button class="btn ghost" data-doc="GETTING_STARTED">零基础</button>' +
      '<button class="btn ghost" data-doc="USER_GUIDE">用户手册</button>' +
      '<button class="btn ghost" data-doc="EXAMPLES">示例</button>' +
      '<button class="btn ghost" data-doc="MCP_QUICKSTART">MCP 接入</button>' +
      '<button class="btn ghost" data-doc="ADVANCED">高级用法</button>' +
      '<button class="btn ghost" data-doc="PLUGINS">扩展包</button>' +
      '<button class="btn ghost" data-doc="SCRIPT_API">脚本 API</button>' +
      '<button class="btn ghost" data-doc="BUILD">构建</button>' +
      '<button class="btn ghost" data-doc="EDITOR">编辑器</button>' +
      '<button class="btn ghost" data-doc="CUSTOMIZE">界面自定义</button>' +
      '<button class="btn ghost" data-doc="MODULES">模块</button>' +
      '<button class="btn ghost" data-doc="TERMINAL">终端</button>' +
      '<button class="btn ghost" data-doc="FAQ">FAQ</button>';
    root.appendChild(tabs);
    var body = document.createElement('div');
    body.className = 'doc-body';
    root.appendChild(body);

    var alive = true;
    var seq = 0;          /* 只接受最后一次请求的回包，避免旧文档覆盖新标签 */
    var current = 'QUICKSTART';

    function md(txt) {
      var out = [], code = false;
      String(txt || '').split('\n').forEach(function (line) {
        if (/^```/.test(line)) { code = !code; out.push(code ? '<pre class="doc-code">' : '</pre>'); return; }
        if (code) { out.push(esc(line) + '\n'); return; }
        if (/^### /.test(line)) out.push('<h3>' + esc(line.slice(4)) + '</h3>');
        else if (/^## /.test(line)) out.push('<h2>' + esc(line.slice(3)) + '</h2>');
        else if (/^# /.test(line)) out.push('<h1>' + esc(line.slice(2)) + '</h1>');
        else if (/^[-*] /.test(line)) out.push('<div class="doc-li">• ' + esc(line.slice(2)) + '</div>');
        else if (/^\s*$/.test(line)) out.push('<div style="height:6px"></div>');
        else out.push('<p>' + esc(line) + '</p>');
      });
      return out.join('');
    }

    function withTimeout(p, ms) {
      return new Promise(function (resolve, reject) {
        var t = setTimeout(function () { reject(new Error('请求超时')) }, ms);
        p.then(function (v) { clearTimeout(t); resolve(v); },
          function (e) { clearTimeout(t); reject(e); });
      });
    }

    function fail(e) {
      if (!alive) return;
      body.innerHTML = '<div class="st-note">文档访问失败：' + esc((e && e.message) || e) + '<br>' +
        '请到 QQ 群 <b>452480715</b> 获取文档或反馈。</div>' +
        '<div class="btn-row"><button class="btn" data-copy-qq>复制群号</button>' +
        '<button class="btn ghost" data-retry-doc>重试</button></div>';
      var q = $('[data-copy-qq]', body);
      if (q) q.onclick = function () { try { navigator.clipboard.writeText('452480715') } catch (x) { } UI.toast('群号已复制'); };
      var rt = $('[data-retry-doc]', body);
      if (rt) rt.onclick = function () { load(current); };
    }

    function load(name) {
      if (!alive) return;
      current = name;
      var my = ++seq;
      body.innerHTML = '<div class="st-note">正在读取在线文档 ' + esc(name) + '…</div>';
      var url = 'https://raw.githubusercontent.com/qixidalao/World-Analysis/main/docs/' + name + '.md';
      withTimeout(fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }), 10000)
        .then(function (txt) {
          if (!alive || my !== seq) return;
          body.innerHTML = '<div class="doc-wrap">' + md(txt) + '</div>';
        }, function (e) {
          if (!alive || my !== seq) return;
          fail(e);
        });
    }

    $$('[data-doc]', tabs).forEach(function (b) {
      b.onclick = function () { load(b.dataset.doc); };
    });

    /* 离开页面后不再写已卸载 DOM；同时丢弃未完成请求的回包 */
    if (window.Kernel && typeof Kernel.cleanup === 'function') {
      try { Kernel.cleanup(function () { alive = false; }); }
      catch (e) { }
    }

    load('QUICKSTART');
  };

})();
