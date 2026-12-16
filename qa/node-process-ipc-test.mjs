#!/usr/bin/env node
/*
 * node-process-ipc-test.mjs — 独立 :node 进程的「重启 Node = 换一个 OS 进程」主机侧验证。
 *
 * 用真实 Node 子进程跑 bootstrap.js，主进程侧启动 TCP server（模拟 NodeRuntime 的
 * 数据面：127.0.0.1 + JSON-Lines + 每代新 token），然后：
 *   1) 子进程 A 连接 → hello 带 token/pid → selftest job ok；
 *   2) SIGKILL 子进程 A（模拟 Node 崩溃/process.exit）→ server 侧连接关闭但 server 存活；
 *   3) 同一端口 + 新 token 拉起子进程 B（模拟主进程绑定新的 :node 进程）→ 新 pid、
 *      selftest job ok；证明「重启 Node 不需要重启 App/控制器进程」；
 *   4) 旧 token 的连接被拒绝（hello token 校验），不影响新代。
 *
 * 说明：这里模拟的是数据面协议与重启流程；Binder/Messenger 控制面、Android Service
 * 生命周期由真机步骤验证（见 qa/HANDOFF-NODE-ISOLATION.md）。
 *
 * 用法：node qa/node-process-ipc-test.mjs [--assets build/node/assets/node]
 */
import fs from 'node:fs';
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
if (!fs.existsSync(path.join(ASSETS, 'bootstrap.js'))) {
  console.error('缺少 assets: ' + ASSETS + '\n先跑 scripts/node_prep.ps1');
  process.exit(2);
}
const NODE = [
  process.env.SV_NODE || '',
  'C:/Users/one/apkdev/node-runtime/node18/node.exe',
].find((p) => p && fs.existsSync(p)) || process.execPath;

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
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
const workBase = path.join(ROOT, 'build', 'qa-node-ipc');
fs.mkdirSync(workBase, { recursive: true });
const work = fs.mkdtempSync(path.join(workBase, 'run-'));
const runtimeRoot = path.join(work, 'node-runtime');
const sandbox = path.join(work, 'files');
copyTree(ASSETS, runtimeRoot);
fs.mkdirSync(sandbox, { recursive: true });

let expectedToken = '';
let currentSock = null;
let openConnections = 0;
let connectionSeq = 0;
const helloWaiters = [];
const hellos = [];
const closedWaits = [];
const cache = new Map();
const pending = new Map();
let jobSeq = 0;
let rejectedHellos = 0;

const server = net.createServer((sock) => {
  const connId = ++connectionSeq;
  openConnections++;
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
      try { msg = JSON.parse(line); } catch (e) { continue; }
      if (msg.t === 'hello') {
        if (msg.token !== expectedToken) {
          rejectedHellos++;
          sock.destroy();
          return;
        }
        hellos.push(msg);
        currentSock = sock;
        while (helloWaiters.length) helloWaiters.shift()(msg);
        continue;
      }
      if (msg.t === 'log') continue;
      if (msg.t === 'rpc') {
        const reply = (obj) => {
          try { sock.write(JSON.stringify(Object.assign({ t: 'rpc-result', id: msg.id }, obj)) + '\n'); } catch (e) { }
        };
        if (msg.op === 'info') {
          reply({ ok: true, data: { abi: 'host-x64', filesDir: sandbox, cacheDir: work, sdk: 'host', model: 'host', pageSize: 4096, runtimeVersion: 'host-test' } });
        } else if (msg.op === 'cache-get') {
          const v = cache.get(msg.key);
          reply(v == null ? { ok: true, hit: false } : { ok: true, hit: true, body: v, b64: false });
        } else if (msg.op === 'cache-set') {
          cache.set(msg.key, msg.body);
          reply({ ok: true });
        } else if (msg.op === 'cache-del') {
          cache.delete(msg.key);
          reply({ ok: true });
        } else if (msg.op === 'log' || msg.op === 'app') {
          reply({ ok: true });
        } else {
          reply({ ok: false, error: 'mock 未实现 RPC: ' + msg.op });
        }
        continue;
      }
      if (msg.t === 'result') {
        const r = pending.get(msg.id);
        if (r) { pending.delete(msg.id); r(msg); }
      }
    }
  });
  const onClose = () => {
    openConnections--;
    if (currentSock === sock) currentSock = null;
    for (const id of Array.from(pending.keys())) {
      /* 只拒绝属于本连接的结果；简单实现：子进程崩溃时清空所有 pending */
      const r = pending.get(id);
      pending.delete(id);
      r({ ok: false, _closed: true, error: { stage: 'runtime', message: 'Node 连接关闭' } });
    }
    while (closedWaits.length) closedWaits.shift()();
  };
  sock.on('close', onClose);
  sock.on('error', () => { });
});

