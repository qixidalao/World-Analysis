/* themes.js — 2.0 主题注册表
   主题只描述“世界观”，颜色/字体/装饰由 css/skins.css 按 data-skin 落地。
   旧版 theme（深/浅）、accent、themePack 全部保留，避免破坏 1.x 配置。 */
(function () {
  var THEMES = [
    {
      id: 'xuanye', name: '玄夜', group: '经典',
      desc: '墨蓝夜色 · 余烬橙 · 安静的默认',
      accent: '#FF5A3C', swatches: ['#0B1116', '#FF5A3C', '#7DD3FC'],
      dark: true, light: true
    },
    {
      id: 'qingci', name: '青瓷山海', group: '国风',
      desc: '青瓷 · 朱砂 · 宣纸 · 山海鹤影',
      accent: '#C8554D', swatches: ['#0F1B18', '#7FB7A8', '#C8554D', '#D6B36A'],
      dark: true, light: true
    },
    {
      id: 'sakura', name: '樱雾', group: '二次元',
      desc: '樱花 · 奶油 · 柔光玻璃',
      accent: '#E27AA6', swatches: ['#1A1218', '#E27AA6', '#B9A7E6', '#FFF0F4'],
      dark: true, light: true
    },
    {
      id: 'starry', name: '星夜', group: '二次元',
      desc: '星图 · 月晕 · 番剧夜航',
      accent: '#8FA8FF', swatches: ['#0B1026', '#8FA8FF', '#C4B5FD', '#E8C98A'],
      dark: true, light: true
    },
    {
      id: 'cyber', name: '赛博', group: '风格',
      desc: '霓虹 · 网格 · HUD',
      accent: '#2ED9BE', swatches: ['#070912', '#2ED9BE', '#FF5AD1', '#FFC857'],
      dark: true, light: true
    }
  ];

  function list() { return THEMES.map(function (t) { return copy(t) }) }
  function get(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return copy(THEMES[i]);
    return null;
  }
  function copy(t) {
    var o = {};
    for (var k in t) {
      if (Object.prototype.hasOwnProperty.call(t, k)) {
        o[k] = Array.isArray(t[k]) ? t[k].slice() : t[k];
      }
    }
    return o;
  }
  function current() {
    try { return get((DB.cfg() || {}).skin || 'xuanye') || get('xuanye') } catch (e) { return get('xuanye') }
  }
  function apply(id, opt) {
    var t = get(id);
    if (!t) return false;
    try {
      /* 不要在这里写 accent: ''。
         DB.setCfg 是深合并，空字符串会真的覆盖掉用户自己调过的强调色，
         而且 UI.applyTheme 随后因为 accent 为空而 removeProperty('--accent')，
         结果是「换一次主题 = 自定义强调色永久丢失」，切回旧主题也回不来。
         想让强调色跟随主题时，由设置页的「跟随主题」显式清空即可。 */
      DB.setCfg({
        skin: id,
        themePack: '',
        home: { stylePreset: id }
      });
    } catch (e) { return false; }
    /* 扩展主题（plugins.js）会把 --bg/--txt/--surface 之类直接内联到 :root，
       切回内置皮肤时这些内联值会残留，看起来像“换肤没生效”。这里先清掉，
       随后 UI.applyTheme() 会按当前配置重新写入 accent / hero 高度。 */
    try {
      const st = document.documentElement.style;
      ['--bg', '--surface', '--surface2', '--txt', '--txt2', '--txt3', '--line', '--accent']
        .forEach(function (k) { st.removeProperty(k); });
    } catch (e) { }
    try { App.invalidateHome(); } catch (e) { }
    try { UI.applyTheme(); } catch (e) { }
    if (!opt || !opt.silent) {
      try { UI.toast('已切换到「' + t.name + '」'); } catch (e) { }
    }
    return true;
  }
  function reset() { return apply('xuanye'); }
  function previewHtml(id) {
    var t = get(id);
    if (!t) return '';
    return '<div class="th-prev th-prev-' + t.id + '" aria-hidden="true">' +
      '<i class="th-orb"></i><b class="th-title"></b><span class="th-line"></span><span class="th-line short"></span>' +
      '<div class="th-mini"><i></i><i></i><i></i></div></div>';
  }
  window.Themes = {
    list: list, get: get, current: current,
    apply: apply, reset: reset, previewHtml: previewHtml
  };
})();
