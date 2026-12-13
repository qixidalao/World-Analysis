#!/usr/bin/env node
/* 0.8.1 / 第 1、2 条断言：HTTP 3xx 不当成功 + isEmptyData 纯文字详情不判空。
 * 真起一个本地 HTTP 服务返回 302/500，Engine.run 走真实 fetch（manual redirect），
 * 断言：跟随重定向、finalUrl/status metadata、登录跳转 stage=auth、无 Location 的 302 报错、
 *       空 body 不进解析器、detail 仅有 content/desc/kind 时不判空。
 */
'use strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const enginePath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'engine.js');

let parseCalls = 0;
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: String(detail || '') });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
}

const server = http.createServer(function (req, res) {
  const u = req.url;
  if (u === '/start') {
    res.writeHead(302, { Location: '/login' });
    res.end('');
    return;
  }
  if (u === '/login') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('');
    return;
  }
  if (u === '/jump') {
    res.writeHead(302, { Location: '/page' });
    res.end('');
    return;
  }
  if (u === '/page') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><body id="page">landed</body></html>');
    return;
  }
  if (u === '/content') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><body><article>纯文字正文</article></body></html>');
    return;
  }
  if (u === '/noloc') {
    res.writeHead(302);
    res.end('');
    return;
  }
  if (u === '/boom') {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('server error');
    return;
  }
  res.writeHead(404);
  res.end('nope');
});

function run(script) {
  const calls = [];
  const base = 'http://127.0.0.1:' + server.address().port;
  const sites = {
    t: {
      id: 't', name: 'test', type: 'js', site: base,
      script: "export default { home(){ return " + JSON.stringify(base) + "; }, async parse(url, html){ " +
        "globalThis.__lastParse = { url: url, html: html }; " + script + " } };"
    }
  };
  const ctx = {
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise,
    Error: Error, JSON: JSON, Object: Object, String: String, Number: Number, Array: Array,
    Math: Math, URL: URL, TextDecoder: TextDecoder, TextEncoder: TextEncoder,
    __lastParse: null, __parses: 0
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  ctx.DB = {
    site: function (id) { return sites[id] || null; },
    netCfg: function () { return { mode: 'direct' }; }
  };
  ctx.Log = {
    info: function (m) { calls.push(['info', m]); },
    err: function (m) { calls.push(['err', m]); },
    ok: function (m) { calls.push(['ok', m]); }
  };
  ctx.Net = {
    headersFor: function () { return {}; },
    cfg: function () { return { doh: '' }; },
    config: function () { },
    err: function (code, msg, extra) {
      const e = new Error(msg); e.code = code;
      if (extra) for (const k in extra) e[k] = extra[k];
      return e;
    },
    request: async function (method, u) {
      const r = await fetch(u, { redirect: 'manual' });
      const txt = await r.text();
      const headers = {};
      r.headers.forEach(function (v, k) { headers[k] = v; });
      return { status: r.status, url: u, txt: txt, headers: headers, ms: 1 };
    },
    webFetch: function () { return Promise.reject(new Error('no webview in test')); },
    cookies: function () { return ''; }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(enginePath, 'utf8') + '\n;globalThis.__Engine=Engine;', ctx);
  return { E: ctx.__Engine, ctx: ctx, calls: calls, base: base };
}

(async function () {
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });

  /* A. 302 → /login（空 body）：必须是 stage=auth，且 parse 从未被调用。 */
  {
    const env = run("return { type: 'detail', detail: { content: 'x' } };");
    const res = await env.E.run('t', env.base + '/start');
    check('A1 登录跳转 ok:false', res.ok === false, JSON.stringify(res).slice(0, 160));
    check('A2 stage=auth', res.stage === 'auth', 'stage=' + res.stage);
    check('A3 status/finalUrl', res.status === 200 && /\/login$/.test(res.finalUrl || ''), 'status=' + res.status + ' finalUrl=' + res.finalUrl);
    check('A4 空 body 未进 parse', !env.ctx.__lastParse, 'lastParse=' + JSON.stringify(env.ctx.__lastParse));
  }

  /* B. 302 → 内容页：跟随重定向，解析的是最终页，metadata 带 status/finalUrl。 */
  {
    parseCalls = 0;
    const env = run("globalThis.__parses++; globalThis.__lastParse = { url: url, html: html }; " +
      "return { type: 'detail', detail: { content: '正文' } };");
    const res = await env.E.run('t', env.base + '/jump');
    check('B1 跟随 302 ok:true', res.ok === true, JSON.stringify(res).slice(0, 200));
    check('B2 parse 拿到最终页 html', !!(env.ctx.__lastParse && /landed/.test(env.ctx.__lastParse.html)), JSON.stringify(env.ctx.__lastParse || {}).slice(0, 120));
    check('B3 data.meta.status=200', res.ok && res.data && res.data.meta && res.data.meta.status === 200, JSON.stringify(res.data && res.data.meta));
    check('B4 data.meta.finalUrl=/page', res.ok && res.data && res.data.meta && /\/page$/.test(res.data.meta.finalUrl), JSON.stringify(res.data && res.data.meta));
    check('B5 redirects=1', res.ok && res.data && res.data.meta && res.data.meta.redirects === 1, JSON.stringify(res.data && res.data.meta));
  }

  /* C. 302 无 Location：报 HTTP 错误，不能把空 body 当内容。 */
  {
    const env = run("globalThis.__parses++; return { type: 'detail', detail: { content: 'x' } };");
    const res = await env.E.run('t', env.base + '/noloc');
    check('C1 无 Location 的 302 报错', res.ok === false, JSON.stringify(res).slice(0, 200));
    check('C2 错误提到 302/Location', /302|Location/.test(String(res.error || '')), res.error);
    check('C3 未进 parse', !env.ctx.__lastParse, 'lastParse=' + JSON.stringify(env.ctx.__lastParse));
  }

  /* D. isEmptyData：detail 只有 content / desc / kind 时不得判空。 */
  for (const [label, body] of [
    ['content', "{ type: 'detail', detail: { title: 't', content: '纯文字正文' } }"],
    ['desc', "{ type: 'detail', detail: { title: 't', desc: '一句简介' } }"],
    ['kind', "{ type: 'detail', detail: { title: 't', kind: 'text' } }"]
  ]) {
    const env = run("return " + body + ";");
    const res = await env.E.run('t', env.base + '/content');
    check('D ' + label + ' 详情不判空', res.ok === true && res.data && res.data.type === 'detail', JSON.stringify(res).slice(0, 180));
  }

  /* E. 500 仍然报错（回归，不能因为改 3xx 漏掉 4xx/5xx）。 */
  {
    const env = run("return { type: 'detail', detail: { content: 'x' } };");
    const res = await env.E.run('t', env.base + '/boom');
    check('E1 500 报错', res.ok === false && (res.code === 'http' || /HTTP 500/.test(String(res.error))), JSON.stringify(res).slice(0, 200));
  }

  server.close();
  const fail = results.filter(function (r) { return !r.ok; });
  console.log('\n' + (fail.length ? 'FIX-0811 FAIL (' + fail.length + ')' : 'FIX-0811 PASS (' + results.length + ')'));
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) {
  console.error('FIX-0811 ERROR', e);
  server.close();
  process.exit(1);
});
