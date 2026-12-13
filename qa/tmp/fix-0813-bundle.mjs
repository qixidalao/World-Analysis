#!/usr/bin/env node
/* 0.8.1 第 4、6(JS)、12 条断言：
 *  · 字符串/注释/模板里的 import('./a.js')、require('./x') 不被改写；
 *  · 真循环依赖会 console.warn（且 __cycles 可查），不再是静默 undefined；
 *  · files 只有 1 个文件时 Engine.get 也走 bundle 路径（与编辑器/站点一致）；
 *  · 跨 job：Engine.beginJob 切站点清上一站模块缓存。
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
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 200) : ''));
}

const warns = [];
const ctx = {
  console: { log: function () { }, warn: function (m) { warns.push(String(m)); } },
  setTimeout, clearTimeout, Promise, Error, JSON, Object, String, Number, Array, Math, URL
};
ctx.globalThis = ctx;
let currentSite = null;
ctx.DB = {
  site: function () { return currentSite; },
  netCfg: function () { return {}; }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(enginePath, 'utf8') + '\n;globalThis.__Engine=Engine;', ctx);
const E = ctx.__Engine;

/* 1) 字符串里的 import('./a.js') 必须原样保留（值不变，代码不报错）。 */
{
  const files = {
    'a.js': "export default { v: 1 };",
    'main.js': "const s = \"import('./a.js')\";\nexport default { parse(){ return s; } };"
  };
  const mod = E.compileBundle(files, 'main.js');
  const got = mod.parse();
  check('字符串 import 不改写', got === "import('./a.js')", got);
}
/* 2) 注释里的 import/require 不改写（改了会让注释里的括号/引号破坏语法或语义）。 */
{
  const files = {
    'a.js': "export default { v: 2 };",
    'main.js': "// import('./a.js'); require('./nope.js')\n/* export default {x:1} */\nconst s = 'ok';\nexport default { parse(){ return s; } };"
  };
  let got = null, err = null;
  try { got = E.compileBundle(files, 'main.js').parse(); } catch (e) { err = e.message; }
  check('注释 import/require 不改写', !err && got === 'ok', err || got);
}
/* 3) 模板字面量里的 import 保留。 */
{
  const files = {
    'main.js': "const s = `import('./b.js')`;\nexport default { parse(){ return s; } };"
  };
  const got = E.compileBundle(files, 'main.js').parse();
  check('模板字符串 import 不改写', got === "import('./b.js')", got);
}
/* 4) 真动态 import 仍然工作。 */
{
  const files = {
    'a.js': "export default { v: 5 };",
    'main.js': "export default { parse(){ return import('./a.js').then(function(m){ return String(m.default.v); }); } };"
  };
  const got = await E.compileBundle(files, 'main.js').parse();
  check('真动态 import 仍工作', got === '5', got);
}
/* 5) 循环依赖：warn 且不再静默 undefined。 */
{
  warns.length = 0;
  const files = {
    'a.js': "import { b } from './b.js'; export const a = 'a'; export function get(){ return a + b; }",
    'b.js': "import { a } from './a.js'; export const b = 'b';",
    'main.js': "import { get } from './a.js'; export default { parse(){ return get(); } };"
  };
  const mod = E.compileBundle(files, 'main.js');
  const got = mod.parse();
  const cyc = mod.__cycles || [];
  check('循环依赖可运行', got === 'ab', got);
  check('循环依赖 console.warn', warns.some(function (m) { return /循环依赖/.test(m); }), warns.join(' | '));
  check('循环依赖 __cycles 路径', cyc.length > 0 && /a\.js\s*->\s*b\.js\s*->\s*a\.js/.test(cyc[0]), JSON.stringify(cyc));
}
/* 6) files 只有 1 个文件时 Engine.get 也走 files 路径（单文件 bundle）。 */
{
  currentSite = {
    id: 'one', name: 'one', type: 'js', site: 'https://example.com',
    script: '// stale single-file source',
    files: { 'index.js': "export default { parse(){ return 'files-path'; } };" },
    entry: 'index.js'
  };
  E.invalidateAll();
  const mod = E.get('one');
  check('单文件 files 走 bundle', mod && mod.parse() === 'files-path', mod && mod.parse());
}
/* 7) 跨 job：切站点清上一站缓存（模块级单例状态不串）。 */
{
  currentSite = { id: 'a', name: 'a', type: 'js', script: "export default { parse(){ return 'a'; } }" };
  E.invalidateAll();
  E.get('a');
  const before = !!E._mods.a;
  E.beginJob('a');
  E.beginJob('b');
  const after = !!E._mods.a;
  check('beginJob 切站点清上一站', before && !after && E._job === 'b', 'before=' + before + ' after=' + after + ' job=' + E._job);
  E.endJob('b');
  check('endJob 复位 job', E._job === '', E._job);
}

const fail = results.filter(function (r) { return !r.ok; });
console.log('\n' + (fail.length ? 'FIX-0813 FAIL (' + fail.length + ')' : 'FIX-0813 PASS (' + results.length + ')'));
process.exit(fail.length ? 1 : 0);
