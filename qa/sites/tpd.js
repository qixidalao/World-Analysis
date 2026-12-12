/* ============================================================
   The Porn Dude 目录 · JavaScript 站点脚本（全中文注释版）
   ------------------------------------------------------------
   覆盖页面：目录首页、分类列表、站点点评页（review）、外部站点跳转
   依赖：只用 parse(url, html)；点评页含外链，需要区分自有域名与外部域名
   已知限制：外部站点只能用站点名+链接展示，无法在此脚本内解析其内容
   ============================================================ */

/* The Porn Dude 目录 / 站点评测页解析器
 *
 * 目标页：https://theporndude.com/zh/3760/pornhubhentai
 *   该页是「分类 → 站点评测」页：主体是本站对一个外站的评测，
 *   下方 related-sites 网格才是「一堆外站卡片」。
 *   卡片 DOM：div.review-card[data-site-id][data-internal-link][data-external-link]
 *             > .review-card-thumb > a.review-card-link > img[data-src]
 *             > a.review-card-heading > .review-card-name
 *   语言切换（.lang-menu-item）、站点导航、目录分类卡（.category-top-card）
 *   都不是站点卡片，必须排除。
 *
 * 页面类型（parse 只拿得到 url + html，拿不到 intent，所以按 URL 分流）：
 *   /zh/3760/pornhubhentai           → 本目录页 → list（卡片 = 外站）
 *   /zh/<分类 slug>                  → 分类目录页（如 hentai-streaming-sites）→ list
 *   /zh/<id>/<slug>                  → 站内评测详情页 → detail（title/pic/desc）
 *   其他语言前缀 /xx/... 同理。
 *   外部域名（卡片直接指向的外站）→ 通用 og 信息 detail 兜底。
 *
 * 契约：docs/SCRIPT_API.md，engine.js。只用 DOMParser，不硬编码代理。
 */

const SITE = 'https://theporndude.com';   /* 站点根地址 */
const ENTRY_PATH = '/zh/3760/pornhubhentai';   /* 目录入口路径 */
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';   /* 移动端 UA */

/* 懒加载占位图，不能当卡片图。 */
const PLACEHOLDER_RE = /(?:tinyloader|placeholder|blank\.(?:gif|png|svg)|spacer\.(?:gif|png))/i;   /* 占位图地址正则（此类地址不能当封面） */

/* ---------------- 基础工具 ---------------- */

/* norm(s)：文本归一化（去标签/压空白） */
function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

/* attr(el, name)：取属性（兼容 data-* 与懒加载属性） */
function attr(el, name) {
  return el && el.getAttribute ? (el.getAttribute(name) || '') : '';
}

/* textOf(el)：取元素可见文本（已归一化） */
function textOf(el) {
  return norm(el && el.textContent);
}

/* isHttp(u)：判断是否为 http(s) 绝对地址 */
function isHttp(u) {
  return /^https?:\/\//i.test(String(u || ''));
}

/* absUrl(u, base)：相对地址补全为绝对地址 */
function absUrl(u, base) {
  let raw = String(u == null ? '' : u).trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.indexOf('//') === 0) return 'https:' + raw;
  if (/^(?:javascript|data|mailto|tel|blob):/i.test(raw)) return '';
  if (raw.charAt(0) === '/') return SITE + raw;
  try { return new URL(raw, base || SITE + '/').href; } catch (e) { return ''; }
}

/* pathOf(u)：取路径（判断页面类型用） */
function pathOf(u) {
  try { return new URL(String(u || ''), SITE).pathname.replace(/\/+$/, '') || '/'; } catch (e) { return ''; }
}

/* hostOf(u)：取主机名（小写） */
function hostOf(u) {
  try { return new URL(String(u || ''), SITE).host; } catch (e) { return ''; }
}

/* 本站域名（theporndude.com；多语言用同域 /zh、/de 路径）。 */
/* ownHost(u)：判断是否本站域名
  目录站会大量跳外部站点，解析逻辑必须先分清站内/站外。
*/
function ownHost(u) {
  return /^https?:\/\/(?:[^/]+\.)?theporndude\.com(?::\d+)?(?:\/|$)/i.test(String(u || ''));
}

/* getDoc(html)：HTML → Document（失败返回 null） */
function getDoc(html) {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    return doc && doc.body ? doc : null;
  } catch (e) {
    return null;
  }
}

