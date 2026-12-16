#!/usr/bin/env node
/**
 * legacy-code.mjs — 功能代码里 0.8.1 已废弃的 0.7.x 页面机制断言
 * ------------------------------------------------------------
 * 扫描范围（只扫功能代码，不扫测试夹具/历史文档/第三方库）：
 *   app/src/main/assets/index.html
 *   app/src/main/assets/js/**\/*.js
 * 排除：
 *   assets/node/**（Node 隔离运行时，由并行任务维护）
 *   assets/lang/**、*.min.js（第三方/压缩代码）
 *   qa/**、docs/**（断言自身与历史记录会故意提到旧词）
 *
 * 禁止的旧机制（0.8.1 纯容器契约）：
 *   - parse_chapter 章节钩子
 *   - detail.kind / detail.tryit / detail.devtools / detail.embed /
 *     detail.chapters / detail.terminal / detail.blocks 等内置页面元数据
 *   - App.pages['doc'|'tryit'] 与 go('doc'|'tryit') 旧内置页路由
 *   - index.html 重新加载已删除的 js/pages/doc.js / tryit.js
 *   - __docDockCleanup / hasDocPage 旧文档页挂接
 *   - parse() 返回旧页面结构：type:'home'|'detail'|'player' /
 *     return { type:'list' } / heroes: / sections: / d.type === 'home' 型分发
 *
 * 白名单：确需保留的历史兼容必须在 WHITELIST 里逐行写明原因，
 * 且匹配具体代码行（不是整文件豁免），避免吞掉新回归。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || process.cwd());
const assets = path.join(root, 'app', 'src', 'main', 'assets');
const indexHtml = path.join(assets, 'index.html');

const RULES = [
  { id: 'parse_chapter', re: /\bparse_chapter\b/, desc: '旧文档/阅读器章节钩子' },
  ...['kind', 'tryit', 'tryIt', 'devtools', 'devTools', 'embed', 'chapters', 'terminal'].map((k) => ({
    id: 'detail.' + k,
    re: new RegExp('\\bdetail\\.' + k + '\\b'),
    desc: '0.7.x detail 页面元数据'
  })),
  { id: 'detail.blocks', re: /\bdetail\.blocks\b|\bdetail\s*\[\s*['"]blocks['"]\s*\]/, desc: '0.7.x detail.blocks 页面结构' },
  { id: 'old-page-route', re: /\bApp\.pages\[\s*['"](?:doc|tryit)['"]\s*\]/, desc: '旧内置页注册' },
  { id: 'old-page-go', re: /\bgo\(\s*['"](?:doc|tryit)['"]/, desc: '导航到旧内置页' },
  { id: 'old-page-script', re: /js\/pages\/(?:doc|tryit)\.js/, desc: 'index.html 仍加载已删除的旧内置页' },
  { id: 'doc-dock', re: /__docDockCleanup\b|\bhasDocPage\b/, desc: '旧文档页挂接/清理逻辑' },
  { id: 'page-type-literal', re: /\btype\s*:\s*['"](?:home|detail|player)['"]/, desc: '旧页面根 type' },
  { id: 'list-page-return', re: /\breturn\s*\{\s*type\s*:\s*['"]list['"]/, desc: '旧列表页根结构' },
  { id: 'legacy-page-fields', re: /\b(?:heroes|sections)\s*:/, desc: '旧页面字段 heroes/sections' },
  {
    id: 'legacy-type-dispatch',
    re: /\b[a-zA-Z_$][\w$]*\.type\s*===?\s*['"](?:home|list|detail|player)['"]/,
    desc: '按旧页面 type 分发'
  }
];

/* 逐行、按具体代码匹配的白名单；每条都写明为什么是 C（历史兼容）。 */
const WHITELIST = [
  {
    file: 'js/engine.js',
    match: /\btype:\s*'detail',\s*detail:\s*\{/,
    reason: 'C 规则引擎只产出数据（不参与页面路由）；旧形状供 MCP data_parse 摘要与既有规则测试使用'
  },
  {
    file: 'js/engine.js',
    match: /\breturn\s*\{\s*type:\s*'home',\s*heroes:\s*\[\],\s*cats:\s*\[\],\s*sections:/,
    reason: 'C 规则引擎只产出数据（不参与页面路由）；旧形状供 MCP data_parse 摘要使用'
  },
  {
    file: 'js/engine.js',
    match: /\breturn\s*\{\s*type:\s*'list',\s*title:/,
    reason: 'C 规则引擎只产出数据（不参与页面路由）；旧形状供 MCP data_parse 摘要使用'
  },
  {
    file: 'js/mcp.js',
    match: /\bd\.type\s*===\s*'(?:home|list|detail|player)'/,
    reason: 'C data_parse 摘要必须兼容规则/旧脚本仍会返回的 0.7.x 数据形状'
  },
  {
    file: 'js/mcp.js',
    match: /\b(?:type:\s*'(?:home|list|detail|player)'|heroes:|sections:)/,
    reason: 'C 旧数据摘要输出字段，不是页面渲染路径'
  },
  {
    file: 'js/sui.js',
    match: /\bS\.home\s*=.*type:\s*'home'/,
    reason: 'C docs/PRESENTATION.md 约定 Sui.page/Sui.home 的 type 仅脚本自用，引擎不读'
  },
  {
    file: 'js/pages/app-run.js',
    match: /data\.detail\.embed/,
    reason: 'C 旧脚本应用（0.7.x 导入）仍从 detail.embed 取 HTML 的兼容分支，不宣传'
  },
  {
    file: 'js/cache/policy.js',
    match: /\b(?:out\.type|d\.type)\s*===\s*'detail'/,
    reason: 'C 用户本地缓存里可能残留 0.7.x detail 条目，缓存瘦身需兼容旧数据'
  }
];

function listTargets() {
  const out = [{ abs: indexHtml, rel: 'index.html' }];
  const jsDir = path.join(assets, 'js');
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node' || ent.name === 'lang' || ent.name === 'vendor') continue;
        walk(abs);
      } else if (ent.isFile() && ent.name.endsWith('.js') && !/\.min\.js$/.test(ent.name)) {
        out.push({ abs, rel: 'js/' + path.relative(jsDir, abs).split(path.sep).join('/') });
      }
    }
  })(jsDir);
  return out;
}

