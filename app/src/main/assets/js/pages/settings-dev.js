(function () {
  'use strict';

  App.pages['settings.dev'] = function (root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '开发者选项' }));
    var body = Kit.el('div');
    root.appendChild(body);

    var cfg = DB.cfg().dev || {};
    body.appendChild(Kit.section('站点调试'));
    body.appendChild(Kit.switchRow({
      title: '站点日志与控制台入口',
      desc: '在文档页顶部显示当前站点的日志、控制台入口；默认关闭',
      on: cfg.siteTools === true,
      onChange: function (on) {
        DB.setCfg({ dev: Object.assign({}, DB.cfg().dev || {}, { siteTools: !!on }) });
        UI.toast(on ? '已开启站点调试入口' : '已关闭站点调试入口');
      }
    }));
    body.appendChild(Kit.switchRow({
      title: '默认悬浮置顶',
      desc: '入口固定在文档页右上角，不随正文滚动消失；解析脚本可单独覆盖',
      on: cfg.siteToolsFloat !== false,
      onChange: function (on) {
        DB.setCfg({ dev: Object.assign({}, DB.cfg().dev || {}, { siteToolsFloat: !!on }) });
        UI.toast(on ? '入口默认悬浮置顶' : '入口改为随正文滚动');
      }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '站点脚本可在 parse() 的 detail 里返回 devtools: true，或 devtools: { enabled: true, floating: false }。' +
        '不写 devtools 时完全跟随这里的开关；脚本显式开启时默认悬浮，floating:false 可改为随正文滚动。'
    }));

    body.appendChild(Kit.section('内置调试器（真断点）'));
    var cdpOn = false;
    try { cdpOn = !!(window.Native && Native.cdpEnabled && Native.cdpEnabled()); } catch (e) { }
    var cdpRow = Kit.row({
      title: '内置调试器（DevTools）',
      desc: 'App 内断点/单步/变量/调用栈：JS 走 CDP，Python 走 sys.settrace；默认关闭',
      right: cdpOn ? '已开启' : '关闭',
      arrow: true
    });
    cdpRow.onclick = function () {
      var on = false;
      try { on = !!(window.Native && Native.cdpEnabled && Native.cdpEnabled()); } catch (e) { }
      if (!on) {
        UI.sheet('<div class="sheet-hd">开启内置调试器？</div>' +
          '<div class="st-note"><b style="color:#FF7A5C">风险提示：</b>调试会话能读取/修改当前站点页面数据、localStorage、站点脚本与数据库内容；' +
          'Python 调试会显著变慢。默认关闭，只在需要时临时开启，用完请关闭。</div>' +
          '<div class="st-note">开启后：站点页右下角出现「调试」按钮；JS 站点用 CDP 真断点，Python 站点用 settrace 真断点。' +
          'FAB 只跟开关和页面类型有关；release 包首次开启后若提示「调试通道未就绪」，重启 App 一次再点即可（debug 构建立即可用）。</div>' +
          '<div class="btn-row"><button class="btn" data-dt-on>开启</button><button class="btn ghost" data-dt-cancel>取消</button></div>', {
          onOpen: function (pb) {
            var yes = pb.querySelector('[data-dt-on]'), no = pb.querySelector('[data-dt-cancel]');
            if (no) no.onclick = function () { UI.closeSheet(); };
            if (yes) yes.onclick = function () {
              try {
                var r = JSON.parse((Native.cdpSetEnabled && Native.cdpSetEnabled(true)) || '{}');
                if (!r.ok) { UI.toast('开启失败：' + (r.error || r.err || '')); return; }
                if (window.DevTools) DevTools.setEnabled(true, true);
                var vEl1 = cdpRow.querySelector('.v');
                if (vEl1) vEl1.textContent = '已开启';
                UI.closeSheet();
                /* release 首次开启：WebView 调试 socket 可能要重启 App 才建立（debug 恒开、立即可用）。
                   探活失败就明确提示重启；探活成功则直接可用。 */
                var ready = false;
                try { ready = !!(window.DevTools && DevTools.channelReady && DevTools.channelReady().ready); } catch (e) { }
                if (r.debuggable === true || ready) UI.toast('已开启：站点页右下角出现「调试」');
                else UI.toast('已开启，重启 App 后生效（完全退出后重新打开）');
              } catch (e) { UI.toast('开启失败：' + (e.message || e)); }
            };
          }
        });
        return;
      }
      try {
        if (window.DevTools) DevTools.setEnabled(false, true);
        if (window.Native && Native.cdpSetEnabled) Native.cdpSetEnabled(false);
        var vEl2 = cdpRow.querySelector('.v');
        if (vEl2) vEl2.textContent = '关闭';
        UI.toast('内置调试器已关闭（socket / trace 已销毁）');
      } catch (e) { UI.toast('关闭失败：' + (e.message || e)); }
    };
    body.appendChild(cdpRow);
    body.appendChild(Kit.row({
      title: '打开调试面板',
      desc: '站点页右下角「调试」；脚本里 ctx.debugger({tab:"log"}) / SV.debugger() 也能直接打开。最小化后连接保持，命中断点会自动弹出',
      right: '打开',
      onClick: function () {
        if (window.DevTools && DevTools.enabled()) DevTools.open();
        else UI.toast('先开启内置调试器');
      }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '面板含「日志」tab：站点 JS console.log/warn/error 与 Python print 都在这里看（按 info/warn/err/py 分色，' +
        '可清空/复制/自动滚动）。旧 SV.console()/ctx.console()/UI.console() 保留为兼容别名，等价于打开日志 tab。'
    }));

    body.appendChild(Kit.section('MCP 服务（外部 AI 调用）'));
    var mcpCfg = cfg.mcp || {};
    var mcpPort = Number(mcpCfg.port) || 8765;
    var mcpToken = String(mcpCfg.token || '');
    var mcpEnd = Kit.el('div', 'st-note');
    function randomToken() {
      try {
        var a = new Uint8Array(16);
        crypto.getRandomValues(a);
        return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      } catch (e) {
        return String(Date.now()) + Math.random().toString(16).slice(2, 10);
      }
    }
    function saveMcp(patch) {
      var d = Object.assign({}, DB.cfg().dev || {});
      d.mcp = Object.assign({}, d.mcp || {}, patch);
      DB.setCfg({ dev: d });
      return d.mcp;
    }
    function mcpStatus() {
      try { return JSON.parse((window.Native && Native.mcpStatus) ? Native.mcpStatus() : '{}'); }
      catch (e) { return {}; }
    }
    function renderMcp() {
      var st = mcpStatus();
      var endpoint = st.endpoint || ('http://127.0.0.1:' + mcpPort + '/mcp');
      mcpEnd.innerHTML = '<b>' + (st.running ? '运行中' : '已停止') + '</b><br>' +
        'MCP 端点：<code>' + esc(endpoint) + '</code><br>' +
        '协议：Streamable HTTP / JSON-RPC 2.0<br>' +
        '数据工具：data_status / data_sites / data_parse / data_search / data_logs / data_page / data_favorites / data_history / data_modules / data_cache<br>' +
        '仿人类工具：ui_controls / ui_click / ui_tap / ui_type / ui_scroll / ui_back / ui_open / ui_tab / ui_state / ui_wait / ui_screenshot';
      mcpEnd.querySelectorAll('code').forEach(function (n) {
        n.onclick = function () { UI.copyText(n.textContent, '已复制端点'); };
      });
    }
    if (!mcpToken) mcpToken = randomToken();
    if (cfg.mcp == null || cfg.mcp.token !== mcpToken) saveMcp({ token: mcpToken, port: mcpPort });
    body.appendChild(Kit.switchRow({
      title: '启用 MCP 服务',
      desc: '在 App 内启动 HTTP MCP 服务，外部 AI 可通过令牌调用；默认关闭',
      on: mcpCfg.enabled === true,
      onChange: function (on) {
        if (!window.Native || typeof Native.mcpStart !== 'function') {
          UI.toast('当前安装包不支持 MCP 服务');
          return false;   /* 回弹：开关不能停在"已开启" */
        }
        saveMcp({ enabled: !!on, port: mcpPort, token: mcpToken });
        try {
          if (on) {
            var r = JSON.parse(Native.mcpStart(mcpPort, mcpCfg.lan === true, mcpToken) || '{}');
            if (!r.ok) {
              UI.toast('MCP 启动失败：' + (r.error || '未知错误'));
              saveMcp({ enabled: false });
              renderMcp();
              return false;   /* 启动失败 → 开关回弹 */
            }
            UI.toast('MCP 已启动');
          } else {
            Native.mcpStop();
            UI.toast('MCP 已停止');
          }
        } catch (e) {
          UI.toast('MCP 操作失败：' + e.message);
          saveMcp({ enabled: false });
          renderMcp();
          return false;
        }
        renderMcp();
      }
    }));
    body.appendChild(Kit.switchRow({
      title: '允许局域网访问',
      desc: '关闭时只监听 127.0.0.1（可 ADB forward）；开启后监听局域网网卡，仍必须带令牌',
      on: mcpCfg.lan === true,
      onChange: function (on) {
        saveMcp({ lan: !!on });
        /* 用实时状态判断是否在跑：mcpCfg 是本页渲染时的快照，
           刚在本页开启过 MCP 时它仍可能是旧的 false，导致「局域网」拨了不重启服务。 */
        var live = {};
        try { live = mcpStatus(); } catch (e) { }
        if (live.running === true) {
          try {
            Native.mcpStop();
            Native.mcpStart(mcpPort, !!on, mcpToken);
          } catch (e) { }
        }
        renderMcp();
        UI.toast(on ? '已允许局域网访问' : '仅本机监听');
      }
    }));
    body.appendChild(Kit.switchRow({
      title: '完全权限（危险）',
      desc: '额外开放 App 私有目录读写、脚本保存、配置写入、终端命令；仅在自己完全信任的 MCP 客户端上开启（开关存在原生侧，站点脚本改不了）',
      on: window.__mcpFull ? !!window.__mcpFull.get() : (mcpCfg.full === true),
      onChange: function (on) {
        if (on) {
          /* 返回 false = 先回弹，等用户在对话框里确认后再由 onOk 真正置位。
             否则用户点「取消」后开关仍显示开启，下次进来又会显示已开启。 */
          UI.dialog({
            title: '开启完全权限？',
            msg: 'MCP 客户端将能读写 App 文件、保存脚本和修改配置。只在你信任外部 AI 时开启。',
            onOk: function () {
              saveMcp({ full: true });
              try { if (window.__mcpFull) window.__mcpFull.set(true); } catch (e) { }
              UI.toast('已开启完全权限');
              try { App.refresh(); } catch (e) { }   /* 让开关显示真实状态 */
            }
          });
          return false;
        }
        saveMcp({ full: false });
        try { if (window.__mcpFull) window.__mcpFull.set(false); } catch (e) { }
        UI.toast('已关闭完全权限');
      }
    }));
    body.appendChild(Kit.row({
      title: '抓取诊断（页面结构）',
      desc: '用站点自己的 UA/Cookie 抓一次页面，判断是风控页、站点改版还是脚本选择器没命中',
      right: '开始',
      onClick: function () { App.go('fetchdiag'); }
    }));
    body.appendChild(Kit.row({
      title: '下载自检（HLS）',
      desc: '下载纯 TS 与 fMP4 各一个公开测试流，验证「合并产物可播」，并给出可复制报告',
      right: '开始',
      onClick: function () { App.go('dlTest'); }
    }));
    body.appendChild(Kit.row({
      title: '端口',
      desc: 'MCP HTTP 端口（默认 8765）',
      right: String(mcpPort)
    }));
    body.appendChild(Kit.row({
      title: '访问令牌',
      desc: mcpToken,
      right: '复制',
      onClick: function () { UI.copyText(mcpToken, '令牌已复制'); }
    }));
    body.appendChild(Kit.switchRow({
      title: '安全源（实验）',
      desc: '把前端从 file:// 换成 https://appassets.local，页面脚本再也读不到本机文件；开启时会自动把现有站点/配置搬过去（只补缺失项），可随时关掉回滚',
      on: (function () { try { return !!JSON.parse(Native.assetOriginGet() || '{}').assetOrigin; } catch (e) { return false; } })(),
      onChange: function (on) {
        if (!window.Native || typeof Native.assetOriginSet !== 'function') return false;
        UI.dialog({
          title: on ? '开启安全源？' : '关闭安全源？',
          msg: on
            ? '会把当前 file:// 里的站点/脚本/配置/收藏/历史复制到新的 https 源，然后重载页面。\n\n注意：换源后浏览器会把远程抓取当跨域请求，个别站点的 Cloudflare 兜底抓取可能失效（原生抓取不受影响）。随时可以关回来。'
            : '会切回 file:// 源并重载页面。安全源里的改动不会自动同步回来（数据都在，只是看不见）。',
          okText: on ? '开启并重载' : '关闭并重载',
          onOk: function () {
            try { Native.assetOriginSet(!!on); } catch (e) { UI.toast('切换失败：' + e.message); }
            UI.toast(on ? '正在迁移并重载…' : '正在切回…');
          }
        });
        return false;
      }
    }));
    body.appendChild(Kit.row({
      title: '重置令牌',
      desc: '旧客户端令牌会立即失效',
      right: '重置',
      onClick: function () {
        mcpToken = randomToken(); saveMcp({ token: mcpToken });
        var liveT = {}; try { liveT = mcpStatus(); } catch (e) { }
        if (liveT.running === true) { try { Native.mcpStop(); Native.mcpStart(mcpPort, mcpCfg.lan === true, mcpToken); } catch (e) { } }
        UI.toast('令牌已重置'); renderMcp();
      }
    }));
    body.appendChild(mcpEnd);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '外部 AI 配置：POST /mcp，Authorization: Bearer 令牌。MCP 工具在 App 的 WebView 内执行，' +
        '因此能读取当前站点、调用 parser、打开详情页；关闭开关立即停止监听。'
    }));
    renderMcp();

    body.appendChild(Kit.section('文档（远程）'));
    body.appendChild(Kit.row({
      title: '远程文档中心',
      desc: '组件库/协议/安全等文档不打包进 app，首次打开下载后永久缓存，可离线查看',
      right: '打开',
      arrow: true,
      onClick: function () {
        if (window.DocsRemote) DocsRemote.openList();
        else UI.toast('文档模块未就绪');
      }
    }));
    body.appendChild(Kit.switchRow({
      title: '文档自动跟随远程更新',
      desc: '开：检测到新版本就自动替换并提示；关：先弹「有更新」等你点。缓存不会过期，断网也能看。',
      on: (function () { try { return window.DocsRemote ? DocsRemote.autoFollow() : true; } catch (e) { return true; } })(),
      onChange: function (on) {
        try {
          DocsRemote.setAutoFollow(!!on);
          UI.toast(on ? '已开启：自动跟随远程更新' : '已改为：有新版本时提示我');
          return true;
        } catch (e) {
          return false;
        }
      }
    }));
    body.appendChild(Kit.row({
      title: '文档缓存',
      desc: (function () {
        try {
          var s = window.DocsRemote ? DocsRemote.stats() : { count: 0, bytes: 0 };
          return s.count + ' 份 · ' + (s.bytes / 1024).toFixed(1) + ' KB';
        } catch (e) { return '未知'; }
      })(),
      right: '清空',
      onClick: function () {
        UI.dialog({
          title: '清空文档缓存？',
          msg: '下次打开文档会重新下载。已缓存的远程文档会立即从本机删除。',
          okText: '清空',
          onOk: function () {
            try { DocsRemote.clear(); UI.toast('已清空'); App.refresh(); } catch (e) { UI.toast('清空失败'); }
          }
        });
      }
    }));

    body.appendChild(Kit.section('当前站点'));
    var site = App.siteId ? DB.site(App.siteId) : null;
    body.appendChild(Kit.row({
      title: site ? (site.name || site.id) : '没有活动站点',
      desc: '打开独立日志 / 解析控制台',
      right: '打开',
      arrow: !!site,
      onClick: site ? function () { App.go('site-console', { site: site.id }); } : null
    }));
  };
})();
