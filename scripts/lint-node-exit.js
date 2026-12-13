#!/usr/bin/env node
/* node-exit 门禁（0.8.1）
 *
 * in-process `node::Start` 里调用 `process.exit(0)` 会直接结束整个 App 进程
 * （用户点「重启 Node」/ job 超时时表现为 App 闪退），所以打包资产里禁止 process.exit。
 *
 * 允许的退出方式（二选一）：
 *   1) JS 侧干净退出：assets/node/bootstrap.js 有关闭 socket 的 shutdown 路径，事件循环排空后
 *      node::Start 自然返回，Java 侧 rou-node-main 线程结束；
 *   2) native 侧硬停：同一 cpp 文件里出现 node::Stop(（需要 Environment*，nodejs-mobile 18
 *      的公开头文件没有暴露，本工程走方式 1）。
 *
 * 用法：node scripts/lint-node-exit.js   （PASS 退出 0，发现 process.exit / 无退出策略退出 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const assetsDir = path.join(root, 'app', 'src', 'main', 'assets');
const cppDir = path.join(root, 'app', 'src', 'main', 'cpp');
const hits = [];
const cppFiles = [];

function walk(dir, wantCpp) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of list) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(p, wantCpp); continue; }
    if (wantCpp) {
      if (!/\.(cc|cpp|c|h)$/i.test(ent.name)) continue;
      cppFiles.push(p);
    } else if (!/\.(js|mjs|cjs)$/i.test(ent.name)) continue;
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (/\bprocess\s*\.\s*exit\s*\(/.test(lines[i])) {
        hits.push(path.relative(root, p) + ':' + (i + 1) + '  ' + lines[i].trim().slice(0, 140));
      }
    }
  }
}

walk(assetsDir, false);
walk(cppDir, true);

/* 有 node::Start 就必须有明确的退出策略。 */
let bootstrap = '';
try { bootstrap = fs.readFileSync(path.join(assetsDir, 'node', 'bootstrap.js'), 'utf8'); } catch (e) { }
const jsCleanExit = !/\bprocess\s*\.\s*exit\s*\(/.test(bootstrap) &&
  /function shutdown\s*\(/.test(bootstrap) &&
  /sock\.on\('close'/.test(bootstrap) &&
  /sock\.destroy\(\)/.test(bootstrap);

for (const p of cppFiles) {
  const text = fs.readFileSync(p, 'utf8');
  if (!/\bnode::Start\s*\(/.test(text)) continue;
  const nativeStop = /\bnode::Stop\s*\(/.test(text);
  if (!nativeStop && !jsCleanExit) {
    hits.push(path.relative(root, p) + '  node::Start 存在，但既没有 node::Stop(，'
      + 'assets/node/bootstrap.js 也没有干净关闭 socket 的 shutdown 路径');
  }
}

if (hits.length) {
  console.log('NODE EXIT FAIL: in-process Node 不能用 process.exit 退出；'
    + '应关闭 socket + 清定时器让事件循环自然退出（或 native node::Stop）');
  for (const h of hits) console.log('  ' + h);
  process.exitCode = 1;
} else {
  console.log('NODE EXIT PASS: 打包资产无 process.exit；node::Start 有干净退出路径'
    + (jsCleanExit ? '（bootstrap shutdown → 事件循环排空）' : '（native node::Stop）'));
}
