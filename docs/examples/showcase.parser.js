/* 源界通用能力完整示例（JavaScript，0.8.1 容器契约）
 * 导入后离线运行：首页、blocks、文档、列表页面都由 render(ctx) 产出。
 * 它不访问网络；site 只是展示用的占位域名。
 */
const SITE = 'https://demo.invalid';

/* 示例页面共用样式；render(ctx) 返回值里用 css 字符串。 */
function pageCss() {
  return '[data-css-id="demo-title"]{letter-spacing:-.4px}';
}

function homeHtml(ctx) {
  const C = UI.C;
  return `
    <div class="pad" style="padding-top:12px">
      ${C.title('通用能力完整示例', { size: 'xl', cssId: 'demo-title' })}
      ${C.text('所有组件都来自 UI.C；站点差异只放在脚本。', { muted: true })}
      ${C.badge('离线运行')}
      ${C.chips(['blocks', 'UI.C', 'styles', 'render'])}
      ${C.callout('这是一个提示块。', { kind: 'success', title: '成功' })}
      ${C.callout('这个示例不需要网络。', { kind: 'info', title: '说明' })}

      ${C.grid(2, [
        C.card({ title: '卡片一', desc: 'title / desc / html' }),
        C.card({ title: '卡片二', desc: '支持 style / cssId' })
      ])}

      ${C.split(
        C.list([{ title: '列表项', desc: 'desc' }, '纯字符串项']),
        C.steps([{ title: '安装', desc: '导入脚本' }, { title: '运行', desc: '打开站点' }])
      )}

      ${C.timeline([
        { title: '创建', desc: '写脚本' },
        { title: '发布', desc: '更新脚本' }
      ])}

      ${C.table(['能力', '入口'], [
        ['组件', 'UI.C'],
        ['结构化', 'blocks'],
        ['页面', 'render(ctx)']
      ])}

      ${C.accordion([
        { title: '为什么不用写死站点布局？', html: '<p>App 负责容器，页面由脚本 render 返回。</p>' },
        { title: '怎么加自定义 CSS？', html: '<p>parse 顶层用 styles + cssId；render 返回用 css。</p>' }
      ])}

      ${C.tabs([
        { title: '说明', html: '<p>tabs 自动绑定。</p>' },
        { title: '代码', html: C.code('const C = UI.C;', { lang: 'js', lineNumbers: true }) }
      ])}

      ${C.code('print("Hello, SourceVerse")\nprint(1 + 1)', { lang: 'python', lineNumbers: true })}
      ${C.kbd('Ctrl+Enter')} ${C.text('快捷键示例', { muted: true })}

      <div class="btn-row">
        ${C.button('blocks 示例', { href: SITE + '/blocks', style: 'pri' })}
        ${C.button('文档 / 章节', { href: SITE + '/doc', style: 'ghost' })}
        ${C.button('列表 / 搜索', { href: SITE + '/search?q=demo', style: 'ghost' })}
      </div>

      ${C.image('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22240%22%3E%3Crect width=%22600%22 height=%22240%22 fill=%22%231b2735%22/%3E%3Ctext x=%2230%22 y=%22130%22 fill=%22%2355f7d2%22 font-size=%2232%22%3ESourceVerse%3C/text%3E%3C/svg%3E', { alt: '示例图', caption: 'C.image 示例' })}
    </div>`;
}