/* 从 meta 取 content（兼容属性顺序）；doc 不可用时走正则。 */
/* metaContent(doc, html, key)：读 meta 内容
  支持 og:* 与 name= 两种写法，html 作为兜底正则。
*/
function metaContent(doc, html, key) {
  if (doc) {
    const el = doc.querySelector('meta[property="' + key + '"], meta[name="' + key + '"]');
    if (el) return norm(attr(el, 'content'));
  }
  const src = String(html || '');
  const re = new RegExp('<meta\\b[^>]*(?:property|name)\\s*=\\s*["\']' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*>', 'i');
  const tag = src.match(re);
  if (!tag) return '';
  const c = tag[0].match(/\bcontent\s*=\s*["']([^"']*)["']/i);
  return c ? norm(c[1]) : '';
}

/* 卡片图：优先 data-src（懒加载真图），跳过占位图/内联 data:。 */
/* picOf(img)：取图片地址（src / data-src / srcset 取最大） */
function picOf(img) {
  if (!img) return '';
  const cands = [attr(img, 'data-src'), attr(img, 'src')];
  for (let i = 0; i < cands.length; i++) {
    const u = absUrl(cands[i]);
    if (u && isHttp(u) && !PLACEHOLDER_RE.test(u)) return u;
  }
  return '';
}

/* ---------------- 卡片 ---------------- */

/* 只认 related-sites 里的 .review-card；语言菜单、导航、分类卡天然不在其中。 */
/* cardsFromDom(doc, base)：从 DOM 抽卡片
  以"重复出现的容器"为启发式，返回卡片数组。
*/
function cardsFromDom(doc, base) {
  const out = [];
  const seen = {};
  const nodes = doc.querySelectorAll('.review-card');
  Array.prototype.slice.call(nodes).forEach(function (card) {
    const title = textOf(card.querySelector('.review-card-name')) ||
      norm(attr(card.querySelector('img.review-card-img'), 'alt')).split(',')[0].trim();
    const internal = absUrl(attr(card, 'data-internal-link') ||
      attr(card.querySelector('a.review-card-link'), 'href'), base);
    const external = absUrl(attr(card, 'data-external-link'), base);
    /* 卡片 = 外站：优先用卡片上的外站地址；没有外站地址的（dead site）跳过。 */
    const url = (isHttp(external) && !ownHost(external)) ? external
      : (isHttp(internal) && !ownHost(internal) ? internal : '');
    if (!title || !url || seen[url]) return;
    let pic = '';
    const imgs = card.querySelectorAll('img');
    for (let i = 0; i < imgs.length; i++) {
      pic = picOf(imgs[i]);
      if (pic) break;
    }
    /* 图片全失效时，卡片仍保留（标题 + 链接），withPic 由实测统计。 */
    seen[url] = 1;
    out.push({ title: title, pic: pic, desc: '', url: url });
  });
  return out;
}

/* DOMParser 缺失时的兜底：按 review-card 分块正则提取。 */
/* cardsFromHtml(html, base)：正则兜底抽卡片
  DOM 抽取为空时使用；宁可少抓，也不抓脏数据。
*/
function cardsFromHtml(html, base) {
  const out = [];
  const seen = {};
  const chunks = String(html || '').split('<div class="review-card ');
  for (let i = 1; i < chunks.length; i++) {
    const c = chunks[i].split('<div class="review-card ')[0];
    const titleM = c.match(/review-card-name[^>]*>([\s\S]*?)</);
    const title = titleM ? norm(titleM[1].replace(/<[^>]+>/g, ' ')) : '';
    const extM = c.match(/data-external-link="([^"]*)"/);
    const intM = c.match(/data-internal-link="([^"]*)"/);
    const url = absUrl(extM && extM[1], base) || absUrl(intM && intM[1], base);
    let picM = c.match(/data-src="([^"]+)"/);
    if (!picM) picM = c.match(/<img[^>]+class="review-card-img"[^>]+src="([^"]+)"/);
    const pic = picM ? absUrl(picM[1]) : '';
    if (!title || !url || ownHost(url) || seen[url]) continue;
    seen[url] = 1;
    out.push({ title: title, pic: pic, desc: '', url: url });
  }
  return out;
}

/* ---------------- 分类 ---------------- */

/* 分类来源：面包屑当前分类 + 页面底部 .category-top-cards 目录（每张 = 一个分类）。
 * 这两处是站点的分类区块；语言菜单、搜索标签不进 cats。 */
