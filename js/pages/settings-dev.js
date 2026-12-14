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

    /* ---------------- engine-v2：统一运行时（Node / Python / legacy） ---------------- */
    body.appendChild(Kit.section('运行时（engine-v2）'));
    var runtimeRows = Kit.el('div', 'rows');
    var rtNodeRow = Kit.row({
      title: 'Node 运行时',
      desc: '真 Node 18.20.4 · 独立线程 · 127.0.0.1 JSON-Lines',
      right: '详情',
      arrow: true,
      onClick: function () { openRuntimeSheet('node'); }
    });
    var rtPyRow = Kit.row({
      title: 'Python 运行时',
      desc: 'CPython · 统一协议适配 · 多级包保持',
      right: '详情',
      arrow: true,
      onClick: function () { openRuntimeSheet('python'); }
    });
    runtimeRows.appendChild(rtNodeRow);
    runtimeRows.appendChild(rtPyRow);
    runtimeRows.appendChild(Kit.row({
      title: '运行时自检',
      desc: '协议 / 宿主能力注入 / DOM / 超时与沙箱（不依赖站点）',
      right: '运行',
      onClick: function () { runRuntimeSelftest(); }
    }));
    runtimeRows.appendChild(Kit.row({
      title: 'Node 重启（需重启 App）',
      desc: 'node::Start 进程内只能调用一次；已启动过时不再进程内重启，点按后提供「重启 App」',
      right: '重启 App',
      onClick: function () {
        var s = Runtime.status(true);
        if (s.node && !s.node.native) { UI.toast('本包未带 Node'); return; }
        var r = Runtime.restart('node');
        if (r && r.ok) {
          UI.toast(r.message || 'Node 首次启动中…');
          setTimeout(refreshRuntimeRows, 800);
          setTimeout(refreshRuntimeRows, 2200);
          return;
        }
        if (r && r.code === 'restart-requires-app-restart') {
          UI.sheet('<div class="sheet-hd">重启 Node 需重启 App</div>' +
            '<div class="st-note">node::Start 在同一进程内只能安全调用一次；二次调用会在 node::InitializeOncePerProcess 崩溃（真机已复现 App 闪退）。点下面的按钮会重启 App（约 1 秒后自动重新打开），Node 随之全新启动。</div>' +
            '<div class="d1-pad"><button class="btn pri block" data-rt-restart-app>立即重启 App</button></div>', {
            onOpen: function (pb) {
              var b = pb.querySelector('[data-rt-restart-app]');
              if (b) b.onclick = function () {
                UI.closeSheet();
                if (!Runtime.restartApp()) UI.toast('重启 App 失败：请从最近任务划掉后重新打开');
              };
            }
          });
          return;
        }
        UI.toast((r && (r.message || (r.error && r.error.message))) || '重启失败');
      }
    }));
    runtimeRows.appendChild(Kit.row({
      title: '请求超时（看门狗）',
      desc: '单个 Node 请求超过该时间判定失败并关闭连接；Node 不自动重启（需重启 App）',
      right: '修改',
      arrow: true,
      onClick: openTimeoutPicker
    }));
    runtimeRows.appendChild(Kit.row({
      title: '复制诊断 JSON',
      desc: '状态 / 最近日志 / 设备信息（可直接贴给开发者）',
      right: '复制',
      onClick: function () {
        try { UI.copyText(Runtime.diagnostics(), '已复制运行时诊断'); } catch (e) { UI.toast('复制失败'); }
      }
    }));
    runtimeRows.appendChild(Kit.switchRow({
      title: '兼容模式（旧 JS 引擎）',
      desc: '默认开：站点行为与 0.7.1 完全一致。关闭后未显式指定 runtime 的 JS 站点默认走 Node；站点仍可单独设为 node/python。',
      on: Runtime.legacyEnabled(),
      onChange: function (on) {
        Runtime.setLegacy(!!on);
        UI.toast(on ? '已开启兼容模式（与 0.7.1 一致）' : '已关闭兼容模式：默认运行时切到 Node');
        return true;
      }
    }));
    body.appendChild(runtimeRows);
    var rtNote = Kit.el('div', 'st-note', { text: '' });
    body.appendChild(rtNote);

    function refreshRuntimeRows() {
      var s = Runtime.status(true);
      var n = s.node || {};
      var p = s.python || {};
      var nd = rtNodeRow.querySelector('.ds');
      if (nd) {
        nd.textContent = (!n.native)
          ? ((n.pageSize === 16384 || n.pageSupported === false)
            ? '本设备 16KB 页，Node 暂不支持，已用兼容模式'
            : '本包未带 Node（lean 包）；纯 JS 站点会回退兼容模式，需要 Node 请装全量包')
          : 'node ' + (n.node || '-') + ' · ' + (n.abi || '-') + ' · ' + (n.ok ? ('就绪 ' + (n.startMs || 0) + 'ms') : (n.state || '未启动')) +
            ' · RSS ' + Math.round((n.rssKb || 0) / 1024) + 'MB · 崩溃 ' + (n.crashTotal || 0) + ' 次' +
            (s.degraded ? ' · 已降级' : '') +
            (n.startedEver ? ' · 重启需重启 App' : '');
      }
      var pd = rtPyRow.querySelector('.ds');
      if (pd) {
        pd.textContent = p.ok
          ? ((p.version || 'CPython').split(' ')[0] + ' · ' + (p.abi || '') + ' · 就绪')
          : (p.linked ? ('未启动 / ' + (p.error || '')) : '本包未内置 Python');
      }
      rtNote.textContent = s.degraded
        ? 'Node 连续崩溃 3 次，已临时降级为兼容模式；Node 进程内不能重启，请重启 App 恢复。'
        : (n.pageSize === 16384 || n.pageSupported === false)
          ? '本设备 16KB 页：libnode.so 暂不支持，已自动使用兼容模式（站点照常可用）。'
          : (n.startedEver && n.canRestartInProcess === false)
            ? 'Node 已启动过：node::Start 进程内只能调用一次，重启 Node 必须重启 App（开发选项里可一键重启）。'
            : '默认兼容模式（与 0.7.1 一致）；站点设 runtime=node 时用 Node 执行，失败会自动回退并提示。';
      try { if (Native && Native.runtimeConfig) Native.runtimeConfig(JSON.stringify({ jobTimeoutMs: Number((DB.cfg().runtime || {}).jobTimeoutMs) || 60000 })); } catch (e) { }
    }

    function openTimeoutPicker() {
      var cur = Number((DB.cfg().runtime || {}).jobTimeoutMs) || 60000;
      UI.picker({
        title: 'Node 请求超时',
        value: String(cur),
        options: [
          { value: '15000', label: '15 秒' }, { value: '30000', label: '30 秒' },
          { value: '60000', label: '60 秒（默认）' }, { value: '120000', label: '2 分钟' },
          { value: '300000', label: '5 分钟' }
        ],
        onPick: function (v) {
          if (v == null) return;
          var ms = Runtime.setJobTimeout(Number(v));
          DB.setCfg({ runtime: { jobTimeoutMs: ms } });
          UI.toast('已设置为 ' + Math.round(ms / 1000) + ' 秒');
          refreshRuntimeRows();
        }
      });
    }

    function openRuntimeSheet(kind) {
      var s = Runtime.status(true);
      var n = s.node || {};
      var p = s.python || {};
      var rows = [];
      if (kind === 'node') {
        rows = [
          ['状态', n.native ? (n.ok ? '就绪' : (n.state || '未启动')) : '本包未带 Node'],
          ['版本', n.node || '—'],
          ['ABI', n.abi || '—'],
          ['启动耗时', (n.startMs || 0) + ' ms'],
          ['进程 RSS', Math.round((n.rssKb || 0) / 1024) + ' MB（进程级）'],
          ['Java 堆', Math.round((n.heapKb || 0) / 1024) + ' MB'],
          ['崩溃次数', String(n.crashTotal || 0) + (n.lastCrash ? '（最近：' + n.lastCrash + '）' : '')],
          ['连续崩溃', String(s.crashStreak || 0) + ' / 3' + (s.degraded ? '（已降级）' : '')],
          ['已启动过', n.startedEver ? '是（node::Start 已调用 ' + (n.startCalls || 1) + ' 次）' : '否'],
          ['进程内重启', n.canRestartInProcess ? '支持' : '不支持（重启 App 生效）'],
          ['端口 / PID', (n.port || '—') + ' / ' + (n.pid || '—')],
          ['页大小', String(n.pageSize || s.pageSize || 4096) + ' B' + (((n.pageSize || s.pageSize) === 16384) ? '（16KB 页：Node 不加载，已用兼容模式）' : '')],
          ['16KB 页支持', (n.pageSupported === false) ? '否（自动兼容模式）' : '是'],
          ['资产目录', n.dir || '—'],
        ];
        if (n.error) rows.push(['错误', n.error]);
      } else {
        rows = [
          ['状态', p.linked ? (p.ok ? '就绪' : '未启动') : '本包未内置 Python'],
          ['版本', p.version || '—'],
          ['ABI', p.abi || '—'],
          ['用户脚本目录', p.userDir || '—'],
          ['协议', 'runtime_server.py（engine.py 路径/import 不变）'],
        ];
        if (p.error) rows.push(['错误', p.error]);
      }
      var html = '<div class="sheet-hd">' + (kind === 'node' ? 'Node 运行时' : 'Python 运行时') + '</div>' +
        '<div class="rows">' + rows.map(function (r) {
          return '<div class="row"><div class="t"><div class="nm">' + esc(r[0]) + '</div>' +
            '<div class="ds">' + esc(String(r[1])) + '</div></div></div>';
        }).join('') + '</div>' +
        '<div class="d1-pad"><button class="btn pri block" data-rt-selftest>运行自检</button>' +
        '<button class="btn ghost block" data-rt-copy>复制诊断 JSON</button></div>';
      UI.sheet(html, {
        onOpen: function (pb) {
          var b1 = pb.querySelector('[data-rt-selftest]');
          if (b1) b1.onclick = function () { UI.closeSheet(); runRuntimeSelftest(); };
          var b2 = pb.querySelector('[data-rt-copy]');
          if (b2) b2.onclick = function () { UI.copyText(Runtime.diagnostics(), '已复制运行时诊断'); };
        }
      });
    }

    function runRuntimeSelftest() {
      var out = Kit.el('div', 'st-note', { text: '自检中…（首次会先启动运行时）' });
      UI.sheet('<div class="sheet-hd">运行时自检</div>' + out.outerHTML, {
        onOpen: function (pb) {
          var box = pb.querySelector('.st-note') || out;
          var pending = [];
          var nodeTest = (Runtime.status().node && Runtime.status().node.native) ? Runtime.selftest('node') : Promise.resolve(null);
          var pyTest = (Runtime.status().python && Runtime.status().python.linked) ? Runtime.selftest('python') : Promise.resolve(null);
          pending.push(nodeTest, pyTest);
          Promise.all(pending).then(function (arr) {
            var node = arr[0], py = arr[1];
            var html = '';
            if (node) html += selftestBlock('Node', node);
            if (py) html += selftestBlock('Python', py);
            if (!html) html = '<div class="st-note">两者都不可用：本包既没带 Node，也没内置 Python。</div>';
            box.innerHTML = html;
            box.querySelectorAll('code').forEach(function (c) { c.onclick = function () { UI.copyText(c.textContent, '已复制'); }; });
            var fail = (node && !node.ok) || (py && !py.ok);
            UI.toast(fail ? '自检有失败项，详见结果' : '自检通过');
          });
          function selftestBlock(name, r) {
            if (!r || !r.ok) {
              var msg = (r && r.error && (r.error.message || r.error)) || '无响应';
              return '<div class="d1-warn">' + esc(name) + ' 自检失败：' + esc(String(msg)) + '</div>';
            }
            var checks = (r.view && r.view.checks) || [];
            var pass = 0;
            checks.forEach(function (x) { if (x.ok) pass++; });
            var lines = checks.map(function (x) {
              return '<div class="row"><div class="t"><div class="nm">' + (x.ok ? '✓ ' : '✗ ') + esc(x.name) + '</div>' +
                '<div class="ds">' + esc(String(x.value || '')) + '</div></div></div>';
            }).join('');
            return '<div class="st-grp">' + esc(name) + ' · ' + pass + '/' + checks.length + ' 通过</div>' +
              '<div class="rows">' + lines + '</div>';
          }
        }
      });
    }

    refreshRuntimeRows();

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
