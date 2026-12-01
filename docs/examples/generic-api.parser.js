/* 通用 API 示例：可直接导入源界作为“组件/文档/调试协议”演示脚本。
 * 这是示例站点，网络地址是 example.invalid，不会访问真实站点。
 */
const SITE = 'https://example.invalid';

function abs(u, base) {
  const s = String(u == null ? '' : u);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return String(base || SITE) + (s.charAt(0) === '/' ? s : '/' + s);
}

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

  parse(url, html) {
    const U = UI.C;
    const u = String(url || '').replace(/\/+$/, '');

    if (!u || u === SITE) {
      return {
        type: 'home',
        heroes: [],
        cats: [],
        sections: [],
        styles: {
          'api-demo': '[data-css-id="api-demo"]{border-color:rgba(255,116,86,.45);border-radius:16px}'
        },
        blocks: [
          { type: 'banner', kicker: 'DEMO', title: '通用 API 示例', desc: 'blocks / UI.C / styles / tryit / devtools', cssId: 'api-demo' },
          { type: 'callout', kind: 'success', title: '这是示例', text: '替换 SITE 和 parse 逻辑即可变成你的站点。' },
          { type: 'chips', items: ['blocks', 'components', 'styles', 'tryit', 'devtools'] },
          { type: 'steps', items: [
            { title: '返回 blocks', desc: 'App 负责渲染' },
            { title: '需要 HTML 时用 UI.C', desc: '组件自带转义' },
            { title: '站点规则放 parser', desc: '不需要改 APK' }
          ] },
          { type: 'table', headers: ['能力', '入口'], rows: [
            ['组件', 'UI.C'],
            ['结构化布局', 'detail.blocks'],
            ['演示协议', 'detail.tryit'],
            ['调试入口', 'detail.devtools']
          ] },
          { type: 'code', code: 'const C = UI.C;\nC.callout("hello", { kind: "info" })', lang: 'js', lineNumbers: true },
          { type: 'section', title: '阅读示例', items: [
            { type: 'button', text: '打开文档示例', url: SITE + '/doc.html' }
          ] }
        ]
      };
    }

    if (u === SITE + '/doc.html' || /\/doc\.html$/i.test(u)) {
      return {
        type: 'detail',
        detail: {
          kind: 'doc',
          title: '通用 API 文档示例',
          desc: '这是一个可运行的结构示例',
          content:
            U.callout('正文可以是 HTML，但所有危险脚本都会被清理。', { kind: 'info', title: '安全渲染' }) +
            U.code('print("hello")', { lang: 'python', lineNumbers: true }) +
            U.tabs([
              { title: '说明', html: '<p>tabs 由组件库自动绑定。</p>' },
              { title: '代码', html: U.code('console.log(1)', { lang: 'js' }) }
            ]),
          chapters: [
            { title: '第一章', url: SITE + '/doc.html#one' },
            { title: '第二章', url: SITE + '/doc.html#two' }
          ],
          terminal: { langs: ['py', 'js'], default: 'py' },
          devtools: { enabled: true, floating: true },
          tryit: {
            selector: 'textarea#textareaCode',
            urlPattern: '/try/try\\.php'
          },
          tags: ['示例', '通用 API'],
          related: []
        }
      };
    }

    if (/[?&]q=/.test(u)) {
      return {
        type: 'list',
        title: '搜索结果',
        cards: [
          { title: '示例结果', pic: '', desc: '来自示例脚本', url: SITE + '/doc.html' }
        ]
      };
    }

    return {
      type: 'detail',
      detail: {
        kind: 'doc',
        title: plain(html).slice(0, 40) || '示例页面',
        content: U.callout('当前页面没有专用解析逻辑。', { kind: 'warn' }),
        chapters: [],
        terminal: { langs: ['py', 'js'], default: 'py' }
      }
    };
  },

  parse_chapter(url, html) {
    return String(html || '');
  }
};
