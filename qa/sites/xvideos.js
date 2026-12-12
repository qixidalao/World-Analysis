/* ============================================================
   XVideos · JavaScript 站点脚本（全中文注释版）
   ------------------------------------------------------------
   覆盖页面：首页、列表/分类、搜索、详情页
   依赖：parse(url, html)；列表有两套结构（DOM 与正则兜底）
   已知限制：站点改版时正则兜底可能误抓，表现为标题里混入时长文本
   ============================================================ */

/* xvideos.com 解析器（JavaScript）
 * 契约：export default { name, site, net, home(), search(kw), parse(url, html) }
 * 覆盖：
 *   列表/首页 卡片：div.thumb-block（兼容 .mozaique .thumb），
 *                 标题 .title a[title]，封面 img[data-src] 懒加载地址；
 *   分类 cats：顶部导航里的 /best、/tags、/c/ 链接，/c/ 作为 Categories.children；
 *   详情：og:title / og:image + html5player.setVideoUrlHigh → Low → HLS（mp4 优先，其次 m3u8）。
 * 只解析公开页面；站点为 18+ 内容，请自行确认访问条件。
 */
const SITE = 'https://www.xvideos.com';   /* 站点根地址 */
const SITE_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*xvideos\.com(?:\/|$)/i;   /* 本站域名正则 */
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';   /* 移动端 UA */

/* norm(s)：文本归一化（去标签/压空白） */
function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

/* decode(s)：HTML 实体解码 */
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

/* 绝对化；顺带还原 JS 里的 \/ 转义与 HTML 实体 */
/* abs(u)：相对地址补全 */
function abs(u) {
  u = decode(String(u || '')).replace(/\\\//g, '/').trim();
  if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.charAt(0) === '/') return SITE + u;
  return SITE + '/' + u.replace(/^\/+/, '');
}

/* ga(el, name)：按属性名片段取属性（懒加载属性兼容） */
function ga(el, name) {
  return el && el.getAttribute ? (el.getAttribute(name) || '') : '';
}

/* dom(html)：HTML → Document（失败返回 null） */
function dom(html) {
  try {
    return (typeof DOMParser !== 'undefined')
      ? new DOMParser().parseFromString(String(html || ''), 'text/html')
      : null;
  } catch (e) { return null; }
}

/* pathOf(u)：取路径 */
function pathOf(u) {
  try { return new URL(String(u || SITE), SITE).pathname || '/'; }
  catch (e) {
    var m = /^https?:\/\/[^\/]+(\/[^?#]*)?/i.exec(String(u || ''));
    return (m && m[1]) || '/';
  }
}

/* stripDuration(t)：从标题里剥掉时长文本
  列表标题常带 "12:34"，不剥会在卡片上重复展示。
*/
function stripDuration(t) {
  return norm(String(t || '').replace(/\s+\d+\s*(?:min|sec|mins|secs|h|m)\b.*$/i, ''));
}

/* ---------------- 卡片 ---------------- */

/* cardsFrom(html)：DOM 方式抽卡片 */
function cardsFrom(html) {
  var out = [];
  var seen = {};
  var doc = dom(html);
  if (doc) {
    var blocks = [].slice.call(doc.querySelectorAll('.mozaique .thumb-block, div.thumb-block, .thumb-block'));
    if (!blocks.length) blocks = [].slice.call(doc.querySelectorAll('.mozaique .thumb, .thumb'));
    for (var i = 0; i < blocks.length; i++) {
      var box = blocks[i];
      if (!box.classList || !box.classList.contains('thumb-block')) {
        var p = box.closest ? box.closest('.thumb-block') : null;
        if (p) box = p;
      }
      var a = box.querySelector('.thumb a[href]') || box.querySelector('a[href*="/video"]') || box.querySelector('a[href]');
      if (!a) continue;
      var u = abs(ga(a, 'href'));
      if (!u || !/\/video[.\/\d]/i.test(u) || seen[u]) continue;

      var title = '';
      var tA = box.querySelector('.thumb-under .title a[title], .title a[title], a[title]');
      if (tA) title = norm(decode(ga(tA, 'title')));
      if (!title) {
        var tEl = box.querySelector('.thumb-under .title a, .title a, .title');
        if (tEl) title = norm(decode(tEl.textContent));
      }
      title = stripDuration(title);

      var img = box.querySelector('.thumb img') || box.querySelector('img');
      var pic = ga(img, 'data-src') || ga(img, 'data-src-avif') || ga(img, 'data-mzl') || ga(img, 'src');
      if (pic && /lightbox-blank\.gif/i.test(pic)) pic = '';
      pic = abs(pic);

      var dur = box.querySelector('.duration');
      if (!title) continue;
      seen[u] = 1;
      out.push({ title: title, pic: pic, desc: dur ? norm(dur.textContent) : '', url: u });
    }
  }
  if (!out.length) out = cardsRegex(html);
  return out;
}

/* DOMParser 不可用时的正则兜底（结构相同：thumb-block > a > img[data-src] + .title a[title]） */
/* cardsRegex(html)：正则兜底抽卡片 */
function cardsRegex(html) {
  var out = [];
  var seen = {};
  var re = /<div[^>]*class="[^"]*thumb-block[^"]*"[\s\S]*?(?=<div[^>]*class="[^"]*thumb-block|$)/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var block = m[0];
    var ah = /<a[^>]+href="([^"]*\/video[^"]*)"[^>]*>([\s\S]{0,400}?)<\/a>/i.exec(block);
    if (!ah) continue;
    var u = abs(ah[1]);
    if (!u || seen[u]) continue;
    var title = stripDuration(decode(ga(ah[0], 'title')) || norm(decode(ah[2].replace(/<[^>]+>/g, ' '))));
    var img = (/<img\b[^>]*>/i.exec(block) || [''])[0];
    var pic = ga(img, 'data-src') || ga(img, 'data-mzl') || ga(img, 'src');
    if (pic && /lightbox-blank\.gif/i.test(pic)) pic = '';
    if (!title) continue;
    seen[u] = 1;
    out.push({ title: title, pic: abs(pic), desc: '', url: u });
  }
  return out;
}

