(function () {
  var K = window.SettingsKit || {};

  function renderSettingsUi(root) {
    var c = DB.cfg();
    var themeName = ({ dark: '深色', light: '浅色', auto: '跟随系统' })[c.theme] || '深色';
    var motionName = ({ on: '开', off: '关', auto: '跟随系统' })[c.motion] || '开';

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '外观' }));
    var body = Kit.el('div');

    body.appendChild(Kit.section('主题'));
    body.appendChild(Kit.field({
      title: '明暗模式', value: themeName,
      desc: '浅色主题切换 data-theme；跟随系统读 prefers-color-scheme',
      control: Kit.segmented({
        value: c.theme || 'dark',
        items: [{ v: 'dark', label: '深色' }, { v: 'light', label: '浅色' }, { v: 'auto', label: '跟随系统' }],
        onChange: function (v) { K.saveUi({ theme: v }); }
      })
    }));

    var themes = (window.Themes && Themes.list) ? Themes.list() : [];
    var curSkin = (window.Themes && Themes.current) ? Themes.current().id : 'xuanye';
    var gallery = Kit.el('div', 'th-grid');
    themes.forEach(function (t) {
      var card = Kit.el('button', 'th-card' + (t.id === curSkin ? ' on' : ''));
      card.type = 'button';
      card.setAttribute('aria-label', '切换主题：' + t.name);
      card.setAttribute('aria-pressed', t.id === curSkin ? 'true' : 'false');
      card.innerHTML = Themes.previewHtml(t.id) +
        '<div class="th-meta"><b>' + t.name + '</b><span>' + t.desc + '</span></div>' +
        '<div class="th-swatch">' + t.swatches.map(function (x) { return '<i style="background:' + x + '"></i>' }).join('') + '</div>';
      card.onclick = function () {
        if (!window.Themes) return;
        /* 原地切换：不 App.go 压栈。否则系统返回键会按“主题切换次数”一级级倒退。 */
        Themes.apply(t.id);
        Array.prototype.forEach.call(gallery.children, function (c) {
          c.classList.remove('on');
          c.setAttribute('aria-pressed', 'false');
        });
        card.classList.add('on');
        card.setAttribute('aria-pressed', 'true');
        if (accentHead) {
          var av = accentHead.querySelector('.v');
          if (av) av.textContent = '主题默认';
        }
        if (dots) {
          Array.prototype.forEach.call(dots.children, function (x) { x.classList.remove('on'); });
        }
      };
      gallery.appendChild(card);
    });
    if (themes.length) body.appendChild(gallery);
    if (themes.length) body.appendChild(Kit.el('div', 'th-note', {
      text: '主题会同步主页风格、卡片、按钮与底栏；明暗模式独立切换。扩展主题包优先于内置主题。'
    }));

    var skin = (window.Themes && Themes.current) ? Themes.current() : null;
    var accentDefault = (skin && skin.accent) || K.ACCENTS[0];
    var accentNow = c.accent || accentDefault;
    var accentField = Kit.el('div', 'st-field');
    var accentHead = Kit.el('div', 'st-fh');
    accentHead.appendChild(Kit.el('span', 'nm', { text: '强调色' }));
    accentHead.appendChild(Kit.el('span', 'v', { text: c.accent || '主题默认' }));
    accentField.appendChild(accentHead);
    accentField.appendChild(Kit.el('div', 'st-fd', { text: '默认跟随主题；点色块可覆盖，点「恢复主题色」还原' }));
    var dots = Kit.el('div', 'st-dots');
    K.ACCENTS.forEach(function (a) {
      var dot = Kit.el('i', String(accentNow).toUpperCase() === a.toUpperCase() ? 'on' : '');
      dot.style.background = a;
      dot.addEventListener('click', function () {
        K.saveUi({ accent: a });
        Array.from(dots.children).forEach(function (x) { x.classList.remove('on'); });
        dot.classList.add('on');
        var v = accentHead.querySelector('.v');
        if (v) v.textContent = a;
      });
      dots.appendChild(dot);
    });
    accentField.appendChild(dots);
    var resetAccent = Kit.button({
      label: '恢复主题色', variant: 'ghost',
      onClick: function () {
        K.saveUi({ accent: '' });
        var av = accentHead.querySelector('.v');
        if (av) av.textContent = '主题默认';
        Array.prototype.forEach.call(dots.children, function (x) { x.classList.remove('on'); });
      }
    });
    accentField.appendChild(resetAccent);
    body.appendChild(accentField);

    body.appendChild(Kit.section('布局'));
    body.appendChild(Kit.slider({
      title: '字号缩放', desc: '85%–120%；写 --font-scale（tokens 字阶是固定 px，视觉生效需全局改造）',
      min: 85, max: 120, step: 5, value: c.fontScale || 100,
      format: function (v) { return v + '%'; },
      onChange: function (v) { K.saveUi({ fontScale: v }); }
    }));
    body.appendChild(Kit.field({
      title: '圆角', value: (c.radius || 12) + 'px', desc: '同时写入 --r-s / --r-m / --r-l',
      control: Kit.segmented({
        value: c.radius || 12,
        items: [8, 12, 16].map(function (v) { return { v: v, label: v + 'px' }; }),
        onChange: function (v) { K.saveUi({ radius: +v }); }
      })
    }));
    body.appendChild(Kit.field({
      title: '动效', value: motionName,
      desc: '关掉后所有过渡降为 0ms；跟随系统读 prefers-reduced-motion',
      control: Kit.segmented({
        value: c.motion || 'on',
        items: [{ v: 'on', label: '开' }, { v: 'off', label: '关' }, { v: 'auto', label: '跟随系统' }],
        onChange: function (v) { K.saveUi({ motion: v }); }
      })
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '主题 / 强调色 / 圆角 / 动效改动后立即生效；字号缩放因全局字阶为固定 px，当前只写入变量并记录，待全局改造后可见。'
    }));

    var cssValue = String((DB.cfg().ui || {}).css || '');
    var cssArea = Kit.textarea({ rows: 7, value: cssValue, placeholder: '例如：\n:root{--accent:#7D5CFF}\n#home-welcome h1{letter-spacing:.04em}\n#home-tiles .tile{border-radius:18px}' });
    cssArea.id = 'customCss';
    body.appendChild(Kit.field({ title: '自定义 CSS', control: cssArea }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '不会写选择器时，点「选择器手册」：里面有全局、主页、站点、播放器、设置等稳定 class / id，可搜索、复制、直接插入示例。'
    }));
    var cssBtns = Kit.el('div', 'st-btnwrap');
    cssBtns.appendChild(Kit.button({
      label: '选择器手册', variant: 'ghost block',
      onClick: function () {
        if (!window.CSSReference) { UI.toast('选择器手册未加载'); return; }
        CSSReference.open(function (css) {
          var cur = String(cssArea.value || '').replace(/\s+$/, '');
          cssArea.value = (cur ? cur + '\n\n' : '') + css;
          UI.toast('示例已插入，点「保存并应用 CSS」生效');
        });
      }
    }));
    cssBtns.appendChild(Kit.button({
      label: '保存并应用 CSS', variant: 'ghost block',
      onClick: function () {
        DB.setCfg({ ui: { css: String(cssArea.value || '') } });
        UI.applyUserCss();
        UI.toast('CSS 已应用');
      }
    }));
    body.appendChild(cssBtns);

    root.appendChild(body);
  }

  var page = function (root) {
    try { return renderSettingsUi(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.ui'); } }); }
  };
  App.pages['settings.ui'] = page;
  if (window.Kernel) Kernel.registerPage('settings.ui', page);
})();
