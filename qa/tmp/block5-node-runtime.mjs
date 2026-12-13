#!/usr/bin/env node
/*
 * block5-node-runtime.mjs — 块 5（Node 网络与安全边界 + P0 单次启动）统一断言入口。
 *
 * 覆盖（7 项路线 E 剩余 + P0）：
 *   1 全局 fetch 不走代理 → 包装为 sv.fetch
 *   2 Cookie eTLD+1 共享（www.v2ex.com → edge.v2ex.com）
 *   3 按域限速 300ms + 重试一次 + 指数退避；Cloudflare 403 不重试
 *   4 DOM 缺失 → hello.degraded + stage=dom + 状态卡可见
 *   5 view.html 统一 sanitize（onerror/javascript: 被清）+ CSP 文档
 *   6 job 响应 capabilities（fs/http/crypto/worker）+ 脚本可检测
 *   7 ctx.ua 两侧一致（块 13 边界）
 *   P0 node::Start 进程内只能一次；已启动后 restart 返回 restart-requires-app-restart
 *
 * 用法：node qa/tmp/block5-node-runtime.mjs [--verbose]
 * 退出码 0 = 全部 PASS。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(HERE, '..', '..');
const VERBOSE = process.argv.includes('--verbose');
const LOG = path.join(HERE, 'block5-node-runtime.log');
const SRC = path.join(WT, 'app/src/main/assets/node');
const BUILD = path.join(WT, 'build/node/assets/node');
const LIB = path.join(BUILD, 'lib');

const NODE_CANDIDATES = [
  process.env.SV_NODE || '',
  'C:/Users/one/apkdev/node-runtime/node18/node.exe',
];
const NODE = NODE_CANDIDATES.find((p) => p && fs.existsSync(p)) || process.execPath;

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

/* 1) 准备 build/node/assets/node：产品资产 + node_prep 打出的 DOM 单文件库 */
fs.mkdirSync(BUILD, { recursive: true });
for (const name of ['bootstrap.js', 'sanitize.js']) {
  fs.copyFileSync(path.join(SRC, name), path.join(BUILD, name));
}
for (const sub of ['samples', 'sites']) {
  const s = path.join(SRC, sub);
  if (fs.existsSync(s)) copyTree(s, path.join(BUILD, sub));
}
const libSources = [
  process.env.SV_NODE_LIBS || '',
  path.join(WT, 'build/node/assets/node/lib'),
  'C:/Users/one/apkdev/wt-node/build/node/assets/node/lib',
  'C:/Users/one/apkdev/private/eval-routes/E-node/lib',
].filter(Boolean);
fs.mkdirSync(LIB, { recursive: true });
for (const name of ['linkedom.cjs', 'nhp.cjs']) {
  const hit = libSources.map((d) => path.join(d, name)).find((p) => fs.existsSync(p));
  if (hit) fs.copyFileSync(hit, path.join(LIB, name));
}
const missingLibs = ['linkedom.cjs', 'nhp.cjs'].filter((n) => !fs.existsSync(path.join(LIB, n)));
if (missingLibs.length) {
  console.error('缺少 DOM 单文件库: ' + missingLibs.join(', ') + '（先跑 scripts/node_prep.ps1，或设置 SV_NODE_LIBS）');
  process.exit(2);
}

const suites = [
  ['P0 单次启动（Java 门禁 + 源码顺序）', 'block5-p0-restart.mjs'],
  ['1/2/3 fetch+Cookie+限速重试', 'nodenet-fetch-cookie.mjs'],
  ['4/5 DOM degraded + sanitize/CSP', 'nodenet-dom-sanitize.mjs'],
  ['6/7 capabilities + ctx.ua', 'nodenet-caps-ua.mjs'],
  ['官方 host 回归（协议/宿主能力/DOM/render）', '../node-runtime-host-test.mjs'],
];

const lines = [];
function say(s) { lines.push(s); console.log(s); }
say('# block5-node-runtime  ' + new Date().toISOString());
say('# node=' + process.version + ' exe=' + NODE);
say('# assets=' + BUILD);

let allPass = true;
for (const [label, rel] of suites) {
  const file = path.join(HERE, rel);
  if (!fs.existsSync(file)) {
    say('FAIL  ' + label + '（缺少 ' + rel + '）');
    allPass = false;
    continue;
  }
  say('');
  say('--- ' + label + ' ---');
  const args = [file];
  if (rel.indexOf('node-runtime-host-test') >= 0) args.push('--assets', BUILD);
  const r = spawnSync(NODE, args, { encoding: 'utf8', cwd: WT, maxBuffer: 64 * 1024 * 1024 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const outLines = out.split(/\r?\n/).filter(Boolean);
  const pass = (out.match(/RESULT: ALL PASS/g) || []).length > 0;
  const passCount = (out.match(/pass=(\d+) fail=(\d+)/) || []);
  if (VERBOSE) outLines.forEach((l) => say('  ' + l));
  else outLines.filter((l) => /^FAIL/.test(l)).forEach((l) => say('  ' + l));
  if (!pass || r.status !== 0) allPass = false;
  say((pass && r.status === 0 ? 'PASS  ' : 'FAIL  ') + label
    + (passCount.length ? '  (pass=' + passCount[1] + ' fail=' + passCount[2] + ')' : '')
    + (r.status === 0 ? '' : '  exit=' + r.status));
}

say('');
say(allPass ? 'RESULT: ALL PASS（7 项网络/安全边界 + P0 单次启动）' : 'RESULT: FAILED');
fs.writeFileSync(LOG, lines.join('\n') + '\n', 'utf8');
say('# 日志: ' + path.relative(WT, LOG));
process.exit(allPass ? 0 : 1);
