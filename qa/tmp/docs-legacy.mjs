#!/usr/bin/env node
/*
 * docs-legacy.mjs —— 0.8.1 容器契约文档门禁（docs 里不得出现 0.7.x 旧术语）
 *
 * 用法：
 *   node qa/tmp/docs-legacy.mjs [root]
 *
 * 背景：0.8.1 起引擎是纯容器，不提供任何现成页面。旧文档/旧示例若残留
 * 「引擎自动出列表/详情/筛选页、通用 HTML 抽取、parse_chapter」等描述，会与
 * SCRIPT_API.md / VIEW-API.md 的容器契约矛盾。
 *
 * 扫描范围：docs/ 下所有 .md / .js / .py。
 * 明确排除（历史记录或记录被删机制的文档，不受本门禁约束）：
 *   docs/RELEASE.md、docs/QA_LOG.md、docs/TEST_EVIDENCE.md、docs/ARCHITECTURE.md、docs/audit/**
 *   - RELEASE/QA_LOG/TEST_EVIDENCE 是历史快照，保留旧事实；
 *   - ARCHITECTURE.md 头部标明 history，并有意记录 0.8.1 被删除的旧机制；
 *   - audit/** 是历史审核档案。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, '..', '..'));

/* 旧契约术语名单（0.8.1 容器契约下不得出现在当前文档里）。 */
const TERMS = [
  'genericExtract',          // 旧引擎通用抽取函数
  'genericHeroes',           // 旧引擎轮播抽取函数
  'navTree',                 // 旧引擎导航树抽取（含 navTreeOf）
  '通用提取',                // 旧「引擎通用提取」描述
  '通用抽取',                // 旧「引擎通用抽取」描述
  'tagFilter',               // 旧浏览页标签筛选字段
  'onFilter',                // 旧筛选回调
  'parse_chapter',           // 旧文档阅读器章节钩子
  '自动列表',                // 旧引擎自动列表页描述
  '自动详情',                // 旧引擎自动详情页描述
  '自动分页',                // 旧引擎自动分页描述
  '自动生成标签行',          // 旧引擎自动标签行
  '引擎提供页面',            // 旧「引擎提供页面」描述
  '引擎提供列表',            // 旧「引擎提供列表页」描述
  '引擎提供详情',            // 旧「引擎提供详情页」描述
  '引擎提供的页面',          // 同上，另一写法
];

/* 历史/删除记录文档：不当作当前契约，跳过扫描。 */
const EXCLUDE_FILES = new Set([
  'docs/RELEASE.md',
  'docs/QA_LOG.md',
  'docs/TEST_EVIDENCE.md',
  'docs/ARCHITECTURE.md',
]);

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (/\.(md|js|py)$/i.test(ent.name)) out.push(full);
  }
  return out;
}

function relOf(root, file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function excluded(rel) {
  if (EXCLUDE_FILES.has(rel)) return true;
  if (rel.startsWith('docs/audit/')) return true;
  return false;
}

const files = walk(path.join(ROOT, 'docs'), []).filter(file => !excluded(relOf(ROOT, file)));
const fails = [];
for (const file of files) {
  const rel = relOf(ROOT, file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const term of TERMS) {
      if (line.includes(term)) fails.push(`${rel}:${idx + 1}: ${term} :: ${line.trim()}`);
    }
  });
}

console.log('docs-legacy: ' + files.length + ' files scanned; ' + TERMS.length + ' legacy terms blocked');
console.log('  terms: ' + TERMS.join(', '));
if (fails.length) {
  console.log('FAIL docs-legacy: ' + fails.length + ' hit(s)');
  for (const f of fails) console.log('  ' + f);
  process.exit(1);
}
console.log('PASS docs-legacy: no legacy terms in current docs');
