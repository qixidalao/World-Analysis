#!/usr/bin/env node
/* CacheIdb.hlsClear 回归（0.7.0 起 HLS 落盘在 Kotlin，idb.js 只做 Native 适配）：
   在 vm 里加载 cache/idb.js，验证 hlsClear 调的是 Native cacheClearKind('hls')。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'cache', 'idb.js'), 'utf8');

const calls = [];
const native = {
  available: () => true,
  clearKind: (k) => { calls.push(String(k)); return { ok: true, removed: 3, gen: 9 }; },
  gen: () => 9
};
const sandbox = { window: { CacheNative: native }, Blob: Blob, setTimeout: setTimeout, Promise: Promise, console: console };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'idb.js' });
const Idb = sandbox.window.CacheIdb;
if (!Idb || typeof Idb.hlsClear !== 'function') { console.log('CLEAR HLS FAIL extract'); process.exit(1); }
Idb.hlsClear().then((n) => {
  const ok = n === 3 && calls.length === 1 && calls[0] === 'hls';
  console.log(ok ? 'CLEAR HLS PASS' : 'CLEAR HLS FAIL n=' + n + ' calls=' + JSON.stringify(calls));
  process.exit(ok ? 0 : 1);
}).catch((e) => { console.log('CLEAR HLS FAIL', e); process.exit(1); });
