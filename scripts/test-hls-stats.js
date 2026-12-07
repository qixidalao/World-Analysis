#!/usr/bin/env node
/* settings-storage.hlsCacheStats 回归：fake IndexedDB cursor。 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'pages', 'settings-storage.js'), 'utf8');
const m = src.match(/function hlsCacheStats\(\) \{([\s\S]*?)\n  \}/);
if (!m) { console.log('FAIL extract'); process.exit(1); }
const make = new Function('indexedDB', 'setTimeout', 'Promise', 'return function(){' + m[1] + '}');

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
const rq = { result: db, set onupgradeneeded(fn) { }, set onerror(fn) { }, set onsuccess(fn) { setTimeout(fn, 0) } };
const fn = make({ open: () => rq }, setTimeout, Promise);
fn().then(r => {
  const ok = r.count === 2 && r.bytes === 300;
  console.log(ok ? 'HLS STATS PASS' : 'HLS STATS FAIL ' + JSON.stringify(r));
  process.exit(ok ? 0 : 1);
}).catch(e => { console.log('HLS STATS FAIL', e); process.exit(1) });
