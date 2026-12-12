/* ============================================================
   XNXX · JavaScript 站点脚本（全中文注释版）
   ------------------------------------------------------------
   覆盖页面：首页、列表/分类、搜索、详情页
   依赖：parse(url, html)；缩略图有 1/2/3 号变体，需要 fixThumbNum 归一
   已知限制：详情页播放地址藏在 JS 参数里（playerArg），字段变了会取不到
   ============================================================ */

/*
 * xnxx 站点脚本（https://www.xnxx.tv/ → 302 → https://www.xnxx.com/）
 *
 * 结构要点（实测 2026-12）：
 *  - 首页 .com 根路径是「分类磁贴」目录（160 个 .thumb-block.thumb-cat），不是视频流；
 *    真实视频卡片在 /best、/todays-selection 等列表页。
 *  - 列表页卡片：div.thumb-block（/best 上还带 .video 与 a.thumb-link；
 *    /todays-selection 上是 div[id^="video_"]），封面在 img[data-src]，
 *    兜底 data-sfwthumb / data-mzl / source[data-srcset]。
 *  - 部分卡片模板带 THUMBNUM 占位符（服务端只给模板，靠页面 JS 补全）；
 *    URL 里把 THUMBNUM 换成 0 即可正常打开（实测 200 且含播放器）。
 *  - 详情页播放器变量：html5player.setVideoUrlHigh / setVideoUrlLow / setVideoHLS，
 *    JSON-LD 里还有 contentUrl（mp4）；封面 og:image / setThumbUrl。
 *
 * 不写死代理：首页根路径需要补抓一个列表页时，复用当前站点在 DB 里的 net 配置。
 */

const UA = 'Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';   /* 移动端 UA */
const SITE = 'https://www.xnxx.com';   /* 站点根地址 */
const LIST_HOME = SITE + '/best';                 // 首页根路径的列表回退（干净、无 THUMBNUM）   /* 列表首页路径 */
const LIST_HOME_ALT = SITE + '/todays-selection'; // 第二回退   /* 备用列表入口（站点 A/B 两套首页） */

/* clean(s)：文本归一化（去标签/解码实体/压空白） */
function clean(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

/* THUMBNUM 是服务端模板占位符；替换为 0 实测可打开（视频页 200）。 */
/* fixThumbNum(s)：缩略图编号归一
  站点有 1/2/3 号缩略图变体，统一成可用的一张，避免部分卡片无图。
*/
function fixThumbNum(s) {
  return String(s == null ? '' : s).replace(/THUMBNUM/g, '0');
}

/* abs(u, base)：相对地址补全 */
function abs(u, base) {
  let s = clean(u);
  if (!s) return '';
  s = s.replace(/&amp;/g, '&');
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  const b = String(base || SITE).replace(/\/+$/, '');
  return b + (s.charAt(0) === '/' ? s : '/' + s);
}

/* hostOf(u)：取主机名 */
function hostOf(u) {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(u || ''));
  return m ? m[1].toLowerCase() : '';
}

/* pathOf(u)：取路径 */
function pathOf(u) {
  try { return new URL(String(u), SITE).pathname || '/'; } catch (e) { return '/'; }
}

