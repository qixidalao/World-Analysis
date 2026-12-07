#!/usr/bin/env node
/* 扩展包升级回滚回归：加载 plugins.js，用桩替代 UI/DB/App。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'app', 'src', 'main', 'assets', 'js', 'plugins.js'), 'utf8');

const mem = {};
const DB = {
  _get(k, d) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : (d === undefined ? null : d); },
  _set(k, v) { mem[k] = v; return v; },
  cfg() { return {}; },
  setCfg() { }
};
const UI = {
  components: {},
  withRestrictedNative(fn) { return fn(); },
  applyTheme() { }
};
const Log = { info() { }, err() { }, warn() { } };
const App = { info: { version: '1.10.131' }, pages: {}, stacks: {}, tab: 'home', home() { } };
const Kernel = { cleanup() { }, runCleanup() { } };
const document = { documentElement: { style: { removeProperty() { }, setProperty() { } } } };

const ctx = {
  console, DB, UI, Log, App, Kernel, document,
  window: { App, UI, Log, DB, Kernel, CodeEditor: {} },
  DB_NS: 'rouparser.'
};
ctx.window.document = document;
ctx.window.CodeEditor = { registerLanguage() { }, unregisterLanguage() { } };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const Packs = ctx.window.Packs;

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log('OK', name);
  else { console.log('FAIL', name, extra == null ? '' : extra); fail++; }
}

function manifest(version) {
  return { id: 'test.pack', version, engines: { jiexi: '>=1.9.0' }, contributes: {} };
}

const r1 = Packs.install({ manifest: manifest('1.0.0'), code: '' });
ok('install-v1', r1 && r1.ok, JSON.stringify(r1));

const r2 = Packs.install({ manifest: manifest('2.0.0'), code: 'throw new Error("boom")' });
ok('upgrade-fails', r2 && !r2.ok, JSON.stringify(r2));

const list = Packs.list();
const rec = list.find(x => x.id === 'test.pack');
ok('old-version-kept', rec && rec.manifest && rec.manifest.version === '1.0.0', JSON.stringify(rec));
ok('old-pack-active', Packs.audit().active.indexOf('test.pack') >= 0, JSON.stringify(Packs.audit().active));

const r3 = Packs.install({ manifest: manifest('2.0.0'), code: '' });
ok('upgrade-good', r3 && r3.ok, JSON.stringify(r3));
ok('new-version', (Packs.list().find(x => x.id === 'test.pack') || {}).manifest.version === '2.0.0');

Packs.remove('test.pack');
ok('remove', !Packs.list().some(x => x.id === 'test.pack'));

console.log(fail ? 'PACK ROLLBACK FAIL' : 'PACK ROLLBACK PASS');
process.exit(fail ? 1 : 0);
