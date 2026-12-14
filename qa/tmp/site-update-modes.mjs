// site-update-modes.mjs —— 站点脚本热更新：auto 静默更新 / prompt 出提示 / off 不检查
//
// 断言：
//   1) auto：打开站点（onSiteOpen）静默检查 → 有新版直接替换 → toast「站点脚本已更新到 x」
//   2) prompt：检查到新版弹「站点脚本有更新」卡片（点「更新」才替换，之前脚本不动）
//   3) off：打开站点不发请求；手动「检查更新」仍可用（返回 hasUpdate，不自动替换）
//   4) 打开站点（browse 渲染）确实会触发 SiteUpdate.onSiteOpen
//
// 网络用 SiteUpdate.fetchSource 注入（离线、确定性）。
import { runHeadless, pagePrelude } from './block13-harness.mjs';

const tag = 'SUMODES';

const inject = '<script>\n' + pagePrelude(tag) + `
(async function () {
  var checks = {};
  var toasts = [];
  var origToast = UI.toast;
  UI.toast = function (m) { toasts.push(String(m)); try { origToast.call(UI, m); } catch (e) { } };
  function lastToast() { return toasts.length ? toasts[toasts.length - 1] : ''; }

  function mkScript(name, host, marker) {
    return '/* ' + marker + ' */\\nexport default { name: "' + name + '", site: "https://' + host + '/",' +
      ' parse(url, html) { return { title: "' + marker + '", cards: [] }; } };';
  }
  var V1 = mkScript('自动站点', 'auto.example.com', 'v1');
  var V2 = mkScript('自动站点', 'auto.example.com', 'v2');
  var calls = [];
  var REMOTE = V2;
  SiteUpdate.fetchSource = function (url, opt) {
    calls.push({ url: String(url), headers: (opt && opt.headers) || {} });
    return Promise.resolve({ status: 200, url: String(url), ms: 1, headers: { ETag: '"etag-2"' }, txt: REMOTE, bytes: null });
  };

  var SRC = 'https://cdn.example.com/site.js';

  /* ---------- 1) auto：静默更新 ---------- */
  addSite('su_auto', '自动站点', 'https://auto.example.com', V1, {
    type: 'js', update: { source: SRC, mode: 'auto', checkedAt: 0 }
  });
  var before = DB.site('su_auto').script;
  var rAuto = await SiteUpdate.onSiteOpen('su_auto');
  checks.autoChecked = !!(rAuto && (rAuto.hasUpdate === true || rAuto.updated === true));
  checks.autoToast = lastToast().indexOf('站点脚本已更新到') >= 0;
  var afterAuto = DB.site('su_auto');
  checks.autoReplaced = afterAuto.script.indexOf('v2') >= 0 && afterAuto.script !== before;
  checks.autoHash = afterAuto.update.hash === SiteUpdate.bundleHash(V2, {}, '');
  checks.autoPendingFalse = afterAuto.update.pending === false;
  checks.autoEtagSaved = afterAuto.update.etag === '"etag-2"';
  checks.autoOneRequest = calls.length === 1;

  /* ---------- 2) prompt：提示卡片，点「更新」才替换 ---------- */
  calls = [];
  addSite('su_prompt', '提示站点', 'https://prompt.example.com', V1, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0 }
  });
  var rPrompt = await SiteUpdate.checkForSite('su_prompt');
  checks.promptHasUpdate = !!(rPrompt && rPrompt.hasUpdate === true);
  checks.promptDialogShown = (function () {
    var d = document.querySelector('#dialog.on');
    return !!(d && d.textContent.indexOf('站点脚本有更新') >= 0);
  })();
  checks.promptNotReplacedYet = DB.site('su_prompt').script === V1;
  checks.promptPending = DB.site('su_prompt').update.pending === true;
  var yesBtn = document.querySelector('#dialog.on [data-yes]');
  checks.promptHasUpdateButton = !!(yesBtn && yesBtn.textContent.indexOf('更新') >= 0);
  if (yesBtn) yesBtn.click();
  await waitFor(function () { return DB.site('su_prompt').script.indexOf('v2') >= 0; }, 4000);
  checks.promptApplied = DB.site('su_prompt').script.indexOf('v2') >= 0;
  checks.promptDialogClosed = !document.querySelector('#dialog.on');
  checks.promptPendingCleared = DB.site('su_prompt').update.pending === false;
  checks.promptPrevSaved = !!(DB.site('su_prompt')._prev && DB.site('su_prompt')._prev.script.indexOf('v1') >= 0);
  toasts = [];

  /* ---------- 3) off：打开站点不检查；手动检查仍可用 ---------- */
  calls = [];
  addSite('su_off', '关闭站点', 'https://off.example.com', V1, {
    type: 'js', update: { source: SRC, mode: 'off', checkedAt: 0 }
  });
  var rOff = await SiteUpdate.onSiteOpen('su_off');
  checks.offSkipped = !!(rOff && rOff.skipped === true && rOff.reason === 'off');
  checks.offNoRequest = calls.length === 0;
  var rOffManual = await SiteUpdate.checkForSite('su_off', { force: true, manual: true });
  checks.offManualRuns = !!(rOffManual && rOffManual.ok === true && rOffManual.hasUpdate === true);
  checks.offManualRequest = calls.length === 1;
  checks.offManualNoDialog = !document.querySelector('#dialog.on');
  checks.offNotReplaced = DB.site('su_off').script === V1;

  /* ---------- 4) 打开站点确实触发 onSiteOpen（browse 渲染钩子） ---------- */
  var hookId = null;
  var origHook = SiteUpdate.onSiteOpen;
  SiteUpdate.onSiteOpen = function (id) { hookId = String(id); return Promise.resolve({ skipped: true }); };
  App.siteId = 'su_auto';
  DB._set('lastSite', 'su_auto');
  App._browseUrl = '';
  App._covered = null;
  App.stacks.browse = [];
  App.tab = 'browse';
  App.renderPage();
  App.renderTab();
  SiteUpdate.onSiteOpen = origHook;
  checks.browseOpenHooksUpdate = hookId === 'su_auto';

  /* ---------- 5) 安全替换：新脚本编译失败 → 保留旧脚本 ---------- */
  var BADJS = 'export default { name: "坏脚本", parse( { return 1; } };';
  REMOTE = BADJS;
  addSite('su_bad', '坏脚本站点', 'https://bad.example.com', V1, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0 }
  });
  var rBadChk = await SiteUpdate.check('su_bad');
  checks.badDetected = !!(rBadChk && rBadChk.hasUpdate === true);
  var rBadApply = await SiteUpdate.apply('su_bad');
  checks.badRejected = !!(rBadApply && rBadApply.ok === false && rBadApply.code === 'invalid');
  checks.badOldScriptKept = DB.site('su_bad').script === V1;
  checks.badNoPrev = !DB.site('su_bad')._prev;
  checks.badObservable = DB.site('su_bad').update.lastResult === 'invalid' && !!DB.site('su_bad').update.error;
  checks.badPending = DB.site('su_bad').update.pending === true;

  /* Python 入口缺 parse → 同样拒绝替换 */
  var PYOK = 'NAME = "Py站点"\\n\\ndef parse(url, html):\\n    return {"cards": []}\\n';
  var PYBAD = 'NAME = "Py站点"\\n\\ndef nope():\\n    pass\\n';
  REMOTE = PYBAD;
  addSite('su_pybad', 'Py站点', 'https://py.example.com', PYOK, {
    type: 'py', update: { source: 'https://cdn.example.com/py.py', mode: 'prompt', checkedAt: 0 }
  });
  await SiteUpdate.check('su_pybad');
  var rPyBad = await SiteUpdate.apply('su_pybad');
  checks.pyBadRejected = !!(rPyBad && rPyBad.ok === false && rPyBad.code === 'invalid');
  checks.pyOldKept = DB.site('su_pybad').script === PYOK;

  /* Python 真 AST：Py.check（Python ast.parse）报错时同样拒绝（验证桥接线，不依赖本机 Python） */
  var pyCheckBackup = Py.check;
  Py.check = function () { return Promise.resolve({ ok: false, err: 'SyntaxError: invalid syntax (line 3)' }); };
  var vAst = await SiteUpdate.validate({ script: 'def parse(url, html):\\n    return {}\\n', type: 'py' });
  Py.check = pyCheckBackup;
  checks.pyAstRejected = !!(vAst && vAst.ok === false && vAst.error.indexOf('Python 语法错误') >= 0);
  checks.pyAstMessage = !!(vAst && vAst.error.indexOf('SyntaxError') >= 0);

  report(checks);
})().catch(function (e) { out({ error: String((e && e.message) || e) + '\\n' + String(e && e.stack || '') }); });
</script>`;

const rows = runHeadless({ inject, tag, htmlName: 'site-update-modes.html' });
const r = rows.find(x => x && x.checks) || rows[0];
console.log('site-update-modes checks:', JSON.stringify(r && r.checks, null, 2));
if (r && r.error) console.error('page error:', r.error);
const fail = (r && r.checks) ? Object.keys(r.checks).filter(k => !r.checks[k]) : ['no-checks'];
if ((r && r.pass) !== true) {
  console.error('FAIL:', fail.join(', '));
  process.exit(1);
}
console.log('PASS: site-update-modes (' + Object.keys(r.checks).length + ' checks)');
