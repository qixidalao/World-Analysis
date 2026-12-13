/*
 * nodenet-fetch-cookie.mjs — 块5 断言 1/2/3：
 *   1) 全局 fetch 被接管成 sv.fetch（代理/UA/Cookie/限速一致，原生 fetch 不出网）
 *   2) Cookie 作用域 eTLD+1（www.v2ex.com → edge.v2ex.com 共享会话，第三方不串）
 *   3) 同域 300ms 限速 + 失败重试一次/指数退避 + 403 不重试
 *
 * 用法：node qa/tmp/nodenet-fetch-cookie.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { startBridge, okHtml, ROOT } from './nodenet-harness.mjs';

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
}

const hits = new Map();
function bump(url) {
  const n = (hits.get(url) || 0) + 1;
  hits.set(url, n);
  return n;
}

const bridge = await startBridge({
  onHttp(msg) {
    const u = msg.url;
    const n = bump(u);
    if (u === 'https://mock.example/guard') return okHtml('guard-body', { 'X-Test': '1' });
    if (u === 'https://www.v2ex.com/') return okHtml('<html></html>', { 'set-cookie': 'sid=abc; Path=/; HttpOnly' });
    if (u === 'https://edge.v2ex.com/' || u === 'https://other.example/') return okHtml('ok');
    if (u === 'https://pace.example/a' || u === 'https://pace.example/b') return okHtml('paced');
    if (u === 'https://otherpace.example/a') return okHtml('paced');
    if (u === 'https://retry.example/x') {
      if (n === 1) return { ok: false, code: 'connect', error: 'mock connect refused' };
      return okHtml('retried');
    }
    if (u === 'https://flaky.example/') {
      if (n === 1) return { ok: false, code: 'http', status: 503, error: 'mock 503' };
      return okHtml('flaky-ok');
    }
    if (u === 'https://blocked.example/') return { ok: false, code: 'http', status: 403, error: 'cf 403' };
    if (u === 'https://notfound.example/') return { ok: false, code: 'http', status: 404, error: 'mock 404' };
    return okHtml('fallback');
  },
  onCookies(url) {
    /* 模拟 Java RuntimeBridge 的 eTLD+1 父域补齐：edge 也拿到 www 的浏览器 Cookie */
    if (/v2ex\.com/.test(url)) return { ok: true, cookie: 'browser=1' };
    return { ok: true, cookie: '' };
  },
});

