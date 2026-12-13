/* cache-store.js — 页面缓存 v4（落盘优先 · 四轮评审定稿）
 *
 * 设计（一期）：
 *   - IndexedDB 双 store：pages（正文对象）+ meta（小索引记录），同一事务写入，原子。
 *   - 正文直存结构化对象，不做 JSON.stringify；体积用递归 charCount 估算（O(n)，不产生大字符串）。
 *   - localStorage 只留 cacheVer 标记；旧 localStorage 正文在启动清理时删除（缓存无需迁移）。
 *   - 内存只保留索引 Map + 最近 2 页“已解码对象”（≤4MB，LRU），不保存整页 HTML 字符串。
 *   - 索引可从 meta store 重建；启动做孤儿对账（pages 无 meta / meta 无 pages 都清掉）。
 *   - 写入：单写者队列，按 key 合并，积压最多 3 条；丢弃“最旧且不在最近 3 页”的写。
 *   - 淘汰：2Q-LRU（probation/protected），总 80MB（quota/4 取小）、单站 12MB/200 条、全局 600 条。
 *   - 单条：超过 min(单站预算/8, 2MB) 先精简；仍 >4MB 存摘要（详情页 P0 字段不裁）。
 *   - 失败：只淘汰后重试一次；绝不清空全部缓存。
 */
