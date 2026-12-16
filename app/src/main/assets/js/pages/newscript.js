(function () {
  function renderNewScript(root, params) {
    ensureStyles();
    root.innerHTML = '';

    const W = {
      step: 1,
      type: 'rule',
      name: '',
      id: '',
      idManual: false,
      site: '',
      icon: '🔥',
      group: '',
      uaPreset: '默认（跟随全局）',
      uaCustom: '',
      referer: '',
      enc: 'utf-8',
      rule: emptyRule(),
      code: '',
      result: null
    };
    let killed = false;
    let lastStep = 0;
    let wizEd = null;
    let wizShell = null;

    const page = document.createElement('div');
    page.className = 'd1-wizpage';
    root.appendChild(page);
    const bar = Kit.topbar({ title: '新建脚本' });
    page.appendChild(bar);
    const scroll = document.createElement('div');
    scroll.className = 'd1-wizbody';
    page.appendChild(scroll);
    const foot = document.createElement('div');
    foot.className = 'd1-stepbar';
    page.appendChild(foot);

    function setTitle() {
      const t = $('.tt', bar);
      if (!t) return;
      const stepTxt = W.step === 1 ? '选择类型' : (W.step === 2 ? '基本信息' :
        (W.type === 'rule' ? '规则' : (W.type === 'js' ? 'JavaScript' : 'Python')));
      t.innerHTML = esc(W.step === 1 ? '新建脚本' : '新建 · ' + W.step + '/3') + '<small>' + esc(stepTxt) + '</small>';
    }

    function field(key, label, value, ph, mono) {
      return '<div class="d1-field"><div class="lb">' + label + '</div>' +
        '<input data-f="' + key + '" class="' + (mono ? 'mono' : '') + '" value="' + esc(value) +
        '" placeholder="' + esc(ph) + '" spellcheck="false" autocomplete="off" autocapitalize="off"></div>';
    }

    /* ---------- ID 规则 ---------- */
    function idTaken(v) {
      if (!v) return false;
      if (DB.site(v)) return true;
      return Object.prototype.hasOwnProperty.call(Engine.builtin, v);
    }
    function idError(v) {
      const v2 = String(v || '').trim();
      if (!v2) return '请填写 ID';
      if (!/^[a-z][a-z0-9_]{2,31}$/.test(v2)) return 'ID 需字母开头，3–32 位小写字母/数字/下划线';
      if (idTaken(v2)) return 'ID 已存在，请换一个';
      return '';
    }
    function slugBase(name) {
      let s = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
      if (!s) s = 'site';
      if (!/^[a-z]/.test(s)) s = 's' + s;
      if (s.length < 3) s = (s + '_site').slice(0, 32);
      return s.replace(/_+$/, '') || 'site';
    }
    function makeId(name) {
      const base = slugBase(name);
      if (!idError(base)) return base;
      for (let n = 2; n < 100; n++) {
        const id = base.slice(0, 29) + '_' + n;
        if (!idError(id)) return id;
      }
      return base;
    }

    /* ---------- 第 1 步：类型 ---------- */
    /* 交互审核：向导填到一半按返回会直接丢弃，没有任何提示。这里拦一次。 */
  window.__pageBack = function () {
    /* 只在向导是本页栈顶时生效（R-04：之前不判断，保存后随便哪个页面返回都弹这个框） */
    try {
      const st = (App.stacks && App.stacks[App.tab] || []);
      const top = st[st.length - 1];
      /* 不是栈顶就放行，但**不要清掉自己**——清掉后再回到向导就没有返回拦截了。 */
      if (!top || top.name !== 'newscript') return false;
    } catch (e) { }
    let filled = false;
    try {
      if (W.step >= 2) filled = true;
      const nm = document.querySelector('#nsName, [data-f="name"], input[name="name"]');
      if (nm && String(nm.value || '').trim()) filled = true;
    } catch (e) { }
    if (!filled) return false;
    UI.dialog({
      title: '放弃这次新建？', msg: '已经填写的内容还没有保存。', okText: '放弃', cancelText: '继续填写', danger: true,
      onOk: function () { window.__pageBack = null; App.back(); }
    });
    return true;
  };

  /* 0.8.1：一键生成多文件模板（目录结构 + 入口 + 示例），直接进编辑器。 */
  function openTemplate(kind) {
    const IP = window.ImportPack;
    if (!IP || typeof IP.template !== 'function') { UI.toast('模板不可用（import-pack.js 未加载）'); return; }
    const t = IP.template(kind);
    if (!t) { UI.toast('未知模板：' + kind); return; }
    const built = IP.siteFromFiles({ name: t.name, site: t.site, icon: t.icon, group: t.group, type: t.type, folders: t.folders },
      t.files, t.entry, t.type);
    if (!built || !built.ok) { UI.toast('模板校验失败：' + ((built && built.error) || '未知错误')); return; }
    const id = makeId(t.name);
    const draft = Object.assign({}, built.record, {
      id: id,
      name: t.name,
      site: t.site,
      icon: t.icon,
      group: t.group,
      type: t.type,
      enabled: false,
      folders: t.folders,
      files: built.files,
      entry: built.entry,
      script: built.record.script
    });
    W.id = id;
    W.step = 2;
    App.go('scriptEdit', { id: id, draftSite: draft });
  }

  function renderStep1() {
      const types = [
        ['rule', '📋', '硬解规则', '填选择器即可，不用写代码（默认）'],
        ['js', '📜', 'JavaScript', '写解析函数，需要会 JS'],
        ['py', '🐍', 'Python', (window.Py && Py.available()) ? ('内置 CPython ' + (Py.versionText() || '') + '，可执行') : '当前包未内置 Python'],
        ['py-pkg', '📦', 'Python 多级包模板', 'backend/ + frontend/ + index.py 一键生成'],
        ['js-multi', '🧩', 'JS 多文件模板', 'index.js + lib/ + views/ 一键生成'],
        ['import', '⤓', '导入现成脚本', 'URL / 剪贴板 / 文件 / zip，兼容多文件包']
      ];
      scroll.innerHTML = '';
      scroll.appendChild(Kit.el('div', 'd1-note', { text: '三步新建：① 类型 → ② 基本信息 → ③ 规则/代码 → 保存并启用。' }));
      const box = Kit.el('div', 'd1-types');
      types.forEach(function (t) {
        const card = Kit.el('div', 'd1-type' + (t[0] !== 'import' && W.type === t[0] ? ' on' : ''));
        card.dataset.type = t[0];
        card.appendChild(Kit.el('div', 'd1-type-i', { text: t[1] }));
        const b = Kit.el('div', 'd1-type-body');
        b.appendChild(Kit.el('div', 'd1-type-n', { text: t[2] }));
        b.appendChild(Kit.el('div', 'd1-type-d', { text: t[3] }));
        card.appendChild(b);
        card.addEventListener('click', function () {
          if (t[0] === 'import') { openImportSheet(); return; }
          if (t[0] === 'py-pkg' || t[0] === 'js-multi') { openTemplate(t[0]); return; }
          const changed = W.type !== t[0];
          W.type = t[0];
          if (changed && t[0] === 'js') W.code = Engine.template('js');
          if (changed && t[0] === 'py') W.code = Engine.template('py');
          W.step = 2;
          render();
        });
        box.appendChild(card);
      });
      scroll.appendChild(box);
      scroll.appendChild(Kit.el('div', 'd1-note', {
        text: '硬解规则 90% 的站点够用；JS 适合需要逻辑判断的站点；Python 使用内置 CPython（支持 pip 装包）。导入兼容海阔视界 JSON（含 name/site/list）。'
      }));
    }

    /* ---------- 第 2 步：基本信息 ---------- */
    function renderStep2() {
      const ie = idError(W.id);
      scroll.innerHTML = '';
      scroll.appendChild(Kit.el('div', 'd1-note', { text: 'ID 建后不可改；只能小写字母、数字、下划线，3–32 位，首位必须是字母。' }));

      function inputField(key, label, value, ph, mono) {
        const f = Kit.el('div', 'd1-field');
        f.appendChild(Kit.el('div', 'lb', { html: label }));
        const input = Kit.input({ value: value, placeholder: ph });
        input.dataset.f = key;
        if (mono) input.classList.add('mono');
        f.appendChild(input);
        return f;
      }

      const nameRows = Kit.el('div', 'rows');
      nameRows.appendChild(inputField('name', '名称 <b class="d1-req">*</b>', W.name, '必填，如 示例站点', false));
      nameRows.appendChild(inputField('id', 'ID', W.id, 'demo_site', true));
      scroll.appendChild(nameRows);
      const hint = Kit.el('div', 'd1-hint', { text: ie });
      hint.id = 'idHint';
      if (!ie) hint.style.display = 'none';
      scroll.appendChild(hint);

      const siteRows = Kit.el('div', 'rows');
      siteRows.appendChild(inputField('site', '站点地址 <b class="d1-req">*</b>', W.site, 'https://example.com', true));
      scroll.appendChild(siteRows);

      const iconRows = Kit.el('div', 'rows');
      iconRows.appendChild(Kit.el('div', 'grp', { text: '图标' }));
      const emojiWrap = Kit.el('div', 'd1-emoji');
      EMOJIS.forEach(function (e) {
        const b = Kit.el('b', W.icon === e ? 'on' : '', { text: e });
        b.dataset.e = e;
        emojiWrap.appendChild(b);
      });
      iconRows.appendChild(emojiWrap);
      scroll.appendChild(iconRows);

      const groupRows = Kit.el('div', 'rows');
      groupRows.appendChild(Kit.el('div', 'grp', { text: '分组' }));
      groupRows.appendChild(inputField('group', '分组', W.group, '影视 / 漫画 / 图站', false));
      scroll.appendChild(groupRows);

      const uaRows = Kit.el('div', 'rows');
      uaRows.appendChild(Kit.el('div', 'grp', { text: '请求头' }));
      const uaField = Kit.el('div', 'd1-field');
      uaField.appendChild(Kit.el('div', 'lb', { text: 'User-Agent' }));
      const uaSel = Kit.el('div', 'd1-select', { html: esc(W.uaPreset) + '<span>›</span>' });
      uaSel.id = 'uaSel';
      uaField.appendChild(uaSel);
      uaRows.appendChild(uaField);
      if (W.uaPreset === '自定义') uaRows.appendChild(inputField('uaCustom', 'UA 值', W.uaCustom, 'Mozilla/5.0 …', true));
      uaRows.appendChild(inputField('referer', 'Referer', W.referer, '留空 = 同站点', true));
      const encField = Kit.el('div', 'd1-field');
      encField.appendChild(Kit.el('div', 'lb', { text: '编码' }));
      const encSeg = Kit.el('div', 'seg');
      [['utf-8', 'UTF-8'], ['gbk', 'GBK']].forEach(function (e) {
        const b = Kit.el('b', W.enc === e[0] ? 'on' : '', { text: e[1] });
        b.dataset.enc = e[0];
        encSeg.appendChild(b);
      });
      encField.appendChild(encSeg);
      uaRows.appendChild(encField);
      scroll.appendChild(uaRows);
      scroll.appendChild(Kit.el('div', 'd1-note', {
        text: 'UA / Referer 会写入站点配置并在请求时带上；编码会写入站点配置，网络层按 HTTP charset / meta / UTF-8→GBK 自动兜底。'
      }));
      bindStep2();
    }

    function bindStep2() {
      $$('input[data-f]', scroll).forEach(function (el) {
        const key = el.dataset.f;
        el.addEventListener('input', function () {
          W[key] = el.value;
          if (key === 'name' && !W.idManual) {
            W.id = makeId(el.value);
            const idEl = $('input[data-f="id"]', scroll);
            if (idEl) idEl.value = W.id;
          }
          if (key === 'id') W.idManual = true;
          if (key === 'id' || key === 'name') {
            const hint = $('#idHint', scroll);
            const e = idError(W.id);
            if (hint) {
              hint.textContent = e;
              hint.style.display = e ? 'block' : 'none';
            }
          }
        });
      });
      $$('[data-e]', scroll).forEach(function (el) {
        el.onclick = function () {
          W.icon = el.dataset.e;
          $$('[data-e]', scroll).forEach(function (x) { x.classList.toggle('on', x === el) });
        };
      });
      const uaSel = $('#uaSel', scroll);
      if (uaSel) uaSel.onclick = openUASheet;
      $$('[data-enc]', scroll).forEach(function (el) {
        el.onclick = function () {
          W.enc = el.dataset.enc;
          $$('[data-enc]', scroll).forEach(function (x) { x.classList.toggle('on', x === el) });
        };
      });
    }

    function openUASheet() {
      let h = '<div class="d1-sheet-h">User-Agent</div><div class="rows">';
      for (let i = 0; i < UAS.length; i++) {
        const u = UAS[i];
        h += '<div class="row tap" data-ua="' + i + '"><div class="t"><div class="nm">' + esc(u.label) + '</div>' +
          (u.val ? '<div class="ds mono">' + esc(shorten(u.val, 70)) + '</div>' : '<div class="ds">不覆盖全局 UA</div>') +
          '</div><div class="v">' + (W.uaPreset === u.label ? '✓' : '') + '</div></div>';
      }
      h += '<div class="row tap" data-ua="custom"><div class="t"><div class="nm">自定义…</div>' +
        '<div class="ds">手动输入 UA 字符串</div></div><div class="arw">›</div></div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-ua]', pb).forEach(function (el) {
            el.onclick = function () {
              const k = el.dataset.ua;
              UI.closeSheet();
              W.uaPreset = k === 'custom' ? '自定义' : UAS[parseInt(k, 10)].label;
              render();
            };
          });
        }
      });
    }

    function openCodeDraft() {
      const id = W.id || makeId(W.name);
      W.id = id;
      const draftSite = {
        id: id, name: W.name, site: normSite(W.site), icon: W.icon || '🌐',
        group: String(W.group || '').trim(), type: W.type, enabled: false,
        script: cleanText(W.code || Engine.template(W.type)), encoding: W.enc
      };
      W.step = 2;                 // 返回时回到“基本信息”，不是退出
      App.go('scriptEdit', { id: id, draftSite: draftSite });
    }

    function nextFromBasic() {
      const name = String(W.name || '').trim();
      W.name = name;
      if (!name) {
        UI.toast('名称必填');
        const el = $('input[data-f="name"]', scroll);
        if (el) el.focus();
        return;
      }
      const dup = DB.nameTaken ? DB.nameTaken(name, W.id) : null;
      if (dup) {
        UI.toast('站点名称已存在：' + String(dup.name || dup.id));
        const el = $('input[data-f="name"]', scroll);
        if (el) { el.focus(); el.select && el.select(); }
        return;
      }
      if (!normSite(W.site)) {
        UI.toast('站点地址需 http(s)');
        const el = $('input[data-f="site"]', scroll);
        if (el) el.focus();
        return;
      }
      if (!W.id) W.id = makeId(name);
      const e = idError(W.id);
      if (e) {
        UI.toast('ID 需修改');
        const hint = $('#idHint', scroll);
        if (hint) {
          hint.textContent = e;
          hint.style.display = 'block';
        }
        return;
      }
      if (W.type === 'js' || W.type === 'py') {
        openCodeDraft();
        return;
      }
      W.step = 3;
      render();
    }

    /* ---------- 第 3 步：规则 / 代码 ---------- */
    const RULE_FIELDS = [
      ['list.container', '列表容器', '可留空（用「每一项」即可）'],
      ['list.item', '每一集', 'li'],
      ['list.title', '标题', 'h3'],
      ['list.pic', '封面', 'img'],
      ['list.url', '链接', 'a']
    ];
    const RULE_FIELDS2 = [
      ['detail.title', '详情标题', 'h1'],
      ['detail.playRe', '播放正则', 'm3u8\\?url=([^&]+)'],
      ['search.template', '搜索模板', 'https://example.com/search?q=**'],
      ['page.param', '分页参数', 'page']
    ];

    function ruleSources() { try { return DB._get('ruleSources', []) || []; } catch (e) { return []; } }
    function ruleCache() { try { return DB._get('ruleCache', {}) || {}; } catch (e) { return {}; } }

    function openRuleTemplates() {
      const presets = [
        { n: '通用列表', d: 'li + h3 + a + img，适合大多数列表页', l: { item: 'li', title: 'h3', url: 'a', pic: 'img' } },
        { n: 'WordPress 博客', d: 'article + h2 + a + img', l: { item: 'article', title: 'h2', url: 'a', pic: 'img' } },
        { n: 'Discuz 论坛', d: '主题表格 + a.xst', l: { item: 'tbody[id^="normalthread_"]', title: 'a.xst', url: 'a.xst', pic: 'img' } },
        { n: '静态博客', d: '.post + h2 + a', l: { item: '.post', title: 'h2', url: 'a', pic: 'img' } },
        { n: '视频卡片', d: '.item + .title + a + img', l: { item: '.item', title: '.title', url: 'a', pic: 'img' } }
      ];
      try {
        if (window.Packs && Packs.parserTemplates) Packs.parserTemplates().forEach(function (t) {
          presets.push({ n: t.name, d: t.desc || ('来自扩展包 ' + t.pack), l: (t.rule && t.rule.list) || {}, rule: t.rule });
        });
      } catch (e) { }
      var cache = ruleCache();
      ruleSources().forEach(function (src) {
        var c = cache[src.url];
        if (!c || !c.items) return;
        c.items.forEach(function (t) {
          if (t && t.rule && t.rule.list) presets.push({ n: (t.name || '在线模板'), d: (t.desc || '') + ' · ' + src.url, l: t.rule.list, rule: t.rule });
        });
      });
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">规则模板</div>' +
        '<div class="d1-note">先套模板，再按站点实际结构改选择器；保存后是本地 JSON。在线源只缓存模板，不执行远程代码。</div><div class="rows">' +
        presets.map((p, i) => '<div class="row tap" data-tpl="' + i + '"><div class="t"><div class="nm">' + esc(p.n) +
          '</div><div class="ds">' + esc(p.d) + '</div></div><div class="arw">＋</div></div>').join('') +
        '</div><div class="rows"><div class="row tap" data-rulesrc><div class="t"><div class="nm">在线规则源</div>' +
        '<div class="ds">管理订阅 URL · 已配置 ' + ruleSources().length + ' 个</div></div><div class="arw">›</div></div></div></div>', {
        onOpen: function (pb) {
          $$('[data-tpl]', pb).forEach(function (el) {
            el.onclick = function () {
              const p = presets[+el.dataset.tpl];
              W.rule = p.rule ? Object.assign({}, p.rule) : Object.assign({}, W.rule || emptyRule());
              W.rule.list = Object.assign({}, W.rule.list || {}, p.l);
              UI.closeSheet();
              renderStep3();
              UI.toast('已套用：' + p.n);
            };
          });
          var rs = $('[data-rulesrc]', pb);
          if (rs) rs.onclick = function () { UI.closeSheet(); openRuleSources(); };
        }
      });
    }

    function openRuleSources() {
      var list = ruleSources();
      var cache = ruleCache();
      var h = '<div class="d1-pad"><div class="d1-sheet-h">在线规则源</div>' +
        '<div class="d1-note">JSON 格式：[{"name":"…","desc":"…","rule":{"list":{...}}}] 或 {"templates":[...]}。只取数据，不执行远程脚本。</div>';
      if (list.length) {
        h += '<div class="rows">' + list.map(function (s, i) {
          var c = cache[s.url] || {};
          return '<div class="row"><div class="t"><div class="nm mono lines2">' + esc(s.url) + '</div>' +
            '<div class="ds">' + (c.items ? ('已缓存 ' + c.items.length + ' 个模板 · ' + (c.at ? new Date(c.at).toLocaleString() : '')) : '未拉取') + '</div></div>' +
            '<div class="arw" data-src-refresh="' + i + '">⟳</div><div class="arw" data-src-del="' + i + '">🗑</div></div>';
        }).join('') + '</div>';
      } else {
        h += '<div class="d1-note">还没有规则源。</div>';
      }
      h += '<div class="d1-pad"><input class="input" data-src-url placeholder="https://example.com/rules.json">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>关闭</button><button class="btn pri" data-src-add>添加并拉取</button></div></div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-src-add]', pb).onclick = function () {
            var u = String($('[data-src-url]', pb).value || '').trim();
            if (!/^https?:\/\//i.test(u)) { UI.toast('请输入 http(s) URL'); return }
            if (list.some(function (x) { return x.url === u; })) { UI.toast('已存在'); return }
            list.push({ url: u, at: Date.now() });
            DB._set('ruleSources', list);
            fetchSource(u, function () { UI.closeSheet(); openRuleSources(); });
          };
          $$('[data-src-refresh]', pb).forEach(function (el) {
            el.onclick = function () { var s = list[+el.dataset.srcRefresh]; if (s) fetchSource(s.url, function () { UI.closeSheet(); openRuleSources(); }); };
          });
          $$('[data-src-del]', pb).forEach(function (el) {
            el.onclick = function () {
              list.splice(+el.dataset.srcDel, 1);
              DB._set('ruleSources', list);
              UI.closeSheet(); openRuleSources();
            };
          });
        }
      });
    }

    var RULE_PUB = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlBV+B3naHspDIwuG0nd7EkT+l6IAbB7I7Ovee/7fbN8TAb0uxUfZh/Px6ks32WtaEScEOGTMIPy3xKysCW5daCshAPlUM2gNQy+B/Cmcjrfubjm3koFK2erX1ZzaJUAK1G+H8uyCCvV9KSp9z40M6HjLf4y0FjIhxains0DzeZtEpAJZMmncmO1XvyoJsUu3YcNaiohTpl3RiPyWg6ftn2nxCWUiNfmkioSSFxvM84SnhuWK9JTijmJmdTzv0Lt/WNh3K4+CiJ0jKQNsnPXgRouMDJUuWIIPzLi4//+pfGHo8Mxz3aFN+MVNb90PrCOevAaz4+Y/7VgCuHkkSYyU+QIDAQAB';
  function verifyRulePayload(payload, sig) {
    try {
      var bin = atob(RULE_PUB), buf = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      return crypto.subtle.importKey('spki', buf, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']).then(function (key) {
        var sb = atob(sig), sbuf = new Uint8Array(sb.length);
        for (var j = 0; j < sb.length; j++) sbuf[j] = sb.charCodeAt(j);
        return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sbuf, new TextEncoder().encode(payload));
      });
    } catch (e) { return Promise.resolve(false); }
  }

  function fetchSource(url, done) {
      UI.toast('正在拉取…');
      Promise.resolve(Net.request('GET', url)).then(function (r) {
        if (!r) { UI.toast('拉取失败：网络错误'); return; }
        if (r.status && r.status >= 400) { UI.toast('拉取失败：HTTP ' + r.status); return; }
        var txt = r.txt || r.text || '';
        var obj;
        try { obj = JSON.parse(txt); } catch (e) { UI.toast('不是合法 JSON'); return; }
        function accept(srcObj, verified) {
          var items = Array.isArray(srcObj) ? srcObj : (srcObj.templates || srcObj.rules || []);
          if (!Array.isArray(items)) { UI.toast('缺少 templates/rules'); return; }
          items = items.filter(function (t) { return t && t.rule && t.rule.list; });
          if (!items.length) { UI.toast('没有可用模板（需要 rule.list）'); return; }
          var c = ruleCache();
          c[url] = { at: Date.now(), items: items, verified: !!verified };
          DB._set('ruleCache', c);
          UI.toast((verified ? '签名校验通过，' : '未签名源，') + '已缓存 ' + items.length + ' 个模板');
          if (done) done();
        }
        if (obj && obj.sig) {
          if (!obj.payload) { UI.toast('签名源缺少 payload'); return; }
          verifyRulePayload(obj.payload, obj.sig).then(function (ok) {
            if (!ok) { UI.toast('规则源签名无效，已拒绝'); return; }
            var parsed;
            try { parsed = JSON.parse(obj.payload); } catch (e) { UI.toast('签名 payload 不是 JSON'); return; }
            accept(parsed, true);
          });
          return;
        }
        accept(obj, false);
      }, function (e) { UI.toast('拉取失败：' + (e.message || e)); });
    }

    function openRuleImport() {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">导入规则 JSON</div>' +
        '<div class="d1-note">粘贴规则 JSON（或海阔格式对象）：至少含 list.item 与 list.url。</div>' +
        '<textarea class="input" rows="8" data-rule-json placeholder="{&quot;list&quot;:{...}}"></textarea>' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>导入</button></div></div>', {
        onOpen: function (pb) {
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-ok]', pb).onclick = function () {
            let obj;
            try { obj = JSON.parse($('[data-rule-json]', pb).value || '{}') } catch (e) { UI.toast('JSON 解析失败'); return }
            if (!obj || typeof obj !== 'object' || !obj.list) { UI.toast('规则缺少 list'); return }
            W.rule = obj;
            UI.closeSheet(); renderStep3(); UI.toast('规则已导入');
          };
        }
      });
    }

    function renderRuleStep() {
      scroll.innerHTML = '';
      const top = Kit.el('div', 'd1-steprow');
      top.style.padding = '0 var(--pad) var(--s2)';
      top.appendChild(Kit.button({ label: '规则模板', variant: 'ghost', onClick: openRuleTemplates }));
      top.appendChild(Kit.button({ label: '导入规则 JSON', variant: 'ghost', onClick: openRuleImport }));
      scroll.appendChild(top);
      scroll.appendChild(Kit.el('div', 'd1-note', {
        text: '选择器用 CSS 语法；容器 + 每一项 决定列表，子选择器在每一项内部取值。'
      }));

      function fieldNode(spec, sectionRows) {
        const f = Kit.el('div', 'd1-field');
        f.appendChild(Kit.el('div', 'lb', { html: spec[1] }));
        const input = Kit.input({ value: getPath(W.rule, spec[0]), placeholder: spec[2] || '' });
        input.dataset.f = spec[0];
        input.classList.add('mono');
        input.addEventListener('input', function () {
          setPath(W.rule, spec[0], input.value);
          const ex = $('#expr', scroll);
          if (ex) ex.textContent = '等价表达式：' + (exprOf(W.rule) || '（填完选择器后生成）');
        });
        f.appendChild(input);
        sectionRows.appendChild(f);
      }

      const listRows = Kit.el('div', 'rows');
      listRows.appendChild(Kit.el('div', 'grp', { text: '列表规则' }));
      RULE_FIELDS.forEach(function (spec) { fieldNode(spec, listRows); });
      scroll.appendChild(listRows);

      const expr = Kit.el('div', 'd1-expr', { text: '等价表达式：' + (exprOf(W.rule) || '（填完选择器后生成）') });
      expr.id = 'expr';
      scroll.appendChild(expr);

      const detailRows = Kit.el('div', 'rows');
      detailRows.appendChild(Kit.el('div', 'grp', { text: '详情与搜索' }));
      RULE_FIELDS2.forEach(function (spec) { fieldNode(spec, detailRows); });
      scroll.appendChild(detailRows);

      const test = Kit.el('div');
      test.id = 'testres';
      if (W.result) test.innerHTML = W.result.html;
      scroll.appendChild(test);
      scroll.appendChild(Kit.el('div', 'd1-note', {
        text: '规则执行器已接入（JS 端 DOMParser + CSS 选择器）：本页「自动识别 / 测试抓取」只用浏览器做前端预览，保存下来的是 JSON 规则源码。'
      }));
    }

    function renderCodeStep(kind) {
      if (wizEd) { try { wizEd.destroy(); } catch (e) { } wizEd = null; }
      const pyOk = !!(window.Py && Py.available());
      scroll.innerHTML = '';
      if (kind === 'js' || (kind === 'py' && pyOk)) {
        scroll.appendChild(Kit.el('div', 'd1-note', {
          text: kind === 'py'
            ? ('Python ' + (Py.versionText() || '已内置') + '：可编辑、语法检查、测试抓取、保存并启用。')
            : 'JavaScript 脚本：必须提供 parse(url, html)，返回 docs/02 的结构。已预填模板。'
        }));
        const host = Kit.el('div', 'wiz-ce');
        host.id = 'wizEd';
        scroll.appendChild(host);
        const test = Kit.el('div');
        test.id = 'testres';
        if (W.result) test.innerHTML = W.result.html;
        scroll.appendChild(test);
        scroll.appendChild(Kit.el('div', 'd1-note', {
          text: '保存前会做语法检查；“测试抓取”会真实抓取首页并执行当前脚本。'
        }));
      } else {
        scroll.appendChild(Kit.el('div', 'd1-warn', {
          text: '当前安装包没有内置 Python（需要 with-python 包）：只能保存源码，不能执行或测试。'
        }));
        scroll.appendChild(Kit.el('pre', 'd1-codebox d1-codebox-pre', { text: W.code || Engine.template('py') }));
        scroll.appendChild(Kit.el('div', 'd1-note', {
          text: '保存后作为 .py 源码入库；安装内置 Python 的包后即可执行。'
        }));
      }
      if (kind === 'js' || (kind === 'py' && pyOk)) {
        const host = $('#wizEd', scroll);
        if (!host) return;
        if (window.EditorShell) {
          if (wizShell) { try { wizShell.destroy(); } catch (e) { } }
          wizShell = window.EditorShell(host, {
            value: W.code,
            lang: kind === 'py' ? 'py' : 'js',
            filename: kind === 'py' ? 'main.py' : 'index.js',
            draftKey: 'wizard-' + W.type,
            onChange: function (v) { W.code = v; },
            onAutoSave: function (v) { W.code = v; },
            onSave: function () { saveNew(); }
          });
          wizEd = wizShell.editor;
        } else if (window.CodeEditor) {
          try {
            wizEd = window.CodeEditor(host, {
              value: W.code, lang: kind === 'py' ? 'py' : 'js',
              onChange: function (v) { W.code = v }
            });
          } catch (e) { Log.err('向导编辑器初始化失败: ' + e.message) }
        }
      }
    }

    function renderStep3() {
      if (W.type === 'rule') renderRuleStep();
      else if (W.type === 'js') renderCodeStep('js');
      else renderCodeStep('py');
    }

    /* ---------- 底部操作条 ---------- */
    function renderFoot() {
      if (W.step === 1) { foot.innerHTML = ''; return; }
      foot.innerHTML = '';
      if (W.step === 2) {
        const row = Kit.el('div', 'd1-steprow');
        row.appendChild(Kit.button({ label: '上一步', variant: 'ghost back', onClick: function () { W.step = 1; render(); } }));
        row.appendChild(Kit.button({ label: '下一步', variant: 'pri', onClick: nextFromBasic }));
        foot.appendChild(row);
        return;
      }
      if (W.type !== 'py' || (window.Py && Py.available())) {
        const row = Kit.el('div', 'd1-steprow');
        if (W.type === 'rule') row.appendChild(Kit.button({ label: '✓ 自动识别', variant: 'ghost', onClick: autoGuess }));
        row.appendChild(Kit.button({ label: '▶ 测试抓取', variant: 'ghost', onClick: testFetch }));
        foot.appendChild(row);
      }
      const row2 = Kit.el('div', 'd1-steprow');
      row2.appendChild(Kit.button({ label: '上一步', variant: 'ghost back', onClick: function () { W.step = 2; render(); } }));
      row2.appendChild(Kit.button({ label: '保存并启用', variant: 'pri', onClick: saveNew }));
      foot.appendChild(row2);
    }

    function render() {
      const changed = lastStep !== W.step;
      lastStep = W.step;
      setTitle();
      if (W.step === 1) renderStep1();
      else if (W.step === 2) renderStep2();
      else renderStep3();
      renderFoot();
      if (changed) scroll.scrollTop = 0;
    }

    /* ---------- 抓取 / 自动识别 / 测试 ---------- */
    function wizHeaders() {
      const h = {};
      const ua = uaOfPreset(W.uaPreset, W.uaCustom);
      if (ua) h['User-Agent'] = ua;
      if (String(W.referer || '').trim()) h['Referer'] = String(W.referer).trim();
      return h;
    }
    async function fetchPage(url) {
      if (!url) throw new Error('站点地址为空');
      if (navigator.onLine === false) throw new Error('网络不可用，请检查网络后重试');
      let html;
      try {
        html = await Net.get(url, { headers: wizHeaders() });
      } catch (e) {
        throw new Error('抓取失败：' + (e && e.message ? e.message : e) +
          '（无 Java 桥时浏览器受跨域限制；代理 / DoH 未配置也会失败）');
      }
      if (!html || !String(html).trim()) throw new Error('抓取失败：返回内容为空');
      return html;
    }
    function setTest(html) {
      W.result = { html: html };
      const box = $('#testres', scroll);
      if (box) box.innerHTML = html;
    }
    function testBox(title, inner) {
      return '<div class="d1-test"><div class="d1-test-h">' + esc(title) + '</div>' +
        '<div class="d1-test-b">' + inner + '</div></div>';
    }
    function hrefShape(href, base) {
      const h = String(href || '').trim();
      if (!h || h === '#' || /^(javascript|mailto|tel):/i.test(h)) return '';
      let u;
      try { u = new URL(h, base) } catch (e) { return '' }
      let baseOrigin = '';
      try { baseOrigin = new URL(base).origin } catch (e) { return '' }
      if (u.origin !== baseOrigin) return '';
      const segs = u.pathname.split('/').filter(function (s) { return s !== '' });
      if (!segs.length) return '';
      const shape = segs.map(function (s) { return /^[0-9a-zA-Z_-]{6,}$/.test(s) ? '*' : s }).join('/');
      return '/' + shape;
    }
    function selectorOf(el) {
      if (!el || !el.tagName) return '';
      const id = el.getAttribute ? el.getAttribute('id') : '';
      if (id && /^[A-Za-z][\w-]*$/.test(id)) return '#' + id;
      const cls = (el.getAttribute ? el.getAttribute('class') : '') || '';
      const parts = String(cls).split(/\s+/);
      for (let i = 0; i < parts.length; i++) {
        if (/^[A-Za-z_][\w-]*$/.test(parts[i])) return '.' + parts[i];
      }
      return el.tagName.toLowerCase();
    }
    /* 取列表里出现频率 ≥90% 的一个安全 class，用于把「每一项」收紧 */
    function stableClass(list) {
      if (!list.length) return '';
      const first = String(list[0].getAttribute('class') || '').split(/\s+/);
      let best = '';
      for (let i = 0; i < first.length; i++) {
        const c = first[i];
        if (!/^[A-Za-z_][\w-]*$/.test(c)) continue;
        let n = 0;
        for (let j = 0; j < list.length; j++) {
          const cls = String(list[j].getAttribute('class') || '').split(/\s+/);
          if (cls.indexOf(c) >= 0) n++;
        }
        if (n >= list.length * 0.9) { best = c; break }
      }
      return best;
    }
    /* 启发式：取出现次数最多的 a[href] 路径模式 + 其内部 h3；失败给原因，不假成功
       实测（fixtures/home.html）卡片本身就是 <a>，所以先判断「每一项」是不是 a 自己。 */
    function guessRule(html, pageUrl) {
      let doc;
      try { doc = new DOMParser().parseFromString(html, 'text/html') } catch (e) { return { ok: false, reason: 'HTML 解析失败：' + e.message } }
      const anchors = Array.prototype.slice.call(doc.querySelectorAll('a[href]'));
      if (!anchors.length) return { ok: false, reason: '页面里没有 <a href> 链接，无法猜列表结构' };
      const groups = {};
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        if (a.closest && a.closest('nav,header,footer')) continue;
        const s = hrefShape(a.getAttribute('href'), pageUrl);
        if (!s) continue;
        if (!groups[s]) groups[s] = [];
        groups[s].push(a);
      }
      let best = '', bestN = 0;
      Object.keys(groups).forEach(function (k) {
        if (groups[k].length > bestN) { bestN = groups[k].length; best = k }
      });
      if (!best || bestN < 3) {
        return { ok: false, reason: '没有找到重复出现的站内链接结构（最多只有 ' + bestN + ' 个同构链接），无法自动识别' };
      }
      const shapeGroup = groups[best];
      const withHead = shapeGroup.filter(function (a) { return !!a.querySelector('h3') });
      const useSub = withHead.length >= Math.max(3, Math.floor(shapeGroup.length * 0.4)) ? withHead : shapeGroup;

      /* 每一项：优先认为是 a 自己（卡片是链接），否则取统一父元素 */
      const headCount = useSub.filter(function (a) { return !!a.querySelector('h3') }).length;
      let unitIsAnchor = headCount >= useSub.length * 0.6;
      let units = [];
      let item = '';
      let container = '';

      function anchorSelector() {
        const cls = stableClass(useSub);
        /* 用形状里的固定前缀收紧为 href 前缀选择器（相对与绝对链接都支持） */
        const firstHref = String(useSub[0].getAttribute('href') || '');
        const star = String(best).indexOf('*');
        const literal = star >= 0 ? String(best).slice(0, star) : '';
        let prefix = '';
        if (literal) {
          if (firstHref.indexOf(literal) === 0) prefix = literal;
          else {
            const m = firstHref.match(/^([a-z]+:\/\/[^/]+)/i);
            if (m && firstHref.slice(m[1].length).indexOf(literal) === 0) prefix = m[1] + literal;
          }
          if (prefix) {
            for (let i = 0; i < useSub.length; i++) {
              if (String(useSub[i].getAttribute('href') || '').indexOf(prefix) !== 0) { prefix = ''; break }
            }
          }
        }
        let sel = 'a' + (cls ? '.' + cls : '') + (prefix ? '[href^="' + prefix + '"]' : '');
        try {
          if (doc.querySelectorAll(sel).length > useSub.length * 3.5) {
            sel = 'a' + (prefix ? '[href^="' + prefix + '"]' : '');
            if (doc.querySelectorAll(sel).length > useSub.length * 3.5) sel = 'a';
          }
        } catch (e) { }
        return sel;
      }

      if (unitIsAnchor) {
        units = useSub;
        item = anchorSelector();
      } else {
        const pTag = {};
        for (let i = 0; i < useSub.length; i++) {
          const p = useSub[i].parentElement;
          if (!p) continue;
          const t = p.tagName.toLowerCase();
          pTag[t] = (pTag[t] || 0) + 1;
        }
        let tag = '', tagN = 0;
        Object.keys(pTag).forEach(function (t) { if (pTag[t] > tagN) { tagN = pTag[t]; tag = t } });
        if (!tag || tagN < Math.max(3, Math.floor(useSub.length * 0.6))) {
          unitIsAnchor = true;
          units = useSub;
          item = anchorSelector();
        } else {
          units = useSub.map(function (a) { return a.parentElement }).filter(Boolean);
          item = tag;
          /* 容器：按「每一项的父元素」分簇，取最大簇；再用选择器在文档里回验是否命中该容器 */
          const clusters = {};
          const order = [];
          for (let i = 0; i < units.length; i++) {
            const p = units[i].parentElement;
            if (!p) continue;
            if (!clusters[p]) { clusters[p] = []; order.push(p) }
            clusters[p].push(units[i]);
          }
          let bestP = null, bestC = null;
          for (let i = 0; i < order.length; i++) {
            if (!bestC || clusters[order[i]].length > bestC.length) { bestP = order[i]; bestC = clusters[order[i]] }
          }
          if (bestP) {
            const sel = selectorOf(bestP);
            let hit = false;
            try {
              const cand = doc.querySelectorAll(sel);
              for (let i = 0; i < cand.length; i++) if (cand[i] === bestP) { hit = true; break }
            } catch (e) { }
            if (hit) container = sel;
            if (bestC && bestC.length < units.length * 0.5) {
              return { ok: false, reason: '找到 ' + bestN + ' 个同构链接，但它们的父元素不统一（可能不在同一列表里），无法确定「每一项」' };
            }
          }
        }
      }

      const ratio = function (sel) {
        let n = 0;
        for (let i = 0; i < units.length; i++) {
          try { if (units[i].querySelector(sel)) n++ } catch (e) { }
        }
        return n;
      };
      let title = '';
      if (ratio('h3') >= units.length * 0.5) title = 'h3';
      else if (ratio('h2') >= units.length * 0.5) title = 'h2';
      else if (ratio('h1') >= units.length * 0.5) title = 'h1';
      const pic = ratio('img') >= units.length * 0.5 ? 'img' : '';
      return {
        ok: true,
        count: useSub.length,
        shape: best,
        list: { container: container, item: item, title: title, pic: pic, url: 'a' }
      };
    }

    async function autoGuess() {
      const siteUrl = normSite(W.site);
      if (!siteUrl) { UI.toast('站点地址为空'); return }
      setTest(testBox('自动识别', '<span class="spin"></span> 正在抓取首页并分析结构…'));
      let html;
      try { html = await fetchPage(siteUrl) } catch (e) {
        if (!killed) setTest(testBox('自动识别失败', '<div class="d1-errtext">' + esc(e.message) + '</div>'));
        return;
      }
      if (killed) return;
      const g = guessRule(html, siteUrl);
      if (!g.ok) {
        setTest(testBox('自动识别失败', '<div class="d1-errtext">' + esc(g.reason) +
          '\n可手动填写选择器，再点「测试抓取」验证。</div>'));
        return;
      }
      W.rule.list.container = g.list.container;
      W.rule.list.item = g.list.item;
      W.rule.list.title = g.list.title;
      W.rule.list.pic = g.list.pic;
      W.rule.list.url = g.list.url;
      renderRuleStep();
      setTest(testBox('自动识别完成',
        '<div class="d1-okline">✓ 找到 ' + g.count + ' 个同构链接（路径模式 ' + esc(g.shape) + '）</div>' +
        '<div class="d1-meta">容器 <span class="mono">' + esc(g.list.container || '未猜（不需要）') + '</span> · 每一项 <span class="mono">' +
        esc(g.list.item || '(无)') + '</span> · 标题 <span class="mono">' + esc(g.list.title || '(无)') +
        '</span> · 封面 <span class="mono">' + esc(g.list.pic || '(无)') + '</span></div>' +
        '<div class="d1-note">这只是启发式猜测，不保证正确；请点「测试抓取」核对。详情 / 搜索选择器需要手动补。</div>'));
    }

    /* 解析结果摘要：按当前视图契约读数据（cards/items/groups/render/html/blocks/content）。 */
    function dataCards(data) {
      if (!data || typeof data !== 'object') return [];
      if (Array.isArray(data.cards)) return data.cards;
      if (Array.isArray(data.items)) return data.items;
      return [];
    }
    function dataGroups(data) {
      return (data && Array.isArray(data.groups)) ? data.groups : [];
    }
    function countCards(data) {
      if (!data || typeof data !== 'object') return 0;
      const cards = dataCards(data);
      if (cards.length) return cards.length;
      const groups = dataGroups(data);
      if (groups.length) {
        let n = 0;
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i] || {};
          n += Array.isArray(g.cards) ? g.cards.length : (Array.isArray(g.items) ? g.items.length : 0);
        }
        return n;
      }
      if (Array.isArray(data.blocks)) return data.blocks.length;
      if (typeof data.render === 'function' || data.content != null || (typeof data.html === 'string' && data.html.trim())) return 1;
      return 0;
    }
    function firstCards(data, n) {
      const out = [];
      const push = function (c) { if (c && out.length < n) out.push(c) };
      if (!data || typeof data !== 'object') return out;
      const cards = dataCards(data);
      for (let i = 0; i < cards.length; i++) push(cards[i]);
      if (out.length < n) {
        const groups = dataGroups(data);
        for (let i = 0; i < groups.length; i++) {
          const g = groups[i] || {};
          const cs = Array.isArray(g.cards) ? g.cards : (Array.isArray(g.items) ? g.items : []);
          for (let j = 0; j < cs.length; j++) push(cs[j]);
        }
      }
      if (!out.length && Array.isArray(data.blocks)) {
        for (let i = 0; i < data.blocks.length; i++) {
          const b = data.blocks[i] || {};
          push({ title: b.text || b.title || b.type || '组件' });
        }
      }
      if (!out.length && (typeof data.render === 'function' || data.content != null || data.html)) {
        push({ title: data.title || '页面' });
      }
      return out;
    }

    async function testFetch() {
      const pyOk = !!(window.Py && Py.available());
      if (W.type === 'py' && !pyOk) { UI.toast('当前包未内置 Python，无法测试'); return }
      const siteUrl = normSite(W.site);
      if (!siteUrl) { UI.toast('站点地址为空'); return }
      setTest(testBox('测试抓取', '<span class="spin"></span> 正在抓取 ' + esc(siteUrl) + ' …'));
      let html;
      try { html = await fetchPage(siteUrl) } catch (e) {
        if (!killed) setTest(testBox('测试失败', '<div class="d1-errtext">' + esc(e.message) + '</div>'));
        return;
      }
      if (killed) return;
      const t0 = Date.now();
      let data = null;
      let err = '';
      if (W.type === 'rule') {
        const out = previewRule(W.rule, html, siteUrl);
        if (out.error) err = out.error;
        else data = { title: '前端预览', cards: out.cards };
      } else if (W.type === 'py') {
        try {
          const chk = await Py.check(W.code);
          if (!chk.ok) err = 'Python 语法错误：' + (chk.error || chk.err || '');
          if (!err) {
            const put = await Py.put(W.id, W.code);
            if (!put.ok) err = '写入脚本失败：' + (put.error || put.err || '');
          }
          if (!err) {
            const r = await Py.dispatch(W.id, siteUrl, html);
            if (!r.ok) err = 'parse 执行失败：' + (r.err || '');
            else data = r.data;
          }
        } catch (e) { err = 'Python 执行失败：' + e.message }
      } else {
        let mod = null;
        try { mod = Engine.compile(W.code) } catch (e) { err = '编译失败：' + e.message }
        if (!err) {
          try { data = await mod.parse(siteUrl, html) } catch (e) { err = 'parse 执行失败：' + e.message }
        }
      }
      if (killed) return;
      const ms = Date.now() - t0;
      if (err) {
        setTest(testBox('测试失败', '<div class="d1-errtext">' + esc(err) + '</div>'));
        return;
      }
      const cards = countCards(data);
      const titles = firstCards(data, 3);
      let inner = '<div class="d1-okline">✓ 抓到 ' + cards + ' 条 · 耗时 ' + ms + 'ms</div>';
      if (titles.length) {
        for (let i = 0; i < titles.length; i++) {
          inner += '<div class="d1-test-row"><span class="d1-dim">' + (i + 1) + '.</span> ' +
            esc(titles[i].title || '(无标题)') + '</div>';
        }
      } else {
        inner += '<div class="d1-errtext">没有解析出条目：请检查选择器 / 脚本返回结构。</div>';
      }
      inner += '<div class="d1-note">' + (W.type === 'rule'
        ? '前端预览：浏览器 CSS 选择器解析（最多 100 条），与 App 内规则执行器同源，结果仅供参考。'
        : '真实抓取 + 当前 JS 引擎执行。') + ' 编码按 UTF-8 解码，GBK 站点会乱码。</div>';
      setTest(testBox('测试结果', inner));
    }

    /* ---------- 导入 ---------- */
    function parseListExpr(v) {
      const out = { container: '', item: '', title: '', pic: '', url: '', desc: '' };
      const parts = String(v).split(';');
      const first = String(parts[0] || '').split('&&');
      out.container = String(first[0] || '').trim();
      out.item = String(first[1] || '').trim();
      for (let i = 1; i < parts.length; i++) {
        const p = String(parts[i] || '').split('&&');
        const sel = String(p[0] || '').trim();
        const attr = String(p[1] || '').trim().toLowerCase();
        if (!sel) continue;
        if (attr === 'text') {
          if (!out.title) out.title = sel;
          else if (!out.desc) out.desc = sel;
        } else if (attr === 'src') {
          if (!out.pic) out.pic = sel;
        } else if (attr === 'href') {
          if (!out.url) out.url = sel;
        }
      }
      return out;
    }
    function listOf(v) {
      const out = { container: '', item: '', title: '', pic: '', url: '', desc: '' };
      if (!v) return out;
      if (typeof v === 'string') return parseListExpr(v);
      if (typeof v === 'object') {
        out.container = String(v.container || '');
        out.item = String(v.item || '');
        out.title = String(v.title || '');
        out.pic = String(v.pic || '');
        out.url = String(v.url || '');
        out.desc = String(v.desc || '');
      }
      return out;
    }
    /* 兼容海阔视界规则 JSON：只要有 name/site/list 就映射成 rule */
    function mapRule(o) {
      if (!o || typeof o !== 'object' || Object.prototype.toString.call(o) === '[object Array]') return null;
      if (!o.name || !o.site || !o.list) return null;
      const base = emptyRule();
      const r = {
        name: String(o.name),
        id: String(o.id || ''),
        site: String(o.site),
        icon: String(o.icon || ''),
        group: String(o.group || ''),
        encoding: String(o.encoding || o.charset || 'utf-8'),
        ua: String(o.ua || o.userAgent || ''),
        referer: String(o.referer || '')
      };
      r.list = Object.assign(base.list, listOf(o.list));
      r.detail = Object.assign({}, base.detail);
      const d = o.detail;
      if (d && typeof d === 'object') {
        r.detail.title = String(d.title || d.titleSel || r.detail.title || '');
        r.detail.pic = String(d.pic || '');
        r.detail.playRe = String(d.playRe || d.play || d.playRegex || '');
        r.detail.playFrom = String(d.playFrom || 'html');
      }
      const s = o.search;
      if (s && typeof s === 'object') r.search = { template: String(s.template || s.url || '') };
      else if (typeof s === 'string') r.search = { template: s };
      else r.search = { template: '' };
      const p = o.page;
      if (p && typeof p === 'object') {
        r.page = { param: String(p.param || p.pageParam || 'page'), start: parseInt(p.start, 10) || 1 };
      } else r.page = { param: 'page', start: 1 };
      return r;
    }
    /* ============================================================
   站点包批量导入（sourceverse-sites/1）
   ------------------------------------------------------------
   包格式：
     { "kind": "sourceverse-sites/1",
       "sites": [ { "id": "demo", "name": "示例站点", "site": "https://example.com",
                    "type": "js", "script": "…脚本全文…", "icon": "🌐", "group": "示例" } ] }
   type 支持 js / py / rule（rule 的 script 可给对象，会自动序列化）。
   同名/同 id 默认跳过；条目标记 "replace": true 才覆盖。
   返回：{ ok, added, skipped, errors: [{ name, error }] }
   ============================================================ */
