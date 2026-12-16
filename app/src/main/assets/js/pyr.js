/* pyr.js — Python 运行时门面（Chaquopy / build.ps1 -WithPython 出包时可用）
 *
 * @deprecated engine-v2：站点执行已统一走 Runtime.dispatch → Native.runtimeDispatch
 *             → Python runtime_server.py。本文件只保留给「旧 JS 引擎（兼容）」开关、
 *             编辑器测试运行与终端 REPL 使用；0.8.0 之后的一版删除 dispatch/run 旧门面。
 *
 * 设计：Java 侧通过反射暴露 Native.py*（见 JsBridge），这里统一包一层 Promise + 错误归一化，
 * 页面/引擎只跟 Py 打交道；没有内置 Python 的包会得到 available()=false，调用方负责降级。
 *
 * API：
 *   Py.available()                 -> boolean（已启动且版本可读）
 *   Py.info(force?)                -> {ok, version, abi, userDir} | {ok:false, err}
 *   Py.versionText()               -> "3.11.17 · x86_64" | ''
 *   Py.eval(code)                  -> {ok, repr, kind} | {ok:false, err}
 *   Py.check(src)                  -> {ok} | {ok:false, err, line}
 *   Py.put(id, src)                -> {ok, path, bytes} | {ok:false, err}
 *   Py.read(id)                    -> {ok, src} | {ok:false, err}
 *   Py.list()                      -> {ok, scripts:[{id,name,lang,user}]}
 *   Py.run(src, url, html)         -> {ok, data} | {ok:false, err}   （编辑器测试运行）
 *   Py.dispatch(site, url, html)   -> {ok, data} | {ok:false, err}   （站点解析）
 */
