// site-update-conditional.mjs —— 条件请求策略：ETag 优先（304 不下载）→ 清单 hash → 内容 sha256
//
// 断言：
//   1) 第一次检查：无条件头 → 200 全量一次；ETag/Last-Modified 落库
//   2) 第二次检查：带 If-None-Match → 304，不发全量下载，只更新 checkedAt
//   3) 无 ETag 但内容 hash 相同 → hasUpdate=false，不替换脚本
//   4) 所有请求都带 User-Agent
//   5) apply 复用检查时抓到的内容（不重复下载）
import { runHeadless, pagePrelude } from './block13-harness.mjs';

const tag = 'SUCOND';

const inject = '<script>\n' + pagePrelude(tag) + `
(async function () {
  var checks = {};
  var V1 = 'export default { name: "条件站点", site: "https://cond.example.com/", parse(url, html) { return { cards: [] }; } };';
  var VSAME = 'export default { name: "同内容站点", site: "https://cond.example.com/", parse(url, html) { return { cards: [] }; } };';
  var VAPPLY1 = 'export default { name: "应用站点", site: "https://cond.example.com/", parse(url, html) { return { cards: [] }; } };';
  var VAPPLY2 = 'export default { name: "应用站点", site: "https://cond.example.com/", parse(url, html) { return { cards: [], v: 2 }; } };';
  var server = { etag: '"etag-1"', lastMod: 'Mon, 01 Jan 2024 00:00:00 GMT', body: V1, full: 0, cond: 0, noEtag: false, ua: [] };
  /* 拦截最底层网络出口（不替换 SiteUpdate.fetchSource，这样能验证它真的加了 UA/Accept） */
  Net.request = function (method, url, opt) {
    var h = (opt && opt.headers) || {};
    server.ua.push(String(h['User-Agent'] || h['user-agent'] || ''));
    return (async function () {
      if (!server.noEtag && h['If-None-Match'] === server.etag) {
        server.cond++;
        return { status: 304, url: String(url), ms: 1, headers: { ETag: server.etag }, txt: '', bytes: null };
      }
      server.full++;
      var headers = { ETag: server.noEtag ? '' : server.etag, 'Last-Modified': server.lastMod };
      return { status: 200, url: String(url), ms: 1, headers: headers, txt: server.body, bytes: null };
    })();
  };

  var SRC = 'https://cdn.example.com/cond.js';
  addSite('su_cond', '条件站点', 'https://cond.example.com/', V1, {
    type: 'js', ua: 'Mozilla/5.0 (Test-UA)', update: { source: SRC, mode: 'auto', checkedAt: 0 }
  });

  /* 1) 第一次：全量一次，带 UA，无 If-None-Match */
  var r1 = await SiteUpdate.check('su_cond');
  checks.firstOk = !!(r1 && r1.ok === true);
  checks.firstHasNoUpdate = !!(r1 && r1.hasUpdate === false);
  checks.firstFullOne = server.full === 1;
  checks.firstUa = server.ua.length === 1 && server.ua[0] === 'Mozilla/5.0 (Test-UA)';
  var u1 = DB.site('su_cond').update;
  checks.etagSaved = u1.etag === '"etag-1"';
  checks.lastModSaved = u1.lastMod === server.lastMod;
  var checked1 = u1.checkedAt;

  /* 2) 第二次：带 If-None-Match → 304，不发全量下载 */
  await wait(5);
  var r2 = await SiteUpdate.check('su_cond');
  checks.secondNotModified = !!(r2 && r2.ok === true && r2.notModified === true && r2.status === 304);
  checks.condSent = server.cond === 1;
  checks.secondNoFullDownload = server.full === 1;
  var u2 = DB.site('su_cond').update;
  checks.checkedAtAdvanced = u2.checkedAt > checked1;

  /* 3) 无 ETag + 同内容：hash 相同 → 不替换（hasUpdate=false，_prev 仍为空） */
  server.noEtag = true;
  server.full = 0; server.cond = 0;
  server.body = VSAME;
  addSite('su_same', '同内容站点', 'https://cond.example.com/', VSAME, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0, hash: SiteUpdate.bundleHash(VSAME, {}, '') }
  });
  var rSame = await SiteUpdate.check('su_same');
  var dSame = DB.site('su_same');
  checks.sameHashNoUpdate = !!(rSame && rSame.ok === true && rSame.hasUpdate === false);
  checks.sameHashNoReplace = dSame.script === VSAME && !dSame._prev;
  checks.sameHashRecorded = dSame.update.latestHash === SiteUpdate.bundleHash(VSAME, {}, '');

  /* 4) 内容变新：apply 复用检查时的内容，不再下载一次 */
  server.full = 0; server.cond = 0;
  server.noEtag = true;
  server.body = VAPPLY2;
  addSite('su_apply', '应用站点', 'https://cond.example.com/', VAPPLY1, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0 }
  });
  var rChk = await SiteUpdate.check('su_apply');
  checks.newHasUpdate = !!(rChk && rChk.hasUpdate === true);
  var fullAfterCheck = server.full;
  var rApply = await SiteUpdate.apply('su_apply');
  checks.applyOk = !!(rApply && rApply.ok === true && rApply.updated === true);
  checks.applyNoSecondDownload = server.full === fullAfterCheck;
  checks.applyPrevHash = !!(DB.site('su_apply')._prev && DB.site('su_apply')._prev.hash === SiteUpdate.bundleHash(VAPPLY1, {}, ''));

  report(checks);
})().catch(function (e) { out({ error: String((e && e.message) || e) + '\\n' + String(e && e.stack || '') }); });
</script>`;

const rows = runHeadless({ inject, tag, htmlName: 'site-update-conditional.html' });
const r = rows.find(x => x && x.checks) || rows[0];
console.log('site-update-conditional checks:', JSON.stringify(r && r.checks, null, 2));
if (r && r.error) console.error('page error:', r.error);
const fail = (r && r.checks) ? Object.keys(r.checks).filter(k => !r.checks[k]) : ['no-checks'];
if ((r && r.pass) !== true) {
  console.error('FAIL:', fail.join(', '));
  process.exit(1);
}
console.log('PASS: site-update-conditional (' + Object.keys(r.checks).length + ' checks)');
