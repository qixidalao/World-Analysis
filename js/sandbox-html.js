/* sandbox-html.js — sandbox iframe 的信任分级与 srcdoc 组装。
 *
 * 背景：Android WebView 的 addJavascriptInterface 把 Native 注入到同实例的
 * 所有 frame/所有新文档，sandbox 只能剥夺 DOM/同源能力，挡不住 Java 桥。
 * 实测（Android 15 / Chrome 110 WebView）在该 iframe 里 delete window.Native
 * 有效且不影响父页，但“新建嵌套 frame / 自身导航到新文档”会拿到重新注入的桥，
 * 所以这里做分层：只有 trusted（用户自写 webapp）保留 Native；其余先删桥，
 * 再用 meta CSP 封掉 URL 型子 frame、object、base、form，并剥掉 meta refresh。
 *
 * 用法：
 *   var p = SandboxHtml.build(html, { trust: 'trusted' | 'untrusted' | 'site',
 *                                     allowScripts: true|false });
 *   frame.setAttribute('sandbox', p.sandbox);
 *   if (p.allow) frame.setAttribute('allow', p.allow);
 *   frame.setAttribute('referrerpolicy', 'no-referrer');
 *   frame.srcdoc = p.html;
 * 返回：{ html, sandbox, allow, scripts, bridge, trust }
 *   scripts: 该文档是否允许运行脚本
 *   bridge : 该文档是否保留 App 原生桥 Native
 */
(function () {
  'use strict';

  var BRIDGE_NAME = 'Native';
  /* 先 delete；旧 WebView 上若只是 writable，再补一次置空。 */
  var PRELUDE = '<script>(function(){try{delete window.' + BRIDGE_NAME + '}catch(e){}' +
    'try{if(typeof window.' + BRIDGE_NAME + '!=="undefined")window.' + BRIDGE_NAME + '=void 0}catch(e){}' +
    'try{if(typeof window.' + BRIDGE_NAME + '!=="undefined")Object.defineProperty(window,"' + BRIDGE_NAME + '",{value:void 0,configurable:true,writable:true})}catch(e){}' +
    '})()<\/script>';

  var SANDBOX_TRUSTED = 'allow-scripts allow-forms allow-modals allow-pointer-lock allow-popups';
  var SANDBOX_SCRIPTS = 'allow-scripts allow-forms allow-modals allow-popups';
  var SANDBOX_NOSCRIPT = 'allow-forms allow-modals allow-popups';

  /* Permissions Policy 只收紧，不放宽。 */
  var ALLOW_NARROW = "camera 'none'; microphone 'none'; geolocation 'none'; " +
    "clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'; " +
    "usb 'none'; payment 'none'";

  var CSP_REST = "default-src * data: blob: 'unsafe-inline' 'unsafe-eval' ws: wss:; " +
    "style-src * data: blob: 'unsafe-inline'; img-src * data: blob:; " +
    "font-src * data: blob:; media-src * data: blob:; " +
    "connect-src * data: blob: ws: wss:; " +
    "frame-src 'none'; child-src 'none'; object-src 'none'; " +
    "base-uri 'none'; form-action 'none'; ";

  function cspTag(allowScripts) {
    var script = allowScripts
      ? "script-src * data: blob: 'unsafe-inline' 'unsafe-eval'; "
      : "script-src 'none'; ";
    return '<meta http-equiv="Content-Security-Policy" content="' + script + CSP_REST + '">';
  }

  /* 插在 doctype 之后、所有内容之前，同时保住 standards mode。 */
  function injectAfterDoctype(html, snippet) {
    var s = String(html == null ? '' : html);
    var head = s.slice(0, 1024);
    var m = /<!doctype[^>]*>/i.exec(head);
    if (m && s.slice(0, m.index).toLowerCase().indexOf('<script') < 0) {
      return s.slice(0, m.index + m[0].length) + snippet + s.slice(m.index + m[0].length);
    }
    return snippet + s;
  }

  function stripMetaRefresh(html) {
    return String(html == null ? '' : html).replace(
      /<meta\b[^>]*\bhttp-equiv\s*=\s*(?:"refresh"|'refresh'|refresh\b)[^>]*>/gi, '');
  }

  function build(html, opts) {
    opts = opts || {};
    var trust = String(opts.trust || 'untrusted');
    var src = String(html == null ? '' : html);

    if (trust === 'trusted') {
      return {
        html: src,
        sandbox: SANDBOX_TRUSTED,
        allow: '',
        scripts: true,
        bridge: true,
        trust: trust
      };
    }

    var allowScripts = trust === 'site' ? opts.allowScripts === true : opts.allowScripts !== false;
    var clean = stripMetaRefresh(src);

    if (!allowScripts) {
      return {
        html: injectAfterDoctype(clean, cspTag(false)),
        sandbox: SANDBOX_NOSCRIPT,
        allow: ALLOW_NARROW,
        scripts: false,
        bridge: false,
        trust: trust
      };
    }

    return {
      html: injectAfterDoctype(clean, cspTag(true) + PRELUDE),
      sandbox: SANDBOX_SCRIPTS,
      allow: ALLOW_NARROW,
      scripts: true,
      bridge: false,
      trust: trust
    };
  }

  var api = { build: build, PRELUDE: PRELUDE, SANDBOX: {
    trusted: SANDBOX_TRUSTED, scripts: SANDBOX_SCRIPTS, noscript: SANDBOX_NOSCRIPT
  } };
  window.SandboxHtml = api;
  /* 兼容任务里建议的纯函数名。 */
  window.sandboxHtml = build;
})();
