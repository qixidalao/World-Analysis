(function () {
  function renderScriptDetail(root, params) {
    ensureStyles();
    const id = params ? params.id : '';
    const site = DB.site(id);
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '脚本详情', sub: site ? site.name : '' }));
    const body = document.createElement('div');
    root.appendChild(body);
    if (!site) {
      UI.state(body, 'invalid', { msg: '脚本不存在或已删除' });
      return Promise.resolve();
    }

    let headers = [];
    const hsrc = site.headers || {};
    Object.keys(hsrc).forEach(function (k) { headers.push([k, hsrc[k]]) });
    let saveTimer = null;

    const askValue = function (opt) { return Kit.ask(opt); };

    /* engine-v2：站点 runtime 显式选择（node | python | webview）。不选则按类型自动。 */
    function runtimeLabel(v, t) {
      if (v === 'node') return 'node（原生）';
      if (v === 'python') return 'python（原生）';
      if (v === 'webview') return 'webview（旧引擎）';
      if (t === 'py') return '自动 · python';
      if (t === 'rule') return '自动 · webview（规则）';
      return '自动 · node';
    }
    function pickRuntime() {
      UI.picker({
        title: '运行时',
        value: String(site.runtime || ''),
        options: [
          { value: '', label: '自动（按脚本类型）' },
          { value: 'node', label: 'node（原生 JS）' },
          { value: 'python', label: 'python（原生 CPython）' },
          { value: 'webview', label: 'webview（旧 JS 引擎兼容）' }
        ],
        onPick: function (v) {
          if (v == null) return;
          try {
            DB.saveSite({ id: id, runtime: v });
            App.replace('scriptDetail', { id: id });
            UI.toast(v ? '已设置运行时：' + v : '已改为按类型自动');
          } catch (e) {
            UI.toast('保存失败：' + (e.message || e));
          }
        }
      });
    }

    /* ---------- 请求头：增删 + 防抖自动保存 ---------- */
    function doSaveHeaders() {
      const obj = {};
      for (let i = 0; i < headers.length; i++) {
        const k = String(headers[i][0] || '').trim();
        if (!k) continue;
        obj[k] = String(headers[i][1] == null ? '' : headers[i][1]);
      }
      try { DB.saveSite({ id: id, headers: obj }); site.headers = obj } catch (e) {
        const st = $('#hdrSaved', body);
        if (st) st.textContent = '保存失败：' + e.message;
        return;
      }
      const st = $('#hdrSaved', body);
      if (st) st.textContent = '已保存 · 共 ' + Object.keys(obj).length + ' 项';
    }
    function queueSaveHeaders() {
      const st = $('#hdrSaved', body);
      if (st) st.textContent = '保存中…';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(doSaveHeaders, 380);
    }
    function renderHeaders(box) {
      box.innerHTML = '';
      for (let i = 0; i < headers.length; i++) {
        const wrap = Kit.el('div', 'd1-kv');
        const k = Kit.input({ value: headers[i][0] || '', placeholder: '键' });
        const v = Kit.input({ value: headers[i][1] || '', placeholder: '值' });
        k.classList.add('d1-in', 'k', 'mono');
        v.classList.add('d1-in', 'v', 'mono');
        k.addEventListener('input', function () {
          if (!headers[i]) return;
          headers[i][0] = k.value;
          queueSaveHeaders();
        });
        v.addEventListener('input', function () {
          if (!headers[i]) return;
          headers[i][1] = v.value;
          queueSaveHeaders();
        });
        wrap.appendChild(k);
        wrap.appendChild(v);
        const x = Kit.el('div', 'd1-x', { text: '✕' });
        x.addEventListener('click', function () {
          headers.splice(i, 1);
          renderHeaders($('#hdrBox', body));
          queueSaveHeaders();
        });
        wrap.appendChild(x);
        box.appendChild(wrap);
      }
      if (!headers.length) {
        box.appendChild(Kit.el('div', 'd1-note', { text: '未设置站点级请求头，将使用全局默认。' }));
      }
    }

    /* ---------- UA ---------- */
    function saveUA(v) {
      try {
        DB.saveSite({ id: id, ua: String(v || '') });
        site.ua = String(v || '');
        UI.toast('已更新 UA');
        render();
      } catch (e) { UI.toast('保存失败') }
    }
    function openUASheet() {
      let h = '<div class="d1-sheet-h">User-Agent</div><div class="rows">';
      const cur = presetOfUA(site.ua);
      for (let i = 0; i < UAS.length; i++) {
        const u = UAS[i];
        h += '<div class="row tap" data-ua="' + i + '"><div class="t"><div class="nm">' + esc(u.label) + '</div>' +
          (u.val ? '<div class="ds mono">' + esc(shorten(u.val, 72)) + '</div>' : '<div class="ds">不覆盖设置里的全局 UA</div>') +
          '</div><div class="v">' + (cur === u.label ? '✓' : '') + '</div></div>';
      }
      h += '<div class="row tap" data-ua="custom"><div class="t"><div class="nm">自定义…</div>' +
        '<div class="ds">手动输入 UA 字符串</div></div><div class="arw">›</div></div>' +
        '<div class="d1-note">留空（默认）= 使用全局 UA。保存后 Net.headersFor 立即生效。</div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-ua]', pb).forEach(function (el) {
            el.onclick = function () {
              const k = el.dataset.ua;
              UI.closeSheet();
              if (k === 'custom') {
                askValue({
                  title: '自定义 User-Agent', value: site.ua || '', placeholder: 'Mozilla/5.0 …',
                  hint: '清空后保存 = 回退到全局 UA', onOk: saveUA
                });
                return;
              }
              saveUA(UAS[parseInt(k, 10)].val);
            };
          });
        }
      });
    }

    /* ---------- 网络覆盖 ---------- */
    function saveNet(patch) {
      const cur = site.net || {};
      const v = {
        mode: patch.mode || 'global',
        proxy: patch.proxy != null ? patch.proxy : (cur.proxy || ''),
        doh: patch.doh != null ? patch.doh : (cur.doh || '')
      };
      try {
        DB.saveSite({ id: id, net: v });
        site.net = v;
        UI.toast('已保存网络覆盖');
        render();
      } catch (e) { UI.toast('保存失败') }
    }
    function openNetSheet() {
      const cur = (site.net && site.net.mode) || 'global';
      const opts = [
        ['global', '跟随全局', '使用设置里的网络模式'],
        ['direct', '直连', '不走 DoH / 代理'],
        ['doh', 'DoH', '本站点用 DoH 解析域名'],
        ['proxy', '代理', '本站点走 HTTP 代理']
      ];
      let h = '<div class="d1-sheet-h">网络覆盖</div><div class="rows">';
      for (let i = 0; i < opts.length; i++) {
        h += '<div class="row tap" data-net="' + opts[i][0] + '"><div class="t"><div class="nm">' + opts[i][1] + '</div>' +
          '<div class="ds">' + opts[i][2] + '</div></div><div class="v">' + (cur === opts[i][0] ? '✓' : '') + '</div></div>';
      }
      h += '</div><div class="d1-note">只写入站点配置；当前网络层（net.js）暂未读取站点级覆盖，接入后才会按站点生效。</div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-net]', pb).forEach(function (el) {
            el.onclick = function () {
              const m = el.dataset.net;
              UI.closeSheet();
              if (m === 'proxy') {
                saveNet({ mode: 'proxy' });
                askValue({
                  title: '代理地址', value: (site.net && site.net.proxy) || '', placeholder: '127.0.0.1:7890',
                  hint: '留空等同直连；设备上可先 adb reverse tcp:7890 tcp:7890', onOk: function (v) { saveNet({ mode: 'proxy', proxy: v.trim() }) }
                });
                return;
              }
              if (m === 'doh') {
                saveNet({ mode: 'doh' });
                askValue({
                  title: 'DoH 端点', value: (site.net && site.net.doh) || '', placeholder: 'https://223.5.5.5/resolve',
                  hint: '留空 = 使用全局 DoH', onOk: function (v) { saveNet({ mode: 'doh', doh: v.trim() }) }
                });
                return;
              }
              saveNet({ mode: m });
            };
          });
        }
      });
    }

    /* ---------- 脚本更新（site.update；与 App 资源热更新无关，见 docs/SITE-UPDATE.md） ---------- */
    function upd() {
      return (window.SiteUpdate && SiteUpdate.get) ? SiteUpdate.get(id) : (site.update || {});
    }
    function updLabel(v) {
      return (window.SiteUpdate && SiteUpdate.MODE_NAME && SiteUpdate.MODE_NAME[v]) || v || '提示（询问后更新）';
    }
    function applyUpd(r, okMsg) {
      if (!r || !r.ok) { UI.toast((okMsg || '操作失败') + '：' + ((r && r.error) || '未知错误')); return false; }
      UI.toast(okMsg || '已保存');
      return true;
    }
    function editSource() {
      Kit.ask({
        title: '脚本更新源', value: upd().source || '',
        placeholder: 'https://example.com/rou.site.js',
        hint: '支持 .js / .py / .zip；保存后来源标记为「站点配置」。清空保存 = 清除配置覆盖，回到脚本设置',
        onOk: function (v) {
          var r = SiteUpdate.set(id, { source: String(v || '').trim() }, 'config');
          if (applyUpd(r, '已保存更新源')) render();
        }
      });
    }
    function editMode() {
      UI.picker({
        title: '脚本更新模式',
        value: upd().mode || 'prompt',
        options: [
          { value: 'auto', label: '自动（静默更新）', hint: '打开站点静默检查，有新版直接替换并提示' },
          { value: 'prompt', label: '提示（询问后更新）', hint: '检查到新版弹提示卡片，点「更新」才替换' },
          { value: 'off', label: '关闭（不检查）', hint: '不自动检查；仍可手动「检查更新」' }
        ],
        onPick: function (v) {
          if (v == null) return;
          var r = SiteUpdate.set(id, { mode: v }, 'config');
          if (applyUpd(r, '已设为：' + updLabel(v))) render();
        }
      });
    }
    function checkUpdateNow() {
      UI.toast('正在检查更新…');
      Promise.resolve(SiteUpdate.checkForSite(id, { force: true, manual: true })).then(function (r) {
        if (!r || r.ok === false) { UI.toast('检查失败：' + ((r && r.error) || '未知错误')); return; }
        if (!r.hasUpdate && !r.notModified) UI.toast('已是最新版');
        render();
      }, function (e) { UI.toast('检查失败：' + ((e && e.message) || e)); });
    }
    function applyUpdateNow() {
      UI.toast('正在下载更新…');
      Promise.resolve(SiteUpdate.apply(id)).then(function (r) {
        if (r && r.ok && r.updated) UI.toast('站点脚本已更新到 ' + (r.latest || SiteUpdate.hash8(r.hash)));
        else if (r && r.ok) UI.toast('已是最新版');
        else UI.toast('更新失败：' + ((r && r.error) || '未知错误'));
        render();
      }, function (e) { UI.toast('更新失败：' + ((e && e.message) || e)); });
    }
    function rollbackNow() {
      UI.dialog({
        title: '回滚上一版脚本',
        msg: '将「' + (site.name || id) + '」的脚本恢复到上一版（只保留 1 版快照）。',
        okText: '回滚',
        onOk: function () {
          var r = SiteUpdate.rollback(id);
          if (r && r.ok) { UI.toast('已回滚到 ' + SiteUpdate.hash8(r.hash)); render(); }
          else UI.toast('回滚失败：' + ((r && r.error) || '没有上一版'));
        }
      });
    }
    function clearConfigNow() {
      var r = SiteUpdate.clearConfig(id);
      if (r && r.ok) {
        UI.toast(r.value.from === 'api' ? '已清除配置，回到脚本设置' : '已清除配置');
        render();
      } else UI.toast('清除失败：' + ((r && r.error) || '未知错误'));
    }
    function resultText(su) {
      if (!su.lastResult) return '从未检查';
      var txt = (SiteUpdate.RESULT_NAME && SiteUpdate.RESULT_NAME[su.lastResult]) || su.lastResult;
      if (su.lastAt) txt += ' · ' + ago(su.lastAt);
      if (su.lastResult === 'fail' || su.lastResult === 'invalid') {
        if (su.error) txt += ' · ' + su.error;
        if (su.nextTryAt && su.nextTryAt > Date.now()) txt += '（自动检查已退避 ' + ago(su.nextTryAt) + ' 后重试）';
      }
      return txt;
    }

    /* ---------- 缓存 ---------- */
    function cacheInfo() {
      /* 页面正文/旧 localStorage 页面键统一由 Cache.siteStats 统计 */
      let storeCount = 0, storeBytes = 0;
      try {
        if (window.Cache && Cache.siteStats) {
          const s = Cache.siteStats(id) || {};
          storeCount = s.count || 0; storeBytes = s.bytes || 0;
        }
      } catch (e) { }
      return { n: 0, bytes: 0, storeCount: storeCount, storeBytes: storeBytes };
    }
    function clearCache() {
      if (!window.Cache || !Cache.clearSite) return UI.toast('缓存模块未加载');
      Cache.clearSite(id).then(function (r) {
        UI.toast('已清理 · ' + fmtSize((r && r.freed) || 0));
        render();
      }, function () { UI.toast('清理失败'); });
    }

    function render() {
      const type = typeOf(site);
      const src = sourceOf(site);
      const lines = src ? src.split('\n').length : 0;
      const c = cacheInfo();
      const uaPreset = presetOfUA(site.ua);
      const net = site.net || {};
      const nmode = net.mode || 'global';
      const netName = { global: '跟随全局', direct: '直连', doh: 'DoH', proxy: '代理' }[nmode] || '跟随全局';

      body.innerHTML = '';

      const hero = document.createElement('div');
      hero.className = 'd1-hero';
      hero.innerHTML = '<div class="d1-hero-ico">' + esc(site.icon || TYPE_ICON[type]) + '</div>' +
        '<div class="d1-hero-t"><div class="d1-hero-n">' + esc(site.name || id) + '</div>' +
        '<div class="d1-hero-m">' + esc(siteDomain(site.site)) + ' · ' + lines + ' 行</div>' +
        '<div class="d1-tags"><span class="tag">' + TYPE_NAME[type] + '</span>' +
        '<span class="tag">' + (site.enabled === false ? '已停用' : '已启用') + '</span></div></div>';
      body.appendChild(hero);

      if (type === 'rule') {
        const w = document.createElement('div');
        w.className = 'd1-warn';
        w.style.margin = '0 var(--pad) var(--s3)';
        w.textContent = '该脚本是硬解规则：保存后由 JS 规则执行器解析（DOMParser + CSS 选择器）。';
        body.appendChild(w);
      }

      const acts = Kit.el('div', 'd1-actrow');
      acts.appendChild(Kit.button({ label: '编辑脚本', variant: 'pri', onClick: function () { App.go('scriptEdit', { id: id }); } }));
      acts.appendChild(Kit.button({ label: '导出源码', variant: 'ghost', onClick: function () { copyText(sourceOf(site), '已复制'); } }));
      body.appendChild(acts);

      body.appendChild(Kit.section('基本信息'));
      var basicRows = Kit.el('div', 'rows');
      basicRows.appendChild(Kit.row({ title: '名称（脚本）', right: site.name || '' }));
      basicRows.appendChild(Kit.row({ title: 'ID（只读）', right: id }));
      basicRows.appendChild(Kit.row({ title: '类型', right: TYPE_FULL[type] }));
      basicRows.appendChild(Kit.row({
        title: '运行时（engine-v2）',
        desc: 'node / python 走原生协议；webview 是旧 JS 引擎（兼容）',
        right: runtimeLabel(site.runtime, type),
        arrow: true,
        onClick: function () { pickRuntime(); }
      }));
      basicRows.appendChild(Kit.row({ title: '域名（脚本）', right: site.site || '' }));
      basicRows.appendChild(Kit.row({ title: '图标（脚本）', right: site.icon || '🌐' }));
      basicRows.appendChild(Kit.row({ title: '脚本行数', right: lines + ' 行' }));
      basicRows.appendChild(Kit.row({ title: '创建时间', right: site.createdAt ? ago(site.createdAt) : '未知' }));
      body.appendChild(basicRows);
      body.appendChild(Kit.el('div', 'st-note', {
        text: '名称 / 域名 / 图标 / 分组以脚本元数据为准：JS 写 export default 的 name/icon/site/group，Python 写 NAME/ICON/SITE/GROUP。修改后保存脚本，站点配置自动同步；这里不单独改，避免两个真源。'
      }));

      const hs = Kit.el('div', 'rows');
      hs.appendChild(Kit.el('div', 'grp', { text: '请求头（站点级覆盖全局）' }));
      const hdrBox = Kit.el('div');
      hdrBox.id = 'hdrBox';
      hs.appendChild(hdrBox);
      hs.appendChild(Kit.row({
        title: '＋ 添加请求头', onClick: function () {
          headers.push(['', '']);
          renderHeaders(hdrBox);
        }
      }));
      const hdrSaved = Kit.el('div', 'd1-note', { text: '修改后自动保存。' });
      hdrSaved.id = 'hdrSaved';
      hs.appendChild(hdrSaved);
      body.appendChild(hs);
      renderHeaders(hdrBox);

      const uaRows = Kit.el('div', 'rows');
      uaRows.appendChild(Kit.el('div', 'grp', { text: '身份 / UA' }));
      uaRows.appendChild(Kit.row({
        title: 'User-Agent',
        desc: uaPreset + ' · 实际发送：' + shorten(site.ua || '跟随全局设置', 56),
        arrow: true, onClick: openUASheet
      }));
      body.appendChild(uaRows);

      const netRows = Kit.el('div', 'rows');
      netRows.appendChild(Kit.el('div', 'grp', { text: '网络覆盖（站点级）' }));
      netRows.appendChild(Kit.row({
        title: '网络模式',
        desc: netName + (nmode === 'proxy' && net.proxy ? ' · ' + net.proxy : '') +
          (nmode === 'doh' && net.doh ? ' · ' + net.doh : ''),
        arrow: true, onClick: openNetSheet
      }));
      body.appendChild(netRows);
      body.appendChild(Kit.el('div', 'd1-note', {
        text: '站点级覆盖目前只写入配置，网络层（net.js）暂未读取；接入后才会生效。'
      }));

      /* ---------- 脚本更新（站点脚本热更新；两件事别混：App 资源热更新不在这里） ---------- */
      var su = upd();
      var fromName = (su.from === 'api') ? '脚本设置' : '站点配置';
      var apiTxt = su.api ? (su.api.mode + ' · ' + (su.api.source || '空')) : '';
      var cfgTxt = su.config ? (su.config.mode + ' · ' + (su.config.source || '空')) : '';
      var updRows = Kit.el('div', 'rows');
      updRows.appendChild(Kit.el('div', 'grp', { text: '脚本更新（热更新源）' }));
      updRows.appendChild(Kit.row({
        title: '更新源',
        desc: su.source || '未设置（脚本里写 SV.site.update({source})，或点这里填写）',
        arrow: true, onClick: editSource
      }));
      updRows.appendChild(Kit.row({
        title: '更新模式',
        desc: updLabel(su.mode) + ' · 打开站点时生效',
        arrow: true, onClick: editMode
      }));
      updRows.appendChild(Kit.row({
        title: '当前版本',
        right: su.hash ? SiteUpdate.hash8(su.hash) : '—',
        desc: (su.latest ? '远端最新 ' + su.latest + ' · ' : '') +
          (su.pending ? '有新版待更新' : '与远端一致/未比较')
      }));
      updRows.appendChild(Kit.row({
        title: '上次检查',
        desc: resultText(su)
      }));
      updRows.appendChild(Kit.row({
        title: '来源',
        right: fromName,
        desc: (su.api ? '脚本设置：' + apiTxt : '脚本未设置（无 api 值）') +
          (su.config ? '；站点配置覆盖：' + cfgTxt : '')
      }));
      var updActs = Kit.el('div', 'd1-actrow');
      updActs.appendChild(Kit.button({ label: '检查更新', variant: 'ghost', onClick: checkUpdateNow }));
      updActs.appendChild(Kit.button({
        label: '立即更新', variant: 'pri', disabled: !su.source, onClick: applyUpdateNow
      }));
      updActs.appendChild(Kit.button({
        label: '回滚上一版', variant: 'ghost', disabled: !site._prev, onClick: rollbackNow
      }));
      updActs.appendChild(Kit.button({
        label: '清除配置覆盖', variant: 'ghost', disabled: !su.config, onClick: clearConfigNow
      }));
      updRows.appendChild(updActs);
      body.appendChild(updRows);
      body.appendChild(Kit.el('div', 'd1-note', {
        text: '双份规则：脚本调用过 SV.site.update({source,mode}) 就写「脚本设置」并同步到站点配置；' +
          '脚本没设置时以站点配置为准。UI 改过则以 UI 为准（来源=站点配置），清空 UI 覆盖会回到脚本设置；' +
          '每次 API 写入本页立即刷新，脚本 updateInfo() 也立即读到新值。'
      }));

      const cacheRows = Kit.el('div', 'rows');
      cacheRows.appendChild(Kit.el('div', 'grp', { text: '缓存' }));
      const cacheRow = Kit.el('div', 'row');
      const cacheT = Kit.el('div', 't');
      cacheT.appendChild(Kit.el('div', 'nm', { text: '站点页面缓存' }));
      cacheT.appendChild(Kit.el('div', 'ds', {
        text: (c.n + (c.storeCount || 0)) + ' 项 · 约 ' + fmtSize(c.bytes + (c.storeBytes || 0)) +
          '（localStorage + IndexedDB 落盘）'
      }));
      cacheRow.appendChild(cacheT);
      const cc = Kit.button({
        label: '清理', variant: 'ghost', disabled: !(c.n + (c.storeCount || 0)), onClick: clearCache
      });
      cacheRow.appendChild(cc);
      cacheRows.appendChild(cacheRow);
      body.appendChild(cacheRows);
      body.appendChild(Kit.el('div', 'd1-note', {
        text: '这里清的是该站点的页面缓存（localStorage + IndexedDB）与该站点的脚本编译缓存；' +
          '视频分片按 URL 存、图片走 WebView 系统缓存，请到 设置 → 存储 里「清视频 / 清图片」。'
      }));

      const danger = Kit.el('div', 'd1-actrow d1-dangerrow');
      danger.appendChild(Kit.button({
        label: '删除脚本', variant: 'danger',
        onClick: function () {
          UI.dialog({
            title: '删除脚本',
            msg: '「' + (site.name || id) + '」和它的站点缓存会被删除，不可恢复。',
            danger: true,
            okText: '删除',
            onOk: function () {
              clearTimeout(saveTimer);
              saveTimer = null;
              App.siteRemove(id);
              UI.toast('已删除');
              App.back();
            }
          });
        }
      }));
      body.appendChild(danger);

    }

    /* API（SV.site.update）写入后 UI 立即反映：SiteUpdate 落库后广播这个事件，本页重绘 */
    function onSiteUpdate(ev) {
      if (!ev || !ev.detail || String(ev.detail.id) !== String(id)) return;
      if (DB.site(id)) render();
    }
    document.addEventListener('sv:site-update', onSiteUpdate);

    const st = curStack();
    if (st) st.cleanup = function () {
      document.removeEventListener('sv:site-update', onSiteUpdate);
      if (!saveTimer) return;
      clearTimeout(saveTimer);
      saveTimer = null;
      if (DB.site(id)) doSaveHeaders();
    };

    render();
    return Promise.resolve();
  };

  /* ================= P-19 新建脚本向导 ================= */

  var page = function (root, params) {
    try { return renderScriptDetail(root, params); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('scriptDetail', params); } }); }
  };
  App.pages['scriptDetail'] = page;
  if (window.Kernel) Kernel.registerPage('scriptDetail', page);
})();