/* 异步 Python 调用的回调表：Native.pyAsync 完成后会调 window.__pyCb(id, json) */
const _pyPend = {};
window.__pyCb = function (id, raw) {
  const f = _pyPend[id];
  if (!f) return;
  /* 0.8.3：>256KB 的结果（大正文/大 HTML）Java 写 spool 后只回 {__svSpool,spoolPath} 信封；
     这里异步分块读回文本再交给调用方。小负载仍直接解析原 JSON。 */
  let env = null;
  try { env = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { env = null; }
  if (env && env.__svSpool && env.spoolPath && window.SvBridge) {
    const Sv = window.SvBridge;
    Sv.readSpool(env.spoolPath).then(function (u8) {
      try { Sv.deleteSpool(env.spoolPath); } catch (e) { }
      try { f(Sv.decodeText ? Sv.decodeText(u8) : ''); } catch (e) { }
    }, function (e) {
      try { Sv.deleteSpool(env.spoolPath); } catch (x) { }
      try { f(JSON.stringify({ ok: false, err: '读取大负载临时文件失败：' + ((e && e.message) || e) })); } catch (x) { }
    });
    return;
  }
  try { f(raw); } catch (e) { }
};

const Py = {
  _info: null,
  _asked: false,

  native() {
    return (window.Native && typeof window.Native.pyInfo === 'function') ? window.Native : null;
  },

  info(force) {
    if (!force && this._asked) return this._info || { ok: false, err: 'unknown' };
    this._asked = true;
    const n = this.native();
    if (!n) { this._info = { ok: false, err: 'python-not-linked' }; return this._info }
    try {
      const raw = n.pyInfo();
      this._info = JSON.parse(raw || '{}');
      if (this._info && this._info.err === 'python-not-linked') this._info.ok = false;
    } catch (e) {
      this._info = { ok: false, err: 'pyInfo 解析失败: ' + e.message };
    }
    return this._info;
  },

  /* blocks 按钮回调：调 Python 的 action_<name>(args)。 */
  action(site, name, args) {
    return this._raw('pyAction', [site, name, JSON.stringify(args || {})]);
  },

  available() {
    return !!(this.info() || {}).ok;
  },

  versionText() {
    const i = this.info();
    if (!i || !i.ok) return '';
    const v = String(i.version || '').split(' ')[0];
    return v + (i.abi ? ' · ' + i.abi : '');
  },

  /* 统一调用：所有 Native.py* 都是同步返回 JSON 字符串 */
  _raw(name, args) {
    const n = this.native();
    if (!n || typeof n[name] !== 'function') return { ok: false, err: 'python-not-linked' };
    try {
      const out = n[name].apply(n, args);
      const j = JSON.parse(out || '{}');
      if (!j || typeof j.ok !== 'boolean') return { ok: false, err: 'bad-json', raw: out };
      return j;
    } catch (e) {
      return { ok: false, err: e.message || String(e) };
    }
  },

  /* 异步调用：走 Native.pyAsync（后台线程 + window.__pyCb 回填）。
     同步版会占住 JavaBridge 线程最长 15s，终端 Python 模式正是这样卡死的。
     老安装包没有 pyAsync 时自动退回同步版本。 */
  _async(op, args, timeoutMs) {
    const n = this.native();
    if (!n || typeof n.pyAsync !== 'function') {
      const map = { repl: 'pyRepl', eval: 'pyEval', execCode: 'pyExecCode', execFile: 'pyExecFile', dispatch: 'pyDispatch', run: 'pyRun' };
      const fn = map[op];
      return Promise.resolve(fn && typeof n[fn] === 'function' ? this._raw(fn, args) : { ok: false, err: 'python-not-linked' });
    }
    return new Promise((resolve) => {
      const id = 'py' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      let done = false;
      const finish = (j) => { if (done) return; done = true; clearTimeout(timer); delete _pyPend[id]; resolve(j); };
      const timer = setTimeout(() => finish({ ok: false, err: 'timeout' }), Math.max(5000, Number(timeoutMs) || 120000));
      _pyPend[id] = (raw) => {
        try {
          const j = JSON.parse(raw || '{}');
          finish(j && typeof j.ok === 'boolean' ? j : { ok: false, err: 'bad-json', raw: raw });
        } catch (e) { finish({ ok: false, err: 'bad-json', raw: raw }); }
      };
      try { n.pyAsync(op, JSON.stringify((args || []).map((x) => String(x == null ? '' : x))), id); }
      catch (e) { finish({ ok: false, err: e.message || String(e) }); }
    });
  },

  eval(code) {
    return this._async('eval', [String(code == null ? '' : code)]);
  },

  check(src) {
    const j = this._raw('pyCheck', [String(src == null ? '' : src)]);
    return Promise.resolve(j);
  },

  put(id, src) {
    const j = this._raw('pyPut', [String(id), String(src == null ? '' : src)]);
    return Promise.resolve(j);
  },

  read(id) {
    const j = this._raw('pyRead', [String(id)]);
    return Promise.resolve(j);
  },

  /* 脚本元数据：NAME / SITE / ICON / GROUP（保存后同步站点配置） */
  meta(id) {
    const j = this._raw('pyMeta', [String(id)]);
    return Promise.resolve(j);
  },

  list() {
    const j = this._raw('pyList', []);
    return Promise.resolve(j);
  },

  /* Python 侧 print/stdout：engine.dispatch 把输出回传在 out 里，
     这里逐行 Log.add('py', line, {site})；0.6.7 起 Python log() 用标记行回传原级别，
     两者都进同一个日志窗（按站点、按级别显示）。只负责搬运，脱敏仍由 Log.redact 统一处理。 */
  _emitOut(site, out) {
    if (!out) return;
    const s = String(site == null || site === '' ? ((window.App && App.siteId) || '') : site);
    const MARK = '\x01SVLOG\x01';
    String(out).split(/\r?\n/).forEach((line) => {
      if (!line) return;
      /* 0.6.7：Python log('msg','warn') 的标记行 → 原级别写进同一个 Log；其余 print 仍为 py。 */
      if (line.indexOf(MARK) === 0) {
        try {
          const j = JSON.parse(line.slice(MARK.length));
          Log.add(String(j.l || 'info'), String(j.m || ''), { site: s });
        } catch (e) { }
        return;
      }
      try { Log.add('py', line, { site: s }); } catch (e) { }
    });
  },

  run(src, url, html) {
    return this._async('run', [String(src == null ? '' : src), String(url || ''), String(html == null ? '' : html)])
      .then((j) => {
        if (!j.ok) return { ok: false, err: j.err };
        const box = j.data || {};
        this._emitOut((window.App && App.siteId) || '', box.out);
        if (box.ok === false) return { ok: false, err: box.error || '脚本返回失败', trace: box.trace };
        return { ok: true, data: box.data };
      });
  },

  reset() {
    const j = this._raw('pyReset', []);
    return Promise.resolve(j);
  },

  /* ---- 终端用：真交互解释器 / 脚本执行 ---- */
  /* repl 返回 {ok, more} 或 {ok, out, err, exit}；cwd 让 os.getcwd() 与终端一致 */
  repl(code, cwd) {
    return this._async('repl', [String(code == null ? '' : code), String(cwd || '')]);
  },
  /* python <file> [args] → {ok, code, out, err} */
  execFile(path, argv, cwd) {
    return this._async('execFile', [String(path || ''), JSON.stringify(argv || []), String(cwd || '')]);
  },
  /* python -c 'code' → {ok, code, out, err} */
  execCode(code, argv, cwd) {
    return this._async('execCode', [String(code == null ? '' : code), JSON.stringify(argv || []), String(cwd || '')]);
  },
  /* 交互会话变量 [{n,r,t}] */
  vars() {
    return Promise.resolve(this._raw('pyVars', []));
  },

  dispatch(site, url, html) {
    return this._async('dispatch', [String(site), String(url || ''), String(html == null ? '' : html)])
      .then((j) => {
        if (!j.ok) return { ok: false, err: j.err };
        const box = j.data || {};
        /* Python 脚本的 print 输出：逐行进日志窗（即使解析失败也要显示） */
        this._emitOut(String(site), box.out);
        if (box.ok === false) return { ok: false, err: box.error || '解析失败', trace: box.trace };
        return { ok: true, data: box.data };
      });
  },
  setConfig(site, cfg) {
    return Promise.resolve(this._raw('pySetConfig', [String(site || ''), JSON.stringify(cfg || {})]));
  },
  config(site) {
    const j = this._raw('pyConfig', [String(site || '')]);
    return (j && typeof j === 'object') ? j : { ok: false, err: String(j) };
  },

  /* Python 脚本的 home()；避免站点记录里的旧 URL 覆盖脚本的新 SITE。 */
  homeUrl(site) {
    const j = this._raw('pyHome', [String(site || '')]);
    if (!j || !j.ok) return '';
    return String(j.url || '');
  },

  putFiles(site, files, entry) {
    return Promise.resolve(this._raw('pyPutFiles', [String(site || ''), JSON.stringify({ files: files || {}, entry: entry || 'index.py' })]));
  },

  configFromSource(src) {
    return this._raw('pyConfigSrc', [String(src == null ? '' : src)]);
  },

  sysPath() {
    return this._raw('pySysPath', []);
  },

};

window.Py = Py;
