/* 组件库示例：可导入源界站点脚本，首页使用 C.* 组件、样式参数和 cssId。
 * 0.8.1 容器契约：parse() 取数据，render(ctx) 返回 blocks/HTML 页面。 */
function galleryHome() {
  return {
    css: '[data-css-id="gallery-hero"]{border-color:rgba(255,116,86,.45)}',
    blocks: [
      { type: 'banner', title: '组件示例', desc: '通用 blocks + 函数库', kicker: 'DEMO', cssId: 'gallery-hero' },
      { type: 'callout', text: '组件都支持 style/cssId/className/id', kind: 'info', cssId: 'gallery-note' },
      { type: 'chips', items: ['布局', '提示', '表格', '代码', '标签页'] },
      { type: 'steps', items: [
        { title: '选择组件', desc: 'C.card / C.callout / C.code' },
        { title: '设置样式', desc: 'style: { ... } 或 cssId' },
        { title: '渲染', desc: 'render 返回 html 或 blocks' }
      ] },
      { type: 'table', headers: ['组件', '用途'], rows: [['C.code', '代码卡片'], ['C.tabs', '标签页']] },
      { type: 'code', code: 'print("Hello")\nprint("World")', lang: 'python', lineNumbers: true }
    ]
  };
}

export default {
  name: '组件示例',
  icon: '🧩',
  site: 'https://example.invalid',
  group: '示例',
  offline: true,

  home() { return 'https://example.invalid/'; },

  search(kw) { return 'https://example.invalid/?s=' + encodeURIComponent(String(kw || '')); },

  /* 数据形态自由；引擎不按 type/kind 分发页面。 */
  parse(url) {
    const u = String(url || '');
    if (u.replace(/\/$/, '') === 'https://example.invalid') return { title: '组件示例' };
    return { title: '组件示例文档' };
  },

  render(ctx) {
    const u = String(ctx.url || '').replace(/\/$/, '');
    if (u === 'https://example.invalid') return galleryHome();
    const U = UI.C;
    return {
      html: '<div class="pad">' +
        U.callout('文档正文也可以使用组件', { kind: 'success', title: '提示' }) +
        U.code('console.log("hello")', { lang: 'js' }) +
        U.tabs([
          { title: '说明', html: '<p>标签页内容</p>' },
          { title: '代码', html: U.code('print(1)', { lang: 'python' }) }
        ]) +
        '<button data-cb="back">返回</button></div>',
      css: '.pad{padding:12px}'
    };
  }
};
