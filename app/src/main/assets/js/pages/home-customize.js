(function () {
  function openCustomize() {
    const hc = DB.cfg().home || {};
    const orderNames = { welcome: '欢迎语', tiles: '功能卡', sites: '我的站点', cont: '继续观看', custom: '自定义区块', notice: '公告' };
    const orderNow = Array.isArray(hc.order) && hc.order.length
      ? hc.order.filter(k => orderNames[k]).concat(Object.keys(orderNames).filter(k => hc.order.indexOf(k) < 0))
      : Object.keys(orderNames);
    const orderRows = orderNow.map(function (k, i) {
      return '<div class="row"><div class="t"><div class="nm">' + orderNames[k] + '</div></div>' +
        '<button class="btn mini" data-mv="' + k + '" data-dir="-1" aria-label="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="btn mini" data-mv="' + k + '" data-dir="1" aria-label="下移"' + (i === orderNow.length - 1 ? ' disabled' : '') + '>↓</button></div>';
    }).join('');
    const sw = (title, key) => UI.switchRow({ title: title, on: !!hc[key], act: 'h_' + key });
    /* 所有主页配置修改统一走这里：先标脏，再只在 home Tab 立即重渲染。
       设置页打开时只标脏，返回主页后必然重渲染，避免 a1/a2 两套状态不一致。 */
    const refreshHome = function () {
      App.invalidateHome();
      if (App.tab === 'home') App.renderTab();
    };
    const seg = (key, items) => '<div class="seg lg" data-segkey="' + key + '">' +
      items.map(x => '<b data-v="' + x.v + '" class="' + ((hc[key] || x.d) === x.v ? 'on' : '') + '">' +
        x.n + '</b>').join('') + '</div>';

    UI.sheet(
      '<div class="sheet-hd">主页自定义</div>' +
      '<div class="rows"><div class="grp">显示模块</div>' +
      sw('欢迎语', 'welcome') + sw('功能卡', 'tiles') + sw('我的站点', 'sites') +
      sw('继续观看', 'cont') + sw('公告', 'notice') + '</div>' +
      '<div class="sh-grp">主页风格</div>' +
      seg('stylePreset', [{ v: 'default', n: '默认', d: 'default' }, { v: 'aurora', n: 'Aurora', d: 'aurora' }, { v: 'glass', n: '玻璃', d: 'glass' }, { v: 'minimal', n: '极简', d: 'minimal' }]) +
      '<div class="sh-grp">布局变量</div>' +
      '<div class="d1-pad"><input class="input" id="homeHeroH" type="number" placeholder="轮播高度 dp" value="' + esc(DB.cfg().heroH || 200) + '">' +
      '<input class="input" id="homeGridCols" type="number" placeholder="卡片列数 2/3" value="' + esc(DB.cfg().gridCols || 2) + '"></div>' +
      '<div class="sh-grp">欢迎语</div>' +
      '<div class="d1-pad"><div class="home-code-tools">' +
      '<button class="btn ghost mini" id="homeWelcomeEdit">编辑欢迎语</button>' +
      '<button class="btn ghost mini" id="homeWelcomeCss">CSS</button></div>' +
      '<input class="input" id="homeWelcomeBg" placeholder="背景图 URL（可选）" value="' + esc(hc.welcomeBg || '') + '">' +
      '<div class="st-note">欢迎语支持 HTML / JS / Python 自定义，背景和布局可写在编辑器中。</div></div>' +
      '<div class="sh-grp">自定义区块</div>' +
      '<div class="d1-pad"><div class="home-code-wrap">' +
      '<div class="home-code-tools"><button class="btn ghost mini home-code-edit" id="homeCodeEdit">编辑器</button>' +
      '<button class="btn ghost mini home-css-edit" id="homeCssEdit">CSS</button></div>' +
      '<textarea class="input" id="homeCustomCode" rows="7" placeholder="直接写 HTML；JS 以 js: 开头并 return HTML；Python 以 py: 开头并返回字符串。">' + esc(hc.customCode || hc.customHtml || '') + '</textarea></div>' +
      '<div class="home-save-return">' +
      '<label><input type="radio" name="homeSaveReturn" value="home"' + ((hc.saveReturn || 'current') === 'home' ? ' checked' : '') + '>主页</label>' +
      '<label><input type="radio" name="homeSaveReturn" value="settings"' + (hc.saveReturn === 'settings' ? ' checked' : '') + '>设置页</label>' +
      '<label><input type="radio" name="homeSaveReturn" value="current"' + ((hc.saveReturn || 'current') === 'current' ? ' checked' : '') + '>当前页</label></div>' +
      '<button class="btn ghost block" id="homeSaveText">保存区块脚本</button>' +
      '<div class="sh-grp">二次元预设</div>' +
      '<div class="an-preset-row">' +
      (window.HOME_PRESETS || []).map(function (p) {
        return '<button class="an-preset" data-anime="' + esc(p.id) + '"><b>' + esc(p.name) + '</b><span>' + esc(p.desc) + '</span></button>';
      }).join('') +
      '</div></div>' +
      '<div class="sh-grp">模块顺序</div><div class="rows">' + orderRows + '</div>' +
      '<div class="sh-grp">功能卡布局</div>' +
      seg('tilesLayout', [{ v: '3x2', n: '3×2', d: '3x2' }, { v: 'cols4', n: '一行四个' }, { v: 'cols2', n: '两行两列' }]) +
      '<div class="sh-grp">站点布局</div>' +
      seg('siteLayout', [{ v: 'list', n: '列表卡片', d: 'list' }, { v: 'grid', n: '网格卡片' }]) +
      '<div class="sh-grp">背景</div>' +
      '<div class="rows"><div class="row tap" data-bg><div class="t"><div class="nm">主页背景图</div>' +
      '<div class="ds">本地或在线；缓存后不重复请求</div></div><div class="arw">›</div></div></div>' +
      '<div class="sh-act"><button class="btn pri block" data-done>完成</button></div>',
      {
        onOpen: pb => {
          /* 开关：点一下立即写配置 + 重渲染主页（浮层在 #sheet 里，不受重渲染影响） */
          $$('.row[data-act]', pb).forEach(row => {
            const act = row.dataset.act || '';
            if (act.indexOf('h_') !== 0) return;
            row.onclick = () => {
              const key = act.slice(2);
              const on = !DB.cfg().home[key];
              const patch = { home: {} };
              patch.home[key] = on;
              DB.setCfg(patch);
              const swEl = $('.switch', row);
              if (swEl) swEl.classList.toggle('on', on);
              /* 注意：NOTICE_KEY / LS 都是 home-render.js 那个 IIFE 的私有变量，
                 这里直接引用会抛 ReferenceError（旧代码如此，打开「公告」开关必然报错，
                 而且会一路冲到全局错误遮罩）。用等价的 localStorage 操作代替。 */
              if (key === 'notice' && on) {
                try { localStorage.removeItem('rouparser.noticeClosed'); } catch (e) { }
              }
              refreshHome();
            };
          });
          function afterEditorSave() {
            var dest = (DB.cfg().home || {}).saveReturn || 'current';
            if (dest === 'home') { UI.closeSheet(); App.setTab('home'); App.home(); }
            else if (dest === 'settings') { UI.closeSheet(); App.go('settings'); }
          }
          $$('input[name=homeSaveReturn]', pb).forEach(function (r) {
            r.onchange = function () {
              if (!r.checked) return;
              DB.setCfg({ home: { saveReturn: r.value } });
            };
          });
          var saveText = $('#homeSaveText', pb);
          if (saveText) saveText.onclick = function () {
            DB.setCfg({ heroH: Math.max(120, Math.min(320, +($('#homeHeroH', pb).value || 200))), gridCols: (+($('#homeGridCols', pb).value || 2) === 3 ? 3 : 2), home: {
              welcomeBg: String($('#homeWelcomeBg', pb).value || '').trim(),
              customCode: String($('#homeCustomCode', pb).value || ''),
              customHtml: ''
            } });
            App.invalidateHome();
            if (App.tab === 'home') App.renderTab();
            UI.toast('主页已保存');
            afterEditorSave();
          };
          $$('[data-anime]', pb).forEach(function (b) {
            b.onclick = function () {
              var pr = (window.HOME_PRESETS || []).filter(function (x) { return x.id === b.dataset.anime; })[0];
              if (!pr) return;
              DB.setCfg({ home: { customCode: pr.code, customCss: pr.css, customHtml: '' } });
              UI.toast('已套用「' + pr.name + '」');
              try { UI.closeSheet(); } catch (e) { }
              try { App.home(); } catch (e) { App.invalidateHome(); App.renderTab(); }
            };
          });
          var welcomeBg = $('#homeWelcomeBg', pb);
          if (welcomeBg) welcomeBg.addEventListener('change', function () {
            DB.setCfg({ home: { welcomeBg: String(welcomeBg.value || '').trim() } });
            refreshHome();
          });
          function welcomeDefault() {
            var t = String((DB.cfg().home || {}).welcomeTitle || '可编程解析客户端');
            var p = String((DB.cfg().home || {}).welcomeText || '');
            return '<div class="wel-custom"><div class="wel-k">PROGRAMMABLE PARSER</div><h1>' + esc(t) + '</h1><p>' + esc(p) + '</p></div>';
          }
          var welEdit = $('#homeWelcomeEdit', pb);
          if (welEdit) welEdit.onclick = function () {
            var cur = String((DB.cfg().home || {}).welcomeCode || '') || welcomeDefault();
            var lang = /^py:/i.test(cur) ? 'py' : (/^js:/i.test(cur) ? 'js' : 'html');
            UI.openCodeEditor({
              title: '编辑欢迎语', value: cur, lang: lang,
              filename: lang === 'py' ? 'welcome.py' : (lang === 'js' ? 'welcome.js' : 'welcome.html'),
              draftKey: 'home-welcome-code',
              onClosed: function () { openCustomize(); },
              onAutoSave: function (v) { DB.setCfg({ home: { welcomeCode: v } }); },
              onSave: function (v) {
                DB.setCfg({ home: { welcomeCode: v } });
                refreshHome();
                UI.toast('欢迎语已保存');
              }
            });
          };
          var welCss = $('#homeWelcomeCss', pb);
          if (welCss) welCss.onclick = function () {
            UI.openCodeEditor({
              title: '编辑欢迎语 CSS', value: String((DB.cfg().home || {}).welcomeCss || ''), lang: 'css', filename: 'welcome.css',
              draftKey: 'home-welcome-css',
              onClosed: function () { openCustomize(); },
              onAutoSave: function (v) { DB.setCfg({ home: { welcomeCss: v } }); },
              onSave: function (v) { DB.setCfg({ home: { welcomeCss: v } }); refreshHome(); UI.toast('欢迎语 CSS 已保存'); }
            });
          };
          var codeEdit = $('#homeCodeEdit', pb);
          if (codeEdit) codeEdit.onclick = function () {
            var cur = String($('#homeCustomCode', pb).value || '');
            var lang = /^py:/i.test(cur) ? 'py' : (/^js:/i.test(cur) ? 'js' : 'html');
            UI.openCodeEditor({
              title: '编辑自定义区块', value: cur, lang: lang,
              filename: lang === 'py' ? 'main.py' : (lang === 'html' ? 'index.html' : 'index.js'),
              draftKey: 'home-custom-code',
              onClosed: function () { openCustomize(); },
              onAutoSave: function (v) {
                DB.setCfg({ home: { customCode: v, customHtml: '' } });
              },
              onSave: function (v) {
                DB.setCfg({ home: { customCode: v, customHtml: '' } });
                var box = $('#homeCustomCode', pb); if (box) box.value = v;
                App.invalidateHome();
                if (App.tab === 'home') App.renderTab();
                UI.toast('自定义区块已保存');
              }
            });
          };
          var cssEdit = $('#homeCssEdit', pb);
          if (cssEdit) cssEdit.onclick = function () {
            UI.openCodeEditor({
              title: '编辑此区块 CSS',
              value: String((DB.cfg().home || {}).customCss || ''),
              lang: 'css', filename: 'style.css',
              draftKey: 'home-custom-css',
              onClosed: function () { openCustomize(); },
              onAutoSave: function (v) {
                DB.setCfg({ home: { customCss: v } });
              },
              onSave: function (v) {
                DB.setCfg({ home: { customCss: v } });
                App.invalidateHome();
                if (App.tab === 'home') App.renderTab();
                UI.toast('区块 CSS 已保存');
              }
            });
          };
          /* 模块顺序：上移/下移，立即写 home.order */
          $$('[data-mv]', pb).forEach(function (btn) {
            btn.onclick = function () {
              const k = btn.dataset.mv, dir = +(btn.dataset.dir || 0);
              const cur = DB.cfg().home || {};
              let arr = Array.isArray(cur.order) && cur.order.length ? cur.order.slice() : Object.keys(orderNames);
              arr = arr.filter(x => orderNames[x]).concat(Object.keys(orderNames).filter(x => arr.indexOf(x) < 0));
              const i = arr.indexOf(k), j = i + dir;
              if (i < 0 || j < 0 || j >= arr.length) return;
              const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
              DB.setCfg({ home: { order: arr } });
              refreshHome();
              UI.closeSheet();
              setTimeout(openCustomize, 80);
            };
          });
          /* 布局二选一 / 三选一 */
          $$('[data-segkey]', pb).forEach(box => {
            const key = box.dataset.segkey;
            $$('b', box).forEach(b => {
              b.onclick = () => {
                $$('b', box).forEach(x => x.classList.remove('on'));
                b.classList.add('on');
                const patch = {};
                patch[key] = b.dataset.v;
                const p2 = { home: patch };
                DB.setCfg(p2);
                refreshHome();
              };
            });
          });
          const done = $('[data-done]', pb);
          if (done) done.onclick = () => { UI.closeSheet(); refreshHome(); };
          const bgRow = $('[data-bg]', pb);
          if (bgRow) bgRow.onclick = function () { UI.closeSheet(); HomeBg.open(); };
        }
      });
  }

  /* 供 T-4「我的 → 主页布局」复用同一个 V-09 浮层（个人中心/设置复用同一个 V-09 浮层） */

  window.HomeCustomize = openCustomize;
})();
