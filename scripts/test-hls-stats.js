#!/usr/bin/env node
/* CacheClear.hlsStats 回归（0.6.10 起 HLS 统计从 settings-storage 搬到 cache-clear.js）：
   用 fake IndexedDB cursor 在 vm 里加载 cache-clear.js，只验证分片条数/字节统计。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'cache-clear.js'), 'utf8');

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
const db = { objectStoreNames: { contains: () => true }, transaction: () => tx, close: () => { } };
const rq = {
  result: db,
  set onupgradeneeded(fn) { },
  set onerror(fn) { },
  set onsuccess(fn) { setTimeout(fn, 0) }
};

const sandbox = {
  window: { indexedDB: { open: () => rq } },
  indexedDB: { open: () => rq },
  Blob: Blob,
  setTimeout: setTimeout,
  console: console,
  Promise: Promise
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'cache-clear.js' });

const CacheClear = sandbox.window.CacheClear;
if (!CacheClear || typeof CacheClear.hlsStats !== 'function') {
  console.log('HLS STATS FAIL extract');
  process.exit(1);
}
CacheClear.hlsStats().then((r) => {
  const ok = r.count === 2 && r.bytes === 300;
  console.log(ok ? 'HLS STATS PASS' : 'HLS STATS FAIL ' + JSON.stringify(r));
  process.exit(ok ? 0 : 1);
}).catch((e) => { console.log('HLS STATS FAIL', e); process.exit(1); });
