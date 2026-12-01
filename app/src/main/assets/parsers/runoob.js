/* ============================================================================
 * 菜鸟教程解析器（Runoob Parser）—— 教学注释版
 * ----------------------------------------------------------------------------
 * 这个文件是给源界（com.rou.parser）使用的站点脚本。
 * 源界会读取 export default 暴露的对象，并调用它的 home / search / parse。
 * 本文件刻意把每一行都写清楚，方便第一次学习“解析器怎么写”的人。
 * 它不抓登录内容，不绕过付费/权限，只解析菜鸟教程公开的教程页面。
 * ========================================================================== */

/* 站点根地址：所有相对链接最终都会拼到它后面。 */
const SITE = 'https://www.runoob.com';

/* 把 HTML 变成人可以阅读的纯文本；解析标题、简介时都复用这个函数。 */
function T(s) {
  /* String(...) 防止传入 null/undefined 时直接抛错。 */
  return String(s == null ? '' : s)
    /* 删除脚本，避免把 JS 源码当成正文。 */
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    /* 删除样式，避免把 CSS 当成正文。 */
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    /* 删除 HTML 注释。 */
    .replace(/<!--[\s\S]*?-->/g, ' ')
    /* 去掉所有标签，只留下标签之间的文字。 */
    .replace(/<[^>]+>/g, ' ')
    /* 还原最常见的 HTML 实体。 */
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    /* 把连续空白压成一个空格。 */
    .replace(/\s+/g, ' ')
    /* 去掉首尾空格。 */
    .trim();
}

/* 把相对地址转成绝对地址；解析器返回给源界的 URL 必须是绝对地址。 */
function abs(u, base) {
  /* 没有地址就返回空字符串，调用方可以安全地判断。 */
  if (!u) return '';
  /* 已经是 http/https 的地址直接使用。 */
  if (/^https?:\/\//i.test(u)) return u;
  /* 以 // 开头的地址补上 https:。 */
  if (u.startsWith('//')) return 'https:' + u;
  /* 以 / 开头的地址拼到站点根地址后面。 */
  if (u.startsWith('/')) return base + u;
  /* 其他相对地址拼到当前页所在目录。 */
  return base.replace(/\/[^/]*$/, '/') + u;
}

/* 统一解码 HTML 属性中的实体，尤其是中文标题里的 &#...;。 */
function H(s) {
  /* 先转成字符串，避免 null。 */
  return String(s == null ? '' : s)
    /* 十进制实体。 */
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
    /* 十六进制实体。 */
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
    /* 常见命名实体。 */
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

/* 从一段 HTML 中提取教程卡片；首页 codelist 区块和列表页都用它。 */
function cards(html, base) {
  /* 结果数组。 */
  const out = [];
  /* 已经出现过的 URL 集合，用来去重。 */
  const seen = {};
  /* 匹配 item-top 卡片；这是菜鸟教程首页教程卡片的主 class。 */
  const re = /<a[^>]+class="[^"]*item-top[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]{0,30000}?)<\/a>/gi;
  /* 保存正则的每次匹配。 */
  let m;
  /* 用 exec 循环读取所有卡片。 */
  while ((m = re.exec(html))) {
    /* 取出卡片地址。 */
    const href = H(m[1]);
    /* 取出卡片内部 HTML。 */
    const inner = m[2];
    /* 只接受菜鸟教程站内链接，避免把广告外链当教程。 */
    if (!/^https?:\/\/(www\.)?runoob\.com\//i.test(abs(href, base)) && !/^\//.test(href)) continue;
    /* 绝对化地址。 */
    const url = abs(href, base);
    /* 同一个地址只保留一次。 */
    if (seen[url]) continue;
    /* 提取 h4 标题；卡片通常用 h4 放教程名。 */
    const h4 = inner.match(/<h4[^>]*>([\s\S]{0,200}?)<\/h4>/i);
    /* 提取 strong 简介；没有 strong 就用空字符串。 */
    const sm = inner.match(/<strong[^>]*>([\s\S]{0,400}?)<\/strong>/i);
    /* 提取 alt 作为标题兜底。 */
    const alt = inner.match(/<img[^>]+alt="([^"]*)"/i);
    /* 标题优先 h4，其次 img alt，最后用 URL 末段兜底。 */
    const title = T(h4 ? h4[1] : '') || T(alt ? alt[1] : '') || url.split('/').pop().replace(/\.html?$/i, '');
    /* 标题为空就跳过，避免空卡片。 */
    if (!title) continue;
    /* 记录已见地址。 */
    seen[url] = 1;
    /* 生成源界卡片对象；pic 留空，菜鸟卡片图标是 base64，不适合塞进列表。 */
    out.push({ title: title, pic: '', desc: T(sm ? sm[1] : ''), url: url, id: url });
    /* 每个区块最多 40 张，避免首页过大。 */
    if (out.length >= 40) break;
  }
  /* 返回卡片数组。 */
  return out;
}

