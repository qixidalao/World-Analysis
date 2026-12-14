/* data.js — 本地持久化（localStorage）。key 规范见 docs/06 §6.2、文件格式见 docs/11 §4。
   所有页面只通过 DB.* 读写，不要直接碰 localStorage。

   —— 数据层稳定性约定（C 数据审计）——
   1) 读：JSON 损坏 / 类型不符 / 结构异常一律不抛错。原始值先原样备份到
      `rouparser.bak.bad.<key>`（超大时截断并标记），再尝试从 `rouparser.bak.<key>`
      快照恢复；都失败才回退默认值，同时 console.error + toast 提示，不静默丢。
   2) 写：序列化 / 配额失败不再静默。先按「cache.* → logs」腾空间重试；仍失败则保留
      内存值、标记 dirty（下次写入或 pagehide 时重试），并节流提示。写失败路径绝不调用
      Log.*，避免「配额满 → 写日志 → 再失败」的无限递归把应用卡死。
   3) 迁移：不改名、不删除任何已有业务 key；旧值读取时做幂等规范化（类型/结构/上限），
      规范化前先备份。旧版把主页背景 data URL 塞进 cfg 的情况，在已有 bgPath 时丢弃重复数据。
   4) 清理：只删 `rouparser.cache.*` 白名单键（0.7.0 起由 js/cache/migrate 一次性迁移并清除）；清空历史 / 删除站点前留快照，删除站点另存
      最近 5 条回收站（rouparser.bak.deletedSites）。
   5) 单 key 过大（> MAX_KEY_CHARS）只告警不中断；日志 key 有 400 条 + 96 KB 双上限。 */
