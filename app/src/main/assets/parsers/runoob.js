/* 菜鸟教程解析器（正式版）
 * 适配源界解析器契约：
 *   name / icon / site / group / home() / search(kw) / parse(url, html) / parse_chapter(url, html)
 *
 * 只解析 runoob.com 的公开教程页；不处理登录、付费或权限内容。
 * 优先使用 WebView 的 DOMParser，Node/旧 WebView 没有 DOMParser 时走正则兜底。
 */

const SITE = 'https://www.runoob.com';
const PARSER_VERSION = '1.1.0';
const SITE_RE = /^https?:\/\/(?:www\.)?runoob\.com(?:\/|$)/i;
const SEARCH_RE = /[?&]s=/;
const BLOCKED_PATH_RE = /\/(?:aboutus|disclaimer|archives|commentslist|quiz|login|register)\b/i;

/* ---------------- 基础清理 ---------------- */

function normalize(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
      try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ''; }
    })
    .replace(/&#(\d+);/g, function (_, n) {
      try { return String.fromCodePoint(+n); } catch (e) { return ''; }
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/* 把 HTML 片段变成单行纯文本；用于标题、描述、章节名。 */
function plain(s) {
  let v = String(s == null ? '' : s)
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  v = decodeEntities(v);
  return normalize(v);
}

function textOf(node) {
  if (!node) return '';
  return normalize(node.textContent || '');
}

function attr(node, name) {
  return node && node.getAttribute ? (node.getAttribute(name) || '') : '';
}

function absUrl(u, base) {
  const raw = decodeEntities(String(u == null ? '' : u)).trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.indexOf('//') === 0) return 'https:' + raw;
  if (raw.charAt(0) === '/') return SITE + raw;
  if (/^(?:javascript|data|mailto|tel):/i.test(raw)) return '';
  const b = String(base || SITE);
  return b.replace(/\/[^/]*$/, '/') + raw.replace(/^\/+/, '');
}

function sameSite(u) {
  return SITE_RE.test(String(u || ''));
}

function isArticleUrl(u) {
  return sameSite(u) &&
    /\.html?(?:[?#]|$)/i.test(u) &&
    !BLOCKED_PATH_RE.test(u);
}

function getDoc(html) {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    return doc && doc.body ? doc : null;
  } catch (e) {
    return null;
  }
}

function uniqueCards(list) {
  const out = [];
  const seen = {};
  (list || []).forEach(function (c) {
    if (!c || !c.title || !c.url || seen[c.url]) return;
    seen[c.url] = 1;
    out.push(c);
  });
  return out;
}

/* ---------------- 首页 ---------------- */

function cardFromAnchor(a, base) {
  const url = absUrl(attr(a, 'href'), base);
  if (!sameSite(url) || BLOCKED_PATH_RE.test(url)) return null;
  const h4 = a.querySelector ? a.querySelector('h4') : null;
  const strong = a.querySelector ? a.querySelector('strong') : null;
  const img = a.querySelector ? a.querySelector('img') : null;
  const title = textOf(h4) || textOf(img) || attr(img, 'alt') ||
    textOf(a) || url.split('/').pop().replace(/\.html?$/i, '');
  if (!title) return null;
  const desc = textOf(strong);
  return { title: title, pic: '', desc: desc, url: url, id: url };
}

function domSections(doc, base) {
  const out = [];
  const nodes = Array.prototype.slice.call(doc.querySelectorAll('.codelist'));
  nodes.forEach(function (sec) {
    const h2 = sec.querySelector('h2');
    const title = textOf(h2) || '教程';
    const anchors = Array.prototype.slice.call(sec.querySelectorAll('a.item-top'));
    const list = uniqueCards(anchors.map(function (a) { return cardFromAnchor(a, base); })).slice(0, 40);
    if (list.length) out.push({ title: title, cards: list });
  });
  return out;
}

function regexCards(html, base) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]{0,30000}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (!/\bclass\s*=\s*["'][^"']*item-top/i.test(attrs)) continue;
    const hrefM = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!hrefM) continue;
    const url = absUrl(hrefM[1], base);
    if (!sameSite(url)) continue;
    if (out.some(function (x) { return x.url === url; })) continue;
    const inner = m[2];
    const h4 = inner.match(/<h4[^>]*>([\s\S]{0,300}?)<\/h4>/i);
    const strong = inner.match(/<strong[^>]*>([\s\S]{0,500}?)<\/strong>/i);
    const alt = inner.match(/<img[^>]+alt\s*=\s*["']([^"']*)["']/i);
    const title = plain(h4 ? h4[1] : '') || (alt ? plain(alt[1]) : '') ||
      url.split('/').pop().replace(/\.html?$/i, '');
    if (!title) continue;
    out.push({ title: title, pic: '', desc: plain(strong ? strong[1] : ''), url: url, id: url });
    if (out.length >= 40) break;
  }
  return out;
}