/* ---------------- 分类 ---------------- */

/* catsFrom(html)：提取分类
  只收站内链接。
*/
function catsFrom(html) {
  var doc = dom(html);
  var children = [];
  var cseen = {};
  var best = null;
  var tagsLink = null;
  var seen = {};

  function add(list, seenMap, title, href) {
    var u = abs(href);
    var t = norm(decode(title));
    if (!u || !t || seenMap[u]) return;
    seenMap[u] = 1;
    list.push({ title: t, url: u });
  }

  if (doc) {
    var links = [].slice.call(doc.querySelectorAll('#main-cats-sub-list a[href], .head__menu-line a[href], nav a[href]'));
    for (var i = 0; i < links.length; i++) {
      var h = String(ga(links[i], 'href'));
      var t = norm(decode(links[i].textContent));
      if (/^\/c\/[^\/?#]+/i.test(h)) {
        add(children, cseen, t || h.replace(/^\/c\//, '').replace(/-\d+$/, ''), h);
      } else if (/^\/tags\/?$/i.test(h)) {
        if (!tagsLink) tagsLink = { title: t || 'All tags', url: abs(h) };
      } else if (/^\/best(?:\/|$)/i.test(h)) {
        if (!best) best = { title: t || 'Best Videos', url: abs(h) };
      }
    }
    /* 首页/分类页没有顶部 nav 结构时，全页兜底收集 /c/ 链接 */
    if (!children.length) {
      var all = [].slice.call(doc.querySelectorAll('a[href^="/c/"]'));
      for (var j = 0; j < all.length && children.length < 30; j++) {
        add(children, cseen, all[j].textContent, ga(all[j], 'href'));
      }
    }
  }
  if (!children.length && !best) {
    var re = /<a[^>]+href="(\/c\/[^"]+)"[^>]*>([\s\S]{0,80}?)<\/a>/gi;
    var m;
    while ((m = re.exec(html)) !== null && children.length < 30) {
      add(children, cseen, m[2].replace(/<[^>]+>/g, ' '), m[1]);
    }
  }

  var cats = [];
  cats.push(best || { title: 'Best Videos', url: SITE + '/best' });
  if (children.length) {
    cats.push({ title: 'Categories', url: children[0].url, children: children.slice(0, 30) });
  } else {
    cats.push({ title: 'Categories', url: SITE + '/tags' });
  }
  cats.push(tagsLink || { title: 'All tags', url: SITE + '/tags' });
  return cats;
}

/* ---------------- 详情 ---------------- */

/* detailFrom(html, url)：解析详情页
  返回 detail 结构；播放地址优先 m3u8 直链。
*/
function detailFrom(html, url) {
  var doc = dom(html);
  var title = '';
  var pic = '';
  var tags = [];
  var tseen = {};

  if (doc) {
    var ogt = doc.querySelector('meta[property="og:title"], meta[name="og:title"]');
    if (ogt) title = norm(decode(ga(ogt, 'content')));
    var ogi = doc.querySelector('meta[property="og:image"], meta[name="og:image"], meta[itemprop="thumbnailUrl"]');
    if (ogi) pic = abs(ga(ogi, 'content') || ga(ogi, 'href'));
    if (!title) {
      var tEl = doc.querySelector('title');
      if (tEl) title = norm(decode(tEl.textContent)).replace(/\s*[-|]\s*XVIDEOS\.COM\s*$/i, '').trim();
    }
    if (!pic) {
      var poster = doc.querySelector('video[poster]');
      if (poster) pic = abs(ga(poster, 'poster'));
    }
    if (!pic) {
      var im = doc.querySelector('.thumb img[data-src], .video-preview img[data-src]');
      if (im) pic = abs(ga(im, 'data-src'));
    }
    var tl = doc.querySelectorAll('a[href^="/tags/"]');
    for (var i = 0; i < tl.length && tags.length < 24; i++) {
      var h = String(ga(tl[i], 'href'));
      if (!/^\/tags\/[^\/?#]+/i.test(h)) continue;
      var t = norm(decode(tl[i].textContent));
      if (!t || tseen[t]) continue;
      tseen[t] = 1;
      tags.push(t);
    }
  }

  /* 播放地址：高码率 mp4 → 低码率 mp4 → HLS(m3u8) */
  function playerUrl(fn) {
    var re = new RegExp('html5player\\.' + fn + '\\s*\\(\\s*[\'"]([^\'"]+)[\'"]', 'i');
    var m = re.exec(html);
    return m ? abs(m[1]) : '';
  }
  var play = playerUrl('setVideoUrlHigh') || playerUrl('setVideoUrlLow') || playerUrl('setVideoHLS');
  if (!play) {
    var ogv = doc && doc.querySelector('meta[property="og:video"], meta[property="og:video:url"], meta[property="og:video:secure_url"]');
    if (ogv) play = abs(ga(ogv, 'content'));
  }
  if (!play) {
    var vsrc = doc && doc.querySelector('video[src], video source[src], source[src]');
    if (vsrc) play = abs(ga(vsrc, 'src'));
  }
  if (!play) throw new Error('详情页未找到播放地址（html5player.setVideoUrl* 均缺失，HTML ' + String(html || '').length + ' 字节）');

  return {
    type: 'detail',
    detail: {
      kind: 'video',
      title: title || 'XVIDEOS',
      pic: pic,
      desc: '',
      play: play,
      url: url,
      tags: tags
    }
  };
}

/* ---------------- 列表标题 ---------------- */

/* listTitle(p)：列表页标题（取路径最后一段，已美化） */
function listTitle(p) {
  var m;
  if ((m = /^\/c\/([^\/?#]+)/i.exec(p))) {
    var s = m[1].replace(/-\d+$/, '').replace(/_/g, ' ');
    try { s = decodeURIComponent(s); } catch (e) { }
    return norm(s);
  }
  if ((m = /^\/tags\/([^\/?#]+)/i.exec(p))) {
    var g = m[1].replace(/-\d+$/, '');
    try { g = decodeURIComponent(g); } catch (e) { }
    return norm(g);
  }
  if (/^\/best(?:\/|$)/i.test(p)) return 'Best Videos';
  if (/^\/tags(?:\/|$)/i.test(p)) return 'All tags';
  if (/^\/search(?:\/|$)/i.test(p)) return 'Search';
  if (/^\/new(?:\/|$)/i.test(p)) return 'New Videos';
  if (/^\/top(?:\/|$)/i.test(p)) return 'Top Videos';
  return 'XVIDEOS';
}

/* ---------------- 入口 ---------------- */

/* homePage(url, html)：解析首页
  返回 home 结构；首页只给分类与推荐，不强行解析信息流。
*/
function homePage(url, html) {
  var cards = cardsFrom(html);
  if (!cards.length) {
    throw new Error('首页未解析到卡片（HTML ' + String(html || '').length + ' 字节）；可能被反爬页/年龄确认页拦截');
  }
  return {
    type: 'home',
    heroes: [],
    cats: catsFrom(html),
    /* 扁平 cards 是 sections 的镜像：部分宿主/测试工具按列表读取首页卡片，
       负责渲染首页的 browse 页仍以 sections 为准。 */
    cards: cards,
    sections: [{ title: '最新', cards: cards, more: SITE + '/best' }]
  };
}

/* listPage(url, html)：解析列表页
  两套结构依次尝试，返回 { type:"list", title, cards }。
*/
function listPage(url, html) {
  var cards = cardsFrom(html);
  var cats = catsFrom(html);
  var title = listTitle(pathOf(url)) || 'XVIDEOS';
  if (!cards.length && !cats.length) {
    throw new Error('列表页未解析到卡片（HTML ' + String(html || '').length + ' 字节）；页面可能被拦截或结构变化');
  }
  return { type: 'list', title: title, cards: cards, cats: cats };
}

export default {
  name: 'XVIDEOS',
  site: SITE,
  /* 移动端 UA：列表页直接返回 .thumb-block + data-src 结构 */
  net: { ua: MOBILE_UA, timeout: 30 },

  home: function () { return SITE + '/'; },
  search: function (kw) { return SITE + '/?k=' + encodeURIComponent(kw); },

  parse: function (url, html) {
    var u = String(url || '').trim() || (SITE + '/');
    if (!SITE_RE.test(u)) {
      var pp = '/';
      try { pp = new URL(u, SITE).pathname || '/'; } catch (e) { pp = (u.charAt(0) === '/' ? u : '/' + u); }
      u = SITE + pp;
    }
    html = String(html || '');
    var p = pathOf(u);

    /* 详情：/video.<id>/slug 或 /video/<id>/slug */
    if (/\/video[.\/\d]/i.test(p)) return detailFrom(html, u);

    /* 首页 */
    if (p === '/' || p === '' || /^\/index(?:\.html?)?$/i.test(p)) return homePage(u, html);

    /* 其余（/best、/c/、/tags、/search、/new、/top 等）按列表处理 */
    return listPage(u, html);
  }
};
