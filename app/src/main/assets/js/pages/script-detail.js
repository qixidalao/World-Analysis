(function () {
  const TYPE_NAME = { rule: 'RULE', js: 'JS', py: 'PY' };
  const TYPE_FULL = { rule: '硬解规则', js: 'JavaScript', py: 'Python' };
  const TYPE_ICON = { rule: '📋', js: '📜', py: '🐍' };
  function renderScriptDetail(root, params) {
    ensureStyles();
    const id = params ? params.id : '';
    const site = DB.site(id);
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '脚本详情', sub: site ? site.name : '' }));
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

    function rowLine(t, v, mono) {
      return '<div class="row"><div class="t"><div class="nm">' + esc(t) + '</div></div>' +
        '<div class="v' + (mono ? ' mono' : '') + '">' + esc(v == null || v === '' ? '—' : v) + '</div></div>';
    }
    function askValue(opt) {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(opt.title) + '</div>' +
        '<input class="input" id="d1val" value="' + esc(opt.value || '') + '" placeholder="' + esc(opt.placeholder || '') + '" spellcheck="false" autocapitalize="off">' +
        (opt.hint ? '<div class="d1-note">' + esc(opt.hint) + '</div>' : '') +
        '<div class="d1-sheet-acts"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>确定</button></div></div>',
        {
          onOpen: function (pb) {
            const input = $('#d1val', pb);
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            $('[data-ok]', pb).onclick = function () {
              const v = input.value;
              UI.closeSheet();
              opt.onOk(v);
            };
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
      let h = '';
      for (let i = 0; i < headers.length; i++) {
        h += '<div class="d1-kv">' +
          '<input class="d1-in k mono" data-i="' + i + '" data-f="k" placeholder="键" value="' + esc(headers[i][0]) + '" spellcheck="false" autocapitalize="off">' +
          '<input class="d1-in v mono" data-i="' + i + '" data-f="v" placeholder="值" value="' + esc(headers[i][1]) + '" spellcheck="false" autocapitalize="off">' +
          '<div class="d1-x" data-i="' + i + '">✕</div></div>';
      }
      if (!headers.length) h = '<div class="d1-note">未设置站点级请求头，将使用全局默认。</div>';
      box.innerHTML = h;
      $$('input[data-i]', box).forEach(function (el) {
        el.oninput = function () {
          const i = parseInt(el.dataset.i, 10);
          if (!headers[i]) return;
          headers[i][el.dataset.f === 'k' ? 0 : 1] = el.value;
          queueSaveHeaders();
        };
      });
      $$('.d1-x', box).forEach(function (el) {
        el.onclick = function () {
          headers.splice(parseInt(el.dataset.i, 10), 1);
          renderHeaders($('#hdrBox', body));
          queueSaveHeaders();
        };
      });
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

    /* ---------- 缓存 ---------- */
    function cacheInfo() {
      let n = 0, chars = 0;
      const ns = DB.NS + 'cache.' + id + '.';
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(ns) === 0) {
            n++;
            chars += k.length + String(localStorage.getItem(k) || '').length;
          }
        }
      } catch (e) { }
      return { n: n, bytes: chars * 2 };
    }
    function clearCache() {
      const ns = DB.NS + 'cache.' + id + '.';
      const ks = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(ns) === 0) ks.push(k);
        }
        for (let i = 0; i < ks.length; i++) localStorage.removeItem(ks[i]);
      } catch (e) { UI.toast('清理失败'); return }
      UI.toast('已清理');
      render();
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

      const acts = document.createElement('div');
      acts.className = 'd1-actrow';
      acts.innerHTML = '<button class="btn pri" data-a="edit">编辑脚本</button>' +
        '<button class="btn ghost" data-a="export">导出源码</button>';
      body.appendChild(acts);
      $('[data-a="edit"]', acts).onclick = function () { App.go('scriptEdit', { id: id }) };
      $('[data-a="export"]', acts).onclick = function () { copyText(sourceOf(site), '已复制') };

      body.insertAdjacentHTML('beforeend',
        '<div class="rows"><div class="grp">基本信息</div>' +
        rowLine('名称', site.name || '') +
        rowLine('ID（只读）', id, true) +
        rowLine('类型', TYPE_FULL[type]) +
        rowLine('域名', site.site || '', true) +
        rowLine('脚本行数', lines + ' 行') +
        rowLine('创建时间', site.createdAt ? ago(site.createdAt) : '未知') +
        '</div>');

      const hs = document.createElement('div');
      hs.className = 'rows';
      hs.innerHTML = '<div class="grp">请求头（站点级覆盖全局）</div>' +
        '<div id="hdrBox"></div>' +
        '<div class="row tap" id="hdrAdd"><div class="t"><div class="nm" style="color:var(--accent)">＋ 添加请求头</div></div></div>' +
        '<div class="d1-note" id="hdrSaved">修改后自动保存。</div>';
      body.appendChild(hs);
      renderHeaders($('#hdrBox', hs));
      $('#hdrAdd', hs).onclick = function () {
        headers.push(['', '']);
        renderHeaders($('#hdrBox', body));
      };

      body.insertAdjacentHTML('beforeend',
        '<div class="rows"><div class="grp">身份 / UA</div>' +
        '<div class="row tap" id="uaRow"><div class="t"><div class="nm">User-Agent</div>' +
        '<div class="ds">' + esc(uaPreset) + ' · 实际发送：' + esc(shorten(site.ua || '跟随全局设置', 56)) + '</div></div><div class="arw">›</div></div>' +
        '</div>');
      $('#uaRow', body).onclick = openUASheet;

      body.insertAdjacentHTML('beforeend',
        '<div class="rows"><div class="grp">网络覆盖（站点级）</div>' +
        '<div class="row tap" id="netRow"><div class="t"><div class="nm">网络模式</div><div class="ds">' +
        esc(netName) +
        (nmode === 'proxy' && net.proxy ? ' · ' + esc(net.proxy) : '') +
        (nmode === 'doh' && net.doh ? ' · ' + esc(net.doh) : '') +
        '</div></div><div class="arw">›</div></div></div>' +
        '<div class="d1-note">站点级覆盖目前只写入配置，网络层（net.js）暂未读取；接入后才会生效。</div>');
      $('#netRow', body).onclick = openNetSheet;

      body.insertAdjacentHTML('beforeend',
        '<div class="rows"><div class="grp">缓存</div>' +
        '<div class="row"><div class="t"><div class="nm">站点页面缓存</div>' +
        '<div class="ds">' + c.n + ' 项 · 约 ' + fmtSize(c.bytes) + '（按 localStorage 字符数估算）</div></div>' +
        '<button class="btn ghost" id="cacheClear" ' + (c.n ? '' : 'disabled') + '>清理</button></div></div>' +
        '<div class="d1-note">封面图与视频分片缓存尚未落盘（WebView 端未实现），这里只能统计页面 JSON 缓存。</div>');
      const cc = $('#cacheClear', body);
      if (cc) cc.onclick = clearCache;

      const danger = document.createElement('div');
      danger.className = 'd1-actrow d1-dangerrow';
      danger.innerHTML = '<button class="btn danger" data-a="del">删除脚本</button>';
      body.appendChild(danger);
      $('[data-a="del"]', danger).onclick = function () {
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
      };
    }

    const st = curStack();
    if (st) st.cleanup = function () {
      if (!saveTimer) return;
      clearTimeout(saveTimer);
      saveTimer = null;
      if (DB.site(id)) doSaveHeaders();
    };

    render();
    return Promise.resolve();
  };

  /* ================= P-19 新建脚本向导 ================= */

  App.pages['scriptDetail'] = function (root, params) {
    try { return renderScriptDetail(root, params); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('scriptDetail', params); } }); }
  };
})();
