#!/usr/bin/env node
/* lint-design.js —— 设计规范门禁（只报告、不改代码）
   目的：把「按钮高度 10 档、字号 139 处小于 12px、z-index 散落、颜色写死」这些
   靠人肉记忆的问题变成可重复执行的数字，后续每次改动都能看到是变好还是变坏。

   用法：
     node scripts/lint-design.js           # 打印摘要
     node scripts/lint-design.js --json    # 机器可读
     node scripts/lint-design.js --strict  # 超过阈值时 exit 1（给 CI/收口用）

   规则（与 docs/UI-GUIDE.md 对齐）：
     · 按钮高度：只允许 32 / 38 / 44（sm / md / lg）
     · 字号：只允许 11 / 12.5 / 14 / 17 / 20（字阶）
     · z-index：必须用 --z-* token（body.pl-land 等覆盖除外）
     · 颜色：CSS 里尽量用 token，写死 hex 会被计入
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CSS_DIR = path.join(ROOT, 'app/src/main/assets/css');
const BTN_H = new Set([28, 32, 38, 44]); /* xs/sm/md/lg */
/* 正文字阶 11/12.5/14/17/20 + 展示级 24/28/34/40/64（大标题、空态插画文字） */
const FONT_OK = new Set([11, 12.5, 14, 17, 20, 24, 28, 34, 40, 64]);
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const strict = args.includes('--strict');

const files = fs.readdirSync(CSS_DIR).filter(function (f) { return f.endsWith('.css'); });
const issues = { btnHeight: [], fontSize: [], zIndex: [], hex: [] };
/* 这三个文件本来就要写字面色值（皮肤/语义 token/首页预设），单独统计 */
const THEME_FILES = new Set(['tokens.css', 'skins.css', 'home-preset.css']);
const hexComp = [];
const hexTheme = [];

function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

for (const f of files) {
  const src = fs.readFileSync(path.join(CSS_DIR, f), 'utf8');
  /* 按规则块切开，保留选择器，便于报告 */
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(src))) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    const body = m[2];
    const ln = lineOf(src, m.index + 1);
    /* 只统计「按钮/可点击控件」相关选择器的高度 */
    const isPseudo = /::?[a-z-]+\s*$/.test(sel);
    const isBtn = !isPseudo && /(\.btn|button|\[data-act\]|\.btn-)/i.test(sel);
    if (isBtn) {
      const hr = /(?:^|;)\s*height\s*:\s*([0-9.]+)px/g;
      let h;
      while ((h = hr.exec(body))) {
        const v = parseFloat(h[1]);
        if (!BTN_H.has(v)) issues.btnHeight.push({ file: f, line: ln, sel: sel.slice(0, 70), value: v });
      }
    }
    /* min-height 也会决定按钮的渲染高度（0.3.76 就栽在这：门禁只扫 height，44 的 min-height 把 38 档吃掉了） */
    if (isBtn) {
      const mr = /min-height\s*:\s*([0-9.]+)px/g;
      let mm;
      while ((mm = mr.exec(body))) {
        const v = parseFloat(mm[1]);
        if (!BTN_H.has(v)) issues.btnHeight.push({ file: f, line: ln, sel: sel.slice(0, 70) + ' (min-height)', value: v });
      }
    }
    const fr = isPseudo ? /(?!)/g : /font-size\s*:\s*([0-9.]+)px/g;
    let fsz;
    while ((fsz = fr.exec(body))) {
      const v = parseFloat(fsz[1]);
      if (!FONT_OK.has(v)) issues.fontSize.push({ file: f, line: ln, sel: sel.slice(0, 70), value: v });
    }
    const zr = /z-index\s*:\s*(-?[0-9]+)/g;
    let z;
    while ((z = zr.exec(body))) {
      const zv = parseInt(z[1], 10);
      /* 0-30 是组件内部局部叠层（播放器控件、卡片角标），不强制 token；>=31 才是全局层 */
      if (Math.abs(zv) >= 31) issues.zIndex.push({ file: f, line: ln, sel: sel.slice(0, 70), value: zv });
    }
    const hx = /#[0-9a-fA-F]{3,8}\b/g;
    let hh;
    while ((hh = hx.exec(body))) {
      issues.hex.push({ file: f, line: ln, sel: sel.slice(0, 70), value: hh[0] });
      (THEME_FILES.has(f) ? hexTheme : hexComp).push({ file: f, line: ln, sel: sel.slice(0, 70), value: hh[0] });
    }
  }
}

const summary = {
  btnHeight: issues.btnHeight.length,
  fontSize: issues.fontSize.length,
  zIndex: issues.zIndex.length,
  hex: issues.hex.length,
  hexComp: hexComp.length,
  hexTheme: hexTheme.length,
  btnHeightValues: [...new Set(issues.btnHeight.map(function (x) { return x.value; }))].sort(function (a, b) { return a - b; }),
  fontSizeValues: [...new Set(issues.fontSize.map(function (x) { return x.value; }))].sort(function (a, b) { return a - b; })
};

if (asJson) {
  console.log(JSON.stringify({ summary, issues }, null, 2));
} else {
  console.log('设计规范扫描（app/src/main/assets/css）');
  console.log('  按钮高度不合规: ' + summary.btnHeight + ' 处' + (summary.btnHeightValues.length ? '  取值=' + summary.btnHeightValues.join('/') : ''));
  console.log('  字号不在字阶:   ' + summary.fontSize + ' 处' + (summary.fontSizeValues.length ? '  取值=' + summary.fontSizeValues.join('/') : ''));
  console.log('  z-index 写死:   ' + summary.zIndex + ' 处');
  console.log('  组件硬编码色:   ' + summary.hexComp + ' 处（主题文件里的字面量 ' + summary.hexTheme + ' 处不计）');
  const top = function (arr, n) {
    const byK = {};
    arr.forEach(function (x) { const k = x.file + ':' + x.value; byK[k] = (byK[k] || 0) + 1; });
    return Object.keys(byK).sort(function (a, b) { return byK[b] - byK[a]; }).slice(0, n);
  };
  if (issues.btnHeight.length) console.log('  按钮高度 TOP: ' + top(issues.btnHeight, 5).join(', '));
  if (issues.fontSize.length) console.log('  字号 TOP:     ' + top(issues.fontSize, 5).join(', '));
  try {
    const out = path.join(ROOT, 'qa/reports/design-lint.json');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), summary, issues }, null, 2), 'utf8');
    console.log('  明细已写入 qa/reports/design-lint.json');
  } catch (e) { }
}

/* --strict：和基线比，任何一项变大就失败（基线文件首次运行时自动生成） */
if (strict) {
  const bp = path.join(ROOT, 'qa/reports/design-lint.baseline.json');
  let base = null;
  try { base = JSON.parse(fs.readFileSync(bp, 'utf8')); } catch (e) { base = null; }
  if (!base) {
    fs.mkdirSync(path.dirname(bp), { recursive: true });
    fs.writeFileSync(bp, JSON.stringify(summary, null, 2), 'utf8');
    console.log('DESIGN LINT BASELINE CREATED');
  }
  const keys = ['btnHeight', 'fontSize', 'zIndex', 'hexComp'];
  let bad = 0;
  keys.forEach(function (k) {
    if (base && summary[k] > base[k]) { console.log('STRICT FAIL: ' + k + ' ' + summary[k] + ' > baseline ' + base[k]); bad++; }
  });
  if (bad) process.exit(1);
  console.log('DESIGN LINT PASS（≤ 基线）');
}
