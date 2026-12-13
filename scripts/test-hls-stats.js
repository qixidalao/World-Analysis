#!/usr/bin/env node
/* CacheIdb.hlsStats 回归（0.7.0 起 HLS 落盘在 Kotlin）：
   在 vm 里加载 cache/idb.js，验证 hlsStats 从 Native cacheStats().byKind.hls 取数。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'cache', 'idb.js'), 'utf8');

const native = {
  available: () => true,
  gen: () => 1,
  stats: () => ({ totalBytes: 300, entries: 2, byKind: { hls: { entries: 2, bytes: 300 } } })
};
const sandbox = { window: { CacheNative: native }, Blob: Blob, setTimeout: setTimeout, console: console, Promise: Promise };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'idb.js' });

const Idb = sandbox.window.CacheIdb;
if (!Idb || typeof Idb.hlsStats !== 'function') { console.log('HLS STATS FAIL extract'); process.exit(1); }
Idb.hlsStats().then((r) => {
  const ok = r.count === 2 && r.bytes === 300;
  console.log(ok ? 'HLS STATS PASS' : 'HLS STATS FAIL ' + JSON.stringify(r));
  process.exit(ok ? 0 : 1);
}).catch((e) => { console.log('HLS STATS FAIL', e); process.exit(1); });
