#!/usr/bin/env node
/* lint-native-select.js —— 防回归：禁止业务代码再写原生下拉。
 *
 * 规则（0.6.8 起）：
 *   app/src/main/assets/js/pages 下的 js 与 js 根目录的 js 中
 *   不允许出现 `<select` 或 createElement('select')/createElement("select")。
 * 需要下拉时用 UI.picker({...})（见 docs/COMPONENT_LIBRARY.md「UI.picker」）。
 * 出现即 FAIL，打印 文件:行号 与片段。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const jsRoot = path.join(root, 'app/src/main/assets/js');
const files = [];

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.js$/.test(name)) files.push(p);
  }
}
walk(jsRoot);
const pagesDir = path.join(jsRoot, 'pages') + path.sep;

const patterns = [
  { re: /<select\b/i, what: '原生 <select 标签' },
  { re: /createElement\s*\(\s*['"]select['"]\s*\)/i, what: "createElement('select')" }
];

const hits = [];
for (const f of files) {
  const inPages = f.startsWith(pagesDir);
  const inJsRoot = path.dirname(f) === jsRoot;
  if (!inPages && !inJsRoot) continue;
  const src = fs.readFileSync(f, 'utf8');
  const lines = src.split(/\r?\n/);
  for (const rule of patterns) {
    lines.forEach((line, i) => {
      if (rule.re.test(line)) {
        hits.push({ file: path.relative(root, f).replace(/\\/g, '/'), line: i + 1, what: rule.what, text: line.trim().slice(0, 160) });
      }
    });
  }
}

if (hits.length) {
  console.error('FAIL: 发现原生下拉（0.6.8 起必须用 UI.picker）');
  for (const h of hits) console.error('  ' + h.file + ':' + h.line + '  [' + h.what + ']  ' + h.text);
  console.error('\n修法：用 UI.picker({ title, value, options:[{value,label}], anchor, onPick })；');
  console.error('      声明式块用 { type:"select", options:[...] }（渲染层已走 picker）。');
  process.exit(1);
}
console.log('PASS: 无原生 select（扫描 ' + files.length + ' 个 JS 文件）');
