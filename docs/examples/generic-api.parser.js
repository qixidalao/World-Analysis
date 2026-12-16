/* 通用 API 示例：可直接导入源界作为“组件 / 页面 / 样式”演示脚本。
 * 这是示例站点，网络地址是 example.invalid，不会访问真实站点。
 * 0.8.1 容器契约：parse() 取数据；render(ctx) 返回 blocks 或 {html,css} 页面。
 */
const SITE = 'https://example.invalid';

function plain(s) {
  return String(s == null ? '' : s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export default {
  name: '通用 API 示例',
  icon: '🧩',
  site: SITE,
  group: '示例',
  offline: true,

  home() {
    return SITE + '/';
  },

  search(kw) {
    return SITE + '/search?q=' + encodeURIComponent(String(kw || ''));
  },

  /* parse 只返回数据；结构自由，type/kind 引擎不读。 */
  parse(url, html) {
    const u = String(url || '').replace(/\/+$/, '');

    if (!u || u === SITE) {
      return {
        title: '通用 API 示例',
        cards: [{ title: '打开文档示例', desc: 'blocks + UI.C + styles', url: SITE + '/doc.html' }]
      };
    }

    if (u === SITE + '/doc.html' || /\/doc\.html$/i.test(u)) {
      return {
        title: '通用 API 文档示例',
        desc: '这是一个可运行的结构示例'
      };
    }

    if (/[?&]q=/.test(u)) {
      return {
        title: '搜索结果',
        cards: [
          { title: '示例结果', pic: '', desc: '来自示例脚本', url: SITE + '/doc.html' }
        ]
      };
    }

    return { title: plain(html).slice(0, 40) || '示例页面' };
  },

  /* 唯一页面出口；按 ctx.url 决定画什么。 */
  render(ctx) {
    const U = UI.C;
    const u = String(ctx.url || '').replace(/\/+$/, '');

    if (u === SITE + '/doc.html' || /\/doc\.html$/i.test(u)) {
      return {
        html: '<div class="pad">' +
          U.title(ctx.data.title || '通用 API 文档示例', { size: 'xl' }) +
          U.callout('正文可以是 HTML，但所有危险脚本都会被清理。', { kind: 'info', title: '安全渲染' }) +
          U.code('print("hello")', { lang: 'python', lineNumbers: true }) +
          U.tabs([
            { title: '说明', html: '<p>tabs 由组件库自动绑定。</p>' },
            { title: '代码', html: U.code('console.log(1)', { lang: 'js' }) }
          ]) +
          '<button data-cb="back">返回</button></div>',
        css: '.pad{padding:12px}'
      };
    }

    if (/[?&]q=/.test(u)) {
      return {
        html: '<div class="pad">' +
          U.title('搜索结果', { size: 'xl' }) +
          U.grid(2, (ctx.data.cards || []).map(function (c) {
            return U.card({ html: '<div data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</div>' });
          })) +
          '<button data-cb="back">返回</button></div>',
        css: '.pad{padding:12px}'
      };
    }

    return {
      css: '[data-css-id="api-demo"]{border-color:rgba(255,116,86,.45);border-radius:16px}',
      blocks: [
        { type: 'banner', kicker: 'DEMO', title: '通用 API 示例', desc: 'blocks / UI.C / styles', cssId: 'api-demo' },
        { type: 'callout', kind: 'success', title: '这是示例', text: '替换 SITE 和 parse/render 逻辑即可变成你的站点。' },
        { type: 'chips', items: ['blocks', 'components', 'styles', 'render'] },
        { type: 'steps', items: [
          { title: 'parse 取数据', desc: '结构自由' },
          { title: 'render 出页面', desc: '返回 blocks 或 HTML' },
          { title: '站点规则放脚本', desc: '不需要改 APK' }
        ] },
        { type: 'table', headers: ['能力', '入口'], rows: [
          ['组件', 'UI.C'],
          ['结构化布局', 'blocks'],
          ['自定义 HTML', 'render 返回 {html,css}']
        ] },
        { type: 'code', code: 'const C = UI.C;\nC.callout("hello", { kind: "info" })', lang: 'js', lineNumbers: true },
        { type: 'section', title: '阅读示例', items: [
          { type: 'button', text: '打开文档示例', url: SITE + '/doc.html' }
        ] }
      ]
    };
  }
};
