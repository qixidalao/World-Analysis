/* net.js — 网络层：优先走 Java 桥（OkHttp + DoH/代理/站点 headers），退化到浏览器 fetch
   桥契约（见 docs/dev-frontend-conventions.md §3）：
     window.Native.cfg(json)          设置 {mode,proxy,doh,ua,timeout}
     window.Native.req(id, method, url, headersJson)
     window.__netCb(id, json)         json={status,url,txt,b64,err,ms}
*/
const Net = {
  seq: 0,
  pending: new Map(),
  _cfg: { mode: 'direct', proxy: '', doh: 'https://223.5.5.5/resolve', ua: '', timeout: 20 },
  log: [],

  native() { return (window.Native && typeof window.Native.req === 'function') ? window.Native : null },

  config(patch) {
    Object.assign(this._cfg, patch || {});
    const n = this.native();
    if (n && n.cfg) { try { n.cfg(JSON.stringify(this._cfg)) } catch (e) { } }
    return this._cfg;
  },
  cfg() { return Object.assign({}, this._cfg) },

  /* ---------------- 统一错误（B 契约，A 前端只消费这个形状） ----------------
     稳定错误码：timeout 超时 | dns 域名解析 | tls 握手/证书 | http 状态码>=400 |
                 connect 连接失败/无网络 | cancel 主动取消 | script 脚本 | parse 解析结果 |
                 py Python 运行时 | unknown 其它
     Net.request 仍然 reject 一个 Error（.message 保持原样，老调用方不受影响），
     只是额外带 .code/.status/.url；需要 JSON 形状时用 Net.errObj(e)。 */
  CODES: ['timeout', 'dns', 'tls', 'http', 'connect', 'cancel', 'script', 'parse', 'py', 'unknown'],

  err(code, message, extra) {
    const e = new Error(message == null ? '网络错误' : String(message));
    e.code = code || 'unknown';
    if (extra) {
      for (const k in extra) {
        if (extra[k] === undefined) continue;
        try { e[k] = extra[k] } catch (x) { }
      }
    }
    return e;
  },

  /* 把 Java 桥/旧代码给的 code 归一到稳定集合；不认识就返回 ''。 */
  normCode(c) {
    const v = String(c == null ? '' : c).toLowerCase();
    if (!v) return '';
    if (v === 'dns' || v === 'host' || v === 'unknownhost') return 'dns';
    if (v === 'tls' || v === 'ssl' || v === 'cert') return 'tls';
    if (v === 'timeout' || v === 'timedout') return 'timeout';
    if (v === 'cancel' || v === 'canceled' || v === 'cancelled' || v === 'abort') return 'cancel';
    if (v === 'connect' || v === 'offline' || v === 'network') return 'connect';
    if (v === 'compile') return 'script';
    if (v === 'rule') return 'parse';
    if (v === 'python') return 'py';
    return this.CODES.indexOf(v) >= 0 ? v : '';
  },

  /* 异常 → 稳定错误码：优先用 .code，其次按 message 兜底（老版本桥只回 err 字符串）。 */
  classify(e) {
    if (!e) return 'unknown';
    const known = this.normCode(e.code || e.errCode);
    if (known) return known;
    if (e.status != null && Number(e.status) >= 400) return 'http';
    const msg = String(e.message != null ? e.message : (e.err != null ? e.err : e));
    if (/^HTTP\s+\d{3}/i.test(msg)) return 'http';
    if (/域名解析|DNS|UnknownHost|ENOTFOUND|EAI_AGAIN|unable to resolve/i.test(msg)) return 'dns';
    if (/TLS|SSL|证书|握手|certificate/i.test(msg)) return 'tls';
    if (/超时|timeout|timed out|ETIMEDOUT/i.test(msg)) return 'timeout';
    if (/取消|cancel|abort/i.test(msg)) return 'cancel';
    if (/连接失败|ConnectException|ECONNREFUSED|ECONNRESET|ENETUNREACH|网络不可|no network/i.test(msg)) return 'connect';
    return 'unknown';
  },

  /* 任意异常 → {ok:false, error, code, trace?, status?, url?, ms?} */
  errObj(e, extra) {
    const out = { ok: false };
    /* 空 message 的异常不能直接 String(e)（会变成 "Error"）或落成「未知错误」：
       优先用 UI.errText 回退到 stack 首行 / 异常类型，排查时才看得到线索。 */
    const brief = (typeof UI !== 'undefined' && UI && typeof UI.errText === 'function') ? UI.errText(e) : '';
    out.error = brief || ((e && (e.message || e.err)) ? String(e.message || e.err) : String(e == null ? '未知错误' : e));
    out.code = this.classify(e);
    if (out.code === 'tls' && !String(this._cfg.proxy || '')) out.error += '（TLS 被重置：多为网络阻断；请在 设置→网络 用「代理」并确认代理可用）';
    if (e && e.status != null) out.status = e.status;
    if (e && e.url) out.url = e.url;
    if (e && e.ms != null) out.ms = e.ms;
    if (e && e.stack) out.trace = String(e.stack);
    if (extra) {
      for (const k in extra) {
        if (extra[k] === undefined || k === 'ok') continue;
        out[k] = extra[k];
      }
    }
    return out;
  },

  /* 从站点配置合并 headers（站点 > 全局 > 默认） */
  headersFor(site) {
    const h = {};
    const c = DB.cfg();
    if (c.ua) h['User-Agent'] = c.ua;
    const s = site ? DB.site(site) : null;
    if (s) {
      if (s.ua) h['User-Agent'] = s.ua;
      if (s.referer) h['Referer'] = s.referer;
      if (s.cookie) h['Cookie'] = s.cookie;
      if (s.headers) Object.assign(h, s.headers);
    }
    return h;
  },

  /* 看门狗时长：opt.timeout(秒) / 全局 timeout(秒) + 2 秒余量，兜住“桥永不回调”。 */
  _timeoutMs(opt) {
    const t = Number((opt && opt.timeout) || this._cfg.timeout || 20);
    if (!(t > 0)) return 22000;
    return Math.max(1000, Math.round(t * 1000) + 2000);
  },

  /* UTF-8 字符串 → base64（桥用 base64 传请求体，避免换行/非法头字符）。 */
  _b64(s) {
    try {
      const bytes = new TextEncoder().encode(String(s));
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    } catch (e) {
      try { return btoa(unescape(encodeURIComponent(String(s)))) } catch (e2) { return ''; }
    }
  },

  /* 底层请求：返回 {status,url,txt,bytes,ms,headers}
     Promise 额外带 .id / .cancel()；保证：超时、取消、桥异常都不会永久挂起。
     失败一律 reject Error（带 .code，见 Net.CODES），消息文本保持向后兼容。 */
  request(method, url, opt = {}) {
    const headers = Object.assign({}, opt.headers || {});
    const _site = opt.site ? DB.site(opt.site) : null;
    const _enc = opt.encoding || (_site && _site.encoding);
    if (_enc) headers['X-Rou-Encoding'] = String(_enc);
    const n = this.native();
    const t0 = Date.now();
    const timeoutMs = this._timeoutMs(opt);
    const self = this;
    const target = String(url == null ? '' : url);
    if (!target) {
      return Promise.reject(this.err('unknown', 'URL 为空', { url: target }));
    }
    if (n && n.webCookies && !headers.Cookie && !headers.cookie) {
      try {
        const c = this.cookies(target);
        if (c) headers.Cookie = c;
      } catch (e) { }
    }
    if (n) {
      let id = '';
      const p = new Promise((resolve, reject) => {
        id = 'r' + (++self.seq);
        const rec = { resolve, reject, t0, url: target, timer: 0 };
        self.pending.set(id, rec);
        rec.timer = setTimeout(function () {
          if (!self.pending.has(id)) return;
          self.pending.delete(id);
          reject(self.err('timeout', '请求超时 ' + target, { url: target, ms: Date.now() - t0 }));
        }, timeoutMs);
        try {
          const _gc = (typeof DB !== 'undefined' && DB.netCfg) ? DB.netCfg() : {};
          var _net = Object.assign({}, _gc, (opt && opt.net) || (_site && _site.net) || {});
          /* 全局/站点代理统一生效：mode=proxy|both 且代理非空时走代理（支持 socks5:// 前缀） */
          var _p = (_net.mode === 'proxy' || _net.mode === 'both') ? String(_net.proxy || '') : '';
          const hj = JSON.stringify(headers);
          /* 请求体：opt.body 为字符串（脚本可用 net.body / net.method 声明）；
             原生桥按 base64 传，避免 head 里出现换行/非法字符。 */
          const bodyStr = (opt && opt.body != null) ? String(opt.body) : '';
          const bodyB64 = bodyStr ? self._b64(bodyStr) : '';
          if (bodyB64) {
            if (_p && n.reqProxyBody) n.reqProxyBody(id, method, target, hj, _p, bodyB64);
            else if (n.reqBody) n.reqBody(id, method, target, hj, bodyB64);
            else throw new Error('当前安装包不支持请求体，请升级 APK');
          } else if (_p && n.reqProxy) n.reqProxy(id, method, target, hj, _p);
          else n.req(id, method, target, hj);
        } catch (e) {
          self._drop(id);
          reject(self.err(self.classify(e), '请求发起失败 ' + target + '：' + ((e && e.message) || e), { url: target }));
        }
        if (opt.signal) {
          try {
            if (opt.signal.aborted) self.cancel(id, '请求已取消');
            else opt.signal.addEventListener('abort', function () { self.cancel(id, '请求已取消'); });
          } catch (e) { }
        }
      });
      p.id = id;
      p.cancel = function () { self.cancel(id); };
      return p;
    }
    /* 退化：浏览器 fetch（桌面预览/无桥环境；无 DoH/代理能力）。
       fetch 本身没有超时，这里用 AbortController + 看门狗，别让它永久挂着。 */
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const init = { method: method, headers: headers, cache: 'no-store' };
    if (opt && opt.body != null) init.body = String(opt.body);
    if (ctrl) init.signal = ctrl.signal;
    let finished = false, timer = 0, rejectOuter = null, resolveOuter = null;
    const finish = function (ok, v) {
      if (finished) return;
      finished = true;
      if (timer) { try { clearTimeout(timer) } catch (e) { } }
      if (ok) { if (resolveOuter) resolveOuter(v); }
      else if (rejectOuter) rejectOuter(v);
    };
    const p = new Promise(function (resolve, reject) {
      resolveOuter = resolve; rejectOuter = reject;
      if (timeoutMs) {
        timer = setTimeout(function () {
          try { if (ctrl) ctrl.abort() } catch (e) { }
          finish(false, self.err('timeout', '请求超时 ' + target, { url: target, ms: Date.now() - t0 }));
        }, timeoutMs);
      }
      Promise.resolve().then(function () { return fetch(target, init) }).then(async function (r) {
        const buf = await r.arrayBuffer();
        const out = {
          status: r.status, url: r.url || target, ms: Date.now() - t0,
          bytes: new Uint8Array(buf), txt: '', headers: {}
        };
        try { out.txt = new TextDecoder('utf-8').decode(buf) } catch (e) { }
        finish(true, out);
      }).catch(function (e) {
        const cause = (e && e.cause) ? String(e.cause.code || e.cause.message || '') : '';
        const code = (ctrl && ctrl.signal && ctrl.signal.aborted)
          ? 'cancel'
          : self.classify({ message: String((e && e.message) || '') + ' ' + cause, code: e && e.code });
        finish(false, self.err(code, '网络请求失败 ' + target + '：' + ((e && e.message) || e) + (cause ? '（' + cause + '）' : ''), { url: target }));
      });
    });
    p.cancel = function () {
      try { if (ctrl) ctrl.abort() } catch (e) { }
      finish(false, self.err('cancel', '请求已取消', { url: target, ms: Date.now() - t0 }));
    };
    return p;
  },

  /* 取出并清理一条 pending（计时器一并清掉，避免泄漏和迟到的 reject）。 */
  _drop(id) {
    const rec = this.pending.get(id);
    if (!rec) return null;
    this.pending.delete(id);
    if (rec.timer) { try { clearTimeout(rec.timer) } catch (e) { } }
    return rec;
  },

  /* 取消单个请求：JS 侧立刻 reject(code='cancel')，同时通知 Java 断开 socket。 */
  cancel(id, msg) {
    const rec = this._drop(id);
    if (!rec) return false;
    const n = this.native();
    if (n && n.reqCancel) { try { n.reqCancel(id) } catch (e) { } }
    try { rec.reject(this.err('cancel', msg || '请求已取消', { url: rec.url, ms: Date.now() - rec.t0 })) } catch (e) { }
    return true;
  },

  /* 取消全部（页面切走/退出时用），返回取消条数。 */
  cancelAll(msg) {
    const ids = Array.from(this.pending.keys());
    for (const id of ids) this.cancel(id, msg || '请求已取消');
    return ids.length;
  },
  pendingCount() { return this.pending.size },

  /* Java 回调入口
     小负载（<=256KB）：沿用旧内联 b64 / txt 路径。
     大负载（>256KB，0.8.3）：Java 把数据写 filesDir/spool，只回调 spool 摘要；
     这里通过 SvBridge.readSpool 异步分块读回（不把整段字符串塞进 evaluateJavascript）。 */
  _cb(id, json) {
    const p = this._drop(id);
    if (!p) return;
    let d;
    try { d = typeof json === 'string' ? JSON.parse(json) : json } catch (e) {
      return p.reject(this.err('unknown', '桥返回解析失败', { url: p.url }));
    }
    if (!d || typeof d !== 'object') return p.reject(this.err('unknown', '桥返回为空', { url: p.url }));
    if (d.err) {
      /* Java 侧现在会带 code；老版本只有 err 文本，按文本兜底分类 */
      const code = this.normCode(d.code) || this.classify({ message: String(d.err), status: d.status });
      return p.reject(this.err(code, String(d.err), { url: p.url, ms: d.ms }));
    }
    const self = this;
    const finish = function (bytes, txt, spooled) {
      const out = {
        status: d.status || 0, url: d.url || p.url,
        ms: d.ms != null ? d.ms : (Date.now() - p.t0),
        headers: d.headers || {},
        spooled: !!spooled
      };
      out.bytes = bytes;
      out.txt = txt != null ? txt : '';
      if (d.status && d.status >= 400) {
        return p.reject(self.err('http', 'HTTP ' + d.status + ' ' + (out.url || ''), { status: d.status, url: out.url, body: out.txt }));
      }
      p.resolve(out);
    };
    if (d.spool && d.spoolPath) {
      const Sv = window.SvBridge;
      if (!Sv || typeof Sv.readSpool !== 'function') {
        return p.reject(this.err('unknown', '当前安装包不支持大负载文件通道', { url: p.url }));
      }
      Sv.readSpool(d.spoolPath).then(function (u8) {
        try { Sv.deleteSpool(d.spoolPath); } catch (e) { }
        if (d.spoolKind === 'binary') finish(u8, '', true);
        else {
          const text = Sv.decodeText ? Sv.decodeText(u8) : new TextDecoder('utf-8', { fatal: false }).decode(u8);
          finish(null, text, true);
        }
      }, function (e) {
        try { Sv.deleteSpool(d.spoolPath); } catch (x) { }
        p.reject(self.err('unknown', '读取大负载临时文件失败：' + ((e && e.message) || e), { url: p.url }));
      });
      return;
    }
    if (d.b64) finish(this.b64bytes(d.b64), '', false);
    else finish(null, d.txt != null ? d.txt : '', false);
  },

  b64bytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
  bytesb64(u8) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  },

  webOpen(url) {
    const n = this.native();
    if (!n || typeof n.webOpen !== 'function') {
      return Promise.reject(this.err('unsupported', '当前安装包不支持登录窗口', { url: String(url || '') }));
    }
    const target = String(url == null ? '' : url);
    const self = this;
    const id = 'wo' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    this._wo = this._wo || {};
    return new Promise((resolve, reject) => {
      this._wo[id] = { resolve: resolve, reject: reject, url: target, t0: Date.now() };
      if (!window.__svWebOpenResult) {
        window.__svWebOpenResult = function (wid, finalUrl, cookie) {
          const rec = self._wo && self._wo[wid];
          if (!rec) return;
          delete self._wo[wid];
          rec.resolve({ url: String(finalUrl || rec.url), cookie: String(cookie || ''), ms: Date.now() - rec.t0 });
        };
      }
      try { n.webOpen(target, id); } catch (e) {
        delete this._wo[id];
        reject(this.err('webview', e.message || String(e), { url: target }));
      }
    });
  },

  cookies(url) {
    const n = this.native();
    if (!n || typeof n.webCookies !== 'function') return '';
    try {
      const r = JSON.parse(n.webCookies(String(url || '')) || '{}');
      return r && r.ok ? String(r.cookie || '') : '';
    } catch (e) { return ''; }
  },

  mediaProxy(url, site) {
    const n = this.native();
    if (!n || typeof n.mediaProxy !== 'function') return String(url || '');
    try {
      const s = site ? DB.site(site) : null;
      const proxy = (s && s.net && s.net.proxy) ? String(s.net.proxy) : '';
      const r = JSON.parse(n.mediaProxy(String(url || ''), proxy) || '{}');
      return (r && r.ok && r.url) ? r.url : String(url || '');
    } catch (e) { return String(url || ''); }
  },

  webFetch(url, opt = {}) {
    const n = this.native();
    if (!n || typeof n.webFetch !== 'function') {
      return Promise.reject(this.err('unsupported', '当前安装包不支持 WebView 抓取', { url: String(url || '') }));
    }
    const target = String(url == null ? '' : url);
    const self = this;
    const id = 'wf' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    this._wf = this._wf || {};
    return new Promise((resolve, reject) => {
      /* 看门狗只兜底：原生侧每 25s 一定回调，串行队列最多 4 个，给足余量避免误杀排队中的请求 */
      const timer = setTimeout(() => {
        if (!this._wf[id]) return;
        delete this._wf[id];
        reject(this.err('timeout', 'WebView 抓取超时', { url: target }));
      }, Number(opt.timeout) > 0 ? Number(opt.timeout) : 120000);
      this._wf[id] = { resolve: resolve, reject: reject, timer: timer, url: target, t0: Date.now() };
      if (!window.__svWebFetchResult) {
        window.__svWebFetchResult = function (wid, html, finalUrl, err, spoolPath) {
          const rec = self._wf && self._wf[wid];
          if (!rec) return;
          delete self._wf[wid];
          clearTimeout(rec.timer);
          if (err) { rec.reject(self.err('webview', String(err), { url: rec.url })); return; }
          const settle = function (txt) {
            rec.resolve({ txt: String(txt == null ? '' : txt), url: String(finalUrl || rec.url), status: 200, webview: true, ms: Date.now() - rec.t0 });
          };
          /* 0.8.3：隐藏 WebView 抓到的 >256KB 大 HTML 由 Java 写 spool，这里异步分块读回。 */
          if (spoolPath && window.SvBridge && typeof window.SvBridge.readSpool === 'function') {
            window.SvBridge.readSpool(spoolPath).then(function (u8) {
              try { window.SvBridge.deleteSpool(spoolPath); } catch (e) { }
              settle(window.SvBridge.decodeText ? window.SvBridge.decodeText(u8) : '');
            }, function (e) {
              try { window.SvBridge.deleteSpool(spoolPath); } catch (x) { }
              rec.reject(self.err('webview', '读取大 HTML 临时文件失败：' + ((e && e.message) || e), { url: rec.url }));
            });
            return;
          }
          settle(html);
        };
      }
      try { if (n.webFetchUa) n.webFetchUa(target, id, opt.ua || ''); else n.webFetch(target, id); } catch (e) {
        delete this._wf[id]; clearTimeout(timer); reject(this.err('webview', e.message || String(e), { url: target }));
      }
    });
  },

  async get(url, opt = {}) {
    const r = await this.request('GET', url, Object.assign({ headers: this.headersFor(opt.site) }, opt));
    return r.txt != null ? r.txt : new TextDecoder('utf-8', { fatal: false }).decode(r.bytes || new Uint8Array());
  },
  async bytes(url, opt = {}) {
    const r = await this.request('GET', url, Object.assign({ headers: this.headersFor(opt.site), binary: true }, opt));
    return r.bytes || new TextEncoder().encode(r.txt || '');
  },

  /* ---------------- PNG roUd 解包（docs/04 §3） ---------------- */
  roUd(u8) {
    if (!u8 || u8.length < 16) return null;
    if (!(u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47)) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let i = 8;
    while (i + 12 <= u8.length) {
      const len = dv.getUint32(i);
      if (i + 8 + len > u8.length) break;
      const typ = String.fromCharCode(u8[i + 4], u8[i + 5], u8[i + 6], u8[i + 7]);
      if (typ === 'roUd') return u8.subarray(i + 8, i + 8 + len);
      if (typ === 'IEND') break;
      i += 12 + len;
    }
    return null;
  },

  async inflate(u8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('不支持 DecompressionStream');
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  },

  /* 完整解包：PNG → {kind:'m3u8',text} | {kind:'ts',bytes} */
  async unwrap(u8) {
    const ro = this.roUd(u8);
    if (!ro || ro.length < 2) return null;
    const flag = ro[0], body = ro.subarray(1);
    let out;
    try {
      out = flag === 1 ? await this.inflate(body) : body;
    } catch (e) {
      throw new Error('PNG 解包失败（roUd flag=' + flag + '，zlib 数据损坏或不是压缩流）');
    }
    if (flag === 1 || (out.length > 7 && out[0] === 0x23 && out[1] === 0x45)) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(out);
      if (text.indexOf('#EXTM3U') >= 0) return { kind: 'm3u8', text, bytes: out };
    }
    return { kind: 'ts', bytes: out };
  },

  /* 抓播放源：可能是 m3u8 文本、PNG 封装、或 302 到 PNG */
  async playSource(url, opt = {}) {
    const u8 = await this.bytes(url, opt);
    const head = u8.length > 7 ? String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) : '';
    if (u8[0] === 0x89 && head.indexOf('PNG') >= 0) {
      const w = await this.unwrap(u8);
      if (!w) throw new Error('PNG 里没有 roUd');
      return w;
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(u8);
    if (text.indexOf('#EXTM3U') >= 0) return { kind: 'm3u8', text, bytes: u8 };
    if (text.trim().startsWith('{')) return { kind: 'json', text, bytes: u8 };
    return { kind: 'bin', bytes: u8, text };
  }
};

window.__netCb = (id, json) => Net._cb(id, json);
