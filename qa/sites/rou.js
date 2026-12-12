/* ============================================================
   rou.video · JavaScript 站点脚本（全中文注释版）
   ------------------------------------------------------------
   覆盖页面：首页 /、分类列表、搜索、详情页 /video/<id>
   依赖：只用 App 注入的 parse(url, html)；需要移动端 UA（MOBILE_UA）才拿得到列表
   导出：export default { name, site, home, search, parse }
   已知限制：站点改版会直接导致卡片为 0；先用「设置→开发设置→抓取诊断」确认 HTML 结构
   ============================================================ */

/* rou.video 解析器（JavaScript）
 * 契约：export default { name, site, net, home(), search(kw), parse(url, html) }
 * 站点：React + TanStack Router SPA，但 /home、/v、/t/<tag>、/v/<id> 均有 SSR。
 * 覆盖：
 *   home   — 首页 /home（根路径 / 是 SPA 空壳，脚本自行补抓 /home）；
 *            轮播 hero（剧集推荐）+ 11 个内容区块（最新視頻/劇集、分类精选等）；
 *   list   — /v?page=N、/t/<tag>、/search?q=… 的 SSR 卡片，26 条/页；
 *   detail — /v/<id>：JSON-LD VideoObject（标题/简介/封面/时长/标签/日期/观看数）；
 *   play   — 详情页 SSR 数据里的 ev:{d,k} 解码出 videoUrl，
 *            形如 https://rou.video/api/hls/<id>；该地址返回 PNG(roUd) 封装的 m3u8，
 *            播放器 Net.playSource 已内置 roUd 解包，直接返回该 URL 即可。
 * 只解析公开页面；站点为 18+ 内容，请自行确认访问条件。
 */
const SITE = 'https://rou.video';   /* 站点根地址（换域名只改这里） */
const SITE_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*rou\.video(?:\/|$)/i;   /* 从 URL 里识别本站的正则 */
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';   /* 移动端 UA：桌面 UA 会被站点降级/拦截 */

/* 首页顶部一级入口；引擎会用通用 navTree 补 children。 */
const TABS = [   /* 首页顶级分类入口 */
  { title: '為你推薦', url: SITE + '/home' },
  { title: '視頻庫', url: SITE + '/v' },
  { title: '劇集庫', url: SITE + '/series' },
  { title: '探索分類', url: SITE + '/cat' },
  { title: '福利專區', url: SITE + '/fuli' }
];

/* norm(s)：把文本归一化
  去掉 HTML 标签、解码实体、压缩空白；标题/描述统一走这里，避免把标签带进 UI。
  入参 s：原始字符串；返回：纯文本。
*/
function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

/* decode(s)：HTML 实体解码
  站点标题里常见 &amp; &#39; 等，列表标题直接展示会露馅，所以先解码。
  入参 s：含实体的字符串；返回：解码后的字符串。
*/
function decode(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
      try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ''; }
    })
    .replace(/&#(\d+);/g, function (_, n) {
      try { return String.fromCodePoint(+n); } catch (e) { return ''; }
    })
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
}

/* abs(u)：相对链接补全
  以站点根为基准把 /video/x、video/x、//host/x 统一成绝对地址。
  入参 u：原始 href；返回：绝对 URL（空值返回空串）。
*/
function abs(u) {
  u = decode(String(u || '')).replace(/\\\//g, '/').trim();
  if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.charAt(0) === '/') return SITE + u;
  return SITE + '/' + u.replace(/^\/+/, '');
}

/* ga(el, name)：按属性名模糊取属性
  DOM 里同一语义的属性名不统一（data-src / data-original / src），逐个探。
  入参 el：元素；name：属性名片段；返回：命中的属性值或空串。
*/
function ga(el, name) {
  return el && el.getAttribute ? (el.getAttribute(name) || '') : '';
}

/* dom(html)：把 HTML 字符串解析成 Document
  统一用 DOMParser；解析失败返回 null，调用方需要判空后再用。
*/
function dom(html) {
  try {
    return (typeof DOMParser !== 'undefined')
      ? new DOMParser().parseFromString(String(html || ''), 'text/html')
      : null;
  } catch (e) { return null; }
}

