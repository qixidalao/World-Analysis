/* ============================================================
   参考实现 · JavaScript（全文注释版）
   ------------------------------------------------------------
   这是"按 docs/SCRIPT-STYLE.md 写一遍"的范本，不是某个真实站点的配置。
   覆盖页面：首页 /、列表 /page-N、详情 /t/<id>、搜索 /search?q=
   依赖：只用 App 内置能力（parse/Net 由运行时注入），不发额外请求也能跑
   已知限制：选择器按示例结构写；真实站点改版需同步改 §3 的选择器常量
   ============================================================ */

/* SITE：站点根地址。换域名只改这里，其余相对链接都基于它补全。 */
const SITE = 'https://example.com';

/* 选择器/正则常量集中在这里：站点改版时只改这一段，不碰逻辑。
   放在常量区的好处是——一眼能看出"哪些地方依赖了页面结构"。 */
const RE_CARD = /<article[^>]*>([\s\S]*?)<\/article>/g;      /* 列表卡片容器：<article>…</article> */
const RE_LINK = /<a[^>]+href="([^"]+)"/g;                    /* 卡片里的第一个链接 */
const RE_TITLE = /<h[23][^>]*>([\s\S]*?)<\/h[23]>/;          /* 卡片标题：h2/h3 */
const RE_IMG = /<img[^>]+(?:src|data-src)="([^"]+)"/;        /* 封面：src 或懒加载 data-src */
const RE_OG_IMAGE = /<meta property="og:image" content="([^"]+)"/;
const RE_H1 = /<h1[^>]*>([\s\S]*?)<\/h1>/;

/* T()：把 HTML 片段转成纯文本。
   步骤：去标签 → 连续空白压成一个空格 → 去首尾空格。
   用途：标题/简介这类只需要文字的字段，避免把 <span> 之类带进 UI。 */
function T(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')            /* 去掉所有标签，用空格代替避免文字粘连 */
    .replace(/[ \t\r\n]+/g, ' ')         /* 连续空白压成一个空格 */
    .trim();                              /* 去掉首尾空格 */
}

/* abs()：相对链接补全。
   规则：已是 http(s) 原样返回；// 开头补 https:；/ 开头接站点根；其余按 base 拼。 */
function abs(u, base) {
  if (!u) return '';                                /* 空链接直接返回空串 */
  if (/^https?:/i.test(u)) return u;                /* 已是绝对地址 */
  if (u.slice(0, 2) === '//') return 'https:' + u;   /* 协议相对地址 */
  return base + (u[0] === '/' ? u : '/' + u);       /* 其余按 base 拼接 */
}

/* baseOf(url)：从完整地址里取出 "https://域名"，作为 abs() 的基准。 */
function baseOf(url) {
  const m = String(url || '').match(/^https?:\/\/[^\/]+/);
  return m ? m[0] : SITE;
}

/* parseList(html, base)：解析列表页，返回卡片数组。
   容错策略：容器没命中 → 返回空数组（让上层显示"没解析到卡片"，不白屏）；
             单条缺标题 → 跳过该条，不塞空卡片。 */
function parseList(html, base) {
  const cards = [];
  RE_CARD.lastIndex = 0;                      /* 全局正则复用前必须重置游标 */
  let m;
  while ((m = RE_CARD.exec(html)) && cards.length < 60) {   /* 上限 60 条，避免长列表拖慢渲染 */
    const block = m[1];                       /* 单条卡片内部 HTML */
    const link = (block.match(RE_LINK) || [])[1];
    const titleRaw = (block.match(RE_TITLE) || [])[1];
    const picRaw = (block.match(RE_IMG) || [])[1];
    const title = T(titleRaw);
    if (!title || !link) continue;            /* 标题或链接缺一不可 */
    cards.push({
      title: title,
      pic: picRaw ? abs(picRaw, base) : '',   /* 没封面就留空，别造一个假地址 */
      desc: '',
      url: abs(link, base)
    });
  }
  return cards;
}

/* parseDetail(html, base)：解析详情页，返回 detail 结构。
   字段取舍：title/pic 必给；play 有直链就填，多集则填 eps；
             两者都没有时留空，由 detail.blocks 里的按钮触发解析。 */
function parseDetail(html, base) {
  const title = T((html.match(RE_H1) || [])[1]);
  const og = (html.match(RE_OG_IMAGE) || [])[1];
  return {
    title: title,
    pic: og ? abs(og, base) : '',
    desc: '',
    play: '',
    eps: [],
    /* blocks：需要图文混排时填组件数组；这里给一个最小示例。
       组件类型见 docs/BLOCKS.md，写错类型会被静默忽略，不会崩页面。 */
    blocks: title ? [
      { type: 'title', text: title, size: 'lg' },
      { type: 'text', text: '示例说明：此处可放简介、标签、按钮。', muted: true }
    ] : []
  };
}

export default {
  /* name：站点显示名。 */
  name: '参考站点',

  /* site：主域名，home()/search() 里用 this.site。 */
  site: SITE,

  /* home()：返回首页地址；App 打开站点时先请求它。 */
  home() {
    return this.site + '/';
  },

  /* search(kw)：返回搜索地址；kw 必须 encode，否则中文/空格会拼坏。 */
  search(kw) {
    return this.site + '/search?q=' + encodeURIComponent(String(kw || ''));
  },

  /* parse(url, html)：唯一入口，必须返回 home / list / detail / player 之一。
     url  = 请求最终地址（可能被重定向）
     html = 完整 HTML 文本 */
  parse(url, html) {
    const base = baseOf(url);

    /* ---------- 分支 1：详情页（路径含 /t/ 或 /video/） ---------- */
    if (/\/(t|video|detail)\//.test(url)) {
      return { type: 'detail', detail: parseDetail(html, base) };
    }

    /* ---------- 分支 2：列表页（带 page/p 参数，或路径含 /list/） ---------- */
    if (/[?&](page|p)=|\/(list|page)\//.test(url)) {
      return { type: 'list', title: '列表', cards: parseList(html, base) };
    }

    /* ---------- 分支 3：首页兜底 ---------- */
    /* 想做首页推荐位就填 heroes/sections；不做就返回空结构，App 会显示分类入口。 */
    return { type: 'home', heroes: [], cats: [], sections: [] };
  }
};