function importSitePack(text) {
  const out = { ok: false, added: 0, skipped: 0, errors: [] };
  let pack;
  try { pack = JSON.parse(String(text || "")); } catch (e) {
    out.errors.push({ name: "(包)", error: "JSON 解析失败：" + e.message });
    return out;
  }
  const list = Array.isArray(pack) ? pack : (pack && Array.isArray(pack.sites) ? pack.sites : null);
  const onePack = (!list && pack && typeof pack === "object" && pack.files && typeof pack.files === "object") ? pack : null;
  if (!list && !onePack) { out.errors.push({ name: "(包)", error: "格式不对：需要 sourceverse-sites/1 的 sites 数组、{files,entry} 站点包或直接数组" }); return out; }
  if ((!list || !list.length) && !onePack) { out.errors.push({ name: "(包)", error: "包里没有站点" }); return out; }

  (onePack ? [onePack] : list).forEach(function (it, idx) {
    const label = (it && (it.name || it.id)) || ("第 " + (idx + 1) + " 项");
    try {
      if (!it || typeof it !== "object") throw new Error("不是对象");
      const name = String(it.name || "").trim();
      const siteUrl = String(it.site || "").trim();
      if (!name) throw new Error("缺少 name");
      let type = String(it.type || "js").toLowerCase();
      if (["js", "py", "rule", ""].indexOf(type) < 0) throw new Error("type 只能是 js/py/rule");
      if (!type) type = "js";
      const hasFiles = it.files && typeof it.files === "object" && Object.keys(it.files).length > 0;
      let script = "";
      /* 0.8.1：多文件包（files + entry）。单文件 script 路径完全保留。 */
      let filePack = null;
      if (hasFiles) {
        if (!window.ImportPack || typeof ImportPack.siteFromFiles !== "function") throw new Error("导入器不可用（import-pack.js 未加载）");
        const built = ImportPack.siteFromFiles(Object.assign({}, it, { name: name, site: siteUrl }), it.files, it.entry || "", type);
        if (!built || !built.ok) throw new Error((built && built.error) || "文件包校验失败");
        filePack = built;
        type = built.type;
        script = built.record.script;
      } else if (type === "rule") {
        script = it.script;
        if (script && typeof script === "object") script = JSON.stringify(script, null, 2);
        script = String(script == null ? "" : script);
        if (!script.trim()) throw new Error("缺少 script");
        const r = JSON.parse(script);
        if (!r || !r.name || !r.site) throw new Error("规则缺少 name/site");
      } else {
        script = String(it.script == null ? "" : it.script);
        if (!script.trim()) throw new Error("缺少 script");
        if (type === "js") {
          /* 导入包时只做静态语法检查：不在导入阶段执行包里的脚本。 */
          try {
            if (window.Engine && typeof Engine.validate === 'function') Engine.validate(script, 'import-pack');
          } catch (e) { throw new Error("JS 语法错误：" + e.message); }
        } else {
          /* 0.8.2：接受纯 re-export / parse 赋值入口；最终由 Python AST 门禁复核。 */
          const okPy = (window.ImportPack && typeof ImportPack.pyEntryLooksLikeParse === 'function')
            ? ImportPack.pyEntryLooksLikeParse(script)
            : /(?:^|\n)\s*(?:async\s+)?def\s+parse\s*\(|(?:^|\n)\s*parse\s*(?::[^=\n]+)?=(?!=)|(?:^|\n)\s*from\s+[.\w]+\s+import\s+(?:[^\n#]*\bparse\b|\*)/.test(script);
          if (!okPy) throw new Error("Python 入口未导出 parse(url, html)（需 def parse / parse = ... / from x import parse）");
        }
      }
      const id = (filePack && filePack.record.id) || String(it.id || name).replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, "_").slice(0, 48) || ("site_" + idx);
      const existed = DB.site(id);
      if (existed && !it.replace) { out.skipped++; return; }
      const rec = {
        id: existed ? existed.id : id,
        name: name,
        site: siteUrl,
        icon: it.icon || (filePack && filePack.record.icon) || (type === "py" ? "🐍" : (type === "rule" ? "📋" : "🌐")),
        group: String(it.group || "").trim(),
        type: type,
        enabled: it.enabled !== false,
        script: script,
        encoding: String(it.encoding || "utf-8")
      };
      if (filePack) {
        rec.files = filePack.files;
        rec.entry = filePack.entry;
        if (Array.isArray(it.folders)) rec.folders = it.folders;
      }
      if (it.ua) rec.ua = String(it.ua);
      /* 站点级网络参数（超时/UA/headers）：Python 站点首包较慢，包里可单独放宽 */
      if (it.net && typeof it.net === 'object') rec.net = it.net;
      if (it.referer) rec.referer = String(it.referer);
      try { DB.saveSite(rec); } catch (e) {
        if (e && e.code === "DUPLICATE_NAME") { out.skipped++; return; }  /* 同名站点：跳过而不是整包失败 */
        throw e;
      }
      try { Engine.invalidate(rec.id); } catch (e) { }
      out.added++;
    } catch (e) {
      out.errors.push({ name: label, error: String((e && e.message) || e) });
    }
  });
  out.ok = out.added > 0 || out.skipped > 0;
  /* 写入点显式接入统一刷新入口（DB._set 也会自动上报，这里声明意图）：
     一次导入 N 个站点，rAF 合并后主页/脚本列表只重绘一次。 */
  if (out.added > 0) { try { if (window.App && App.dataChanged) App.dataChanged('sites'); } catch (e) { } }
  return out;
}
try { window.__importSitePack = importSitePack; } catch (e) { }

/* 返回 {ok} / {ok:false, error}；成功后由调用方 finishImport */
    function finishPackImport(res) {
      let msg = "批量导入：成功 " + res.added + (res.skipped ? ("，跳过 " + res.skipped + "（同名已存在）") : "");
      if (res.errors.length) msg += "，失败 " + res.errors.length;
      UI.toast(msg, 3600);
      try { Log.ok("[站点包] " + msg + (res.errors.length ? (" · " + res.errors.map(function (x) { return x.name + ":" + x.error; }).join("; ")) : "")); } catch (e) { }
      closeAllSheets();
      try { if (App.refresh) App.refresh(); } catch (e) { }
      return { ok: res.ok, pack: true, result: res };
    }

    function applyImport(text) {
      const raw = String(text == null ? '' : text).trim();
      if (!raw) return { ok: false, error: '内容为空' };
      if (raw.charAt(0) === '{' || raw.charAt(0) === '[') {
        let obj;
        try { obj = JSON.parse(raw) } catch (e) { return { ok: false, error: 'JSON 解析失败：' + e.message } }
        /* 明确区分：项目配置 / 上下文图不是站点脚本，不能导入脚本库。 */
        if (obj && typeof obj === 'object' && (obj.auditScript || obj.mindmap || obj.legacy ||
            String(obj.schema || '').indexOf('sourceverse-context-map') === 0 ||
            (Array.isArray(obj.rules) && Array.isArray(obj.nodes)))) {
          return { ok: false, error: '这是源界项目配置（project-compass.json / CONTEXT-MAP.json），不是站点脚本。它属于开发配置，应放在 .dsh/ 或 docs/，不要导入脚本库；导入规则请使用含 name、site、list 的站点 JSON。' };
        }
        /* 多文件单站点包：{ files, entry, name, site }（0.8.1） */
        if (obj && typeof obj === "object" && obj.files && typeof obj.files === "object" && !Array.isArray(obj.files)) {
          if (!String(obj.name || "").trim()) return { ok: false, error: "文件包缺少 name（站点名称）" };
          const res = importSitePack(JSON.stringify({ kind: "sourceverse-sites/1", sites: [obj] }));
          return finishPackImport(res);
        }
        /* 站点包：一次导入多个站点（sourceverse-sites/1 或直接给 sites 数组/数组） */
    if (obj && ((obj.kind && String(obj.kind).indexOf("sourceverse-sites") === 0) || Array.isArray(obj.sites) || Array.isArray(obj))) {
      const res = importSitePack(raw);
      return finishPackImport(res);
    }
    const rule = mapRule(obj);
        if (!rule) return { ok: false, error: 'JSON 里没有 name / site / list 字段；这里只接受站点规则/脚本，不接受项目配置。' };
        W.type = 'rule';
        W.rule = rule;
        W.name = rule.name;
        W.site = rule.site;
        W.icon = rule.icon || '📋';
        W.group = rule.group || '';
        W.enc = /gbk|gb2312|gb18030/i.test(String(rule.encoding || '')) ? 'gbk' : 'utf-8';
        W.uaPreset = rule.ua ? '自定义' : '默认（跟随全局）';
        W.uaCustom = rule.ua || '';
        W.referer = rule.referer || '';
        W.id = makeId(rule.id || rule.name);
        W.idManual = false;
        return { ok: true };
      }
      if (/def\s+parse\s*\(/.test(raw) || /^\s*NAME\s*=/m.test(raw)) {
        W.type = 'py';
        W.code = cleanText(raw);
        const nm = raw.match(/^\s*NAME\s*=\s*['"]([^'"]*)['"]/m);
        const sm = raw.match(/^\s*SITE\s*=\s*['"]([^'"]*)['"]/m);
        W.name = nm ? nm[1] : '导入的 Python 脚本';
        W.site = sm ? sm[1] : '';
        W.icon = '🐍';
        W.id = makeId(W.name);
        W.idManual = false;
        return { ok: true };
      }
      if (/export\s+default|function\s+parse\s*\(|parse\s*[:=]\s*(async\s+)?function|parse\s*\(\s*url/.test(raw)) {
        W.type = 'js';
        W.code = cleanText(raw);
        const nm = raw.match(/name\s*:\s*['"]([^'"]+)['"]/);
        const sm = raw.match(/(?:site|SITE)\s*[:=]\s*['"]([^'"]+)['"]/);
        W.name = nm ? nm[1] : '导入的 JS 脚本';
        W.site = sm ? sm[1] : '';
        W.icon = '📜';
        W.id = makeId(W.name);
        W.idManual = false;
        return { ok: true };
      }
      return { ok: false, error: '无法识别脚本格式：既不是规则 JSON，也不是 js / py 脚本' };
    }
    /* 导入流程可能有「导入菜单 → 选文件」两层 sheet，完成后要全部关掉 */
    function closeAllSheets() {
      try {
        var n = 0;
        while (UI._sheetStack && UI._sheetStack.length && n++ < 12) UI.closeSheet();
        var s = document.getElementById('sheet');
        if (s) s.classList.remove('on');
        UI._sheetStack = [];
      } catch (e) { }
    }
    function finishImport() {
      W.step = 2;
      W.result = null;
      closeAllSheets();
      render();
      UI.toast('已导入，请检查');
    }

    function openImportSheet() {
      UI.sheet(
        '<div class="d1-pad"><div class="d1-sheet-h">导入现成脚本</div>' +
        '<div class="d1-note">只导入站点脚本：URL 原文、剪贴板、文本文件、内置示例；兼容海阔规则 JSON（含 name/site/list）。<b>project-compass.json / CONTEXT-MAP.json 是项目配置，不是脚本，不能在这里导入。</b></div>' +
        '<div class="d1-note" style="color:var(--danger)">第三方脚本等同于在本机执行代码：可读取 App 文件、网络与 Python 能力。只导入你信任的来源。</div>' +
        '<div class="rows">' +
        '<div class="row tap" data-src="url"><div class="t"><div class="nm">从 URL 读取</div><div class="ds">脚本原文或规则 JSON 地址</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-src="clip"><div class="t"><div class="nm">从剪贴板粘贴</div><div class="ds">读取失败时可手动粘贴</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-src="file"><div class="t"><div class="nm">从文件选择</div><div class="ds">.json / .js / .py / .txt（UTF-8 / GBK）</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-src="demo"><div class="t"><div class="nm">内置示例</div><div class="ds">demo_site（示例站点 JS 脚本）</div></div><div class="arw">›</div></div>' +
        '</div></div>',
        {
          onOpen: function (pb) {
            $$('[data-src]', pb).forEach(function (el) {
              el.onclick = function () {
                const s = el.dataset.src;
                if (s === 'url') openImportUrl();
                else if (s === 'clip') importFromClipboard();
                else if (s === 'file') openImportFile();
                else importDemo();
              };
            });
          }
        });
    }

    function openImportUrl() {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">从 URL 导入</div>' +
        '<input class="input" id="impUrl" placeholder="https://…/rule.json" spellcheck="false" autocapitalize="off" autocomplete="off">' +
        '<div class="d1-hint" id="impErr" style="display:none"></div>' +
        '<div class="d1-sheet-acts"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>读取</button></div></div>',
        {
          onOpen: function (pb) {
            const input = $('#impUrl', pb);
            const err = $('#impErr', pb);
            const ok = $('[data-ok]', pb);
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            ok.onclick = async function () {
              const u = String(input.value || '').trim();
              if (!u) { err.textContent = '请填写 URL'; err.style.display = 'block'; return }
              err.style.display = 'none';
              ok.disabled = true;
              ok.textContent = '读取中…';
              /* 0.8.4：URL 指向 .zip 时按二进制拉取并走多文件导入（此前用 Net.get 按文本读，zip 会变成乱码/空） */
              const isZipUrl = /\.zip(\?|#|$)/i.test(u);
              if (isZipUrl) {
                if (!window.ImportPack || typeof ImportPack.zipToSite !== 'function') {
                  err.textContent = '导入器不可用（import-pack.js 未加载）';
                  err.style.display = 'block';
                  return;
                }
                let buf;
                try {
                  buf = await Net.bytes(u, { headers: wizHeaders() });
                } catch (e) {
                  ok.disabled = false; ok.textContent = '读取';
                  err.textContent = '抓取失败：' + (e.message || e) + '（无 Java 桥时浏览器受跨域限制）';
                  err.style.display = 'block';
                  return;
                }
                ok.disabled = false; ok.textContent = '读取';
                if (!buf || !buf.length) {
                  err.textContent = '返回内容为空';
                  err.style.display = 'block';
                  return;
                }
                let z;
                try {
                  const fname = u.split('?')[0].split('/').pop().replace(/\.zip$/i, '');
                  z = await ImportPack.zipToSite(new Uint8Array(buf), fname);
                } catch (e) {
                  err.textContent = 'zip 解析失败：' + ((e && e.message) || e);
                  err.style.display = 'block';
                  return;
                }
                if (z.package) {
                  const res = importSitePack(JSON.stringify(z.package));
                  if (!res.ok) {
                    err.textContent = (res.errors.map(function (x) { return x.name + ':' + x.error; }).join('; ') || '导入失败');
                    err.style.display = 'block';
                    return;
                  }
                  finishPackImport(res);
                  return;
                }
                if (!z.ok) {
                  err.textContent = z.error || 'zip 里没有可用站点';
                  err.style.display = 'block';
                  return;
                }
                const exist = DB.site(z.record.id);
                const rec = exist ? Object.assign({}, z.record, { id: z.record.id + '-' + Date.now().toString(36) }) : z.record;
                try { DB.saveSite(rec); } catch (e) {
                  err.textContent = '保存失败：' + ((e && e.message) || e);
                  err.style.display = 'block';
                  return;
                }
                try { Engine.invalidate(rec.id); } catch (e) { }
                App.siteId = rec.id;
                DB._set('lastSite', rec.id);
                closeAllSheets();
                UI.toast('已从 URL 导入多文件站点：' + rec.name, 3200);
                try { if (App.refresh) App.refresh(); } catch (e) { }
                try { App.home(); App.setTab('home'); } catch (e) { }
                return;
              }

              let txt;
              try {
                txt = await Net.get(u, { headers: wizHeaders() });
              } catch (e) {
                ok.disabled = false;
                ok.textContent = '读取';
                err.textContent = '抓取失败：' + (e.message || e) + '（无 Java 桥时浏览器受跨域限制）';
                err.style.display = 'block';
                return;
              }
              ok.disabled = false;
              ok.textContent = '读取';
              if (!String(txt || '').trim()) {
                err.textContent = '返回内容为空';
                err.style.display = 'block';
                return;
              }
              const r = applyImport(txt);
              if (!r.ok) {
                err.textContent = r.error;
                err.style.display = 'block';
                return;
              }
              finishImport();
            };
          }
        });
    }

    function importFromClipboard() {
      let pending = false;
      const done = function (txt) {
        const r = applyImport(txt);
        if (r.ok) { finishImport(); return true }
        openPasteSheet('剪贴板内容无法识别：' + r.error + '。可修改后再导入。', txt);
        return false;
      };
      if (navigator.clipboard && navigator.clipboard.readText) {
        pending = true;
        try {
          navigator.clipboard.readText().then(function (txt) {
            pending = false;
            if (String(txt || '').trim()) { done(txt); return }
            openPasteSheet('剪贴板为空，请手动粘贴脚本内容。', '');
          }, function () {
            pending = false;
            openPasteSheet('当前 WebView 不允许直接读取剪贴板，请手动粘贴脚本内容。', '');
          });
        } catch (e) {
          pending = false;
        }
      }
      if (!pending) openPasteSheet('当前 WebView 没有剪贴板读取能力，请手动粘贴脚本内容。', '');
    }

    function openPasteSheet(note, initial) {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">粘贴脚本内容</div>' +
        '<div class="d1-note">' + esc(note) + '</div>' +
        '<textarea class="input d1-copybox" id="impText" placeholder="在这里粘贴规则 JSON / js / py 源码…" spellcheck="false">' + esc(initial || '') + '</textarea>' +
        '<div class="d1-hint" id="impErr" style="display:none"></div>' +
        '<div class="d1-sheet-acts"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>导入</button></div></div>',
        {
          onOpen: function (pb) {
            const ta = $('#impText', pb);
            const err = $('#impErr', pb);
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            $('[data-ok]', pb).onclick = function () {
              const r = applyImport(ta.value);
              if (!r.ok) { err.textContent = r.error; err.style.display = 'block'; return }
              finishImport();
            };
          }
        });
    }

    function cleanText(s) {
      return String(s == null ? '' : s).replace(/^\uFEFF+/, '').replace(/\u0000/g, '');
    }
    function decodeText(buf) {
      const b = new Uint8Array(buf);
      /* 按 BOM 判断编码：.py 被记事本/编辑器存成 UTF-16/UTF-32 时 Python 会报 encoding not supported */
      if (b.length >= 4 && b[0] === 0xFF && b[1] === 0xFE && b[2] === 0x00 && b[3] === 0x00) return decodeUtf32(b, true);
      if (b.length >= 4 && b[0] === 0x00 && b[1] === 0x00 && b[2] === 0xFE && b[3] === 0xFF) return decodeUtf32(b, false);
      if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
      if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
      if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
      try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
      catch (e) { return new TextDecoder('gbk').decode(b); }
    }
    function decodeUtf32(b, le) {
      let out = '';
      for (let i = 0; i + 3 < b.length; i += 4) {
        const cp = le
          ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24))
          : ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
        const u = cp >>> 0;
        if (u === 0) continue;
        try { out += String.fromCodePoint(u) } catch (e) { }
      }
      return out;
    }
    function readFileText(file) {
      return new Promise(function (resolve, reject) {
        const fr = new FileReader();
        fr.onerror = function () { reject(new Error('读取文件失败')) };
        fr.onload = function () {
          const buf = fr.result;
          let text = '';
          try {
            text = decodeText(buf);
          } catch (e) {
            reject(new Error('文件编码无法识别（支持 UTF-8 / UTF-16 / UTF-32 / GBK）'));
            return;
          }
          /* 统一去掉 BOM / NUL：否则 Python 报 encoding not supported、JS 报非法字符 */
          text = String(text || '').replace(/^\uFEFF+/, '').replace(/\u0000/g, '');
          resolve(text);
        };
        fr.readAsArrayBuffer(file);
      });
    }

    function openImportFile() {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">从文件导入</div>' +
        '<div class="d1-note">选择 .json / .js / .py / .txt / .zip。JSON 支持单文件脚本、{files,entry} 多文件站点与 sourceverse-sites/1 站点包；zip 里放 index.js/index.py（可选 site.json 写 name/site/entry）。UTF-8 优先，失败时按 GBK 解码。</div>' +
        '<input type="file" id="impFile" accept=".json,.js,.py,.txt,.zip,text/plain,application/json,application/javascript,text/javascript,application/zip,application/octet-stream,*/*" class="d1-file">' +
        '<div class="d1-hint" id="impErr" style="display:none"></div>' +
        '<div class="d1-sheet-acts"><button class="btn ghost" data-c>取消</button></div></div>',
        {
          onOpen: function (pb) {
            const input = $('#impFile', pb);
            const err = $('#impErr', pb);
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            input.onchange = async function () {
              const f = input.files && input.files[0];
              if (!f) return;
              /* 0.8.1：zip 直接按文件树导入（可带 site.json 元数据 / 压缩包里放站点包 JSON）。 */
              if (/\.zip$/i.test(f.name || '')) {
                if (!window.ImportPack || typeof ImportPack.zipToSite !== 'function') {
                  err.textContent = '导入器不可用（import-pack.js 未加载）';
                  err.style.display = 'block';
                  return;
                }
                let z;
                try {
                  const buf = new Uint8Array(await f.arrayBuffer());
                  z = await ImportPack.zipToSite(buf, String(f.name || '').replace(/\.zip$/i, ''));
                } catch (e) {
                  err.textContent = 'zip 解析失败：' + ((e && e.message) || e);
                  err.style.display = 'block';
                  return;
                }
                if (z.package) {
                  const res = importSitePack(JSON.stringify(z.package));
                  if (!res.ok) {
                    err.textContent = (res.errors.map(function (x) { return x.name + ':' + x.error; }).join('; ') || '导入失败');
                    err.style.display = 'block';
                    return;
                  }
                  finishPackImport(res);
                  return;
                }
                if (!z.ok) {
                  err.textContent = z.error || 'zip 里没有可用站点';
                  err.style.display = 'block';
                  return;
                }
                if (DB.site(z.record.id)) {
                  err.textContent = '站点已存在：' + z.record.id + '（先删除或改名后再导入）';
                  err.style.display = 'block';
                  return;
                }
                try { DB.saveSite(z.record); } catch (e) {
                  err.textContent = '保存失败：' + ((e && e.message) || e);
                  err.style.display = 'block';
                  return;
                }
                try { Engine.invalidate(z.record.id); } catch (e) { }
                App.siteId = z.record.id;
                DB._set('lastSite', z.record.id);
                closeAllSheets();
                UI.toast('已导入多文件站点：' + z.record.name, 3200);
                try { if (App.refresh) App.refresh(); } catch (e) { }
                /* zip 是完整站点包：导入后直接进站点首页，不再走单文件向导。 */
                try { App.home(); App.setTab('home'); } catch (e) { }
                return;
              }
              let text;
              try { text = await readFileText(f) } catch (e) {
                err.textContent = e.message;
                err.style.display = 'block';
                return;
              }
              const r = applyImport(text);
              if (!r.ok) { err.textContent = r.error; err.style.display = 'block'; return }
              finishImport();
            };
          }
        });
    }

    function importDemo() {
      const src = Engine.builtin.demo_site || '';
      if (!src) { UI.toast('内置示例不可用'); return }
      W.type = 'js';
      W.code = src;
      W.name = '示例站点';
      W.site = 'https://example.com';
      W.icon = '🔥';
      W.group = '影视';
      W.id = makeId('demo_site');
      W.idManual = false;
      W.step = 2;
      closeAllSheets();
      render();
      UI.toast('已载入示例');
    }

    /* ---------- 保存并启用 ---------- */
    function saveNew() {
      const name = String(W.name || '').trim();
      const siteUrl = normSite(W.site);
      if (!name) {
        W.step = 2; render(); UI.toast('名称必填');
        return;
      }
      if (!siteUrl) {
        W.step = 2; render(); UI.toast('站点地址需 http(s)');
        return;
      }
      if (!W.id) W.id = makeId(name);
      const ie = idError(W.id);
      if (ie) {
        W.step = 2; render(); UI.toast('ID 需修改');
        return;
      }
      let script = '';
      if (W.type === 'rule') {
        const r = JSON.parse(JSON.stringify(W.rule));
        r.name = name;
        r.id = W.id;
        r.site = siteUrl;
        r.icon = W.icon || '';
        r.group = String(W.group || '').trim();
        r.encoding = W.enc;
        r.page = r.page || {};
        r.page.start = parseInt(r.page.start, 10) || 1;
        const ua0 = uaOfPreset(W.uaPreset, W.uaCustom);
        if (ua0) r.ua = ua0;
        const ref0 = String(W.referer || '').trim();
        if (ref0) r.referer = ref0;
        script = JSON.stringify(r, null, 2);
      } else if (W.type === 'py') {
        script = W.code || Engine.template('py');
      } else {
        script = W.code || Engine.template('js');
        try {
          /* 保存向导只做静态语法检查，不执行脚本。 */
          if (window.Engine && typeof Engine.validate === 'function') Engine.validate(script, 'wizard-save');
        } catch (e) {
          W.step = 3;
          render();
          setTest(testBox('保存失败', '<div class="d1-errtext">' + esc(e.message) + '</div>'));
          UI.toast('脚本有语法错误');
          return;
        }
      }
      const rec = {
        id: W.id,
        name: name,
        site: siteUrl,
        icon: W.icon || '🌐',
        group: String(W.group || '').trim(),
        type: W.type,
        enabled: true,
        script: script,
        encoding: W.enc
      };
      const ua = uaOfPreset(W.uaPreset, W.uaCustom);
      if (ua) rec.ua = ua;
      const ref = String(W.referer || '').trim();
      if (ref) rec.referer = ref;
      try { DB.saveSite(rec) } catch (e) { UI.toast('保存失败'); return }
      Engine.invalidate(W.id);
      App.siteId = W.id;
      DB._set('lastSite', W.id);
      UI.toast('已添加站点');
      const from = App.tab;
      if (from === 'home') {
        App.home();
      } else {
        App.stacks[from] = [];
        App.setTab('home');
      }
    }

    const st = curStack();
    if (st) st.cleanup = function () { killed = true };

    render();
    if (params && params.import) setTimeout(function () { if (!killed) openImportSheet() }, 60);
    return Promise.resolve();
  }
  App.pages['newscript'] = function (root, params) {
    try { return renderNewScript(root, params); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('newscript', params); } }); }
  };
})();
