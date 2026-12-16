#!/usr/bin/env node
/**
 * blocks-doc-sync.mjs —— JS 块清单 / Python 构建器 / docs/BLOCKS.md 同步断言
 *
 * 用法：
 *   node qa/tmp/blocks-doc-sync.mjs [root]
 *
 * 覆盖：
 *   1) blocks-manifest.js（JS 权威清单）== gen_widgets_py 生成的 Python 参数表 == BLOCKS.md 参数表
 *      - 类型集合与顺序一致；每个类型的参数（规范名）一致
 *      - 类型别名（含 richtext / rich）与 core.js _aliases、Python _ALIASES 一致
 *      - 字段别名（含 html 的 text/content、maxLines 的 lines）在文档里逐条列出
 *   2) 生成器可复跑、幂等：node scripts/gen_widgets_py.cjs --check 通过
 *   3) 生成输出无「勿手改 / 由 manifest 生成」等构建痕迹
 *   4) Python 构建器：Html / Richtext / Rich 输出等价（统一 type=html），maxLines 与别名生效
 *   5) 真实 index.html headless：
 *      - Python 产出的 blocks 与 JS core.js 对 html/richtext/rich 的渲染结果等价
 *      - JS W.Html / W.Text 与 Python Html / Text 的 build() 逐字段一致
 *      - sanitize（script/object/embed/base/meta/link、on*、javascript: 链接）与
 *        图片/链接/表格/图注保留、maxLines clamp 与不限行
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { runHeadless, jsEmbed, pagePrelude } from './block13-harness.mjs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(process.argv[2] || path.join(here, '..', '..'));
const PYTHON = process.env.PYTHON || 'python';
const TAG = 'BLKDOCSYNC';

let fail = 0;
let pass = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  ' + detail : '')); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function sorted(a) { return a.slice().sort(); }
function sameList(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]); }
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = canon(v[k]);
    return o;
  }
  return v;
}
function sameJson(a, b) { return JSON.stringify(canon(a)) === JSON.stringify(canon(b)); }

/* ---------------- 0) 读取 JS 清单 ---------------- */
const manifestSrc = read('app/src/main/assets/js/blocks-manifest.js');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(manifestSrc, ctx, { filename: 'blocks-manifest.js' });
const M = ctx.window.BlocksManifest;
if (!M || !Array.isArray(M.types)) { console.error('FAIL 无法读取 BlocksManifest'); process.exit(1); }
const jsTypes = M.types.map(t => t.type);
const jsAliases = M.aliases || {};
const jsParams = {};
for (const t of M.types) jsParams[t.type] = t.params.map(p => p.name);

/* ---------------- 1) Python 侧样本与参数表 ---------------- */
const SAMPLE = '<p id="sample-p">正文 <b id="sample-b">加粗</b> <a id="sample-a" href="https://example.com/a">链接</a></p>' +
  '<table id="sample-t"><tr><td id="sample-td">格</td></tr></table>' +
  '<figure id="sample-f"><img id="sample-img" src="https://example.com/a.png" alt=""><figcaption id="sample-cap">图注</figcaption></figure>';
const DANGER = '<div id="py-danger">' +
  '<scr' + 'ipt>window.__PY_PWN=1</scr' + 'ipt>' +
  '<object id="py-object"></object><embed id="py-embed"><base href="https://evil.invalid/"><meta http-equiv="refresh" content="0"><link rel="stylesheet" href="x.css">' +
  '<img id="py-badimg" src="x.png" onerror="window.__PY_PWN=2">' +
  '<a id="py-badlink" href="javascript:window.__PY_PWN=3">坏链</a>' +
  '<i id="py-italic">保留的行内标签</i>' +
  '</div>';