function blocksPage() {
  return {
    blocks: [
      { type: 'banner', kicker: 'BLOCKS', title: '结构化 blocks', desc: '同一套数据结构，由组件库负责布局' },
      { type: 'notice', kind: 'ok', text: '不写 HTML 也能组合页面' },
      { type: 'section', title: '布局', items: [
        { type: 'row', items: [
          { type: 'text', text: '左侧' },
          { type: 'text', text: '右侧' }
        ] },
        { type: 'grid', cols: 2, items: [
          { type: 'text', text: '格子 A' },
          { type: 'text', text: '格子 B' }
        ] }
      ] },
      { type: 'meta', cols: 2, items: [
        { label: '版本', value: '0.9.x' },
        { label: '模式', value: 'offline' }
      ] },
      { type: 'stats', cols: 3, items: [
        { label: '组件', value: '19' },
        { label: 'blocks', value: '22+' },
        { label: '站点', value: '1' }
      ] },
      { type: 'progress', value: 72, max: 100, label: '示例进度' },
      { type: 'rating', value: 4, max: 5 },
      { type: 'list', items: [
        { title: '列表结果', desc: 'url 可选', url: SITE + '/doc' }
      ] },
      { type: 'button', text: '打开文档', url: SITE + '/doc', style: 'pri' }
    ]
  };
}

function docHtml(ctx) {
  const C = UI.C;
  const n = ctx.data.section === 2 ? 2 : 1;
  return `
    <div class="pad">
      ${C.title('完整示例文档', { size: 'xl' })}
      ${C.callout('当前是第 ' + n + ' 节。', { kind: 'info', title: '章节' })}
      ${C.text('正文由 UI.C 生成，最终仍会走 sanitize。')}
      ${C.code(n === 1 ? 'print("first")' : 'print("second")', { lang: 'python', lineNumbers: true })}
      ${C.tabs([
        { title: '第一节', html: '<p>内容一</p>' },
        { title: '第二节', html: '<p>内容二</p>' }
      ])}
      <div class="btn-row">
        <button data-page="${SITE}/doc#one">第一节</button>
        <button data-page="${SITE}/doc#two">第二节</button>
        <button data-cb="back">返回</button>
      </div>
    </div>`;
}

function listHtml(ctx) {
  const C = UI.C;
  const cards = ctx.data.cards || [];
  return `
    <div class="pad">
      ${C.title('示例列表', { size: 'xl' })}
      ${C.grid(2, cards.map(function (c) {
        return C.card({ html: '<div data-u="' + ctx.esc(c.url) + '"><b>' + ctx.esc(c.title) + '</b></div>' });
      }))}
      <button data-cb="back">返回</button>
    </div>`;
}

export default {
  name: '完整示例 JS',
  icon: '🧪',
  site: SITE,
  group: '示例',
  /* 示例不访问网络；Engine 会直接调用 parse(url, '') */
  offline: true,

  home() { return SITE + '/'; },

  search(kw) {
    return SITE + '/search?q=' + encodeURIComponent(String(kw || ''));
  },

  /* parse 只取数据；页面由 render(ctx) 产出。 */
  parse(url, html) {
    const u = String(url || '');
    if (u === SITE + '/' || u === SITE) return { title: '首页' };
    if (/\/blocks(?:[?#]|$)/.test(u)) return { title: 'blocks 示例' };
    if (/\/doc(?:[?#]|$)/.test(u)) {
      return { title: '完整示例文档', section: /#two$/.test(u) ? 2 : 1 };
    }
    if (/[?&]q=/.test(u)) {
      return {
        title: '示例列表',
        cards: [
          { title: '完整文档', desc: '章节 + 组件', pic: '', url: SITE + '/doc' },
          { title: 'blocks 示例', desc: '结构化布局', pic: '', url: SITE + '/blocks' }
        ]
      };
    }
    return { title: '完整示例文档', section: 1 };
  },

  /* 唯一页面出口：按 ctx.url 自己决定页面；返回 {html,css} 或 blocks。 */
  render(ctx) {
    const u = String(ctx.url || '');
    if (/\/blocks(?:[?#]|$)/.test(u)) return blocksPage();
    if (/\/doc(?:[?#]|$)/.test(u)) {
      return { html: docHtml(ctx), css: pageCss() };
    }
    if (/[?&]q=/.test(u)) {
      return { html: listHtml(ctx), css: pageCss() };
    }
    return { html: homeHtml(ctx), css: pageCss() };
  }
};