function regexSections(html, base) {
  const out = [];
  const marks = [];
  const re = /<div\b[^>]*class\s*=\s*["'][^"']*codelist[^"']*["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) marks.push(m.index);
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i];
    const end = i + 1 < marks.length ? marks[i + 1] : html.length;
    const seg = html.slice(start, Math.min(end, start + 90000));
    const h2 = seg.match(/<h2[^>]*>([\s\S]{0,300}?)<\/h2>/i);
    const list = regexCards(seg, base);
    if (list.length) out.push({ title: plain(h2 ? h2[1] : '') || '教程', cards: list });
  }
  return out;
}

function buildHome(sections, base) {
  const all = [];
  sections.forEach(function (s) { s.cards.forEach(function (c) { all.push(c); }); });
  const heroes = all.slice(0, 6);
  const blocks = [
    { type: 'image', url: SITE + '/pwa/icon-192.png', height: 54, fit: 'contain', alt: '菜鸟教程' },
    { type: 'title', text: '菜鸟教程', size: 'xl' },
    {
      type: 'banner',
      kicker: 'RUNOOB',
      title: '公开编程教程',
      desc: sections.length + ' 个分类 · ' + all.length + ' 篇教程',
      color: '#63b35a',
      cssId: 'runoob-brand'
    },
    { type: 'chips', items: sections.map(function (s) { return s.title; }) },
    { type: 'text', text: '点击分类阅读教程；代码示例可在本地终端运行。', muted: true },
    { type: 'spacer', height: 4 }
  ];
  sections.forEach(function (sec) {
    blocks.push({
      type: 'section',
      title: sec.title,
      items: [{
        type: 'list',
        items: sec.cards.map(function (c) {
          return { title: c.title, desc: c.desc, url: c.url };
        })
      }]
    });
  });
  return {
    type: 'home',
    heroes: heroes,
    cats: [],
    sections: sections,
    blocks: blocks,
    styles: { 'runoob-brand': '.cb-banner{border:1px solid rgba(255,116,86,.18)}' }
  };
}

function home(html, base) {
  const doc = getDoc(html);
  let sections = doc ? domSections(doc, base) : [];
  if (!sections.length) sections = regexSections(html, base);
  return buildHome(sections, base);
}

/* ---------------- 搜索 / 列表 ---------------- */

function domSearch(doc, base, limit) {
  const root = doc.querySelector('#rnb-search-results') || doc;
  const lis = Array.prototype.slice.call(root.querySelectorAll('li'));
  const list = [];
  lis.forEach(function (li) {
    const a = li.querySelector('h3 a') || li.querySelector('a[href]');
    if (!a) return;
    const url = absUrl(attr(a, 'href'), base);
    if (!isArticleUrl(url)) return;
    const title = textOf(a);
    if (!title) return;
    const p = li.querySelector('p');
    list.push({ title: title, pic: '', desc: p ? textOf(p) : '', url: url, id: url });
  });
  return uniqueCards(list).slice(0, limit || 60);
}

