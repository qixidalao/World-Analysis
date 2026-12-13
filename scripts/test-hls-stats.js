#!/usr/bin/env node
/* CacheIdb.hlsStats 回归（0.6.11 起 HLS 访问只在 js/cache/idb.js）：
   用 fake IndexedDB cursor 在 vm 里加载 cache/idb.js，验证分片条数/字节统计。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'cache', 'idb.js'), 'utf8');

const rows = [{ size: 100 }, { size: 200 }];
const store = {
  openCursor: () => {
    const req = { result: null };
    let i = 0;
    function step() {
      if (i < rows.length) {
        const cur = { value: rows[i++], continue: step };
        req.result = cur;
        if (req.onsuccess) req.onsuccess({ target: { result: cur } });
      } else {
        req.result = null;
        if (req.onsuccess) req.onsuccess({ target: { result: null } });
      }
    }
    setTimeout(step, 0);
    return req;
  }
};
const tx = {
  objectStore: () => store,
  set oncomplete(fn) { setTimeout(fn, 5) },
  set onerror(fn) { }
};
const db = { objectStoreNames: { contains: () => true }, transaction: () => tx };
const rq = {
  result: db,
  set onupgradeneeded(fn) { },
  set onerror(fn) { },
  set onsuccess(fn) { setTimeout(fn, 0) }
};
const fakeIdb = { open: () => rq };
const sandbox = {
  window: { indexedDB: fakeIdb },
  indexedDB: fakeIdb,
  Blob: Blob,
  setTimeout: setTimeout,
  console: console,
  Promise: Promise
};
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