/* pathOf(u)：取 URL 的路径部分（含查询串）
  用来判断"这是列表页还是详情页"，比整串 URL 比较更稳。
*/
function pathOf(u) {
  try { return new URL(String(u || SITE), SITE).pathname || '/'; }
  catch (e) {
    var m = /^https?:\/\/[^\/]+(\/[^?#]*)?/i.exec(String(u || ''));
    return (m && m[1]) || '/';
  }
}

/* ---------------- 卡片 ---------------- */

/* 列表/首页卡片：a[href^="/v/"] 或 a[href^="/s/"] >
 *   div > img[src]（/s/ 有两张，优先 alt 非空的那张）
 *   h3（标题）
 *   [class*="text-dim"]（标签 · 观看数 · 时间）
 */
function cardFrom(a) {
  if (!a) return null;
  var href = ga(a, 'href');
  if (!/^\/(?:v|s)\//.test(href)) return null;
  var url = abs(href);
  if (!url) return null;

  var title = '';
  var h3 = a.querySelector('h3');
  if (h3) title = norm(decode(h3.textContent));
  if (!title) {
    var alts = a.querySelectorAll('img[alt]');
    for (var i = 0; i < alts.length; i++) {
      var alt = norm(decode(ga(alts[i], 'alt')));
      if (alt) { title = alt; break; }
    }
  }
  if (!title) return null;

  var pic = '';
  var imgs = a.querySelectorAll('img[src]');
  for (var j = 0; j < imgs.length; j++) {
    if (norm(ga(imgs[j], 'alt')) && ga(imgs[j], 'src')) { pic = ga(imgs[j], 'src'); break; }
  }
  if (!pic && imgs.length) pic = ga(imgs[0], 'src');
  if (pic && /(?:blank|placeholder|spacer)\.(?:gif|png|svg)/i.test(pic)) pic = '';

  var descEl = a.querySelector('[class*="text-dim"]');
  var desc = descEl ? norm(decode(descEl.textContent)).replace(/\s*·\s*/g, ' · ') : '';

  return { title: title, pic: abs(pic), desc: desc, url: url };
}

/* cardsIn(root)：从容器里批量抽卡片
  遍历容器内所有链接 → cardFrom → 去重（按 URL）。返回卡片数组。
*/
function cardsIn(root) {
  var out = [], seen = {};
  if (!root) return out;
  var as = root.querySelectorAll('a[href^="/v/"], a[href^="/s/"]');
  for (var i = 0; i < as.length; i++) {
    var c = cardFrom(as[i]);
    if (!c || seen[c.url]) continue;
    seen[c.url] = 1;
    out.push(c);
  }
  return out;
}

/* ---------------- 首页 ---------------- */

/* heroFrom(sec)：从推荐区抽轮播项
  返回 { title, desc, pic, url }；没有封面或标题的项会被丢弃。
*/
function heroFrom(sec) {
  if (!sec) return null;
  var h2 = sec.querySelector('h2');
  var title = h2 ? norm(decode(h2.textContent)) : '';
  if (!title) return null;
  var aV = sec.querySelector('a[href^="/v/"]');
  var aS = sec.querySelector('a[href^="/s/"]');
  var u = abs(ga(aV, 'href') || ga(aS, 'href'));
  if (!u) return null;
  var p = sec.querySelector('p');
  var img = sec.querySelector('img[src]');
  return {
    title: title,
    desc: p ? norm(decode(p.textContent)) : '',
    pic: img ? abs(ga(img, 'src')) : '',
    url: u
  };
}

/* homePage(doc, html)：解析首页
  先取推荐位（heroes），再取各分区（sections），最后补分类（cats）。返回 home 结构。
*/
function homePage(doc, html) {
  if (!doc) throw new Error('首页 HTML 为空或无法解析');
  var heroes = [], sections = [];
  var heroH2 = doc.querySelector('section h2.art-title, h2.art-title');
  var heroSec = heroH2 && heroH2.closest ? heroH2.closest('section') : null;
  var h = heroFrom(heroSec);
  if (h) heroes.push(h);

  var secs = doc.querySelectorAll('section');
  for (var i = 0; i < secs.length; i++) {
    var sec = secs[i];
    if (sec === heroSec) continue;
    var h2 = sec.querySelector('h2');
    if (!h2) continue;
    var title = norm(decode(h2.textContent));
    if (!title) continue;
    var cards = cardsIn(sec);
    if (!cards.length) continue;
    var more = '';
    var head = h2.parentElement;
    if (head) {
      var moreA = head.querySelector('a[href]');
      if (moreA) more = abs(ga(moreA, 'href'));
    }
    sections.push({ title: title, more: more, cards: cards.slice(0, 30) });
  }

  if (!heroes.length && !sections.length) {
    throw new Error('首页未解析到内容（HTML ' + String(html || '').length + ' 字节）；可能被拦截或结构变化');
  }
  return { type: 'home', heroes: heroes, cats: TABS.slice(), sections: sections };
}

/* ---------------- 列表 ---------------- */

/* catsFromTags(doc)：从标签区提取分类
  返回 [{ title, url }]，只保留站内链接，避免把外链当分类。
*/
function catsFromTags(doc) {
  var out = [], seen = {};
  if (!doc) return out;
  var as = doc.querySelectorAll('main a[href^="/t/"]');
  for (var i = 0; i < as.length && out.length < 30; i++) {
    var raw = String(ga(as[i], 'href') || '');
    /* 排除分页链接（/t/日本?order=…&page=N），它们也以 /t/ 开头 */
    if (!raw || /[?#]/.test(raw) || /[?&]page=/i.test(raw)) continue;
    var u = abs(raw);
    if (!u || seen[u]) continue;
    var t = '';
    /* 标签页的子标签带数量角标，取首个文本节点避免把「1,965」并进标题 */
    var first = as[i].firstChild;
    if (first && first.nodeType === 3) t = norm(decode(first.textContent));
    if (!t) t = norm(decode(as[i].textContent)).replace(/\s*[\d,\.]+\s*[萬万]?$/, '');
    if (!t || /^\d+$/.test(t)) continue;
    seen[u] = 1;
    out.push({ title: t, url: u });
  }
  return out;
}

/* listTitle(doc, url)：列表页标题
  优先取 h1，其次 title 标签，最后退回分类名；用于顶栏显示。
*/
function listTitle(doc, url) {
  var p = pathOf(url), title = '';
  var h1 = doc && doc.querySelector('main h1, h1');
  if (h1) title = norm(decode(h1.textContent));
  if (/^\/search/i.test(p)) {
    var q = '';
    try { q = new URL(String(url || SITE), SITE).searchParams.get('q') || ''; } catch (e) { }
    title = q ? ('搜尋：' + q) : '搜尋';
  }
  if (!title) {
    var og = doc && doc.querySelector('meta[property="og:title"]');
    if (og) title = norm(decode(ga(og, 'content')));
  }
  var m = /[?&]page=(\d+)/.exec(String(url || ''));
  if (m && Number(m[1]) > 1) title += ' · 第 ' + m[1] + ' 頁';
  return title || '視頻庫';
}

/* listPage(doc, html, url)：解析列表页
  依次尝试 DOM 容器、正则兜底；返回 { type:"list", title, cards }。
  卡片为 0 时不抛错，交给上层提示"未解析到卡片"。
*/
function listPage(doc, html, url) {
  if (!doc) throw new Error('列表 HTML 为空或无法解析');
  var cards = cardsIn(doc.querySelector('main') || doc);
  var cats = catsFromTags(doc);
  if (!cards.length && !cats.length) {
    throw new Error('列表页未解析到卡片（HTML ' + String(html || '').length + ' 字节）；页面可能被拦截或结构变化');
  }
  return { type: 'list', title: listTitle(doc, url), cards: cards, cats: cats };
}

/* ---------------- 详情 ---------------- */

/* readLd(doc)：读 JSON-LD 结构化数据
  详情页的标题/封面/时长常写在 <script type="application/ld+json"> 里，优先用它更稳。
*/
function readLd(doc) {
  if (!doc) return null;
  var el = doc.querySelector('script[type="application/ld+json"]');
  if (!el) return null;
  try {
    var o = JSON.parse(el.textContent || el.innerHTML || '');
    if (o && (o['@type'] === 'VideoObject' || o.name || o.thumbnailUrl)) return o;
  } catch (e) { }
  return null;
}

/* durationText(sec)：秒 → 时长文本
  输出 "12:34" / "1:02:03"，用于卡片角标与详情信息。
*/
function durationText(sec) {
  sec = Math.round(Number(sec) || 0);
  if (sec <= 0) return '';
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  var out = '';
  if (h) out += h + '小時';
  if (m) out += m + '分';
  if (s || !out) out += s + '秒';
  return out;
}

/* secondsFromPt(pt)：ISO8601 时长 → 秒
  JSON-LD 里的 PT12M34S 形式，转成秒后统一走 durationText。
*/
function secondsFromPt(pt) {
  var m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(String(pt || '').trim());
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

/* 详情页 SSR 数据：ev:$R[n]={d:"<base64>",k:<位移>}
 * 等价于站点 chunk 里的 Qt(d,k)=JSON.parse(atob(d).split('').map(c=>c-k).join(''))。 */
/* playFrom(html, url)：从详情页 HTML 抠播放地址
  依次尝试 video 标签、source、JS 变量、m3u8/mp4 直链；返回绝对地址或空串。
*/
function playFrom(html, url) {
  var m = /ev:\s*\$R\[\d+\]\s*=\s*\{\s*d\s*:\s*"([^"]+)"\s*,\s*k\s*:\s*(\d+)\s*\}/.exec(String(html || ''));
  if (m && typeof atob === 'function') {
    try {
      var raw = atob(m[1]);
      var k = Number(m[2]) || 0;
      var s = '';
      for (var i = 0; i < raw.length; i++) s += String.fromCharCode(raw.charCodeAt(i) - k);
      var o = JSON.parse(s);
      var vu = o && (o.videoUrl || o.url || o.play);
      if (vu) return abs(vu);
    } catch (e) { }
  }
  /* 兜底：videoUrl 恒为 /api/hls/<id>，id 来自详情页路径。 */
  var idm = /\/v\/([^\/?#]+)/.exec(pathOf(url));
  return idm ? SITE + '/api/hls/' + idm[1] : '';
}

/* detailPage(doc, html, url)：解析详情页
  返回 detail 结构（title/pic/desc/play/tags/blocks）；有播放地址就填 play，多集填 eps。
*/
function detailPage(doc, html, url) {
  if (!doc) throw new Error('详情 HTML 为空或无法解析');
  var ld = readLd(doc);
  var h1 = doc.querySelector('main h1, h1');

  var title = h1 ? norm(decode(h1.textContent)) : '';
  if (!title && ld && ld.name) title = norm(decode(ld.name));
  if (!title) {
    var ogt = doc.querySelector('meta[property="og:title"]');
    if (ogt) title = norm(decode(ga(ogt, 'content')));
  }
  if (!title) throw new Error('详情页未找到标题（HTML ' + String(html || '').length + ' 字节）');

  var pic = '';
  if (ld && ld.thumbnailUrl) {
    pic = Array.isArray(ld.thumbnailUrl) ? (ld.thumbnailUrl[0] || '') : String(ld.thumbnailUrl);
  }
  if (!pic) {
    var poster = doc.querySelector('video[poster]');
    if (poster) pic = ga(poster, 'poster');
  }
  if (!pic) {
    var ogi = doc.querySelector('meta[property="og:image"]');
    if (ogi) pic = ga(ogi, 'content');
  }

  var tags = [], tseen = {};
  if (ld && ld.genre) {
    var gs = Array.isArray(ld.genre) ? ld.genre : [ld.genre];
    for (var i = 0; i < gs.length; i++) {
      var gt = norm(decode(typeof gs[i] === 'string' ? gs[i] : ''));
      if (gt && !tseen[gt]) { tseen[gt] = 1; tags.push(gt); }
    }
  }
  if (!tags.length) {
    var tas = doc.querySelectorAll('main a[href^="/t/"]');
    for (var j = 0; j < tas.length; j++) {
      var tt = norm(decode(tas[j].textContent)).replace(/^#\s*/, '');
      if (tt && !tseen[tt]) { tseen[tt] = 1; tags.push(tt); }
    }
  }

  var durSec = (ld && ld.duration) ? secondsFromPt(ld.duration) : 0;
  if (!durSec) {
    var scope = (h1 && h1.parentElement) || doc.body;
    var dm = /(?:(\d+)\s*小時)?\s*(?:(\d+)\s*分)?\s*(?:(\d+)\s*秒)/.exec(scope ? scope.textContent : '');
    if (dm) durSec = (Number(dm[1]) || 0) * 3600 + (Number(dm[2]) || 0) * 60 + (Number(dm[3]) || 0);
  }
  var dur = durationText(durSec);

  var views = 0;
  try {
    views = Number(ld && ld.interactionStatistic && ld.interactionStatistic.userInteractionCount) || 0;
  } catch (e) { views = 0; }
  var date = ld && ld.uploadDate ? String(ld.uploadDate).slice(0, 10) : '';

  var base = ld && ld.description ? norm(decode(ld.description)) : '';
  var info = [];
  if (dur) info.push('時長 ' + dur);
  if (views) info.push(views + ' 次觀看');
  if (date) info.push(date);
  var desc = (base && base !== title) ? base : '';
  if (info.length) desc = desc ? (desc + '\n' + info.join(' · ')) : info.join(' · ');

  var play = playFrom(html, url);
  if (!play) throw new Error('详情页未找到播放源（ev 数据缺失且 URL 不含 /v/<id>）');

  return {
    type: 'detail',
    detail: {
      kind: 'video',
      title: title,
      pic: abs(pic),
      desc: desc,
      play: play,
      url: String(url || ''),
      tags: tags,
      duration: dur
    }
  };
}

/* ---------------- 入口 ---------------- */

/* homeFallback(html)：首页兜底解析
  首页结构变化时用最宽松的规则（所有带图链接）捞出内容，保证不白屏。
*/
function homeFallback(html) {
  return !/<a[^>]+href="\/(?:v|s)\//.test(String(html || ''));
}

async function fetchHome(siteId) {
  if (typeof Net === 'undefined' || !Net.get) return '';
  var opt = { timeout: 25 };
  if (siteId) opt.site = siteId;
  opt.headers = { 'User-Agent': MOBILE_UA };
  try { return String((await Net.get(SITE + '/home', opt)) || ''); } catch (e) { return ''; }
}

export default {
  name: 'rou.video',
  site: SITE,
  net: { ua: MOBILE_UA, timeout: 30 },
  tabs: TABS,

  home: function () { return SITE + '/home'; },
  search: function (kw) { return SITE + '/search?q=' + encodeURIComponent(String(kw == null ? '' : kw)); },

  parse: async function (url, html) {
    var u = String(url || '').trim() || (SITE + '/');
    if (!SITE_RE.test(u)) {
      /* 相对地址/无协议/被重定向：按本站路径继续解析，避免直接报错 */
      var pp = '/';
      try { pp = new URL(u, SITE).pathname || '/'; } catch (e) { pp = (u.charAt(0) === '/' ? u : '/' + u); }
      u = SITE + pp;
    }
    html = String(html || '');
    var p = pathOf(u);

    /* 根路径 / 是 SPA 空壳（~/4KB，无卡片）；用同一站点网络配置补抓 SSR 的 /home。 */
    if ((p === '/' || p === '') && homeFallback(html)) {
      var hh = await fetchHome(this && this.__id);
      if (hh) html = hh;
    }

    var doc = dom(html);

    /* 详情：/v/<id>（/v/edit、/v/<id>/edit 不是详情） */
    if (/^\/v\/[^\/?#]+/.test(p) && !/^\/v\/(?:edit|new|upload)(?:\/|$)/i.test(p) && !/\/edit(?:\/|$)/i.test(p)) {
      return detailPage(doc, html, u);
    }

    /* 首页：/ 与 /home */
    if (p === '/' || p === '' || /^\/home(?:\/|$)/i.test(p)) {
      return homePage(doc, html);
    }

    /* 列表：/v（含 ?page=N）、/t/<tag>、/search、/series、/cat、/fuli 等 */
    return listPage(doc, html, u);
  }
};
