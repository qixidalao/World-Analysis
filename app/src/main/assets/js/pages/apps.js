/* apps.js — 应用库：站点即应用工程，加载源码，不安装 APK。 */
(function () {
  'use strict';
  function appTypeName(a) {
    var t = (a && a.type) || 'webapp';
    return ({ webapp: '网页应用', blocks: '块应用', parser: '解析应用', service: '服务' })[t] || t;
  }
  var STARTER_HTML = '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">' +
    '<style>html,body{margin:0;height:100%;background:#0b1118;color:#e8f1ff;font:15px -apple-system,"Microsoft YaHei",sans-serif}' +
    'body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;box-sizing:border-box}' +
    'h1{font-size:22px;margin:0;color:#ff6b4a}small{color:#7f8c9b}button{border:1px solid #33465a;background:#152232;color:#e8f1ff;border-radius:12px;padding:12px 18px;font-size:15px}' +
    '</style></head><body><h1>我的源界应用</h1><small>源码在应用工程里，直接运行</small>' +
    '<button id="n">点我</button><small id="c">0</small>' +
    '<script>var n=0;document.getElementById("n").onclick=function(){n++;document.getElementById("c").textContent=n+" 次"};<\/script>' +
    '</body></html>';

  function importDialog() {
    UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">导入源码工程</div>' +
      '<div class="d1-note">粘贴 sourceverse-app/1 工程 JSON。只导入源码工程，不安装 APK、不执行 native。</div>' +
      '<textarea class="input" data-imp rows="8" placeholder="{&quot;format&quot;:&quot;sourceverse-app/1&quot;,...}"></textarea>' +
      '<div class="d1-steprow"><button class="btn ghost" data-file>从文件选择</button><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>导入</button></div></div>', {
      onOpen: function (pb) {
        var ta = pb.querySelector('[data-imp]');
        pb.querySelector('[data-c]').onclick = function () { UI.closeSheet(); };
        pb.querySelector('[data-file]').onclick = function () {
          window.__docPicked = function (uri, req) {
            /* 原生 pickFile 回调固定 req=1002（交互审核 P0：这里等 1003 所以永远无回调） */
          if (req !== 1002 || !uri) return;
            try {
              var st = JSON.parse(Native.readTextUri(uri) || '{}');
              if (!st.ok) { UI.toast('读取失败：' + (st.err || '未知错误')); return; }
              ta.value = st.text || '';
              UI.toast('已读取，点击导入');
            } catch (e) { UI.toast('读取失败'); }
          };
          try { Native.pickFile(); } catch (e) { UI.toast('无法打开文件选择器'); }
        };
        pb.querySelector('[data-ok]').onclick = function () {
          try {
            var rec = AppProjects.importProject(ta.value);
            UI.closeSheet();
            UI.toast('已导入应用工程');
            App.go('appRun', { id: rec.id });
          } catch (e) { UI.toast('导入失败：' + e.message); }
        };
      }
    });
  }

  function createApp() {
    var id = 'app_' + Date.now().toString(36);
    var rec = {
      id: id, name: '我的应用', icon: '🧩', site: 'https://app.local',
      group: '应用', type: 'js', enabled: true, script: '',
      files: { 'app.html': STARTER_HTML }, entry: 'app.html',
      app: { type: 'webapp', mode: 'file', entry: 'app.html', permissions: [] }
    };
    try {
      DB.saveSite(rec);
      App.invalidateHome();
      UI.toast('已创建应用工程');
      App.go('appRun', { id: id });
    } catch (e) { UI.toast('创建失败：' + e.message); }
  }
  function renderApps(root) {
    root.innerHTML = '';
    var bar = Kit.topbar({ title: '应用', back: true });
    root.appendChild(bar);
    var body = document.createElement('div');
    body.className = 'st-body';
    root.appendChild(body);

    var list = App.apps();
    body.appendChild(Kit.el('div', 'st-note', {
      text: '这里是源界应用库。应用是站点工程，源码直接运行；不是 APK 安装包，不需要编译、签名或服务器。'
    }));

    if (!list.length) {
      UI.state(body, 'empty', { msg: '还没有应用：站点加上 app 元数据后，会出现在这里。' });
      var b = Kit.button({ label: '打开俄罗斯方块', variant: 'pri block', onClick: function () {
        if (DB.site('tetris_demo')) App.go('appRun', { id: 'tetris_demo' });
        else UI.toast('示例站点不存在');
      } });
      body.appendChild(b);
      return;
    }

    var wrap = Kit.el('div', 'rows');
    list.forEach(function (s) {
      var row = Kit.el('div', 'row tap');
      row.dataset.app = s.id;
      var ic = Kit.el('div', 'ic');
      ic.textContent = s.icon || '🧩';
      row.appendChild(ic);
      var t = Kit.el('div', 't');
      t.appendChild(Kit.el('div', 'nm', { text: s.name || s.id }));
      t.appendChild(Kit.el('div', 'ds', { text: appTypeName(s.app) + (s.app.entry ? ' · ' + s.app.entry : '') + ' · ' + (s.enabled === false ? '停用' : '可直接运行') }));
      row.appendChild(t);
      row.appendChild(Kit.el('div', 'arw', { text: '›' }));
      row.onclick = function () { App.go('appRun', { id: s.id }); };
      wrap.appendChild(row);
    });
    body.appendChild(wrap);
    var add = Kit.button({ label: '＋ 新建应用工程', variant: 'pri block', onClick: createApp });
    body.appendChild(add);
    var imp = Kit.button({ label: '导入源码工程', variant: 'ghost block', onClick: importDialog });
    body.appendChild(imp);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '分享应用时导出源码工程（manifest + 源码 + 资源），不是导出安装包。'
    }));
  }
  App.pages['apps'] = function (root) {
    try { renderApps(root); }
    catch (e) { root.innerHTML = ''; UI.state(root, 'error', { msg: e.message, retry: function () { App.go('apps'); } }); }
  };
  if (window.Kernel) Kernel.registerPage('apps', App.pages['apps']);
})();
