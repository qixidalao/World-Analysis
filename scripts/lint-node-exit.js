#!/usr/bin/env node
/* node-exit 门禁（0.8.1）
 *
 * in-process `node::Start` 下 `process.exit(0)` 会直接杀进程/破坏 JNI 线程语义，
 * 打包进 APK 的 JS 必须只关闭 socket（并让 Java 侧调用 node::Stop()）。
 * 0.7.x 的 assets 里没有 in-process Node；这条门禁防止以后把 bootstrap 的 exit 带进来。
 *
 * 用法：node scripts/lint-node-exit.js   （PASS 退出 0，发现 process.exit 退出 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const targets = [
  path.join(root, 'app', 'src', 'main', 'assets'),
  path.join(root, 'app', 'src', 'main', 'cpp')
];
const hits = [];

function walk(dir) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of list) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(p); continue; }
    if (!/\.(js|mjs|cjs|cc|cpp|c|h)$/i.test(ent.name)) continue;
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (/\bprocess\s*\.\s*exit\s*\(/.test(lines[i])) {
        hits.push(path.relative(root, p) + ':' + (i + 1) + '  ' + lines[i].trim().slice(0, 140));
      }
      if (/\bnode::Start\s*\(/.test(lines[i]) && !/\/\//.test(lines[i].slice(0, lines[i].indexOf('node::Start')))) {
        /* node::Start 本身允许存在；要求同一文件有 node::Stop 供 Java 侧调用。 */
        if (!/\bnode::Stop\s*\(/.test(text)) {
          hits.push(path.relative(root, p) + ':' + (i + 1) + '  node::Start 存在但同文件没有 node::Stop');
        }
      }
    }
  }
}

for (const d of targets) walk(d);

if (hits.length) {
  console.log('NODE EXIT FAIL: in-process Node 不能用 process.exit 退出，改为只关 socket + Java 侧 node::Stop()');
  for (const h of hits) console.log('  ' + h);
  process.exit(1);
}
console.log('NODE EXIT PASS: 打包资产无 process.exit(...)；node::Start 若存在则同时提供 node::Stop');
