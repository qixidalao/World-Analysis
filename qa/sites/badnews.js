/* ============================================================
   Bad.news · JavaScript 站点脚本（全中文注释版）
   ------------------------------------------------------------
   覆盖页面：首页信息流、列表 /page-N、标签索引 /dm/tags、搜索、详情 /t/<id>
   依赖：parse(url, html)；需要站点 UA，twitter 视频走 m3u8
   已知限制：信息流含大量外链，卡片去重依赖 URL 规范化
   ============================================================ */

/* bad.news 站点解析
 * 覆盖：
 *   首页信息流          /                    → home（同时把卡片挂到顶层，便于当列表用）
 *   列表                /page-N /sort-* /tag/* /news /dm /dm/page-N
 *   详情                /t/<id>（twitter 视频，m3u8）/dm/play/id-<n>（mp4）
 * 只依赖 HTML，不写代理。封面优先 video[poster]，其次 data-echo / 背景图。
 */

const SITE = 'https://bad.news';
const UA = 'Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/* /dm 下的二级筛选（3D动画 / 同人作品 / Cosplay）与标签索引 */
/* 只剩标签入口：3D动画/同人作品/Cosplay 已经是 /dm 列表上的类型筛选条，
   不再重复挂在分类子行里（挂两处会让同一功能出现两个入口）。 */
const DM_SUBS = [
  { title: '标签', url: SITE + '/dm/tags', kind: 'tags' },
];

const CATS = [
  { title: '长视频', url: SITE + '/tag/long-porn' },
  { title: '日本 AV', url: SITE + '/av' },
  { title: 'H 动漫', url: SITE + '/dm', children: DM_SUBS },
  { title: '新闻', url: SITE + '/news' }
];

const LIST_CATS = CATS;

