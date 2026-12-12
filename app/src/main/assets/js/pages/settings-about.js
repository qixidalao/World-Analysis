(function () {
  var VERSION = 'v' + ((window.App && App.info && App.info.version) || '0.0.0');
  function copyText(txt, okMsg) { UI.copyText(txt, okMsg); }
  function engineInfo() {
    var ua = navigator.userAgent || '';
    var m = ua.match(/Chrome\/(\d+(?:\.\d+)*)/);
    return 'Chromium ' + (m ? m[1] : '未知');
  }
  function hlsInfo() {
    var v = window.Hls && window.Hls.version ? window.Hls.version : '';
    return v ? 'hls.js ' + v : 'hls.js 未加载';
  }

  function renderSettingsAbout(root) {
    var lic = [
      ['hls.js', 'Apache-2.0', '已内置（assets/hls.min.js）', hlsInfo()],
      ['OkHttp', 'Apache-2.0', '内置 Java 网络层', '已打包'],
      ['Okio', 'Apache-2.0', 'OkHttp 依赖', '已打包'],
      ['Chaquopy', 'MIT', '视安装包是否内置 Python', '按包']
    ];

    var _pyOk = !!(window.Py && Py.available());
    lic = lic.map(function (x) {
      if (x[0] === 'Chaquopy') return ['Chaquopy', 'MIT', _pyOk ? '内置 CPython 运行时' : '未包含 Python 运行时', _pyOk ? '已内置' : '未打包'];
      return x;
    });

    root.innerHTML = '';
    root.appendChild(Kernel.service('uiKit') ? Kit.topbar({ title: '关于' }) : Kit.topbar({ title: '关于' }));
    var sig = {};
    try { if (window.Native && Native.signatureInfo) sig = JSON.parse(Native.signatureInfo() || '{}') || {}; } catch (e) { }
    var body = Kit.el('div');
    var row = function (o) {
      var r = Kit.row(o);
      if (o.act) r.dataset.act = o.act;
      return r;
    };
    var group = function (title) { return Kit.el('div', 'st-grp', { text: title }); };

    body.appendChild(Kit.el('div', 'st-about-hd', {
      html: '<div class="st-about-ico">🧩</div>' +
        '<div><div class="st-about-nm">源界</div>' +
        '<div class="st-about-ds">' + VERSION + ' · WebView 前端</div></div>'
    }));

    body.appendChild(group('构建'));
    var buildRows = Kit.el('div', 'rows');
    buildRows.appendChild(row({ title: '版本', desc: '当前安装包版本', right: VERSION }));
    buildRows.appendChild(row({ title: 'build', desc: 'build.ps1 直编（aapt2 + javac + d8）', right: '#' + ((window.App && App.info && App.info.versionCode) || 0) }));
    buildRows.appendChild(row({ title: '签名指纹', desc: sig.ok ? ('SHA-256 · ' + (sig.subject || '')) : '签名信息读取失败', right: sig.ok ? ('SHA-256 ' + String(sig.sha256 || '').slice(0, 16) + '…') : '不可用' }));
    buildRows.appendChild(row({ title: '引擎', desc: 'WebView 内核（系统自带）· ' + hlsInfo(), right: engineInfo() }));
    body.appendChild(buildRows);

    body.appendChild(group('运行时'));
    var runRows = Kit.el('div', 'rows');
    var pyOk = !!(window.Py && Py.available());
    runRows.appendChild(row({ title: 'Python', desc: pyOk ? '内置 CPython，可执行/检查脚本' : '当前 APK 无 Python 解释器；终端 shell 仍可用', right: pyOk ? Py.versionText() : '未接入' }));
    runRows.appendChild(row({ title: 'Chaquopy', desc: pyOk ? '内置 CPython，可执行/检查脚本' : '当前安装包未内置 Python 运行时', right: pyOk ? Py.versionText() : '未接入' }));
    body.appendChild(runRows);

    body.appendChild(group('其它'));
    var otherRows = Kit.el('div', 'rows');
    otherRows.appendChild(row({ title: '开源许可', desc: 'hls.js · OkHttp · Okio · Chaquopy', right: lic.length + ' 项', arrow: true, act: 'lic' }));
    otherRows.appendChild(row({ title: '文档中心', desc: '快速上手 · 高级用法 · 扩展包 · 脚本 API · 模块 · 终端 · FAQ', right: '打开', arrow: true, act: 'docs' }));
    otherRows.appendChild(row({ title: '反馈与问题', desc: 'QQ 群 452480715 · GitHub Issues', right: '联系', arrow: true, act: 'feedbackHelp' }));
    otherRows.appendChild(row({ title: '项目主页', desc: 'GitHub 仓库 · 在线文档', right: '打开', arrow: true, act: 'gh' }));
    var webDebugOn = false;
    try { webDebugOn = !!(window.Native && Native.webDebugOn && Native.webDebugOn()); } catch (e) { }
    var webDebugRow = row({
      title: 'WebView 调试（USB / chrome://inspect）',
      desc: '电脑 Chrome 可连本机 WebView：断点 / 单步 / 变量 / 调用栈；默认关闭，debug 构建恒开',
      right: webDebugOn ? '已开启' : '关闭', arrow: true, act: 'webdebug'
    });
    otherRows.appendChild(webDebugRow);
    body.appendChild(otherRows);

    var foot = Kit.el('div', 'st-about-foot', {
      text: '解析器 ' + VERSION + ' · 解析规则与扩展包由用户自行配置，安装前确认来源可信'
    });
    body.appendChild(foot);
    root.appendChild(body);

    function cmpVersion(a, b) {
      var pa = String(a || '').split('.'), pb = String(b || '').split('.');
      for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
        var va = parseInt(pa[i], 10) || 0, vb = parseInt(pb[i], 10) || 0;
        if (va !== vb) return va - vb;
      }
      return 0;
    }
    function deviceAbiName() {
      try {
        if (window.Native && Native.termInfo) {
          var t = JSON.parse(Native.termInfo() || '{}');
          if (t && t.abi) return String(t.abi).replace(/-/g, '_');
        }
      } catch (e) { }
      return 'arm64_v8a';
    }
    function pickReleaseAsset(assets) {
      assets = assets || [];
      var lean = !(window.Py && Py.available && Py.available());
      var abi = deviceAbiName();
      var want = abi.indexOf('x86') >= 0 ? 'x86_64' : 'arm64';
      var apks = assets.filter(function (a) { return /\.apk$/i.test(a.name || ''); });
      if (lean) return apks.filter(function (a) { return /lean/i.test(a.name); })[0] || null;
      return apks.filter(function (a) { return a.name.indexOf(want) >= 0 && !/lean/i.test(a.name); })[0] || null;
    }

    function fmtBytes(n) {
      n = +n || 0;
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
      return n + ' B';
    }
    function runUpdate(url) {
      if (!url || !window.Native || !Native.updateApk) { UI.toast('当前安装包不支持应用内安装'); return; }
      try { if (Native.requestNotificationPermission) Native.requestNotificationPermission(); } catch (e) { }
      UI.sheet('<div class="sheet-hd">更新下载</div>' +
        '<div class="st-note">内置下载器 · 可退到后台继续，通知栏显示进度<br><span data-upd-msg>正在连接…</span></div>' +
        '<div style="margin:12px 0;height:8px;border-radius:999px;background:var(--surface2);overflow:hidden">' +
        '<div data-upd-bar style="height:100%;width:0;background:var(--accent);transition:width .25s"></div></div>' +
        '<div class="st-note" data-upd-sub>0 B · 等待服务器响应</div>' +
        '<div class="btn-row"><button class="btn ghost" data-upd-close>后台继续</button></div>', {
        onOpen: function (pb) {
          var msg = pb.querySelector('[data-upd-msg]');
          var bar = pb.querySelector('[data-upd-bar]');
          var sub = pb.querySelector('[data-upd-sub]');
          var close = pb.querySelector('[data-upd-close]');
          if (close) close.onclick = function () { UI.closeSheet(); };
          var raw = '';
          try { raw = Native.updateApk(url) || ''; } catch (e) {
            if (msg) msg.textContent = '启动下载失败：' + (e.message || e);
            return;
          }
          var first = {};
          try { first = JSON.parse(raw) } catch (e) { }
          if (first && first.ok === false) {
            if (msg) msg.textContent = '下载失败：' + (first.err || first.error || '未知错误');
            return;
          }
          if (typeof Native.updateApkStatus !== 'function') {
            if (msg) msg.textContent = '已开始下载（当前安装包不提供进度）';
            return;
          }
          var timer = setInterval(function () {
            var st;
            try { st = JSON.parse(Native.updateApkStatus() || '{}') } catch (e) { return }
            var total = +st.total || 0, got = +st.bytes || 0;
            var pct = total > 0 ? Math.min(100, Math.round(got * 100 / total)) : 0;
            if (bar) bar.style.width = pct + '%';
            if (sub) sub.textContent = fmtBytes(got) + (total ? ' / ' + fmtBytes(total) + ' · ' + pct + '%' : '');
            if (st.state === 'done') {
              clearInterval(timer);
              if (msg) msg.textContent = '下载完成，正在打开系统安装器';
              if (sub) sub.textContent = '内置下载器已保存 APK';
            } else if (st.state === 'failed') {
              clearInterval(timer);
              if (msg) msg.textContent = '下载失败：' + (st.err || '未知错误');
            } else if (msg) {
              msg.textContent = '内置下载器正在后台下载…';
            }
          }, 600);
        }
      });
    }

    var upd = row({ title: '检查更新', desc: '从发布通道读取版本与下载地址', right: '检查', arrow: true, act: 'upd' });
    body.insertBefore(upd, foot);
    if (upd) upd.onclick = function () {
      UI.toast('正在检查更新…');
      function updToast(m) { UI.toast(m, 3200); }
      function showGithub(o2) {
        var tag = String(o2.tag_name || '').replace(/^v/, '');
        var curName = String((App.info && (App.info.versionName || App.info.version)) || VERSION || '').replace(/^v/, '');
        if (!tag) { updToast('GitHub 发布信息为空'); return; }
        if (curName && cmpVersion(tag, curName) <= 0) { updToast('已是最新 ' + curName + '（GitHub）'); return; }
        var a = pickReleaseAsset(o2.assets || []);
        var dl = a ? (a.browser_download_url || '') : '';
        if (!a) { updToast('GitHub 发布没有适配当前 ABI/运行时的 APK'); return; }
        UI.sheet('<div class="sheet-hd">发现新版本（GitHub）</div><div class="st-note">' +
          esc(tag || '') + (dl ? '<br>' + esc(a.name) : '') + '</div>' +
          '<div class="btn-row">' + (dl ? '<button class="btn" data-upd-install>下载并安装</button>' : '') +
          '<button class="btn ghost" data-copy-gh>复制下载地址</button></div>', {});
        var sheet = document.querySelector('.sheet') || document;
        var ins2 = $('[data-upd-install]', sheet);
        if (ins2) ins2.onclick = function () { runUpdate(dl); };
        var cp2 = $('[data-copy-gh]', sheet);
        if (cp2) cp2.onclick = function () {
          copyText(dl || 'https://github.com/qixidalao/World-Analysis/releases/latest', '已复制下载地址');
        };
      }
      function checkGithub() {
        var GH = 'https://api.github.com/repos/qixidalao/World-Analysis/releases/latest';
        return Promise.resolve(Net.request('GET', GH)).then(function (r2) {
          var t2 = (r2 && (r2.txt || r2.text)) || '';
          showGithub(JSON.parse(t2));
        });
      }
/* 租户校验：只有指向本项目的版本文件才算数（旧版把别项目的 version.json 当成新版本） */
function ownChannel(o) {
  if (!o || typeof o !== "object") return false;
  const u = String(o.url || "") + " " + String(o.download || "") + " " + String(o.homepage || "");
  if (/qixidalao\/World-Analysis/i.test(u)) return true;
  if (o.pkg && String(o.pkg) === "com.rou.parser") return true;
  return false;
  if (!ownChannel(o)) return false;
}
      function showChannel(o, label) {
        var cur = Number((App.info && App.info.versionCode) || 0);
        var nxt = Number(o.versionCode || 0);
        if (!nxt || nxt <= cur) return false;
        UI.sheet('<div class="sh-h">发现新版本（' + label + '）</div><div class="st-note">' +
          esc(o.versionName || nxt) + '（#' + nxt + '）<br>' + esc(o.notes || '') + '</div>' +
          '<div class="btn-row">' + (o.url ? '<button class="btn" data-upd-install>下载并安装</button>' : '') + '<button class="btn ghost" data-copy-upd>复制地址</button></div>', {});
        var sheet = document.querySelector('.sheet') || document;
        var cp = $('[data-copy-upd]', sheet);
        if (cp) cp.onclick = function () { UI.toast(o.url ? '下载地址：' + o.url : label + '未配置下载地址'); };
        var ins = $('[data-upd-install]', sheet);
        if (ins) ins.onclick = function () { runUpdate(o.url); };
        return true;
      }
      function parseChannel(r) {
        var txt = (r && (r.txt || r.text)) || '';
        if (!txt) throw new Error('空响应');
        return JSON.parse(txt);
      }
/* 旧「发布通道」cloud.lenv.top/pub/jiexi/version.json 属于别的项目（1.10.x），已停用。 */
function checkCloud() {
  return Promise.resolve(checkGithub());
}
      function checkPages() {
        return Promise.resolve(Net.request('GET', 'https://qixidalao.github.io/World-Analysis/version.json')).then(function (r) {
          var o = parseChannel(r);
          if (!showChannel(o, 'GitHub Pages')) return checkCloud();
        }).catch(function () {
          return checkCloud();
        });
      }
      /* 检查更新的失败必须就地收掉：这里以前裸调用 checkPages()，
         网络失败会变成 unhandledrejection，被全局处理器渲染成整屏红色错误层。 */
      Promise.resolve(checkPages()).catch(function (e) {
        UI.toast('检查更新失败：' + ((e && e.message) || '网络不可用'));
      });

    };

    if (webDebugRow) webDebugRow.onclick = function () {
      if (!window.Native || !Native.webDebug) { UI.toast('当前安装包不支持调试开关'); return; }
      var on = false;
      try { on = !!Native.webDebugOn(); } catch (e) { }
      if (!on) {
        UI.sheet('<div class="sheet-hd">开启 WebView 远程调试？</div>' +
          '<div class="st-note"><b style="color:#FF7A5C">安全提示：</b>开启后，任何通过 USB/ADB 连接本机的主机都能用 Chrome ' +
          'chrome://inspect 调试本 App 的 WebView，可以读取页面数据、localStorage、站点脚本和数据库内容。' +
          '只在自己的电脑上临时使用，用完立即关闭。</div>' +
          '<div class="st-note">电脑步骤：<br>1) 手机开「开发者选项 → USB 调试」并连接电脑<br>' +
          '2) <code>adb forward tcp:9222 localabstract:webview_devtools_remote_&lt;pid&gt;</code><br>' +
          '3) 电脑 Chrome 打开 <code>chrome://inspect</code> → inspect<br>' +
          '4) Sources 里选 <code>sv-user-&lt;站点id&gt;.js</code> 下断点、单步、看 Scope / Call Stack</div>' +
          '<div class="st-note">debug 构建恒开；release 默认关闭，开启后重启仍生效。</div>' +
          '<div class="btn-row"><button class="btn" data-webdebug-on>开启</button><button class="btn ghost" data-webdebug-cancel>取消</button></div>', {
          onOpen: function (pb) {
            var yes = $('[data-webdebug-on]', pb), no = $('[data-webdebug-cancel]', pb);
            if (no) no.onclick = function () { UI.closeSheet(); };
            if (yes) yes.onclick = function () {
              try {
                var r = JSON.parse(Native.webDebug(true) || '{}');
                webDebugRow.querySelector('.v').textContent = r.debuggable ? '已开启（debug）' : '已开启';
                UI.closeSheet();
                UI.toast(r.ok ? (r.debuggable ? 'WebView 调试已开启（debug 构建恒开）' : 'WebView 调试已开启；重启 App 后仍生效') : '开启失败');
              } catch (e) { UI.toast('开启失败：' + (e.message || e)); }
            };
          }
        });
        return;
      }
      try {
        var off = JSON.parse(Native.webDebug(false) || '{}');
        if (off.enabled) {
          webDebugRow.querySelector('.v').textContent = '已开启（debug）';
          UI.toast('debug 构建无法关闭 WebView 调试；release 包可关闭');
        } else {
          webDebugRow.querySelector('.v').textContent = '关闭';
          UI.toast('WebView 调试已关闭（建议重启 App）');
        }
      } catch (e) { UI.toast('关闭失败：' + (e.message || e)); }
    };

    var lk = $('[data-act=lic]', body);
    if (lk) lk.onclick = function () {
      UI.sheet('<div class="st-grp">开源许可</div>' + lic.map(function (x) {
        return '<div class="row"><div class="t"><div class="nm">' + esc(x[0]) + ' · ' + esc(x[1]) + '</div>' +
          '<div class="ds">' + esc(x[2]) + ' · ' + esc(x[3]) + '</div></div></div>';
      }).join('') +
        '<div class="st-note">hls.js / OkHttp / Okio 随 APK 分发；Chaquopy 仅在 with-python 包中。</div>');
    };
    var docsEl = $('[data-act=docs]', body);
    if (docsEl) docsEl.onclick = function () { App.go('packdocs'); };

    var fh = $('[data-act=feedbackHelp]', body);
    if (fh) fh.onclick = function () {
      UI.sheet('<div class="sheet-hd">反馈与问题</div>' +
        '<div class="st-note">QQ 群 452480715；也可以到 GitHub Issues。</div>' +
        '<div class="btn-row"><button class="btn" data-copy-qq>复制 QQ 群</button>' +
        '<button class="btn ghost" data-open-issues>打开 Issues</button></div>', {
          onOpen: function (pb) {
            $('[data-copy-qq]', pb).onclick = function () { try { navigator.clipboard.writeText('452480715') } catch (e) { } UI.toast('群号已复制'); };
            $('[data-open-issues]', pb).onclick = function () {
              var u = 'https://github.com/qixidalao/World-Analysis/issues/new';
              if (window.Native && Native.openUrl) { try { Native.openUrl(u); return; } catch (e) { } }
              UI.toast(u);
            };
          }
        });
    };
    var gh = $('[data-act=gh]', body);
    if (gh) gh.onclick = function () {
      var u = 'https://github.com/qixidalao/World-Analysis';
      if (window.Native && Native.openUrl) { try { Native.openUrl(u); return; } catch (e) { } }
      UI.toast(u);
    };
  }

  /* ================= P-18 日志 ================= */

  App.pages['settings.about'] = function (root) {
    try { return renderSettingsAbout(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.about'); } }); }
  };
})();