/* 从首页提取 codelist 区块；每个区块代表一个技术方向。 */
function sections(html, base) {
  /* 所有区块。 */
  const out = [];
  /* 用 codelist 出现的位置切开页面，避免复杂嵌套 div 的正则陷阱。 */
  const marks = [];
  /* 匹配每一个 codelist 开始标签的位置。 */
  const re = /<div[^>]+class="[^"]*codelist[^"]*"[^>]*>/gi;
  /* 保存匹配。 */
  let m;
  /* 收集区块起点。 */
  while ((m = re.exec(html))) marks.push(m.index);
  /* 逐个区块处理。 */
  for (let i = 0; i < marks.length; i++) {
    /* 当前区块起点。 */
    const start = marks[i];
    /* 下一个区块起点，最后一个区块一直取到页面末尾。 */
    const end = i + 1 < marks.length ? marks[i + 1] : html.length;
    /* 截取当前区块；限制长度，防止异常页面拖慢解析。 */
    const seg = html.slice(start, Math.min(end, start + 80000));
    /* 提取区块标题 h2；去掉其中的图标。 */
    const h2 = seg.match(/<h2[^>]*>([\s\S]{0,200}?)<\/h2>/i);
    /* 标题为空时用“教程”兜底。 */
    const title = T(h2 ? h2[1] : '') || '教程';
    /* 提取本区块卡片。 */
    const list = cards(seg, base);
    /* 没有卡片就跳过，避免空分区。 */
    if (!list.length) continue;
    /* 放入分区数组。 */
    out.push({ title: title, cards: list });
  }
  /* 返回分区数组。 */
  return out;
}

/* 提取教程详情页的正文 HTML；book 页面需要它作为第一段正文。 */
function articleHtml(html) {
  /* 不同设备/UA 下菜鸟可能返回不同模板；先用 DOM 选正文，避免正则错位。 */
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      const sels = ['.article-intro', '#content', '.article-body', 'article'];
      for (let i = 0; i < sels.length; i++) {
        const el = doc.querySelector(sels[i]);
        if (!el || T(el.textContent).length < 30) continue;
        const clone = el.cloneNode(true);
        clone.querySelectorAll('script,style,ins,nav,footer,.adsbygoogle,.sidebar-box,.previous-next-links,.article-footer,.article-heading-ad').forEach(function (n) { n.remove(); });
        const out = clone.innerHTML;
        if (T(out).length > 30) return out;
      }
    } catch (e) { }
  }
  /* 旧 WebView 没有 DOMParser 时保留正则兜底。 */
  const starts = [
    /<div[^>]+class="[^"]*article-intro[^"]*"[^>]*>/i,
    /<div[^>]+id="content"[^>]*>/i,
    /<div[^>]+class="[^"]*article-body[^"]*"[^>]*>/i
  ];
  for (let i = 0; i < starts.length; i++) {
    const m = starts[i].exec(html);
    if (!m) continue;
    const endMarks = ['<div class="previous-next-links"', '<div class="sidebar-box', '<div class="article-footer"', '<footer'];
    let end = html.length;
    endMarks.forEach(function (mk) {
      const at = html.indexOf(mk, m.index + m[0].length);
      if (at > m.index && at < end) end = at;
    });
    const body = html.slice(m.index + m[0].length, Math.min(end, m.index + 240000));
    if (T(body).length > 30) return body;
  }
  return '';
}

