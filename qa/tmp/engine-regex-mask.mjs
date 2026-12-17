#!/usr/bin/env node
/* engine-regex-mask.mjs — _maskCode 必须掩掉正则字面量：正则里的 { } 不能影响
 * _requireTop 的顶层深度判断（否则 "export 语句必须在模块顶层" 误报）。
 * 场景来源：rou backend/parse/home.js 的 /\\{id:"...".../ 正则 + 顶层 export function parseHome。 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const enginePath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'engine.js');

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  ' + String(detail).slice(0, 200) : '')); }
}

const ctx = {
  console: { log() { }, warn() { } },
  setTimeout, clearTimeout, Promise, Error, JSON, Object, String, Number, Array, Math, URL,
  encodeURIComponent, Set, RegExp, Date
};
ctx.globalThis = ctx;
ctx.DB = { site: () => null, netCfg: () => ({}) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(enginePath, 'utf8') + '\n;globalThis.__Engine=Engine;', ctx);
const E = ctx.__Engine;

const homeSrc = `import { abs } from '../common.js';
const reItem = /\\{id:"([a-z0-9]+)",name:"((?:\\\\.|[^"\\\\])*)"/g;
const reStr = new RegExp(key + '\\\\s*:\\\\s*"((?:\\\\\\\\.|[^"\\\\\\\\])*)"');
function f(x) {
  const re = /\\s*\\/\\s*\\d+\\s*$/;
  return /[{}]/.test(x) ? x : re;
}
export function parseHome(doc, html, url) {
  const a = /min-h-\\[350px\\]/.test('x');
  return { reItem, f, a };
}
export default { parseHome };
`;
const files = {
  'index.js': `import { parseHome } from './backend/parse/home.js';\nexport default { parseHome };`,
  'backend/parse/home.js': homeSrc
};

let ok = false, err = '';
try { E.validateBundle(files, 'index.js'); ok = true; } catch (e) { err = e.message; }
check('正则字面量里的 { 不再误报 export 非顶层', ok, err);

let nestedRejected = false, nerr = '';
try {
  E.validateBundle({ 'index.js': `function f() {\nexport const x = 1;\n}\nexport default { x: 1 };` }, 'index.js');
} catch (e) { nestedRejected = /必须在模块顶层/.test(e.message); nerr = e.message; }
check('真正的嵌套 export 仍被拒绝', nestedRejected, nerr);

let inStringNotRegex = false;
try {
  E.validateBundle({ 'index.js': `const s = "a / b { c";\nconst d = 10 / 2 / 5;\nexport default { s: s, d: d };` }, 'index.js');
  inStringNotRegex = true;
} catch (e) { inStringNotRegex = false; console.log('  detail:', e.message); }
check('字符串里的斜杠/花括号与除法不误判', inStringNotRegex);

let nestedRegexBraces = false;
try {
  // 嵌套函数里带 { 的正则也必须正常（不改变顶层判定）
  E.validateBundle({ 'index.js': `function g() { const r = /\\{/; return r; }\nexport default { g: g };` }, 'index.js');
  nestedRegexBraces = true;
} catch (e) { console.log('  detail:', e.message); }
check('函数内的正则花括号也不影响', nestedRegexBraces);

console.log('---');
console.log(fail ? ('FAILED ' + fail) : ('ALL PASS ' + pass));
process.exit(fail ? 1 : 0);
