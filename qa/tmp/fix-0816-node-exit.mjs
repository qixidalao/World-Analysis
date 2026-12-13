#!/usr/bin/env node
/* 0.8.1 第 7 条断言：Node 退出语义。
 *
 * 背景：in-process `node::Start` 下 `process.exit(0)` 会直接杀进程，正确做法是
 * bootstrap 只关闭 socket，Java 侧调用 `node::Stop()`。
 * 本工作树是 release/0.7.0 线，没有 node runtime（node 侧实现/修复归 wt-node）；
 * 这里落地的是「可复跑门禁」：打包资产里出现 process.exit 就失败；
 * 若以后引入 node::Start，同文件必须提供 node::Stop 供 Java 侧调用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 200) : ''));
}

const lint = spawnSync(process.execPath, [path.join(root, 'scripts', 'lint-node-exit.js')], { encoding: 'utf8' });
check('lint-node-exit 退出 0', lint.status === 0, (lint.stdout || '').trim() + (lint.stderr || '').trim());

let hits = 0;
function walk(d) {
  let list = [];
  try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of list) {
    const p = path.join(d, ent.name);
    if (ent.isDirectory()) { walk(p); continue; }
    if (!/\.(js|mjs|cjs)$/i.test(ent.name)) continue;
    const t = fs.readFileSync(p, 'utf8');
    if (/\bprocess\s*\.\s*exit\s*\(/.test(t)) { hits++; console.log('  hit: ' + path.relative(root, p)); }
  }
}
walk(path.join(root, 'app', 'src', 'main', 'assets'));
check('assets 无 process.exit', hits === 0, 'hits=' + hits);

check('node bootstrap 只关 socket、不再 process.exit（合并树）',
  (function () {
    const boot = path.join(root, 'app', 'src', 'main', 'assets', 'node', 'bootstrap.js');
    if (!fs.existsSync(boot)) return false;
    const t = fs.readFileSync(boot, 'utf8');
    return !/\bprocess\s*\.\s*exit\s*\(/.test(t) && /function shutdown\s*\(/.test(t) && /sock\.destroy\(\)/.test(t);
  })(),
  'bootstrap 关闭 socket + 清 RPC 定时器，事件循环排空后 node::Start 返回');

const fail = results.filter(function (r) { return !r.ok; });
console.log('\n' + (fail.length ? 'FIX-0816 FAIL (' + fail.length + ')' : 'FIX-0816 PASS (' + results.length + ')'));
process.exit(fail.length ? 1 : 0);