const DB = {
  NS: 'rouparser.',
  SCHEMA: 2,
  MAX_KEY_CHARS: 2 * 1024 * 1024,
  CACHE_MAX_COUNT: 120,
  CACHE_MAX_CHARS: 512 * 1024,
  LOG_MAX: 400,
  LOG_MSG_MAX: 2000,
  LOG_CHARS_MAX: 96 * 1024,
  PROGRESS_MAX: 800,
  INTRO_MAX: 1500,
  _cache: {},
  _dirty: {},
  _corrupt: {},
  _booted: false,
  _lastWarnAt: 0,
  _lastErr: null,
  _lastErrKey: '',
  _lastErrAt: 0,
  _pendingLogs: null,          /* 腾空间时被移除的 logs 磁盘副本（压缩后的内存日志/原始文本），写完目标键后回写 */

  /* ---------------- 存储原语 ---------------- */
  _plain(v) { return !!v && typeof v === 'object' && !Array.isArray(v) },
  _clone(v) { try { return JSON.parse(JSON.stringify(v)) } catch (e) { return v } },
  _byteLen(s) {
    try { return new Blob([String(s)]).size } catch (e) { return String(s).length }
  },
  _warn(msg, toastMsg) {
    try { console.error('[DB] ' + msg) } catch (e) { }
    const t = Date.now();
    if (t - this._lastWarnAt < 3000) return;
    this._lastWarnAt = t;
    try {
      /* core.js 里 UI 是顶层 const，不是 window.UI，必须用 typeof 探测 */
      if (toastMsg && typeof UI !== 'undefined' && UI && UI.toast && document.getElementById('toast')) UI.toast(toastMsg, 2800);
    } catch (e) { }
  },
  _errMsg() { return this._lastErr ? String(this._lastErr.message || this._lastErr) : '未知错误' },
  _lsKeys() {
    const out = [];
    try {
      if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k) out.push(k);
        }
      } else {
        for (const k of Object.keys(localStorage)) out.push(k);
      }
    } catch (e) { this._warn('枚举存储失败: ' + e.message) }
    return out;
  },
  _peek(k) {
    try {
      const raw = localStorage.getItem(this.NS + k);
      return raw == null ? null : JSON.parse(raw);
    } catch (e) { return null }
  },
  _shapeOk(v, dflt) {
    if (dflt === null || dflt === undefined) return v !== undefined;
    if (Array.isArray(dflt)) return Array.isArray(v);
    if (this._plain(dflt)) return this._plain(v);
    const t = typeof dflt;
    if (t === 'number') return typeof v === 'number' && isFinite(v);
    return typeof v === t;
  },
  _tryWrite(k, json) {
    try { localStorage.setItem(this.NS + k, json); return true }
    catch (e) { this._lastErr = e; this._lastErrKey = k; this._lastErrAt = Date.now(); return false }
  },
  _evictFor(k, json) {
    const need = json.length + 256;
    let freed = 0;
    /* 0.7.0：缓存正文已全部在 Kotlin/SQLite，localStorage 配额腾挪只剩日志副本。 */
    if (freed < need && k !== 'logs') {
      try {
        const raw = localStorage.getItem(this.NS + 'logs');
        if (raw) {
          const keep = this._logsLite() || raw;
          if (keep) this._pendingLogs = keep;
          localStorage.removeItem(this.NS + 'logs');
          freed += raw.length;
        }
      } catch (e) { }
    }
    return freed;
  },
  _logsLite() {
    const list = Array.isArray(this._cache.logs) ? this._cache.logs : null;
    if (!list || !list.length) return null;
    const out = [];
    let chars = 0;
    for (let i = list.length - 1; i >= 0 && out.length < 60; i--) {
      const r = list[i];
      if (!this._plain(r) || !isFinite(+r.t)) continue;
      const msg = String(r.msg == null ? '' : r.msg).slice(0, 500);
      if (chars + msg.length > 8 * 1024 && out.length) break;
      out.push({ t: +r.t, lv: String(r.lv || 'info').slice(0, 8), msg: msg });
      chars += msg.length + 24;
    }
    if (!out.length) return null;
    out.reverse();
    try { return JSON.stringify(out) } catch (e) { return null }
  },
  _restoreLogsDisk(k) {
    if (k === 'logs') { this._pendingLogs = null; return; }
    if (!this._pendingLogs) return;
    let json;
    if (Array.isArray(this._cache.logs)) {
      /* 回写时以当前内存日志为准（可能比腾空间时更新）；内存已清空则磁盘也保持清空 */
      json = this._logsLite() || '[]';
    } else {
      json = this._pendingLogs;
    }
    if (this._tryWrite('logs', json)) this._pendingLogs = null;
  },
  _writeRaw(k, json) {
    if (this._tryWrite(k, json)) {
      delete this._dirty[k];
      this._lastErr = null;
      this._restoreLogsDisk(k);
      return true;
    }
    const freed = this._evictFor(k, json);
    if (freed > 0 && this._tryWrite(k, json)) {
      delete this._dirty[k];
      this._lastErr = null;
      this._restoreLogsDisk(k);
      this._warn('写入 ' + k + ' 前腾出 ' + freed + ' 字符（缓存/日志）');
      return true;
    }
    this._dirty[k] = true;
    this._warn('写入失败 ' + k + '（已腾出 ' + freed + ' 字符）: ' + this._errMsg(), '存储空间不足，修改可能未保存');
    return false;
  },
  _writeBak(k, payload) {
    let raw;
    try { raw = JSON.stringify(Object.assign({ v: 1, at: now() }, payload)) } catch (e) { return false }
    if (raw.length > this.MAX_KEY_CHARS) {
      try { console.warn('[DB] 备份 ' + k + ' 过大，跳过') } catch (e) { }
      return false;
    }
    try { localStorage.setItem(this.NS + 'bak.' + k, raw); return true }
    catch (e) { try { console.warn('[DB] 备份 ' + k + ' 失败: ' + e.message) } catch (_) { } return false }
  },
  _snapshot(k, reason) {
    let v;
    if (k in this._cache) v = this._cache[k];
    else v = this._peek(k);
    if (v === null || v === undefined) return false;
    return this._writeBak(k, { kind: 'snapshot', reason: reason || '', data: v });
  },
  _quarantine(k, raw, why, mark) {
    /* 规范化成功时不记为「损坏」（那只是迁移）；解析/类型失败才标记，恢复成功后会清掉 */
    if (mark !== false) this._corrupt[k] = true;
    const s = String(raw == null ? '' : raw);
    const cap = 256 * 1024;
    const cut = s.length > cap ? s.slice(0, cap) : s;
    try {
      localStorage.setItem(this.NS + 'bak.bad.' + k, JSON.stringify({
        v: 1, at: now(), kind: 'corrupt', why: why,
        truncated: cut.length < s.length, bytes: s.length, raw: cut
      }));
    } catch (e) { try { console.warn('[DB] 损坏数据备份失败 ' + k + ': ' + e.message) } catch (_) { } }
  },
  recoverFromBackup(k, dflt) {
    const bak = this._peek('bak.' + k);
    if (!bak || bak.data === undefined) return undefined;
    if (!this._shapeOk(bak.data, dflt)) return undefined;
    return bak.data;
  },

  /* ---------------- 读取 + 惰性迁移 ---------------- */
  _get(k, dflt) {
    this._boot();
    if (k in this._cache) return this._cache[k];
    let v = dflt;
    let raw = null;
    try { raw = localStorage.getItem(this.NS + k) }
    catch (e) { this._warn('读取失败 ' + k + ': ' + e.message, '本地存储读取失败') }
    if (raw != null) {
      let parsed, why = '';
      try { parsed = JSON.parse(raw) } catch (e) { why = 'JSON 损坏' }
      if (!why && !this._shapeOk(parsed, dflt)) why = '类型不符';
      if (!why) {
        const r = this._sanitize(k, parsed);
        if (r.invalid) {
          why = '结构无效';
        } else if (r.changed) {
          this._quarantine(k, raw, '结构异常，原始值已备份后规范化', false);
          let json = null;
          try { json = JSON.stringify(r.value) } catch (e) { }
          if (json != null) this._writeRaw(k, json);
          v = r.value;
        } else {
          v = parsed;
        }
      }
      if (why) {
        this._quarantine(k, raw, why);
        const rec = this.recoverFromBackup(k, dflt);
        if (rec !== undefined) {
          const norm = this._sanitize(k, rec);
          if (!norm.invalid) {
            v = norm.value;
            if (norm.changed) this._quarantine(k, JSON.stringify(rec), '备份结构已规范化', false);
            this._cache[k] = v;
            let json = null;
            try { json = JSON.stringify(v) } catch (e) { }
            if (json != null && this._writeRaw(k, json)) delete this._corrupt[k];
            this._warn(k + ' ' + why + '，已从备份恢复', '本地数据损坏，已从备份恢复');
            return v;
          }
        }
        v = dflt;
        this._warn(k + ' ' + why + '，原值已备份到 ' + this.NS + 'bak.bad.' + k,
          '检测到本地数据损坏，已备份原值');
      }
    }
    this._cache[k] = v;
    return v;
  },
  _sanitize(k, v) {
    if (k === 'cfg') {
      if (!this._plain(v)) return { invalid: true };
      const r = this._sanitizeCfg(v);
      return { value: r.cfg, changed: r.changed };
    }
    if (Array.isArray(v)) {
      let changed = false;
      const out = [];
      for (let i = 0; i < v.length; i++) {
        let x = v[i];
        if (x === null || x === undefined) { changed = true; continue }
        if ((k === 'sites' || k === 'fav' || k === 'hist' || k === 'installed' || k === 'logs' || k === 'downloads') && !this._plain(x)) {
          changed = true; continue;
        }
        if (k === 'searchHist' && typeof x !== 'string') { changed = true; continue }
        if (k === 'sites' && this._plain(x)) {
          if (typeof x.id === 'number') { x.id = String(x.id); changed = true }
          /* 迁移：旧站点补 update 默认值；结构异常的值规范化（不丢已有 source/mode/hash） */
          const u = this.normUpdate(x.update);
          if (!this._plain(x.update) || JSON.stringify(u) !== JSON.stringify(x.update)) {
            x.update = u;
            changed = true;
          }
          if (x._prev != null) {
            const p = this.normPrev(x._prev);
            if (!p) { delete x._prev; changed = true }
            else if (JSON.stringify(p) !== JSON.stringify(x._prev)) { x._prev = p; changed = true }
          }
        }
        out.push(x);
      }
      if (k === 'searchHist') {
        const seen = {}, uniq = [];
        out.forEach(x => { if (!seen[x]) { seen[x] = 1; uniq.push(x) } });
        if (uniq.length !== out.length) changed = true;
        if (uniq.length > 20) changed = true;
        return { value: uniq.slice(0, 20), changed: changed };
      }
      if (k === 'logs') {
        const r = this._trimLogs(out);
        return { value: r.list, changed: changed || r.changed };
      }
      return { value: out, changed: changed };
    }
    if (this._plain(v) && (k === 'progress' || k === 'intro')) {
      let changed = false;
      const out = {};
      for (const key in v) {
        const item = v[key];
        if (!this._plain(item)) { changed = true; continue }
        out[key] = item;
      }
      const max = k === 'progress' ? this.PROGRESS_MAX : this.INTRO_MAX;
      if (this._trimMap(out, max)) changed = true;
      return { value: out, changed: changed };
    }
    return { value: v, changed: false };
  },
  _sanitizeCfg(c) {
    const d = this.DEFAULTS;
    let changed = false;
    const fix = (obj, def) => {
      for (const k in def) {
        const dv = def[k];
        const cur = obj[k];
        if (cur === undefined || cur === null) {
          obj[k] = (dv && typeof dv === 'object') ? this._clone(dv) : dv;
          changed = true;
          continue;
        }
        if (dv && typeof dv === 'object' && !Array.isArray(dv)) {
          if (!this._plain(cur)) { obj[k] = this._clone(dv); changed = true }
          else fix(cur, dv);
        } else if (typeof cur !== typeof dv) {
          obj[k] = dv; changed = true;
        } else if (typeof cur === 'number' && !isFinite(cur)) {
          obj[k] = dv; changed = true;
        }
      }
      return obj;
    };
    fix(c, d);
    const home = c.home;
    if (this._plain(home)) {
      /* 旧版（1.10.x 之前）把压缩后的背景 data URL 直接塞进 cfg；已有落盘路径时丢弃重复数据 */
      if (home.bgPath && home.bgData) { home.bgData = ''; changed = true }
      if (typeof home.bgData === 'string' && home.bgData.length > 600 * 1024) {
        this._warn('cfg.home.bgData 过大（' + Math.round(home.bgData.length / 1024) + 'KB），建议重新选择本地背景以落盘');
      }
    }
    return { cfg: c, changed: changed };
  },
  _trimLogs(list) {
    const out = [];
    let chars = 0, changed = false;
    for (let i = list.length - 1; i >= 0 && out.length < this.LOG_MAX; i--) {
      const r = list[i];
      if (!this._plain(r) || !isFinite(+r.t)) { changed = true; continue }
      const msg = String(r.msg == null ? '' : r.msg);
      const cut = msg.slice(0, this.LOG_MSG_MAX);
      const lv = String(r.lv || 'info').slice(0, 8);
      const site = String(r.site == null ? '' : r.site).slice(0, 80);
      if (cut !== msg || lv !== r.lv || site !== (r.site || '') || typeof r.t !== 'number') changed = true;
      chars += cut.length + site.length + 24;
      if (chars > this.LOG_CHARS_MAX && out.length) { changed = true; break }
      out.push({ t: +r.t, lv: lv, msg: cut, site: site });
    }
    if (out.length !== list.length) changed = true;
    out.reverse();
    return { list: out, changed: changed };
  },
  _trimMap(m, max) {
    const keys = Object.keys(m);
    if (keys.length <= max) return false;
    keys.sort((a, b) => ((m[a] && +m[a].at) || 0) - ((m[b] && +m[b].at) || 0));
    keys.slice(0, keys.length - max).forEach(k => { delete m[k] });
    return true;
  },

  /* ---------------- 写入 ---------------- */
  /* key → 界面数据类别：写完后通知 App.dataChanged，页面/缓存自动失效。
     只登记「界面会显示、且写入不频繁」的 key；progress/logs 这类高频键不触发重绘。 */
  _uiKinds(k) {
    if (k === 'sites' || k === 'bak.deletedSites') return ['sites'];
    if (k === 'cfg') return ['settings'];
    if (k === 'fav') return ['fav'];
    if (k === 'hist') return ['history'];
    if (k === 'downloads') return ['downloads'];
    return null;
  },
  _set(k, v) {
    this._boot();
    let json;
    try { json = JSON.stringify(v) } catch (e) {
      this._cache[k] = v;
      this._warn('序列化失败 ' + k + ': ' + e.message, '数据保存失败（内容异常）');
      return v;
    }
    if (json === undefined) { v = null; json = 'null' }
    this._cache[k] = v;
    if (json.length > this.MAX_KEY_CHARS) {
      this._warn('单 key 过大 ' + k + ' ≈ ' + Math.round(json.length / 1024) + 'KB，可能无法保存', '数据过大，可能无法保存');
    }
    if (this._writeRaw(k, json)) delete this._corrupt[k];
    /* 数据层是唯一写入口：写入后通知界面刷新（core.js 的 App.dataChanged 合并重绘）。
       启动早期 App 还没首屏时静默跳过；导入/增删改/启停/收藏/下载/设置都靠这一条自动接上。 */
    try {
      const kinds = this._uiKinds(k);
      if (kinds && window.App && window.App.dataChanged) window.App.dataChanged(kinds);
    } catch (e) { }
    return v;
  },
  flush() {
    const keys = Object.keys(this._dirty);
    let ok = true;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!(k in this._cache)) { delete this._dirty[k]; continue }
      let json;
      try { json = JSON.stringify(this._cache[k]) } catch (e) { ok = false; continue }
      if (json === undefined) { delete this._dirty[k]; continue }
      if (!this._writeRaw(k, json)) ok = false;
    }
    this._restoreLogsDisk('');
    return ok;
  },

  /* ---------------- 启动：清理过期缓存 / 标记 schema ---------------- */
  _boot() {
    if (this._booted) return;
    this._booted = true;
    try {
      if (typeof window !== 'undefined' && window.addEventListener) {
        const flush = () => { try { this.flush() } catch (e) { } };
        window.addEventListener('pagehide', flush);
        window.addEventListener('beforeunload', flush);
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('visibilitychange', () => {
            try { if (document.visibilityState === 'hidden') flush() } catch (e) { }
          });
        }
      }
    } catch (e) { }
    try { if (window.Cache) Cache.sweepLegacy(); } catch (e) { try { console.warn('[DB] 缓存清理失败: ' + e.message) } catch (_) { } }
    try { this._markSchema() } catch (e) { }
  },
  _markSchema() {
    if (this._peek('schema') === this.SCHEMA) return;
    let json = null;
    try { json = JSON.stringify(this.SCHEMA) } catch (e) { return }
    if (this._tryWrite('schema', json)) this._cache.schema = this.SCHEMA;
  },
  _pruneCache() {
    /* 0.7.0：过期清理统一由 Kotlin cachePrune 做（见 js/cache）。 */
    try { if (window.Cache && Cache.pruneExpired) Cache.pruneExpired(); } catch (e) { }
  },

  /* ---------------- 配置 ---------------- */
  DEFAULTS: {
    theme: 'dark', accent: '', motion: 'on', heroH: 200, gridCols: 2, fontScale: 100, radius: 12,
    skin: 'xuanye', skinIntroSeen: false,
    logPersist: false,
    browseCache: 30,
    editor: { indent: 2, useTabs: false, trim: true, formatOnSave: false },
    net: { mode: 'doh', proxy: '', doh: 'https://223.5.5.5/resolve', timeout: 20, retry: 1, qps: 3, conc: 4 },
    /* engine-v2：不回归优先。legacy=true（默认）时所有未显式指定 runtime 的站点
       都走 0.7.1 的 WebView 执行链；站点 runtime:'node'/'python' 仍可用。
       jobTimeoutMs 是 Node 单请求看门狗（默认 60s，设置页可改）。 */
    runtime: { legacy: true, jobTimeoutMs: 60000 },
    play: { decoder: 'auto', cache: 128, rate: 1, longPress: 2, gestureLight: true, gestureVol: true, gestureSeek: true, resume: true, bgPlay: false, ratio: 'fit' },
    home: { welcome: true, tiles: true, sites: true, cont: true, notice: true, tilesLayout: '3x2', siteLayout: 'list', stylePreset: 'aurora', welcomeText: '可编程解析客户端 · 一个脚本一个站点' },
    profile: { nick: '', avatar: '🐍', joinedAt: 0 },
    playPref: 'auto'
  },
  cfg() {
    const c = this._get('cfg', null);
    if (!c || !this._plain(c)) return this._set('cfg', this._clone(this.DEFAULTS));
    const d = this._clone(this.DEFAULTS);
    const out = this._clone(c);
    const fill = (a, b) => {
      for (const k in b) {
        if (a[k] == null) a[k] = b[k];
        else if (this._plain(b[k])) {
          if (!this._plain(a[k])) a[k] = {};
          fill(a[k], b[k]);
        }
      }
      return a;
    };
    fill(out, d);
    /* 迁移：旧默认 accent 是写死在 DEFAULTS 里的 #FF5A3C，materialize 之后
       所有用户都被"记住"成自定义橙色，于是 UI.applyTheme 会内联覆盖
       --accent，任何皮肤自己的强调色都显示不出来（青瓷皮肤按钮变橙）。
       用户不可能"主动选择"这个默认值，迁移时清掉一次即可（标记只写一次）。 */
    if (!out.accentMigrated) {
      out.accentMigrated = true;
      if (String(out.accent || '').toUpperCase() === '#FF5A3C') out.accent = '';
      try { this._set('cfg', out); } catch (e) { }
    }
    return out;
  },
  setCfg(patch) {
    if (!this._plain(patch)) return this.cfg();
    const c = this.cfg();
    const merge = (a, b) => {
      for (const k in b) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        const v = b[k];
        if (v === undefined || v === null) continue;   /* 不用 null 覆盖已有配置，避免误清空 net/play/home */
        if (this._plain(v)) {
          if (!this._plain(a[k])) a[k] = {};
          merge(a[k], v);
        } else {
          a[k] = v;
        }
      }
      return a;
    };
    this._set('cfg', merge(c, patch));
    try { UI.applyTheme() } catch (e) { }
    try { Net.config(this.netCfg()) } catch (e) { }
    return this.cfg();
  },
  netCfg() {
    const c = this.cfg();
    const n = this._plain(c.net) ? c.net : this.DEFAULTS.net;
    let proxy = String(n.proxy || '').trim();
    if (n.proxyProtocol === 'socks5' && proxy && !/^socks5?:\/\//i.test(proxy)) proxy = 'socks5://' + proxy;
    return { mode: n.mode, proxy: proxy, doh: n.doh, timeout: n.timeout, ua: c.ua || '' };
  },

  /* ---------------- 站点（脚本） ---------------- */
  /* 站点脚本热更新配置（与 App 资源热更新无关）。
     双份存储（用户口径「双份」）：
       api    脚本 SV.site.update() 最近一次写入的值（持久，直到脚本再设）
       config 站点配置/UI 显式写入的值（用户清空 = null，回到 api 值）
     生效值 = config 存在则用 config（from='config'），否则 api（from='api'），都没有就是默认。
     —— 即：脚本没设置时以站点配置为主；脚本设置过（api）时以脚本为主；UI 改过则以 UI 为准，
        清空 UI 覆盖后回落到脚本设置（qa/tmp/site-update-api.mjs 冲突矩阵）。
     其它字段：hash 本地脚本 sha256 / checkedAt 上次检查 / latest 远端版本 /
       latestHash 远端 hash / pending 有新版待确认 / etag,lastMod 条件请求缓存 /
       lastResult ok|new|current|fail|invalid + lastAt + error + failCount + nextTryAt（失败退避）。
     旧站点在 _sanitize('sites') 里补默认值（一次性迁移，写回 localStorage）。 */
  UPDATE_MODES: ['auto', 'prompt', 'off'],
  UPDATE_RESULTS: ['ok', 'new', 'current', 'fail', 'invalid'],
  defaultUpdate() {
    return {
      source: '', mode: 'prompt', from: 'config', hash: '', checkedAt: 0,
      latest: '', latestHash: '', pending: false, etag: '', lastMod: '',
      api: null, config: null,
      lastResult: '', lastAt: 0, error: '', failCount: 0, nextTryAt: 0
    };
  },
  normUpdateLayer(l) {
    if (!this._plain(l)) return null;
    const src = String(l.source == null ? '' : l.source).trim();
    const mode = String(l.mode == null ? '' : l.mode).trim().toLowerCase();
    return {
      source: /^https?:\/\//i.test(src) ? src : '',
      mode: this.UPDATE_MODES.indexOf(mode) >= 0 ? mode : 'prompt',
      at: isFinite(+l.at) ? +l.at : 0
    };
  },
  /* 生效值解析（唯一真源）：双份 → 一个生效值 + from 来源标注 */
  resolveUpdate(api, config) {
    if (config) return { source: config.source, mode: config.mode, from: 'config' };
    if (api) return { source: api.source, mode: api.mode, from: 'api' };
    return { source: '', mode: 'prompt', from: 'config' };
  },
  normUpdate(u) {
    const d = this.defaultUpdate();
    if (!this._plain(u)) return d;
    let api = this.normUpdateLayer(u.api);
    let config = this.normUpdateLayer(u.config);
    if (!api && !config) {
      /* 迁移：单层旧结构（0.8.x 早期）→ 按 from 归到对应层，已有值不丢 */
      const src = String(u.source == null ? '' : u.source).trim();
      const mode = String(u.mode == null ? '' : u.mode).trim().toLowerCase();
      const layer = {
        source: /^https?:\/\//i.test(src) ? src : '',
        mode: this.UPDATE_MODES.indexOf(mode) >= 0 ? mode : 'prompt',
        at: 0
      };
      if (String(u.from || '').toLowerCase() === 'api') api = layer;
      else if (layer.source || layer.mode !== 'prompt') config = layer;
    }
    d.api = api;
    d.config = config;
    const eff = this.resolveUpdate(api, config);
    d.source = eff.source;
    d.mode = eff.mode;
    d.from = eff.from;
    d.hash = String(u.hash == null ? '' : u.hash);
    d.checkedAt = isFinite(+u.checkedAt) ? +u.checkedAt : 0;
    d.latest = String(u.latest == null ? '' : u.latest);
    d.latestHash = String(u.latestHash == null ? '' : u.latestHash);
    d.pending = !!u.pending;
    d.etag = String(u.etag == null ? '' : u.etag);
    d.lastMod = String(u.lastMod == null ? '' : u.lastMod);
    const res = String(u.lastResult == null ? '' : u.lastResult);
    d.lastResult = this.UPDATE_RESULTS.indexOf(res) >= 0 ? res : '';
    d.lastAt = isFinite(+u.lastAt) ? +u.lastAt : 0;
    d.error = String(u.error == null ? '' : u.error).slice(0, 400);
    d.failCount = isFinite(+u.failCount) && +u.failCount > 0 ? Math.min(99, Math.floor(+u.failCount)) : 0;
    d.nextTryAt = isFinite(+u.nextTryAt) && +u.nextTryAt > 0 ? +u.nextTryAt : 0;
    return d;
  },
  /* site.update 合并（保存/导入/zip 覆盖都走这里）：
     - 带 api/config 层（SV.site / UI 写入）→ 直接按层合并；
     - 单层 patch（导入 manifest、旧调用方 {source,mode,from}）→ 按 from 写入对应层，
       未给的字段沿用当前生效值；这样「重新导入/zip 覆盖」不会丢掉脚本设置过的源。 */
  mergeUpdate(oldValue, incoming) {
    const oldU = this.normUpdate(oldValue);
    if (incoming === undefined || incoming === null) return oldU;
    if (!this._plain(incoming)) return oldU;
    const hasLayers = Object.prototype.hasOwnProperty.call(incoming, 'api')
      || Object.prototype.hasOwnProperty.call(incoming, 'config');
    if (hasLayers) return this.normUpdate(Object.assign({}, oldU, incoming));
    const cur = this.resolveUpdate(oldU.api, oldU.config);
    const src = incoming.source !== undefined ? String(incoming.source).trim() : cur.source;
    const modeRaw = incoming.mode !== undefined ? String(incoming.mode).toLowerCase() : cur.mode;
    const mode = this.UPDATE_MODES.indexOf(modeRaw) >= 0 ? modeRaw : 'prompt';
    const wantApi = String(incoming.from || '').toLowerCase() === 'api';
    const layer = { source: /^https?:\/\//i.test(src) ? src : '', mode: mode, at: 0 };
    const next = Object.assign({}, oldU);
    if (wantApi) { next.api = layer; next.config = null; } else { next.config = layer; }
    ['hash', 'checkedAt', 'latest', 'latestHash', 'pending', 'etag', 'lastMod',
      'lastResult', 'lastAt', 'error', 'failCount', 'nextTryAt'].forEach(k => {
        if (incoming[k] !== undefined) next[k] = incoming[k];
      });
    return this.normUpdate(next);
  },
  /* 回滚快照：只保留 1 版（替换前写入，见 js/site-update.js） */
  normPrev(p) {
    if (!this._plain(p)) return null;
    const files = {};
    if (this._plain(p.files)) {
      for (const k in p.files) {
        const v = p.files[k];
        if (typeof v === 'string') files[k] = v;
      }
    }
    return {
      script: String(p.script == null ? '' : p.script),
      files: files,
      entry: String(p.entry == null ? '' : p.entry),
      hash: String(p.hash == null ? '' : p.hash),
      at: isFinite(+p.at) ? +p.at : 0
    };
  },
  sites() { return this._get('sites', []) },
  site(id) { return this.sites().find(s => s && s.id === id) || null },
  _nameKey(name) {
    return String(name == null ? '' : name).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  },
  nameTaken(name, excludeId) {
    const key = this._nameKey(name);
    if (!key) return null;
    return this.sites().find(s => s && s.id !== excludeId && this._nameKey(s.name) === key) || null;
  },
  nameConflicts() {
    const map = {}, out = [];
    this.sites().forEach(s => {
      if (!s) return;
      const k = this._nameKey(s.name);
      if (!k) return;
      if (!map[k]) map[k] = [];
      map[k].push(s);
    });
    Object.keys(map).forEach(k => { if (map[k].length > 1) out.push(map[k]); });
    return out;
  },
  saveSite(s) {
    if (!s || typeof s !== 'object' || s.id == null) {
      this._warn('saveSite 参数无效（缺少 id）');
      return s;
    }
    const list = this.sites();
    if (s.name != null) {
      const dup = this.nameTaken(s.name, s.id);
      if (dup) {
        const err = new Error('站点名称已存在：' + String(dup.name || dup.id));
        err.code = 'DUPLICATE_NAME';
        err.conflict = dup;
        throw err;
      }
    }
    const i = list.findIndex(x => x && x.id === s.id);
    const old = i >= 0 ? list[i] : null;
    /* 脚本更新配置：保存/导入/zip 导入都走这里，保证每条站点记录都带 update。
       已有 update 时把调用方给的字段合并进去（只改 mode 不会丢 source/hash）。 */
    const oldUpdate = (old && this._plain(old.update)) ? old.update : null;
    if (s.update !== undefined && s.update !== null) {
      if (!this._plain(s.update)) { this._warn('saveSite: update 结构无效，已用默认值'); s.update = this.normUpdate(null); }
      else s.update = this.mergeUpdate(oldUpdate, s.update);
    } else {
      s.update = oldUpdate ? this.normUpdate(oldUpdate) : this.normUpdate(null);
    }
    if (s._prev !== undefined && s._prev !== null) {
      const p = this.normPrev(s._prev);
      if (p) s._prev = p; else delete s._prev;
    }
    s.updatedAt = now();
    if (i < 0) { s.createdAt = s.createdAt || now(); list.push(s) } else list[i] = Object.assign(list[i], s);
    this._set('sites', list);
    /* 脚本/站点地址变化不在这里全量清缓存：编辑器自动保存很频繁，
       全量扫描 localStorage 会卡 UI。缓存条目里带脚本签名，读取时自动判失效。 */
    return s;
  },
  delSite(id) {
    const sid = String(id == null ? '' : id);
    const s = this.site(sid);
    this._snapshot('sites', 'delSite:' + sid);
    if (s) this._pushTrash(s);
    this._set('sites', this.sites().filter(x => x && x.id !== sid));
    this._purgeSiteCache(sid);
    this._purgeSiteState(sid);
    /* 站点专属的 UI 状态（上次浏览分类）随站点删除一起清；它不属于缓存，
       清空缓存时不会被删。旧键 rouparser.browse.last.<id> 兼容清理。 */
    try {
      const lastKey = 'browse.last.' + sid;
      if (this._get(lastKey, null) != null) this._set(lastKey, null);
    } catch (e) { }
    try { localStorage.removeItem('sv.ui.lastList.' + sid); } catch (e) { }
  },
  _purgeSiteState(sid) {
    /* 站点删除后：进度/片头尾按 "site|..." 清理；默认/上次站点指向它时置空。
       收藏与历史保留（属于用户内容），只清站点专属缓存和播放状态。 */
    ['progress', 'intro'].forEach(key => {
      const m = this._get(key, {});
      let changed = false;
      for (const k in m) {
        if (k.indexOf(sid + '|') === 0) { delete m[k]; changed = true }
      }
      if (changed) this._set(key, m);
    });
    ['lastSite', 'defaultSite'].forEach(key => {
      if (String(this._get(key, '') || '') === sid) this._set(key, '');
    });
  },
  toggleSite(id) {
    const s = this.site(id); if (!s) return;
    const on = s.enabled !== false;
    this.saveSite({ id: id, enabled: !on });
  },
  enabledSites() { return this.sites().filter(s => s && s.enabled !== false) },
  _pushTrash(site) {
    const list = this._get('bak.deletedSites', []);
    const arr = Array.isArray(list) ? list.filter(x => this._plain(x) && this._plain(x.site)) : [];
    arr.unshift({ at: now(), site: site });
    this._set('bak.deletedSites', arr.slice(0, 5));
  },
  deletedSites() { return this._get('bak.deletedSites', []) },
  restoreSite(id) {
    const arr = this.deletedSites();
    const hit = arr.filter(x => x && x.site && x.site.id === id)[0];
    if (!hit) return false;
    const dup = this.nameTaken(hit.site && hit.site.name, id);
    if (dup) return false;
    const list = this.sites().filter(x => x && x.id !== id);
    list.push(hit.site);
    this._set('sites', list);
    this._set('bak.deletedSites', arr.filter(x => !(x && x.site && x.site.id === id)));
    return true;
  },
  _purgeSiteCache(id) {
    const sid = String(id == null ? '' : id);
    if (!sid) return 0;
    /* 缓存实现统一在 js/cache：站点正文/索引 + 旧 localStorage 页面键 + 编译模块 */
    try { if (window.Cache && Cache.clearSite) Cache.clearSite(sid); } catch (e) { }
    return 0;
  },

  /* ---------------- 收藏 / 历史 ---------------- */
  fav() { return this._get('fav', []) },
  removeFav(url) { return this.removeFavs([url]) },
  removeFavs(urls) {
    const rm = Array.isArray(urls) ? urls : [urls];
    if (!rm.length) return 0;
    const list = this.fav();
    const next = list.filter(x => !x || rm.indexOf(x.url) < 0);
    if (next.length === list.length) return 0;
    this._snapshot('fav', 'removeFavs');
    this._set('fav', next);
    return list.length - next.length;
  },
  isFav(url) { return this.fav().some(x => x && x.url === url) },
  toFav(it) {
    if (!it || typeof it !== 'object') return false;
    const list = this.fav();
    const i = list.findIndex(x => x && x.url === it.url);
    if (i >= 0) { list.splice(i, 1); this._set('fav', list); return false }
    list.unshift(Object.assign({ at: now() }, it));
    this._set('fav', list.slice(0, 500));
    return true;
  },
  hist() { return this._get('hist', []) },
  removeHist(url) { return this.removeHists([url]) },
  removeHists(urls) {
    const rm = Array.isArray(urls) ? urls : [urls];
    if (!rm.length) return 0;
    const list = this.hist();
    const next = list.filter(x => !x || rm.indexOf(x.url) < 0);
    if (next.length === list.length) return 0;
    this._snapshot('hist', 'removeHists');
    this._set('hist', next);
    return list.length - next.length;
  },
  pushHist(it) {
    if (!it || typeof it !== 'object') return;
    const list = this.hist();
    const i = list.findIndex(x => x && x.url === it.url);
    if (i >= 0) list.splice(i, 1);
    list.unshift(Object.assign({ at: now() }, it));
    this._set('hist', list.slice(0, 500));
  },
  clearHist() {
    const cur = this.hist();
    if (cur && cur.length) this._snapshot('hist', 'clearHist');
    this._set('hist', []);
  },

  /* 下载记录：最多 100 条，只存元数据，不存文件内容 */
  /* 去掉重复的下载记录：真机上出现过同一文件 99 条。
     规则：同名（basename）归为一组 → 优先保留 complete，其次 at 最新；其余删除。 */
  dedupeDownloads() {
    try {
      const list = this.downloads();
      const groups = {};
      list.forEach(function (r) {
        if (!r) return;
        const base = String(r.path || r.name || "").split(/[\\/]/).pop().replace(/\.part$/, "");
        if (!base) return;
        (groups[base] = groups[base] || []).push(r);
      });
      let removed = 0;
      const self = this;
      Object.keys(groups).forEach(function (k) {
        const g = groups[k];
        if (g.length < 2) return;
        g.sort(function (a, b) {
          const ac = a.status === "complete" ? 1 : 0, bc = b.status === "complete" ? 1 : 0;
          if (ac !== bc) return bc - ac;
          return (+b.at || 0) - (+a.at || 0);
        });
        g.slice(1).forEach(function (x) { try { self.removeDownload(x.id); removed++; } catch (e) { } });
      });
      return removed;
    } catch (e) { return 0; }
  },
  downloads() {
    const list = this._get('downloads', []);
    return Array.isArray(list) ? list : [];
  },
  addDownload(rec) {
    if (!rec || typeof rec !== 'object') return;
    const list = this.downloads();
    const item = Object.assign({ at: now() }, rec, { id: rec.id || ('d' + now() + Math.random().toString(36).slice(2, 6)) });
    const i = list.findIndex(x => x && x.id === item.id);
    if (i >= 0) list.splice(i, 1);
    list.unshift(item);
    this._set('downloads', list.slice(0, 100));
    return item;
  },
  updateDownload(id, patch) {
    if (!id || !patch || typeof patch !== 'object') return;
    const list = this.downloads();
    const i = list.findIndex(x => x && x.id === id);
    if (i < 0) return false;
    list[i] = Object.assign({}, list[i], patch);
    this._set('downloads', list);
    return true;
  },
  removeDownload(id) {
    this._set('downloads', this.downloads().filter(x => x && x.id !== id));
  },
  clearDownloads() {
    this._set('downloads', []);
  },

  /* 播放进度：key = site|contentId|ep */
  progress(site, id, ep = 0) {
    const m = this._get('progress', {});
    const v = m[[site, id, ep].join('|')];
    return (v && typeof v === 'object') ? v : null;
  },
  setProgress(site, id, ep, pos, dur) {
    const m = this._get('progress', {});
    m[[site, id, ep].join('|')] = { pos: +pos || 0, dur: +dur || 0, at: now() };
    this._trimMap(m, this.PROGRESS_MAX);
    this._set('progress', m);
  },
  lastProgress(site, id) {    const m = this._get('progress', {});
    const rows = [];
    for (const k in m) {
      const v = m[k];
      if (!v || typeof v !== 'object') continue;
      if (k.indexOf(site + '|' + id + '|') !== 0) continue;
      rows.push({ k: k, v: v });
    }
    rows.sort((a, b) => ((+b.v.at) || 0) - ((+a.v.at) || 0));
    return rows[0] ? Object.assign({ ep: +rows[0].k.split('|')[2] }, rows[0].v) : null;
  },
  /* 清空历史时可选择一并清进度：清完详情页不再提示续播、观看时长归零。
     （以前清历史只删历史表，进度还留着，用户以为"没清干净"。） */
  clearProgress() {
    this._snapshot('progress', 'clearProgress');
    this._set('progress', {});
    this._set('intro', {});
  },

  /* 片头尾：key = site|seriesId|ep */
  intro(site, series, ep) {
    const m = this._get('intro', {});
    const v = m[[site, series, ep].join('|')];
    return (v && typeof v === 'object') ? v : null;
  },
  setIntro(site, series, ep, v) {
    const m = this._get('intro', {});
    m[[site, series, ep].join('|')] = Object.assign({ at: now() }, (v && typeof v === 'object') ? v : {});
    this._trimMap(m, this.INTRO_MAX);
    this._set('intro', m);
  },

  /* ---------------- 搜索历史 / 日志 / 装包 ---------------- */
  searchHist() { return this._get('searchHist', []) },
  pushSearch(kw) {
    const s = String(kw == null ? '' : kw).slice(0, 200).trim();
    if (!s) return;
    const l = this.searchHist().filter(x => x !== s);
    l.unshift(s);
    this._set('searchHist', l.slice(0, 20));
  },
  clearSearch() { this._set('searchHist', []) },

  pushLog(rec) {
    const l = this._get('logs', []);
    const r = {
      t: (rec && isFinite(+rec.t)) ? +rec.t : now(),
      lv: String((rec && rec.lv) || 'info').slice(0, 8),
      msg: String(rec && rec.msg != null ? rec.msg : '').slice(0, this.LOG_MSG_MAX),
      site: String((rec && rec.site) || '').slice(0, 80)
    };
    l.push(r);
    this._set('logs', this._trimLogs(l).list);
  },
  logs() { return this._get('logs', []) },
  clearLogs() { this._set('logs', []) },

  installed() { return this._get('installed', []) },
  setInstalled(l) { this._set('installed', Array.isArray(l) ? l : []) },

  /* ---------------- 通用统计 ---------------- */
  /* 已知的"依赖型"包名：用于给没有 root 标记的旧记录分类（新记录直接看 installed.json 的 root/requiredBy）。 */
  KNOWN_DEPS: ['urllib3', 'idna', 'certifi', 'charset_normalizer', 'soupsieve', 'typing_extensions',
    'chaquopy_libxml2', 'chaquopy_libxslt', 'appdirs', 'packaging', 'wheel'],
  isDepName(pkg) {
    const k = String(pkg == null ? '' : pkg).toLowerCase().replace(/-/g, '_');
    return this.KNOWN_DEPS.indexOf(k) >= 0;
  },

  stats() {
    const h = this.hist();
    const pm = this._get('progress', {});
    let sec = 0;
    for (const k in pm) {
      const p = pm[k];
      if (p && isFinite(+p.pos)) sec += +p.pos;
    }
    const sites = this.sites();
    /* 应用与脚本分开统计：带 app 元数据的站点是「应用」，不再算进「脚本」，
       否则首页两个格子会重复计数（用户反馈：9/1 变成了全部 10 个脚本）。 */
    const isApp = function (s) {
      return !!(s && s.app && /^(webapp|blocks|parser|service)$/.test(String(s.app.type || '')));
    };
    const apps = sites.filter(isApp);
    const scripts = sites.filter(function (s) { return s && s.type !== 'rule' && !isApp(s); });
    return {
      videos: new Set(h.map(x => x && x.url)).size,
      hours: (sec / 3600),
      hist: h.length,
      sites: sites.length,
      apps: apps.length,
      scripts: scripts.length
    };
  },

  /* ---------------- 备份 / 恢复 ---------------- */
  exportAll() {
    return JSON.stringify({
      v: 1, schema: this.SCHEMA, at: now(), cfg: this.cfg(), sites: this.sites(), fav: this.fav(),
      hist: this.hist(), progress: this._get('progress', {}), intro: this._get('intro', {})
      /* 刻意不含 searchHist / installed / logs：导出可分享，避免把搜索词与模块记录带出去 */
    });
  },
  importAll(txt) {
    let o;
    try { o = JSON.parse(String(txt == null ? '' : txt)) }
    catch (e) { throw new Error('备份内容不是合法 JSON'); }
    if (!this._plain(o)) throw new Error('备份内容格式不正确');
    const plan = [];
    const add = (k, shape) => {
      if (o[k] === undefined) return;
      if (!this._shapeOk(o[k], shape)) throw new Error('备份字段 ' + k + ' 类型不正确');
      const s = this._sanitize(k, o[k]);
      if (s.invalid) throw new Error('备份字段 ' + k + ' 结构不正确');
      plan.push([k, s.value]);
    };
    add('cfg', {});
    add('sites', []);
    add('fav', []);
    add('hist', []);
    add('progress', {});
    add('intro', {});
    /* 先留快照再整体写入；校验失败时不会动任何数据 */
    plan.forEach(p => this._snapshot(p[0], 'import'));
    plan.forEach(p => this._set(p[0], p[1]));
    try { UI.applyTheme() } catch (e) { }
    return true;
  },
  backups() {
    const out = [];
    const pre = this.NS + 'bak.';
    const keys = this._lsKeys();
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(pre) !== 0) continue;
      let raw = '';
      try { raw = localStorage.getItem(keys[i]) || '' } catch (e) { continue }
      let meta = null;
      try {
        const p = JSON.parse(raw);
        meta = { kind: p.kind, at: p.at, reason: p.reason, why: p.why, truncated: p.truncated };
      } catch (e) { meta = null }
      out.push({ key: keys[i].slice(pre.length), bytes: raw.length, meta: meta });
    }
    return out;
  },
  restoreBackup(k) {
    const bak = this._peek('bak.' + k);
    if (!bak || bak.kind !== 'snapshot' || bak.data === undefined) return false;
    this._set(k, bak.data);
    return true;
  },
  health() {
    return {
      schema: this.SCHEMA,
      dirty: Object.keys(this._dirty),
      corrupt: Object.keys(this._corrupt),
      lastError: this._lastErr ? this._errMsg() : '',
      lastErrorKey: this._lastErrKey,
      lastErrorAt: this._lastErrAt
    };
  },

  /* ---------------- 缓存：薄封装（实现全部在 js/cache/） ----------------
     保留这两个 API 是为了不破坏脚本/MCP：DB.cacheStats() 同步形状、
     DB.clearCache(cats) 只清 img/video/page（整层清理用 Cache.clearAll）。 */
  cacheStats() {
    let s = null;
    try { s = window.Cache ? Cache.statsSync() : null; } catch (e) { s = null; }
    if (!s) return { img: 0, video: 0, page: 0, total: 0, keys: 0 };
    return {
      img: s.ls.img || 0,
      video: s.ls.video || 0,
      page: (s.ls.page || 0) + (s.store.bytes || 0),
      total: s.total || 0,
      keys: (s.ls.keys || 0) + (s.store.count || 0)
    };
  },
  clearCache(cats) {
    const want = Array.isArray(cats) && cats.length ? cats : ['img', 'video', 'page'];
    if (!window.Cache || !Cache.clear) return Promise.resolve({ n: 0, freed: 0 });
    return Cache.clear(want).then(function (r) {
      r = r || {};
      return { n: (r.db && r.db.n) || 0, freed: r.freed || 0 };
    }, function (e) {
      return { n: 0, freed: 0, error: String((e && e.message) || e) };
    });
  }
};
