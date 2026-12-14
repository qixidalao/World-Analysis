// site-update-api.mjs —— 站点脚本热更新：双入口 / API 优先 / 同步到站点配置 + UI 一致
//
// 断言（用户口径）：
//   1) 脚本调用 SV.site.update({source,mode}) → 落库 from='api'，站点编辑页显示同样的值（来源=脚本设置）
//   2) 仅站点配置设置 → 脚本 SV.site.updateInfo() 读到配置值，from='config'
//   3) API 先设、UI 后改 → 以 UI 为准（from='config'），脚本读回新值
//
// 真页面：真实 index.html + Native 桩 + headless Edge（qa/tmp/block13-harness.mjs）
import { runHeadless, pagePrelude } from './block13-harness.mjs';

const tag = 'SUAPI';

const inject = '<script>\n' + pagePrelude(tag) + `
(async function () {
  var checks = {};
  function textOf(sel) { var el = document.querySelector(sel); return el ? el.textContent : ''; }
  function rowByText(t) {
    var rows = [].slice.call(document.querySelectorAll('#pageview .row'));
    for (var i = 0; i < rows.length; i++) if (rows[i].textContent.indexOf(t) >= 0) return rows[i];
    return null;
  }
  var SRC_API = 'https://cdn.example.com/api.site.js';

  /* ---------- 1) 脚本 API（主力入口） ---------- */
  var apiScript = 'export default {' +
    ' name: "API站点", site: "https://api.example.com",' +
    ' parse(url, html) {' +
    '   window.__ret = SV.site.update({ source: "' + SRC_API + '", mode: "auto" });' +
    '   window.__info = SV.site.updateInfo();' +
    '   return { title: "t", cards: [] };' +
    ' } };';
  addSite('su_api', 'API站点', 'https://api.example.com', apiScript, { type: 'js' });
  var run = await Engine.run('su_api', 'https://api.example.com/', { html: '<html></html>' });
  checks.engineRunOk = !!(run && run.ok === true);
  var d = DB.site('su_api');
  checks.dbFromApi = !!(d && d.update && d.update.from === 'api');
  checks.dbSource = !!(d && d.update && d.update.source === SRC_API);
  checks.dbMode = !!(d && d.update && d.update.mode === 'auto');
  checks.apiReturnOk = !!(window.__ret && window.__ret.ok === true && window.__ret.value && window.__ret.value.from === 'api');
  checks.infoFromApi = !!(window.__info && window.__info.from === 'api' && window.__info.source === SRC_API && window.__info.mode === 'auto');

  /* UI 立即反映（同一份 site.update） */
  App.go('scriptDetail', { id: 'su_api' });
  await waitFor(function () { return !!rowByText('更新模式'); }, 4000);
  var page = textOf('#pageview');
  checks.uiShowsSource = page.indexOf(SRC_API) >= 0;
  checks.uiShowsMode = page.indexOf('自动（静默更新）') >= 0;
  checks.uiShowsFromApi = page.indexOf('脚本设置') >= 0;

  /* ---------- 2) 仅站点配置设置 → 脚本读到配置 ---------- */
  var SRC_CFG = 'https://cdn.example.com/cfg.site.js';
  SiteUpdate.set('su_cfg', { source: SRC_CFG, mode: 'off' }, 'config');
  var readScript = 'export default { name: "配置站点", site: "https://cfg.example.com",' +
    ' parse(url, html) { window.__cfgInfo = SV.site.updateInfo(); return { title: "t", cards: [] }; } };';
  addSite('su_cfg', '配置站点', 'https://cfg.example.com', readScript, { type: 'js' });
  var cfg = DB.site('su_cfg');
  cfg.update = DB.normUpdate(Object.assign({}, cfg.update, { source: SRC_CFG, mode: 'off', from: 'config' }));
  DB.saveSite({ id: 'su_cfg' });
  var run2 = await Engine.run('su_cfg', 'https://cfg.example.com/', { html: '<html></html>' });
  checks.cfgRunOk = !!(run2 && run2.ok === true);
  checks.cfgInfoFromConfig = !!(window.__cfgInfo && window.__cfgInfo.from === 'config');
  checks.cfgInfoSource = !!(window.__cfgInfo && window.__cfgInfo.source === SRC_CFG);
  checks.cfgInfoMode = !!(window.__cfgInfo && window.__cfgInfo.mode === 'off');

  /* ---------- 3) API 先设，UI 后改 → UI 为准，脚本读回新值 ---------- */
  SiteUpdate.set('su_api', { source: SRC_API, mode: 'auto' }, 'api');
  App.go('scriptDetail', { id: 'su_api' });
  await waitFor(function () { return !!rowByText('更新模式'); }, 4000);
  var modeRow = rowByText('更新模式');
  if (modeRow) modeRow.click();
  await waitFor(function () { return !!document.querySelector('#sheet.on [data-pk-v="off"]'); }, 3000);
  var pick = document.querySelector('#sheet.on [data-pk-v="off"]');
  if (pick) pick.click();
  await wait(120);
  var d3 = DB.site('su_api');
  checks.uiEditFromConfig = !!(d3 && d3.update && d3.update.from === 'config');
  checks.uiEditMode = !!(d3 && d3.update && d3.update.mode === 'off');
  checks.uiShowsFromConfig = textOf('#pageview').indexOf('站点配置') >= 0;

  /* 脚本本次未调用 update → updateInfo 读到 UI 的新值 */
  var readScript2 = 'export default { name: "API站点", site: "https://api.example.com",' +
    ' parse(url, html) { window.__afterUi = SV.site.updateInfo(); return { title: "t", cards: [] }; } };';
  DB.saveSite({ id: 'su_api', script: readScript2 });
  Engine.invalidate('su_api');
  var run3 = await Engine.run('su_api', 'https://api.example.com/', { html: '<html></html>' });
  checks.uiRunOk = !!(run3 && run3.ok === true);
  checks.scriptSeesUiMode = !!(window.__afterUi && window.__afterUi.mode === 'off');
  checks.scriptSeesUiFrom = !!(window.__afterUi && window.__afterUi.from === 'config');

  /* ---------- 4) API 设过 + 用户清空配置 → 回到 API 值（from='api'） ---------- */
  var clearBtn = null;
  var btns = [].slice.call(document.querySelectorAll('#pageview button'));
  for (var bi = 0; bi < btns.length; bi++) {
    if (btns[bi].textContent.indexOf('清除配置覆盖') >= 0) { clearBtn = btns[bi]; break; }
  }
  checks.clearButtonEnabled = !!(clearBtn && !clearBtn.disabled);
  if (clearBtn) clearBtn.click();
  await wait(120);
  var d4 = DB.site('su_api');
  checks.clearFromApi = !!(d4 && d4.update && d4.update.from === 'api');
  checks.clearModeBackToApi = !!(d4 && d4.update && d4.update.mode === 'auto');
  checks.clearSourceBackToApi = !!(d4 && d4.update && d4.update.source === SRC_API);
  checks.clearConfigLayerGone = !!(d4 && d4.update && !d4.update.config && d4.update.api);
  checks.uiShowsFromApiAgain = textOf('#pageview').indexOf('脚本设置') >= 0;
  Engine.invalidate('su_api');
  var run4 = await Engine.run('su_api', 'https://api.example.com/', { html: '<html></html>' });
  checks.afterClearRunOk = !!(run4 && run4.ok === true);
  checks.scriptSeesApiAfterClear = !!(window.__afterUi && window.__afterUi.from === 'api' && window.__afterUi.mode === 'auto');

  /* ---------- 5) 重新导入 / zip 覆盖：源保留，hash 按新脚本重算 ---------- */
  var VNEW = 'export default { name: "API站点", site: "https://api.example.com", parse(url, html) { return { cards: [], v: 3 }; } };';
  DB.saveSite({ id: 'su_api', script: VNEW });
  var d5 = DB.site('su_api');
  checks.reimportKeepsSource = !!(d5 && d5.update && d5.update.source === SRC_API && d5.update.from === 'api');
  var info5 = SiteUpdate.info('su_api');
  checks.reimportHashLive = info5.hash === SiteUpdate.bundleHash(VNEW, {}, '');

  /* zip/包导入：manifest.update 原样带入（按站点配置层），同样保留能力并重算 hash */
  var built = ImportPack.siteFromFiles({
    name: 'API站点', site: 'https://api.example.com',
    update: { source: 'https://zip.example.com/z.js', mode: 'prompt' }
  }, { 'index.js': VNEW }, 'index.js', 'js');
  checks.zipBuildOk = !!(built && built.ok === true);
  if (built && built.ok) {
    DB.saveSite(Object.assign({}, built.record, { id: 'su_api' }));
    var d6 = DB.site('su_api');
    checks.zipUpdateApplied = !!(d6 && d6.update && d6.update.source === 'https://zip.example.com/z.js' && d6.update.mode === 'prompt');
    checks.zipFromConfig = !!(d6 && d6.update && d6.update.from === 'config');
    checks.zipHashRecomputed = SiteUpdate.info('su_api').hash === SiteUpdate.bundleHash(VNEW, built.record.files, built.record.entry);
    checks.zipApiLayerPreserved = !!(d6 && d6.update && d6.update.api && d6.update.api.source === SRC_API);
  }

  report(checks);
})().catch(function (e) { out({ error: String((e && e.message) || e) }); });
</script>`;

const rows = runHeadless({ inject, tag, htmlName: 'site-update-api.html' });
const r = rows.find(x => x && x.checks) || rows[0];
console.log('site-update-api checks:', JSON.stringify(r && r.checks, null, 2));
if (r && r.error) console.error('page error:', r.error);
const fail = (r && r.checks) ? Object.keys(r.checks).filter(k => !r.checks[k]) : ['no-checks'];
if ((r && r.pass) !== true) {
  console.error('FAIL:', fail.join(', '));
  process.exit(1);
}
console.log('PASS: site-update-api (' + Object.keys(r.checks).length + ' checks)');
