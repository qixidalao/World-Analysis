#!/usr/bin/env node
/* CacheClear.hlsClear 回归（0.6.10 起 HLS 清空从 settings-storage 搬到 cache-clear.js）：
   用 fake IndexedDB 在 vm 里加载 cache-clear.js，验证 clear 事务真的清 store。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'cache-clear.js'), 'utf8');

let cleared = false;
const db = {
  objectStoreNames: { contains: () => true },
  close: () => { },
  transaction: () => ({
    objectStore: () => ({ clear: () => { cleared = true; } }),
    set oncomplete(fn) { setTimeout(fn, 0); },
    set onerror(fn) { }
  })
};
const rq = { result: db, set onupgradeneeded(fn) { }, set onerror(fn) { }, set onsuccess(fn) { setTimeout(fn, 0); } };
const fakeIdb = { open: () => rq };
const sandbox = { window: { indexedDB: fakeIdb }, indexedDB: fakeIdb, Blob: Blob, setTimeout: setTimeout, Promise: Promise, console: console };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'cache-clear.js' });
const CacheClear = sandbox.window.CacheClear;
if (!CacheClear || typeof CacheClear.hlsClear !== 'function') { console.log('CLEAR HLS FAIL extract'); process.exit(1); }
CacheClear.hlsClear().then((n) => {
  const ok = n === 1 && cleared;
  console.log(ok ? 'CLEAR HLS PASS' : 'CLEAR HLS FAIL n=' + n + ' cleared=' + cleared);
  process.exit(ok ? 0 : 1);
}).catch((e) => { console.log('CLEAR HLS FAIL', e); process.exit(1); });