function regexSearch(html, base, limit) {
  let scope = html;
  const section = html.match(/<section\b[^>]*id\s*=\s*["']rnb-search-results["'][\s\S]*?<\/section>/i);
  if (section) scope = section[0];
  const out = [];
  const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = liRe.exec(scope))) {
    const li = m[1];
    const a = li.match(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,500}?)<\/a>/i);
    if (!a) continue;
    const url = absUrl(a[1], base);
    if (!isArticleUrl(url)) continue;
    const title = plain(a[2]);
    if (!title) continue;
    const p = li.match(/<p[^>]*>([\s\S]{0,1500}?)<\/p>/i);
    if (out.some(function (x) { return x.url === url; })) continue;
    out.push({ title: title, pic: '', desc: plain(p ? p[1] : ''), url: url, id: url });
    if (out.length >= (limit || 60)) break;
  }
  return out;
}

function searchList(html, base) {
  const doc = getDoc(html);
  let list = doc ? domSearch(doc, base, 60) : [];
  if (!list.length) list = regexSearch(html, base, 60);
  if (!list.length) {
    /* 最后兜底：只接受站内文章页，且排除首页和导航。 */
    const re = /<a\b[^>]*href\s*=\s*["']([^"']+\.html?[^"']*)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;
    const out = [];
    let m;
    while ((m = re.exec(html))) {
      const url = absUrl(m[1], base);
      if (!isArticleUrl(url)) continue;
      const title = plain(m[2]);
      if (title.length < 2) continue;
      if (out.some(function (x) { return x.url === url; })) continue;
      out.push({ title: title, pic: '', desc: '', url: url, id: url });
      if (out.length >= 60) break;
    }
    list = out;
  }
  return {
    type: 'list',
    title: '搜索结果',
    cards: list,
    blocks: [
      { type: 'title', text: '搜索 / 列表', size: 'lg' },
      { type: 'list', items: list.map(function (c) {
        return { title: c.title, desc: c.desc, url: c.url };
      }) }
    ]
  };
}

/* ---------------- 详情 / 章节 ---------------- */

function removeNoise(root) {
  if (!root || !root.querySelectorAll) return;
  const sels = [
    'script', 'style', 'ins', 'nav', 'footer',
    '.adsbygoogle', '.sidebar-box', '.previous-next-links',
    '.article-footer', '.article-heading-ad', '.article-heading',
    '.rnb-search-panel', '.rnb-comment', '.comment'
  ];
  sels.forEach(function (sel) {
    Array.prototype.slice.call(root.querySelectorAll(sel)).forEach(function (n) { n.remove(); });
  });
}

function domArticle(doc) {
  const sels = ['.article-intro', '#content', '.article-body', 'article'];
  let best = null;
  let bestLen = 0;
  sels.forEach(function (sel) {
    Array.prototype.slice.call(doc.querySelectorAll(sel)).forEach(function (el) {
      const clone = el.cloneNode(true);
      removeNoise(clone);
      const len = textOf(clone).length;
      if (len > bestLen) { best = clone; bestLen = len; }
    });
  });
  return best && bestLen > 20 ? best.innerHTML : '';
}

