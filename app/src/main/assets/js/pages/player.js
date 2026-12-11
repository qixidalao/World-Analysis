/* player.js — P-24 播放器（专属全屏页面，不是弹窗）
   规格：docs/07 P-24、docs/09 §5（链路/UI）/ §6（字幕占位）/ §7（片头尾）、docs/04 §3-§5（PNG roUd 封装）
   播放链路：
     Net.playSource(play)
       ├─ {kind:'m3u8'}  → 主列表取最高码率 → 重写每个分片/密钥 URI 为假地址
       │                    → hls.js（自定义 loader：pLoader/fLoader/loader 同一个类）
       │                    → 分片：假地址查表 → Net.bytes → Net.unwrap → TS → 回调给 hls.js
       ├─ {kind:'ts'|'bin'} → Blob 直接给 <video>
       └─ {kind:'json'}   → 取 videoUrl 再 playSource 一次
   失败：loader 内 2 次指数退避重试；最终失败显示错误条 + 「重新解包」。
   竖屏 = 内容页（顶栏 + 16:9 视频 + 标题/操作/选集/相关推荐）；横屏 = 全屏（body.pl-land）。
   横屏只由「全屏」按钮进入/退出：进入 Native.orient(1)+body.pl-land，退出 Native.orient(0)。
   返回键：横屏时 window.__playerBack() 先退出横屏并返回 true（boot.js 的 __back 优先调用）。
   清理：st.cleanup 里 hls.destroy() / 清 timer / 存进度 / 释放 blob / 复位横屏与钩子。 */