(function () {
  'use strict';

  const DB_NAME = 'sv-cache';
  const DB_VER = 2;
  const ST_PAGES = 'pages';
  const ST_META = 'meta';
  /* 旧版本 localStorage 正文（启动/清站时删除）。
     必须带 DB.NS 前缀：真实键是 rouparser.cache.page.<site>.<hash>（见 core.js 的
     _lsCacheGet），以前写成 'cache.page.' 于是一个都匹配不到，
     导致旧正文既清不掉、又能被 _lsCacheGet 当兜底读出来"复活"。 */
  const LEGACY_PREFIX = 'rouparser.cache.page.';
  const VER_KEY = 'cacheVer';            // localStorage 标记

  const TOTAL_BUDGET = 80 * 1024 * 1024;
  const SITE_BUDGET = 12 * 1024 * 1024;
  const SITE_MAX = 200;
  const GLOBAL_MAX = 600;
  const ENTRY_SOFT_MAX = 2 * 1024 * 1024;
  const ENTRY_HARD_MAX = 4 * 1024 * 1024;
  const MEM_DECODED = 2;
  const MEM_BYTES = 4 * 1024 * 1024;
  const QUEUE_MAX = 3;

  let idb = null;
  let idbPromise = null;
  let idbDead = false;
  let budget = TOTAL_BUDGET;

  const index = new Map();      // key -> {s:site, a:at, z:size, h:hits, seg:'p'|'q'}
  const decoded = new Map();    // key -> {d, at, sig, size}，最多 2 页
  const recent = [];            // 最近 3 个 key（保护不被队列丢弃/淘汰）
  const queue = [];             // [{k, meta, data}]
  let writing = false;
/* 代际号：clear() 自增，让所有在途的 flush 结果作废（见 flush 里的 myGen 判断） */
let gen = 0;
  /* 主动清理后的防回填窗口：清空后短时间内（默认 1.5s）拒绝新写入，
     把「清空前发出、清空后才返回」的请求（分页预取/在途 Engine）挡在门外。
     这不是 TTL，只影响用户点「清空缓存」后的瞬间；正常浏览不受影响。 */
  let holdUntil = 0;
  let loaded = false;

  function LS() { return window.localStorage; }
  function keyOf(site, url) { return site + '|' + url; }

  /* ---------------- 体积估算（不 stringify） ---------------- */
  function charCount(v, depth) {
    if (v == null) return 0;
    if (depth > 8) return 0;
    const t = typeof v;
    if (t === 'string') return v.length;
    if (t === 'number' || t === 'boolean') return 8;
    if (t === 'object') {
      if (Array.isArray(v)) {
        let n = 0;
        for (let i = 0; i < v.length; i++) n += charCount(v[i], depth + 1);
        return n;
      }
      let n = 0;
      for (const k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
        n += k.length + charCount(v[k], depth + 1);
      }
      return n;
    }
    return 0;
  }
  function sizeOf(d) { return charCount(d, 0) * 2; }   // 近似 UTF-8 字节（保守）

  /* ---------------- 精简（按字段优先级） ---------------- */
  function slim(d) {
    const out = Object.assign({}, d);
    if (out.type === 'detail' && out.detail) {
      /* 详情 P0：标题/播放/线路/剧集/封面/描述永不裁 */
      const det = Object.assign({}, out.detail);
      out.detail = det;
      out.partial = true;
      return out;
    }
    if (Array.isArray(out.heroes)) out.heroes = out.heroes.slice(0, 6);
    if (Array.isArray(out.cards)) out.cards = out.cards.slice(0, 30);
    if (Array.isArray(out.sections)) {
      out.sections = out.sections.map(function (s) {
        return { title: s.title, more: s.more, cards: (s.cards || []).slice(0, 20) };
      });
    }
    if (Array.isArray(out.tags) && out.tags.length > 500) out.tags = out.tags.slice(0, 500);
    if (out.blocks && charCount(out.blocks, 0) > 600 * 1024) out.blocks = out.blocks.slice(0, 40);
    if (out.html && String(out.html).length > 600 * 1024) delete out.html;
    out.partial = true;
    return out;
  }
  function summary(d) {
    if (d && d.type === 'detail' && d.detail) return slim(d);
    const out = Object.assign({}, d, { partial: true });
    if (Array.isArray(out.cards)) out.cards = out.cards.slice(0, 20);
    if (Array.isArray(out.sections)) out.sections = out.sections.slice(0, 3).map(function (s) {
      return { title: s.title, more: s.more, cards: (s.cards || []).slice(0, 10) };
    });
    delete out.html;
    delete out.blocks;
    return out;
  }

  /* ---------------- IndexedDB ---------------- */
  function openDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve) {
      let done = false;
      function finish(v) { if (!done) { done = true; idb = v; resolve(v); } }
      try {
        if (!window.indexedDB) return finish(null);
        const timer = setTimeout(function () { idbDead = true; finish(null); }, 3000);
        const req = window.indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = function () {
          const db = req.result;
          if (!db.objectStoreNames.contains(ST_PAGES)) db.createObjectStore(ST_PAGES, { keyPath: 'k' });
          if (!db.objectStoreNames.contains(ST_META)) db.createObjectStore(ST_META, { keyPath: 'k' });
        };
        req.onsuccess = function () {
          clearTimeout(timer);
          finish(req.result);
          try {
            if (navigator.storage && navigator.storage.estimate) {
              navigator.storage.estimate().then(function (e) {
                if (e && e.quota) budget = Math.min(TOTAL_BUDGET, Math.floor(e.quota / 4));
              }).catch(function () { });
            }
          } catch (e) { }
        };
        req.onerror = function () { clearTimeout(timer); idbDead = true; finish(null); };
        req.onblocked = function () { clearTimeout(timer); idbDead = true; finish(null); };
      } catch (e) { idbDead = true; finish(null); }
    });
    return idbPromise;
  }

  function readMeta(site, url) {
    return openDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([ST_META], 'readonly');
          const r = tx.objectStore(ST_META).get(keyOf(site, url));
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function readPage(site, url) {
    return openDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([ST_PAGES], 'readonly');
          const r = tx.objectStore(ST_PAGES).get(keyOf(site, url));
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }

  /* 正文 + meta 同一事务写入（原子） */
  function writePair(rec) {
    return openDB().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        let ok = false;
        try {
          const tx = db.transaction([ST_PAGES, ST_META], 'readwrite');
          tx.objectStore(ST_PAGES).put({ k: rec.k, d: rec.data, at: rec.at, sig: rec.sig, size: rec.size });
          tx.objectStore(ST_META).put({ k: rec.k, s: rec.site, u: rec.url, a: rec.at, z: rec.size, h: 0, seg: 'p' });
          tx.oncomplete = function () { ok = true; resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }
  function deletePair(k) {
    return openDB().then(function (db) {
      if (!db) return;
      try {
        const tx = db.transaction([ST_PAGES, ST_META], 'readwrite');
        tx.objectStore(ST_PAGES).delete(k);
        tx.objectStore(ST_META).delete(k);
      } catch (e) { }
    });
  }

  /* ---------------- 索引 ----------------
     用 in-flight promise 去重：原来先把 loaded=true 再异步填 meta，
     第二次调用会立刻返回「已加载但索引还是空的」，于是 warm()/stats() 拿到 0，
     表现就是首页缓存格偶尔恒为 0 B。现在成功填完才置 loaded，并复用同一个 Promise。 */
  let loadPromise = null;
  function ensureIndex() {
    if (loaded) return loadPromise || Promise.resolve();
    if (loadPromise) return loadPromise;
    const myGen = gen;   /* clear() 期间在途的索引回填必须作废，否则清完 stats 又冒出幽灵字节 */
    loadPromise = (async function () {
      try {
        const db = await openDB();
        if (!db) return;
        const metas = await new Promise(function (resolve) {
          try {
            const tx = db.transaction([ST_META], 'readonly');
            const r = tx.objectStore(ST_META).getAll();
            r.onsuccess = function () { resolve(r.result || []); };
            r.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        });
        if (myGen !== gen) { index.clear(); decoded.clear(); loaded = false; loadPromise = null; return; }
        metas.forEach(function (m) {
          index.set(m.k, { s: m.s, a: m.a || 0, z: m.z || 0, h: m.h || 0, seg: m.seg === 'q' ? 'q' : 'p' });
        });
        /* 孤儿对账：pages 里有、meta 里没有 → 删；meta 里有、pages 里没有 → 删 meta */
        const pageKeys = await new Promise(function (resolve) {
          try {
            const tx = db.transaction([ST_PAGES], 'readonly');
            const r = tx.objectStore(ST_PAGES).getAllKeys();
            r.onsuccess = function () { resolve(r.result || []); };
            r.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        });
        if (myGen !== gen) { index.clear(); decoded.clear(); loaded = false; loadPromise = null; return; }
        const pageSet = new Set(pageKeys.map(String));
        for (const k of Array.from(index.keys())) if (!pageSet.has(k)) index.delete(k);
        for (const k of pageKeys) if (!index.has(String(k))) deletePair(String(k));
        loaded = true;
      } catch (e) { }
    })();
    return loadPromise;
  }

  function totalSize() {
    let n = 0;
    index.forEach(function (v) { n += v.z || 0; });
    return n;
  }
  function siteStats(site) {
    let bytes = 0, count = 0;
    index.forEach(function (v) { if (v.s === site) { bytes += v.z || 0; count++; } });
    return { bytes: bytes, count: count };
  }
  function isRecent(k) { return recent.indexOf(k) >= 0; }
  function markRecent(k) {
    const i = recent.indexOf(k);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(k);
    if (recent.length > 3) recent.pop();
  }

  /* 2Q-LRU：先淘汰 probation 里最旧的，再淘汰 protected 里最旧的；保护最近 3 页 */
  async function evict(needBytes, needSite) {
    const list = Array.from(index.entries())
      .filter(function (e) { return !isRecent(e[0]); })
      .map(function (e) { return { k: e[0], v: e[1] }; });
    list.sort(function (a, b) {
      const sa = a.v.seg === 'q' ? 1 : 0, sb = b.v.seg === 'q' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      return (a.v.a || 0) - (b.v.a || 0);
    });
    let freed = 0;
    for (let i = 0; i < list.length && freed < needBytes; i++) {
      const it = list[i];
      if (needSite && it.v.s === needSite && !isRecent(it.k)) {
        /* 优先淘汰目标站点 */
      }
      index.delete(it.k);
      decoded.delete(it.k);
      deletePair(it.k);
      freed += it.v.z || 0;
    }
    return freed;
  }

  async function budgetCheck(site, addBytes) {
    const st = siteStats(site);
    if (st.bytes + addBytes > SITE_BUDGET || st.count + 1 > SITE_MAX) {
      await evict(Math.max(addBytes, (st.bytes + addBytes) - SITE_BUDGET), site);
    }
    while (totalSize() + addBytes > budget || index.size + 1 > GLOBAL_MAX) {
      const before = totalSize();
      await evict(Math.max(addBytes, 256 * 1024));
      if (totalSize() >= before) break;   // 没有可淘汰的，停止
    }
  }

  /* ---------------- 单写者队列 ---------------- */
  function enqueue(rec) {
    /* 同 key 合并，保留最新 */
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].k === rec.k) {
        if (queue[i].meta.seg === 'q') rec.meta.seg = 'q';
        rec.meta.h = Math.max(rec.meta.h || 0, queue[i].meta.h || 0);
        queue.splice(i, 1);
        break;
      }
    }
    queue.push(rec);
    while (queue.length > QUEUE_MAX) {
      /* 丢弃最旧且不在最近 3 页的写 */
      const idxDrop = queue.findIndex(function (q) { return !isRecent(q.k); });
      queue.splice(idxDrop >= 0 ? idxDrop : 0, 1);
    }
    flush();
  }

  async function flush() {
    if (writing) return;
    writing = true;
    /* 代际号：clear() 会 +1。flush 在 await 期间被 clear 打断时，
       绝不能再把这个条目写回 index/IndexedDB，否则就是"清完又冒出来"的幽灵缓存。 */
    const myGen = gen;
    try {
      while (queue.length) {
        const rec = queue.shift();
        if (myGen !== gen) continue;
        try { await budgetCheck(rec.site, rec.size); } catch (e) { }
        let ok = await writePair(rec);
        if (!ok) {
          /* 失败：删 10 条旧条目后再试一次，仍失败就放弃这条 */
          await evict(rec.size * 2);
          ok = await writePair(rec);
        }
        if (ok) {
          if (myGen !== gen) continue;
          index.set(rec.k, rec.meta);
          markRecent(rec.k);
          /* 最近 2 页已解码对象（≤4MB） */
          decoded.set(rec.k, { d: rec.data, at: rec.at, sig: rec.sig, size: rec.size });
          while (decoded.size > MEM_DECODED) decoded.delete(decoded.keys().next().value);
          let memBytes = 0;
          decoded.forEach(function (v) { memBytes += v.size || 0; });
          if (memBytes > MEM_BYTES) decoded.delete(decoded.keys().next().value);
        }
      }
    } finally {
      writing = false;
    }
  }

  /* ---------------- 对外 API ---------------- */
  const CacheStore = {
    /* 同步内存命中（不 await）：用于首帧渲染，命不中再走 get() 读盘。
       参考 Workbox 的 cache-first 与 hyper-fetch 的 lazyStorage 分层：
       内存层负责「立刻出内容」，磁盘层负责「换页不丢」。 */
    peek(site, url, sig) {
      try {
        const k = keyOf(site, url);
        const mem = decoded.get(k);
        if (mem && (!sig || mem.sig === sig)) {
          markRecent(k);
          return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'mem' };
        }
      } catch (e) { }
      return null;
    },
    /* 是否处于「主动清理后的防回填窗口」：调用方不要在此期间退回 localStorage 写 */
    isHeld() { return Date.now() < holdUntil; },

    /* 启动预热索引：首读不用等 meta 全量回填。
       顺手做一次 TTL 清扫：过期条目只「读不到」但一直占空间，是
       「缓存数字只涨不降 / 清完过一会又回来」的另一半原因。 */
    async warm() {
      try {
        await ensureIndex();
        try {
          const ttl = Number(window.DB && DB.cfg && DB.cfg().browseCache);
          if (isFinite(ttl) && ttl > 0) await CacheStore.pruneExpired(ttl * 60000);
        } catch (e) { }
        return true;
      } catch (e) { return false; }
    },
    /* TTL 自然过期 → 真正从 index + IndexedDB 删除（不删最近 3 页，避免刚刷新就丢） */
    async pruneExpired(ttlMs) {
      const ttl = Number(ttlMs);
      if (!isFinite(ttl) || ttl <= 0) return { removed: 0, bytes: 0 };
      await ensureIndex();
      const deadline = Date.now() - ttl;
      const db = await openDB();
      let rows = [];
      if (db) {
        rows = await new Promise(function (resolve) {
          try {
            const tx = db.transaction([ST_META], 'readonly');
            const r = tx.objectStore(ST_META).getAll();
            r.onsuccess = function () { resolve(r.result || []); };
            r.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        });
      }
      const dead = [];
      rows.forEach(function (m) {
        if (!m || !m.k) return;
        if (isRecent(m.k)) return;
        const at = Number(m.a) || 0;
        if (at < deadline) dead.push(m);
      });
      /* index 里可能有 meta 扫描不到的条目（另一标签页刚写）：也一起清 */
      index.forEach(function (v, k) {
        if (isRecent(k)) return;
        if ((v.a || 0) < deadline && !dead.some(function (m) { return m.k === k; })) {
          dead.push({ k: k, z: v.z || 0 });
        }
      });
      let bytes = 0;
      for (const m of dead) {
        bytes += Number(m.z) || 0;
        index.delete(m.k);
        decoded.delete(m.k);
        try { await deletePair(m.k); } catch (e) { }
      }
      return { removed: dead.length, bytes: bytes };
    },
    async get(site, url, sig) {
      await ensureIndex();
      const k = keyOf(site, url);
      /* 这条还在写队列里就先等写完，避免刚返回页面时未命中 */
      if (queue.some(function (q) { return q.k === k; })) { try { await flush(); } catch (e) { } }
      const mem = decoded.get(k);
      if (mem && mem.sig === sig) {
        markRecent(k);
        const m = index.get(k);
        if (m) { m.h = (m.h || 0) + 1; if (m.seg === 'p' && m.h >= 2) m.seg = 'q'; }
        return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'idb' };
      }
      const meta = await readMeta(site, url);
      if (!meta) return null;
      if (meta.sig !== sig) { deletePair(k); index.delete(k); decoded.delete(k); return null; }
      const page = await readPage(site, url);
      if (!page) { deletePair(k); index.delete(k); return null; }
      if (page.sig !== sig) { deletePair(k); index.delete(k); return null; }
      const e = { d: page.d, at: page.at || meta.a || 0, sig: page.sig, size: page.size || meta.z || 0, tier: 'idb' };
      decoded.set(k, e);
      while (decoded.size > MEM_DECODED) decoded.delete(decoded.keys().next().value);
      markRecent(k);
      const m = index.get(k);
      if (m) { m.h = (m.h || 0) + 1; if (m.seg === 'p' && m.h >= 2) m.seg = 'q'; }
      return e;
    },

    async put(site, url, d, sig) {
      if (!d || d.cache === false) return false;
      /* 主动清理后的防回填窗口：清空前发出的请求，清空后返回时不再写回 */
      if (Date.now() < holdUntil) return false;
      await ensureIndex();
      let data = d;
      let size = sizeOf(data);
      const st = siteStats(site);
      const soft = Math.min(ENTRY_SOFT_MAX, Math.max(256 * 1024, Math.floor(SITE_BUDGET / 8)));
      if (size > soft) { data = slim(data); size = sizeOf(data); }
      if (size > ENTRY_HARD_MAX) { data = summary(data); size = sizeOf(data); }
      if (size > ENTRY_HARD_MAX * 1.5) return false;
      const k = keyOf(site, url);
      const at = Date.now();
      const old = index.get(k);
      const meta = { s: site, a: at, z: size, h: old ? (old.h || 0) : 0, seg: old ? (old.seg || 'p') : 'p' };
      enqueue({ k: k, site: site, url: url, at: at, sig: sig, size: size, meta: meta, data: data });
      return true;
    },

    async purgeSite(site) {
      await ensureIndex();
      for (let qi = queue.length - 1; qi >= 0; qi--) if (queue[qi].site === site) queue.splice(qi, 1);
      const keys = Array.from(index.keys()).filter(function (k) { return index.get(k).s === site; });
      keys.forEach(function (k) { index.delete(k); decoded.delete(k); deletePair(k); });
      try {
        const all = Object.keys(LS());
        all.forEach(function (k) { if (k.indexOf(LEGACY_PREFIX + site + '.') === 0) LS().removeItem(k); });
      } catch (e) { }
    },

    /* 单条删除：TTL 过期 / 脚本签名变化时同步清索引与内存，避免 stats 继续算它 */
    async remove(site, url) {
      const k = keyOf(site, url);
      index.delete(k);
      decoded.delete(k);
      const i = queue.findIndex(function (q) { return q.k === k; });
      if (i >= 0) queue.splice(i, 1);
      try { await deletePair(k); } catch (e) { }
      return true;
    },

  async clear(holdMs) {
    gen++;                     /* 先作废在途写入，再清内存与库 */
    holdUntil = Date.now() + (isFinite(Number(holdMs)) ? Math.max(0, Number(holdMs)) : 1500);
    index.clear(); decoded.clear(); queue.length = 0;
    /* 清空期间可能有一个 ensureIndex 在途：让下一次调用重新读库 */
    loaded = false; loadPromise = null;
    try {
      const all = Object.keys(LS());
      all.forEach(function (k) { if (k.indexOf(LEGACY_PREFIX) === 0) LS().removeItem(k); });
    } catch (e) { }
    try {
      const db = await openDB();
      if (db) {
        /* 等事务真正提交再返回：否则调用方立刻统计会读到旧值（"清完还剩 xx KB"） */
        await new Promise(function (resolve) {
          let tx;
          try {
            tx = db.transaction([ST_PAGES, ST_META], "readwrite");
            tx.objectStore(ST_PAGES).clear();
            tx.objectStore(ST_META).clear();
          } catch (e) { resolve(); return; }
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
          tx.onabort = function () { resolve(); };
        });
      }
    } catch (e) { }
  },

    /** 启动清理：删旧 localStorage 正文；重建索引与孤儿对账 */
    async sweep() {
      try {
        const all = Object.keys(LS());
        all.forEach(function (k) { if (k.indexOf(LEGACY_PREFIX) === 0 || k === 'cache.idx') LS().removeItem(k); });
        LS().setItem(VER_KEY, '4');
      } catch (e) { }
      await ensureIndex();
      return { keys: index.size, bytes: totalSize() };
    },

    stats() {
      let bytes = 0;
      index.forEach(function (v) { bytes += v.z || 0; });
      let memBytes = 0;
      decoded.forEach(function (v) { memBytes += v.size || 0; });
      return { diskBytes: bytes, diskCount: index.size, cost: memBytes };
    }
  };

  window.CacheStore = CacheStore;
})();