function regexArticle(html) {
  const starts = [
    /<div\b[^>]*class\s*=\s*["'][^"']*article-intro[^"']*["'][^>]*>/i,
    /<div\b[^>]*id\s*=\s*["']content["'][^>]*>/i,
    /<div\b[^>]*class\s*=\s*["'][^"']*article-body[^"']*["'][^>]*>/i
  ];
  for (let i = 0; i < starts.length; i++) {
    const m = starts[i].exec(html);
    if (!m) continue;
    const ends = ['<div class="previous-next-links"', '<div class="sidebar-box', '<div class="article-footer"', '<footer'];
    let end = html.length;
    ends.forEach(function (mark) {
      const at = html.indexOf(mark, m.index + m[0].length);
      if (at > m.index && at < end) end = at;
    });
    const body = html.slice(m.index + m[0].length, Math.min(end, m.index + 240000));
    if (plain(body).length > 20) return body;
  }
  return '';
}

function domChapters(doc, base) {
  const box = doc.querySelector('#leftcolumn');
  if (!box) return [];
  const out = [];
  const seen = {};
  Array.prototype.slice.call(box.querySelectorAll('a[href]')).forEach(function (a) {
    const url = absUrl(attr(a, 'href'), base);
    if (!isArticleUrl(url) || seen[url]) return;
    const title = textOf(a) || plain(attr(a, 'title'));
    if (!title) return;
    seen[url] = 1;
    out.push({ title: title, url: url, id: url });
  });
  return out;
}

function regexChapters(html, base) {
  const box = html.match(/<div\b[^>]*id\s*=\s*["']leftcolumn["'][^>]*>([\s\S]*?)<\/div>/i);
  if (!box) return [];
  const out = [];
  const seen = {};
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let m;
  while ((m = re.exec(box[1]))) {
    const url = absUrl(m[1], base);
    if (!isArticleUrl(url) || seen[url]) continue;
    const title = plain(m[2]);
    if (!title) continue;
    seen[url] = 1;
    out.push({ title: title, url: url, id: url });
  }
  return out;
}

function detailOf(url, html, base) {
  const doc = getDoc(html);
  let title = '';
  let body = '';
  let chapters = [];
  let img = '';

  if (doc) {
    /* 站点全局 h1 是 logo「菜鸟教程」；正文标题优先用 #content/article 内的 h1，
       其次用 <title>，不要把 logo 当文章标题。 */
    const h1 = doc.querySelector('#content h1, .article-intro h1, article h1');
    const t = doc.querySelector('title');
    title = textOf(t) || textOf(h1);
    body = domArticle(doc);
    chapters = domChapters(doc, base);
    const firstImg = doc.querySelector('#content img, .article-intro img, .article-body img');
    img = firstImg ? absUrl(attr(firstImg, 'src'), base) : '';
  }
  if (!body) {
    body = regexArticle(html);
    const h1 = html.match(/<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i);
    const t = html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i);
    title = title || plain(t ? t[1] : '') || plain(h1 ? h1[1] : '');
    chapters = chapters.length ? chapters : regexChapters(html, base);
    const im = body.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    img = img || (im ? absUrl(im[1], base) : '');
  }

  title = plain(title).replace(/\s*[|｜-]\s*菜鸟教程.*$/i, '').trim() ||
    url.split('/').pop().replace(/\.html?$/i, '');
  const desc = plain(body).slice(0, 180);
  return {
    type: 'detail',
    detail: {
      kind: 'doc',
      title: title,
      pic: img,
      desc: desc,
      author: '菜鸟教程',
      content: body,
      terminal: { langs: ['py', 'js'], default: 'py' },
      /* 通用“尝试一下”协议：App 只认这个配置，不认 runoob 域名。
         其他站点脚本只要声明自己的选择器/URL 规则即可。 */
      tryit: { selector: 'textarea#textareaCode', urlPattern: '/try/try\\.php' },
      chapters: chapters,
      tags: [],
      related: []
    }
  };
}

/* ---------------- 导出契约 ---------------- */

export default {
  name: '菜鸟教程',
  icon: '📘',
  site: SITE,
  group: '学习',
  parserVersion: PARSER_VERSION,

  home() {
    return SITE + '/';
  },

  search(kw) {
    return SITE + '/?s=' + encodeURIComponent(String(kw || ''));
  },

  parse(url, html) {
    const u = String(url || '');
    const base = SITE;
    if (!u || /^https?:\/\/(?:www\.)?runoob\.com\/?$/i.test(u) ||
        /^https?:\/\/(?:www\.)?runoob\.com\/index\.html?$/i.test(u)) {
      return home(html, base);
    }
    if (SEARCH_RE.test(u) || /\/archives\/?(?:[?#]|$)/i.test(u)) {
      return searchList(html, base);
    }
    return detailOf(u, html, base);
  },

  parse_chapter(url, html) {
    const doc = getDoc(html);
    if (doc) {
      const body = domArticle(doc);
      if (body) return body;
    }
    return regexArticle(html);
  }
};
