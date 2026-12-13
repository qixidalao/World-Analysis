/* js/cache/policy.js — 容量、淘汰、TTL、精简策略。
 *
 * 只做「策略」，不直接碰 DOM/UI：
 *   · 体积估算（charCount，不 stringify）
 *   · 超限精简（slim / summary）与硬拒绝
 *   · 站点/全局预算与 2Q-LRU 淘汰
 *   · TTL 过期清扫（pruneExpired：索引 + 正文一起删）
 */
(function () {
  'use strict';

  const TOTAL_BUDGET = 80 * 1024 * 1024;
  const SITE_BUDGET = 12 * 1024 * 1024;
  const SITE_MAX = 200;
  const GLOBAL_MAX = 600;
  const ENTRY_SOFT_MAX = 2 * 1024 * 1024;
  const ENTRY_HARD_MAX = 4 * 1024 * 1024;
  let budget = TOTAL_BUDGET;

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

  function slim(d) {
    const out = Object.assign({}, d);
    if (out.type === 'detail' && out.detail) {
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
  /* 返回 {data,size} 或 null（硬上限拒绝） */
  function normalize(d) {
    if (!d || d.cache === false) return null;
    let data = d;
    let size = sizeOf(data);
    const soft = Math.min(ENTRY_SOFT_MAX, Math.max(256 * 1024, Math.floor(SITE_BUDGET / 8)));
    if (size > soft) { data = slim(data); size = sizeOf(data); }
    if (size > ENTRY_HARD_MAX) { data = summary(data); size = sizeOf(data); }
    if (size > ENTRY_HARD_MAX * 1.5) return null;
    return { data: data, size: size };
  }

  function setBudget(bytes) {
    const b = Number(bytes);
    if (isFinite(b) && b > 0) budget = Math.min(TOTAL_BUDGET, b);
  }
  function getBudget() { return budget; }

  function totalSize() {
    const Mem = window.CacheMem;
    let n = 0;
    if (!Mem) return 0;
    Mem.index.forEach(function (v) { n += v.z || 0; });
    return n;
  }
  function siteStats(site) {
    const Mem = window.CacheMem;
    let bytes = 0, count = 0;
    if (!Mem) return { bytes: 0, count: 0 };
    Mem.index.forEach(function (v) { if (v.s === site) { bytes += v.z || 0; count++; } });
    return { bytes: bytes, count: count };
  }

  /* 2Q-LRU：先淘汰 probation 最旧，再 protected 最旧；保护最近 3 页 */
  async function evict(needBytes, needSite) {
    const Mem = window.CacheMem, Idb = window.CacheIdb;
    if (!Mem || !Idb) return 0;
    const list = Array.from(Mem.index.entries())
      .filter(function (e) { return !Mem.isRecent(e[0]); })
      .map(function (e) { return { k: e[0], v: e[1] }; });
    list.sort(function (a, b) {
      const sa = a.v.seg === 'q' ? 1 : 0, sb = b.v.seg === 'q' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      return (a.v.a || 0) - (b.v.a || 0);
    });
    let freed = 0;
    for (let i = 0; i < list.length && freed < needBytes; i++) {
      const it = list[i];
      Mem.index.delete(it.k);
      Mem.decoded.delete(it.k);
      try { await Idb.deletePair(it.k); } catch (e) { }
      freed += it.v.z || 0;
    }
    return freed;
  }

  async function budgetCheck(site, addBytes) {
    const st = siteStats(site);
    if (st.bytes + addBytes > SITE_BUDGET || st.count + 1 > SITE_MAX) {
      await evict(Math.max(addBytes, (st.bytes + addBytes) - SITE_BUDGET), site);
    }
    while (totalSize() + addBytes > budget || (window.CacheMem && window.CacheMem.index.size + 1 > GLOBAL_MAX)) {
      const before = totalSize();
      await evict(Math.max(addBytes, 256 * 1024));
      if (totalSize() >= before) break;
    }
  }

  function ttlMs() {
    try {
      const t = Number(window.DB && DB.cfg ? DB.cfg().browseCache : 30);
      return isFinite(t) && t > 0 ? t * 60000 : 0;
    } catch (e) { return 30 * 60000; }
  }

  /* TTL 过期：真正删除 meta + pages + 内存索引（不是只「读不到」） */
  async function pruneExpired(ttl) {
    const Mem = window.CacheMem, Idb = window.CacheIdb;
    const useTtl = Number(ttl);
    if (!Mem || !Idb || !(useTtl > 0)) return { removed: 0, bytes: 0 };
    await Mem.ensureIndex();
    const deadline = Date.now() - useTtl;
    const rows = await Idb.getAll(Idb.ST_META);
    const dead = [];
    rows.forEach(function (m) {
      if (!m || !m.k) return;
      if (Mem.isRecent(m.k)) return;
      if ((Number(m.a) || 0) < deadline) dead.push(m);
    });
    Mem.index.forEach(function (v, k) {
      if (Mem.isRecent(k)) return;
      if ((v.a || 0) < deadline && !dead.some(function (m) { return m.k === k; })) dead.push({ k: k, z: v.z || 0 });
    });
    let bytes = 0;
    for (const m of dead) {
      bytes += Number(m.z) || 0;
      Mem.index.delete(m.k);
      Mem.decoded.delete(m.k);
      try { await Idb.deletePair(m.k); } catch (e) { }
    }
    return { removed: dead.length, bytes: bytes };
  }

  window.CachePolicy = {
    SITE_BUDGET: SITE_BUDGET, SITE_MAX: SITE_MAX, GLOBAL_MAX: GLOBAL_MAX,
    sizeOf: sizeOf, normalize: normalize, slim: slim, summary: summary,
    setBudget: setBudget, getBudget: getBudget,
    evict: evict, budgetCheck: budgetCheck, ttlMs: ttlMs, pruneExpired: pruneExpired
  };
})();
