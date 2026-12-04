#!/usr/bin/env node
/* settings-storage.clearHlsSegments 回归：抽取方法体，用 fake IndexedDB 验证 clear。 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'pages', 'settings-storage.js'), 'utf8');
const m = src.match(/function clearHlsSegments\(\) \{([\s\S]*?)\n  \}/);
if (!m) { console.log('FAIL extract'); process.exit(1); }
const make = new Function('indexedDB', 'setTimeout', 'return function(){' + m[1] + '}');

let cleared = false;
const db = {
  objectStoreNames: { contains: () => true },
  transaction: () => ({
    objectStore: () => ({ clear: () => { cleared = true } }),
    set oncomplete(fn) { setTimeout(fn, 0) },
    set onerror(fn) { }
  })
};
const rq = { result: db, set onupgradeneeded(fn) { }, set onerror(fn) { }, set onsuccess(fn) { setTimeout(fn, 0) } };
const fakeIdb = { open: () => rq };
const fn = make(fakeIdb, setTimeout);
fn().then(n => {
  const ok = n === 1 && cleared;
  console.log(ok ? 'CLEAR HLS PASS' : 'CLEAR HLS FAIL n=' + n + ' cleared=' + cleared);
  process.exit(ok ? 0 : 1);
}).catch(e => { console.log('CLEAR HLS FAIL', e); process.exit(1) });