try {
  /* ---------------- 1) 全局 fetch → sv.fetch ---------------- */
  console.log('\n--- 1) 全局 fetch 接管（代理/UA/Cookie） ---');
  const guardSite = `
async function parse(url, html) {
  const g = globalThis.fetch;
  const r = await g('https://mock.example/guard');
  const text = await r.text();
  return {
    title: text,
    items: [], cards: [],
    meta: {
      guard: !!(g && g.__svGuard),
      nativeDisabled: g && g.__nativeFetch === false,
      hadNative: !!(g && g.__nativeFetchPresent),
      status: r.status,
      header: r.headers.get('x-test'),
    },
  };
}
export default { name: 'guard', parse: parse };
`;
  const guard = await bridge.job('parse', {
    siteId: 'guard', url: 'https://mock.example/guard', html: '<main></main>',
    opts: {
      files: { 'index.mjs': guardSite }, entry: 'index.mjs', config: {},
      net: { headers: { Cookie: 'jobcookie=1' }, ua: 'UA-guard', proxy: 'http://proxy.local:7890', timeout: 20 },
    },
  });
  check('全局 fetch 站点 parse ok', guard.ok === true, JSON.stringify(guard.error || {}).slice(0, 300));
  check('await fetch(url) 返回宿主正文', guard.view && guard.view.title === 'guard-body', guard.view && guard.view.title);
  check('fetch 被标记为 sv 守卫', guard.view && guard.view.meta && guard.view.meta.guard === true
    && guard.view.meta.nativeDisabled === true);
  check('宿主记录到 fetch 请求（走 sv.fetch RPC）', hits.get('https://mock.example/guard') === 1, hits.get('https://mock.example/guard'));
  const greq = bridge.state.http.find((r) => r.url === 'https://mock.example/guard');
  check('fetch 自动带站点 UA', greq && greq.ua === 'UA-guard', greq && greq.ua);
  check('fetch 自动带 job Cookie', greq && /jobcookie=1/.test(greq.headers.Cookie || greq.headers.cookie || ''), greq && JSON.stringify(greq.headers));
  check('fetch 自动走配置代理', greq && greq.proxy === 'http://proxy.local:7890', greq && greq.proxy);
  check('原生 fetch 禁用告警进日志', bridge.state.logs.some((l) => /原生 fetch 已被接管/.test(String(l.msg))),
    (bridge.state.logs.find((l) => /原生 fetch/.test(String(l.msg))) || {}).msg);
  /* ---------------- 2) Cookie eTLD+1 ---------------- */
  console.log('\n--- 2) Cookie 作用域 eTLD+1 ---');
  const cookieSite = `
async function parse(url, html) {
  await sv.fetch('https://www.v2ex.com/');
  await sv.fetch('https://edge.v2ex.com/');
  await sv.fetch('https://other.example/');
  return {
    title: 'cookie',
    items: [
      { title: 'etld=' + sv.net.etld1('edge.v2ex.com') },
      { title: 'cc=' + sv.net.etld1('a.b.bbc.co.uk') },
    ],
    cards: [],
  };
}
export default { name: 'cookie', parse: parse };
`;
  const ck = await bridge.job('parse', {
    siteId: 'cookie', url: 'https://www.v2ex.com/', html: '<html></html>',
    opts: { files: { 'index.mjs': cookieSite }, entry: 'index.mjs', config: {}, net: { headers: {}, timeout: 20 } },
  });
  await new Promise((r) => setTimeout(r, 300)); /* 等 Set-Cookie 同步 RPC */
  check('Cookie 站点 parse ok', ck.ok === true, JSON.stringify(ck.error || {}).slice(0, 300));
  check('sv.net.etld1 归一化 sibling 子域', ck.view && ck.view.items[0].title === 'etld=v2ex.com', ck.view && ck.view.items[0].title);
  check('sv.net.etld1 处理多级后缀', ck.view && ck.view.items[1].title === 'cc=bbc.co.uk', ck.view && ck.view.items[1].title);
  const edgeReq = bridge.state.http.find((r) => r.url === 'https://edge.v2ex.com/');
  check('v2ex.com 的 Set-Cookie 带到 edge.v2ex.com', edgeReq && /sid=abc/.test(edgeReq.headers.Cookie || edgeReq.headers.cookie || ''),
    edgeReq && (edgeReq.headers.Cookie || edgeReq.headers.cookie));
  const otherReq = bridge.state.http.find((r) => r.url === 'https://other.example/');
  check('Cookie 不串到第三方域', otherReq && !/sid=abc/.test(otherReq.headers.Cookie || otherReq.headers.cookie || ''),
    otherReq && (otherReq.headers.Cookie || otherReq.headers.cookie));
  check('WebView Cookie（父域补齐）也合并进请求', edgeReq && /browser=1/.test(edgeReq.headers.Cookie || edgeReq.headers.cookie || ''),
    edgeReq && (edgeReq.headers.Cookie || edgeReq.headers.cookie));
  check('Set-Cookie 回写 WebView（cookies-set RPC）',
    bridge.state.cookiesSet.some((x) => /v2ex\.com/.test(x.url) && (x.cookies || []).some((c) => /sid=abc/.test(c))),
    JSON.stringify(bridge.state.cookiesSet).slice(0, 200));

  /* ---------------- 3) 限速 + 重试 + 403 ---------------- */
  console.log('\n--- 3) 按域限速 / 重试退避 / 403 不重试 ---');
  const netSite = `
async function parse(url, html) {
  const t0 = Date.now();
  await sv.fetch('https://pace.example/a');
  await sv.fetch('https://pace.example/b');
  const paceMs = Date.now() - t0;
  const t1 = Date.now();
  await sv.fetch('https://otherpace.example/a');
  const otherMs = Date.now() - t1;
  const t2 = Date.now();
  const rr = await sv.fetch('https://retry.example/x');
  const retryMs = Date.now() - t2;
  const t3 = Date.now();
  const fr = await sv.fetch('https://flaky.example/');
  const flakyMs = Date.now() - t3;
  let e403 = null;
  try { await sv.fetch('https://blocked.example/'); } catch (e) {
    e403 = { code: e.code, status: e.status, noRetry: !!e.noRetry, cloudflare: !!e.cloudflare, message: e.message };
  }
  let e404 = null;
  try { await sv.fetch('https://notfound.example/'); } catch (e) { e404 = { code: e.code, status: e.status }; }
  return {
    title: 'net', items: [], cards: [],
    meta: { paceMs: paceMs, otherMs: otherMs, retryMs: retryMs, flakyMs: flakyMs,
      attempts: rr.attempts, flakyAttempts: fr.attempts, e403: e403, e404: e404,
      minIntervalMs: sv.net.policy.minIntervalMs, retry: sv.net.policy.retry },
  };
}
export default { name: 'net', parse: parse };
`;
  const net = await bridge.job('parse', {
    siteId: 'net', url: 'https://net.example/', html: '<main></main>',
    opts: { files: { 'index.mjs': netSite }, entry: 'index.mjs', config: {}, net: { headers: {}, timeout: 20 } },
  });
  check('网络策略站点 parse ok', net.ok === true, JSON.stringify(net.error || {}).slice(0, 300));
  const m = (net.view && net.view.meta) || {};
  check('同域最小间隔默认 300ms', m.minIntervalMs === 300, m.minIntervalMs);
  check('失败重试次数默认 1', m.retry === 1, m.retry);
  const paceA = bridge.state.http.find((r) => r.url === 'https://pace.example/a');
  const paceB = bridge.state.http.find((r) => r.url === 'https://pace.example/b');
  const gap = paceA && paceB ? paceB.at - paceA.at : -1;
  check('同域两次请求间隔 ≥ 280ms', gap >= 280, gap + 'ms（站点自测 paceMs=' + m.paceMs + '）');
  check('换域不继承限速', m.otherMs != null && m.otherMs < 250, m.otherMs + 'ms');
  check('连接失败自动重试一次后成功', m.attempts === 2, 'attempts=' + m.attempts);
  check('重试带指数退避（≥500ms）', m.retryMs >= 500, m.retryMs + 'ms');
  check('5xx 也重试一次', m.flakyAttempts === 2 && m.flakyMs >= 500, m.flakyAttempts + ' / ' + m.flakyMs + 'ms');
  check('403 不重试（只打一次）', hits.get('https://blocked.example/') === 1, hits.get('https://blocked.example/'));
  check('403 错误带 noRetry/cloudflare 标记', m.e403 && m.e403.status === 403 && m.e403.noRetry === true && m.e403.cloudflare === true,
    JSON.stringify(m.e403));
  check('404 不重试', hits.get('https://notfound.example/') === 1, hits.get('https://notfound.example/'));

  /* ---------------- Java 侧 eTLD+1 Cookie 源码断言 ---------------- */
  console.log('\n--- Java/Node 两侧 eTLD+1 规则同源 ---');
  const rb = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/RuntimeBridge.java'), 'utf8');
  check('RuntimeBridge 有 registrableDomain', /static String registrableDomain\(String host\)/.test(rb));
  check('RuntimeBridge 读取父域 Cookie', /cookieForUrl/.test(rb) && /getCookie\("https:\/\/" \+ etld/.test(rb));
  check('RuntimeBridge 回写补 Domain=eTLD+1', /Domain=" \+ etld/.test(rb) && /__host-/.test(rb));
  const boot = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/node/bootstrap.js'), 'utf8');
  check('bootstrap 有 eTLD+1 CookieJar', /const cookieJar = \{/.test(boot) && /scopes: new Map\(\)/.test(boot));
  check('两侧多级后缀表一致（co.uk/com.cn）', /'co\.uk'|"co\.uk"/.test(rb) && /'co\.uk'/.test(boot));
} finally {
  await bridge.close();
}

console.log('\nRESULT: ' + (fail === 0 ? 'ALL PASS' : 'FAILED') + '  pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
