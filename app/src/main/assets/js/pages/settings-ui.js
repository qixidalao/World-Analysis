(function () {
  var K = window.SettingsKit || {};
  function renderSettingsUi(root) {
    var c = DB.cfg();
    var themeName = ({ dark: '深色', light: '浅色', auto: '跟随系统' })[c.theme] || '深色';
    var motionName = ({ on: '开', off: '关', auto: '跟随系统' })[c.motion] || '开';

    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '外观' }));
    var body = document.createElement('div');
    body.innerHTML = [
      '<div class="st-grp">主题</div>',
      K.fieldHTML({
        title: '主题', valAct: 'theme', value: themeName,
        desc: '浅色主题切换 data-theme，tokens.css 已支持；跟随系统读 prefers-color-scheme',
        control: K.segHTML({
          act: 'theme', cur: c.theme || 'dark',
          items: [{ v: 'dark', label: '深色' }, { v: 'light', label: '浅色' }, { v: 'auto', label: '跟随系统' }]
        })
      }),
      '<div class="st-field">' +
      '<div class="st-fh"><span class="nm">强调色</span><span class="v">' + esc(c.accent || K.ACCENTS[0]) + '</span></div>' +
      '<div class="st-fd">只换 --accent，其它 token 不变</div>' +
      '<div class="st-dots">' + K.ACCENTS.map(function (a) {
        return '<i data-accent="' + a + '"' + (String(c.accent || '').toUpperCase() === a.toUpperCase() ? ' class="on"' : '') +
          ' style="background:' + a + '"></i>';
      }).join('') + '</div></div>',

      '<div class="st-grp">布局</div>',
      K.sliderHTML({
        act: 'fontScale', title: '字号缩放', desc: '85%–120%；写 --font-scale（tokens 字阶是固定 px，视觉生效需全局改造）',
        min: 85, max: 120, step: 5, val: c.fontScale || 100, text: (c.fontScale || 100) + '%'
      }),
      K.fieldHTML({
        title: '圆角', valAct: 'radius', value: (c.radius || 12) + 'px',
        desc: '同时写入 --r-s / --r-m / --r-l',
        control: K.segHTML({
          act: 'radius', cur: c.radius || 12,
          items: [8, 12, 16].map(function (v) { return { v: v, label: v + 'px' } })
        })
      }),
      K.fieldHTML({
        title: '动效', valAct: 'motion', value: motionName,
        desc: '关掉后所有过渡降为 0ms；跟随系统读 prefers-reduced-motion',
        control: K.segHTML({
          act: 'motion', cur: c.motion || 'on',
          items: [{ v: 'on', label: '开' }, { v: 'off', label: '关' }, { v: 'auto', label: '跟随系统' }]
        })
      }),
      '<div class="st-note">主题 / 强调色 / 轮播高度 / 圆角 / 动效改动后立即生效；' +
      '字号缩放因全局字阶为固定 px，当前只写入变量并记录，待全局改造后可见。</div>'
    ].join('');
    root.appendChild(body);
    var uiCss = String((DB.cfg().ui || {}).css || '');
    var cssHtml = '<div class="sh-grp">自定义 CSS</div>' +
      '<div class="d1-pad"><textarea class="input" id="uiCustomCss" rows="6" placeholder="例：:root{--hero-h:220px} .home-body{padding-top:8px}">' + esc(uiCss) + '</textarea>' +
      '<button class="btn ghost block" id="uiSaveCss">保存并应用 CSS</button>' +
      '<button class="btn ghost block" id="uiCssHelp">CSS 示例</button></div>';
    var uiNote = body.querySelector('.st-note');
    if (uiNote) uiNote.insertAdjacentHTML('beforebegin', cssHtml); else body.insertAdjacentHTML('beforeend', cssHtml);
    var cssHelp = $('#uiCssHelp', body);
    if (cssHelp) cssHelp.onclick = function () {
      UI.sheet('<div class="sheet-hd">CSS 示例</div>' +
        '<div class="st-note">CSS 会全局生效，可覆盖内置变量。</div>' +
        '<pre class="doc-code">:root {\n  --accent: #3BA7FF;\n  --hero-h: 220px;\n  --font-scale: 1.05;\n}\n.home-wel { padding: 20px; }\n.home-custom h2 { color: var(--accent); }\n.home-custom { margin: 12px 0; }</pre>' +
        '<div class="st-note">常用变量：--accent 强调色，--hero-h 轮播高度，--font-scale 字号系数，--r-s / --r-m / --r-l 圆角。自定义区块可用 .home-custom 选择器。</div>', {});
    };
    var cssBtn = $('#uiSaveCss', body);
    if (cssBtn) cssBtn.onclick = function () {
      DB.setCfg({ ui: { css: String($('#uiCustomCss', body).value || '') } });
      UI.applyUserCss();
      UI.toast('CSS 已应用');
    };

    var synHtml = UI.row({
      title: '自定义语法',
      desc: '扩展名 → 关键字 / 注释高亮',
      right: (Packs.syntaxes() || []).length + ' 个',
      arrow: true, act: 'syn'
    });
    var synNote = body.querySelector('.st-note');
    if (synNote) synNote.insertAdjacentHTML('beforebegin', synHtml); else body.insertAdjacentHTML('beforeend', synHtml);
    var synEl = $('[data-act=syn]', body);
    if (synEl) synEl.onclick = function openCustomSyntax() {
      var list = Packs.syntaxes() || [];
      var listHtml = list.length ? list.map(function (s) {
        return '<div class="row"><div class="t"><div class="nm">' + esc(s.name) + '</div>' +
          '<div class="ds mono">.' + esc(s.exts) + ' · ' + esc((s.keywords || []).join(' ')) + '</div></div>' +
          '<button class="btn ghost" data-delsyn="' + esc(s.name) + '">删除</button></div>';
      }).join('') : '<div class="st-note">还没有自定义语法。</div>';
      UI.sheet('<div class="sheet-hd">自定义语法</div>' +
        '<div class="st-note">注册后，编辑器按扩展名自动套用关键字/注释高亮。关键字用空格或逗号分隔。</div>' +
        '<div class="rows">' + listHtml + '</div>' +
        '<div class="sh-grp">新增</div>' +
        '<div class="d1-pad">' +
        '<input class="input" data-syn-name placeholder="名称，例如 mylang">' +
        '<input class="input" data-syn-exts placeholder="扩展名，例如 my,myx">' +
        '<input class="input" data-syn-kw placeholder="关键字：if else return">' +
        '<input class="input" data-syn-types placeholder="类型：int str bool">' +
        '<input class="input" data-syn-consts placeholder="常量：true false null">' +
        '<input class="input" data-syn-fns placeholder="函数：print len open">' +
        '<input class="input" data-syn-line placeholder="行注释，例如 //">' +
        '<input class="input" data-syn-block placeholder="块注释，例如 /*,*/">' +
        '<button class="btn pri block" data-syn-save>保存语法</button></div>', {
          onOpen: function (pb) {
            $$('[data-delsyn]', pb).forEach(function (b) {
              b.onclick = function () { Packs.removeCustomSyntax(b.dataset.delsyn); UI.closeSheet(); UI.toast('已删除'); };
            });
            var sv = $('[data-syn-save]', pb);
            if (sv) sv.onclick = function () {
              var name = String($('[data-syn-name]', pb).value || '').trim();
              var exts = String($('[data-syn-exts]', pb).value || '').trim();
              if (!name || !exts) { UI.toast('名称和扩展名必填'); return }
              var block = String($('[data-syn-block]', pb).value || '').split(',');
              var ok = Packs.addCustomSyntax({
                name: name,
                exts: exts,
                keywords: String($('[data-syn-kw]', pb).value || '').split(/[,\s]+/).filter(Boolean),
                types: String($('[data-syn-types]', pb).value || '').split(/[,\s]+/).filter(Boolean),
                constants: String($('[data-syn-consts]', pb).value || '').split(/[,\s]+/).filter(Boolean),
                functions: String($('[data-syn-fns]', pb).value || '').split(/[,\s]+/).filter(Boolean),
                lineComment: String($('[data-syn-line]', pb).value || '').trim(),
                blockComment: block.length === 2 && block[0].trim() ? [block[0].trim(), block[1].trim()] : null
              });
              UI.closeSheet();
              UI.toast(ok ? '语法已保存' : '保存失败');
              if (ok) setTimeout(function () { App.go('settings.ui') }, 60);
            };
          }
        });
    };


    var synColorHtml = UI.row({ title: '语法配色', desc: '关键字 / 类型 / 字符串 / 注释，所有语言通用', right: '调整', arrow: true, act: 'syncolor' });
    var synColorNote = body.querySelector('.st-note');
    if (synColorNote) synColorNote.insertAdjacentHTML('beforebegin', synColorHtml); else body.insertAdjacentHTML('beforeend', synColorHtml);
    var synColorEl = $('[data-act=syncolor]', body);
    if (synColorEl) synColorEl.onclick = function () { UI.openSyntaxColorSheet(); };

    K.bindSegs(body, function (act, v) {
      if (act === 'theme') {
        K.saveUi({ theme: v });
        K.setVal(body, 'theme', ({ dark: '深色', light: '浅色', auto: '跟随系统' })[v] || v);
      } else if (act === 'heroH') {
        K.saveUi({ heroH: +v });
        K.setVal(body, 'heroH', v + ' dp');
      } else if (act === 'gridCols') {
        K.saveUi({ gridCols: +v });
        K.setVal(body, 'gridCols', v + ' 列');
      } else if (act === 'radius') {
        K.saveUi({ radius: +v });
        K.setVal(body, 'radius', v + 'px');
      } else if (act === 'motion') {
        K.saveUi({ motion: v });
        K.setVal(body, 'motion', ({ on: '开', off: '关', auto: '跟随系统' })[v] || v);
      }
    });
    K.bindRanges(body, function (k, v) {
      if (k === 'fontScale') K.saveUi({ fontScale: v });
    }, function (k, v) {
      if (k === 'fontScale') return v + '%';
      return String(v);
    });

    $$('[data-accent]', body).forEach(function (dot) {
      dot.onclick = function () {
        var a = dot.dataset.accent;
        K.saveUi({ accent: a });
        $$('[data-accent]', body).forEach(function (x) { x.classList.remove('on') });
        dot.classList.add('on');
        var v = $('.st-fh .v', dot.parentNode.parentNode);
        if (v) v.textContent = a;
      };
    });
  }

  /* ================= P-14 扩展包（1.8.0） ================= */

  App.pages['settings.ui'] = function (root) {
    try { return renderSettingsUi(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.ui'); } }); }
  };
})();