const pySrc = `
import sys, json
sys.path.insert(0, 'app/src/main/python')
import widgets as W

SAMPLE = ${JSON.stringify(SAMPLE)}
DANGER = ${JSON.stringify(DANGER)}

blocks = [
    W.Html(SAMPLE).id('py-html').maxLines(3).build(),
    W.Richtext(DANGER).id('py-richtext').build(),
    W.Rich(SAMPLE).id('py-rich').lines(2).build(),
    W.Text('纯文本限行').id('py-text').maxLines(2).build(),
]
try:
    W.Html(SAMPLE).nope(1)
    unknownRejected = False
except AttributeError:
    unknownRejected = True

data = {
    'blocks': blocks,
    'jsHtml': W.Html(SAMPLE).id('py-html').maxLines(3).build(),
    'jsText': W.Text('纯文本限行').id('py-text').maxLines(2).build(),
    'htmlEq': W.Html(SAMPLE).maxLines(3).build() == W.Richtext(SAMPLE).lines(3).build() == W.Rich(SAMPLE).maxLines(3).build(),
    'createEq': W.create('html', SAMPLE).lines(3).build() == W.create('richtext', SAMPLE).maxLines(3).build() == W.create('rich', SAMPLE).lines(3).build(),
    'textAliasEq': W.Text('t').maxLines(3).build() == W.Text('t').lines(3).build(),
    'htmlAliasEq': W.Html(SAMPLE).text(SAMPLE).build() == W.Html(SAMPLE).content(SAMPLE).build() == W.Html(SAMPLE).html(SAMPLE).build(),
    'types': W.types(),
    'aliases': W.aliases(),
    'params': {t: list(getattr(W, W._TYPES[t])._params) for t in W.types()},
    'classes': {t: W._TYPES[t] for t in W.types()},
    'has': [hasattr(W, 'Html'), hasattr(W, 'Richtext'), hasattr(W, 'Rich')],
    'aliasClassSame': W.Html is W.Richtext and W.Richtext is W.Rich,
    'unknownRejected': unknownRejected,
}
print('PYBLOCKS ' + json.dumps(data, ensure_ascii=False))
`;
const pyEnv = Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' });
const pyRun = spawnSync(PYTHON, ['-c', pySrc], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: pyEnv });
if (pyRun.status !== 0) {
  console.log('FAIL  Python 执行失败: ' + (pyRun.stderr || '').slice(0, 1200));
  process.exit(1);
}
const pyLine = String(pyRun.stdout || '').split(/\r?\n/).find(l => l.startsWith('PYBLOCKS '));
if (!pyLine) { console.log('FAIL  Python 未输出 PYBLOCKS'); process.exit(1); }
const py = JSON.parse(pyLine.slice('PYBLOCKS '.length));

/* ---------------- 2) 类型 / 参数 / 别名三方一致 ---------------- */
ok('JS 清单类型数 = Python 类型数', jsTypes.length === py.types.length, jsTypes.length + ' / ' + py.types.length);
ok('JS 类型集合 == Python 类型集合', sameList(sorted(jsTypes), sorted(py.types)));
ok('Python types() 顺序与清单一致', sameList(sorted(py.types), py.types));
ok('Python _TYPES 覆盖全部类型', sameList(sorted(Object.keys(py.classes)), sorted(py.types)));
ok('Python 带 Html / Richtext / Rich', py.has.every(Boolean), JSON.stringify(py.has));
ok('Python Html/Richtext/Rich 同一构建器', py.aliasClassSame);
ok('核心 html 类型存在', jsTypes.includes('html') && py.types.includes('html'));
ok('jsTypes 顺序 == py.types() 顺序', sameList(sorted(jsTypes), sorted(py.types)) && jsTypes.length === py.types.length);

let paramDiff = [];
for (const t of jsTypes) {
  if (!sameList(jsParams[t] || [], py.params[t] || [])) paramDiff.push(t);
}
ok('每个类型的规范参数表一致（60 类型）', paramDiff.length === 0, paramDiff.join(', '));

const expectedPyAliases = sorted(Object.keys(jsAliases).filter(k => jsAliases[k] !== k));
ok('类型别名：Python aliases() == 清单 aliases', sameList(expectedPyAliases, sorted(py.aliases)), py.aliases.length + ' 个别名');
ok('类型别名包含 richtext / rich → html', jsAliases.richtext === 'html' && jsAliases.rich === 'html' &&
  py.aliases.includes('richtext') && py.aliases.includes('rich'));
ok('core.js 别名表与清单一致', (() => {
  const core = read('app/src/main/assets/js/core.js');
  const at = core.indexOf('_aliases: {');
  if (at < 0) return false;
  const block = core.slice(at, core.indexOf('},', at));
  const map = {};
  for (const mm of block.matchAll(/([A-Za-z_][\w]*)\s*:\s*'([^']+)'/g)) map[mm[1]] = mm[2];
  const a = sorted(Object.keys(map)), b = sorted(Object.keys(jsAliases));
  return a.length === b.length && a.every((k, i) => k === b[i] && map[k] === jsAliases[k]);
})());

