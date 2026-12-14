#!/usr/bin/env node
// site-update-node.mjs —— Node 原生运行时的 sv.site 同名校验/写入桥（docs/SITE-UPDATE.md）
//
// 断言：
//   1) sv.site.updateInfo() 读到引擎带进来的站点配置（from='config'、source/mode/hash 一致）
//   2) sv.site.checkUpdate() 走条件请求：304 时不下载；200 时返回 {hasUpdate,latestHash}
//   3) sv.site.applyUpdate() 写 pending 文件（<sandbox>/home/site-update/<id>.json），
//      WebView 的 SiteUpdate.consumePending 会把它落库并同步到站点配置
//   4) sv.site.update({source,mode}) 写 patch pending，from 变 'api'，返回 {ok,value}
//
// 用真实 bootstrap.js（真 Node）+ 本进程模拟 Java 侧 loopback 桥；不需要 node_prep / libnode。
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(path.dirname(HERE));
const ASSETS_NODE = path.join(ROOT, 'app/src/main/assets/node');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-site-update-node-'));
const runtimeRoot = path.join(work, 'node');
const sandbox = path.join(work, 'files');
fs.mkdirSync(runtimeRoot, { recursive: true });
fs.mkdirSync(sandbox, { recursive: true });
for (const f of ['bootstrap.js', 'sanitize.js']) {
  fs.copyFileSync(path.join(ASSETS_NODE, f), path.join(runtimeRoot, f));
}

const sha = (s) => 'sha256:' + crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const V1 = 'export default { name: "Node站点", parse(url, html) { return { cards: [] }; } };';
const V2 = 'export default { name: "Node站点", parse(url, html) { return { cards: [{ title: "v2" }] }; } };';
const H1 = sha(V1), H2 = sha(V2);

let checks = 0, failed = 0;
function check(name, cond, detail) {
  checks++;
  if (!cond) failed++;
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + String(detail).slice(0, 200) + ')'));
}

let client = null;
let hello = null;
let jobSeq = 0;
const pending = new Map();
const httpLog = [];
let httpHandler = null;

const server = net.createServer((sock) => {
  client = sock;
  sock.setEncoding('utf8');
  let buf = '';
  sock.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (e) { continue; }
      if (msg.t === 'hello') { hello = msg; continue; }
      if (msg.t === 'rpc') {
        if (msg.op === 'http') {
          httpLog.push({ url: msg.url, headers: msg.headers || {} });
          const r = httpHandler ? httpHandler(msg) : { ok: false, error: 'no handler' };
          send(Object.assign({ t: 'rpc-result', id: msg.id }, r));
        } else if (msg.op === 'info') {
          send({ t: 'rpc-result', id: msg.id, ok: true, data: { abi: 'host-x64', filesDir: sandbox, sdk: 'host', pageSize: 4096 } });
        } else {
          send({ t: 'rpc-result', id: msg.id, ok: true });
        }
        continue;
      }
      if (msg.t === 'result') {
        const r = pending.get(msg.id);
        if (r) { pending.delete(msg.id); r(msg); }
      }
    }
  });
  sock.on('error', () => { });
});

function send(obj) { if (client && !client.destroyed) client.write(JSON.stringify(obj) + '\n'); }
function job(op, extra) {
  const id = 'j' + (++jobSeq);
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('job timeout ' + op)); } }, 30000);
    send(Object.assign({ t: 'job', id, op }, extra || {}));
  });
}

const pendingFile = (id) => path.join(sandbox, 'home', 'site-update', id + '.json');
function readPending(id) {
  try { return JSON.parse(fs.readFileSync(pendingFile(id), 'utf8')); } catch (e) { return null; }
}

