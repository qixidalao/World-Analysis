#!/usr/bin/env node
/* data.js schema / 迁移 / 损坏恢复回归：Node + 内存 localStorage，不依赖浏览器。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app', 'src', 'main', 'assets', 'js', 'data.js'), 'utf8');

function makeLS() {
  const map = new Map();
  return {
    get length() { return map.size },
    key(i) { return Array.from(map.keys())[i] || null },
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(String(k), String(v)) },
    removeItem(k) { map.delete(k) },
    clear() { map.clear() },
    _map: map
  };
}

function load() {
  const ls = makeLS();
  const ctx = {
    console,
    localStorage: ls,
    Blob: function (parts) { this.size = Buffer.byteLength(String(parts && parts[0] || ''), 'utf8') },
    Date, JSON, Math, String, Number, Object, Array, isFinite,
    now: () => Date.now(),
    window: { addEventListener() { } },
    document: { addEventListener() { }, getElementById() { return null }, visibilityState: 'visible' }
  };
  vm.createContext(ctx);
  vm.runInContext(source + '\n;globalThis.DB=DB;', ctx);
  return { DB: ctx.DB, ls };
}

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log('OK', name);
  else { console.log('FAIL', name, extra == null ? '' : extra); fail++; }
}

/* 1. schema 标记 */
{
  const { DB, ls } = load();
  DB._get('sites', []);
  ok('schema-marker', ls.getItem('rouparser.schema') === '2', ls.getItem('rouparser.schema'));
}

/* 2. 旧站点 id=number 规范化为 string */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.sites', JSON.stringify([{ id: 1, name: 'x', site: 'https://x' }]));
  const sites = DB._get('sites', []);
  ok('site-id-string', sites[0].id === '1', JSON.stringify(sites));
}

/* 3. 损坏 JSON 回退默认 + 留档 */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.cfg', '{bad json');
  const cfg = DB.cfg();
  ok('corrupt-cfg-default', cfg && typeof cfg.theme === 'string', cfg && cfg.theme);
  ok('corrupt-cfg-backup', !!ls.getItem('rouparser.bak.bad.cfg'));
}

/* 4. 从备份恢复 */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.sites', '[bad');
  ls.setItem('rouparser.bak.sites', JSON.stringify({ v: 1, at: Date.now(), data: [{ id: 2, name: 'bak' }] }));
  const sites = DB._get('sites', []);
  ok('backup-recover', sites.length === 1 && sites[0].name === 'bak' && sites[0].id === '2', JSON.stringify(sites));
}

/* 5. cfg 嵌套默认填充 */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.cfg', JSON.stringify({ theme: 'light', net: { timeout: 9 } }));
  const cfg = DB._get('cfg', null);
  ok('cfg-fill', cfg.theme === 'light' && cfg.net.timeout === 9 && cfg.net.mode, JSON.stringify(cfg.net));
}

/* 6. downloads 数组去 null */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.downloads', JSON.stringify([null, 'junk', { name: 'x', at: 1 }]));
  const list = DB._get('downloads', []);
  ok('downloads-clean', list.length === 1 && list[0].name === 'x', JSON.stringify(list));
}

/* 7. schema 不覆盖业务 key */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.foo', JSON.stringify({ a: 1 }));
  DB._get('sites', []);
  ok('schema-keeps-keys', ls.getItem('rouparser.foo') === JSON.stringify({ a: 1 }));
}


/* 9. 删除站点清理进度/片头尾/默认站点 */
{
  const { DB, ls } = load();
  ls.setItem('rouparser.sites', JSON.stringify([{ id: 's1', name: 'a' }, { id: 's2', name: 'b' }]));
  ls.setItem('rouparser.progress', JSON.stringify({ 's1|1|0': { pos: 1 }, 's2|1|0': { pos: 2 } }));
  ls.setItem('rouparser.intro', JSON.stringify({ 's1|x|0': { a: 1 }, 's2|x|0': { a: 2 } }));
  ls.setItem('rouparser.lastSite', JSON.stringify('s1'));
  ls.setItem('rouparser.defaultSite', JSON.stringify('s1'));
  DB.delSite('s1');
  const pr = DB._get('progress', {}), it = DB._get('intro', {});
  ok('site-purge-progress', !pr['s1|1|0'] && !!pr['s2|1|0'], JSON.stringify(pr));
  ok('site-purge-intro', !it['s1|x|0'] && !!it['s2|x|0'], JSON.stringify(it));
  ok('site-purge-last-default', DB._get('lastSite', '') === '' && DB._get('defaultSite', '') === '', DB._get('lastSite', '') + '/' + DB._get('defaultSite', ''));
}

console.log(fail ? 'DB SCHEMA FAIL' : 'DB SCHEMA PASS');
process.exit(fail ? 1 : 0);
