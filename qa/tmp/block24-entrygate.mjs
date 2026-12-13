#!/usr/bin/env node
/* block24-entrygate.mjs — 0.8.2 块4：Python 入口门禁（JS 侧宽松层 + 导入器）
 *
 * JS 侧没有 Python AST，只做「可能导出 parse」的宽松形状检查；真正的
 * AST / callable 校验在 engine.py（见 block24-py.py）。这里断言：
 *   · 纯 re-export / parse 赋值 / from x import * 不再被误拒；
 *   · import backend.api（没导出 parse）仍然被拒；
 *   · ImportPack.siteFromFiles 对 re-export 入口放行，对无 parse 入口拒绝。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const require = createRequire(import.meta.url);
const IP = require(path.join(root, 'app', 'src', 'main', 'assets', 'js', 'import-pack.js'));

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 180) : ''));
}

const gate = IP.pyEntryLooksLikeParse;
check('G1 纯 re-export 入口放行', gate('from backend.api import parse\n') === true);
check('G2 parse = api.parse 放行', gate('from backend import api\nparse = api.parse\n') === true);
check('G3 from x import * 放行', gate('from backend.api import *\n') === true);
check('G4 import backend.api（没导出 parse）拒绝', gate('import backend.api\n\ndef home():\n    return 1\n') === false);
check('G4b parse == 1 比较式不算绑定', gate('if parse == 1:\n    pass\n') === false);
check('G5 def parse 仍放行', gate('def parse(url, html):\n    return {}\n') === true);
check('G6 async def parse 放行', gate('async def parse(url, html):\n    return {}\n') === true);
check('G7 注释里的 def parse 不算', gate('# def parse(url, html)\nimport backend.api\n') === false);
check('G8 字符串里的 from ... import parse 不算', gate("S = 'from x import parse'\n") === false);

/* siteFromFiles：JS 校验层（Engine 不在时跳过 JS 校验；Python 分支只走宽松门禁）。 */
{
  const ok = IP.siteFromFiles({ name: 're-export', site: 'https://example.com', type: 'py' }, {
    'index.py': 'from backend.api import parse\n',
    'backend/api.py': 'def parse(url, html):\n    return {}\n'
  }, 'index.py', 'py');
  check('G9 导入器接受纯 re-export 入口', ok && ok.ok === true, ok && (ok.error || ok.entry));
}
{
  const bad = IP.siteFromFiles({ name: 'no-parse', site: 'https://example.com', type: 'py' }, {
    'index.py': 'import backend.api\n'
  }, 'index.py', 'py');
  check('G10 导入器拒绝未导出 parse 的入口', bad && bad.ok === false && /parse/.test(bad.error), bad && bad.error);
}
{
  const defp = IP.siteFromFiles({ name: 'def-parse', site: 'https://example.com', type: 'py' }, {
    'index.py': 'def parse(url, html):\n    return {}\n'
  }, 'index.py', 'py');
  check('G11 导入器保留 def parse 入口', defp && defp.ok === true, defp && (defp.error || defp.entry));
}

const fail = results.filter(function (r) { return !r.ok; });
console.log('\n' + (fail.length ? 'BLOCK24-ENTRYGATE FAIL (' + fail.length + ')' : 'BLOCK24-ENTRYGATE PASS (' + results.length + ')'));
process.exit(fail.length ? 1 : 0);