function waitHello(ms) {
  if (hellos.length) return Promise.resolve(hellos[hellos.length - 1]);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待 hello 超时')), ms);
    helloWaiters.push((h) => { clearTimeout(timer); resolve(h); });
  });
}
function waitNoConnections(ms) {
  if (openConnections === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待连接关闭超时')), ms);
    closedWaits.push(() => { clearTimeout(timer); resolve(); });
  });
}
function spawnNode(token) {
  const child = spawn(NODE, [
    path.join(runtimeRoot, 'bootstrap.js'),
    '--port', String(server.address().port),
    '--token', token,
    '--root', runtimeRoot,
    '--abi', 'host-x64',
    '--runtime-version', '18.20.4-4',
    '--sandbox', sandbox,
  ], { cwd: runtimeRoot, stdio: ['ignore', 'ignore', 'ignore'] });
  child._exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  return child;
}
function startChild(token) {
  expectedToken = token;
  return spawnNode(token);
}
function send(obj) {
  if (!currentSock || currentSock.destroyed) throw new Error('没有活动连接');
  currentSock.write(JSON.stringify(obj) + '\n');
}
function job(op, extra, timeoutMs = 30000) {
  const id = 'j' + (++jobSeq);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { if (pending.delete(id)) reject(new Error('job 超时: ' + op)); }, timeoutMs);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    send(Object.assign({ t: 'job', id, op }, extra || {}));
  });
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  /* 1) 子进程 A */
  const childA = startChild('tok-A-' + Date.now());
  const hA = await waitHello(30000);
  check('子进程 A hello 带 token 与 pid', hA.token === expectedToken && hA.pid > 0, 'pid=' + hA.pid);
  const sA = await job('selftest');
  check('子进程 A selftest job ok', sA.ok === true, JSON.stringify(sA.error || {}).slice(0, 160));

  /* 2) SIGKILL：模拟 Node 崩溃/process.exit；server 宿主进程保持存活 */
  const exitA = childA._exited;
  childA.kill('SIGKILL');
  const exited = await exitA;
  check('子进程 A 被 SIGKILL 后退出', exited.signal === 'SIGKILL' || exited.code !== 0, JSON.stringify(exited));
  await waitNoConnections(10000);
  check('连接关闭但 TCP server 仍存活', openConnections === 0 && server.listening);

  /* 3) 同端口 + 新 token 拉起子进程 B（模拟 :node 新进程） */
  hellos.length = 0;
  const childB = startChild('tok-B-' + Date.now());
  const hB = await waitHello(30000);
  check('子进程 B 使用新 token 握手', hB.token === expectedToken && hB.token !== hA.token, hB.token.slice(0, 12));
  check('新 Node 进程 pid 不同于旧进程', hB.pid !== hA.pid, 'A=' + hA.pid + ' B=' + hB.pid);
  const sB = await job('selftest');
  check('重启后的子进程 B selftest job ok', sB.ok === true, JSON.stringify(sB.error || {}).slice(0, 160));

  /* 4) 旧 token 连接被拒（新代 token 已生效） */
  rejectedHellos = 0;
  const childC = spawnNode('tok-WRONG-' + Date.now());
  await new Promise((r) => setTimeout(r, 500));
  check('旧/错误 token 的 hello 被拒绝', rejectedHellos >= 1, 'rejected=' + rejectedHellos);
  const sB2 = await job('selftest');
  check('错误 token 的连接不影响当前 Node 进程 B', sB2.ok === true, JSON.stringify(sB2.error || {}).slice(0, 160));
  if (childC && !childC.killed) childC.kill('SIGKILL');
  if (childB && !childB.killed) childB.kill('SIGKILL');
  server.close();
  /* 给 server 一点时间关闭 */
  await new Promise((r) => setTimeout(r, 100));
}

main().catch((e) => {
  check('IPC 测试异常', false, String(e && e.stack || e).slice(0, 500));
}).finally(() => {
  try { server.close(); } catch (e) { }
  console.log('');
  console.log(failed === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ')'));
  process.exit(failed === 0 ? 0 : 1);
});
