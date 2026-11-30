(function () {
  var K = window.SettingsKit || {};


  function renderSettingsNet(root) {
    var c = DB.cfg();
    var n = c.net;
    var native = !!(window.Native && typeof window.Native.req === 'function');
    var curDoh = n.doh || K.DOH_PRESETS[0][2];
    var mode = n.mode || 'direct';
    var showDoh = mode === 'doh' || mode === 'both';
    var showProxy = mode === 'proxy' || mode === 'both';
    var preset = 'custom';
    K.DOH_PRESETS.forEach(function (p) { if (p[2] && p[2] === curDoh) preset = p[0]; });

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '网络' }));

    var body = Kit.el('div');
    if (!native) {
      body.appendChild(Kit.el('div', 'st-note', {
        html: '<b>无 Java 桥</b>：本机没有 window.Native，DoH / 代理 / 超时都不生效，请求走浏览器 fetch（受跨域限制）。下面的值照常保存，接入桥后立即生效。'
      }));
    }

    body.appendChild(Kit.section('连接方式'));
    body.appendChild(Kit.field({
      title: '连接方式', value: K.NET_MODE_NAME[n.mode] || '直连',
      desc: '直连=不做处理；DoH=自定义解析保 SNI；代理=优先走代理；DoH+代理=双保险',
      control: Kit.segmented({
        value: n.mode || 'direct',
        items: K.NET_MODES.map(function (x) { return { v: x[0], label: x[1] }; }),
        onChange: function (v) {
          K.saveNet({ mode: v });
          UI.toast('已切换网络');
          if (App.refresh) App.refresh();
        }
      })
    }));

    if (showDoh) {
    body.appendChild(Kit.section('DoH 端点'));
    var dohInput;
    var presetSel = Kit.picker({
      cls: 'st-select', value: preset,
      options: K.DOH_PRESETS.map(function (p) { return { v: p[0], label: p[1] }; }),
      onChange: function (v) {
        for (var i = 0; i < K.DOH_PRESETS.length; i++) {
          if (K.DOH_PRESETS[i][0] === v && K.DOH_PRESETS[i][2]) {
            dohInput.value = K.DOH_PRESETS[i][2];
            K.saveNet({ doh: K.DOH_PRESETS[i][2] });
            return;
          }
        }
        try { dohInput.focus(); } catch (e) { }
      }
    });
    body.appendChild(Kit.field({
      title: '服务', value: preset === 'custom' ? '自定义' : '预设', control: presetSel
    }));
    dohInput = Kit.input({
      type: 'text', value: curDoh, placeholder: 'https://223.5.5.5/resolve',
      onInput: function () { }
    });
    dohInput.addEventListener('change', function () {
      K.saveNet({ doh: String(dohInput.value || '').trim() });
      UI.toast('已保存端点');
    });
    body.appendChild(Kit.field({
      title: 'DoH 地址', control: dohInput,
      desc: '测试会真发一次 ?name=example.com&type=A，显示解析结果与耗时。'
    }));
    var dohBtn = Kit.button({ label: '测试 DoH' });
    var dohRes = Kit.el('div', 'st-testres');
    var dohWrap = Kit.el('div', 'st-btnwrap st-btnwrap-tight');
    dohWrap.appendChild(dohBtn);
    body.appendChild(dohWrap);
    body.appendChild(dohRes);
    dohBtn.addEventListener('click', function () { if (K.testDoh) K.testDoh(dohBtn, dohRes); else UI.toast('测试模块未加载'); });
    }

    if (showProxy) {
    body.appendChild(Kit.section('代理'));
    body.appendChild(Kit.field({
      title: '协议', value: n.proxyProtocol === 'socks5' ? 'SOCKS5' : 'HTTP',
      desc: 'socks5 仅记录：需要 Native(OkHttp) 支持，当前不会生效',
      control: Kit.segmented({
        value: n.proxyProtocol || 'http',
        items: [{ v: 'http', label: 'HTTP' }, { v: 'socks5', label: 'SOCKS5' }],
        onChange: function (v) { K.saveNet({ proxyProtocol: v }); if (v === 'socks5') UI.toast('socks5 仅记录'); }
      })
    }));
    var proxyInput = Kit.input({ value: n.proxy || '', placeholder: 'host:port' });
    proxyInput.addEventListener('change', function () {
      var v = String(proxyInput.value || '').trim();
      if (v && v.indexOf(':') < 0) { UI.toast('格式 host:port'); return; }
      K.saveNet({ proxy: v });
      UI.toast('已保存代理');
    });
    body.appendChild(Kit.field({
      title: '代理地址', value: n.proxy ? '已填' : '空', control: proxyInput,
      desc: '设备侧先执行 adb reverse tcp:7890 tcp:7890，再填 127.0.0.1:7890'
    }));
    var proxyUser = Kit.input({ value: n.proxyUser || '', placeholder: '用户名（可选）' });
    var proxyPass = Kit.input({ value: n.proxyPass || '', placeholder: '密码（可选）' });
    proxyUser.addEventListener('change', function () { K.saveNet({ proxyUser: String(proxyUser.value || '') }); });
    proxyPass.addEventListener('change', function () { K.saveNet({ proxyPass: String(proxyPass.value || '') }); });
    var authWrap = Kit.el('div', 'st-two');
    authWrap.appendChild(proxyUser);
    authWrap.appendChild(proxyPass);
    body.appendChild(Kit.field({ title: '认证', control: authWrap, desc: '认证字段仅记录：Net 层当前不透传用户名/密码。' }));
    var proxyBtn = Kit.button({ label: '代理测试' });
    var proxyRes = Kit.el('div', 'st-testres');
    var proxyWrap = Kit.el('div', 'st-btnwrap st-btnwrap-tight');
    proxyWrap.appendChild(proxyBtn);
    body.appendChild(proxyWrap);
    body.appendChild(proxyRes);
    proxyBtn.addEventListener('click', function () { if (K.testProxy) K.testProxy(proxyBtn, proxyRes); else UI.toast('测试模块未加载'); });
    }

    body.appendChild(Kit.section('请求参数'));
    body.appendChild(Kit.slider({
      title: '超时', desc: '单次请求超时（5–60 秒），Net 层已使用',
      min: 5, max: 60, step: 1, value: n.timeout == null ? 20 : n.timeout,
      format: function (v) { return v + ' 秒'; },
      onChange: function (v) { K.saveNet({ timeout: v }); }
    }));
    body.appendChild(Kit.slider({
      title: '重试次数', desc: '失败重试（0–3）；当前网络层未透传，仅记录',
      min: 0, max: 3, step: 1, value: n.retry == null ? 1 : n.retry,
      format: function (v) { return v + ' 次'; },
      onChange: function (v) { K.saveNet({ retry: v }); }
    }));
    body.appendChild(Kit.slider({
      title: '请求限速', desc: '站点级 QPS（1–20）· 仅记录，当前不限速',
      min: 1, max: 20, step: 1, value: n.qps == null ? 3 : n.qps,
      format: function (v) { return v + ' req/s'; },
      onChange: function (v) { K.saveNet({ qps: v }); }
    }));
    body.appendChild(Kit.slider({
      title: '并发数', desc: '同时请求数（1–8）· 仅记录',
      min: 1, max: 8, step: 1, value: n.conc == null ? 4 : n.conc,
      format: function (v) { return String(v); },
      onChange: function (v) { K.saveNet({ conc: v }); }
    }));

    body.appendChild(Kit.section('每站点覆盖'));
    var siteRows = Kit.el('div', 'rows');
    if (DB.sites().length) {
      DB.sites().forEach(function (s) {
        var sn = s.net || null;
        var val = sn ? ([K.NET_MODE_NAME[sn.mode] || '', sn.proxy || '', sn.doh || ''].filter(Boolean).join(' · ') || '已配置') : '跟随全局';
        siteRows.appendChild(Kit.row({
          title: s.name || s.id,
          desc: String(s.site || '').replace(/^https?:\/\//, ''),
          right: val, arrow: !!App.pages['scriptDetail'],
          onClick: function () {
            if (App.pages['scriptDetail']) App.go('scriptDetail', { id: s.id });
            else UI.toast('脚本详情页未注册');
          }
        }));
      });
    } else {
      siteRows.appendChild(Kit.row({ title: '暂无站点', desc: '先到站点与脚本里新建', right: '' }));
    }
    body.appendChild(siteRows);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '站点级网络覆盖保存在 site.net（脚本详情页编辑）。当前 Net 层只读取全局配置，站点覆盖暂未生效，仅做记录。'
    }));

    root.appendChild(body);
  }

  var page = function (root) {
    try { return renderSettingsNet(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.net'); } }); }
  };
  App.pages['settings.net'] = page;
  if (window.Kernel) Kernel.registerPage('settings.net', page);
})();
