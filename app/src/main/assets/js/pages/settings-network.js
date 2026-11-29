(function () {
  var K = window.SettingsKit || {};
  function renderSettingsNet(root) {
    var c = DB.cfg();
    var n = c.net;
    var native = !!(window.Native && typeof window.Native.req === 'function');
    var curDoh = n.doh || K.DOH_PRESETS[0][2];
    var preset = 'custom';
    K.DOH_PRESETS.forEach(function (p) { if (p[2] && p[2] === curDoh) preset = p[0] });

    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '网络' }));
    var body = document.createElement('div');
    body.innerHTML = [
      native ? '' : '<div class="st-note"><b>无 Java 桥</b>：本机没有 window.Native，' +
        'DoH / 代理 / 超时都不生效，请求走浏览器 fetch（受跨域限制）。下面的值照常保存，接入桥后立即生效。</div>',

      '<div class="st-grp">连接方式</div>',
      K.fieldHTML({
        title: '连接方式', valAct: 'mode', value: K.NET_MODE_NAME[n.mode] || '直连',
        desc: '直连=不做处理；DoH=自定义解析保 SNI；代理=优先走代理；DoH+代理=双保险',
        control: K.segHTML({ act: 'mode', cur: n.mode || 'direct', items: K.NET_MODES.map(function (x) { return { v: x[0], label: x[1] } }) })
      }),

      '<div class="st-grp">DoH 端点</div>',
      '<div class="st-field">' +
      '<div class="st-fh"><span class="nm">服务</span><span class="v">' + (preset === 'custom' ? '自定义' : '预设') + '</span></div>' +
      '<select class="input st-select" data-doh-preset>' +
      K.DOH_PRESETS.map(function (p) {
        return '<option value="' + p[0] + '"' + (p[0] === preset ? ' selected' : '') + '>' + esc(p[1]) + '</option>';
      }).join('') + '</select>' +
      '<input class="input st-input" data-doh-url placeholder="https://223.5.5.5/resolve" value="' + esc(curDoh) + '">' +
      '<div class="st-btnwrap st-btnwrap-tight"><button class="btn" data-test-doh>测试 DoH</button></div>' +
      '<div class="st-testres" data-res-doh></div>' +
      '<div class="st-fd">测试会真发一次 <span class="mono">?name=example.com&amp;type=A</span>，显示解析结果与耗时。</div>' +
      '</div>',

      '<div class="st-grp">代理</div>',
      K.fieldHTML({
        title: '协议', valAct: 'pp', value: (n.proxyProtocol === 'socks5' ? 'SOCKS5' : 'HTTP'),
        desc: 'socks5 仅记录：需要 Native(OkHttp) 支持，当前不会生效',
        control: K.segHTML({ act: 'pp', cur: n.proxyProtocol || 'http', items: [{ v: 'http', label: 'HTTP' }, { v: 'socks5', label: 'SOCKS5' }] })
      }),
      '<div class="st-field">' +
      '<div class="st-fh"><span class="nm">代理地址</span><span class="v">' + (n.proxy ? '已填' : '空') + '</span></div>' +
      '<div class="st-fd">设备侧先执行 adb reverse tcp:7890 tcp:7890，再填 127.0.0.1:7890</div>' +
      '<input class="input st-input" data-proxy placeholder="host:port" value="' + esc(n.proxy || '') + '">' +
      '<div class="st-two">' +
      '<input class="input" data-proxy-user placeholder="用户名（可选）" value="' + esc(n.proxyUser || '') + '">' +
      '<input class="input" data-proxy-pass placeholder="密码（可选）" value="' + esc(n.proxyPass || '') + '">' +
      '</div>' +
      '<div class="st-btnwrap st-btnwrap-tight"><button class="btn" data-test-proxy>代理测试</button></div>' +
      '<div class="st-testres" data-res-proxy></div>' +
      '<div class="st-fd">代理认证字段仅记录：Net 层当前不透传用户名/密码。</div>' +
      '</div>',

      '<div class="st-grp">请求参数</div>',
      K.sliderHTML({ act: 'timeout', title: '超时', desc: '单次请求超时（5–60 秒），Net 层已使用', min: 5, max: 60, step: 1, val: n.timeout == null ? 20 : n.timeout, text: (n.timeout == null ? 20 : n.timeout) + ' 秒' }),
      K.sliderHTML({ act: 'retry', title: '重试次数', desc: '失败重试（0–3）；当前网络层未透传，仅记录', min: 0, max: 3, step: 1, val: n.retry == null ? 1 : n.retry, text: (n.retry == null ? 1 : n.retry) + ' 次' }),
      K.sliderHTML({ act: 'qps', title: '请求限速', desc: '站点级 QPS（1–20）· 仅记录，当前不限速', min: 1, max: 20, step: 1, val: n.qps == null ? 3 : n.qps, text: (n.qps == null ? 3 : n.qps) + ' req/s' }),
      K.sliderHTML({ act: 'conc', title: '并发数', desc: '同时请求数（1–8）· 仅记录', min: 1, max: 8, step: 1, val: n.conc == null ? 4 : n.conc, text: String(n.conc == null ? 4 : n.conc) }),

      '<div class="st-grp">每站点覆盖</div>',
      '<div class="rows">' + (DB.sites().length ? DB.sites().map(function (s) {
        var sn = s.net || null;
        var val = sn ? ([K.NET_MODE_NAME[sn.mode] || '', sn.proxy || '', sn.doh || ''].filter(Boolean).join(' · ') || '已配置') : '跟随全局';
        return UI.row({
          title: s.name || s.id,
          desc: String(s.site || '').replace(/^https?:\/\//, ''),
          right: val, arrow: !!App.pages['scriptDetail'], act: 's:' + s.id
        });
      }).join('') : UI.row({ title: '暂无站点', desc: '先到站点与脚本里新建', right: '' })) + '</div>',
      '<div class="st-note">站点级网络覆盖保存在 <span class="mono">site.net</span>（脚本详情页编辑）。' +
      '当前 Net 层只读取全局配置，<b>站点覆盖暂未生效</b>，仅做记录。</div>'
    ].join('');
    root.appendChild(body);

    /* 分段：连接方式 / 代理协议 */
    K.bindSegs(body, function (act, v) {
      if (act === 'mode') {
        K.saveNet({ mode: v });
        K.setVal(body, 'mode', K.NET_MODE_NAME[v] || v);
        UI.toast('已切换网络');
      } else if (act === 'pp') {
        K.saveNet({ proxyProtocol: v });
        K.setVal(body, 'pp', v === 'socks5' ? 'SOCKS5' : 'HTTP');
        if (v === 'socks5') UI.toast('socks5 仅记录');
      }
    });

    /* DoH 端点 */
    var presetSel = $('[data-doh-preset]', body);
    var dohInput = $('[data-doh-url]', body);
    if (presetSel) presetSel.onchange = function () {
      var v = presetSel.value;
      for (var i = 0; i < K.DOH_PRESETS.length; i++) {
        if (K.DOH_PRESETS[i][0] === v && K.DOH_PRESETS[i][2]) {
          dohInput.value = K.DOH_PRESETS[i][2];
          saveDoh(K.DOH_PRESETS[i][2]);
          return;
        }
      }
      try { dohInput.focus() } catch (e) { }
    };
    if (dohInput) dohInput.onchange = function () {
      var v = String(dohInput.value || '').trim();
      saveDoh(v);
      UI.toast('已保存端点');
    };

    /* 代理地址 / 认证（change 时落盘，避免半截输入） */
    var pIn = $('[data-proxy]', body);
    if (pIn) pIn.onchange = function () {
      var v = String(pIn.value || '').trim();
      if (v && v.indexOf(':') < 0) return UI.toast('格式 host:port');
      K.saveNet({ proxy: v });
      UI.toast('已保存代理');
    };
    var pu = $('[data-proxy-user]', body), pp = $('[data-proxy-pass]', body);
    if (pu) pu.onchange = function () { K.saveNet({ proxyUser: String(pu.value || '') }) };
    if (pp) pp.onchange = function () { K.saveNet({ proxyPass: String(pp.value || '') }) };

    /* 滑块 */
    K.bindRanges(body, function (k, v) {
      var patch = {};
      patch[k] = v;
      K.saveNet(patch);
    }, function (k, v) {
      if (k === 'timeout') return v + ' 秒';
      if (k === 'retry') return v + ' 次';
      if (k === 'qps') return v + ' req/s';
      return String(v);
    });

    /* 测试按钮 */
    var bDoh = $('[data-test-doh]', body);
    if (bDoh) bDoh.onclick = function () { testDoh(bDoh, $('[data-res-doh]', body)) };
    var bProxy = $('[data-test-proxy]', body);
    if (bProxy) bProxy.onclick = function () { testProxy(bProxy, $('[data-res-proxy]', body)) };

    /* 每站点覆盖 → 脚本详情 */
    $$('[data-act^="s:"]', body).forEach(function (el) {
      el.onclick = function () {
        var id = el.dataset.act.slice(2);
        if (App.pages['scriptDetail']) App.go('scriptDetail', { id: id });
        else UI.toast('脚本详情页未注册');
      };
    });
  }

  /* ================= P-13 播放 ================= */

  App.pages['settings.net'] = function (root) {
    try { return renderSettingsNet(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.net'); } }); }
  };
})();
