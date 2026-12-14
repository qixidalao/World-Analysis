// site-update-network.mjs —— 网络层：超时 / 并发保护 / 失败退避 / 可观测
//
// 断言：
//   1) 请求超时 25s 透传给 Net.request（站点脚本下载不能无限挂着）
//   2) 并发保护：同一站点同时两次 check → 只打一次网络（复用同一个 Promise）
//   3) 失败退避：连续失败记录 failCount/nextTryAt/error，打开站点不再打网络
//   4) 退避按指数增长；手动检查（force）仍然放行
//   5) 失败恢复：成功后 failCount/nextTryAt 清零，lastResult 变回 current
//   6) 可观测：Log 面板里能看到 [site-update] 日志
import { runHeadless, pagePrelude } from './block13-harness.mjs';

const tag = 'SUNET';

const inject = '<script>\n' + pagePrelude(tag) + `
(async function () {
  var checks = {};
  var logLines = [];
  var origInfo = Log.info, origErr = Log.err, origAdd = Log.add;
  Log.info = function (m, o) { logLines.push(String(m)); try { return origInfo.call(Log, m, o); } catch (e) { } };
  Log.err = function (m, o) { logLines.push(String(m)); try { return origErr.call(Log, m, o); } catch (e) { } };
  Log.add = function (lv, m, o) { logLines.push(String(m)); try { return origAdd.call(Log, lv, m, o); } catch (e) { } };

  var V1 = 'export default { name: "网络站点", site: "https://net.example.com/", parse(url, html) { return { cards: [] }; } };';
  var SRC = 'https://cdn.example.com/net.js';

  /* 1) 超时参数透传（拦 Net.request，保留 SiteUpdate.fetchSource 的 UA/头处理） */
  var timeouts = [];
  var origReq = Net.request;
  Net.request = function (method, url, opt) {
    timeouts.push(Number(opt && opt.timeout));
    return Promise.resolve({ status: 200, url: String(url), ms: 1, headers: {}, txt: V1, bytes: null });
  };
  addSite('su_net_t', '网络站点', 'https://net.example.com/', V1, {
    type: 'js', ua: 'UA-Test', update: { source: SRC, mode: 'prompt', checkedAt: 0, hash: SiteUpdate.bundleHash(V1, {}, '') }
  });
  await SiteUpdate.check('su_net_t');
  checks.timeoutPassed = timeouts.length === 1 && timeouts[0] === 25;
  Net.request = origReq;

  /* 2) 并发保护：两次同时 check → 一次网络、两个相同结果 */
  var calls = 0;
  var delay = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  SiteUpdate.fetchSource = function (url, opt) {
    calls++;
    return delay(90).then(function () {
      return { status: 200, url: String(url), ms: 90, headers: { ETag: '"c1"' }, txt: V1, bytes: null };
    });
  };
  addSite('su_net_c', '网络并发站点', 'https://net.example.com/', V1, {
    type: 'js', update: { source: SRC, mode: 'prompt', checkedAt: 0, hash: SiteUpdate.bundleHash(V1, {}, '') }
  });
  var p1 = SiteUpdate.check('su_net_c');
  var p2 = SiteUpdate.check('su_net_c');
  var pair = await Promise.all([p1, p2]);
  checks.concurrentOneRequest = calls === 1;
  checks.concurrentSameResult = !!(pair[0] && pair[1] && pair[0].ok === true && pair[1].hasUpdate === pair[0].hasUpdate);

  /* 3) 失败退避：失败记录 + 打开站点不再打网络 */
  var failCalls = 0;
  SiteUpdate.fetchSource = function (url) {
    failCalls++;
    return Promise.reject(new Error('mock 网络错误'));
  };
  addSite('su_net_f', '网络失败站点', 'https://net.example.com/', V1, {
    type: 'js', update: { source: SRC, mode: 'auto', checkedAt: 0 }
  });
  var rf1 = await SiteUpdate.check('su_net_f');
  var uf1 = DB.site('su_net_f').update;
  checks.failReported = !!(rf1 && rf1.ok === false && rf1.code === 'fetch');
  checks.failObservable = uf1.lastResult === 'fail' && uf1.failCount === 1 && !!uf1.error && uf1.nextTryAt > Date.now() && uf1.lastAt > 0;
  var gap1 = uf1.nextTryAt - uf1.lastAt;
  checks.failBackoff30s = Math.abs(gap1 - 30000) < 50;
  var beforeOpen = failCalls;
  var ro = await SiteUpdate.onSiteOpen('su_net_f');
  checks.openSkipsBackoff = !!(ro && ro.skipped === true && ro.reason === 'backoff');
  checks.openNoRequest = failCalls === beforeOpen;
  var ro2 = await SiteUpdate.onSiteOpen('su_net_f');
  checks.openStillNoRequest = failCalls === beforeOpen && !!(ro2 && ro2.backoff !== false);
  checks.logHasLines = logLines.some(function (m) { return m.indexOf('[site-update]') >= 0 && m.indexOf('检查失败') >= 0; });

  /* 4) 指数退避 + 手动检查放行 */
  var rf2 = await SiteUpdate.check('su_net_f');
  var uf2 = DB.site('su_net_f').update;
  var gap2 = uf2.nextTryAt - uf2.lastAt;
  checks.failBackoffGrows = !!(rf2 && rf2.ok === false && uf2.failCount === 2 && gap2 > gap1);
  var manualBefore = failCalls;
  var rm = await SiteUpdate.checkForSite('su_net_f', { force: true, manual: true });
  checks.manualBypassesBackoff = !!(rm && rm.ok === false) && failCalls === manualBefore + 1;
  checks.backoffReasonable = uf2.nextTryAt - Date.now() <= SiteUpdate.FAIL_MAX_MS + 1000;

  /* 5) 恢复成功 → 清空失败状态 */
  SiteUpdate.fetchSource = function (url) {
    return Promise.resolve({ status: 200, url: String(url), ms: 1, headers: { ETag: '"ok"' }, txt: V1, bytes: null });
  };
  var rf3 = await SiteUpdate.check('su_net_f');
  var uf3 = DB.site('su_net_f').update;
  checks.recoveredOk = !!(rf3 && rf3.ok === true);
  checks.recoveredClean = uf3.lastResult === 'current' && uf3.failCount === 0 && uf3.nextTryAt === 0 && uf3.error === '';

  report(checks);
})().catch(function (e) { out({ error: String((e && e.message) || e) + '\\n' + String(e && e.stack || '') }); });
</script>`;

const rows = runHeadless({ inject, tag, htmlName: 'site-update-network.html' });
const r = rows.find(x => x && x.checks) || rows[0];
console.log('site-update-network checks:', JSON.stringify(r && r.checks, null, 2));
if (r && r.error) console.error('page error:', r.error);
const fail = (r && r.checks) ? Object.keys(r.checks).filter(k => !r.checks[k]) : ['no-checks'];
if ((r && r.pass) !== true) {
  console.error('FAIL:', fail.join(', '));
  process.exit(1);
}
console.log('PASS: site-update-network (' + Object.keys(r.checks).length + ' checks)');
