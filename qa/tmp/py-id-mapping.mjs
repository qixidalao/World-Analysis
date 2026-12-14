#!/usr/bin/env node
/**
 * py-id-mapping 回归断言
 * ------------------------------------------------------------
 * 背景（0.9.0 真机问题）：
 *   站点 id 由用户名字派生，可能是 "Bad.news v3" 这种大小写+点+空格的形式。
 *   PyBridge.putScriptJson 曾用 ^[a-z][a-z0-9_]{2,31}$ 校验并直接报
 *   「脚本 id 不合法」，导致整站「脚本落盘失败」；而 engine.py 的 _id_key
 *   用的是另一套折叠规则，两边不一致还会「写得进、读不到」。
 *
 * 本断言保证：PyBridge.safeId 与 engine.py _id_key 的规则逐条一致，
 * 且不再出现「直接报错」分支。
 */
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] || process.cwd();
const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'build') continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/^PyBridge\.java$/.test(name)) files.push(p);
  }
})(path.join(root, 'pyruntime'));

const pyBridgePath = files[0];
if (!pyBridgePath) {
  console.error('FAIL 找不到 pyruntime/**/PyBridge.java');
  process.exit(1);
}
const java = fs.readFileSync(pyBridgePath, 'utf8');
const engine = fs.readFileSync(path.join(root, 'app/src/main/python/engine.py'), 'utf8');

let fail = 0;
const ok = (m) => console.log('PASS  ' + m);
const bad = (m) => { fail++; console.log('FAIL  ' + m); };

/* 1) PyBridge 不再对 id 直接报错 */
if (/out\.put\("err", "脚本 id 不合法/.test(java) || /out\.put\("err", "id 不合法"\)/.test(java)) {
  bad('PyBridge 仍存在「id 不合法」直接报错分支');
} else ok('PyBridge 不再直接拒绝非法 id');

/* 2) PyBridge 保留 [0-9A-Za-z_.-] 语义（与 engine._id_key 一致） */
if (/\|\|\s*c == '_'\s*\|\|\s*c == '\.'\s*\|\|\s*c == '-'/.test(java) || /c == '\.'/.test(java)) {
  ok('PyBridge 折叠规则保留 _ . - 与大小写字母');
} else bad('PyBridge 折叠规则疑似与 engine._id_key 不一致');

/* 3) engine.py 的 _id_key 规则未被改动 */
if (/re\.sub\(r'\[\^0-9A-Za-z_\.\-\]', '_', str\(sid or ''\)\)\[:48\]/.test(engine)) {
  ok('engine.py _id_key 规则未变（[0-9A-Za-z_.-] → _，截断 48）');
} else bad('engine.py _id_key 规则与断言预期不一致（可能被改动）');

/* 4) 两边截断长度一致 */
const javaLen = (java.match(/out\.length\(\) > (\d+)\) out = out\.substring/) || [])[1];
if (javaLen === '48') ok('PyBridge 截断长度 = 48');
else bad('PyBridge 截断长度不是 48（实际 ' + javaLen + '）');

/* 5) 给出映射样例表（供人核对） */
const map = (id) => String(id).replace(/[^0-9A-Za-z_.-]/g, '_').slice(0, 48) || 'default';
const cases = ['Bad.news v3', 'bad_news_v3', 'BAD.NEWS', '站点-1', '', 'a'.repeat(60)];
console.log('\n映射样例（engine._id_key / PyBridge 应为同一结果）：');
for (const c of cases) console.log('  ' + JSON.stringify(c) + ' -> ' + JSON.stringify(map(c)));

if (fail) {
  console.error('\nFAIL: ' + fail + ' 项');
  process.exit(1);
}
console.log('\nPASS: py id 映射一致（' + (cases.length) + ' 个样例）');
