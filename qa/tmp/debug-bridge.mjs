#!/usr/bin/env node
/* 临时调试桥：只跑 svcap job，打印全部 rpc / stderr。 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const WT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const root = path.join(WT, 'build/node/assets/node');
const work = path.join(WT, 'build/qa-debug');
fs.mkdirSync(work, { recursive: true });
const sandbox = path.join(work, 'files');
fs.mkdirSync(sandbox, { recursive: true });
const NODE = 'C:/Users/one/apkdev/node-runtime/node18/node.exe';

const TOKEN = 'dbg';
let client = null;
const server = net.createServer((sock) => {
  client = sock;
  sock.setEncoding('utf8');
  let buf = '';
  sock.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      console.log('[<-]', JSON.stringify(msg).slice(0, 300));
      if (msg.t === 'rpc') {
        let reply;
        if (msg.op === 'info') reply = { ok: true, data: { filesDir: sandbox, pageSize: 4096 } };
        else if (msg.op === 'http') reply = { ok: true, status: 200, url: msg.url, ms: 1, headers: {}, bodyB64: Buffer.from('{"value":"from-host"}').toString('base64') };
        else if (msg.op === 'cache-get') reply = { ok: true, hit: false };
        else if (msg.op === 'cache-set') reply = { ok: true };
        else if (msg.op === 'cache-del') reply = { ok: true };
        else if (msg.op === 'app') reply = { ok: true };
        else if (msg.op === 'cookies') reply = { ok: false, error: 'harness 未模拟: cookies' };
        else reply = { ok: false, error: 'unhandled ' + msg.op };
        client.write(JSON.stringify(Object.assign({ t: 'rpc-result', id: msg.id }, reply)) + '\n');
      }
    }
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const child = spawn(NODE, [path.join(root, 'bootstrap.js'), '--port', String(port), '--token', TOKEN, '--root', root, '--sandbox', sandbox, '--abi', 'host-x64', '--runtime-version', 'dbg'], { stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', (b) => process.stdout.write('[out] ' + b));
child.stderr.on('data', (b) => process.stdout.write('[err] ' + b));
await new Promise((r) => setTimeout(r, 1200));
const site = `async function parse(url, html) {
  const f = await sv.fetch('https://mock/api');
  const obj = f.json();
  await sv.cache.set('k1', 'cache-v1', { kind: 'page', ttlSec: 30 });
  const cv = await sv.cache.get('k1');
  await sv.cache.del('k1');
  sv.fs.write('sub/out.txt', 'fs-v1');
  const fv = sv.fs.read('sub/out.txt');
  sv.log('host-cap-ok', 'warn');
  sv.app.toast('from-site');
  const info = await sv.info();
  return { type: 'list', title: obj.value, items: [{ title: cv, url: 'x' }, { title: fv, url: 'y' }], stats: { filesDir: info.filesDir }, cards: [] };
}
export default { name: 'svcap', parse: parse };`;
client.write(JSON.stringify({ t: 'job', id: 'j1', op: 'parse', siteId: 'svcap', url: 'https://cap.example/', html: '<main></main>', opts: { files: { 'index.mjs': site }, entry: 'index.mjs', config: {}, net: { headers: { Cookie: 'a=b' } } } }) + '\n');
setTimeout(() => { child.kill(); server.close(); process.exit(0); }, 12000);
