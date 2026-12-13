#!/usr/bin/env node
/* block24-bundle.mjs — 0.8.2 块2：JS 多文件 bundle 语法矩阵（25 条）
 *
 * 目标：路线 B 实测的边界写法必须「要么支持、要么确定性报错」，
 * 且报错带文件名与行号；不允许留到运行期静默炸 / Unexpected token。
 *
 * 25 条矩阵见每段注释。支持项断言功能值；拒绝项同时断言
 * validateBundle 与 compileBundle 都抛出（消息含 文件名:行号）。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const enginePath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'engine.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 220) : ''));
}
function checkReject(label, files, entry, wantRe, label2) {
  let vErr = null, cErr = null;
  try { E.validateBundle(files, entry); } catch (e) { vErr = e.message; }
  try { E.compileBundle(files, entry, true); } catch (e) { cErr = e.message; }
  const ok = vErr && cErr && wantRe.test(vErr) && wantRe.test(cErr);
  check(label + ' 明确拒绝', ok, 'validate=' + (vErr || '(no throw)') + ' | compile=' + (cErr || '(no throw)'));
  if (label2) check(label + ' 报错含文件名:行号', ok && wantRe.test(vErr), vErr);
}

const warns = [];
const ctx = {
  console: { log: function () { }, warn: function (m) { warns.push(String(m)); } },
  setTimeout, clearTimeout, Promise, Error, JSON, Object, String, Number, Array, Math, URL,
  encodeURIComponent
};
ctx.globalThis = ctx;
let currentSite = null;
ctx.DB = { site: function () { return currentSite; }, netCfg: function () { return {}; } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(enginePath, 'utf8') + '\n;globalThis.__Engine=Engine;', ctx);
const E = ctx.__Engine;

function run(files, entry) {
  return E.compileBundle(files, entry);
}

/* 1) 基础：export default { parse } */
{
  const mod = run({ 'main.js': "export default { parse: function () { return 'ok'; } };" }, 'main.js');
  check('01 export default { parse }', mod.parse() === 'ok', mod.parse());
}
/* 2) 命名导出 + import {x} */
{
  const files = {
    'a.js': "export const A = 'A'; export function f() { return 'F'; }",
    'main.js': "import { A, f } from './a.js';\nexport default { parse: function () { return A + f(); } };"
  };
  check('02 命名导出/导入', run(files, 'main.js').parse() === 'AF', run(files, 'main.js').parse());
}
/* 3) import * as ns */
{
  const files = {
    'a.js': "export const A = 'A';",
    'main.js': "import * as ns from './a.js';\nexport default { parse: function () { return ns.A; } };"
  };
  check('03 import * as ns', run(files, 'main.js').parse() === 'A', run(files, 'main.js').parse());
}
/* 4) import {x as y} */
{
  const files = {
    'a.js': "export const A = 'A';",
    'main.js': "import { A as B } from './a.js';\nexport default { parse: function () { return B; } };"
  };
  check('04 import {x as y}', run(files, 'main.js').parse() === 'A', run(files, 'main.js').parse());
}
/* 5) 同一行两条 import（原实现只匹配行首，第二条留成语法错误） */
{
  const files = {
    'a.js': "export const A = 'A';",
    'b.js': "export const B = 'B';",
    'main.js': "import { A } from './a.js'; import { B } from './b.js';\nexport default { parse: function () { return A + B; } };"
  };
  let got = null, err = null;
  try { got = run(files, 'main.js').parse(); } catch (e) { err = e.message; }
  check('05 同一行两条 import', !err && got === 'AB', err || got);
}
/* 6) 副作用 import */
{
  const files = {
    'boot.js': "globalThis.__block24boot = 'booted';",
    'main.js': "import './boot.js';\nexport default { parse: function () { return globalThis.__block24boot; } };"
  };
  check('06 副作用 import', run(files, 'main.js').parse() === 'booted', run(files, 'main.js').parse());
}
/* 7) export * from（桶文件） */
{
  const files = {
    'a.js': "export const A = 'A'; export const B = 'B';",
    'main.js': "export * from './a.js';\nexport function parse() { return 'p'; }"
  };
  const mod = run(files, 'main.js');
  check('07 export * from', mod.parse() === 'p' && mod.A === 'A' && mod.B === 'B',
    JSON.stringify({ A: mod.A, B: mod.B, p: mod.parse() }));
}
/* 8) export {x as y} from */
{
  const files = {
    'a.js': "export const A = 'A';",
    'main.js': "export { A as B } from './a.js';\nexport function parse() { return 'p'; }"
  };
  const mod = run(files, 'main.js');
  check('08 export {x as y} from', mod.B === 'A' && mod.parse() === 'p', JSON.stringify({ B: mod.B }));
}
/* 9) export * as ns from */
{
  const files = {
    'a.js': "export const A = 'A';",
    'main.js': "export * as lib from './a.js';\nexport function parse() { return 'p'; }"
  };
  const mod = run(files, 'main.js');
  check('09 export * as ns from', mod.lib && mod.lib.A === 'A', JSON.stringify({ lib: mod.lib && mod.lib.A }));
}
/* 10) JSON import（default） */
{
  const files = {
    'd.json': '{"a":1,"b":[2,3]}',
    'main.js': "import d from './d.json';\nexport default { parse: function () { return d.a + ':' + d.b.length; } };"
  };
  check('10 JSON import default', run(files, 'main.js').parse() === '1:2', run(files, 'main.js').parse());
}
/* 11) JSON import（命名成员） */
{
  const files = {
    'd.json': '{"a":7}',
    'main.js': "import { a } from './d.json';\nexport default { parse: function () { return a; } };"
  };
  check('11 JSON import 命名成员', run(files, 'main.js').parse() === 7, run(files, 'main.js').parse());
}
/* 12) JSON 非法 → 打包期拒绝（原实现运行期 Unexpected token ':'） */
{
  const files = { 'd.json': '{\n  "a": 1,\n}', 'main.js': "import d from './d.json';\nexport default { parse: function () { return d; } };" };
  checkReject('12 非法 JSON', files, 'main.js', /d\.json:\d+:\d+/);
}
/* 13) 嵌套括号 import(pick()) */
{
  const files = {
    'a.js': "export default { v: 'NEST' };",
    'main.js': "function pick() { return './a.js'; }\nexport default { parse: function () { return import(pick()).then(function (m) { return m.default.v; }); } };"
  };
  let got = '', err = null;
  try { got = await run(files, 'main.js').parse(); } catch (e) { err = e.message; }
  check('13 嵌套 import(pick())', !err && got === 'NEST', err || got);
}
/* 14) 字符串里的 import 不改写 */
{
  const files = {
    'main.js': "const s = \"import('./a.js')\";\nexport default { parse: function () { return s; } };"
  };
  check('14 字符串 import 保留', run(files, 'main.js').parse() === "import('./a.js')", run(files, 'main.js').parse());
}
/* 15) 注释里的 import/require 不改写 */
{
  const files = {
    'main.js': "// import('./a.js'); require('./x')\nconst s = 'ok';\nexport default { parse: function () { return s; } };"
  };
  check('15 注释 import 保留', run(files, 'main.js').parse() === 'ok', run(files, 'main.js').parse());
}
/* 16) 模板字面量里的 import 保留 */
{
  const files = {
    'main.js': "const s = `import('./b.js')`;\nexport default { parse: function () { return s; } };"
  };
  check('16 模板字符串 import 保留', run(files, 'main.js').parse() === "import('./b.js')", run(files, 'main.js').parse());
}
/* 17) import 'node:fs' */
{
  const files = {
    'd.txt': 'FILE',
    'main.js': "import fs from 'node:fs';\nexport default { parse: function () { return fs.readFileSync('./d.txt'); } };"
  };
  check('17 import node:fs', run(files, 'main.js').parse() === 'FILE', run(files, 'main.js').parse());
}
/* 18) import path from 'node:path' */
{
  const files = {
    'main.js': "import path from 'node:path';\nexport default { parse: function () { return path.basename('a/b/c.js'); } };"
  };
  check('18 import node:path', run(files, 'main.js').parse() === 'c.js', run(files, 'main.js').parse());
}
/* 19) fs/promises（只读 API；写操作明确报错） */
{
  const files = {
    'd.txt': 'PROMISE',
    'main.js': "import { readFile, readdir } from 'fs/promises';\nexport default { parse: async function () { var t = await readFile('./d.txt'); var ls = await readdir('.'); return t + '|' + (ls.indexOf('d.txt') >= 0); } };"
  };
  let got = '', err = null;
  try { got = await run(files, 'main.js').parse(); } catch (e) { err = e.message; }
  check('19 fs/promises 只读 API', !err && got === 'PROMISE|true', err || got);
}
/* 20) import 'node:http' → 打包期拒绝（原实现运行期模块不存在） */
{
  const files = { 'main.js': "import http from 'node:http';\nexport default { parse: function () { return http; } };" };
  checkReject('20 不支持 node:http', files, 'main.js', /main\.js:1/);
}
/* 21) 第三方 bare 模块 → 打包期拒绝（bundle 没有 node_modules） */
{
  const files = { 'main.js': "import _ from 'lodash';\nexport default { parse: function () { return _; } };" };
  checkReject('21 不支持第三方模块', files, 'main.js', /main\.js:1/);
}
/* 22) 顶层 await → 打包期拒绝，带行号 */
{
  const files = { 'main.js': "const a = 1;\nconst b = await Promise.resolve(a);\nexport default { parse: function () { return b; } };" };
  checkReject('22 顶层 await', files, 'main.js', /main\.js:2/);
}
/* 23) import.meta.url / filename */
{
  const files = { 'main.js': "const u = import.meta.url;\nconst f = import.meta.filename;\nexport default { parse: function () { return u + '|' + f; } };" };
  let got = '', err = null;
  try { got = run(files, 'main.js').parse(); } catch (e) { err = e.message; }
  check('23 import.meta', !err && /sv-bundle:\/\/\/main\.js/.test(got) && /main\.js/.test(got), err || got);
}
/* 24) 循环依赖：warn + __cycles（0.8.1 行为保留） */
{
  warns.length = 0;
  const files = {
    'a.js': "import { b } from './b.js'; export const a = 'a'; export function get() { return a + b; }",
    'b.js': "import { a } from './a.js'; export const b = 'b';",
    'main.js': "import { get } from './a.js';\nexport default { parse: function () { return get(); } };"
  };
  const mod = run(files, 'main.js');
  const cyc = mod.__cycles || [];
  check('24 循环依赖 warn + __cycles', mod.parse() === 'ab' && warns.some(function (m) { return /循环依赖/.test(m); }) && cyc.length > 0,
    warns.join(' | '));
}
/* 25) 普通语法错误 → 拒绝且带文件名 */
{
  const files = { 'main.js': "export default { parse( { }" };
  let vErr = null;
  try { E.validateBundle(files, 'main.js'); } catch (e) { vErr = e.message; }
  check('25 语法错误带文件名', vErr && /main\.js/.test(vErr), vErr);
}

const fail = results.filter(function (r) { return !r.ok; });
console.log('\n' + (fail.length ? 'BLOCK24-BUNDLE FAIL (' + fail.length + ')' : 'BLOCK24-BUNDLE PASS (' + results.length + ')'));
process.exit(fail.length ? 1 : 0);