/* 从左侧目录提取章节；菜鸟教程的教程目录在 #leftcolumn。 */
function chapters(html, base) {
  /* 结果数组。 */
  const out = [];
  /* 去重集合。 */
  const seen = {};
  /* 定位 #leftcolumn 容器。 */
  const box = html.match(/<div[^>]+id="leftcolumn"[^>]*>([\s\S]*?)<\/div>/i);
  /* 没有目录就返回空数组。 */
  if (!box) return out;
  /* 匹配目录中的每个链接，title 属性或链接文字都可能是标题。 */
  const re = /<a[^>]+href="([^"]+)"[^>]*(?:title="([^"]*)")?[^>]*>([\s\S]{0,200}?)<\/a>/gi;
  /* 保存匹配。 */
  let m;
  /* 循环读取目录链接。 */
  while ((m = re.exec(box[1]))) {
    /* 绝对化章节地址。 */
    const url = abs(H(m[1]), base);
    /* 只保留站内教程链接。 */
    if (!/^https?:\/\/(www\.)?runoob\.com\//i.test(url)) continue;
    /* 标题优先 title 属性，其次链接文字。 */
    const title = T(H(m[2] || '')) || T(m[3]);
    /* 空标题跳过。 */
    if (!title) continue;
    /* 去重。 */
    if (seen[url]) continue;
    /* 记录地址。 */
    seen[url] = 1;
    /* 加入章节数组；id 让 book 页面有稳定标识。 */
    out.push({ title: title, url: url, id: url });
  }
  /* 返回章节数组。 */
  return out;
}

/* 解析首页：源界 home 页面需要 heroes、cats、sections 三部分。 */
function home(html, base) {
  /* 提取所有教程区块。 */
  const secs = sections(html, base);
  /* 把所有区块卡片摊平，作为首页推荐。 */
  const all = [];
  /* 遍历区块。 */
  secs.forEach(function (s) { s.cards.forEach(function (c) { all.push(c) }); });
  /* 取前 6 个作为轮播/推荐卡片。 */
  const heroes = all.slice(0, 6);
  /* 通用布局：脚本自己决定首页长什么样，不依赖浏览页硬编码模板。
     title/text/list/section 都是 UI.blocks 的通用组件。 */
  const blocks = [
    { type: 'image', url: SITE + '/pwa/icon-192.png', height: 54, fit: 'contain', alt: '菜鸟教程' },
    { type: 'title', text: '菜鸟教程', size: 'xl' },
    { type: 'banner', kicker: 'RUNOOB', title: '公开编程教程', desc: secs.length + ' 个分类 · ' + all.length + ' 篇教程', color: '#63b35a', cssId: 'runoob-brand' },
    { type: 'chips', items: secs.map(function (s) { return s.title; }) },
    { type: 'text', text: '点击分类目录进入阅读；代码示例可在本地终端运行。', muted: true },
    { type: 'spacer', height: 4 }
  ];
  /* 每个技术分区变成一个 section，里面用 list 逐条展示教程。 */
  secs.forEach(function (sec) {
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
  /* 返回 home；blocks 优先，sections 仅作为其他客户端的兼容字段。 */
  return { type: 'home', heroes: heroes, cats: [], sections: secs, blocks: blocks, styles: { 'runoob-brand': '.cb-banner{border:1px solid rgba(255,116,86,.18)}' } };
}

/* 解析列表页/搜索结果：把页面里的教程链接整理成卡片。 */
function listPage(html, base) {
  /* 先尝试 item-top 卡片。 */
  let list = cards(html, base);
  /* 没有卡片时退回通用 article 链接。 */
  if (!list.length) {
    /* 结果数组。 */
    const out = [];
    /* 去重集合。 */
    const seen = {};
    /* 匹配常见文章/教程链接。 */
    const re = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
    /* 保存匹配。 */
    let m;
    /* 循环读取链接。 */
    while ((m = re.exec(html))) {
      /* 绝对化地址。 */
      const url = abs(H(m[1]), base);
      /* 只收菜鸟站内 HTML 页面。 */
      if (!/^https?:\/\/(www\.)?runoob\.com\//i.test(url)) continue;
      /* 跳过导航/登录/广告链接。 */
      if (/\/(aboutus|disclaimer|archives|commentslist|quiz)\b/i.test(url)) continue;
      /* 提取标题。 */
      const title = T(m[2]);
      /* 标题太短通常是“更多”之类的按钮。 */
      if (!title || title.length < 2) continue;
      /* 去重。 */
      if (seen[url]) continue;
      /* 记录地址。 */
      seen[url] = 1;
      /* 加入卡片。 */
      out.push({ title: title, pic: '', desc: '', url: url, id: url });
      /* 最多 60 条。 */
      if (out.length >= 60) break;
    }
    /* 使用通用结果。 */
    list = out;
  }
  /* 返回 list 结构；blocks 让列表页也能使用通用文档布局。 */
  return {
    type: 'list', title: '搜索结果', cards: list,
    blocks: [
      { type: 'title', text: '搜索 / 列表', size: 'lg' },
      { type: 'list', items: list.map(function (c) { return { title: c.title, desc: c.desc, url: c.url }; }) }
    ]
  };
}

/* 解析详情：菜鸟教程是“教程书”结构，因此返回 kind=novel。 */
function detailOf(url, html, base) {
  /* 取 h1 作为标题；菜鸟教程每页都有 h1。 */
  const h1 = html.match(/<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i);
  /* 取 title 作为兜底。 */
  const ttl = html.match(/<title>([\s\S]{0,200}?)<\/title>/i);
  /* 清理标题：优先 h1，其次 title，并去掉“菜鸟教程”后缀。 */
  let title = T(ttl ? ttl[1] : (h1 ? h1[1] : '')).replace(/\s*[|｜-]\s*菜鸟教程.*$/i, '').trim();
  /* 标题为空时用 URL 末段兜底。 */
  if (!title) title = url.split('/').pop().replace(/\.html?$/i, '');
  /* 提取左侧章节目录。 */
  const chs = chapters(html, base);
  /* 提取正文 HTML。 */
  const body = articleHtml(html);
  /* 从正文第一张图片取封面；没有就留空。 */
  const img = body.match(/<img[^>]+src="([^"]+)"/i);
  /* 返回源界详情结构；kind=novel 会交给 book 阅读器。 */
  return {
    type: 'detail',
    detail: {
      kind: 'doc',
      title: title,
      pic: img ? abs(H(img[1]), base) : '',
      desc: T(body).slice(0, 180),
      author: '菜鸟教程',
      content: body,
      terminal: { langs: ['py', 'js'], default: 'py' },
      chapters: chs,
      tags: [],
      related: []
    }
  };
}

/* 导出给源界引擎的对象；名字、图标、分组会显示在站点列表里。 */
export default {
  name: '菜鸟教程',                 // 站点显示名
  icon: '📘',                      // 站点图标
  site: SITE,                      // 站点根地址
  group: '学习',                   // 站点分组

  /* 首页地址；源界打开站点时先请求这里。 */
  home() { return SITE + '/'; },

  /* 搜索地址；菜鸟教程首页表单使用 ?s= 参数。 */
  search(kw) { return SITE + '/?s=' + encodeURIComponent(String(kw || '')); },

  /* 解析入口：根据 URL 判断首页 / 列表 / 详情。 */
  parse(url, html) {
    /* 当前页面地址。 */
    const u = String(url || '');
    /* 站点根地址；所有解析都用它拼绝对链接。 */
    const base = SITE;
    /* 根路径或空地址视为首页。 */
    if (!u || /^https?:\/\/(www\.)?runoob\.com\/?$/i.test(u)) return home(html, base);
    /* 带 ?s= 的页面视为搜索结果。 */
    if (/[?&]s=/.test(u)) return listPage(html, base);
    /* 归档页视为列表页。 */
    if (/\/archives\/?$/i.test(u)) return listPage(html, base);
    /* 其他教程页面一律按详情/教程书解析。 */
    return detailOf(u, html, base);
  },

  /* 阅读器按章节请求正文时调用；返回正文 HTML 即可。 */
  parse_chapter(url, html) {
    /* 复用详情页的正文提取逻辑。 */
    return articleHtml(html);
  }
};
