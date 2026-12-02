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
      title: '主题', value: themeName,
      desc: '浅色主题切换 data-theme，tokens.css 已支持；跟随系统读 prefers-color-scheme',
      control: Kit.segmented({
        value: c.theme || 'dark',
        items: [{ v: 'dark', label: '深色' }, { v: 'light', label: '浅色' }, { v: 'auto', label: '跟随系统' }],
        onChange: function (v) { K.saveUi({ theme: v }); }
      })
    }));

    var accentField = Kit.el('div', 'st-field');
    var accentHead = Kit.el('div', 'st-fh');
    accentHead.appendChild(Kit.el('span', 'nm', { text: '强调色' }));
    accentHead.appendChild(Kit.el('span', 'v', { text: c.accent || K.ACCENTS[0] }));
    accentField.appendChild(accentHead);
    accentField.appendChild(Kit.el('div', 'st-fd', { text: '只换 --accent，其余 token 不变' }));
    var dots = Kit.el('div', 'st-dots');
    K.ACCENTS.forEach(function (a) {
      var dot = Kit.el('i', String(c.accent || '').toUpperCase() === a.toUpperCase() ? 'on' : '');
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
    var cssArea = Kit.textarea({ rows: 6, value: cssValue, placeholder: '例如：:root{--hero-h:220px} .home-body{padding-top:8px}' });
    body.appendChild(Kit.field({ title: '自定义 CSS', control: cssArea }));
    var cssBtns = Kit.el('div', 'st-btnwrap');
    cssBtns.appendChild(Kit.button({
      label: '保存并应用 CSS', variant: 'ghost block',
      onClick: function () {
        DB.setCfg({ ui: { css: String(cssArea.value || '') } });
        UI.applyUserCss();
        UI.toast('CSS 已应用');
      }
    }));
    cssBtns.appendChild(Kit.button({
      label: 'CSS 示例', variant: 'ghost block',
      onClick: function () {
        UI.sheet('<div class="sheet-hd">CSS 示例</div>' +
          '<div class="st-note">CSS 会全局生效，可覆盖内置变量。</div>' +
          '<pre class="doc-code">:root {\n  --accent: #3BA7FF;\n  --hero-h: 220px;\n  --font-scale: 1.05;\n}\n.home-wel { padding: 20px; }\n.home-custom h2 { color: var(--accent); }\n.home-custom { margin: 12px 0; }</pre>' +
          '<div class="st-note">常用变量：--accent 强调色，--hero-h 轮播高度，--font-scale 字号系数，--r-s / --r-m / --r-l 圆角。自定义区块可用 .home-custom 选择器。</div>');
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
