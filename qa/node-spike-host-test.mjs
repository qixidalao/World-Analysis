#!/usr/bin/env node
/*
 * node-spike-host-test.mjs — 在 PC 上用真实 Node 18.20.4 跑一遍 bootstrap.js，
 * 模拟 Java 侧的 loopback 桥（握手 + job + 宿主 RPC），验证：
 *   1) bootstrap.js 在 Node 18 上可加载、require fs/path/http/crypto/child_process/worker_threads 正常；
 *   2) 读 App 私有目录（临时目录模拟）、读真实 HTML 样例；
 *   3) node-html-parser / linkedom 都能解析真实样例并计数；
 *   4) 站点脚本 rou.site.js（ESM）以 DOMParser=linkedom 执行 parse(url, html) 返回 JSON。
 *
 * 用法：
 *   node qa/node-spike-host-test.mjs --assets build/node/assets/node [--out qa/node-spike-host.log]
 * 用 Node 18.20.4 跑最有说服力（与 libnode 同版本）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

function argOf(name, dflt) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}

const ASSETS = path.resolve(argOf('--assets', path.join(ROOT, 'build/node/assets/node')));
const OUT = argOf('--out', '');
const lines = [];
function log(s) { lines.push(s); console.log(s); }
let failed = 0;
function check(name, cond, detail) {
  const line = (cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')');
  log(line);
  if (!cond) failed++;
  return !!cond;
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

if (!fs.existsSync(ASSETS)) {
  console.error('缺少 assets 目录: ' + ASSETS + '\n先跑 scripts/node_prep.ps1');
  process.exit(2);
}
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rou-node-spike-'));
const root = path.join(work, 'node-runtime');
copyTree(ASSETS, root);

const TOKEN = 'spike-token-' + Date.now().toString(36);
const pending = new Map();
let jobSeq = 0;
let hello = null;
let client = null;
let child = null;
let server = null;

function send(obj) {
  if (!client || client.destroyed) throw new Error('bridge 未连接');
  client.write(JSON.stringify(obj) + '\n');
}

function job(op, extra) {
  const id = 'j' + (++jobSeq);
  const p = new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('job 超时: ' + op)); }
    }, 90000);
  });
  send(Object.assign({ t: 'job', id, op }, extra || {}));
  return p;
}

server = net.createServer((sock) => {
  client = sock;
  sock.setEncoding('utf8');
  let buf = '';
  sock.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (e) { log('      [bad json] ' + line.slice(0, 120)); continue; }
      if (msg.t === 'hello') {
        hello = msg;
        log('PASS  hello: node=' + msg.node + ' v8=' + (msg.v8 || '?') + ' abi=' + msg.abi
          + ' pid=' + msg.pid + ' cwd=' + msg.cwd);
        if (!check('握手令牌匹配', msg.token === TOKEN)) { finish(1); return; }
      } else if (msg.t === 'log') {
        log('      [node ' + msg.level + '] ' + String(msg.msg).slice(0, 240));
      } else if (msg.t === 'rpc') {
        if (msg.op === 'info') {
          send({
            t: 'rpc-result', id: msg.id, ok: true,
            data: { abi: 'host-x64', filesDir: root, cacheDir: os.tmpdir(), sdk: 'n/a', model: 'host', pid: process.pid },
          });
        } else {
          send({ t: 'rpc-result', id: msg.id, ok: false, error: 'harness 未模拟: ' + msg.op });
        }
      } else if (msg.t === 'result') {
        const r = pending.get(msg.id);
        if (r) { pending.delete(msg.id); r(msg); }
      }
    }
  });
  sock.on('error', () => { });
});

function waitHello(ms) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const iv = setInterval(() => {
      if (hello || Date.now() - t0 > ms) { clearInterval(iv); resolve(!!hello); }
    }, 50);
  });
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  log('# 宿主(bridge) 127.0.0.1:' + port + '  assets=' + ASSETS);
  log('# node=' + process.version + ' exe=' + process.execPath);

  child = spawn(process.execPath, [
    path.join(root, 'bootstrap.js'),
    '--port', String(port),
    '--token', TOKEN,
    '--root', root,
    '--abi', 'host-x64',
    '--runtime-version', 'host-test',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (b) => log('      [stdout] ' + String(b).trim().slice(0, 300)));
  child.stderr.on('data', (b) => log('      [stderr] ' + String(b).trim().slice(0, 300)));
  child.on('exit', (code) => log('      [child exit] ' + code));

  if (!await waitHello(30000)) {
    log('FAIL  30s 内没有 hello');
    return finish(1);
  }

  /* --- job 1: selftest --- */
  log('');
  log('--- job: selftest ---');
  const st = await job('selftest');
  if (!st.ok) {
    check('selftest 返回 ok', false, JSON.stringify(st.error).slice(0, 300));
  } else {
    for (const c of (st.data.checks || [])) check(c.name, c.ok, c.value);
    const host = st.data.host || {};
    check('宿主 RPC info（Node→Java 方向）', host.filesDir === root, host.filesDir);
  }

  /* --- job 2: demo --- */
  log('');
  log('--- job: demo（真实 HTML + 站点脚本） ---');
  const demo = await job('demo', {
    htmlPath: 'samples/rou-home.html',
    scriptPath: 'sites/site.mjs',
    url: 'https://rou.video/home',
    selector: 'main a[href^="/v/"]',
  });
  if (!demo.ok) {
    check('demo 返回 ok', false, JSON.stringify(demo.error).slice(0, 500));
  } else {
    const s = demo.data.steps || {};
    const nhp = s.nhp || {};
    const dom = s.linkedom || {};
    const site = s.site || {};
    log('      nhp      : selector=' + nhp.selector + ' count=' + nhp.count + ' ms=' + nhp.ms + ' html=' + nhp.htmlBytes + 'B');
    log('      linkedom : count=' + dom.count + ' ms=' + dom.ms + ' title=' + JSON.stringify(dom.title || ''));
    log('      site     : ' + JSON.stringify(site.summary || {}).slice(0, 500));
    check('node-html-parser 解析出条目 > 0', nhp.count > 0, nhp.count);
    check('linkedom 与 node-html-parser 计数一致', dom.count === nhp.count, dom.count + ' vs ' + nhp.count);
    check('站点脚本 parse() 返回 home/list', ['home', 'list'].indexOf((site.summary || {}).type) >= 0, (site.summary || {}).type);
    check('站点脚本解析出条目 > 0', (site.summary || {}).items > 0, (site.summary || {}).items);
    log('      demo 总耗时=' + demo.data.ms + 'ms');
    if (OUT) {
      fs.writeFileSync(OUT + '.json', JSON.stringify({ nhp: nhp.count, dom: dom.count, site: site.summary, ms: demo.data.ms }, null, 2), 'utf8');
    }
  }

  try { send({ t: 'job', id: 'j-exit', op: 'exit' }); } catch (e) { }
  await new Promise((r) => setTimeout(r, 300));
  return finish(failed === 0 ? 0 : 1);
}

function finish(code) {
  log('');
  log(code === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ' checks)'));
  if (OUT) {
    fs.writeFileSync(OUT, lines.join('\n') + '\n', 'utf8');
    log('# 日志已写 ' + OUT);
  }
  try { if (child) child.kill(); } catch (e) { }
  try { if (server) server.close(); } catch (e) { }
  setTimeout(() => process.exit(code), 150);
}

main().catch((e) => {
  log('FAIL  harness 异常: ' + ((e && e.stack) || e));
  finish(1);
});