const PROBE = `
export default {
  async parse(url, html) {
    const info = await sv.site.updateInfo();
    const chk = await sv.site.checkUpdate();
    const applied = await sv.site.applyUpdate();
    const info2 = await sv.site.updateInfo();
    return { title: 'probe', cards: [], probe: { info: info, chk: chk, applied: applied, info2: info2 } };
  }
};
`;

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const child = spawn(process.execPath, [
    path.join(runtimeRoot, 'bootstrap.js'), '--port', String(port), '--token', 'tok-site-update',
    '--root', runtimeRoot, '--sandbox', sandbox, '--abi', 'host-x64', '--runtime-version', 'test'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', (b) => console.log('      [stderr] ' + String(b).trim().slice(0, 300)));
  const t0 = Date.now();
  while (!hello && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
  check('hello 握手', !!hello);

  /* 服务器：第一轮 200 全量；第二轮 304（带 If-None-Match） */
  httpHandler = (msg) => {
    const h = msg.headers || {};
    if (h['If-None-Match'] === '"n1"') {
      return { ok: true, status: 304, url: msg.url, ms: 1, headers: { ETag: '"n1"' }, bodyB64: '' };
    }
    return {
      ok: true, status: 200, url: msg.url, ms: 1,
      headers: { ETag: '"n1"', 'Last-Modified': 'Tue, 02 Jan 2024 00:00:00 GMT', 'Content-Type': 'text/javascript' },
      bodyB64: Buffer.from(V2, 'utf8').toString('base64')
    };
  };

  const siteUpdate = { source: 'https://cdn.example.com/node.js', mode: 'prompt', from: 'config', hash: H1, checkedAt: 0, latest: '', latestHash: '', pending: false, etag: '', lastMod: '' };
  const res = await job('parse', {
    siteId: 'ns1', url: 'https://node.example.com/', html: '<main></main>',
    opts: { files: { 'index.mjs': PROBE }, entry: 'index.mjs', config: {}, net: { headers: {}, ua: '' }, siteUpdate: siteUpdate }
  });
  check('Node job ok', res.ok === true, JSON.stringify(res.error || {}).slice(0, 200));
  const p = (res.view && res.view.probe) || {};
  check('sv.site.updateInfo 读到站点配置', !!(p.info && p.info.from === 'config' && p.info.source === siteUpdate.source && p.info.hash === H1), JSON.stringify(p.info));
  check('sv.site.checkUpdate 返回 hasUpdate/latestHash', !!(p.chk && p.chk.ok === true && p.chk.hasUpdate === true && p.chk.latestHash === H2), JSON.stringify(p.chk));
  check('sv.site.applyUpdate ok', !!(p.applied && p.applied.ok === true && p.applied.updated === true && p.applied.hash === H2), JSON.stringify(p.applied));
  check('updateInfo 反映新 hash', !!(p.info2 && p.info2.hash === H2), JSON.stringify(p.info2));
  const pf = readPending('ns1');
  check('pending 文件写到 sandbox/home/site-update', !!pf, pendingFile('ns1'));
  check('pending.apply = 新脚本 + hash', !!(pf && pf.apply && pf.apply.script === V2 && pf.apply.hash === H2), pf && JSON.stringify(pf.apply).slice(0, 120));
  check('请求带 UA 与条件头（首轮无条件）', httpLog.length === 1 && /SourceVerse/i.test(String(httpLog[0].headers['User-Agent'] || httpLog[0].headers['user-agent'] || '')), JSON.stringify(httpLog[0] && httpLog[0].headers).slice(0, 160));

  /* 第二轮：站点配置里已有 etag → 304，不落新内容 */
  fs.rmSync(pendingFile('ns1'), { force: true });
  httpLog.length = 0;
  const res2 = await job('parse', {
    siteId: 'ns1', url: 'https://node.example.com/', html: '<main></main>',
    opts: {
      files: { 'index.mjs': 'export default { async parse(u,h){ return { title: "p2", cards: [], r: await sv.site.checkUpdate() }; } };' },
      entry: 'index.mjs', config: {}, net: { headers: {}, ua: '' },
      siteUpdate: Object.assign({}, siteUpdate, { etag: '"n1"', hash: H2, latestHash: H2, checkedAt: 1 })
    }
  });
  check('第二轮 job ok', res2.ok === true, JSON.stringify(res2.error || {}).slice(0, 160));
  check('304 不下载（notModified + 没有 apply）', !!(res2.view && res2.view.r && res2.view.r.notModified === true), JSON.stringify(res2.view && res2.view.r));
  check('第二轮带 If-None-Match', httpLog.length === 1 && httpLog[0].headers['If-None-Match'] === '"n1"', JSON.stringify(httpLog[0] && httpLog[0].headers));
  const pf2 = readPending('ns1');
  check('304 只写 checkedAt patch', !!(pf2 && pf2.patch && pf2.patch.checkedAt > 0 && !pf2.apply), JSON.stringify(pf2));

  /* 第三轮：sv.site.update() 写 patch，from='api' */
  fs.rmSync(pendingFile('ns1'), { force: true });
  const res3 = await job('parse', {
    siteId: 'ns2', url: 'https://node.example.com/', html: '<main></main>',
    opts: {
      files: { 'index.mjs': 'export default { async parse(u,h){ const ret = await sv.site.update({ source: "https://cdn.example.com/new.js", mode: "auto" }); const info = await sv.site.updateInfo(); return { title: "p3", cards: [], ret: ret, info: info }; } };' },
      entry: 'index.mjs', config: {}, net: { headers: {}, ua: '' }, siteUpdate: Object.assign({}, siteUpdate, { checkedAt: 0 })
    }
  });
  check('第三轮 job ok', res3.ok === true, JSON.stringify(res3.error || {}).slice(0, 160));
  check('update 返回 {ok,value}', !!(res3.view && res3.view.ret && res3.view.ret.ok === true && res3.view.ret.value && res3.view.ret.value.from === 'api'), JSON.stringify(res3.view && res3.view.ret));
  check('update 后 updateInfo from=api', !!(res3.view && res3.view.info && res3.view.info.from === 'api' && res3.view.info.source === 'https://cdn.example.com/new.js' && res3.view.info.mode === 'auto'), JSON.stringify(res3.view && res3.view.info));
  const pf3 = readPending('ns2');
  check('patch pending 文件', !!(pf3 && pf3.patch && pf3.patch.source === 'https://cdn.example.com/new.js' && pf3.patch.mode === 'auto'), pf3 && JSON.stringify(pf3.patch));

  try { child.kill(); } catch (e) { }
  server.close();
  console.log('');
  console.log(failed === 0 ? 'PASS: site-update-node (' + checks + ' checks)' : 'FAIL: site-update-node (' + failed + '/' + checks + ')');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error('FAIL harness: ' + ((e && e.stack) || e)); process.exit(1); });
