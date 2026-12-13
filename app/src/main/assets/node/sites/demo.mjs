/*
 * demo.mjs — 通用示例站点脚本（engine-v2 spike 用，不含任何私有站点内容）。
 *
 * 与旧引擎的契约一致：export default { name, site, home(), search(), parse(url, html), render(ctx), css }
 * parse(url, html) 返回纯 JSON（home/list/detail/player），WebView 只负责渲染。
 * 这里的 DOM 由 Node 侧注入：linkedom 的 DOMParser（见 bootstrap.js）。
 */
const SITE = 'https://example.com';

function parse(url, html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const titleEl = doc.querySelector('h1');
  const title = titleEl ? String(titleEl.textContent || '').trim() : '';
  const links = Array.prototype.slice.call(doc.querySelectorAll('main a[href^="/v/"]'));
  const items = links.map(function (a, i) {
    const href = a.getAttribute('href') || '';
    let abs = href;
    try { abs = new URL(href, SITE).href; } catch (e) { }
    const img = a.querySelector('img');
    return {
      id: String(1000 + i + 1),
      type: 'video',
      title: String(a.textContent || '').replace(/\s+/g, ' ').trim(),
      url: abs,
      pic: img ? new URL(img.getAttribute('src') || '', SITE).href : '',
      desc: '',
      tags: [],
      mediaType: 'hls',
    };
  });
  return {
    type: 'list',
    site: SITE,
    url: url || SITE + '/',
    title: title || '示例站点',
    items: items,
    cards: items,
    cats: [],
    tags: [],
    pagination: { page: 1, totalPages: 1, hasNext: false },
    stats: { items: items.length },
    skipped: 0,
    warnings: [],
  };
}

function home() { return SITE + '/home'; }
function search(kw) { return SITE + '/search?q=' + encodeURIComponent(String(kw == null ? '' : kw)); }

export default {
  name: 'Node Demo Site',
  site: SITE,
  home: home,
  search: search,
  parse: parse,
};
