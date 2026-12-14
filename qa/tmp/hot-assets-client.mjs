/* qa/tmp/hot-assets-client.mjs — 与 Java HotAssets 同规则的 Node 参考实现（供 e2e 断言）。
 *
 * 为什么要这份镜像：HotAssets 跑在 Android 上，本地没有 Gradle/真机也能端到端验证
 * 「清单→增量下载→临时目录→逐文件哈希→全量校验→rename→pending→重启切换→守卫回滚→
 * 缓存失效」整条链路。规则（错误码/文案/目录布局/判定顺序）必须与 Java 保持同步。
 *
 * 与 Java 的对应关系：
 *   目录布局 filesDir/hot/{active,prev,pending.json,boot.json,latest.json,<ver>/}
 *   _prefs.json        ≈ SharedPreferences（lastCheck、lastErrorCode、rollback 系列、cacheTag）
 *   clearCache(why,tag)≈ MainActivity 里 WebView.clearCache(true)（按 cacheTag 变化触发）
 *   bytesLeft          ≈ 磁盘剩余字节（注入 ENOSPC 场景）
 *
 * 直接运行只打印提示。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  parseManifest, verify, sha256Hex, gateOk, compareVer, isAllowedPath, normHash, fileBase
} from '../../scripts/hot-assets-lib.mjs';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 512 * 1024;
const FILE_RETRIES = 3;
const BOOT_FAIL_LIMIT = 2;

function diskError() {
  const e = new Error('ENOSPC: no space left on device');
  e.code = 'ENOSPC';
  return e;
}

export class HotAssetsClient {
  constructor(opts) {
    opts = opts || {};
    this.hotDir = opts.hotDir;
    this.builtin = opts.builtin || {};
    this.manifestUrl = opts.manifestUrl;
    this.mirrorUrl = opts.mirrorUrl || '';
    this.lastSource = '';
    this.fetchFn = opts.fetch || globalThis.fetch;
    this.shell = opts.shell == null ? 163 : opts.shell;
    this.clearCache = opts.clearCache || function () { };
    this.bytesLeft = opts.diskBytesLeft == null ? Infinity : opts.diskBytesLeft;
    this.timeoutMs = opts.timeoutMs || 8000;
    this.download = { active: false, done: 0, total: 0, bytes: 0, percent: 0, current: '' };
    fs.mkdirSync(this.hotDir, { recursive: true });
    this.prefs = this._loadPrefs();
    this.state = { busy: '' };
    this.active = this._read('active');
  }

  /* ---------------- 对外：设置页/启动生命周期 ---------------- */

  onAppStart() {
    fs.mkdirSync(this.hotDir, { recursive: true });
    this._switchPending();
    this.active = this._read('active');
    this._bootGuard();
    this.active = this._read('active');
    this._syncCacheTag('启动');
    this._prune();
    return this;
  }

  bootOk() {
    const active = this._read('active');
    this.active = active;
    if (!active) return this;
    this._writeBoot({ v: active, fails: 0, ok: true });
    return this;
  }

  async check() {
    if (this.state.busy) return this._busyResult();
    this.state.busy = 'check';
    try {
      return await this._checkCore();
    } finally {
      this.state.busy = '';
    }
  }

  async update() {
    if (this.state.busy) return this._busyResult();
    this.state.busy = 'update';
    try {
      const c = await this._checkCore();
      if (!c.ok) return c;
      if (!c.hasUpdate) {
        return { ok: true, hasUpdate: false, latest: c.latest, message: '已是最新', status: this.status() };
      }
      const m = parseManifest(this._readLarge('latest.json'));
      if (!verify(m)) return this._fail('bad_sig', '清单签名校验失败，拒绝下载');
      const d = await this._download(m);
      if (!d.ok) return d;
      const a = this.applyPending();
      if (!a.ok) return a;
      return { ...d, applied: true, pending: m.assets, notes: m.notes, status: this.status() };
    } finally {
      this.state.busy = '';
    }
  }

  applyPending() {
    try {
      const raw = this._readLarge('latest.json');
      if (!raw) return this._fail('no_manifest', '还没有可用的更新清单，请先检查更新');
      const m = parseManifest(raw);
      if (!verify(m)) return this._fail('bad_sig', '清单签名校验失败，拒绝生效');
      if (!gateOk(this.shell, m.shell.min, m.shell.max)) {
        return this._fail('shell_mismatch', '资源包与当前 App 版本不匹配（#' + m.shell.min + '–#' + m.shell.max + '），拒绝生效');
      }
      if (!this._verifyDir(this._verDir(m.assets), m)) {
        return this._fail('hash_mismatch', '本地文件校验失败，请重新下载');
      }
      this._writeJson('pending.json', { assets: m.assets, at: Date.now() });
      this.prefs.applied = m.assets;
      this._savePrefs();
      return { ok: true, pending: m.assets, status: this.status() };
    } catch (e) {
      return this._fromError(e);
    }
  }

  rollback(why) {
    const active = this._read('active');
    if (!active) return this._fail('no_active', '当前没有热更新资源可回滚');
    const prev = this._read('prev');
    let to;
    if (!prev) {
      fs.rmSync(path.join(this.hotDir, 'active'), { force: true });
      to = this._builtinVersion();
    } else {
      const m = this._installedManifest(prev);
      if (!m || !this._verifyDir(this._verDir(prev), m)) {
        return this._fail('prev_invalid', '上一版校验失败，已保留当前版本');
      }
      this._writeAtomic('active', prev);
      to = prev;
    }
    this.active = this._read('active');
    fs.rmSync(path.join(this.hotDir, 'boot.json'), { force: true });
    fs.rmSync(path.join(this.hotDir, 'pending.json'), { force: true });
    /* 回滚后 prev 作废：再点一次回滚应当回内置，而不是在同两个版本间弹跳。 */
    fs.rmSync(path.join(this.hotDir, 'prev'), { force: true });
    this.prefs.rollbackAt = Date.now();
    this.prefs.rollbackFrom = active;
    this.prefs.rollbackTo = to;
    this.prefs.rollbackWhy = why || '';
    this.prefs.applied = '';
    this.prefs.lastError = '';
    this.prefs.lastErrorCode = '';
    this._savePrefs();
    this._syncCacheTag('回滚 ' + active + ' → ' + to);
    return { ok: true, from: active, to, current: this.active, why, status: this.status() };
  }

  status() {
    const active = this._read('active');
    const builtin = this._builtinVersion();
    const pending = this._pendingVersion();
    const latestVer = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(this.prefs.latest || '') ? this.prefs.latest : '';
    const effective = active || builtin;
    const rbAt = Number(this.prefs.rollbackAt) || 0;
    const lastCheck = Number(this.prefs.lastCheck) || 0;
    let state = 'idle';
    if (this.state.busy) state = this.state.busy;
    if (this.download.active) state = 'downloading';
    if (pending) state = 'pending';
    else if (rbAt > 0 && rbAt >= lastCheck) state = 'rolledback';
    else if (this.prefs.lastError) state = 'error';
    else if (latestVer && compareVer(latestVer, effective) > 0) state = 'available';
    else if (latestVer) state = 'uptodate';
    return {
      ok: true,
      auto: this.prefs.auto !== false,
      current: active,
      builtin,
      effective,
      latest: latestVer,
      hotDir: this.hotDir,
      lastCheck,
      lastError: this.prefs.lastError || '',
      lastErrorCode: this.prefs.lastErrorCode || '',
      appliedPending: pending,
      pending,
      rollbackAvailable: !!active,
      state,
      busy: this.state.busy,
      shell: this.shell,
      download: { ...this.download },
      notice: this.prefs.notice || '',
      lastRollbackAt: rbAt,
      lastRollbackFrom: this.prefs.rollbackFrom || '',
      lastRollbackTo: this.prefs.rollbackTo || '',
      lastRollbackReason: this.prefs.rollbackWhy || '',
      cacheTag: this.prefs.cacheTag || '',
      manifestSource: this.prefs.lastSource || this.manifestUrl || ''
    };
  }

  /** WebView 拦截的等价物：只返回 active 热目录里的白名单文件。 */
  openOverride(rel) {
    if (!isAllowedPath(rel)) return null;
    const active = this._read('active');
    if (!active) return null;
    const f = path.join(this._verDir(active), rel);
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return null;
    return fs.readFileSync(f);
  }

  /* ---------------- 检查 ---------------- */

  async _checkCore() {
    const now = Date.now();
    this.prefs.lastCheck = now;
    try {
      const raw = await this._fetchManifest();
      const m = parseManifest(raw);
      if (!verify(m)) {
        this._savePrefs();
        return this._fail('bad_sig', '清单签名校验失败（HMAC），整批丢弃');
      }
      if (!gateOk(this.shell, m.shell.min, m.shell.max)) {
        this._savePrefs();
        return this._fail('shell_mismatch', '资源包要求 App 版本 #' + m.shell.min + '–#' + m.shell.max
          + '，当前 #' + this.shell + '，请先更新 App');
      }
      const cur = this._read('active');
      const effective = cur || this._builtinVersion();
      const hasUpdate = compareVer(m.assets, effective) > 0;
      this._writeLarge('latest.json', raw);
      this.prefs.latest = m.assets;
      this.prefs.lastError = '';
      this.prefs.lastErrorCode = '';
      this._savePrefs();
      return {
        ok: true, latest: m.assets, current: cur, effective, hasUpdate,
        files: Object.keys(m.files).length, notes: m.notes, checkedAt: now,
        shell: this.shell, status: this.status()
      };
    } catch (e) {
      this._savePrefs();
      return this._fromError(e);
    }
  }

  async _fetch(url, headers) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), this.timeoutMs);
      const r = await this.fetchFn(url, { headers: headers || {}, signal: ac.signal });
      const buf = Buffer.from(await r.arrayBuffer());
      clearTimeout(t);
      return { status: r.status, body: buf };
    } catch (e) {
      return null;
    }
  }

  /* ---------------- 下载 ---------------- */

  async _download(m) {
    this._currentManifest = m;
    const tmp = path.join(this.hotDir, this._safe(m.assets) + '.tmp');
    const target = this._verDir(m.assets);
    try {
      if (fs.existsSync(target) && fs.statSync(target).isDirectory() && this._verifyDir(target, m)) {
        return { ok: true, version: m.assets, unchanged: true, files: Object.keys(m.files).length, status: this.status() };
      }
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      const cur = this._read('active');
      const curDir = cur ? this._verDir(cur) : null;
      const rels = Object.keys(m.files).sort();
      this.download = { active: true, done: 0, total: rels.length, bytes: 0, percent: 0, current: '' };
      let fresh = 0, reused = 0, skipped = 0;
      for (const rel of rels) {
        const want = normHash(m.files[rel]);
        const dst = path.join(tmp, rel);
        this.download.current = rel;
        const builtin = this._builtinHash(rel);
        if (builtin && builtin === want) {
          skipped++;
          this.download.done++;
          continue;
        }
        const old = curDir ? path.join(curDir, rel) : null;
        if (old && fs.existsSync(old) && fs.statSync(old).isFile()
            && sha256Hex(fs.readFileSync(old)) === want) {
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          this._write(dst, fs.readFileSync(old));
          reused++;
          this.download.done++;
          continue;
        }
        const data = await this._fetchFileWithRetry(rel);
        if (sha256Hex(data) !== want) {
          throw this._err('hash_mismatch', '哈希不匹配: ' + rel + '（整批丢弃）');
        }
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        this._write(dst, data);
        fresh++;
        this.download.bytes += data.length;
        this.download.done++;
      }
      this.download.current = '';
      if (!this._verifyDir(tmp, m)) throw this._err('hash_mismatch', '下载后全量校验失败（整批丢弃）');
      this._write(path.join(tmp, '.manifest.json'), Buffer.from(m.raw || JSON.stringify(m), 'utf8'));
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(tmp, target);
      this.prefs.lastError = '';
      this.prefs.lastErrorCode = '';
      this.prefs.latest = m.assets;
      this._savePrefs();
      const res = {
        ok: true, version: m.assets, files: rels.length, downloaded: fresh, reused,
        builtinSkipped: skipped, bytes: this.download.bytes, notes: m.notes, status: this.status()
      };
      this.download.active = false;
      this.download.percent = 100;
      return res;
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      this.download.active = false;
      return this._fromError(e);
    }
  }

  async _fetchFileWithRetry(rel) {
    let last = this._err('network', '下载失败: ' + rel + '（网络不可用/超时）');
    for (let attempt = 1; attempt <= FILE_RETRIES; attempt++) {
      try {
        return await this._fetchFileOnce(rel);
      } catch (e) {
        last = e;
        if (e.code === 'disk_full' || e.code === 'forbidden') throw e;
        if (attempt < FILE_RETRIES) await new Promise((r) => setTimeout(r, 20 * attempt));
      }
    }
    throw this._err(last.code, last.message + '（已重试 ' + FILE_RETRIES + ' 次）');
  }

  /**
   * 主源失败才回退镜像；两个都失败按 manifest_http 报错，并把两个 URL 与原因都写进 lastError
   * （与 Java HotAssets.fetchManifest 同规则）。
   */
  async _fetchManifest() {
    const urls = [];
    if (this.manifestUrl) urls.push(this.manifestUrl);
    if (this.mirrorUrl) urls.push(this.mirrorUrl);
    const errs = [];
    let first = null;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      const label = urls.length === 1 ? '清单' : (i === 0 ? '主源' : '镜像');
      const r = await this._fetchManifestFrom(url);
      if (r.ok) {
        this.lastSource = url;
        this.prefs.lastSource = url;
        this._savePrefs();
        return r.raw;
      }
      if (!first) first = r;
      errs.push(label + ' ' + url + '（' + r.reason + '）');
    }
    /* 单源（本机 override）保留具体错误码；主源+镜像都失败按 manifest_http 汇总。 */
    if (urls.length === 1 && first) throw this._err(first.code, first.reason);
    throw this._err('manifest_http', '清单下载失败：' + errs.join('；'));
  }

  async _fetchManifestFrom(url) {
    const res = await this._fetch(url);
    if (!res) return { ok: false, code: 'network', reason: '网络不可用或超时' };
    if (res.status === 404 || res.status === 410) return { ok: false, code: 'manifest_404', reason: 'HTTP ' + res.status + '（没有清单）' };
    if (res.status < 200 || res.status >= 300) return { ok: false, code: 'manifest_http', reason: 'HTTP ' + res.status };
    if (!res.body || res.body.length === 0) return { ok: false, code: 'manifest_empty', reason: '响应为空' };
    if (res.body.length > MAX_MANIFEST_BYTES) return { ok: false, code: 'manifest_too_large', reason: '清单超过 512KB' };
    return { ok: true, raw: res.body.toString('utf8').trim() };
  }

  async _fetchFileOnce(rel) {
    const base = this._fileBase();
    const url = base + encodeURI(rel);
    const res = await this._fetch(url);
    if (!res) throw this._err('network', '下载失败: ' + rel + '（网络不可用/超时）');
    if (res.status === 404 || res.status === 410) throw this._err('file_404', '资源不存在（HTTP ' + res.status + '）: ' + rel);
    if (res.status < 200 || res.status >= 300) throw this._err('file_http', '下载失败（HTTP ' + res.status + '）: ' + rel);
    if (!res.body || res.body.length === 0) throw this._err('file_empty', '空响应: ' + rel);
    if (res.body.length > MAX_FILE_BYTES) throw this._err('file_too_large', '文件超过 8MB: ' + rel);
    return res.body;
  }

  /** 文件根地址：清单 base 优先，否则最近成功清单的目录（main/mirror 各自解析）。 */
  _fileBase(m) {
    const mm = m || this._currentManifest;
    return fileBase(mm, this.lastSource || this.manifestUrl);
  }

  /* ---------------- 启动切换 / 守卫 / 清理 ---------------- */

  _switchPending() {
    const pf = path.join(this.hotDir, 'pending.json');
    if (!fs.existsSync(pf)) return;
    const ver = this._pendingVersion();
    let ok = false;
    if (ver) {
      const m = this._installedManifest(ver);
      ok = !!m && gateOk(this.shell, m.shell.min, m.shell.max) && this._verifyDir(this._verDir(ver), m);
    }
    if (ok) {
      const prev = this._read('active');
      this._writeAtomic('prev', prev);
      this._writeAtomic('active', ver);
      this._writeBoot({ v: ver, fails: 0, ok: false });
      this.prefs.applied = '';
      this.prefs.lastError = '';
      this.prefs.lastErrorCode = '';
      this._savePrefs();
      this._syncCacheTag('切换');
    } else {
      this.prefs.lastError = '待生效资源包校验失败，已忽略';
      this.prefs.lastErrorCode = 'pending_invalid';
      this._savePrefs();
    }
    fs.rmSync(pf, { force: true });
  }

  _bootGuard() {
    const active = this._read('active');
    if (!active) return;
    const b = this._readJson('boot.json') || {};
    const fails = b.version === active ? Number(b.fails) || 0 : 0;
    if (fails >= BOOT_FAIL_LIMIT) {
      const r = this.rollback('连续 3 次启动未完成，启动守卫自动回滚');
      const to = r.to || '内置';
      this.prefs.notice = 'App 资源库 v' + active + ' 连续 3 次启动未完成，已自动回滚到 ' + to;
      this._savePrefs();
      return;
    }
    this._writeBoot({ v: active, fails: fails + 1, ok: false });
  }

  _prune() {
    let list;
    try {
      list = fs.readdirSync(this.hotDir);
    } catch (e) {
      return;
    }
    const keep = new Set([
      this._safe(this._read('active')), this._safe(this._read('prev')),
      this._safe(this.prefs.latest || '')
    ]);
    for (const name of list) {
      const full = path.join(this.hotDir, name);
      const st = fs.statSync(full);
      if (!st.isDirectory()) {
        if (name.includes('.tmp')) fs.rmSync(full, { force: true });
        continue;
      }
      if (name.includes('.tmp')) {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
      if (keep.has(name)) continue;
      fs.rmSync(full, { recursive: true, force: true });
    }
  }

  _syncCacheTag(why) {
    const active = this._read('active');
    const tag = 'hot-' + (active ? this._safe(active) : this._safe(this._builtinVersion()));
    const old = this.prefs.cacheTag || '';
    if (tag !== old) {
      this.prefs.cacheTag = tag;
      this._savePrefs();
      this.clearCache(why || '', tag);
    }
    return tag;
  }

  /* ---------------- 文件 / 校验 ---------------- */

  _builtinVersion() {
    return (this.builtin && this.builtin.version) || 'builtin';
  }

  _builtinHash(rel) {
    if (!isAllowedPath(rel)) return null;
    const content = this.builtin[rel];
    return content == null ? null : sha256Hex(Buffer.isBuffer(content) ? content : Buffer.from(String(content)));
  }

  _verifyDir(dir, m) {
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
    for (const rel of Object.keys(m.files)) {
      const want = normHash(m.files[rel]);
      const f = path.join(dir, rel);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) {
        if (sha256Hex(fs.readFileSync(f)) !== want) return false;
      } else if (this._builtinHash(rel) !== want) {
        return false;
      }
    }
    return true;
  }

  _installedManifest(ver) {
    const f = path.join(this._verDir(ver), '.manifest.json');
    if (!fs.existsSync(f)) return null;
    try {
      const m = parseManifest(fs.readFileSync(f, 'utf8'));
      return m.assets === ver && verify(m) ? m : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------------- 小工具 ---------------- */

  _safe(ver) {
    const s = String(ver == null ? '' : ver).trim();
    const out = s.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
    return out || 'unknown';
  }

  _verDir(ver) {
    return path.join(this.hotDir, this._safe(ver));
  }

  _read(name) {
    const f = path.join(this.hotDir, name);
    if (!fs.existsSync(f)) return '';
    try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { return ''; }
  }

  _readLarge(name) {
    const f = path.join(this.hotDir, name);
    if (!fs.existsSync(f)) return '';
    try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { return ''; }
  }

  _readJson(name) {
    const raw = this._readLarge(name);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  _writeJson(name, obj) {
    this._writeAtomic(name, JSON.stringify(obj));
  }

  _writeBoot(b) {
    this._writeJson('boot.json', { ...b, version: b.v, at: Date.now() });
  }

  _writeAtomic(name, data) {
    const dst = path.join(this.hotDir, name);
    const tmp = dst + '.tmp.' + Date.now() + '.' + Math.random().toString(36).slice(2);
    this._write(tmp, data);
    try {
      fs.renameSync(tmp, dst);
    } catch (e) {
      fs.rmSync(dst, { force: true });
      fs.renameSync(tmp, dst);
    }
  }

  /** 所有写入都过这里：便于注入「磁盘满」。 */
  _write(file, data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    if (buf.length > this.bytesLeft) throw diskError();
    this.bytesLeft -= buf.length;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
  }

  _writeLarge(name, text) {
    const dst = path.join(this.hotDir, name);
    const tmp = dst + '.tmp.' + Date.now() + '.' + Math.random().toString(36).slice(2);
    this._write(tmp, text);
    try {
      fs.renameSync(tmp, dst);
    } catch (e) {
      fs.rmSync(dst, { force: true });
      fs.renameSync(tmp, dst);
    }
  }

  _pendingVersion() {
    const o = this._readJson('pending.json');
    return o && o.assets ? String(o.assets) : '';
  }

  _loadPrefs() {
    const f = path.join(this.hotDir, '_prefs.json');
    try {
      if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')) || {};
    } catch (e) { }
    return { auto: true, latest: '' };
  }

  _savePrefs() {
    try {
      fs.writeFileSync(path.join(this.hotDir, '_prefs.json'), JSON.stringify(this.prefs));
    } catch (e) { }
  }

  _busyResult() {
    return {
      ok: true, started: false, busy: this.state.busy,
      message: '已有检查/下载任务进行中，已复用该任务', status: this.status()
    };
  }

  _err(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  _fromError(e) {
    let code = e && e.code;
    let msg = String((e && e.message) || e || '未知错误');
    if (code === 'ENOSPC' || /enospc|no space left/i.test(msg)) {
      code = 'disk_full';
      msg = '存储空间不足，已放弃本次更新（临时文件已清理）';
    }
    if (!code || /^E[A-Z]+$/.test(code)) code = code === 'ENOSPC' ? 'disk_full' : 'io';
    this.prefs.lastError = msg;
    this.prefs.lastErrorCode = code;
    this._savePrefs();
    return { ok: false, error: msg, code, status: this.status() };
  }

  _fail(code, message) {
    this.prefs.lastError = message;
    this.prefs.lastErrorCode = code;
    this._savePrefs();
    return { ok: false, error: message, code, status: this.status() };
  }
}

/* 直接运行：提示这是测试用的参考实现。 */
if (process.argv[1] && process.argv[1].endsWith('hot-assets-client.mjs')) {
  console.log('hot-assets-client.mjs: HotAssets 的 Node 参考实现（被 hot-assets-e2e.mjs 使用）');
}