/* absUrl(u, base)：把相对地址补成绝对地址（// 开头补 https:） */
function absUrl(u, base) {
  u = String(u == null ? '' : u).trim().replace(/^['"]+|['"]+$/g, '');
  if (!u || /^(?:javascript:|data:|blob:|#|mailto:)/i.test(u)) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.charAt(0) === '/') return base + u;
  return base + '/' + u.replace(/^\/+/, '');
}

/* textOf(el)：取元素可见文本并归一化（去标签/压空白） */
function textOf(el) {
  return String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
}

/* metaOf(doc, prop)：读 <meta property|name> 内容 */
function metaOf(doc, prop) {
  if (!doc) return '';
  const el = doc.querySelector('meta[property="' + prop + '"],meta[name="' + prop + '"]');
  return el ? String(el.getAttribute('content') || '').trim() : '';
}

/* styleBg(el)：从 style="background-image:url(...)" 里取图片地址（信息流封面常用） */
function styleBg(el) {
  if (!el) return '';
  const s = String(el.getAttribute('style') || '');
  const m = /background(?:-image)?\s*:\s*[^;]*url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(s);
  return m ? m[1] : '';
}

/* 从卡片/详情容器里找封面：video poster > data-echo-background > 懒加载图片 > 内联背景图 */
function pickPic(el, base) {
  if (!el) return '';
  const one = function (sel, attr) {
    const n = el.querySelector(sel);
    const v = n ? (n.getAttribute(attr) || n.getAttribute('src') || '') : '';
    if (!v) return '';
    if (/lightbox-blank|default_avatar|blank\.gif/i.test(v)) return '';
    return absUrl(v, base);
  };
  let p = '';
  const v = el.querySelector('video[poster]');
  if (v) p = absUrl(v.getAttribute('poster'), base);
  if (!p) p = one('[data-echo-background]', 'data-echo-background');
  if (!p) {
    const scopes = ['.coverdiv', '.coverimg', '.stui-vodlist__thumb', '.stui-vodlist__box', '.thumb', '.poster'];
    for (let i = 0; i < scopes.length && !p; i++) {
      const box = el.querySelector(scopes[i]);
      if (!box) continue;
      const img = box.querySelector('img[data-echo],img[data-src],img[data-original],img[src]');
      if (img) {
        const val = img.getAttribute('data-echo') || img.getAttribute('data-src') ||
          img.getAttribute('data-original') || img.getAttribute('src') || '';
        if (val && !/lightbox-blank|default_avatar|blank\.gif/i.test(val)) p = absUrl(val, base);
      }
      if (!p) p = absUrl(styleBg(box), base);
    }
  }
  if (!p) {
    const img = el.querySelector('img[data-echo],img[data-src],img[data-original]');
    if (img) {
      const val = img.getAttribute('data-echo') || img.getAttribute('data-src') || img.getAttribute('data-original') || '';
      if (val && !/lightbox-blank|default_avatar|blank\.gif/i.test(val)) p = absUrl(val, base);
    }
  }
  if (!p) p = absUrl(styleBg(el), base);
  return p;
}

/* feedDesc(el)：取信息流条目的摘要文本（限长，避免撑高卡片） */
function feedDesc(el) {
  const tag = textOf(el.querySelector('h4.label-info'));
  const dur = textOf(el.querySelector('.ct-time'));
  const dom = textOf(el.querySelector('.info2 span a[href^="/domain/"]'));
  return [tag, dur, dom].filter(Boolean).join(' · ');
}

/* listTitle(doc, url)：列表页标题（h1 → title → 路径兜底） */
function listTitle(path) {
  if (/\/tag\/long-porn/i.test(path)) return '长视频';
  if (/\/dm/i.test(path)) return 'H 动漫';
  if (/\/sort-new/i.test(path)) return '最新';
  if (/\/sort-hot/i.test(path)) return '热门';
  if (/\/sort-score/i.test(path)) return '得分';
  if (/\/sort-better/i.test(path)) return '精选';
  if (/\/news/i.test(path)) return '资讯';
  if (/\/search\//i.test(path)) return '搜索';
  return 'Bad.news';
}

/* H 动漫分类：站点只有这三个 type，没有排序控件（实测 /dm 无 sort）。
   每个选项自带 url，JS / Python 站点共用同一份声明，不需要回调。 */
const DM_TYPES = [
  { label: '全部', value: '', url: SITE + '/dm' },
  { label: '3D动画', value: 'q-3D', url: SITE + '/dm/type/q-3D' },
  { label: '同人作品', value: 'q-同人', url: SITE + '/dm/type/q-同人' },
  { label: 'Cosplay', value: 'q-Cosplay', url: SITE + '/dm/type/q-Cosplay' }
];

/* 分页：站点统一用 .pagination 里的「下一页」锚点。
   注意末页时同一个 next-page class 会变成「上一页」，所以必须按文字判断，不能只看 class。 */
function nextOf(doc) {
  const as = doc.querySelectorAll('.pagination a[href]');
  for (let i = 0; i < as.length; i++) {
    const a = as[i];
    if (String(a.className || '').indexOf('next-page') < 0) continue;
    if (!/下一页|next/i.test(textOf(a))) continue;
    const href = String(a.getAttribute('href') || '').trim();
    if (!href || href === '#') return '';
    return absUrl(href, SITE);
  }
  return '';
}

/* detailTags(doc)：详情页标签（返回字符串数组） */
function detailTags(main, doc) {
  const out = [], seen = {};
  const add = function (t) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 24 || seen[t]) return;
    seen[t] = 1;
    out.push(t);
  };
  Array.prototype.slice.call((main || doc).querySelectorAll('h4.label-info')).forEach(function (n) { add(textOf(n)); });
  if (!out.length && main) {
    Array.prototype.slice.call(main.querySelectorAll('a[href^="/tag/"],a[href^="/dm/tag/"]')).forEach(function (n) { add(textOf(n)); });
  }
  return out.slice(0, 8);
}

/* extractCards(doc, base)：批量抽卡片并按 URL 去重 */
function extractCards(doc, base) {
  const cards = [], seen = {};

  const add = function (url, title, pic, desc) {
    const u = absUrl(url, base);
    const t = String(title || '').replace(/\s+/g, ' ').trim();
    if (!u || !t || seen[u]) return;
    seen[u] = 1;
    cards.push({ title: t, url: u, pic: pic || '', desc: desc || '' });
  };

  /* 1) 主信息流：#item-container 里的 .twi[data-tid]（/、/page-N、/sort-*、/tag/*） */
  const feed = doc.querySelectorAll('#item-container .twi[data-tid],section.twis .twi[data-tid],.twi.hasMedia[data-tid]');
  Array.prototype.slice.call(feed).forEach(function (el) {
    const tid = el.getAttribute('data-tid') || '';
    const a = el.querySelector('h3 a[href*="/t/"]') || el.querySelector('a.nm[href*="/t/"]') ||
      el.querySelector('a[href*="/t/"]');
    const href = a ? a.getAttribute('href') : (tid ? '/t/' + tid : '');
    const title = textOf(a) || textOf(el.querySelector('h3'));
    add(href, title, pickPic(el, base), feedDesc(el));
  });

  /* 2) H 动漫列表：.stui-vodlist 卡片，封面在 data-echo-background / 内联背景图 */
  Array.prototype.slice.call(doc.querySelectorAll('.stui-vodlist li, .stui-vodlist__box')).forEach(function (el) {
    const a = el.querySelector('a[href*="/dm/play/"]') || el.querySelector('a.stui-vodlist__thumb');
    if (!a) return;
    const title = a.getAttribute('title') || textOf(el.querySelector('h4 a')) || textOf(a);
    let pic = a.getAttribute('data-echo-background') || '';
    if (!pic) pic = styleBg(a);
    if (!pic) pic = pickPic(el, base);
    const desc = textOf(el.querySelector('.stui-vodlist__detail .data,.stui-vodlist__detail p'));
    add(a.getAttribute('href'), title, pic, desc);
  });

  /* 3) /dm 与部分列表页：a[href*="/dm/play/"] + img[data-echo]，标题在 alt/title */
  Array.prototype.slice.call(doc.querySelectorAll('a[href*="/dm/play/"]')).forEach(function (a) {
    const img = a.querySelector('img');
    const title = a.getAttribute('title') || (img && img.getAttribute('alt')) || textOf(a);
    const pic = (img && (img.getAttribute('data-echo') || img.getAttribute('data-src') ||
      img.getAttribute('data-original') || img.getAttribute('src'))) ||
      styleBg(a) || pickPic(a.parentNode || a, base);
    add(a.getAttribute('href'), title, pic, '');
  });

  /* 3) 兜底：页面里成组的 /t/ 链接（只取带标题的，避免导航/推荐噪声） */
  if (!cards.length) {
    Array.prototype.slice.call(doc.querySelectorAll('a[href*="/t/"]')).forEach(function (a) {
      const t = textOf(a) || a.getAttribute('title') || '';
      if (t.length < 4 || t.length > 120) return;
      add(a.getAttribute('href'), t, pickPic(a.parentNode || a, base), '');
    });
  }
  return cards;
}

export default {
  name: 'Bad.news',
  site: SITE,
  net: {
    ua: UA,
    headers: {
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    },
    timeout: 30
  },

  home() { return SITE + '/'; },

  search(kw) { return SITE + '/search/q-' + encodeURIComponent(String(kw || '')) + '/type-porn'; },

  /* parse(url, html)：唯一入口，按 URL 分派到首页/列表/详情 */
  parse(url, html) {
    const u = String(url || '');
    const h = String(html || '');
    const base = (u.match(/^https?:\/\/[^\/]+/i) || [SITE])[0];
    let path = '/';
    try { path = new URL(u, base).pathname || '/'; } catch (e) { path = u.replace(/^https?:\/\/[^\/]+/i, '') || '/'; }
    const doc = new DOMParser().parseFromString(h, 'text/html');

    const isDetail = /\/t\/\d+/i.test(path) || /\/dm\/play\//i.test(path);
    /* 标签索引页 /dm/tags：解析成筛选标签，由浏览页渲染成标签行，点标签进 /dm/tag/<名> */
    if (/^\/dm\/tags\/?$/i.test(path)) {
      const tags = [];
      const seen = {};
      Array.prototype.forEach.call(doc.querySelectorAll('a[href^="/dm/tag/"]'), function (a) {
        const href = a.getAttribute('href') || '';
        const link = absUrl(href, base);
        if (!link || seen[link]) return;
        seen[link] = 1;
        /* 锚点结构是 <span>名字</span><span>数量</span>，两段之间没有分隔符；
           先取 name 再取 count，不能直接对整段 textContent 取第一段单词。 */
        const spans = a.querySelectorAll('span');
        let t = spans.length ? textOf(spans[0]) : textOf(a).split(/\s+/)[0];
        if (!t) return;
        const n = spans.length > 1 ? textOf(spans[1]) : '';
        tags.push({ title: t, url: link, n: n });
      });
      return { type: 'list', title: '标签', cats: LIST_CATS, tags: tags, cards: [], tagFilter: { mode: 'union', url: SITE + '/dm/tag/${tag}' } };
    }
    if (isDetail) {
      const main = doc.querySelector('.twi[data-tid]') || doc.querySelector('.stui-player__detail') || doc.body;
      const video = doc.querySelector('.expando video[data-source],.expando video') ||
        doc.querySelector('video.my-videos[data-source]') || doc.querySelector('video[data-source]') ||
        doc.querySelector('video source');

      let play = '';
      if (video) {
        play = video.getAttribute('data-source') || video.getAttribute('src') ||
          video.getAttribute('data-url') || '';
      }
      if (!play) {
        const src = doc.querySelector('source[src]');
        if (src) play = src.getAttribute('src') || '';
      }
      if (!play) play = metaOf(doc, 'og:video') || metaOf(doc, 'og:video:url') || metaOf(doc, 'twitter:player:stream');
      if (!play) {
        const m = /https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)(?:\?[^"'\s<>]*)?/i.exec(h);
        if (m) play = m[0];
      }
      play = absUrl(play, base);

      let pic = metaOf(doc, 'og:image') || metaOf(doc, 'twitter:image') || metaOf(doc, 'twitter:image:src');
      if (pic) pic = absUrl(pic, base);
      if (!pic && video) pic = absUrl(video.getAttribute('poster'), base);
      if (!pic) pic = pickPic(main, base);

      let title = metaOf(doc, 'og:title') || textOf(main.querySelector('h1')) ||
        textOf(main.querySelector('h3 a[href*="/t/"]')) || textOf(main.querySelector('h3'));
      if (!title) title = textOf(doc.querySelector('title')).replace(/\s*[-–—|｜·].*$/, '').trim();

      const desc = metaOf(doc, 'og:description') || metaOf(doc, 'description');
      return {
        type: 'detail',
        detail: {
          title: title,
          pic: pic,
          desc: desc,
          play: play,
          kind: 'video',
          tags: detailTags(main, doc)
        }
      };
    }

    const cards = extractCards(doc, base);
    const isHome = path === '/' || path === '';
    const next = nextOf(doc);

    if (isHome) {
      /* sections 给首页渲染；顶层 cards 让同一页也能当列表用（测试工具的 list 模式）。 */
      return {
        type: 'home',
        heroes: [],
        cats: CATS,
        sections: cards.length ? [{ title: '热门', more: base + '/sort-hot', cards: cards }] : [],
        cards: cards,
        next: next
      };
    }

    /* /dm 与 /dm/type/* 有类型筛选；类型和标签的组合地址是 404（实测），所以标签页不给类型筛选 */
    const isDm = /^\/dm(?:\/|$)/i.test(path);
    const onTagPage = /^\/dm\/tag\//i.test(path);
    const typeM = /^\/dm\/type\/([^\/]+)/i.exec(path);
    const dmType = typeM ? (function () { try { return decodeURIComponent(typeM[1]); } catch (e) { return typeM[1]; } })() : '';
    const filters = (isDm && !onTagPage) ? [{
      id: 'type', label: '类型', type: 'single', value: dmType, options: DM_TYPES
    }] : [];

    return {
      type: 'list',
      title: listTitle(path),
      cats: LIST_CATS,
      cards: cards,
      filters: filters,
      next: next,
      /* 标签入口（kind:'tags'）确认后：每个标签各抓一页，客户端按 URL 去重合并 */
      tagFilter: { mode: 'union', url: SITE + '/dm/tag/${tag}' }
    };
  },

  /* 类型筛选：单选，选中后原地换到 /dm 或 /dm/type/<值>（不跳二级页） */
  onFilter(values, ctx) {
    if (!values || !Object.prototype.hasOwnProperty.call(values, 'type')) return '';
    const v = String(values.type || '');
    if (!v) return SITE + '/dm';
    return SITE + '/dm/type/' + encodeURIComponent(v);
  }
};
