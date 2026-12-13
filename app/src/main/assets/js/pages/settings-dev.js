(function () {
  'use strict';

  App.pages['settings.dev'] = function (root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '开发者选项' }));
    var body = Kit.el('div');
    root.appendChild(body);

    var cfg = DB.cfg().dev || {};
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
    /* 0.7.0：Kotlin 缓存后端自检（设备上跑一遍写→读→过期→清空→gen→统计） */
    body.appendChild(Kit.row({
      title: '缓存后端自检（Kotlin/SQLite）',
      desc: '写 → 读 → 过期 → 清空 → gen 递增 → 统计 → 防回填；运行后显示完整 JSON',
      right: '运行',
      onClick: function () {
        var bridge = null;
        try {
          if (window.NativeCache && typeof NativeCache.cacheSelfTest === 'function') bridge = NativeCache;
          else if (window.Native && typeof Native.cacheSelfTest === 'function') bridge = Native;
        } catch (e) { }
        if (!bridge) return UI.toast('当前安装包没有 Kotlin 缓存桥');
        var raw = '';
        try { raw = String(bridge.cacheSelfTest() || ''); } catch (e) { raw = '{"ok":false,"error":"' + String((e && e.message) || e) + '"}'; }
        var o = {};
        try { o = JSON.parse(raw); } catch (e) { o = {}; }
        var rows = '';
        try {
          var checks = o.checks || {};
          Object.keys(checks).forEach(function (k) {
            rows += '<div class="st-row"><span>' + esc(k) + '</span><b>' + (checks[k] ? 'OK' : 'FAIL') + '</b></div>';
          });
        } catch (e) { }
        UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">缓存后端自检（Kotlin/SQLite）</div>' +
          '<div class="lib-note">' + (o.pass ? '<b>PASS</b>' : '<b>FAIL</b>') +
          ' · ' + (o.durationMs || 0) + ' ms · gen ' + (o.gen == null ? '?' : o.gen) +
          ' · DB ' + (o.dbBytes || 0) + ' B</div>' + rows +
          '<div class="st-note" style="white-space:pre-wrap;word-break:break-all;max-height:38vh;overflow:auto">' + esc(raw) + '</div>' +
          '<div class="d1-steprow"><button class="btn ghost" data-copy>复制 JSON</button>' +
          '<button class="btn ghost" data-close>关闭</button></div></div>', {
          onOpen: function (pb) {
            var cp = pb.querySelector('[data-copy]');
            if (cp) cp.onclick = function () { UI.copyText(raw, '自检结果已复制'); };
            var cl = pb.querySelector('[data-close]');
            if (cl) cl.onclick = function () { UI.closeSheet(); };
          }
        });
      }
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

    /* ---------------- engine-v2：Node 运行时（spike） ---------------- */
    body.appendChild(Kit.section('Node 运行时（engine-v2 spike）'));
    var nodeOut = Kit.el('div', 'st-note');
    var nodeCbSeq = '0';
    function nodeStatus() {
      try {
        if (!window.Native || typeof Native.nodeStatus !== 'function') {
          return { ok: false, state: 'no-bridge', error: '当前安装包没有 Node 桥' };
        }
        return JSON.parse(Native.nodeStatus() || '{}');
      } catch (e) {
        return { ok: false, state: 'error', error: String((e && e.message) || e) };
      }
    }
    function renderNode() {
      var st = nodeStatus();
      var stateText = st.ok ? '运行中' : (st.native ? '未启动' : '本包未带 Node');
      nodeOut.innerHTML = '<b>' + esc(stateText) + '</b><br>' +
        'state：' + esc(st.state || '-') + ' · node：' + esc(st.node || '-') + '<br>' +
        'abi：' + esc(st.abi || '-') + ' · pid：' + esc(String(st.pid || '-')) + ' · port：' + esc(String(st.port || '-')) + '<br>' +
        'assets：<code>' + esc(st.dir || '-') + '</code>' +
        (st.error ? '<br>错误：' + esc(st.error) : '');
      var code = nodeOut.querySelectorAll('code');
      for (var i = 0; i < code.length; i++) {
        code[i].onclick = function () { UI.copyText(this.textContent, '已复制路径'); };
      }
    }
    window.__nodeCb = function (cbId, json) {
      if (cbId !== nodeCbSeq) return;
      var r;
      try { r = JSON.parse(json); } catch (e) { r = { ok: false, error: String(e) }; }
      if (!r.ok) {
        var err = (r.error && (r.error.message || r.error)) || '未知错误';
        nodeOut.innerHTML = '<b>失败</b>：' + esc(String(err)) +
          (r.error && r.error.stack ? '<br><code>' + esc(String(r.error.stack).slice(0, 600)) + '</code>' : '');
        renderNode();
        return;
      }
      var d = r.data || {};
      var steps = d.steps || {};
      var nhp = steps.nhp || {};
      var dom = steps.linkedom || {};
      var site = (steps.site || {}).summary || {};
      nodeOut.innerHTML = '<b>解析成功</b> · node ' + esc((d.versions && d.versions.node) || '-') + ' · ' + esc(String(d.ms)) + 'ms<br>' +
        'node-html-parser：' + esc(String(nhp.count)) + ' 条（' + esc(String(nhp.ms)) + 'ms，HTML ' + esc(String(nhp.htmlBytes)) + 'B）<br>' +
        'linkedom：' + esc(String(dom.count)) + ' 条（' + esc(String(dom.ms)) + 'ms）<br>' +
        '站点脚本 parse()：' + esc(site.type || '-') + ' · ' + esc(String(site.items || 0)) + ' 条 · ' + esc(String(site.sections || 0)) + ' 分区' +
        (site.title ? '<br>标题：' + esc(site.title) : '');
      renderNode();
    };
    body.appendChild(Kit.row({
      title: 'Node 引擎状态',
      desc: '真 Node（nodejs-mobile 18.20.4）跑在独立线程；与宿主走 127.0.0.1 JSON-Lines 桥，不经过 WebView 的 JS 引擎',
      right: '刷新',
      onClick: function () { renderNode(); }
    }));
    body.appendChild(Kit.row({
      title: '预热 Node（后台启动）',
      desc: '解压 assets/node → filesDir，起 Node 线程并完成握手；首次约 1–3 秒',
      right: '启动',
      onClick: function () {
        if (!window.Native || typeof Native.nodeStart !== 'function') { UI.toast('当前安装包没有 Node 桥'); return; }
        try { Native.nodeStart(); } catch (e) { UI.toast('启动失败：' + e.message); return; }
        UI.toast('Node 正在启动…');
        setTimeout(renderNode, 600);
        setTimeout(renderNode, 2500);
      }
    }));
    body.appendChild(Kit.row({
      title: '用 Node 解析真实 HTML',
      desc: '读 App 私有目录里的 rou-home.html，node-html-parser + linkedom 各解析一次，再执行站点脚本 parse()；结果回传本页',
      right: '运行',
      onClick: function () {
        nodeCbSeq = 'nd' + Date.now().toString(36);
        nodeOut.innerHTML = '解析中…（首次会先启动 Node）';
        try {
          Native.nodeJob('demo', JSON.stringify({
            htmlPath: 'samples/rou-home.html',
            fallbackHtmlPath: 'samples/demo.html',
            scriptPath: 'sites/site.mjs',
            fallbackScriptPath: 'sites/demo.mjs',
            url: 'https://example.com/home',
            selector: 'main a[href^="/v/"]'
          }), nodeCbSeq);
        } catch (e) {
          nodeOut.innerHTML = '<b>桥调用失败</b>：' + esc(e.message);
        }
      }
    }));
    body.appendChild(nodeOut);
    renderNode();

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

  };
})();
