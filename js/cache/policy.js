/* js/cache/policy.js — 容量/TTL/精简策略（只做策略，不碰存储实现）。
 *
 * 0.7.0：落盘在 Kotlin，本文件保留业务规则：
 *   · normalize/slim/summary：体积估算与超限裁剪（写前）；
 *   · ttlSec/ttlMs：浏览缓存 TTL（分钟配置 → 秒）；
 *   · pruneExpired：过期真删由 Kotlin cachePrune 完成；
 *   · maintain：统计前顺手按总预算裁掉最旧的页面层条目（Kotlin cacheTrim）。
 *
 * 旧的 2Q-LRU（内存 index + 逐 key deletePair）已删除：SQLite 一行就是索引+正文，
 * 容量裁剪按 created_at 从旧到新删，逻辑与旧版「先淘汰 probation 最旧」等价。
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

  function N() { return window.CacheNative; }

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
  /* 与 0.6.11 相同的估算口径：UTF-16 字符数 * 2 */
  function sizeOf(d) { return charCount(d, 0) * 2; }

  /* 缓存瘦身/摘要要能处理用户本地残留的 0.7.x 条目（旧 type/detail 形状），
     这是数据兼容，不是页面契约；当前视图脚本按 cards/items/groups/blocks/html 处理。 */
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

  function ttlMs() {
    try {
      const t = Number(window.DB && DB.cfg ? DB.cfg().browseCache : 30);
      return isFinite(t) && t > 0 ? t * 60000 : 0;
    } catch (e) { return 30 * 60000; }
  }
  function ttlSec() {
    const ms = ttlMs();
    return ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
  }

  /* TTL 过期真删：交给 Kotlin（expires_at + created_at 双口径）。 */
  function pruneExpired(ttl) {
    return Promise.resolve().then(function () {
      const useTtl = Number(ttl) > 0 ? Math.round(Number(ttl) / 1000) : ttlSec();
      if (!N()) return { removed: 0, bytes: 0 };
      const r = N().prune(useTtl);
      const removed = Number(r.removed) || 0;
      const before = Number(r.bytesBefore) || 0;
      const after = Number(r.bytesAfter) || 0;
      return { removed: removed, bytes: Math.max(0, before - after) };
    });
  }

  /* 统计/清理前调用：按总预算裁最旧条目。 */
  function maintain() {
    return Promise.resolve().then(function () {
      if (!N()) return { removed: 0 };
      const st = N().stats();
      const total = Number(st.totalBytes) || 0;
      if (total <= budget) return { removed: 0 };
      return N().trim('*', budget);
    });
  }

  /* 兼容旧调用（容量淘汰已并入 maintain） */
  function evict() { return Promise.resolve(0); }
  function budgetCheck() { return Promise.resolve(); }

  window.CachePolicy = {
    SITE_BUDGET: SITE_BUDGET, SITE_MAX: SITE_MAX, GLOBAL_MAX: GLOBAL_MAX,
    sizeOf: sizeOf, normalize: normalize, slim: slim, summary: summary,
    setBudget: setBudget, getBudget: getBudget,
    ttlMs: ttlMs, ttlSec: ttlSec,
    pruneExpired: pruneExpired, maintain: maintain,
    evict: evict, budgetCheck: budgetCheck
  };
})();