/* JS 字符串字面量 → 普通字符串（处理 \/、\uXXXX、转义引号）。 */
/* decodeJs(s)：解码 JS 字符串里的转义
  播放参数常被 \u002F、\/ 转义，解码后再判断 m3u8/mp4。
*/
function decodeJs(s) {
  return String(s == null ? '' : s)
    .replace(/\\u([0-9a-fA-F]{4})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/\\x([0-9a-fA-F]{2})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/\\\//g, '/')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/&amp;/g, '&');
}

/* meta(doc, name)：读 meta 标签内容 */
function meta(doc, name) {
  if (!doc) return '';
  const el = doc.querySelector('meta[property="' + name + '"],meta[name="' + name + '"]');
  return el ? clean(el.getAttribute('content')) : '';
}

/* 取 html5player.setXxx('...') 的字符串参数。 */
/* playerArg(html, fn)：从播放器初始化代码里取参数
  形如 html5player.setVideoUrlHigh("…")，按函数名定位后取引号内地址。
*/
function playerArg(html, fn) {
  const re = new RegExp('html5player\\.' + fn + '\\s*\\(\\s*[\'"]([^\'"]+)[\'"]', 'i');
  const m = re.exec(String(html || ''));
  return m ? decodeJs(m[1]) : '';
}

/* fromJsonLd(doc)：读 JSON-LD（标题/封面/时长） */
function fromJsonLd(doc) {
  const out = {};
  if (!doc) return out;
  const scripts = Array.prototype.slice.call(doc.querySelectorAll('script[type="application/ld+json"]'));
  for (let i = 0; i < scripts.length; i++) {
    let j = null;
    try { j = JSON.parse(scripts[i].textContent || '{}'); } catch (e) { continue; }
    const arr = Array.isArray(j) ? j : (j['@graph'] || [j]);
    for (let k = 0; k < arr.length; k++) {
      const x = arr[k] || {};
      const ty = String(x['@type'] || '');
      if (/VideoObject|Movie|Clip/i.test(ty)) {
        out.contentUrl = decodeJs(x.contentUrl || (x.video && x.video.contentUrl) || '');
        out.thumbnail = decodeJs(x.thumbnailUrl || '');
        out.name = clean(x.name || '');
        out.duration = x.duration || '';
        return out;
      }
    }
  }
  return out;
}

/* ---------------- 列表 ---------------- */

/* cardNodes(doc)：找出卡片节点集合（重复容器启发式） */
function cardNodes(doc) {
  const nodes = [];
  const seen = [];
  const push = function (n) {
    if (!n || seen.indexOf(n) >= 0) return;
    seen.push(n);
    nodes.push(n);
  };
  Array.prototype.forEach.call(doc.querySelectorAll('div.thumb-block, div[id^="video_"], div[id^="video-thumb-"]'), push);
  return nodes;
}

/* pickPic(node)：从节点取封面 */
function pickPic(node) {
  const img = node.querySelector('img');
  let pic = '';
  if (img) {
    pic = img.getAttribute('data-src') || img.getAttribute('data-original') ||
      img.getAttribute('data-srcset') || img.getAttribute('src') || '';
  }
  if (!pic || /lightbox-blank|blank\.(?:gif|png)|spacer/i.test(pic)) {
    const ss = node.querySelector('source[data-srcset], img[data-srcset]');
    if (ss) {
      const set = ss.getAttribute('data-srcset') || ss.getAttribute('srcset') || '';
      const first = set.split(',')[0] || '';
      pic = clean(first.split(/\s+/)[0]);
    }
  }
  if (!pic) {
    const dv = node.getAttribute('data-video');
    if (dv) {
      try {
        const j = JSON.parse(dv);
        pic = j.sfwThumbUrl || j.mozaiqueListing || j.pic || '';
      } catch (e) { }
    }
  }
  if (pic && /THUMBNUM/.test(pic) && img) {
    /* 模板占位封面：优先用同一张卡上已补全的 data-sfwthumb / data-mzl。 */
    const alt = img.getAttribute('data-sfwthumb') || img.getAttribute('data-mzl') || '';
    pic = alt || fixThumbNum(pic);
  }
  return fixThumbNum(pic);
}

/* pickTitle(node)：从节点取标题 */
function pickTitle(node) {
  const tEl = node.querySelector('a.title[title], a.title, .thumb-under a[title], .thumb-under p a, p.title a, a[title]');
  let title = tEl ? (tEl.getAttribute('title') || tEl.textContent) : '';
  if (!title) {
    const img = node.querySelector('img');
    title = img ? (img.getAttribute('alt') || '') : '';
  }
  return clean(title);
}

/* extractCards(doc, url)：列表页卡片抽取
  返回卡片数组；按 URL 去重，空标题跳过。
*/
function extractCards(doc, url) {
  const base = (String(url || '').match(/^https?:\/\/[^/]+/) || [SITE])[0];
  const out = [];
  const seen = {};
  cardNodes(doc).forEach(function (node) {
    const cls = node.className || '';
    if (/\bthumb-cat\b|\bthumb-ad\b/.test(cls)) return;
    const a = node.querySelector('a.thumb-link[href]') ||
      node.querySelector('a[href*="/video"]') ||
      node.querySelector('div.thumb-under a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!/\/video[-/]/i.test(href)) return;
    const url2 = abs(fixThumbNum(href), base);
    if (!url2 || seen[url2]) return;
    const pic = pickPic(node);
    if (!pic) return;   /* 没有封面的多半是广告/导航块 */
    seen[url2] = 1;
    out.push({ title: pickTitle(node), url: url2, pic: abs(pic, base) });
  });
  return out;
}

/* ---------------- 分类 ---------------- */

/* extractCats(doc, url)：提取分类
  只保留站内链接，避免把广告外链当分类。
*/
function extractCats(doc, url) {
  const base = (String(url || '').match(/^https?:\/\/[^/]+/) || [SITE])[0];
  const out = [];
  const seen = {};
  const push = function (a) {
    const href = abs(a.getAttribute('href'), base);
    if (!href || !/^https?:\/\//i.test(href)) return;
    if (hostOf(href) !== hostOf(base) && !/(?:^|\.)xnxx\.com$/i.test(hostOf(href))) return;
    const p = pathOf(href);
    if (!/^\/(?:best|hits|tags|todays-selection|search\/|pornstars|channels|collections|new|hot)/i.test(p)) return;
    if (/^\/(?:history|account|upload|signup|login)/i.test(p)) return;
    if (seen[href]) return;
    const title = clean(a.getAttribute('title') || a.textContent);
    if (!title || title.length > 24) return;
    seen[href] = 1;
    out.push({ title: title, url: href });
  };
  Array.prototype.forEach.call(
    doc.querySelectorAll('#mobile-menu a[href], #mobile-cat-list a[href], #side-cat-list a[href], .side-cat-list a[href]'),
    push
  );
  /* 去重后保留前 14 个，避免把整站标签塞进分类条。 */
  return out.slice(0, 14);
}

/* ---------------- 详情 ---------------- */

/* isDetailUrl(u, html)：判断详情页
  先看路径特征，再用 HTML 里的播放器标记兜底。
*/
function isDetailUrl(u, html) {
  if (/\/video[-/]/i.test(pathOf(u))) return true;
  return /html5player\.setVideo(?:UrlHigh|UrlLow|HLS)\s*\(/i.test(String(html || ''));
}

/* extractDetail(url, html, doc)：解析详情页
  返回 detail 结构；播放地址依次尝试 JSON-LD、playerArg、直链正则。
*/
function extractDetail(url, html, doc) {
  const ld = fromJsonLd(doc);
  let title = meta(doc, 'og:title') || playerArg(html, 'setVideoTitle') || ld.name;
  if (!title && doc) {
    const h1 = doc.querySelector('h1');
    if (h1) title = clean(h1.textContent);
  }
  if (!title) {
    const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
    if (tm) title = clean(decodeJs(tm[1].replace(/<[^>]+>/g, ' ')).replace(/\s*[-–—|｜].*$/, ''));
  }

  let pic = meta(doc, 'og:image') || meta(doc, 'twitter:image') ||
    decodeJs(playerArg(html, 'setThumbUrl')) || ld.thumbnail;
  pic = abs(fixThumbNum(pic), url);

  /* 优先 mp4（setVideoUrlHigh 通常就是 mp4_sd.mp4）；其次 JSON-LD contentUrl；
     最后才回退 m3u8。三者都是可直接播放的直链。 */
  const high = decodeJs(playerArg(html, 'setVideoUrlHigh'));
  const low = decodeJs(playerArg(html, 'setVideoUrlLow'));
  const hls = decodeJs(playerArg(html, 'setVideoHLS'));
  let play = high || low || ld.contentUrl || hls || '';
  play = fixThumbNum(play);

  const tags = [];
  const seen = {};
  const addTag = function (t) {
    t = clean(t);
    if (!t || t.length > 18 || seen[t]) return;
    seen[t] = 1;
    tags.push(t);
  };
  if (doc) {
    Array.prototype.forEach.call(doc.querySelectorAll('a[href*="/tags/"]'), function (a) {
      addTag(a.textContent);
    });
  }
  /* 详情页没有 /tags/ 链接时，用 meta keywords 兜底。 */
  if (!tags.length) {
    const kw = meta(doc, 'keywords');
    if (kw) kw.split(/[,，]/).forEach(addTag);
  }

  return {
    type: 'detail',
    detail: {
      kind: 'video',
      title: title,
      pic: pic,
      play: play,
      desc: ld.duration ? ('时长 ' + String(ld.duration).replace(/^PT|S$/g, '') + ' 秒') : '',
      tags: tags.slice(0, 12)
    }
  };
}

/* ---------------- 首页根路径补抓列表 ---------------- */

/* 复用当前站点在 DB 里的网络配置（代理/DoH），脚本本身不写代理。 */
/* siteNet()：给脚本内自定义请求用的选项（UA/Referer） */
function siteNet() {
  try {
    if (typeof DB === 'undefined' || !DB || typeof DB.sites !== 'function') return null;
    const list = DB.sites() || [];
    const cand = list.filter(function (s) {
      return s && /xnxx\./i.test(String(s.site || ''));
    });
    const proxy = cand.filter(function (s) { return s.net && s.net.mode === 'proxy'; });
    const pick = proxy[0] || cand[0];
    return pick ? (pick.net || null) : null;
  } catch (e) { return null; }
}

async function fetchPage(url) {
  const headers = { 'User-Agent': UA, 'Referer': SITE + '/' };
  const net = siteNet();
  try {
    if (typeof Net !== 'undefined' && Net && Net.request) {
      const r = await Net.request('GET', url, { timeout: 25, net: net, headers: headers });
      if (r && r.txt && r.txt.length > 1000) return r.txt;
    }
  } catch (e) { }
  /* 原生请求失败再走 WebView（系统网络栈）；列表可能被虚拟化，只作兜底。 */
  try {
    if (typeof Net !== 'undefined' && Net && Net.webFetch) {
      const wr = await Net.webFetch(url, { timeout: 25000, ua: UA });
      if (wr && wr.txt) return wr.txt;
    }
  } catch (e2) { }
  return '';
}

/* isHomePath(u)：判断是否首页路径 */
function isHomePath(u) {
  const p = pathOf(u);
  return p === '/' || p === '' || /^\/index\.(?:php|html?)$/i.test(p);
}

/* ---------------- 入口 ---------------- */

export default {
  name: 'XNXX',
  icon: '🎬',
  site: SITE,
  net: { ua: UA, timeout: 30 },

  home() { return SITE + '/'; },

  search(kw) {
    return SITE + '/search/' + encodeURIComponent(String(kw || '').replace(/\s+/g, '+')) + '?top';
  },

  async parse(url, html) {
    const u = String(url || SITE + '/');
    const doc = (typeof DOMParser !== 'undefined')
      ? new DOMParser().parseFromString(String(html || ''), 'text/html')
      : null;

    if (isDetailUrl(u, html)) return extractDetail(u, html, doc);

    const cats = extractCats(doc, u);
    let cards = extractCards(doc, u);

    /* 根路径是分类目录，本身没有视频卡片：补抓一个真实列表页。 */
    if (isHomePath(u) && cards.length < 20) {
      const sources = [LIST_HOME, LIST_HOME_ALT];
      for (let i = 0; i < sources.length && cards.length < 20; i++) {
        const h = await fetchPage(sources[i]);
        if (!h) continue;
        const d = new DOMParser().parseFromString(h, 'text/html');
        const list = extractCards(d, sources[i]);
        if (list.length > cards.length) cards = list;
        if (!cats.length) cats.push.apply(cats, extractCats(d, sources[i]));
      }
    }

    let title = '';
    if (doc) {
      const h1 = doc.querySelector('h1, .header-title, .title-page');
      if (h1) title = clean(h1.textContent);
    }
    if (!title) title = isHomePath(u) ? '最佳影片' : clean(pathOf(u).split('/').filter(Boolean).pop() || '列表');

    return { type: 'list', title: title, cats: cats, cards: cards };
  }
};