(function () {
  'use strict';

  const RATES = [1, 1.25, 1.5, 2, 0.75];
  const FAKE = 'https://rou.local';          // 假源站：只为满足 hls.js 的 URL 解析，绝不发真实请求
  const MANIFEST = FAKE + '/index.m3u8';
  const SAVE_MS = 5000;
  const MAX_RETRY = 2;                        // 失败重试 2 次（指数退避）
  const RATIO_LABEL = { fit: '适应', fill: '填充', crop: '裁切' };

  /* ---------------- 小工具 ---------------- */
  function firstLine(s) { return String(s == null ? '' : s).split('\n')[0].slice(0, 120) }
  function toAB(u8) { return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) }
  function nowMs() { return (window.performance && window.performance.now) ? window.performance.now() : Date.now() }

  /* ==== 纯函数区：m3u8 重写（离线可测，改完可用 node 单独跑） ==== */
  /* 相对地址 → 绝对地址 */
  function absUrl(u, base) {
    let s = String(u == null ? '' : u).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.indexOf('//') === 0) return 'https:' + s;
    const m = String(base || '').match(/^https?:\/\/[^\/]+/);
    const origin = m ? m[0] : '';
    if (s.charAt(0) === '/') return origin + s;
    const path = String(base || '').replace(/[?#].*$/, '');
    return path.replace(/[^\/]*$/, '') + s;
  }

  /* 把 m3u8 里所有分片 / EXT-X-KEY / EXT-X-MAP 的 URI 换成本地假地址，并返回 假地址→真实地址 映射 */
  function rewriteM3u8(text, base) {
    const map = {};
    let n = 0, segs = 0;
    const put = function (u, kind) {
      const real = absUrl(u, base);
      if (!real) return '';
      const fake = FAKE + '/' + kind + '/' + (n++);
      map[fake] = { url: real, kind: kind };
      if (kind === 'seg') segs++;
      return fake;
    };
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const t = line.trim();
      if (!t) { out.push(line); continue; }
      if (t.charAt(0) === '#') {
        let l = line;
        if (t.indexOf('URI="') >= 0) {
          const kind = t.indexOf('#EXT-X-KEY') === 0 ? 'key' : (t.indexOf('#EXT-X-MAP') === 0 ? 'init' : 'seg');
          l = line.replace(/URI="([^"]+)"/g, function (m, u) { return 'URI="' + put(u, kind) + '"' });
        }
        out.push(l);
        continue;
      }
      /* #EXTINF 后面那一行、以及以 http 开头的行，都走这里（非注释行就是分片 URI） */
      out.push(put(t, 'seg'));
    }
    return { text: out.join('\n'), map: map, count: n, segs: segs };
  }

  /* 主播放列表：挑 BANDWIDTH 最高的一条子线路 */
  function bestVariant(text, base) {
    const lines = String(text || '').split(/\r?\n/);
    let best = '', bestBw = -1;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t.indexOf('#EXT-X-STREAM-INF') !== 0) continue;
      const m = t.match(/BANDWIDTH=(\d+)/i);
      const bw = m ? parseInt(m[1], 10) : 0;
      for (let j = i + 1; j < lines.length; j++) {
        const u = lines[j].trim();
        if (!u) continue;
        if (u.charAt(0) === '#') continue;
        if (bw > bestBw) { bestBw = bw; best = absUrl(u, base) }
        break;
      }
    }
    return best;
  }
  /* ==== 纯函数区结束 ==== */

  /* JSON 播放源：标准 JSON 优先，失败再兜 JS 对象字面量（{videoUrl:"/api/hls/x"}） */
  function parseJsonLoose(text) {
    try { return JSON.parse(text) } catch (e) { }
    const m = String(text || '').match(/["']?(?:videoUrl|url|play|src)["']?\s*:\s*["']([^"']+)["']/);
    return m ? { videoUrl: m[1] } : null;
  }

  function sniffMime(u8) {
    if (!u8 || !u8.length) return 'video/mp4';
    if (u8[0] === 0x47) return 'video/mp2t';
    if (u8[0] === 0x1a && u8[1] === 0x45) return 'video/webm';
    try { if (String.fromCharCode.apply(null, u8.subarray(0, 16)).indexOf('ftyp') >= 0) return 'video/mp4' } catch (e) { }
    return 'video/mp4';
  }

  function newStats() {
    return {
      aborted: false, loaded: 0, retry: 0, total: 0, chunkCount: 0, bwEstimate: 0,
      loading: { start: 0, first: 0, end: 0 },
      parsing: { start: 0, end: 0 },
      buffering: { start: 0, first: 0, end: 0 }
    };
  }

  /* ---------------- hls.js 自定义 loader ----------------
     hls.js 1.7 里 createInternalLoader 用的是 `new (pLoader || loader)(config)`，
     分片走 `new (fLoader || loader)`；所以三把都指向同一个类即可全覆盖：
       · 播放列表（manifest/level/audioTrack/subtitleTrack）→ 返回内存里重写好的 m3u8 文本
       · 分片/密钥/初始化段 → 假地址查表 → Net.bytes → PNG 解开 → TS/原始字节
     loader 自己不做重试策略配置，只在网络/解包失败时指数退避重试 2 次。 */
  function makeLoader(ctl) {
  function RouLoader(config) {
      this.config = config || {};
      this.stats = newStats();
      this.context = null;
      this.callbacks = null;
      this.aborted = false;
      this.timer = 0;
    }
    const P = RouLoader.prototype;

    P.load = function (context, config, callbacks) {
      const self = this;
      this.context = context;
      this.callbacks = callbacks;
      this.aborted = false;
      this.stats.loading.start = nowMs();

      const ok = function (data) {
        if (self.aborted) return;
        const st = self.stats;
        const t = nowMs();
        st.loading.first = st.loading.first || t;
        st.loading.end = t;
        st.loaded = (typeof data === 'string') ? data.length : ((data && data.byteLength) || 0);
        st.total = st.loaded;
        st.chunkCount = 1;
        const cost = Math.max(1, st.loading.end - st.loading.start);
        st.bwEstimate = st.loaded * 8 / cost * 1000;
        callbacks.onSuccess({ url: context.url, data: data }, st, context, null);
      };
      const fail = function (e) {
        if (self.aborted) return;
        callbacks.onError({ code: (e && e.status) || 0, text: (e && e.message) || String(e) }, context, null, self.stats);
      };
      const run = function (attempt) {
        if (self.aborted) return;
        self.stats.retry = attempt;
        const again = function (e) {
          if (self.aborted) return;
          if (attempt >= MAX_RETRY) return fail(e);
          self.timer = setTimeout(function () { run(attempt + 1) }, 600 * Math.pow(2, attempt));
        };
        const type = context.type;
        const isList = type === 'manifest' || type === 'level' || type === 'audioTrack' || type === 'subtitleTrack';
        if (isList) ctl.playlistText(context.url).then(ok, again);
        else ctl.bytesFor(context.url).then(ok, again);
      };
      run(0);
    };

    P.abort = function () {
      const was = !this.aborted;
      this.aborted = true;
      if (this.timer) { clearTimeout(this.timer); this.timer = 0 }
      if (was && this.callbacks && this.callbacks.onAbort) {
        try { this.callbacks.onAbort(this.stats, this.context, null) } catch (e) { }
      }
    };
    P.destroy = function () {
      if (this.timer) clearTimeout(this.timer);
      this.timer = 0;
      this.aborted = true;
      this.callbacks = null;
      this.context = null;
    };
    P.getCacheAge = function () { return null };
    P.getResponseHeader = function () { return null };
    return RouLoader;
  }

  /* Net.playSource + 2 次指数退避 */
  /* 已下载文件通过 __local 路由暴露：不能走站点解析，也不能再套 mediaProxy */
  function isLocalMedia(u) { return /appassets\.local\/__local\?/i.test(String(u || '')) || /^file:\/\//i.test(String(u || '')); }

  function playSource(url, site) {
    return new Promise(function (resolve, reject) {
      let n = 0;
      const run = function () {
        Net.playSource(url, { site: site, timeout: 60 }).then(resolve, function (e) {
          n++;
          if (n > MAX_RETRY) return reject(e);
          setTimeout(run, 600 * Math.pow(2, n - 1));
        });
      };
      run();
    });
  }

  /* 主播放列表循环下钻（嵌套主列表很少见，最多 2 层） */
  async function flattenPlaylist(text, base, site) {
    let t = text, b = base, n = 0;
    while (t.indexOf('#EXT-X-STREAM-INF') >= 0 && n < 2) {
      const v = bestVariant(t, b);
      if (!v) break;
      const r = await playSource(v, site);
      if (!r || r.kind !== 'm3u8') throw new Error('子线路不是播放列表');
      t = r.text; b = v; n++;
    }
    return { text: t, base: b };
  }

    var SegCache = (function () {
    var NAME = 'rou_hls_v1', STORE = 'seg', dbp = null;
    function limit() {
      var mb = Number((DB.cfg().play || {}).cache);
      if (!isFinite(mb) || mb <= 0) return 0;
      return mb * 1024 * 1024;
    }
    function open() {
      if (dbp) return dbp;
      dbp = new Promise(function (resolve, reject) {
        var rq = indexedDB.open(NAME, 1);
        rq.onupgradeneeded = function () {
          var db = rq.result;
          if (!db.objectStoreNames.contains(STORE)) {
            var st = db.createObjectStore(STORE, { keyPath: 'k' });
            st.createIndex('at', 'at');
          }
        };
        rq.onsuccess = function () { resolve(rq.result) };
        rq.onerror = function () { reject(rq.error) };
      });
      return dbp;
    }
    function get(key) {
      return open().then(function (db) {
        return new Promise(function (resolve) {
          var rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
          rq.onsuccess = function () { resolve(rq.result ? rq.result.data : null) };
          rq.onerror = function () { resolve(null) };
        });
      }).catch(function () { return null });
    }
    function trim() {
      var max = limit();
      if (!max) return;
      open().then(function (db) {
        var tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
        var rows = [];
        st.openCursor().onsuccess = function (e) {
          var cur = e.target.result;
          if (cur) { rows.push({ k: cur.value.k, at: cur.value.at || 0, size: cur.value.size || 0 }); cur.continue(); return; }
          var total = rows.reduce(function (a, x) { return a + x.size }, 0);
          rows.sort(function (a, b) { return a.at - b.at });
          for (var i = 0; i < rows.length && total > max; i++) {
            total -= rows[i].size; st.delete(rows[i].k);
          }
        };
      }).catch(function () { });
    }
    function put(key, ab) {
      var max = limit();
      if (!max || !ab || !ab.byteLength) return;
      open().then(function (db) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ k: key, at: Date.now(), size: ab.byteLength, data: ab });
        tx.oncomplete = trim;
      }).catch(function () { });
    }
    return { get: get, put: put };
  })();

  /* 一个播放会话的 URL 路由器：播放列表文本 + 假地址→真实地址映射 */
  function makeCtl(site, firstText, firstMap) {
    const playlists = {};
    const map = {};
    playlists[MANIFEST] = firstText;
    /* 首屏 m3u8 重写出来的 假地址→真实地址 表必须灌进来，否则分片全部查不到 */
    if (firstMap) Object.keys(firstMap).forEach(function (k) { map[k] = firstMap[k] });

    function playlistText(url) {
      if (playlists[url] != null) return Promise.resolve(playlists[url]);
      return playSource(url, site).then(function (r) {
        if (!r || r.kind !== 'm3u8') throw new Error('线路返回的不是播放列表');
        return flattenPlaylist(r.text, url, site).then(function (f) {
          const rw = rewriteM3u8(f.text, f.base);
          Object.keys(rw.map).forEach(function (k) { map[k] = rw.map[k] });
          playlists[url] = rw.text;
          return rw.text;
        });
      });
    }

    function lookup(url) {
      const hit = map[url];
      if (hit) return hit;
      /* 兜底：hls.js 会用 buildAbsoluteURL 归一化，万一 key 形式变了，按 /seg|init|key/<idx> 再取一次 */
      const m = String(url || '').match(/\/(seg|init|key)\/(\d+)(?:[?#]|$)/);
      if (m) {
        const k = FAKE + '/' + m[1] + '/' + m[2];
        if (map[k]) return map[k];
      }
      return null;
    }

    function bytesFor(url) {
      const ent = lookup(url);
      let real = ent ? ent.url : '';
      if (!real) {
        if (url.indexOf(FAKE + '/') === 0) {
          Log.err('未知分片（映射表未命中）: ' + url);
          return Promise.reject(new Error('未知分片：' + String(url).slice(String(url).lastIndexOf('/') + 1)));
        }
        real = url;
      }
      return SegCache.get(real).then(function (cached) {
        if (cached) return cached;
        return Net.bytes(real, { site: site, timeout: 60 }).then(function (u8) {
          if (u8 && u8.length > 8 && u8[0] === 0x89 && u8[1] === 0x50) {
            return Net.unwrap(u8).then(function (w) {
              if (!w) throw new Error('分片解包失败');
              if (w.kind === 'ts') return toAB(w.bytes);
              throw new Error('分片返回了播放列表');
            });
          }
          return toAB(u8);
        }).then(function (ab) { SegCache.put(real, ab); return ab; });
      });
    }

    return { playlistText: playlistText, bytesFor: bytesFor };
  }

  /* ---------------- 播放器专属入口页 ----------------
     只属于播放器模块：主页快捷方式、手动链接都落到这里，不分散到设置/首页逻辑。 */
  /* 播放器首页（点「播放器」格子进来）：
     顶部播放器窗口 → 下载列表（正在下载带进度 / 已完成）→ 水平「已播放」继续播放。
     用户要求：统计已下载完成的资源；列表显示已下载与正在下载及进度；已播放资源横排可续播。 */
  /* 播放器首页（点首页「播放器」格子）。取最优合并后的版本：
     参考开源做法（Beam 的 completed/inProgress/failed 三态、AnkiDroid 的线性进度+速度平滑、
     AntennaPod 统一行样式、yt-dlp GUI 分组计数），并修掉审查发现的几个 P0：
       · 进度按 bytes/total 算（原生 downloadStatus 没有 done，之前恒 0%）
       · tick 只就地改 DOM，绝不整页 build()（否则输入框/滚动/键盘每秒丢一次）
       · 已播放横排用 progress 表（有 pos/dur），不再用没有进度的浏览历史
       · 已下载资源没有 http 地址时不再假装能播：给「打开/复制路径」并说明
       · 本地路径/失败项/空态都有明确归属
     布局：顶部播放窗口 → 下载（正在下载 / 已完成 / 失败）→ 已播放横排 → 最近输入。 */
  /* 播放器首页 v3 —— 严格按用户给的布局：
     ┌ 播放器窗口（宽屏占满顶部，16:9 无侧边距）
     ├ URL 输入框 + 播放按钮（同一行）
     ├ 已播放资源：水平滚动，右上「全部清除」；一格一个视频，显示进度；点击续播；长按[移除记录, 下载]
     ├ 下载中：预览图 + 名字 + 水平进度条（同一竖列，99.9%）；失败标记 + 重试；长按[播放, 取消下载, 删除记录并移除本地]
     └ 已下载：垂直列表；长按[播放, 分享 url, 导出到其他目录, 删除记录并移除本地]
     数据：历史用 DB.hist() 与 progress 表按 site|id 合并（站点里播过的也能同步过来）。 */
  function renderPlayerHome(root, params, st) {
    const KEY = 'rouparser.player.recent';
    function readRecent() {
      try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a.slice(0, 5) : [] } catch (e) { return [] }
    }
    function saveRecent(u) {
      const a = readRecent().filter(function (x) { return x && x.u !== u });
      a.unshift({ u: u, at: Date.now() });
      try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 5))) } catch (e) { }
    }
    function isDirect(u) { return /\.(m3u8|mp4|webm|ogg|mp3|m4a|flv)([?#]|$)/i.test(u) || /\/api\/hls\//i.test(u) || /\/__local\?/i.test(u) }
    function play(u, startPos, title, siteId0, pic0) {
      u = String(u || '').trim();
      if (!u) { UI.toast('先粘贴播放链接'); return; }
      if (!/^(https?|content|file):/i.test(u)) { UI.toast('只支持 http(s) 或本地媒体地址'); return; }
      const siteId = siteId0 || params.site || App.siteId || (DB.sites()[0] && DB.sites()[0].id) || '';
      if (/^https?:/i.test(u)) saveRecent(u);
      App.go('player', { url: u, play: isDirect(u) ? u : '', title: title || '指定链接播放', site: siteId, pic: pic0 || '', startPos: startPos || 0 });
    }
    function fmtB(n) {
      n = +n || 0;
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      return n + ' B';
    }
    function fmtLeft(s) {
      if (!isFinite(s) || s <= 0) return '';
      if (s < 60) return Math.round(s) + ' 秒';
      if (s < 3600) return Math.round(s / 60) + ' 分钟';
      return (s / 3600).toFixed(1) + ' 小时';
    }
    /* 进度：字节优先（原生只给 bytes/total），其次分片；显示保留 1 位（99.9%） */
    function pct1(r) {
      if (!r) return null;
      let v = null;
      if (+r.bytes > 0 && +r.size > 0) v = +r.bytes * 100 / +r.size;
      else if (+r.bytes > 0 && +r.total > 1024) v = +r.bytes * 100 / +r.total;
      else if (+r.done > 0 && +r.total > 0 && +r.total <= 1024) v = +r.done * 100 / +r.total;
      if (v == null) return (r.status === 'complete' || r.status === 'done' || r.status === 'completed') ? 100 : null;
      return Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    }
    const RUN = { downloading: 1, started: 1, paused: 1, queued: 1, running: 1 };
    const DONE = { complete: 1, completed: 1, done: 1 };
    const FAIL = { failed: 1, error: 1, canceled: 1, cancelled: 1 };
    function groupOf(r) {
      if (!r) return '';
      const s = String(r.status || '');
      if (RUN[s]) return 'run';
      if (DONE[s]) return 'done';
      if (FAIL[s]) return 'fail';
      return r.path ? 'done' : 'run';
    }

    function refreshStatus() {
      try {
        if (!window.Native || !Native.downloadStatus) return false;
        let changed = false;
        (DB.downloads() || []).forEach(function (r) {
          if (!r || !r.dmId) return;
          const s = JSON.parse(Native.downloadStatus(r.dmId) || '{}');
          if (!s.ok) return;
          const next = {};
          if (s.status && s.status !== r.status) next.status = s.status;
          if (+s.bytes > 0 && +s.bytes !== (+r.bytes || 0)) next.bytes = +s.bytes;
          if (+s.total > 0) next.total = +s.total;
          if (Object.keys(next).length) { DB.updateDownload(r.id, next); changed = true; }
        });
        return changed;
      } catch (e) { return false; }
    }

    /* 已播放 = 历史 + 进度（站点里播过的也会进来） */
    function playedList() {
    try { if (DB.dedupeDownloads) DB.dedupeDownloads(); } catch (e) { }
      const out = [];
      try {
        const hist = (DB.hist && DB.hist()) || [];
        hist.forEach(function (h, i) {
          if (!h || !h.url) return;
          let pr = null;
          try { pr = DB.lastProgress(h.site || '', h.id || '') || null; } catch (e) { pr = null; }
          out.push({
            url: h.url, title: h.title || h.url, site: h.site || '', id: h.id || '', pic: h.pic || h.cover || h.poster || '',
            /* 进度优先取 progress 表；表里没有就用记录自身的 pos/dur（pushHist 会把进度一起存下来，
           以前这里直接写 0，导致历史卡片永远显示「未开始」） */
        pos: pr ? (+pr.pos || 0) : (+h.pos || 0),
        dur: pr ? (+pr.dur || 0) : (+h.dur || 0),
        play: h.play || '',
            at: Math.max(+h.at || 0, pr ? (+pr.at || 0) : 0), idx: i
          });
        });
        out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      } catch (e) { }
      return out.slice(0, 30);
    }

    /* 长按：500ms 内不移动则触发（与 core.js 的 longpress 一致） */
    function bindLongPress(node, fn) {
      if (!node) return;
      let timer = 0, sx = 0, sy = 0, fired = false;
      const clear = function () { if (timer) { clearTimeout(timer); timer = 0; } };
      node.addEventListener('touchstart', function (e) {
        const t = e.touches && e.touches[0]; if (!t) return;
        sx = t.clientX; sy = t.clientY; fired = false;
        clear();
        timer = setTimeout(function () { timer = 0; fired = true; try { fn(); } catch (x) { } }, 500); /* 与 core.js 的 longpress(500) 对齐 */
      }, { passive: true });
      node.addEventListener('touchmove', function (e) {
        const t = e.touches && e.touches[0]; if (!t) return;
        if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) clear();
      }, { passive: true });
      node.addEventListener('touchend', clear);
      node.addEventListener('touchcancel', clear);
      node.addEventListener('contextmenu', function (e) { e.preventDefault(); fn(); });
      node.addEventListener('click', function (e) { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
    }

    function localUrlOf(r) {
      if (!r) return '';
      if (r.url) return r.url;
      const p = r.path || '';
      if (!p) return '';
      if (/^(content|file|https?):/i.test(p)) return p;
      try {
        if (window.Native && Native.localMediaUrl) return Native.localMediaUrl(p) || '';
      } catch (e) { }
      return '';
    }
    function removeLocal(name, path) {
      if (!path) return;
      try {
        if (window.Native && Native.fileDelete) {
          const r = JSON.parse(Native.fileDelete(String(path)) || '{}');
          if (r && !r.ok && r.err) UI.toast('本地文件未删除：' + r.err);
        }
      } catch (e) { }
    }

    /* ---------- 页内播放：直接复用 App.pages['player']（项目里那套 hls/手势/续播），
         把它挂到顶部窗口里，不再自己写第二个播放器 ---------- */
    let inline = null;
    let boxEl = null;
    let subSt = null;
    function stopInline() {
      inline = null;
      try { if (subSt && typeof subSt.cleanup === 'function') subSt.cleanup(); } catch (e) { }
      try { if (typeof window.__rouPlayerCleanup === 'function') window.__rouPlayerCleanup(); } catch (e) { }
      subSt = null;
      if (!boxEl) return;
      const mount = $('[data-pmount]', boxEl);
      if (mount) { mount.innerHTML = ''; mount.hidden = true; }
      const pn = $('.pl-v3-panel', boxEl), hint = $('.pl-v3-hint', boxEl), stp = $('[data-stop]', boxEl);
      if (pn) pn.hidden = false; if (hint) hint.hidden = false; if (stp) stp.hidden = true;
    }
    function startInline(url, pos, title, site, id) {
      if (!url) { UI.toast('没有可播放地址'); return; }
      if (!boxEl) { UI.toast('页面还没准备好，稍后再试'); return; }
      const mount = $('[data-pmount]', boxEl);
      if (!mount) { UI.toast('找不到播放窗口'); return; }
      stopInline();
      inline = { url: url, site: site || '', pos: +pos || 0, title: title || '', id: id || '' };
      const pn = $('.pl-v3-panel', boxEl), hint = $('.pl-v3-hint', boxEl), stp = $('[data-stop]', boxEl);
      if (pn) pn.hidden = true; if (hint) hint.hidden = true; if (stp) stp.hidden = false;
      mount.hidden = false;
      mount.innerHTML = '';
      subSt = {};
      try {
        /* 同一个渲染器：它就是详情页点播放时用的那个播放器 */
        App.pages['player'](mount, {
          url: url,
          play: isDirect(url) ? url : '',
          site: inline.site,
          title: inline.title,
          startPos: inline.pos
        }, subSt);
      } catch (e) {
        UI.toast('播放器挂载失败：' + String((e && e.message) || e).slice(0, 40));
        stopInline();
      }
    }
    function build() {
    try { if (window.UI && UI.closeSheet) UI.closeSheet(); } catch (e) { }
      const dls = DB.downloads() || [];
      const run = [], done = [], fail = [];
      dls.forEach(function (r) { const g = groupOf(r); if (g === 'fail') fail.push(r); else if (g === 'run') run.push(r); else done.push(r); });
      const played = playedList();
      const recent = readRecent();
      root.innerHTML = '';
      /* 标题栏：用户反馈没有标题栏"看着奇怪"，必须有返回 + 标题 */
      root.appendChild(Kit.topbar({ title: '播放器', back: true }));
      const box = document.createElement('div');
      box.className = 'pl-home pl-v3';
      boxEl = box;

      const dlRow = function (r) {
        const g = groupOf(r);
        const p = pct1(r);
        const thumb = r.thumb || r.cover || r.poster || '';
        const badge = g === 'fail' ? '<b class="pl-badge fail">失败</b>' : '';
        const bar = (g === 'run' && p != null)
          ? '<div class="pl-bar"><i style="width:' + p + '%"></i></div><span class="pl-pct">' + p.toFixed(1) + '%</span>'
          : (g === 'fail'
            ? '<div class="pl-bar fail"></div><button class="btn ghost pl-retry" data-retry="' + esc(r.id) + '">重试</button>'
            : '<span class="pl-pct done">已完成</span>');
        return '<div class="pl-dlrow" data-dlrow="' + esc(r.id) + '">' +
          '<div class="pl-thumb">' + (thumb ? '<img src="' + esc(thumb) + '" alt="" loading="lazy">' : '<span>🎬</span>') + '</div>' +
          '<div class="pl-col"><div class="pl-name">' + esc(r.name || r.title || '未命名') + badge + '</div>' +
          bar + '<div class="pl-sub">' + (g === 'run' ? fmtB(r.bytes) + (r.total ? ' / ' + fmtB(r.total) : '') : fmtB(r.bytes)) + '</div></div>' +
          '</div>';
      };
      const histCard = function (x, i) {
        const p = (x.dur > 0 && x.pos > 0) ? Math.min(100, Math.round(x.pos * 100 / x.dur)) : 0;
        let thumb = x.pic || x.thumb || x.cover || x.poster || '';
        if (!thumb && x.site) { try { const s0 = DB.site(x.site); if (s0 && s0.icon) thumb = s0.icon; } catch (e) { } }
        return '<button class="pl-card" data-hidx="' + i + '">' +
          '<span class="pl-card-th">' + (thumb ? (/^(https?:|data:)/i.test(thumb) ? '<img src="' + esc(thumb) + '" alt="" loading="lazy">' : '<b class="pl-card-emo">' + esc(thumb) + '</b>') : '<b class="pl-card-emo">📺</b>') + '</span>' +
          '<span class="pl-card-t">' + esc(x.title) + '</span>' +
          '<span class="pl-card-b"><i style="width:' + p + '%"></i></span>' +
          '<span class="pl-card-s">' + (p > 0 ? (p + '% · 剩 ' + fmtLeft(x.dur - x.pos)) : '未开始') + '</span></button>';
      };

      box.innerHTML =
        /* 顶部：播放器窗口；url 编辑框 + 播放按钮居中放在窗口里（用户明确要求） */
        '<div class="pl-v3-stage">' +
          '<div class="pl-v3-mount" data-pmount hidden></div>' +
          '<button class="pl-v3-stop" data-stop hidden>收起</button>' +
          '<div class="pl-v3-panel">' +
            '<input class="input pl-v3-input" id="plurl" type="url" inputmode="url" autocomplete="off" placeholder="粘贴播放链接 / m3u8 / mp4">' +
            '<button class="btn pri pl-v3-go" id="plgo">播放</button>' +
          '</div>' +
          '<div class="pl-v3-hint">粘贴直链直接播；站点详情页链接会用当前站点脚本解析</div>' +
        '</div>' +
        /* 播放历史 */
        '<div class="pl-v3-sec"><div class="pl-v3-h">播放历史' +
          (played.length ? '<button class="pl-v3-clear" data-plclear>全部清除</button>' : '') + '</div>' +
          (played.length
            ? '<div class="pl-v3-strip">' + played.map(histCard).join('') + '</div>'
            : '<div class="ms-empty">还没有播放记录：上面播放一次，或到站点里播一集就会出现在这里。</div>') +
        '</div>' +
        /* 下载中（含失败） */
        (run.length || fail.length ? '<div class="pl-v3-sec"><div class="pl-v3-h">下载中<em>' + (run.length + fail.length) + ' 个</em></div>' +
          run.map(dlRow).join('') + fail.map(dlRow).join('') + '</div>' : '') +
        /* 已下载 */
        '<div class="pl-v3-sec"><div class="pl-v3-h">已下载' + (done.length ? '<em>' + done.length + ' 个</em>' : '') + '</div>' +
          (done.length ? done.map(dlRow).join('') : '<div class="ms-empty">还没有已下载的资源：在详情页点「下载」。</div>') +
        '</div>' +
        /* 最近输入（次要信息，默认折叠在后面） */
        (recent.length ? '<div class="pl-v3-sec"><div class="pl-v3-h">最近输入</div>' + recent.map(function (x, i) {
          return '<button class="pl-v3-recent" data-ridx="' + i + '">' + esc(x.u) + '</button>';
        }).join('') + '</div>' : '') +
        '<div class="pl-v3-tip">长按下载条目可以播放、分享、导出或删除</div>';
      root.appendChild(box);
      /* 页面滚动位置复位：上一页可能滚到中途，标题栏会被顶出屏幕 */
      try {
        root.scrollTop = 0;
        var pv = document.getElementById('pageview');
        if (pv) pv.scrollTop = 0;
        window.scrollTo(0, 0);
      } catch (e) { }

    /* ---------- 下载中 / 已下载：多选 + 全选 + 批量删除 ---------- */
    (function attachBulk() {
      if (box.dataset.bulkBound === "1") return;
      box.dataset.bulkBound = "1";
      const secs = $$(".pl-v3-sec", box);
      secs.forEach(function (sec) {
        const rowsEls = $$("[data-dlrow]", sec);
        if (!rowsEls.length) return;
        const head = sec.querySelector(".pl-v3-h");
        if (!head || head.querySelector("[data-bulk]")) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pl-v3-clear";
        btn.setAttribute("data-bulk", "1");
        btn.textContent = "多选";
        head.appendChild(btn);
        const sel = {};
        function sync() {
          const n = Object.keys(sel).length;
          const info = sec.querySelector(".pl-bulk-info");
          if (info) info.textContent = "已选 " + n + " 条";
        }
        function clearAll() {
          Object.keys(sel).forEach(function (k) { delete sel[k]; });
          $$(".pl-dlrow", sec).forEach(function (rowEl) {
            const cb = rowEl.querySelector(".dl-cb");
            if (cb) cb.checked = false;
            rowEl.classList.remove("on");
          });
          sync();
        }
        btn.onclick = function () {
          const on = !sec.classList.contains("bulk-on");
          sec.classList.toggle("bulk-on", on);
          btn.textContent = on ? "退出多选" : "多选";
          $$(".pl-dlrow", sec).forEach(function (rowEl) {
            const id = rowEl.getAttribute("data-dlrow");
            let cb = rowEl.querySelector(".dl-cb");
            if (on) {
              if (!cb) {
                cb = document.createElement("input");
                cb.type = "checkbox";
                cb.className = "dl-cb";
                rowEl.insertBefore(cb, rowEl.firstChild);
              }
              cb.onchange = function () {
                if (cb.checked) sel[id] = 1; else delete sel[id];
                rowEl.classList.toggle("on", cb.checked);
                sync();
              };
              rowEl.classList.add("pl-dlsel");
            } else {
              if (cb) cb.remove();
              rowEl.classList.remove("on", "pl-dlsel");
            }
          });
          let bar = sec.querySelector(".pl-bulkbar");
          if (on) {
            if (!bar) {
              bar = document.createElement("div");
              bar.className = "pl-bulkbar";
              const info = document.createElement("div");
              info.className = "pl-bulk-info";
              info.textContent = "已选 0 条";
              bar.appendChild(info);
              function mk(label, cls, fn) {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "btn ghost" + (cls ? (" " + cls) : "");
                b.textContent = label;
                b.onclick = fn;
                bar.appendChild(b);
              }
              mk("全选", "", function () {
                $$(".pl-dlrow", sec).forEach(function (rowEl) {
                  const cb = rowEl.querySelector(".dl-cb");
                  if (!cb) return;
                  cb.checked = true;
                  sel[rowEl.getAttribute("data-dlrow")] = 1;
                  rowEl.classList.add("on");
                });
                sync();
              });
              mk("清空", "", clearAll);
              mk("删除记录", "", function () {
                const ids = Object.keys(sel);
                if (!ids.length) { UI.toast("还没选"); return; }
                UI.dialog({ title: "删除 " + ids.length + " 条记录？", msg: "只删记录，本地文件保留。", danger: true, okText: "删除", onOk: function () {
                  ids.forEach(function (id) { try { DB.removeDownload(id); } catch (e) { } });
                  UI.toast("已删除 " + ids.length + " 条"); build();
                } });
              });
              mk("删记录和文件", "danger", function () {
                const ids = Object.keys(sel);
                if (!ids.length) { UI.toast("还没选"); return; }
                UI.dialog({ title: "删除 " + ids.length + " 条并移除文件？", msg: "本地文件会一起删除，无法恢复。", danger: true, okText: "删除", onOk: function () {
                  ids.forEach(function (id) {
                    const rec = (DB.downloads() || []).filter(function (x) { return x && String(x.id) === String(id); })[0];
                    if (rec) removeLocal(rec.name, rec.path);
                    try { DB.removeDownload(id); } catch (e) { }
                  });
                  UI.toast("已删除并清理文件"); build();
                } });
              });
              sec.appendChild(bar);
            }
            bar.hidden = false;
          } else if (bar) {
            bar.hidden = true;
            clearAll();
          }
        };
      });
    })();

      const stopBtn = $('[data-stop]', box);
      if (stopBtn) stopBtn.onclick = function () { stopInline(); };
      const input = $('[id="plurl"]', box);
      $('[id="plgo"]', box).onclick = async function () {
        const u = String(input.value || '').trim();
        if (!u) { UI.toast('先粘贴播放链接'); return; }
        if (isDirect(u) && /\.(mp4|webm|ogg|mp3|m4a)(?:[?#]|$)/i.test(u)) { startInline(u, 0, '指定链接播放', '', u); return; }
        if (/\.m3u8(?:[?#]|$)/i.test(u)) { startInline(u, 0, '指定链接播放', '', u); return; }
        const sid = params.site || App.siteId || (DB.sites()[0] && DB.sites()[0].id) || '';
        UI.toast('正在解析播放地址…');
        try {
          const r = await Engine.run(sid, u, { intent: 'detail', timeout: 45000 });
          if (r && r.ok) {
            const d = (r.data && (r.data.detail || r.data)) || {};
            if (d.play) { try { DB.pushHist({ url: u, title: d.title || '', pic: d.pic || '', site: sid, play: d.play }); } catch (e) { } startInline(d.play, 0, d.title || '指定链接播放', sid, u); return; }
          }
          UI.toast('解析失败：' + String((r && r.error) || '没有播放地址').slice(0, 40));
        } catch (e) { UI.toast('解析失败：' + String((e && e.message) || e).slice(0, 40)); }
      };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); play(input.value); } });
      $$('[data-ridx]', box).forEach(function (b) {
        b.onclick = function () { const r = readRecent()[+b.dataset.ridx]; play(r && r.u); };
      });

      /* 已播放：点击续播（站点资源走详情页续播，直链走播放器 startPos），长按菜单 */
      $$('[data-hidx]', box).forEach(function (b) {
        const x = played[+b.dataset.hidx];
        if (!x) return;
        b.onclick = async function () {
          /* 有缓存的播放地址就直接播；没有就在这一层用该记录自己的站点解析一次，
             拿到 play 再进播放器（避免播放器里二次解析出问题），全程不跳详情页。 */
          if (x.play) { startInline(x.play, x.pos, x.title, x.site, x.id || x.url); return; }
          if (!x.site) { startInline(x.url, x.pos, x.title, x.site, x.url); return; }
          UI.toast('正在解析播放地址…');
          try {
            const r = await Engine.run(x.site, x.url, { intent: 'detail', timeout: 45000 });
            if (r && r.ok) {
              const d = (r.data && (r.data.detail || r.data)) || {};
              if (d.play) {
                try { DB.pushHist({ url: x.url, title: d.title || x.title, pic: d.pic || x.pic, site: x.site, play: d.play }); } catch (e) { }
                startInline(d.play, x.pos, d.title || x.title, x.site, x.id || x.url);
                return;
              }
            }
            UI.toast('解析失败：' + String((r && r.error) || '没有播放地址').slice(0, 40));
          } catch (e) {
            UI.toast('解析失败：' + String((e && e.message) || e).slice(0, 40));
          }
        };
        bindLongPress(b, function () {
          UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(x.title) + '</div>' +
            '<div class="rows"><div class="row tap" data-a="rm"><div class="t"><div class="nm">移除记录</div><div class="ds">只从历史里删掉这一条</div></div></div>' +
            '<div class="row tap" data-a="dl"><div class="t"><div class="nm">下载</div><div class="ds">打开详情页后点「下载」</div></div></div></div></div>', {
            onOpen: function (pb) {
              const rm = pb.querySelector('[data-a="rm"]');
              if (rm) rm.onclick = function () {
                try { DB.removeHist(x.url); } catch (e) { }
                UI.closeSheet(); UI.toast('已移除'); build();
              };
              const dl = pb.querySelector('[data-a="dl"]');
              if (dl) dl.onclick = function () {
                UI.closeSheet();
                if (x.site) App.go('detail', { url: x.url, site: x.site }); else play(x.url, 0, x.title);
              };
            }
          });
        });
      });
      const clear = $('[data-plclear]', box);
      if (clear) clear.onclick = function () {
        UI.dialog({
          title: '清除全部播放记录？', msg: '会清空播放历史与进度，下载记录不受影响。',
          okText: '清除', danger: true,
          onOk: function () { try { DB.clearHist(); DB.clearProgress && DB.clearProgress(); } catch (e) { } UI.toast('已清除'); build(); }
        });
      };

      /* 下载行：点击=播放（已完成）/查看（进行中），长按菜单 */
      $$('[data-dlrow]', box).forEach(function (rowEl) {
        const r = (DB.downloads() || []).filter(function (x) { return x && String(x.id) === String(rowEl.dataset.dlrow); })[0];
        if (!r) return;
        const g = groupOf(r);
        rowEl.onclick = function (e) {
          if (e.target.closest && e.target.closest('[data-retry]')) return;
          if (g === 'run' || g === 'fail') { UI.toast(g === 'fail' ? '这条下载失败了，长按可以重试' : ('下载中 ' + (pct1(r) || 0).toFixed(1) + '%')); return; }
          const u = localUrlOf(r);
          if (!u) { UI.toast('没有可播放地址，可长按「分享 url / 导出」'); return; }
          startInline(u, r.pos || 0, r.name || '', '', r.id || '');
        };
        bindLongPress(rowEl, function () {
          const items = g === 'done'
            ? [['播放', 'play'], ['分享 url', 'share'], ['导出到其他目录', 'export'], ['删除（记录并移除本地）', 'del']]
            : [['播放', 'play'], ['取消下载', 'cancel'], ['删除（记录并移除本地）', 'del']];
          UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(r.name || '下载') + '</div><div class="rows">' +
            items.map(function (it) { return '<div class="row tap" data-a="' + it[1] + '"><div class="t"><div class="nm">' + it[0] + '</div></div></div>'; }).join('') +
            '</div></div>', {
            onOpen: function (pb) {
              const pick = function (a) { const n = pb.querySelector('[data-a="' + a + '"]'); return n ? n.onclick = function () { UI.closeSheet(); act(r, a); } : null; };
              items.forEach(function (it) { pick(it[1]); });
            }
          });
        });
      });
      $$('[data-retry]', box).forEach(function (b) {
        b.onclick = function (e) { e.stopPropagation(); UI.toast('重试：请在详情页重新点下载（当前下载通道不支持热重试）'); };
      });

      function act(row, a) {
        if (a === 'play') {
          const u = localUrlOf(row);
          if (!u) { UI.toast('没有可播放地址'); return; }
          play(u, row.pos || 0, row.name || '');
        } else if (a === 'share') {
          const u = row.url || localUrlOf(row) || row.path || '';
          if (!u) { UI.toast('没有可分享的地址'); return; }
          UI.copyText(u, '已复制 url');
        } else if (a === 'export') {
          try {
            if (row.path && window.Native && Native.shareFile) Native.shareFile(row.path);
            else UI.copyText(row.path || '', '已复制路径');
          } catch (e) { UI.toast('导出失败'); }
        } else if (a === 'cancel') {
          try {
            /* 内置下载优先用 mediaCancel(path)；系统 DM 任务才用 downloadCancel(dmId) */
            if (row && row.path && window.Native && Native.mediaCancel) {
              try { Native.mediaCancel(row.path); } catch (e) { }
              try { if (window.Native && Native.fileDelete) Native.fileDelete(row.path); } catch (e) { }
              DB.updateDownload(row.id, { status: 'cancelled' });
              UI.toast('已取消下载');
              build();
              return;
            }
            if (row && row.dmId && window.Native && Native.downloadCancel) {
              const r2 = JSON.parse(Native.downloadCancel(Number(row.dmId)) || '{}');
              UI.toast(r2 && r2.ok ? '已取消下载' : '取消失败');
            } else UI.toast('当前下载通道不支持取消');
          } catch (e) { UI.toast('取消失败'); }
          DB.updateDownload(row.id, { status: 'cancelled' }); build();
        } else if (a === 'del') {
          UI.dialog({
            title: '删除这一条？', msg: '会删除下载记录，并尝试删除本地文件。',
            okText: '删除', danger: true,
            onOk: function () {
              removeLocal(row.name, row.path);
              try { DB.removeDownload(row.id); } catch (e) { }
              UI.toast('已删除'); build();
            }
          });
        }
      }
      /* 记录当前长按的行，供 act() 使用 */
      /* 进度轮询：只改条和百分比，不重建 */
      let timer = 0;
      const kindsNow = function () { return (DB.downloads() || []).map(function (r) { return groupOf(r); }).join(','); };
      box.dataset.kinds = kindsNow();
      function tick() {
        refreshStatus();
        (DB.downloads() || []).forEach(function (r) {
          if (groupOf(r) !== 'run') return;
          const rowEl = box.querySelector('[data-dlrow="' + String(r.id).replace(/"/g, '') + '"]');
          if (!rowEl) return;
          const p = pct1(r);
          const bar = rowEl.querySelector('.pl-bar > i');
          if (bar && p != null) bar.style.width = p + '%';
          const pc = rowEl.querySelector('.pl-pct');
          if (pc && p != null) pc.textContent = p.toFixed(1) + '%';
          const sub = rowEl.querySelector('.pl-sub');
          if (sub) sub.textContent = fmtB(r.bytes) + (r.total ? ' / ' + fmtB(r.total) : '');
        });
        if (kindsNow() !== box.dataset.kinds) { stop(); build(); }
      }
      function stop() { if (timer) { clearInterval(timer); timer = 0; } }
      if (run.length) timer = setInterval(tick, 1500);
      st = st || {};
      const old = st.cleanup;
      st.cleanup = function () { stop(); try { stopInline(); } catch (e) { } try { old && old(); } catch (e) { } };
    }

    refreshStatus();
    build();
  }

  /* ---------------- 页面 ---------------- */
  App.pages['player'] = function (root, params, st) {
    params = params || {};
    const site = params.site || App.siteId || '';
    /* 播放器是全屏页面：清掉启动时的「继续上次页面」浮条，避免盖在视频上 */
    try {
      Array.prototype.forEach.call(document.querySelectorAll('body > div'), function (d) {
        if ((d.textContent || '').trim().indexOf('继续上次页面') === 0) d.remove();
      });
      localStorage.removeItem(DB.NS + 'resume');
    } catch (e) { }
    /* 没有播放目标时进入播放器专属入口页，而不是直接报“缺少播放地址” */
    if (!params.play && !params.url) { renderPlayerHome(root, params, st); return; }

    /* 上一次实例若没被路由清理（如 refresh 重渲染），先停掉，避免串音 */
    if (typeof window.__rouPlayerCleanup === 'function') {
      try { window.__rouPlayerCleanup() } catch (e) { }
    }

    const state = {
      title: params.title || '',
      pic: params.pic || '',
      episodes: params.episodes || [],
      lines: params.lines || [],
      series: params.series || '',
      play: params.play || '',
      url: params.url || '',
      id: params.id || '',
      ep: Math.max(0, parseInt(params.ep, 10) || 0),
      curLine: 0,
      intro: null,
      /* 相关推荐只认 params.related（[{title,pic,desc,url}]）；params.tags 是标签，不能当视频推荐 */
      related: Array.isArray(params.related) ? params.related.filter(function (x) { return x && x.url }) : []
    };
    let hls = null;
    let blobUrl = '';
    let subTrack = null;
    let subBlobUrl = '';
    let started = 0;
    let pendingSeek = 0;
    let brightness = 1;
    let cleaned = false;
    let saveTimer = 0;
    let ctlTimer = 0;
    let resumeTimer = 0;
    let nextTimer = 0;
    let nextShown = false;
    let osdTimer = 0;
    let longTimer = 0;
    let tapTimer = 0;
    let lastTap = 0;
    let gs = null;
    let dragging = false;
    let pendingSeekUI = false;
    let recoveries = 0;
    /* 起播代次：每次 bootstrap 自增。await 之后如果代次变了，说明用户已经换源/换集/退出，
       这个旧的续体必须直接返回——否则它会在新实例之后 new Hls 并 attach 到同一个 video，
       旧实例再也没有人 destroy，worker/loader/定时器常驻。 */
    let bootGen = 0;

    const stTop = st || (App.stacks[App.tab] && App.stacks[App.tab][App.stacks[App.tab].length - 1]);

    root.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'pl-wrap';
    wrap.innerHTML = `
      <div class="pl-top">
        <div class="pl-ico" data-back role="button" tabindex="0" aria-label="返回">‹</div>
        <div class="pl-title" id="ptitle">播放</div>
        <div class="pl-ico" data-more>⋮</div>
      </div>
      <div class="pl-main" id="plmain">
        <div class="pl-stage" id="plstage">
          <video class="pl-video" id="pv" playsinline webkit-playsinline preload="metadata"></video>
          <div class="pl-dlprog" id="pdlprog"></div>
          <div class="pl-gest" id="pgest"></div>
          <div class="pl-osd" id="posd"></div>
          <button class="pl-bigplay" id="pbigplay" aria-label="播放">▶</button>
          <div class="pl-loading on" id="ploading"><i class="spin"></i><span id="ploadtxt">解析播放源…</span></div>
          <div class="pl-err" id="perr"><b>播放失败</b><span id="perrmsg"></span><button class="btn pri" data-rebuild>重新解包</button></div>
          <button class="pl-full-fl" id="pbfullfl" aria-label="全屏">⛶</button>
          <div class="pl-bottom">
            <div class="pl-timebar">
              <span id="ptcur">0:00</span>
              <div class="pl-track" id="ptrack">
                <div class="pl-buf" id="pbuf"></div>
                <div class="pl-fill" id="pfill"></div>
                <div class="pl-mk intro" id="pmkin"></div>
                <div class="pl-mk outro" id="pmkout"></div>
                <div class="pl-knob" id="pknob"></div>
              </div>
              <span id="ptdur">0:00</span>
            </div>
            <div class="pl-btns">
              <button class="pl-btn" id="pbfull">⛶ 全屏</button>
              <button class="pl-btn" id="pbfullwide">↔ 横屏</button>
              <button class="pl-btn" id="pbpip">小窗</button>
              <button class="pl-btn" id="pbdl">下载</button>
              <button class="pl-btn" id="pbrate">倍速 1×</button>
              <button class="pl-btn" id="pbsub">字幕</button>
              <button class="pl-btn" id="pbline">选源</button>
              <button class="pl-btn" id="pbin">设片头</button>
              <button class="pl-btn" id="pbout">设片尾</button>
            </div>
          </div>
          <div class="pl-pipbar" id="ppipbar">
            <button type="button" class="pli" id="ppipplay" aria-label="播放/暂停">⏸</button>
            <button type="button" class="pli" id="ppipback" aria-label="后退10秒">−10</button>
            <input type="range" id="ppipseek" min="0" max="100" step="1" value="0" aria-label="播放进度">
            <button type="button" class="pli" id="ppipfwd" aria-label="前进10秒">+10</button>
            <button type="button" class="pli" id="ppiprate" aria-label="播放速度">1×</button>
            <input type="range" id="ppipvol" min="0" max="1" step="0.01" value="1" aria-label="音量">
          </div>
          <div class="pl-resume" id="presume"><span id="presumetxt"></span><button class="btn pri" data-resume>继续播放</button><button class="btn ghost" data-restart>从头</button></div>
          <div class="pl-next" id="pnext"><span>片尾 · 下一集 <b id="pnextn">8</b></span><button class="btn pri" data-nextgo>播放</button><button class="btn ghost" data-nextcancel>取消</button></div>
        </div>
        <div class="pl-info" id="pinfo">
          <div class="pl-info-t" id="pinfotitle">播放</div>
          <div class="pl-info-m" id="pinfometa"></div>
        </div>
        <div class="pl-acts">
          <button class="pl-act" id="pbfav">♡ 收藏</button>
          <button class="pl-act" id="pbshare">⤴ 分享</button>
          <button class="pl-act" id="pbeps">选集</button>
          <button class="pl-act" id="pbrate2">倍速 1×</button>
          <button class="pl-act" id="pbmore">⋯ 更多</button>
        </div>
        <div class="pl-sec" id="pepsec">
          <div class="sec-h"><h3>选集</h3><s id="pepcount"></s></div>
          <div class="pl-epsx" id="pepstrip"></div>
        </div>
        <div class="pl-sec" id="prelsec">
          <div class="sec-h"><h3>相关推荐</h3></div>
          <div class="grid" id="prelgrid"></div>
        </div>
        <div class="pl-safe"></div>
      </div>
    `;
    root.appendChild(wrap);

    const video = document.getElementById('pv');
    const gest = document.getElementById('pgest');
    const osdEl = document.getElementById('posd');
    const bigPlay = document.getElementById('pbigplay');
    const loadingEl = document.getElementById('ploading');
    const loadTxt = document.getElementById('ploadtxt');
    const errEl = document.getElementById('perr');
    const errMsg = document.getElementById('perrmsg');
    const titleEl = document.getElementById('ptitle');
    const trackEl = document.getElementById('ptrack');
    const bufEl = document.getElementById('pbuf');
    const fillEl = document.getElementById('pfill');
    const knobEl = document.getElementById('pknob');
    const mkIn = document.getElementById('pmkin');
    const mkOut = document.getElementById('pmkout');
    const tCur = document.getElementById('ptcur');
    const tDur = document.getElementById('ptdur');
    const rateBtn = document.getElementById('pbrate');
    const resumeEl = document.getElementById('presume');
    const resumeTxt = document.getElementById('presumetxt');
    const nextEl = document.getElementById('pnext');
    const nextN = document.getElementById('pnextn');
    /* 竖屏内容页 / 横屏控制层用到的节点 */
    const fullBtn = document.getElementById('pbfull');
    const wideBtn = document.getElementById('pbfullwide');
    const pipBtn = document.getElementById('pbpip');
    const dlProg = document.getElementById('pdlprog');
    const pipBar = document.getElementById('ppipbar');
    const pipPlay = document.getElementById('ppipplay');
    const pipSeek = document.getElementById('ppipseek');
    const pipRate = document.getElementById('ppiprate');
    const pipVol = document.getElementById('ppipvol');
    const fullFlBtn = document.getElementById('pbfullfl');
    const infoTitle = document.getElementById('pinfotitle');
    const infoMeta = document.getElementById('pinfometa');
    const actFav = document.getElementById('pbfav');
    const actShare = document.getElementById('pbshare');
    const actEps = document.getElementById('pbeps');
    const actRate = document.getElementById('pbrate2');
    const actMore = document.getElementById('pbmore');
    const epSec = document.getElementById('pepsec');
    const epStrip = document.getElementById('pepstrip');
    const epCount = document.getElementById('pepcount');
    const relSec = document.getElementById('prelsec');
    const relGrid = document.getElementById('prelgrid');

    /* 初始画面比例 */
    const initRatio = DB.cfg().play.ratio || 'fit';
    video.style.objectFit = initRatio === 'fill' ? 'fill' : (initRatio === 'crop' ? 'cover' : 'contain');

    /* ---------- 通用 UI ---------- */
    function toast(m) { UI.toast(m) }
    function setLoading(t) {
      loadTxt.textContent = t;
      loadingEl.classList.add('on');
    }
    function hideLoading() { loadingEl.classList.remove('on') }
    function showError(msg) {
      errMsg.textContent = String(msg || '未知错误');
      errEl.classList.add('on');
      hideLoading();
      Log.err('播放失败: ' + msg);
    }
    function hideError() { errEl.classList.remove('on') }
    function nativeImmersive(on) {
      try { if (window.Native && Native.immersive) Native.immersive(!!on); } catch (e) { }
    }
    function nativeImmersiveExit() {
      try { if (window.Native && Native.immersiveExit) Native.immersiveExit(); } catch (e) { }
    }
    function updatePipUI() {
      if (!pipBar) return;
      const dur = isFinite(video.duration) ? video.duration : 0;
      if (pipPlay) pipPlay.textContent = video.paused ? '▶' : '⏸';
      if (pipSeek) { pipSeek.max = Math.max(0, dur); pipSeek.value = Math.min(dur, video.currentTime || 0); }
      if (pipRate) pipRate.textContent = (video.playbackRate || 1) + '×';
      if (pipVol) pipVol.value = video.volume;
    }
    function hideBars() {
      clearTimeout(barsTimer);
      if (land || portraitFull) nativeImmersive(true);
    }
    function showBars() {
      if (!(land || portraitFull)) return;
      /* 全屏播放期间不再显示系统栏：显示导航栏会给窗口让位，WebView 视口被挤小，
         视频跟着缩一圈（就是「系统导航栏挤压播放器」）。保持沉浸式，只让控制层出现。 */
      nativeImmersive(true);
      clearTimeout(barsTimer);
    }
    function showCtl() {
      showBars();
      wrap.classList.add('ctl');
      clearTimeout(ctlTimer);
      /* 竖屏/横屏同一套：播放中 3s 后自动隐藏，点视频再显示 */
      if (!video.paused) ctlTimer = setTimeout(function () { wrap.classList.remove('ctl') }, 3000);
    }
    function hideCtl() { wrap.classList.remove('ctl'); clearTimeout(ctlTimer); hideBars(); }
    function osd(text) {
      osdEl.textContent = text;
      osdEl.classList.add('on');
      clearTimeout(osdTimer);
      osdTimer = setTimeout(function () { osdEl.classList.remove('on') }, 900);
    }
    function showBigPlay() { bigPlay.classList.add('on') }
    function hideBigPlay() { bigPlay.classList.remove('on') }

    /* ---------- 横屏全屏（只能由按钮进入/退出，不接管双击） ----------
       进入：Native.orient(1) + body.pl-land；退出：Native.orient(0) + 移除 class。
       没有 Java 桥（桌面浏览器）时静默降级，只切 class。 */
    let land = false;
    let portraitFull = false;
    let pipActive = false;
    let autoPipArmed = false;
    let hlsRecId = '';
    let barsTimer = 0;
    function nativeOrient(mode) {
      try {
        /* boot.js 提供了 App.orient（内部就是 Native.orient）；没有时直接调桥，再没有就静默降级 */
        if (typeof App.orient === 'function') { App.orient(mode); return }
        if (window.Native && typeof window.Native.orient === 'function') window.Native.orient(mode);
      } catch (e) { }
    }
    function applyOrient() {
      const full = land || portraitFull;
      document.body.classList.toggle('pl-land', land);
      document.body.classList.toggle('pl-portrait-full', portraitFull && !land);
      if (fullBtn) fullBtn.textContent = full ? '⛶ 退出全屏' : '⛶ 全屏';
      if (wideBtn) {
        wideBtn.style.display = full ? '' : 'none';
        wideBtn.textContent = land ? '↕ 竖屏' : '↔ 横屏';
      }
      nativeOrient(land ? 1 : 0);
      showCtl();
      if (full) hideBars(); else { clearTimeout(barsTimer); nativeImmersiveExit(); }
      onResize();
    }
    /* 默认全屏 = 横屏；竖屏是显式可选项；自适应按视频分辨率选择。 */
    function enterLandscape() { portraitFull = false; land = true; applyOrient() }
    function enterPortrait() { land = false; portraitFull = true; applyOrient() }
    function exitFull() { if (!land && !portraitFull) return; land = false; portraitFull = false; applyOrient() }
    /* 默认全屏 = 自适应：竖视频进竖屏，横视频进横屏；只有一个方向切换按钮。 */
    function enterPip() {
      if (!(window.Native && Native.pipAvailable && Native.pipAvailable() && Native.pipEnter)) {
        UI.toast('系统不支持悬浮小窗'); return;
      }
      /* 先置位，避免 Activity 进入 PiP 时 visibilitychange 先到，把视频暂停。 */
      pipActive = true; window.__pipActive = true;
      try {
        const r = JSON.parse(Native.pipEnter(video.videoWidth || 0, video.videoHeight || 0) || '{}');
        if (!r.ok) { pipActive = false; window.__pipActive = false; UI.toast('进入小窗失败：' + (r.err || '')); }
      } catch (e) { pipActive = false; window.__pipActive = false; UI.toast('进入小窗失败'); }
    }

    function enterAuto() {
      const v = video;
      const portraitVideo = !!(v && v.videoHeight > v.videoWidth * 1.05);
      if (portraitVideo) enterPortrait(); else enterLandscape();
    }
    function toggleFull() { if (land || portraitFull) exitFull(); else enterAuto() }
    function toggleTurn() {
      if (!land && !portraitFull) { enterAuto(); return }
      if (land) enterPortrait(); else enterLandscape();
    }

    function rateText(r) {
      return (Math.round(r * 100) / 100) + '×';
    }
    function setRate(r, quiet) {
      video.playbackRate = r;
      rateBtn.textContent = '倍速 ' + rateText(r);
      if (actRate) actRate.textContent = '倍速 ' + rateText(r);
      if (!quiet) toast('倍速 ' + rateText(r));
    }
    function cycleRate() {
      const cur = video.playbackRate || 1;
      let i = RATES.indexOf(cur);
      if (i < 0) i = 0;
      setRate(RATES[(i + 1) % RATES.length]);
    }

    function togglePlay() {
      if (video.paused) {
        const p = video.play();
        if (p && p.catch) p.catch(function () { showBigPlay() });
      } else {
        video.pause();
      }
    }
    function titleText() {
      const e = state.episodes[state.ep];
      let label = e && e.title ? e.title : '';
      if (!label && (state.episodes.length > 1 || state.ep > 0)) label = '第' + (state.ep + 1) + '集';
      /* 详情标题里可能已带「· 第N集」（og:title），避免重复拼接 */
      let base = String(state.title || '播放').replace(/\s*[·\-–—]\s*第\s*\d+\s*集\s*$/, '').trim();
      if (!base) base = '播放';
      if (label && base.indexOf(label) >= 0) return base;
      return label ? base + ' · ' + label : base;
    }

    /* ---------- 竖屏内容页：标题/元信息 · 操作行 · 选集 · 相关推荐 ---------- */
    function refreshFav() {
      if (!actFav) return;
      const link = state.detailUrl || state.url;
      const on = !!(link && DB.isFav(link));
      actFav.textContent = on ? '♥ 已收藏' : '♡ 收藏';
      actFav.classList.toggle('on', on);
    }
    function renderInfo() {
      if (!infoTitle) return;
      infoTitle.textContent = state.title || '播放';
      const bits = [];
      if (state.episodes.length > 1) {
        const e = state.episodes[state.ep];
        bits.push(e && e.title ? e.title : ('第' + (state.ep + 1) + '集'));
        bits.push('共 ' + state.episodes.length + ' 集');
      } else if (state.url) {
        bits.push('单集');
      }
      if (state.lines.length > 1) bits.push('线路 ' + (state.curLine + 1) + '/' + state.lines.length);
      infoMeta.textContent = bits.join(' · ');
      refreshFav();
    }
    function renderEpStrip() {
      if (!epSec) return;
      const eps = state.episodes || [];
      if (eps.length <= 1) { epSec.style.display = 'none'; epStrip.innerHTML = ''; return }
      epSec.style.display = '';
      epCount.textContent = '共 ' + eps.length + ' 集';
      epStrip.innerHTML = eps.map(function (e, i) {
        return '<b data-epx="' + i + '" class="' + (i === state.ep ? 'on' : '') + '">' +
          esc(e.title || ('第' + (i + 1) + '集')) + '</b>';
      }).join('');
      $$('[data-epx]', epStrip).forEach(function (b) {
        b.onclick = function () { switchEp(parseInt(b.dataset.epx, 10) || 0) };
      });
    }
    function relatedHtml(list) {
      return list.map(function (it, i) {
        const pic = it.pic ? `<img loading="lazy" src="${esc(it.pic)}" alt="" onerror="this.style.display='none'">` : '';
        const ph = pic || `<div class="phg" style="position:absolute;inset:0"></div>`;
        return `<div class="card" data-rel="${i}"><div class="ph">${ph}${it.desc ? `<em>${esc(it.desc)}</em>` : ''}</div>` +
          `<div class="tt">${esc(it.title || '未命名')}</div></div>`;
      }).join('');
    }
    function renderRelated() {
      if (!relSec) return;
      const list = (state.related || []).filter(function (x) { return x && x.url }).slice(0, 30);
      if (!list.length) { relSec.style.display = 'none'; relGrid.innerHTML = ''; return }
      relSec.style.display = '';
      relGrid.innerHTML = relatedHtml(list);
      $$('[data-rel]', relGrid).forEach(function (el) {
        el.onclick = function () {
          const i = parseInt(el.dataset.rel, 10) || 0;
          openRelated(list[i]);
        };
      });
    }
    /* 点相关推荐：换栈顶重新进播放器，由播放器自己 Engine.run(params.url) 解析播放源 */
    function openRelated(it) {
      if (!it || !it.url) return;
      saveProgress();
      const np = {
        site: site, url: it.url, id: '', title: it.title || '', series: '', play: '',
        ep: 0, episodes: [], lines: [], related: [], startPos: 0, land: land
      };
      if (stTop && stTop.cleanup) stTop.cleanup(); else cleanup();
      App.replace('player', np);
    }
    function shareLink() {
      const u = state.url || '';
      if (!u) return toast('没有可分享的地址');
      const txt = (state.title ? state.title + ' ' : '') + u;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () { toast('已复制链接') }, function () { toast('复制失败') });
      } else {
        toast('复制失败：请长按地址手动复制');
      }
    }
    function openEps() {
      const eps = state.episodes || [];
      if (!eps.length) {
        UI.sheet(`<div class="sh-h">选集</div>
          <div class="sh-empty">脚本没有提供选集，这个内容只有当前一集</div>`, {});
        return;
      }
      const linesHtml = state.lines.length > 1 ? `
        <div class="sh-h">线路 <span class="sh-d">共 ${state.lines.length} 条</span></div>
        <div class="rows">${state.lines.map(function (l, i) {
          return `<div class="row tap" data-line="${i}"><div class="t"><div class="nm">${esc(l.name || ('线路' + (i + 1)))}</div></div><div class="v">${i === state.curLine ? '当前' : '›'}</div></div>`;
        }).join('')}</div>` : '';
      UI.sheet(`<div class="sh-h">选集 <span class="sh-d">共 ${eps.length} 集</span></div>
        <div class="pl-eps">${eps.map(function (e, i) {
          return `<b data-ep="${i}" class="${i === state.ep ? 'on' : ''}">${esc(e.title || ('第' + (i + 1) + '集'))}</b>`;
        }).join('')}</div>${linesHtml}`, {
        onOpen: function (pb) {
          $$('[data-ep]', pb).forEach(function (b) {
            b.onclick = function () { UI.closeSheet(); switchEp(parseInt(b.dataset.ep, 10) || 0) };
          });
          $$('[data-line]', pb).forEach(function (b) {
            b.onclick = function () { switchLine(parseInt(b.dataset.line, 10) || 0) };
          });
        }
      });
    }

    /* ---------- 进度 / 缓冲 / 标记 ---------- */
    function updateTime() {
      const dur = isFinite(video.duration) ? video.duration : 0;
      const cur = video.currentTime || 0;
      /* 拖动中不要用真实播放位置覆盖预览时间，否则松手前数字一直在跳。 */
      if (!dragging) tCur.textContent = fmtTime(cur);
      tDur.textContent = dur > 0 ? fmtTime(dur) : '0:00';
      if (!dragging && !pendingSeekUI) {
        const pct = dur > 0 ? (cur / dur * 100) : 0;
        fillEl.style.width = pct + '%';
        knobEl.style.left = pct + '%';
      }
      updateBuffer();
    }
    function updateBuffer() {
      const dur = video.duration || 0;
      if (!dur || !video.buffered || !video.buffered.length) return;
      const end = video.buffered.end(video.buffered.length - 1);
      bufEl.style.width = clamp(end / dur * 100, 0, 100) + '%';
    }
    function previewSeek(ratio) {
      const dur = video.duration || 0;
      if (!dur) return;
      pendingSeekUI = true;
      fillEl.style.width = (ratio * 100) + '%';
      knobEl.style.left = (ratio * 100) + '%';
      tCur.textContent = fmtTime(ratio * dur);
    }

    function updateMarkers() {
      const dur = video.duration || 0;
      const it = state.intro || {};
      if (dur > 0 && it.introEnd > 0 && it.introEnd < dur) {
        mkIn.style.display = 'block';
        mkIn.style.width = (it.introEnd / dur * 100) + '%';
      } else mkIn.style.display = 'none';
      if (dur > 0 && it.outroStart > 0 && it.outroStart < dur) {
        mkOut.style.display = 'block';
        mkOut.style.left = (it.outroStart / dur * 100) + '%';
      } else mkOut.style.display = 'none';
    }

    /* ---------- 进度记忆 ---------- */
    function seriesKey() { return state.series || state.id || state.url || 'unknown' }
    function saveProgress() {
      if (!video) return;
      const dur = isFinite(video.duration) ? video.duration : 0;
      const pos = video.currentTime || 0;
      if (dur < 1 || pos < 1) return;
      DB.setProgress(site, state.id || state.url, state.ep, Math.round(pos), Math.round(dur));
    }
    function showResume(pos) {
      resumeTxt.textContent = '上次看到 ' + fmtTime(pos) + '，继续播放？';
      resumeEl.dataset.pos = String(pos);
      resumeEl.classList.add('on');
      clearTimeout(resumeTimer);
      /* 规格：3 秒提示；同时 ⋮ 里也留了「上次进度」入口，不怕错过 */
      resumeTimer = setTimeout(function () { resumeEl.classList.remove('on') }, 3000);
    }
    function hideResume() { resumeEl.classList.remove('on'); clearTimeout(resumeTimer) }

    $('[data-resume]', resumeEl).onclick = function () {
      const pos = parseFloat(resumeEl.dataset.pos) || 0;
      try { video.currentTime = pos } catch (e) { }
      hideResume();
      showCtl();
    };
    $('[data-restart]', resumeEl).onclick = function () { hideResume(); try { video.currentTime = 0 } catch (e) { } };

    /* ---------- 片头 / 片尾 ---------- */
    function loadIntro() {
      let it = DB.intro(site, seriesKey(), state.ep) || null;
      /* docs/09 §7.2 系列继承：本集没标记时，套用同系列其他集（优先靠前的集）的片头尾 */
      if (!it && state.episodes.length > 1) {
        for (let i = 0; i < state.episodes.length && !it; i++) {
          if (i === state.ep) continue;
          const s = DB.intro(site, seriesKey(), i);
          if (s && (s.introEnd > 0 || s.outroStart > 0)) it = Object.assign({}, s, { source: 'inherited' });
        }
      }
      state.intro = it;
      updateMarkers();
    }
    function markIntro() {
      if (!(video.duration > 0)) return toast('视频还没就绪');
      const t = video.currentTime;
      const cur = state.intro || {};
      DB.setIntro(site, seriesKey(), state.ep, {
        introEnd: Math.round(t * 10) / 10,
        outroStart: cur.outroStart || 0,
        dur: Math.round(video.duration),
        auto: cur.auto !== false,
        source: 'manual'
      });
      loadIntro();
      toast('已记片头 ' + Math.round(t) + 's');
    }
    function markOutro() {
      if (!(video.duration > 0)) return toast('视频还没就绪');
      const t = video.currentTime;
      const cur = state.intro || {};
      DB.setIntro(site, seriesKey(), state.ep, {
        introEnd: cur.introEnd || 0,
        outroStart: Math.round(t * 10) / 10,
        dur: Math.round(video.duration),
        auto: cur.auto !== false,
        source: 'manual'
      });
      loadIntro();
      nextShown = false;
      toast('已记片尾 ' + Math.round(t) + 's');
    }
    function hideNext() {
      nextEl.classList.remove('on');
      clearInterval(nextTimer);
    }
    function showNext() {
      nextShown = true;
      let n = 8;
      nextN.textContent = String(n);
      nextEl.classList.add('on');
      clearInterval(nextTimer);
      nextTimer = setInterval(function () {
        n--;
        if (n <= 0) {
          hideNext();
          switchEp(state.ep + 1);
          return;
        }
        nextN.textContent = String(n);
      }, 1000);
    }
    function checkOutro() {
      const it = state.intro;
      if (!it || !(it.outroStart > 0)) return;
      if (video.currentTime < it.outroStart - 5) { nextShown = false; hideNext(); return; }
      if (nextShown) return;
      if (!state.episodes || state.episodes.length <= state.ep + 1) return;
      if (DB.cfg().play.jumpOutro === false) return;
      showNext();
    }

    /* ---------- 选源 / 切集 / 比例 ---------- */
    function switchLine(i) {
      if (!state.lines[i]) return;
      const pos = video.currentTime || 0;
      UI.closeSheet();
      saveProgress();
      state.curLine = i;
      state.play = state.lines[i].url || state.play;
      destroyHls();
      hideError();
      started = 0;
      bootstrap(pos > 3 ? pos : 0);
    }
    function switchEp(i) {
      if (i < 0 || i >= state.episodes.length) { UI.toast('没有下一集了'); return }
      if (i === state.ep) return;
      hideNext();
      saveProgress();
      const e = state.episodes[i] || {};
      const np = {
        site: site,
        id: state.id,
        ep: i,
        url: e.url || state.url,
        play: e.url ? '' : state.play,
        title: state.title,
        pic: state.pic,
        series: state.series,
        episodes: state.episodes,
        lines: state.lines,
        related: state.related,
        land: land,
        startPos: 0
      };
      if (stTop && stTop.cleanup) stTop.cleanup();
      else cleanup();
      App.replace('player', np);
    }
    function setRatio(r) {
      video.style.objectFit = r === 'fill' ? 'fill' : (r === 'crop' ? 'cover' : 'contain');
      DB.setCfg({ play: { ratio: r } });
    }

    /* ---------- 浮层 ---------- */
    function openMore() {
      const epHtml = state.episodes.length ? `
        <div class="sh-h">选集 <span class="sh-d">共 ${state.episodes.length} 集</span></div>
        <div class="pl-eps">${state.episodes.map(function (e, i) {
          return `<b data-ep="${i}" class="${i === state.ep ? 'on' : ''}">${esc(e.title || ('第' + (i + 1) + '集'))}</b>`;
        }).join('')}</div>` : '';
      const linesHtml = state.lines.length ? `
        <div class="sh-h">线路</div>
        <div class="rows">${state.lines.map(function (l, i) {
          return `<div class="row tap" data-line="${i}"><div class="t"><div class="nm">${esc(l.name || ('线路' + (i + 1)))}</div></div><div class="v">${i === state.curLine ? '当前' : '›'}</div></div>`;
        }).join('')}</div>` : '';
      const curRatio = DB.cfg().play.ratio || 'fit';
      const int = state.intro || {};
      const autoIn = int.auto !== false;
      const resumeOn = DB.cfg().play.resume !== false;
      const jumpOut = DB.cfg().play.jumpOutro !== false;
      const last = DB.progress(site, state.id, state.ep);
      const html = `
        ${epHtml}
        ${linesHtml}
        <div class="sh-h">画面比例</div>
        <div class="pl-seg">${['fit', 'fill', 'crop'].map(function (r) {
          return `<b data-ratio="${r}" class="${r === curRatio ? 'on' : ''}">${RATIO_LABEL[r]}</b>`;
        }).join('')}</div>
        <div class="rows">
          ${UI.switchRow({ title: '自动跳片头', desc: '起播时直接跳到片头结束点', on: autoIn, act: 'autoIntro' })}
          ${UI.switchRow({ title: '自动跳片尾', desc: '到片尾弹「下一集」倒计时', on: jumpOut, act: 'jumpOutro' })}
          ${UI.switchRow({ title: '记忆进度', desc: '下次播放提示继续', on: resumeOn, act: 'resume' })}
          ${last && last.pos > 10 ? UI.row({ title: '上次进度', desc: fmtTime(last.pos), right: '跳转', arrow: true, act: 'seekLast' }) : ''}
          ${UI.row({ title: '重新解包', desc: '分片加载失败时重新拉索引', right: '重试', arrow: true, act: 'rebuild' })}
        </div>`;
      UI.sheet(html, {
        onOpen: function (pb) {
          $$('[data-ep]', pb).forEach(function (b) {
            b.onclick = function () { UI.closeSheet(); switchEp(parseInt(b.dataset.ep, 10) || 0) };
          });
          $$('[data-line]', pb).forEach(function (b) {
            b.onclick = function () { switchLine(parseInt(b.dataset.line, 10) || 0) };
          });
          $$('[data-ratio]', pb).forEach(function (b) {
            b.onclick = function () {
              setRatio(b.dataset.ratio);
              $$('[data-ratio]', pb).forEach(function (x) { x.classList.toggle('on', x === b) });
            };
          });
          $$('[data-sw]', pb).forEach(function (sw) {
            sw.onclick = function (ev) {
              if (ev && ev.stopPropagation) ev.stopPropagation();
              toggleSwitch(sw.dataset.sw, pb);
            };
          });
          /* 点开关行整行也能切（开关自身已 stopPropagation，不会双触发） */
          $$('.row[data-act]', pb).forEach(function (row) {
            if (!row.querySelector('.switch')) return;
            row.onclick = function () { toggleSwitch(row.dataset.act, pb) };
          });
          const seekRow = $('[data-act="seekLast"]', pb);
          if (seekRow) seekRow.onclick = function () {
            UI.closeSheet();
            if (last) { try { video.currentTime = last.pos } catch (e) { } }
            showCtl();
          };
          const rb = $('[data-act="rebuild"]', pb);
          if (rb) rb.onclick = function () { UI.closeSheet(); rebuild() };
        }
      });
    }

    function toggleSwitch(key, pb) {
      if (key === 'autoIntro') {
        const cur = state.intro || {};
        const on = cur.auto === false;
        DB.setIntro(site, seriesKey(), state.ep, Object.assign({ introEnd: 0, outroStart: 0, dur: Math.round(video.duration || 0) }, cur, { auto: on }));
        loadIntro();
        const sw = $('[data-sw="autoIntro"]', pb);
        if (sw) sw.classList.toggle('on', on);
      } else if (key === 'jumpOutro') {
        const on = DB.cfg().play.jumpOutro === false;
        DB.setCfg({ play: { jumpOutro: on } });
        const sw = $('[data-sw="jumpOutro"]', pb);
        if (sw) sw.classList.toggle('on', on);
        if (!on) hideNext();
      } else if (key === 'resume') {
        const on = DB.cfg().play.resume === false;
        DB.setCfg({ play: { resume: on } });
        const sw = $('[data-sw="resume"]', pb);
        if (sw) sw.classList.toggle('on', on);
      }
    }

    function openLines() {
      if (!state.lines || state.lines.length <= 1) {
        UI.sheet(`<div class="sh-h">选源</div>
          <div class="sh-empty">${state.lines.length ? '只有一条线路' : '脚本没有提供线路信息'}</div>
          <div class="rows">${UI.row({ title: '重新解包', desc: '当前源再拉一次索引', right: '重试', arrow: true, act: 'rebuild' })}</div>`, {
          onOpen: function (pb) {
            const rb = $('[data-act="rebuild"]', pb);
            if (rb) rb.onclick = function () { UI.closeSheet(); rebuild() };
          }
        });
        return;
      }
      UI.sheet(`<div class="sh-h">选源 <span class="sh-d">共 ${state.lines.length} 条线路</span></div>
        <div class="rows">${state.lines.map(function (l, i) {
          return `<div class="row tap" data-line="${i}"><div class="t"><div class="nm">${esc(l.name || ('线路' + (i + 1)))}</div></div><div class="v">${i === state.curLine ? '当前' : '›'}</div></div>`;
        }).join('')}</div>`, {
        onOpen: function (pb) {
          $$('[data-line]', pb).forEach(function (b) {
            b.onclick = function () { switchLine(parseInt(b.dataset.line, 10) || 0) };
          });
        }
      });
    }

    function clearSubtitle() {
      if (subTrack) {
        try { subTrack.remove() } catch (e) { }
        subTrack = null;
      }
      if (subBlobUrl) {
        try { URL.revokeObjectURL(subBlobUrl) } catch (e) { }
        subBlobUrl = '';
      }
    }

    function srtToVtt(text) {
      var t = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '');
      if (/^\s*WEBVTT\b/i.test(t)) return t;
      /* SRT: 00:00:01,000 --> 00:00:03,000 */
      t = t.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      return 'WEBVTT\n\n' + t;
    }

    function applySubtitle(text, label) {
      var vtt = srtToVtt(text);
      if (!/-->/.test(vtt)) throw new Error('字幕里没有找到时间轴（需要 VTT/SRT）');
      clearSubtitle();
      var blob = new Blob([vtt], { type: 'text/vtt' });
      subBlobUrl = URL.createObjectURL(blob);
      var tr = document.createElement('track');
      tr.kind = 'subtitles';
      tr.label = label || '外部字幕';
      tr.srclang = 'zh';
      tr.default = true;
      tr.src = subBlobUrl;
      video.appendChild(tr);
      subTrack = tr;
      try { tr.track.mode = 'showing' } catch (e) { }
      tr.addEventListener('load', function () { try { tr.track.mode = 'showing' } catch (e) { } });
      return tr;
    }

    async function loadSubtitleUrl(url, msgEl) {
      var u = absUrl(url, state.url || location.href);
      if (!/^https?:\/\//i.test(u)) throw new Error('请填写 http(s) 字幕地址');
      if (msgEl) msgEl.textContent = '读取字幕…';
      var r = await Net.request('GET', u, { site: site, headers: Net.headersFor(site) });
      var txt = r && r.txt ? r.txt : '';
      if (!String(txt).trim()) throw new Error('字幕内容为空');
      var name = (u.split('?')[0].split('/').pop() || '外部字幕');
      applySubtitle(txt, name);
      if (msgEl) msgEl.textContent = '已加载：' + name;
      return name;
    }

    function openSubs() {
      UI.sheet(`<div class="d1-pad"><div class="sh-h">字幕</div>
        <div class="sh-empty" id="subMsg">本机暂无内置字幕源；可从 URL 加载 .vtt / .srt。</div>
        <input class="input" id="subUrl" placeholder="https://…/字幕.vtt 或 .srt" spellcheck="false" autocapitalize="off" autocomplete="off">
        <div class="d1-sheet-acts">
          <button class="btn ghost" data-off>关闭字幕</button>
          <button class="btn ghost" data-c>取消</button>
          <button class="btn pri" data-ok>加载</button>
        </div></div>`, {
        onOpen: function (pb) {
          var input = $('#subUrl', pb), msg = $('#subMsg', pb);
          var ok = $('[data-ok]', pb), off = $('[data-off]', pb), cancel = $('[data-c]', pb);
          if (subTrack) msg.textContent = '当前字幕：' + (subTrack.label || '外部字幕');
          cancel.onclick = function () { UI.closeSheet() };
          off.onclick = function () {
            clearSubtitle();
            UI.closeSheet();
            UI.toast('已关闭字幕');
          };
          ok.onclick = async function () {
            var u = String(input.value || '').trim();
            if (!u) { msg.textContent = '请填写字幕 URL'; return; }
            ok.disabled = true;
            try {
              await loadSubtitleUrl(u, msg);
              UI.toast('字幕已加载');
            } catch (e) {
              msg.textContent = '加载失败：' + firstLine(e.message || e);
            } finally {
              ok.disabled = false;
            }
          };
        }
      });
    }

    /* ---------- 播放源链路 ---------- */
    function applyMeta() {
      titleEl.textContent = titleText();
      renderInfo();
      renderEpStrip();
      renderRelated();
      loadIntro();
      updateMarkers();
    }

    async function resolveMeta() {
      if (!state.play) {
        if (!state.url) throw new Error('缺少播放地址');
        if (isLocalMedia(state.url)) { state.play = state.url; return; }
        setLoading('解析播放页…');
        const r = await Engine.run(site, state.url, { intent: 'detail', timeout: 45000 });
        if (!r.ok) throw new Error('解析失败：' + firstLine(r.error));
        const d = (r.data && (r.data.detail || r.data)) || {};
        state.play = d.play || '';
        if (!state.title) state.title = d.title || '';
        if (!state.pic) state.pic = d.pic || '';
        if ((!state.episodes || !state.episodes.length) && d.episodes && d.episodes.length) state.episodes = d.episodes;
        if ((!state.lines || !state.lines.length) && d.lines && d.lines.length) state.lines = d.lines;
        if (!state.series) state.series = d.series || '';
        /* 记住解析出的真实播放地址：历史里点进来可以直接播，避免二次解析失败 */
        try {
          if (state.play) {
            DB.pushHist({ url: state.url || state.play, title: state.title || '', pic: state.pic || '',
              site: site, id: state.id || '', play: state.play, ep: state.ep || 0 });
          }
        } catch (e) { }
        if (!state.id) state.id = d.id || state.url;
        /* 详情解析若顺带给了相关推荐，补上；tags 是标签，绝不当作视频推荐 */
        if ((!state.related || !state.related.length) && Array.isArray(d.related)) {
          state.related = d.related.filter(function (x) { return x && x.url });
        }
      }
      /* docs/07：立即播放的源 = detail.play / lines[0].url */
      if (!state.play && state.lines.length) state.play = state.lines[0].url || '';
      /* 脚本偶尔给相对路径（如 /api/hls/x）：按播放页地址补成绝对地址 */
      if (state.play && !/^https?:\/\//i.test(state.play) && state.url) state.play = absUrl(state.play, state.url);
      state.id = state.id || state.url;
      if (!state.play) throw new Error('这个内容没有播放源');
    }

    async function startHls(text, base, gen) {
      const flat = await flattenPlaylist(text, base, site);
      if (gen != null && gen !== bootGen) return;   /* 解包期间已换源/退出 */
      const rw = rewriteM3u8(flat.text, flat.base);
      if (!rw.segs) throw new Error('索引里没有分片');
      const ctl = makeCtl(site, rw.text, rw.map);
      const Loader = makeLoader(ctl);
      if (typeof Hls === 'undefined' || !Hls.isSupported()) throw new Error('本机不支持 HLS 播放');
      destroyHls();
      recoveries = 0;
      hls = new Hls({
        enableWorker: true,
        pLoader: Loader,
        fLoader: Loader,
        loader: Loader,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        backBufferLength: 30,
        capLevelToPlayerSize: false,
        startPosition: -1
      });
      hls.on(Hls.Events.MEDIA_ATTACHED, function () {
        try { hls.loadSource(MANIFEST) } catch (e) { showError(firstLine(e.message)) }
      });
      hls.on(Hls.Events.MANIFEST_PARSED, function () {
        hideLoading();
        if (video.duration > 0) applyStart();
      });
      hls.on(Hls.Events.ERROR, function (evt, data) {
        if (!data) return;
        if (!data.fatal) { Log.info('hls: ' + data.details); return }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && recoveries < 1) {
          recoveries++;
          try { hls.recoverMediaError(); return } catch (e) { }
        }
        const e = data.error || {};
        showError((data.details || 'HLS_ERROR') + (e.message ? '：' + firstLine(e.message) : ''));
      });
      hls.attachMedia(video);
    }

    function startBlob(bytes, kind) {
      destroyHls();
      const mime = sniffMime(bytes);
      blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      video.src = blobUrl;
      video.load();
      hideLoading();
      const p = video.play();
      if (p && p.then) p.then(function () { hideLoading(); hideBigPlay(); }).catch(function () { showBigPlay() });
      else if (p && p.catch) p.catch(function () { showBigPlay() });
      video.addEventListener('loadeddata', function () { hideLoading(); hideBigPlay(); }, { once: true });
      if (kind === 'ts' || mime === 'video/mp2t') {
        /* 纯 TS 分片：Chromium 通常不支持直接播，失败时给明确原因（真 HLS 走 hls.js） */
        toast('该源是 TS 分片');
      }
    }

    async function startDirect(url) {
      /* 媒体域名被墙时，交给 loopback 媒体代理流式拉取；
         WebView 的 media 进程不保证走系统代理。 */
      /* 本地文件不要直接喂 URL 给 <video>：WebView 的媒体栈要求 Range(206)，
         而 shouldInterceptRequest 下的 206 不可靠（实测 body 为空 → 永远卡在「缓冲中」）。
         这里先 fetch 成 blob 再播，fetch 走 200 全量是通的（实测 2.8MB / video/mp4）。 */
      if (isLocalMedia(url) && /\.ts(?:[?#]|$)/i.test(url)) {
        /* 合并后的 .ts 是裸 MPEG-TS 流，<video> 不能直接解；包一层单分片 m3u8 交给 hls.js，
           它自己 demux TS。分片地址用 __local 路由，一次读完。 */
        try {
          setLoading('准备本地流…');
          const txt = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:3600\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-ENDLIST\n#EXTINF:3600,\n' + url + '\n';
          const mu = URL.createObjectURL(new Blob([txt], { type: 'application/vnd.apple.mpegurl' }));
          state.blobUrl = mu;
          if (typeof Hls !== 'undefined' && Hls.isSupported()) {
            destroyHls();
            hls = new Hls({ maxBufferLength: 60 });
            hls.on(Hls.Events.ERROR, function (e, data) { if (data && data.fatal) showError('本地流播放失败：' + (data.details || '')); });
            hls.loadSource(mu);
            hls.attachMedia(video);
            hideLoading();
            return;
          }
          showError('本机不支持 HLS，无法播放已合并的 .ts');
          return;
        } catch (e) { showError('本地流准备失败：' + firstLine(e && e.message)); return; }
      }
      if (isLocalMedia(url)) {
        try {
          setLoading('读取本地文件…');
          const resp = await fetch(url);
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          const blob = await resp.blob();
          try { if (state.blobUrl) URL.revokeObjectURL(state.blobUrl); } catch (e) { }
          state.blobUrl = URL.createObjectURL(blob);
          destroyHls();
          video.src = state.blobUrl;
          video.load();
          hideLoading();
          const pp = video.play();
          if (pp && pp.then) pp.then(function () { hideLoading(); hideBigPlay(); }).catch(function () { showBigPlay(); });
          video.addEventListener('loadeddata', function () { hideLoading(); hideBigPlay(); }, { once: true });
          return;
        } catch (e) {
          showError('无法读取本地文件：' + firstLine(e && e.message));
          return;
        }
      }
      const local = (Net.mediaProxy ? Net.mediaProxy(url, site) : url);
      destroyHls();
      video.src = local || url;
      video.load();
      hideLoading();
      const p = video.play();
      if (p && p.then) p.then(function () { hideLoading(); hideBigPlay(); }).catch(function () { showBigPlay() });
      else if (p && p.catch) p.catch(function () { showBigPlay() });
      video.addEventListener('loadeddata', function () { hideLoading(); hideBigPlay(); }, { once: true });
    }

    async function bootstrap(seekTo) {
      const gen = ++bootGen;
      hideError();
      pendingSeek = seekTo || 0;
      started = 0;
      try {
        setLoading('解析播放源…');
        await resolveMeta();
        if (gen !== bootGen) return;          /* 期间已换源/退出 */
        applyMeta();
        const play = state.play;
        /* 直链 mp4 直接交给 video 流式播放；不要先下载 50MB 再生成 blob。 */
        if (isLocalMedia(play) || /\.(mp4|webm|mkv|m4v|ts)(?:[?#]|$)/i.test(play)) { await startDirect(play); return; }
        let src = await playSource(play, site);
        if (gen !== bootGen) return;
        let guard = 0;
        while (src && src.kind === 'json' && guard < 2) {
          const j = parseJsonLoose(src.text) || {};
          const vu = j.videoUrl || j.url || j.play || j.src;
          if (!vu) throw new Error('播放源格式不支持');
          src = await playSource(absUrl(vu, play), site);
          if (gen !== bootGen) return;
          guard++;
        }
        if (!src) throw new Error('播放源为空');
        if (src.kind === 'm3u8') {
          setLoading('解包索引…');
          await startHls(src.text, play, gen);
          return;
        }
        if (src.kind === 'ts' || src.kind === 'bin') {
          hideLoading();
          startBlob(src.bytes || src.text, src.kind);
          return;
        }
        throw new Error('未识别的播放源类型');
      } catch (e) {
        showError(firstLine(e && e.message ? e.message : e));
      }
    }

    function rebuild() {
      saveProgress();
      destroyHls();
      try { video.removeAttribute('src'); video.load() } catch (e) { }
      hideResume();
      hideNext();
      bootstrap(0);
    }

    /* ---------- 起播位置 / 续播 / 自动跳片头 ---------- */
    function applyStart() {
      if (started) return;
      if (!(video.duration > 0)) return;
      started = 1;
      hideLoading();
      updateMarkers();
      const cfg = DB.cfg();
      let target = 0;
      if (pendingSeek > 3) {
        target = pendingSeek;
      } else if (params.startPos > 3) {
        target = params.startPos;
      } else {
        const saved = DB.progress(site, state.id, state.ep);
        if (saved && cfg.play.resume !== false && saved.pos > 10 && (!saved.dur || saved.pos < saved.dur - 10)) showResume(saved.pos);
        const it = state.intro;
        if (it && it.introEnd > 0 && it.auto !== false) {
          target = it.introEnd;
          toast('已跳过片头 ' + Math.round(it.introEnd) + 's');
        }
      }
      if (target > 0 && target < video.duration - 2) {
        try { video.currentTime = target } catch (e) { }
      }
      tryPlay();
    }
    function tryPlay() {
      const p = video.play();
      if (p && p.catch) p.catch(function () { showBigPlay() });
    }

    /* ---------- 手势：左亮度 / 右音量 / 横拖进度 / 双击暂停 / 长按倍速 ---------- */
    gest.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { clearTimeout(longTimer); gs = null; return }
      const t = e.touches[0];
      const r = gest.getBoundingClientRect();
      gs = {
        x: t.clientX, y: t.clientY, t: Date.now(), w: r.width, h: r.height,
        mode: '', moved: false, long: false, rate0: 1,
        t0: video.currentTime || 0, v0: video.volume, b0: brightness, seek: 0,
        /* 手势开始时读一次配置：DB.cfg() 每次都是整份配置的深拷贝（JSON 往返），
           放在 touchmove 里就是每秒上百次全量序列化，是滑动掉帧的主因之一。 */
        cfg: (function () { try { return DB.cfg().play || {}; } catch (e) { return {}; } })()
      };
      clearTimeout(longTimer);
      longTimer = setTimeout(function () {
        if (!gs || gs.moved || gs.mode) return;
        gs.long = true;
        gs.rate0 = video.playbackRate || 1;
        const lp = DB.cfg().play.longPress || 2;
        video.playbackRate = lp;
        osd(lp + '× 倍速');
      }, 500);
    }, { passive: false });

    gest.addEventListener('touchmove', function (e) {
      if (!gs || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - gs.x, dy = t.clientY - gs.y;
      if (!gs.moved && Math.abs(dx) + Math.abs(dy) > 8) { gs.moved = true; clearTimeout(longTimer) }
      if (gs.long) { e.preventDefault(); return }
      if (!gs.moved) return;
      const cfg = gs.cfg || {};
      if (!gs.mode) {
        if (Math.abs(dx) > Math.abs(dy) * 1.2) gs.mode = cfg.gestureSeek === false ? 'none' : 'seek';
        else if (gs.x < gs.w / 2) gs.mode = cfg.gestureLight === false ? 'none' : 'bright';
        else gs.mode = cfg.gestureVol === false ? 'none' : 'vol';
      }
      if (gs.mode === 'none') return;
      e.preventDefault();
      if (gs.mode === 'seek') {
        const dur = video.duration || 0;
        if (!dur) return;
        const span = clamp(dur * 0.25, 30, 300);
        gs.seek = clamp(gs.t0 + dx / gs.w * span, 0, dur);
        osd('→ ' + fmtTime(gs.seek) + ' / ' + fmtTime(dur));
      } else if (gs.mode === 'bright') {
        brightness = clamp(gs.b0 - dy / gs.h * 0.9, 0.15, 1.6);
        video.style.filter = 'brightness(' + brightness.toFixed(2) + ')';
        osd('亮度 ' + Math.round(brightness * 100) + '%');
      } else {
        const v = clamp(gs.v0 - dy / gs.h, 0, 1);
        video.volume = v;
        video.muted = v <= 0.001;
        osd('音量 ' + Math.round(v * 100) + '%');
      }
    }, { passive: false });

    gest.addEventListener('touchend', function () {
      clearTimeout(longTimer);
      if (!gs) return;
      const g = gs;
      gs = null;
      if (g.long) {
        video.playbackRate = g.rate0 || 1;
        return;
      }
      if (g.mode === 'seek' && g.moved) {
        try { video.currentTime = g.seek } catch (e) { }
        return;
      }
      if (!g.moved && Date.now() - g.t < 300) { onTap(); return }
    }, { passive: true });

    function onTap() {
      const t = Date.now();
      if (t - lastTap < 320) {
        clearTimeout(tapTimer);
        lastTap = 0;
        togglePlay();
        return;
      }
      lastTap = t;
      tapTimer = setTimeout(function () {
        lastTap = 0;
        if (wrap.classList.contains('ctl')) hideCtl(); else showCtl();
      }, 240);
    }

    bigPlay.onclick = function () { hideBigPlay(); tryPlay() };
    wrap.addEventListener('contextmenu', function (e) { e.preventDefault() });

    /* ---------- 进度条拖动 ---------- */
    /* 轨道矩形在手势开始时缓存一次：每次 pointermove 都 getBoundingClientRect()
       会和上一帧刚写的 width/left 形成「写样式→读布局」的强制同步布局。 */
    let dragRect = null;
    function trackRect() {
      if (!dragRect) {
        const r = trackEl.getBoundingClientRect();
        dragRect = { left: r.left, width: Math.max(1, r.width) };
      }
      return dragRect;
    }
    function ratioOf(clientX) {
      const r = dragRect || trackRect();
      return clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    }
    window.addEventListener('resize', function () { dragRect = null; }, { passive: true });
    window.addEventListener('orientationchange', function () { dragRect = null; }, { passive: true });
    trackEl.addEventListener('pointerdown', function (e) {
      if (!(video.duration > 0)) return;
      dragging = true;
      dragRect = null;              /* 每次按下重新量一次，布局改动后才准 */
      try { trackEl.setPointerCapture(e.pointerId) } catch (err) { }
      previewSeek(ratioOf(e.clientX));
      e.preventDefault();
    });
    trackEl.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      previewSeek(ratioOf(e.clientX));
    });
    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      const r = ratioOf(e.clientX);
      try { video.currentTime = r * video.duration } catch (err) { }
      pendingSeekUI = false;
      updateTime();
      showCtl();
      dragRect = null;
    }
    trackEl.addEventListener('pointerup', endDrag);
    trackEl.addEventListener('pointercancel', function () { dragging = false; pendingSeekUI = false; updateTime() });

    /* 内置下载的进度回调：按 path 找/建记录，实时写 bytes/total，播放器首页的进度条就能动 */
/* 路径等价判断：占位记录可能是『files/downloads/x.mp4』（相对），进度回调给的是绝对路径，
   直接字符串比较永远不等 → 用 basename 比对，.part 也算同一文件。 */
function sameMediaPath(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ba = String(a).split(/[\\/]/).pop();
  const bb = String(b).split(/[\\/]/).pop();
  return ba === bb || ba === bb + '.part' || ba + '.part' === bb;
}
  window.__mediaProg = function (raw) {
    try {
      const r = JSON.parse(raw || '{}');
      if (!r || !r.path) return;
      const list = DB.downloads() || [];
      let rec = null;
      for (let i = 0; i < list.length; i++) { if (list[i] && sameMediaPath(list[i].path, r.path)) { rec = list[i]; break; } }
      /* 分支：占位记录（path 还空着）按同名认领，避免每次进度都新建一条 */
      if (!rec) {
        for (let i = 0; i < list.length; i++) {
          const x = list[i];
          if (x && x.name === r.name && (x.status === 'downloading' || x.status === 'started') && !x.path) { rec = x; break; }
        }
        if (rec) { try { DB.updateDownload(rec.id, { path: r.path }); } catch (e) { } }
      }
      if (!rec) {
        rec = { id: 'f' + Date.now().toString(36), name: r.name || '视频', path: r.path, kind: 'fallback', status: 'downloading', at: Date.now(), bytes: 0, total: 0 };
        try { DB.addDownload(rec); } catch (e) { return; }
        rec = (DB.downloads() || []).filter(function (x) { return x && x.path === r.path; })[0] || rec;
      }
      const next = { status: 'downloading', bytes: +r.bytes || 0 };
      if (+r.total > 0) next.total = +r.total;
      try { DB.updateDownload(rec.id, next); } catch (e) { }
      /* 去重：同一个 path 只留一条（真机上曾出现 99 条同名「下载中」） */
      try {
        (DB.downloads() || []).forEach(function (x) {
          if (x && x.id !== rec.id && sameMediaPath(x.path, r.path)) { try { DB.removeDownload(x.id); } catch (e) { } }
        });
      } catch (e) { }
    } catch (e) { }
  };

  window.__mediaDl = function (raw) {
      try {
        const r = JSON.parse(raw || '{}');
        if (!r.ok) { UI.toast('下载失败：' + (r.error || '未知错误')); return; }
        try {
          const ex = (DB.downloads() || []).filter(function (x) { return x && r.path && sameMediaPath(x.path, r.path); })[0];
    if (ex) DB.updateDownload(ex.id, { status: 'complete', bytes: r.bytes || 0 });
    else DB.addDownload({ name: r.name || '视频', path: r.path || '', bytes: r.bytes || 0, kind: 'fallback', status: 'complete', at: Date.now() });
        } catch (e) { }
        UI.toast('下载完成：' + (r.name || '视频') + (r.bytes ? ' · ' + r.bytes + ' B' : ''));
      } catch (e) { UI.toast('下载完成'); }
    };

    window.__hlsDl = function (cb, raw) {
      try {
        const r = JSON.parse(raw || '{}');
        if (r.progress) {
          try {
            DB.updateDownload((window.__hlsRecId || hlsRecId || ('hls-' + String(state.title || 'video'))), {
              status: 'downloading', done: r.done || 0, total: r.total || 0, bytes: r.bytes || 0
            });
          } catch (e) { }
          if (dlProg) {
            dlProg.classList.add('on');
            dlProg.textContent = 'HLS 下载 ' + (r.done || 0) + '/' + (r.total || '?') + ' 片 · ' + Math.round((r.bytes || 0) / 1024) + ' KB';
          }
          return;
        }
        if (!r.ok) {
          try {
            DB.updateDownload((window.__hlsRecId || hlsRecId || ('hls-' + String(state.title || 'video'))), {
              status: 'failed', error: r.error || '未知错误', at: Date.now()
            });
          } catch (e) { }
          if (dlProg) dlProg.classList.remove('on');
          UI.toast('HLS 下载失败：' + (r.error || '未知错误'));
          return;
        }
        try {
          DB.addDownload({
            id: (window.__hlsRecId || hlsRecId || ('hls-' + String(state.title || 'video'))),
            name: r.name || 'video.ts', path: r.path || '', uri: r.uri || '',
            bytes: r.bytes || 0, kind: 'hls', status: 'complete',
            done: r.segments || 0, total: r.segments || 0, at: Date.now()
          });
        } catch (e) { }
        if (dlProg) {
          dlProg.classList.add('on');
          dlProg.textContent = '已合并：' + (r.name || 'video.ts');
          setTimeout(function () { dlProg.classList.remove('on'); }, 4000);
        }
        UI.sheet('<div class="sheet-hd">HLS 下载完成</div>' +
          '<div class="st-note">' + esc(r.name || 'video.ts') + ' · ' + (r.segments || 0) + ' 片 · ' + Math.round((r.bytes || 0) / 1024) + ' KB</div>' +
          '<div class="st-note mono" style="word-break:break-all">' + esc(r.path || '') + '</div>' +
          '<div class="btn-row"><button class="btn pri" data-hls-share>分享文件</button>' +
          '<button class="btn ghost" data-hls-close>关闭</button></div>', {
          onOpen: function (pb) {
            const sh = pb.querySelector('[data-hls-share]');
            const cl = pb.querySelector('[data-hls-close]');
            if (sh) sh.onclick = function () { try { if (r.uri && Native.shareUri) Native.shareUri(r.uri); else Native.shareFile(r.path); } catch (e) { UI.toast('分享失败'); } };
            if (cl) cl.onclick = function () { UI.closeSheet(); };
          }
        });
      } catch (e) { UI.toast('HLS 下载完成'); }
    };

    function downloadCurrent() {
      try { if (window.Native && Native.requestNotificationPermission) Native.requestNotificationPermission(); } catch (e) { }
      if (!(window.Native && typeof Native.downloadMedia === 'function')) {
        UI.toast('当前安装包不支持视频下载');
        return;
      }
      let src = String(state.play || '');
      if (!/^https?:\/\//i.test(src)) src = String(video.currentSrc || video.src || '');
      if (!/^https?:\/\//i.test(src) || /^blob:/i.test(src)) {
        UI.toast('当前是本地/分片源，暂不能直接下载');
        return;
      }
      const headers = JSON.stringify(Net.headersFor(site) || {});
      const name = String(state.title || 'video').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'video';
    /* 同名检测：已有同名「下载中」时不再发起/再插记录（真机上曾堆出 99 条同名行） */
    const dupRun = (DB.downloads() || []).filter(function (x) {
      return x && x.name === name && (x.status === 'downloading' || x.status === 'started');
    })[0];
    if (dupRun) { UI.toast('同名任务已在下载中：' + name); return; }
      if (/\.m3u8(?:[?#]|$)/i.test(src) || /\/api\/hls\//i.test(src)) {
        if (!(window.Native && typeof Native.downloadHls === 'function')) {
          UI.toast('当前安装包不支持 HLS 下载');
          return;
        }
        try {
          hlsRecId = 'hls-' + name + '-' + Date.now();
          window.__hlsRecId = hlsRecId;
          try {
            DB.addDownload({
              id: hlsRecId, name: name, path: '', bytes: 0,
              kind: 'hls', status: 'downloading', done: 0, total: 0, at: Date.now(),
          url: src, site: (site && site.id) || '', pic: (state.pic || ''), title: (state.title || ''),
          dur: (isFinite(video.duration) ? Math.round(video.duration) : 0), hdrs: headers
            });
          } catch (e) { }
          if (window.__dlKeepWant !== 1 && window.Native && typeof Native.dlKeepAlive === 'function') { try { window.__dlKeepWant = 1; Native.dlKeepAlive('1'); } catch (e) { } }
      const r = JSON.parse(Native.downloadHls(src, name, headers, 'hlsDl') || '{}');
          if (!r.ok) { UI.toast('HLS 下载失败：' + (r.error || '未知错误')); return; }
          if (dlProg) { dlProg.classList.add('on'); dlProg.textContent = 'HLS 下载中…'; }
          UI.toast('HLS 分片下载中，完成后会合并为 .ts');
        } catch (e) { UI.toast('HLS 下载失败：' + (e.message || e)); }
        return;
      }
      try {
        const name = String(state.title || 'video').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'video';
        if (window.__dlKeepWant !== 1 && window.Native && typeof Native.dlKeepAlive === 'function') { try { window.__dlKeepWant = 1; Native.dlKeepAlive('1'); } catch (e) { } }
      const r = JSON.parse(Native.downloadMedia(src, name, headers) || '{}');
        if (!r.ok) { UI.toast('下载失败：' + (r.error || '未知错误')); return; }
        try {
          DB.addDownload({
            id: r.id ? ('dm-' + r.id) : undefined, dmId: r.id || 0,
            name: r.name || name, path: r.path || '', bytes: 0,
            kind: r.fallback ? 'fallback' : 'direct', status: r.fallback ? 'downloading' : 'started', at: Date.now(),
        url: src, site: (site && site.id) || '', pic: (state.pic || ''), title: (state.title || ''),
        dur: (isFinite(video.duration) ? Math.round(video.duration) : 0), hdrs: headers
          });
        } catch (e) { }
        UI.toast(r.fallback ? '系统下载不可用，正在用 App 下载' : ('已加入系统下载：' + (r.name || name)));
      } catch (e) {
        UI.toast('下载失败：' + (e.message || e));
      }
    }

    /* ---------- 按钮 ---------- */
    /* 横屏时返回键/返回按钮先退出横屏，不直接退出播放器（硬件返回由 window.__playerBack 接管） */
    $('[data-back]', wrap).onclick = function () {
      if (land || portraitFull) { exitFull(); return }
      App.back();
    };
    $('[data-more]', wrap).onclick = function (e) { e.stopPropagation(); showCtl(); openMore() };
    rateBtn.onclick = cycleRate;
    if (fullBtn) fullBtn.onclick = toggleFull;
    if (wideBtn) wideBtn.onclick = toggleTurn;
    if (pipBtn) pipBtn.onclick = enterPip;
    const dlBtn = document.getElementById('pbdl');
    if (dlBtn) dlBtn.onclick = downloadCurrent;
    if (pipPlay) pipPlay.onclick = function () { togglePlay(); updatePipUI(); };
    const pipBack = document.getElementById('ppipback'), pipFwd = document.getElementById('ppipfwd');
    if (pipBack) pipBack.onclick = function () { try { video.currentTime = Math.max(0, video.currentTime - 10) } catch (e) { } updatePipUI(); };
    if (pipFwd) pipFwd.onclick = function () { try { video.currentTime = Math.min(video.duration || 1e9, video.currentTime + 10) } catch (e) { } updatePipUI(); };
    if (pipSeek) pipSeek.oninput = function () { try { video.currentTime = +pipSeek.value || 0 } catch (e) { } };
    if (pipVol) pipVol.oninput = function () { try { video.volume = Math.max(0, Math.min(1, +pipVol.value)) } catch (e) { } };
    if (pipRate) pipRate.onclick = function () { cycleRate(); updatePipUI(); };
    if (fullFlBtn) fullFlBtn.onclick = function (e) { if (e && e.stopPropagation) e.stopPropagation(); toggleFull() };
    if (actRate) actRate.onclick = cycleRate;
    if (actEps) actEps.onclick = openEps;
    if (actShare) actShare.onclick = shareLink;
    if (actMore) actMore.onclick = function () { showCtl(); openMore() };
    if (actFav) actFav.onclick = function () {
      /* 收藏统一用详情页地址：以前在播放器里收藏记的是当前播放/选集地址，
         从详情页收藏记的是详情地址，同一部剧会变成两条且 isFav 自相矛盾。 */
      const link = state.detailUrl || state.url;
      if (!link) return toast('没有可收藏的地址');
      const on = DB.toFav({ site: site, title: state.title || '', pic: state.pic || '', url: link });
      refreshFav();
      toast(on ? '已收藏' : '已取消收藏');
    };
    document.getElementById('pbsub').onclick = openSubs;
    document.getElementById('pbline').onclick = openLines;
    document.getElementById('pbin').onclick = markIntro;
    document.getElementById('pbout').onclick = markOutro;
    const errRebuild = $('[data-rebuild]', errEl);
    if (errRebuild) errRebuild.onclick = rebuild;
    $('[data-nextgo]', nextEl).onclick = function () { hideNext(); switchEp(state.ep + 1) };
    $('[data-nextcancel]', nextEl).onclick = function () { hideNext() };

    /* ---------- 旋转 / 尺寸变化：重算进度条宽与手势区域 ----------
       手势区域（gest）每次 touchstart 都用实时 getBoundingClientRect，天然跟随新尺寸；
       这里把拖动中的状态收尾并重画进度。hls 实例不因旋转重建。 */
    function onResize() {
      if (cleaned) return;
      if (dragging) { dragging = false; pendingSeekUI = false; }
      updateTime();
      updateBuffer();
    }
    function onViewport() { onResize(); setTimeout(onResize, 180) }
    window.addEventListener('resize', onViewport);
    window.addEventListener('orientationchange', onViewport);

    /* ---------- 后台播放 / MediaSession ---------- */
    let mediaTick = 0;
    function mediaOn() { return DB.cfg().play.bgPlay === true; }
    function mediaStop() {
      try { if (window.Native && Native.mediaSessionStop) Native.mediaSessionStop(); } catch (e) { }
    }
    function mediaSync() {
      if (!mediaOn()) { mediaStop(); return; }
      try {
        if (window.Native && Native.mediaSessionStart) {
          Native.mediaSessionStart(titleText(), state.author || '', (video.duration || 0) * 1000,
            (video.currentTime || 0) * 1000, !video.paused);
        }
      } catch (e) { }
    }
    window.__rouMediaCmd = function (cmd) {
      try {
        if (cmd === 'play') video.play();
        else if (cmd === 'pause') video.pause();
        else if (cmd === 'toggle') { if (video.paused) video.play(); else video.pause(); }
        else if (cmd === 'stop') { video.pause(); mediaStop(); }
      } catch (e) { }
    };

    /* ---------- <video> 事件 ---------- */
    video.addEventListener('loadedmetadata', applyStart);
    video.addEventListener('durationchange', function () { if (video.duration > 0) applyStart() });
    video.addEventListener('timeupdate', function () {
      updateTime();
      updateBuffer();
      checkOutro();
      updatePipUI();
      if (mediaOn() && !video.paused) {
        var now = Date.now();
        if (now - mediaTick > 5000) {
          mediaTick = now;
          try {
            if (window.Native && Native.mediaSessionUpdate) {
              Native.mediaSessionUpdate((video.currentTime || 0) * 1000, true);
            }
          } catch (e) { }
        }
      }
    });
    video.addEventListener('progress', updateBuffer);
    video.addEventListener('waiting', function () { if (!errEl.classList.contains('on')) setLoading('缓冲中…') });
    video.addEventListener('playing', function () {
      hideLoading(); hideBigPlay(); showCtl(); hideError(); updatePipUI();
      autoPipArmed = true;
      mediaSync();
      try { if (window.Native && Native.pipAuto) Native.pipAuto(true, video.videoWidth || 0, video.videoHeight || 0); } catch (e) { }
    });
    video.addEventListener('pause', function () {
      saveProgress();
      showBigPlay();
      showCtl();
      updatePipUI();
      autoPipArmed = false;
      if (mediaOn()) mediaSync();
      try { if (window.Native && Native.pipAuto) Native.pipAuto(false, 0, 0); } catch (e) { }
    });
    video.addEventListener('play', function () { hideBigPlay(); showCtl(); mediaSync() });
    video.addEventListener('ended', function () {
      saveProgress(); showBigPlay();
      autoPipArmed = false;
      mediaStop();
      try { if (window.Native && Native.pipAuto) Native.pipAuto(false, 0, 0); } catch (e) { }
    });
    video.addEventListener('error', function () {
      /* 只处理本地 Blob（TS/bin）解码失败；HLS 的错误统一走 hls 的 ERROR 事件 */
      if (cleaned) return;
      if (blobUrl) { showError('当前内核无法直接播放该封装（TS/二进制）'); return; }
      if (hls) return;
      /* 直链 mp4 之前失败是完全静默的：用户只看到黑屏，没有任何提示。 */
      const e = video.error;
      const codes = { 1: '播放被中止', 2: '网络错误', 3: '解码失败', 4: '格式不受支持或地址失效' };
      showError('无法播放：' + (codes[e && e.code] || '未知错误'));
    });

    /* 后台切换：默认不后台播放（cfg.play.bgPlay） */
    function onVis() {
      if (document.hidden) {
        saveProgress();
        if (DB.cfg().play.bgPlay !== true && !pipActive) {
          if (autoPipArmed) {
            /* 自动小窗已就绪：先不暂停，给系统 900ms 进 PiP；
               系统没进（如不支持/被系统设置关掉）再恢复普通后台暂停。 */
            setTimeout(function () {
              if (document.hidden && !pipActive) {
                autoPipArmed = false;
                try { if (window.Native && Native.pipAuto) Native.pipAuto(false, 0, 0); } catch (e) { }
                try { video.pause() } catch (e) { }
              }
            }, 900);
          } else {
            try { video.pause() } catch (e) { }
          }
        }
      }
    }
    document.addEventListener('visibilitychange', onVis);

    /* ---------- 清理 ---------- */
    function destroyHls() {
      if (!hls) return;
      try { hls.destroy() } catch (e) { }
      hls = null;
    }
    /* 全局返回钩子：横屏时 Android 返回键先退出横屏（core/boot 的 __back 会优先调用它） */
    const backHook = function () {
      if (land || portraitFull) { exitFull(); return true }
      return false;
    };
    window.__playerBack = backHook;
    window.__pipChanged = function (inPip) {
      pipActive = !!inPip; window.__pipActive = pipActive;
      document.body.classList.toggle('pl-pip', pipActive);
      if (inPip) {
        hideCtl(); updatePipUI();
        try { const p = video.play(); if (p && p.catch) p.catch(function () { }); } catch (e) { }
      } else { document.body.classList.remove('pl-pip'); showCtl(); }
    };
    window.__pipAction = function (a) {
      if (!pipActive) return;
      try { console.log('PIP_ACTION ' + a + ' paused=' + video.paused + ' t=' + (video.currentTime || 0)); } catch (e) { }
      try {
        if (a === 'playpause') {
          if (video.paused) { const p = video.play(); if (p && p.catch) p.catch(function () { }); }
          else video.pause();
        } else if (a === 'rew') {
          video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
        } else if (a === 'fwd') {
          video.currentTime = Math.min(video.duration || 0, (video.currentTime || 0) + 10);
        }
        updatePipUI();
        try { console.log('PIP_ACTION_DONE ' + a + ' paused=' + video.paused + ' t=' + (video.currentTime || 0)); } catch (e2) { }
      } catch (e) { }
    };
    window.__playerExitFullscreen = exitFull;

    function cleanup() {
      if (cleaned) return;
      bootGen++;      /* 作废所有在途的 bootstrap 续体 */
      /* 长按倍速若被手势中断（来电/切页/多指）会一直保持 2×，
         退出时强制复位，避免下次进来倍速还是错的。 */
      try { if (video.playbackRate !== 1) video.playbackRate = 1; } catch (e) { }
      try { if (video.style.filter) video.style.filter = ''; } catch (e) { }
      cleaned = true;
      try { saveProgress() } catch (e) { }
      clearInterval(saveTimer);
      clearTimeout(ctlTimer);
      clearTimeout(resumeTimer);
      clearInterval(nextTimer);
      clearTimeout(osdTimer);
      clearTimeout(longTimer);
      clearTimeout(tapTimer);
      clearTimeout(barsTimer);
      nativeImmersiveExit();
      mediaStop();
      clearSubtitle();
      destroyHls();
      try { video.pause() } catch (e) { }
      try { video.removeAttribute('src'); video.load() } catch (e) { }
      if (blobUrl) {
        try { URL.revokeObjectURL(blobUrl) } catch (e) { }
        blobUrl = '';
      }
      /* 横屏收尾：解除全屏 class 并恢复竖屏锁定，避免退出页面后还停在横屏 */
      if (land || portraitFull) { land = false; portraitFull = false; nativeOrient(0) }
      document.body.classList.remove('pl-land');
      document.body.classList.remove('pl-portrait-full');
      window.removeEventListener('resize', onViewport);
      window.removeEventListener('orientationchange', onViewport);
      document.removeEventListener('visibilitychange', onVis);
      if (window.__playerBack === backHook) window.__playerBack = null;
      if (window.__playerExitFullscreen === exitFull) window.__playerExitFullscreen = null;
      if (window.__pipChanged) window.__pipChanged = null;
      window.__pipAction = null;
      window.__pipActive = false;
      document.body.classList.remove('pl-pip');
      if (window.__rouPlayerCleanup === cleanup) window.__rouPlayerCleanup = null;
    }
    if (stTop) stTop.cleanup = cleanup;
    window.__rouPlayerCleanup = cleanup;

    /* ---------- 启动 ---------- */
    const cfgRate = DB.cfg().play.rate;
    setRate(RATES.indexOf(cfgRate) >= 0 ? cfgRate : 1, true);
    updateTime();
    renderInfo();
    renderEpStrip();
    renderRelated();
    /* 换集/换源重开播放器时保持横屏（横屏状态只来源于用户点按钮） */
    if (params.land === true) { land = true; applyOrient() }
    bootstrap(0);
    saveTimer = setInterval(saveProgress, SAVE_MS);
    showCtl();
  };
})();
