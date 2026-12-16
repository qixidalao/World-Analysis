/* site-console.js — 单站点独立日志 + 解析控制台。
 * 只展示当前站点的日志，提供 home / search / parse 三个可复现的解析命令。
 */
(function () {
  'use strict';
  var K = window.SettingsKit || {};

  function siteName(id) {
    var s = DB.site(id);
    return s ? (s.name || s.id) : id;
  }

  function siteLogs(site) {
    var mem = [];
    try { mem = Log.bySite(site) || []; } catch (e) { }
    var disk = [];
    try { disk = (DB.logs() || []).filter(function (r) { return String(r.site || '') === site; }); } catch (e) { }
    var out = [], seen = {};
    mem.concat(disk).forEach(function (r) {
      if (!r || !r.t) return;
      var k = r.t + '|' + (r.lv || '') + '|' + r.msg;
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ t: +r.t, lv: r.lv || 'info', msg: String(r.msg == null ? '' : r.msg) });
    });
    out.sort(function (a, b) { return a.t - b.t });
    return out.slice(-200);
  }

  /* 0.8.1 容器契约：摘要只看视图字段（render/html/blocks/content）与脚本自产的数据。 */
  function summarize(r) {
    if (!r || typeof r !== 'object') return '空结果';
    var bits = [];
    if (typeof r.render === 'function') bits.push('render');
    if (typeof r.html === 'string' && r.html.trim()) bits.push('html=' + r.html.length + 'B');
    if (Array.isArray(r.blocks)) bits.push('blocks=' + r.blocks.length);
    if (r.content != null && String(r.content).trim()) bits.push('content=' + String(r.content).length + 'B');
    var cards = Array.isArray(r.cards) ? r.cards : (Array.isArray(r.items) ? r.items : null);
    if (cards) bits.push('cards=' + cards.length);
    if (Array.isArray(r.groups)) bits.push('groups=' + r.groups.length);
    if (!bits.length) {
      var keys = Object.keys(r).slice(0, 8);
      return keys.length ? ('数据 · ' + keys.join(', ')) : '空结果';
    }
    return bits.join(' · ');
  }

  App.pages['site-console'] = function (root, params) {
    var sites = DB.sites() || [];
    var selected = (params && params.site) || App.siteId || (sites[0] && sites[0].id) || '';
    root.innerHTML = '';
    var bar = Kit.topbar({
      title: '站点控制台',
      sub: selected ? siteName(selected) : '选择站点',
      right: [{ i: '清屏', act: 'clear' }]
    });
    root.appendChild(bar);
    var body = Kit.el('div');
    root.appendChild(body);
    var selecting = false;
    var picked = {};
    function logKey(r) { return (r.t || 0) + '|' + (r.lv || '') + '|' + (r.msg || ''); }

    K.longPress(body, '.st-log-row', function (el) {
      if (selecting) return;
      K.copyText(el.textContent, '已复制该行');
    });
    body.addEventListener('pointerdown', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.st-log-row') : null;
      if (!row) return;
      row.classList.add('press');
      setTimeout(function () { row.classList.remove('press') }, 650);
    }, { passive: true });

    /* 0.6.7：不再有“站点日志与控制台入口”全局开关；入口只来自站点脚本 devtools 或站点页/日志页。 */

    function clearScreen() {
      if (!selected) return;
      try {
        Log.clear(selected);
        var keep = (DB.logs() || []).filter(function (r) { return String(r.site || '') !== selected });
        DB._set('logs', keep);
      } catch (e) { }
      selecting = false;
      picked = {};
      UI.toast('已清屏');
      draw();
    }

    function draw() {
      body.innerHTML = '';
      var site = DB.site(selected);
      if (!site) {
        body.appendChild(UI.stateHTML ? Kit.el('div', 'st-note', { text: '还没有站点，先添加站点脚本。' }) :
          Kit.el('div', 'st-note', { text: '还没有站点。' }));
        return;
      }

      var picker = Kit.picker({
        value: selected,
        options: sites.map(function (s) { return { v: s.id, label: s.name || s.id } }),
        onChange: function (v) { selected = v; draw(); }
      });
      body.appendChild(Kit.el('div', 'st-field', {
        html: '<div class="st-fh"><span class="nm">站点</span></div>'
      })).appendChild(picker);

      body.appendChild(Kit.el('div', 'st-note', {
        text: '独立日志：只显示 ' + (site.name || site.id) + ' 的请求/解析失败。' +
          ' 命令：home / search 关键词 / parse URL · 长按行复制'
      }));

      var logs = siteLogs(selected);
      var pickedCount = logs.filter(function (r) { return picked[logKey(r)] }).length;
      var tools = Kit.toolbar();
      tools.appendChild(Kit.button({
        label: selecting ? '退出多选' : '多选', variant: 'ghost',
        onClick: function () { selecting = !selecting; picked = {}; draw(); }
      }));
      if (selecting) {
        tools.appendChild(Kit.button({
          label: '全选', variant: 'ghost',
          onClick: function () { logs.forEach(function (r) { picked[logKey(r)] = true }); draw(); }
        }));
        tools.appendChild(Kit.button({
          label: '复制选中(' + pickedCount + ')',
          onClick: function () {
            var arr = logs.filter(function (r) { return picked[logKey(r)] });
            if (!arr.length) { UI.toast('先勾选控制台行'); return; }
            K.copyText(arr.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg }).join('\n'), '已复制 ' + arr.length + ' 行');
          }
        }));
      }
      tools.appendChild(Kit.button({
        label: '清屏', variant: 'ghost',
        onClick: clearScreen
      }));
      body.appendChild(tools);

      var logBox = Kit.el('div', 'st-log');
      if (!logs.length) {
        logBox.appendChild(Kit.el('div', 'st-note', { text: '这个站点还没有日志。' }));
      } else {
        logs.forEach(function (r) {
          var lv = (r.lv === 'ok' || r.lv === 'info' || r.lv === 'err') ? r.lv : 'def';
          var row = Kit.el('div', 'st-log-row lv-' + lv);
          var key = logKey(r);
          if (picked[key]) row.classList.add('sel');
          if (selecting) {
            var box = Kit.el('input', '', { type: 'checkbox' });
            box.checked = !!picked[key];
            box.addEventListener('click', function (e) {
              e.stopPropagation();
              if (box.checked) picked[key] = true; else delete picked[key];
              draw();
            });
            row.appendChild(box);
            row.addEventListener('click', function () {
              if (picked[key]) delete picked[key]; else picked[key] = true;
              draw();
            });
          }
          row.appendChild(Kit.el('span', 'tm', { text: K.hhmmss(r.t) }));
          row.appendChild(Kit.el('span', 'ms', { text: r.msg }));
          logBox.appendChild(row);
        });
      }
      body.appendChild(logBox);

      var form = Kit.el('div', 'site-console-form');
      var input = Kit.el('input', 'input', {
        type: 'text', placeholder: 'home / search python / parse https://…',
        autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false'
      });
      var run = Kit.button({ label: '执行', onClick: function () { execute(input.value); } });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); execute(input.value); }
      });
      form.appendChild(input);
      form.appendChild(run);
      body.appendChild(form);

      function add(level, msg) {
        try { Log.add(level, msg, { site: selected }); } catch (e) { }
        try { UI.toast(msg, 1200); } catch (e) { }
        draw();
      }

      async function execute(line) {
        var cmd = String(line || '').trim();
        if (!cmd) { UI.toast('输入命令'); return }
        add('info', 'console > ' + cmd);
        try {
          var mod = Engine.get(selected);
          var url, r, parsed;
          if (cmd === 'home' || cmd === 'status') {
            url = mod.home();
            r = await Net.request('GET', url, { site: selected, headers: Net.headersFor(selected) });
            if (!r || r.ok === false) throw new Error((r && (r.err || r.error)) || '请求失败');
            parsed = mod.parse(url, r.txt || '');
            add('ok', summarize(parsed) + ' ← ' + url);
            return;
          }
          if (/^search\s+/i.test(cmd)) {
            var kw = cmd.replace(/^search\s+/i, '').trim();
            url = mod.search(kw);
            r = await Net.request('GET', url, { site: selected, headers: Net.headersFor(selected) });
            if (!r || r.ok === false) throw new Error((r && (r.err || r.error)) || '请求失败');
            parsed = mod.parse(url, r.txt || '');
            add('ok', summarize(parsed) + ' ← ' + url);
            return;
          }
          if (/^parse\s+/i.test(cmd)) {
            url = cmd.replace(/^parse\s+/i, '').trim();
            if (!/^https?:\/\//i.test(url)) throw new Error('parse 需要绝对 URL');
            r = await Net.request('GET', url, { site: selected, headers: Net.headersFor(selected) });
            if (!r || r.ok === false) throw new Error((r && (r.err || r.error)) || '请求失败');
            parsed = mod.parse(url, r.txt || '');
            add('ok', summarize(parsed) + ' ← ' + url);
            return;
          }
          add('err', '未知命令：' + cmd);
        } catch (e) {
          add('err', '控制台失败：' + String((e && e.message) || e));
        }
      }
    }

    bar.querySelector('[data-act=clear]').onclick = clearScreen;
    draw();
  };
})();
