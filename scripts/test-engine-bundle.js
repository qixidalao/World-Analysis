#!/usr/bin/env node
/* engine 多文件打包回归：不依赖浏览器/Android，用 Node vm 加载 engine.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const enginePath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'engine.js');
const source = fs.readFileSync(enginePath, 'utf8');
const ctx = { console, setTimeout, clearTimeout, Promise, Error, JSON, Object, String, Number, Array, Math };
vm.createContext(ctx);
vm.runInContext(source + '\n;globalThis.__Engine=Engine;', ctx);
const E = ctx.__Engine;

const cases = [
  ['alias-default', {
    'a.js': "export default {v:1};\nexport const x=7;\nexport { x as y };",
    'main.js': "import def, { x as z } from './a.js';\nexport default { parse(){ return def.v+':'+z; } };"
  }, '1:7'],
  ['export-alias', {
    'a.js': "const x=7; export { x as y };",
    'main.js': "import { y } from './a.js';\nexport default { parse(){ return String(y); } };"
  }, '7'],
  ['named-alias', {
    'a.js': "export const x=3;",
    'main.js': "import { x as q } from './a.js';\nexport default { parse(){ return String(q); } };"
  }, '3'],
  ['default-only', {
    'a.js': "export default {v:9};",
    'main.js': "import d from './a.js';\nexport default { parse(){ return String(d.v); } };"
  }, '9'],
  ['star', {
    'a.js': "export const x=4; export default {v:2};",
    'main.js': "import * as ns from './a.js';\nexport default { parse(){ return ns.x+':'+ns.default.v; } };"
  }, '4:2'],
  ['dynamic-import', {
    'a.js': "export default {v:5};",
    'main.js': "export default { parse(){ return import('./a.js').then(m=>String(m.default.v)); } };"
  }, '5'],
  ['commonjs', {
    'a.js': "module.exports = {v:6};",
    'main.js': "const d=require('./a.js'); export default { parse(){ return String(d.v); } };"
  }, '6'],
  ['circular', {
    'a.js': "import {b} from './b.js'; export const a='a'; export function get(){return a+b;}",
    'b.js': "import {a} from './a.js'; export const b='b';",
    'main.js': "import {get} from './a.js'; export default { parse(){ return get(); } };"
  }, 'ab'],
  ['fs', {
    'data.txt': 'hello',
    'main.js': "const fs=require('fs'); export default { parse(){ return fs.readFileSync('./data.txt'); } };"
  }, 'hello'],
  ['path', {
    'main.js': "const path=require('path'); export default { parse(){ return path.join('./a','b/../c.js'); } };"
  }, 'a/c.js']
];

/* 单文件 compile：同行 export default / export const 也要支持。 */
const singleCases = [
  ['single-default', "const x=1; export default { parse(){ return 'ok'; } };", 'ok'],
  ['single-named', "export const x=2; export default { parse(){ return String(x); } };", '2'],
  ['single-line-start', "export default { parse(){ return 'line'; } };", 'line']
];

(async () => {
  let fail = 0;
  for (const [name, files, want] of cases) {
    try {
      const mod = E.compileBundle(files, 'main.js');
      const got = await mod.parse();
      if (String(got) !== want) {
        console.log('FAIL', name, 'want=' + want, 'got=' + got);
        fail++;
      } else {
        console.log('OK', name, got);
      }
    } catch (e) {
      console.log('FAIL', name, e.message);
      fail++;
    }
  }
  for (const [name, src, want] of singleCases) {
    try {
      const mod = E.compile(src);
      const got = await mod.parse();
      if (String(got) !== want) {
        console.log('FAIL', name, 'want=' + want, 'got=' + got);
        fail++;
      } else {
        console.log('OK', name, got);
      }
    } catch (e) {
      console.log('FAIL', name, e.message);
      fail++;
    }
  }
  console.log(fail ? 'ENGINE BUNDLE FAIL' : 'ENGINE BUNDLE PASS');
  process.exit(fail ? 1 : 0);
})();