/* catsOf(doc, html, base)：提取分类列表
  返回 [{ title, url }]，只保留站内链接。
*/
function catsOf(doc, html, base) {
  const out = [];
  const seen = {};
  function push(title, url) {
    title = norm(title);
    url = absUrl(url, base);
    if (!title || !url || !isHttp(url) || !ownHost(url)) return;
    if (seen[url]) return;
    seen[url] = 1;
    out.push({ title: title, url: url });
  }
  if (doc) {
    Array.prototype.slice.call(doc.querySelectorAll('.breadcrumb-category-link')).forEach(function (a) {
      push(textOf(a.querySelector('[itemprop="name"]')) || textOf(a), attr(a, 'href'));
    });
    const wrap = doc.querySelector('.category-top-cards');
    if (wrap) {
      Array.prototype.slice.call(wrap.querySelectorAll('.category-top-card')).forEach(function (card) {
        const a = card.querySelector('a.category-top-card-link') || card.querySelector('a[href]');
        const title = textOf(card.querySelector('.category-top-card-title'));
        push(title, attr(a, 'href'));
      });
    }
    return out;
  }
  const re = /<a[^>]+class="breadcrumb-category-link"[^>]+href="([^"]+)"[^>]*>[\s\S]*?<span[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/span>/gi;
  let m;
  while ((m = re.exec(html))) push(m[2].replace(/<[^>]+>/g, ' '), m[1]);
  const re2 = /<div class="category-top-card [^"]*"[\s\S]*?<a[^>]+class="category-top-card-link"[^>]+href="([^"]+)"[\s\S]*?class="category-top-card-title"[^>]*>([\s\S]*?)<\/div>/gi;
  while ((m = re2.exec(html))) push(m[2].replace(/<[^>]+>/g, ' '), m[1]);
  return out;
}

/* ---------------- 列表 ---------------- */

/* listOf(doc, url, html)：解析列表页
  返回 { type:"list", title, cards }；判断不出标题时用路径兜底。
*/
function listOf(doc, url, html) {
  let cards = doc ? cardsFromDom(doc, url) : [];
  if (!cards.length) cards = cardsFromHtml(html, url);

  if (!cards.length && doc) {
    /* 兜底：页面结构变化/语言路径不同时，收集卡片式外链 */
    const seen = {};
    Array.prototype.forEach.call(doc.querySelectorAll('a[href^="http"]'), function (a) {
      const href = a.getAttribute('href') || '';
      if (!isHttp(href) || ownHost(href) || seen[href]) return;
      const title = norm(a.getAttribute('title') || a.textContent);
      if (!title || title.length < 2 || title.length > 80) return;
      seen[href] = 1;
      const im = a.querySelector('img');
      const pic = im ? (im.getAttribute('src') || im.getAttribute('data-src') || '') : '';
      cards.push({ title: title, url: href, pic: pic, desc: '' });
    });
  }
  if (!cards.length) {
    throw new Error('目录页未解析到卡片（HTML ' + String(html || '').length + ' 字节）；可能被拦截或需要人机验证');
  }

  const cats = catsOf(doc, html, url);
  const catTitle = doc ? textOf(doc.querySelector('.breadcrumb-category-link [itemprop="name"]')) : '';

  let title = catTitle;
  if (!title && doc) {
    const h1 = doc.querySelector('h1');
    title = norm(h1 && h1.textContent).replace(/\s*[-–—|]\s*Review\s*$/i, '').replace(/\s+Review\s*$/i, '').trim();
  }
  if (!title) title = norm(metaContent(doc, html, 'og:title')).split(/\s+[&|]\s+/)[0].trim();
  if (!title) title = '站点目录';

  return { type: 'list', title: title, cats: cats, cards: cards };
}

/* ---------------- 详情 ---------------- */

/* 站内评测页：/xx/<id>/<slug>。 */
/* isReviewPath(path)：判断是否为站点点评页 */
function isReviewPath(path) {
  return /^\/[a-z]{2}(?:-[a-z]{2})?\/\d+\/[^/]+$/i.test(String(path || ''));
}

/* detailOf(doc, url, html)：解析本站点评页
  返回 detail 结构；外链地址放进 blocks 的按钮，点击直接跳转。
*/
function detailOf(doc, url, html) {
  const titleEl = doc && (doc.querySelector('.link-title-name') || doc.querySelector('h1'));
  let title = textOf(titleEl);
  title = title.replace(/\s*[-–—|]\s*Review\s*$/i, '').replace(/\s+Review\s*$/i, '').trim();
  if (!title) {
    title = norm(metaContent(doc, html, 'og:title'))
      .replace(/\s*[&|]\s*.*$/, '')
      .replace(/\s*[-–—|]\s*Review\s*$/i, '')
      .trim();
  }

  let pic = '';
  if (doc) {
    const imgs = [
      doc.querySelector('#site-description .example-thumb-img'),
      doc.querySelector('.link-thumb .example-thumb-img'),
      doc.querySelector('#site-description img')
    ];
    for (let i = 0; i < imgs.length; i++) {
      pic = picOf(imgs[i]);
      if (pic) break;
    }
  }
  if (!pic) pic = norm(metaContent(doc, html, 'og:image'));

  const desc = norm(metaContent(doc, html, 'og:description') ||
    metaContent(doc, html, 'description'));

  let rating = 0;
  if (doc) {
    const r = doc.querySelector('.review-rating-value') || doc.querySelector('.review-rating[data-rating]');
    rating = parseFloat(doc.querySelector('.review-rating-value') ? textOf(r) : attr(r, 'data-rating')) || 0;
  }

  /* tags / 可点分类：面包屑分类（点标签 → 分类列表页）。 */
  const tags = [];
  if (doc) {
    Array.prototype.slice.call(doc.querySelectorAll('.breadcrumb-category-link')).forEach(function (a) {
      const t = textOf(a.querySelector('[itemprop="name"]')) || textOf(a);
      const u = absUrl(attr(a, 'href'), url);
      if (t && u) tags.push({ title: t, url: u });
    });
  }

  /* 本目录站没有视频源：blocks 至少给一项，engine 才不会把 detail 当空数据
     （engine.js isEmptyData: detail 需要 play 或 blocks）。 */
  const blocks = [];
  if (pic) blocks.push({ type: 'image', url: pic, ratio: 1, fit: 'contain', radius: 12 });
  blocks.push({ type: 'title', text: title || '站点评测', size: 'xl' });
  if (rating > 0) blocks.push({ type: 'rating', value: rating, max: 5, showValue: true });
  if (desc) blocks.push({ type: 'text', text: desc, muted: true, lines: 10 });
  if (tags.length) blocks.push({ type: 'chips', items: tags.map(function (t) { return t.title; }) });
  blocks.push({ type: 'notice', kind: 'info', text: '这是目录站的站点评测页，不提供视频源；播放请前往对应外站。' });

  return {
    type: 'detail',
    detail: {
      title: title || '站点评测',
      pic: pic,
      desc: desc,
      play: '',
      tags: tags,
      blocks: blocks
    }
  };
}

/* 卡片 url 指向外站时，App 会带着外站地址进 detail：
   用页面自带的 og 信息兜底，至少 title/pic/desc 不为空。 */
/* externalDetail(url, doc, html)：外链站点的降级详情
  无法抓取外部内容时，至少给出站点名、简介与外链按钮。
*/
function externalDetail(url, doc, html) {
  let title = norm(metaContent(doc, html, 'og:title')) || (doc && norm(doc.title)) || '';
  const pic = norm(metaContent(doc, html, 'og:image'));
  const desc = norm(metaContent(doc, html, 'og:description') || metaContent(doc, html, 'description'));
  const host = hostOf(url) || String(url || '');
  if (!title) title = host || '外部站点';

  const blocks = [];
  if (pic) blocks.push({ type: 'image', url: pic, ratio: 1.5, fit: 'cover', radius: 12 });
  blocks.push({ type: 'title', text: title, size: 'xl' });
  if (desc) blocks.push({ type: 'text', text: desc, muted: true, lines: 10 });
  blocks.push({ type: 'notice', kind: 'info', text: '外部站点：' + host + '（目录页只收录简介，播放请在该站进行）' });

  return {
    type: 'detail',
    detail: { title: title, pic: pic, desc: desc, play: '', tags: [], blocks: blocks }
  };
}

/* 入口页按需求必须是 list（卡片=外站）。但 engine.run 的 opts.intent 不会传给
 * parse，同一 URL 被当详情页打开时没法区分；这里顺手挂上本页自身的 detail 字段：
 * 列表页只读 cards/cats，详情页（detail.js）优先读 data.detail，两边都可用。 */
/* entryList(doc, url, html)：目录首页/入口列表
  返回 { type:"home", cats, sections }；目录站以分类入口为主。
*/
function entryList(doc, url, html) {
  const data = listOf(doc, url, html);
  const own = detailOf(doc, url, html);
  if (own && own.detail) data.detail = own.detail;
  return data;
}

/* ---------------- 导出 ---------------- */

export default {
  name: 'The Porn Dude 目录',
  icon: '📇',
  site: SITE,
  group: '目录',
  net: { ua: MOBILE_UA, timeout: 30 },

  home() {
    return SITE + ENTRY_PATH;
  },

  parse(url, html) {
    let u = String(url || '').trim() || (SITE + ENTRY_PATH);
    if (!isHttp(u)) u = SITE + (u.charAt(0) === '/' ? u : '/' + u);
    const doc = getDoc(html);

    /* 卡片直接指向的外站：给个 og 兜底详情，避免详情页报错。 */
    if (isHttp(u) && !ownHost(u)) return externalDetail(u, doc, html);

    const path = pathOf(u);

    /* 本脚本的入口目录页：虽然路径形状也像评测页，但按需求当列表页。 */
    if (path === ENTRY_PATH || path.indexOf(ENTRY_PATH) === 0) return entryList(doc, u, html);

    /* 其他 /xx/<id>/<slug> 是站内评测详情页。 */
    if (isReviewPath(path)) return detailOf(doc, u, html);

    /* /xx/<分类 slug>、/xx、分页等当列表页（同一个 review-card 网格）。 */
    return listOf(doc, u, html);
  }
};