function whitelisted(file, line) {
  return WHITELIST.find((w) => w.file === file && w.match.test(line));
}

const targets = listTargets();
const used = new Set();
const findings = [];
let scannedLines = 0;

for (const t of targets) {
  if (!fs.existsSync(t.abs)) {
    findings.push(`${t.rel}:0: [missing] 文件不存在`);
    continue;
  }
  const lines = fs.readFileSync(t.abs, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    scannedLines++;
    for (const r of RULES) {
      r.re.lastIndex = 0;
      if (!r.re.test(line)) continue;
      const w = whitelisted(t.rel, line);
      if (w) {
        used.add(w);
        continue;
      }
      findings.push(`${t.rel}:${i + 1}: [${r.id}] ${line.trim().slice(0, 180)}`);
    }
  });
}

const stale = WHITELIST.filter((w) => !used.has(w));
if (stale.length) {
  for (const w of stale) console.log(`WARN 白名单已无命中（可清理）：${w.file} ${w.match}`);
}

if (findings.length) {
  console.log('FAIL legacy-code: 功能代码仍包含已废弃的 0.7.x 旧机制：');
  for (const f of findings) console.log('  ' + f);
  process.exit(1);
}

console.log(`legacy-code: ${targets.length} files, ${scannedLines} lines scanned; ${RULES.length} legacy rules; ${WHITELIST.length} whitelisted compat sites`);
console.log('PASS legacy-code: no deprecated 0.7.x page mechanisms in functional code');
