/* css-reference.js — 自定义 CSS 的稳定选择器手册
   只列长期存在的 class / id；动态数据节点用 data-* 或父子 class 定位。 */
(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function copyText(t) {
    try {
      if (window.Native && typeof Native.clipWrite === 'function') { Native.clipWrite(String(t)); return true; }
    } catch (e) { }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(String(t)); return true; }
    } catch (e) { }
    return false;
  }

  var CATS = [
    { name: '全局布局', items: [
      ['#app', '应用内容区（Tab 栏以上）'],
      ['#tabview', 'Tab 内容层：主页 / 浏览 / 收藏 / 我的'],
      ['#pageview', '压栈页面层：设置 / 详情 / 播放器'],
      ['#tabbar', '底部 4 个 Tab'],
      ['#tabbar .tb.on', '当前 Tab'],
      ['.topbar', '页面顶栏'],
      ['.topbar .tt', '顶栏标题'],
      ['#sheet', '底部浮层（Sheet）'],
      ['#sheet .pbody', '浮层内容区'],
      ['#dialog', '对话框'],
      ['#toast', 'Toast 提示']
    ] },
    { name: '主页', items: [
      ['#home-welcome', '欢迎卡（默认欢迎语）'],
      ['#home-welcome h1', '欢迎卡主标题'],
      ['#home-welcome .hw-kicker', '欢迎卡上方小标签'],
      ['#home-welcome .hw-chips span', '欢迎卡功能标签'],
      ['#home-welcome-custom', '自定义欢迎语容器'],
      ['#home-tiles', '功能卡宫格'],
      ['#home-tiles .tile', '单个功能卡'],
      ['#home-tiles [data-tile="player"]', '指定功能卡：player / terminal / module / script / files / settings / cache / log'],
      ['#home-sites', '我的站点整块'],
      ['#home-sites-list', '站点列表或网格容器'],
      ['#home-sites-list .site', '单个站点卡'],
      ['#home-sites-list .site .ic', '站点图标'],
      ['#home-sites-list .site .t .nm', '站点名称'],
      ['#home-cont', '继续观看整块'],
      ['#home-cont .cont', '继续观看卡'],
      ['#home-notice', '公告 / 网络提示条'],
      ['#home-custom-block', '主页自定义区块'],
      ['#home-foot', '主页底部署名']
    ] },
    { name: '主题', items: [
      [':root[data-skin="qingci"]', '青瓷山海主题根节点'],
      [':root[data-skin="sakura"]', '樱雾主题根节点'],
      [':root[data-skin="starry"]', '星夜主题根节点'],
      [':root[data-skin="cyber"]', '赛博主题根节点'],
      [':root[data-theme="light"]', '浅色模式根节点'],
      ['.home-preset-qingci', '主页青瓷风格'],
      ['.home-preset-sakura', '主页樱雾风格'],
      ['.home-preset-starry', '主页星夜风格'],
      ['.home-preset-cyber', '主页赛博风格']
    ] },
    { name: '浏览 / 列表', items: [
      ['.channels', '频道横滑容器'],
      ['.channels b', '单个频道胶囊'],
      ['.channels b.on', '当前频道'],
      ['.hero', '首页轮播'],
      ['.hero .cap h2', '轮播标题'],
      ['.hero .dots i.on', '轮播当前圆点'],
      ['.grid', '双列卡片网格'],
      ['.grid.c3', '三列卡片网格'],
      ['.card', '通用卡片'],
      ['.card .ph', '卡片封面区'],
      ['.card .tt', '卡片标题'],
      ['.sec', '页面分区'],
      ['.sec-h h3', '分区标题']
    ] },
    { name: '播放器', items: [
      ['.pl-wrap', '播放器根容器'],
      ['.pl-top', '播放器顶栏'],
      ['.pl-title', '播放器标题'],
      ['#plstage', '视频舞台'],
      ['#pv', 'video 元素'],
      ['.pl-btns', '控制按钮行'],
      ['.pl-btn', '单个控制按钮'],
      ['#ptrack', '进度条轨道'],
      ['#pfill', '已播放进度'],
      ['#pknob', '进度拖柄'],
      ['.pl-acts', '收藏 / 分享 / 选集 / 更多'],
      ['.pl-sec', '播放器内分区'],
      ['.pl-epsx', '选集横滑条']
    ] },
    { name: '设置 / 组件', items: [
      ['.rows', '设置行容器'],
      ['.row', '单行设置'],
      ['.st-field', '设置字段'],
      ['.st-fh', '字段标题行'],
      ['.st-fd', '字段说明'],
      ['.st-dots', '颜色圆点行'],
      ['.st-btnwrap', '按钮行'],
      ['.input', '输入框 / 文本域'],
      ['.seg', '分段选择器'],
      ['.switch', '开关'],
      ['.btn', '通用按钮'],
      ['.btn.pri', '主按钮'],
      ['.sheet-hd', '浮层标题'],
      ['.th-grid', '主题画廊网格'],
      ['.th-card', '主题卡']
    ] }
  ];

  var EXAMPLES = [
    {
      name: '全局强调色',
      css: ':root {\n  --accent: #7D5CFF;\n  --r-m: 14px;\n  --r-l: 20px;\n}\n'
    },
    {
      name: '欢迎卡',
      css: '#home-welcome {\n  border: 1px solid rgba(214, 179, 106, .45);\n  border-radius: 20px;\n}\n#home-welcome h1 {\n  letter-spacing: .04em;\n}\n'
    },
    {
      name: '功能卡',
      css: '#home-tiles .tile {\n  background: linear-gradient(150deg, #1b2230, #111820);\n  border: 1px solid rgba(255, 255, 255, .07);\n}\n#home-tiles [data-tile="player"] .i {\n  transform: scale(1.08);\n}\n'
    },
    {
      name: '站点卡',
      css: '#home-sites-list .site {\n  border-color: rgba(127, 183, 168, .35);\n}\n#home-sites-list .site .t .nm {\n  color: #A8D5C8;\n}\n'
    },
    {
      name: '底栏 / 顶栏',
      css: '#tabbar {\n  background: rgba(10, 16, 20, .92);\n  border-top-color: rgba(255, 255, 255, .08);\n}\n#tabbar .tb.on {\n  color: #E27AA6;\n}\n.topbar .tt {\n  letter-spacing: .03em;\n}\n'
    },
    {
      name: '播放器进度',
      css: '#pfill {\n  background: linear-gradient(90deg, #2ED9BE, #FF5AD1);\n}\n#pknob {\n  box-shadow: 0 0 0 4px rgba(46, 217, 190, .18);\n}\n'
    }
  ];

  function rowsHtml(filter) {
    var q = String(filter || '').trim().toLowerCase();
    var out = '';
    CATS.forEach(function (cat) {
      var items = cat.items.filter(function (it) {
        return !q || (it[0] + ' ' + it[1]).toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) return;
      out += '<div class="css-ref-cat"><div class="css-ref-h">' + esc(cat.name) + '</div>';
      items.forEach(function (it) {
        out += '<div class="css-ref-row"><div class="css-ref-main"><code>' + esc(it[0]) + '</code><span>' + esc(it[1]) + '</span></div>' +
          '<button class="btn ghost mini" data-css-copy="' + esc(it[0]) + '">复制</button></div>';
      });
      out += '</div>';
    });
    if (!out) out = '<div class="empty" style="padding:28px 12px"><div class="e-ds">没有匹配的选择器</div></div>';
    return out;
  }

  function open(onPick) {
    var html = '<div class="sheet-hd">自定义 CSS 选择器手册</div>' +
      '<div class="st-note">所有选择器都是当前版本稳定使用的 class / id。不会写时，先点“复制”，再粘贴到自定义 CSS 里改颜色/圆角。</div>' +
      '<div class="css-ref-search"><input class="input" id="cssRefSearch" placeholder="搜索：主页 / 站点 / 播放器 / #home"></div>' +
      '<div id="cssRefList" class="css-ref-list">' + rowsHtml('') + '</div>' +
      '<div class="css-ref-cat"><div class="css-ref-h">示例（点“插入”写入自定义 CSS）</div>' +
      EXAMPLES.map(function (ex, i) {
        return '<div class="css-ref-ex"><div class="css-ref-ex-t"><b>' + esc(ex.name) + '</b><code>' + esc(ex.css.split('\n')[0]) + '</code></div>' +
          '<button class="btn ghost mini" data-css-ex="' + i + '">插入</button></div>';
      }).join('') + '</div>' +
      '<div class="st-note">作用范围：App 全局；主题切换后仍然生效。扩展主题包的变量优先级高于内置主题。</div>';
    UI.sheet(html, {
      onOpen: function (pb) {
        var input = pb.querySelector('#cssRefSearch');
        var list = pb.querySelector('#cssRefList');
        if (input) input.oninput = function () { list.innerHTML = rowsHtml(input.value); bindCopy(pb); };
        bindCopy(pb);
        Array.prototype.forEach.call(pb.querySelectorAll('[data-css-ex]'), function (btn) {
          btn.onclick = function () {
            var ex = EXAMPLES[+btn.dataset.cssEx];
            if (!ex) return;
            if (typeof onPick === 'function') onPick(ex.css);
            UI.closeSheet();
          };
        });
      }
    });
  }

  function bindCopy(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('[data-css-copy]'), function (btn) {
      btn.onclick = function () {
        var ok = copyText(btn.dataset.cssCopy);
        UI.toast(ok ? '已复制：' + btn.dataset.cssCopy : '复制失败，请长按选择器');
      };
    });
  }

  window.CSSReference = { open: open, examples: EXAMPLES, categories: CATS };
})();
