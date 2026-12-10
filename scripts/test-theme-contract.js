#!/usr/bin/env node
/* 2.0 主题契约：注册表、token 完整性、正文对比度 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const JS = path.join(ROOT, 'app/src/main/assets/js/themes.js');
const CSS = path.join(ROOT, 'app/src/main/assets/css/skins.css');
const TOKENS = path.join(ROOT, 'app/src/main/assets/css/tokens.css');

function loadThemes() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(JS, 'utf8'), sandbox, { filename: JS });
  return sandbox.window.Themes;
}

function block(css, selector) {
  /* 精确到 `selector {`：只写 selector 会先命中 .home-preset-x 之类的后代规则 */
  /* 传进来的 selector 可能自带 '{'（例如 ':root{'），先剥掉再匹配两种写法 */
  const needle = selector.replace(/\s*\{$/, '');
  let i = css.indexOf(needle + ' {');
  if (i < 0) i = css.indexOf(needle + '{');
  if (i < 0) return '';
  const a = css.indexOf('{', i);
  let d = 0;
  for (let j = a; j < css.length; j++) {
    if (css[j] === '{') d++;
    else if (css[j] === '}') {
      d--;
      if (d === 0) return css.slice(a + 1, j);
    }
  }
  return '';
}
function vars(text) {
  const out = {};
  const re = /--([a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(text))) out[m[1]] = m[2].trim();
  return out;
}
function hex(c) {
  if (!c) return null;
  c = String(c).trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  if (/^#[0-9a-f]{3}$/i.test(c)) return [1, 2, 3].map(i => parseInt(c[i] + c[i], 16));
  return null;
}
function lum(rgb) {
  const a = rgb.map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
}
function ratio(a, b) {
  const x = hex(a), y = hex(b);
  if (!x || !y) return 0;
  const l1 = lum(x), l2 = lum(y);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const Themes = loadThemes();
const css = fs.readFileSync(CSS, 'utf8');
const tokensRoot = vars(block(fs.readFileSync(TOKENS, 'utf8'), ':root{'));
/* skins.css 也有一个 :root 层（会覆盖部分语义 token），不把它合并进来，门禁就是假绿 */
const skinsRoot = vars(block(css, ':root'));
const base = Object.assign({}, tokensRoot, skinsRoot);
const lightBase = Object.assign({}, base, vars(block(fs.readFileSync(TOKENS, 'utf8'), ':root[data-theme="light"]')));
const list = Themes.list();
let fail = 0;

if (list.length !== 5) { console.log('FAIL themes count ' + list.length); fail++; }
else console.log('PASS themes count 5');

const seen = {};
list.forEach(t => {
  if (seen[t.id]) { console.log('FAIL duplicate ' + t.id); fail++; }
  seen[t.id] = 1;
  const dark = Object.assign({}, base, vars(block(css, ':root[data-skin="' + t.id + '"]')));
  const light = Object.assign({}, lightBase, vars(block(css, ':root[data-skin="' + t.id + '"][data-theme="light"]')));
  ['bg', 'txt', 'txt2', 'accent'].forEach(k => {
    if (!dark[k] || !light[k]) { console.log('FAIL ' + t.id + ' missing --' + k); fail++; }
  });
  const dr = ratio(dark.txt, dark.bg);
  const lr = ratio(light.txt, light.bg);
  if (dr < 4.5) { console.log('FAIL ' + t.id + ' dark contrast ' + dr.toFixed(2)); fail++; }
  if (lr < 4.5) { console.log('FAIL ' + t.id + ' light contrast ' + lr.toFixed(2)); fail++; }
  const inkChecks = [
    ['txt2', 4.5], ['txt3', 4.5],
    ['accent-ink', 4.5], ['ok-ink', 4.5], ['warn-ink', 4.5], ['err-ink', 4.5], ['info-ink', 4.5], ['danger-ink', 4.5]
  ];
  /* 固定深底面（终端/代码面板）与主题无关，但上面的文字同样要达标 */
  [['dark', dark], ['light', light]].forEach(function (pair) {
    const mode = pair[0], m = pair[1];
    if (m['code-bg'] && m['code-fg']) {
      const pairs = [['code-fg', m['code-fg']], ['on-deep', m['on-deep']], ['syn-type', m['syn-type']], ['syn-const', m['syn-const']], ['syn-num', m['syn-num']]];
      pairs.forEach(function (pr) {
        if (!pr[1]) return;
        const rr = ratio(pr[1], m['code-bg']);
        if (rr < 4.5) { console.log('FAIL ' + t.id + ' ' + mode + ' --' + pr[0] + ' on --code-bg ' + rr.toFixed(2)); fail++; }
      });
    }
  });
  [['dark', dark], ['light', light]].forEach(function (pair) {
    const mode = pair[0], m = pair[1];
    /* 语义色还要在 surface2 上可读（徽标、选中行底） */
    ['accent-ink', 'err-ink', 'ok-ink', 'warn-ink'].forEach(function (k) {
      if (!m[k] || !m.surface2) return;
      const r2 = ratio(m[k], m.surface2);
      if (r2 < 4.5) { console.log('FAIL ' + t.id + ' ' + mode + ' --' + k + ' on surface2 ' + r2.toFixed(2)); fail++; }
    });
    inkChecks.forEach(function (c) {
      const v = m[c[0]];
      if (!v) { console.log('FAIL ' + t.id + ' ' + mode + ' missing --' + c[0]); fail++; return; }
      const r = ratio(v, m.bg);
      if (r < c[1]) { console.log('FAIL ' + t.id + ' ' + mode + ' --' + c[0] + ' contrast ' + r.toFixed(2)); fail++; }
    });
    const oa = m['on-accent'], ac = m['accent'];
    if (!oa) { console.log('FAIL ' + t.id + ' ' + mode + ' missing --on-accent'); fail++; }
    else { const r2 = ratio(oa, ac); if (r2 < 4.5) { console.log('FAIL ' + t.id + ' ' + mode + ' --on-accent on accent ' + r2.toFixed(2)); fail++; } }
  });

  console.log('PASS ' + t.id + ' contrast dark=' + dr.toFixed(2) + ' light=' + lr.toFixed(2));
});

if (fail) { console.log('THEME CONTRACT FAIL: ' + fail); process.exit(1); }
console.log('THEME CONTRACT PASS: ' + list.length + ' themes');
