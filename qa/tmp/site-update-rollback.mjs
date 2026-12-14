// site-update-rollback.mjs —— 回滚：替换前保留 1 版快照，回滚恢复到上一版脚本 hash
//
// 断言：
//   1) apply 前把旧脚本存 site._prev = {script, files, entry, hash, at}
//   2) 站点详情「回滚上一版」按钮 → 确认 → 脚本恢复旧内容、update.hash === _prev.hash
//   3) 回滚后快照清空；再检查仍能识别远端新版（不会因为回滚而误报「最新版」）
//   4) 直接 API SiteUpdate.rollback() 同语义
import { runHeadless, pagePrelude } from './block13-harness.mjs';

const tag = 'SUROLL';

const inject = '<script>\n' + pagePrelude(tag) + `
(async function () {
  var checks = {};
  var toasts = [];
  var origToast = UI.toast;
  UI.toast = function (m) { toasts.push(String(m)); try { origToast.call(UI, m); } catch (e) { } };
  function btnByText(t) {
    var bs = [].slice.call(document.querySelectorAll('#pageview button'));
    for (var i = 0; i < bs.length; i++) if (bs[i].textContent.indexOf(t) >= 0) return bs[i];
    return null;
  }

  var V1 = 'export default { name: "回滚站点", site: "https://rb.example.com/", parse(url, html) { return { cards: [], v: 1 }; } };';
  var V2 = 'export default { name: "回滚站点", site: "https://rb.example.com/", parse(url, html) { return { cards: [], v: 2 }; } };';
  var REMOTE = V2;
  SiteUpdate.fetchSource = function (url, opt) {
    return Promise.resolve({ status: 200, url: String(url), ms: 1, headers: { ETag: '"e2"' }, txt: REMOTE, bytes: null });
  };
  var SRC = 'https://cdn.example.com/rb.js';
  var H1 = SiteUpdate.bundleHash(V1, {}, '');
  var H2 = SiteUpdate.bundleHash(V2, {}, '');

  addSite('su_rb', '回滚站点', 'https://rb.example.com/', V1, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0, hash: H1 }
  });

  /* ---------- 1) 检查 → 应用：保留旧版快照 ---------- */
  var rChk = await SiteUpdate.check('su_rb');
  checks.detected = !!(rChk && rChk.hasUpdate === true);
  var rApply = await SiteUpdate.apply('su_rb');
  checks.applied = !!(rApply && rApply.ok === true && rApply.updated === true);
  var d1 = DB.site('su_rb');
  checks.scriptIsV2 = d1.script === V2;
  checks.hashIsV2 = d1.update.hash === H2;
  checks.prevSaved = !!d1._prev;
  checks.prevScriptV1 = !!(d1._prev && d1._prev.script === V1);
  checks.prevHashV1 = !!(d1._prev && d1._prev.hash === H1);
  checks.prevHasEntry = !!(d1._prev && d1._prev.entry === '' && d1._prev.at > 0);

  /* ---------- 2) UI：回滚上一版 ---------- */
  App.go('scriptDetail', { id: 'su_rb' });
  await waitFor(function () { return !!btnByText('回滚上一版'); }, 4000);
  var rbBtn = btnByText('回滚上一版');
  checks.uiRollbackEnabled = !!(rbBtn && !rbBtn.disabled);
  var pageText = document.querySelector('#pageview') ? document.querySelector('#pageview').textContent : '';
  checks.uiShowsHash8 = pageText.indexOf(H2.replace('sha256:', '').slice(0, 8)) >= 0;
  if (rbBtn) rbBtn.click();
  await waitFor(function () { return !!document.querySelector('#dialog.on [data-yes]'); }, 3000);
  var yes = document.querySelector('#dialog.on [data-yes]');
  checks.rollbackConfirmText = !!yes;
  if (yes) yes.click();
  await waitFor(function () { return DB.site('su_rb').script === V1; }, 4000);

  var d2 = DB.site('su_rb');
  checks.rolledBackScript = d2.script === V1;
  checks.rolledBackHash = d2.update.hash === H1;
  checks.prevCleared = !d2._prev;
  checks.rollbackToast = toasts.some(function (m) { return m.indexOf('已回滚') >= 0; });

  /* ---------- 3) 回滚后仍能识别远端新版 ---------- */
  var rChk2 = await SiteUpdate.check('su_rb');
  checks.detectAfterRollback = !!(rChk2 && rChk2.ok === true && rChk2.hasUpdate === true);

  /* ---------- 4) 直接 API 回滚（不经 UI） ---------- */
  var rApply2 = await SiteUpdate.apply('su_rb');
  checks.applied2 = !!(rApply2 && rApply2.updated === true);
  var rRbApi = SiteUpdate.rollback('su_rb');
  checks.apiRollbackOk = !!(rRbApi && rRbApi.ok === true);
  checks.apiRollbackHash = rRbApi.hash === H1;
  checks.apiRollbackScript = DB.site('su_rb').script === V1;

  report(checks);
})().catch(function (e) { out({ error: String((e && e.message) || e) + '\\n' + String(e && e.stack || '') }); });
</script>`;

const rows = runHeadless({ inject, tag, htmlName: 'site-update-rollback.html' });
const r = rows.find(x => x && x.checks) || rows[0];
console.log('site-update-rollback checks:', JSON.stringify(r && r.checks, null, 2));
if (r && r.error) console.error('page error:', r.error);
const fail = (r && r.checks) ? Object.keys(r.checks).filter(k => !r.checks[k]) : ['no-checks'];
if ((r && r.pass) !== true) {
  console.error('FAIL:', fail.join(', '));
  process.exit(1);
}
console.log('PASS: site-update-rollback (' + Object.keys(r.checks).length + ' checks)');