/* ---------------- 3) 文档同步 ---------------- */
const doc = read('docs/BLOCKS.md');
const docLines = doc.split(/\r?\n/);
const indexTypes = [];
const docSections = {};
const docParamRows = {};
const docSectionText = {};
let inIndex = false;
let curType = null;
for (const line of docLines) {
  const h2 = line.match(/^## (.+)$/);
  if (h2) {
    inIndex = h2[1].trim() === '组件索引';
    curType = null;
    continue;
  }
  if (inIndex) {
    const im = line.match(/^\| `([a-z0-9_-]+)` \|/);
    if (im) indexTypes.push(im[1]);
    continue;
  }
  const sec = line.match(/^### .* · `([a-z0-9_-]+)`/);
  if (sec) {
    curType = sec[1];
    docSections[curType] = true;
    docParamRows[curType] = [];
    docSectionText[curType] = [];
    continue;
  }
  if (curType) {
    docSectionText[curType].push(line);
    const rm = line.match(/^\| `([^`]+)`(.*)$/);
    if (rm) docParamRows[curType].push({ name: rm[1], rest: rm[2] });
  }
}
ok('BLOCKS.md 组件索引 == JS 清单（顺序一致）', sameList(indexTypes, jsTypes), indexTypes.length + ' 行');
ok('BLOCKS.md 组件小节 == JS 清单', sameList(sorted(Object.keys(docSections)), sorted(jsTypes)), Object.keys(docSections).length + ' 节');

const commonAliases = {};
const commonNames = (M.commonNames || []).slice().sort();
const commonAt = docLines.indexOf('## 通用参数（所有组件都支持）');
const indexAt = docLines.indexOf('## 组件索引');
const commonRows = [];
const commonRowRest = {};
if (commonAt >= 0 && indexAt > commonAt) {
  for (const line of docLines.slice(commonAt, indexAt)) {
    const rm = line.match(/^\| `([^`]+)`(.*)$/);
    if (rm) {
      commonRows.push(rm[1]);
      commonRowRest[rm[1]] = rm[2];
      for (const am of rm[2].matchAll(/`([^`]+)`/g)) {
        if (!commonAliases[rm[1]]) commonAliases[rm[1]] = new Set();
        commonAliases[rm[1]].add(am[1]);
      }
    }
  }
}

let docParamDiff = [];
let docAliasMissing = [];
for (const t of jsTypes) {
  const def = M.types.find(x => x.type === t);
  const expected = def.params.filter(p => !(M.isCommon && M.isCommon(p.name))).map(p => p.name);
  const actual = (docParamRows[t] || []).map(r => r.name);
  if (!sameList(expected, actual)) docParamDiff.push(t + '[' + expected.filter(x => !actual.includes(x)).join(',') + '|' + actual.filter(x => !expected.includes(x)).join(',') + ']');
  const byName = {};
  for (const r of docParamRows[t] || []) byName[r.name] = r.rest;
  for (const p of def.params) {
    for (const a of p.alias || []) {
      if (a === p.name) continue;
      const cell = M.isCommon && M.isCommon(p.name) ? (commonRowRest[p.name] || '') : (byName[p.name] || '');
      if (!cell.includes('`' + a + '`')) docAliasMissing.push(t + '.' + p.name + '→' + a);
    }
  }
  for (const a of Object.keys(jsAliases)) {
    if (jsAliases[a] !== t || a === t) continue;
    if (!(docSectionText[t] || []).join('\n').includes('`' + a + '`')) docAliasMissing.push(t + ' type-alias ' + a);
  }
}
ok('BLOCKS.md 每个组件的专有参数 == 清单（完整）', docParamDiff.length === 0, docParamDiff.join('; '));
ok('BLOCKS.md 字段别名与类型别名逐条列出', docAliasMissing.length === 0, docAliasMissing.join(', '));
ok('BLOCKS.md 通用参数表 == 清单 common', sameList(sorted(commonRows), commonNames), commonRows.length + ' 个');
const totalFields = M.types.reduce((a, t) => a + t.params.length, 0);
ok('BLOCKS.md 头部计数 == 清单', doc.includes('组件 ' + jsTypes.length + ' 个 / 参数 ' + totalFields + ' 个'));
ok('BLOCKS.md 含 html 小节与 maxLines / 限行说明',
  docSections.html && doc.includes('### 富文本 · `html`') && doc.includes('`maxLines`') && doc.includes('`lines`'));
ok('BLOCKS.md 含 sanitize 规则与保留标签说明',
  doc.includes('UI.sanitizeHtml') && doc.includes('javascript:') && doc.includes('table') && doc.includes('figcaption'));

/* ---------------- 4) 生成输出无构建痕迹 / 幂等 ---------------- */
const pyFile = read('app/src/main/python/widgets.py');
const traceRe = /(勿手改|本文件由[^\n]*生成|由\s*`?[^`\n]*manifest[^`\n]*`?\s*生成|脚本生成|由 build 生成)/;
ok('widgets.py 无构建痕迹', !traceRe.test(pyFile));
ok('BLOCKS.md 无构建痕迹', !traceRe.test(doc));
const genCheck = spawnSync('node', [path.join(ROOT, 'scripts/gen_widgets_py.cjs'), '--check'], {
  cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
});
ok('生成器 --check 幂等（widgets.py + BLOCKS.md 与清单一致）', genCheck.status === 0,
  (genCheck.stdout || '').trim().split(/\r?\n/).join(' | '));
const genRun = spawnSync('node', [path.join(ROOT, 'scripts/gen_widgets_py.cjs'), '--check'], {
  cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
});
ok('生成器连续复跑输出相同', genRun.status === 0 && genRun.stdout === genCheck.stdout);

/* ---------------- 5) Python 输出语义 ---------------- */
ok('Python Html/Richtext/Rich build() 等价', py.htmlEq);
ok('Python create(html/richtext/rich) 等价', py.createEq);
ok('Python Text maxLines / lines 等价', py.textAliasEq);
ok('Python Html text/content/html 字段别名等价', py.htmlAliasEq);
ok('Python 未知参数报错', py.unknownRejected === true);
ok('Python 返回 blocks 含 html 块与 maxLines',
  py.blocks[0].type === 'html' && py.blocks[0].maxLines === 3 && py.blocks[1].type === 'html' &&
  py.blocks[2].type === 'html' && py.blocks[2].maxLines === 2 && py.blocks[3].maxLines === 2);
ok('Python Html/Rich 输出字段统一为 html',
  py.blocks[0].html === SAMPLE && py.blocks[1].html === DANGER && py.blocks[2].html === SAMPLE);

/* ---------------- 6) headless：真实 core.js 渲染等价 ---------------- */
const inject = `
<script>
${pagePrelude(TAG)}
(function(){
  var PY = JSON.parse(${jsEmbed(JSON.stringify(py.blocks))});
  var PY_HTML = JSON.parse(${jsEmbed(JSON.stringify(py.jsHtml))});
  var PY_TEXT = JSON.parse(${jsEmbed(JSON.stringify(py.jsText))});
  var SAMPLE = JSON.parse(${jsEmbed(JSON.stringify(SAMPLE))});
  var DANGER = JSON.parse(${jsEmbed(JSON.stringify(DANGER))});
  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      try {
        await wait(300);

        var host = document.createElement('div');
        host.id = 'py-host';
        document.body.appendChild(host);
        host.innerHTML = UI.blocks(PY);

        var ref = document.createElement('div');
        ref.id = 'ref-host';
        document.body.appendChild(ref);
        ref.innerHTML = UI.blocks([
          { type: 'html', id: 'py-html', html: SAMPLE, maxLines: 3 },
          { type: 'richtext', id: 'py-richtext', html: DANGER },
          { type: 'rich', id: 'py-rich', html: SAMPLE, maxLines: 2 },
          { type: 'text', id: 'py-text', text: '纯文本限行', maxLines: 2 }
        ]);

        checks['1.1 Python 块渲染 == JS core.js html/richtext/rich 渲染'] = host.innerHTML === ref.innerHTML;
        checks['1.2 三个 html 块都已渲染'] = host.querySelectorAll('.cb.cb-html').length === 3;
        checks['1.3 行内 b / a 保留'] = (function(){
          var b = host.querySelector('#sample-b'), a = host.querySelector('#sample-a');
          return !!b && b.tagName === 'B' && !!a && /^https:\\/\\/example\\.com\\/a$/.test(a.getAttribute('href') || '');
        })();
        checks['1.4 表格保留'] = (function(){
          var td = host.querySelector('#sample-t #sample-td');
          return !!td && td.textContent === '格';
        })();
        checks['1.5 图注 figure/figcaption/img 保留'] = (function(){
          var f = host.querySelector('#sample-f'), cap = host.querySelector('#sample-cap'), img = host.querySelector('#sample-img');
          return !!f && !!cap && cap.tagName === 'FIGCAPTION' && cap.textContent === '图注' && !!img;
        })();
        checks['1.6 sanitize：script/object/embed/base/meta/link 已移除'] = (function(){
          var d = host.querySelector('#py-danger');
          if (!d) return false;
          return !d.querySelector('script') && !d.querySelector('object') && !d.querySelector('embed') &&
            !d.querySelector('base') && !d.querySelector('meta') && !d.querySelector('link');
        })();
        checks['1.7 sanitize：onerror 与 javascript: 链接已移除且未执行'] = (function(){
          var img = host.querySelector('#py-badimg'), a = host.querySelector('#py-badlink');
          return !!img && !img.hasAttribute('onerror') && !!a && !/^\\s*javascript:/i.test(a.getAttribute('href') || '') &&
            window.__PY_PWN === undefined;
        })();
        checks['1.8 行内 i 保留'] = (function(){
          var i = host.querySelector('#py-italic');
          return !!i && i.tagName === 'I' && i.textContent === '保留的行内标签';
        })();
        checks['1.9 html maxLines=3 → clamp + --lines:3'] = (function(){
          var w = host.querySelector('#py-html > .cb-html');
          return !!w && w.classList.contains('clamp') && /--lines:\\s*3/.test(w.getAttribute('style') || '');
        })();
        checks['1.10 richtext 无 maxLines → 不 clamp'] = (function(){
          var w = host.querySelector('#py-richtext > .cb-html');
          return !!w && !w.classList.contains('clamp');
        })();
        checks['1.11 rich lines=2 → clamp + --lines:2'] = (function(){
          var w = host.querySelector('#py-rich > .cb-html');
          return !!w && w.classList.contains('clamp') && /--lines:\\s*2/.test(w.getAttribute('style') || '');
        })();
        checks['1.12 text maxLines=2 → clamp + --lines:2'] = (function(){
          var w = host.querySelector('#py-text > .cb-text');
          return !!w && w.classList.contains('clamp') && /--lines:\\s*2/.test(w.getAttribute('style') || '');
        })();

        checks['2.1 JS W.Html build() == Python Html build()'] = JSON.stringify(W.Html(SAMPLE).id('py-html').maxLines(3).build()) === JSON.stringify(PY_HTML);
        checks['2.2 JS W.Text build() == Python Text build()'] = JSON.stringify(W.Text('纯文本限行').id('py-text').maxLines(2).build()) === JSON.stringify(PY_TEXT);
        checks['2.3 BlocksManifest.byType(richtext/rich) → html'] = (function(){
          var a = BlocksManifest.byType('richtext'), b = BlocksManifest.byType('rich'), c = BlocksManifest.byType('html');
          return !!a && !!b && !!c && a.type === 'html' && b.type === 'html' && a === c && b === c;
        })();
        checks['2.4 清单类型数 == W.list 长度'] = BlocksManifest.types.length === W.list().length;

        report(checks);
      } catch (e) {
        out({ pass: false, error: String((e && e.stack) || e), checks: checks });
      }
    })();
  });
})();
</script>
`;
let results;
try {
  results = runHeadless({ inject, tag: TAG, htmlName: 'blocks-doc-sync.html', timeout: 180000 });
} catch (e) {
  console.log('FAIL  headless 失败: ' + String((e && e.message) || e));
  console.log('---- 静态结果：' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(1);
}
for (const o of results) {
  for (const k of Object.keys(o.checks || {})) ok(k, !!o.checks[k]);
  if (o.error) { fail++; console.log('FAIL  harness error: ' + o.error); }
}

console.log('---- ' + pass + ' PASS / ' + fail + ' FAIL');
if (fail) { console.log('BLOCKS DOC SYNC FAILED'); process.exit(1); }
console.log('BLOCKS DOC SYNC PASS');
