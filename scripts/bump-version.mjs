#!/usr/bin/env node
/**
 * 版本号一键升级（带原子断言，改完自检，不一致直接退出非 0）
 * ------------------------------------------------------------
 * 用法：node scripts/bump-version.mjs 0.9.0 164
 *
 * 为什么需要它：此前用 python 脚本做版本替换，出现过
 *   1) 把 docs/RELEASE.md 里「0.8.3 / 162」的历史标题也改成新版本
 *   2) 漏改 build.gradle / AndroidManifest / version.json
 * 导致出包审计连续失败。本脚本：
 *   - 只改「当前版本」的位置（按已知文件与已知模式精确替换）
 *   - RELEASE.md / releases/README.md 只在新版本缺条目时插入新条目，**不动历史标题**
 *   - 改完自检 8 处副本，全部一致才成功
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] && /^\d/.test(process.argv[2]) ? process.cwd() : process.argv[2] || process.cwd();
const [ver, code] = process.argv.slice(2).filter((x) => /^[0-9]/.test(x));
if (!ver || !code) {
  console.error('用法: node scripts/bump-version.mjs <version> <code>   例: node scripts/bump-version.mjs 0.9.0 164');
  process.exit(2);
}

const problems = [];
const changed = [];

function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function writeIf(p, s) {
  const old = read(p);
  if (old === s) return false;
  fs.writeFileSync(p, s, 'utf8');
  changed.push(path.relative(root, p).replace(/\\/g, '/'));
  return true;
}
function must(cond, msg) {
  if (!cond) problems.push(msg);
}

/* ---------- 1) 精确替换的普通文件 ---------- */
function bumpSimple(rel, replacers) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    problems.push(`缺文件 ${rel}`);
    return;
  }
  let s = read(p);
  for (const [re, to] of replacers) s = s.replace(re, to);
  writeIf(p, s);
}

bumpSimple('app/build.gradle', [
  [/(versionCode\s+)\d+/, `$1${code}`],
  [/(versionName\s+')([^']+)(')/, `$1${ver}$3`],
]);
bumpSimple('app/src/main/AndroidManifest.xml', [
  [/(android:versionCode=")\d+(")/, `$1${code}$2`],
  [/(android:versionName=")[^"]+(")/, `$1${ver}$2`],
]);
bumpSimple('app/src/main/assets/js/core.js', [
  [/(version:\s*')[^']+(')/, `$1${ver}$2`],
  [/(versionCode:\s*)\d+/, `$1${code}`],
]);
bumpSimple('scripts/audit-info.ps1', [
  [/(\$expectedVersion\s*=\s*')[^']+(')/, `$1${ver}$2`],
  [/(\$expectedCode\s*=\s*')[^']+(')/, `$1${code}$2`],
]);

/* ---------- 2) version.json ---------- */
for (const rel of ['docs/version.json', 'releases/version.json']) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    problems.push(`缺文件 ${rel}`);
    continue;
  }
  const d = JSON.parse(read(p));
  d.version = ver;
  d.versionCode = Number(code);
  writeIf(p, JSON.stringify(d, null, 2) + '\n');
}

/* ---------- 3) README / docs/index.md 的品牌行 ---------- */
for (const rel of ['README.md', 'docs/index.md']) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) continue;
  let s = read(p);
  // 仅替换与「当前版本」同行的 0.x.y 与 (code)，避免动历史行
  s = s.split('\n').map((line) => {
    if (!/版本|version/i.test(line)) return line;
    return line.replace(/(0\.\d+\.\d+)/, ver).replace(/(?<=[^\d])(\d{3})(?=[^\d])/, code);
  }).join('\n');
  writeIf(p, s);
}

/* ---------- 4) RELEASE.md / releases/README.md：只在缺新条目时插入 ---------- */
for (const rel of ['docs/RELEASE.md', 'releases/README.md']) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) continue;
  let s = read(p);
  const head = `## ${ver} / ${code}`;
  if (s.includes(head)) continue;
  const entry = `${head}

- 版本升级（待补发布说明）。

`;
  const m = s.match(/^## /m);
  s = m ? s.slice(0, m.index) + entry + s.slice(m.index) : s + '\n' + entry;
  writeIf(p, s);
}

/* ---------- 5) 自检：8 处副本必须一致 ---------- */
const checks = [];
function checkOne(label, ok, detail) {
  checks.push({ label, ok, detail });
  if (!ok) problems.push(`${label} 不一致：${detail}`);
}

try {
  const gradle = read(path.join(root, 'app/build.gradle'));
  checkOne('build.gradle', new RegExp(`versionCode\\s+${code}\\b`).test(gradle) && gradle.includes(`versionName '${ver}'`), 'versionCode/versionName');
  const mani = read(path.join(root, 'app/src/main/AndroidManifest.xml'));
  checkOne('AndroidManifest', mani.includes(`android:versionCode="${code}"`) && mani.includes(`android:versionName="${ver}"`), 'versionCode/versionName');
  const core = read(path.join(root, 'app/src/main/assets/js/core.js'));
  checkOne('core.js', core.includes(`version: '${ver}'`) && new RegExp(`versionCode:\\s*${code}\\b`).test(core), 'version/versionCode');
  const audit = read(path.join(root, 'scripts/audit-info.ps1'));
  checkOne('audit-info.ps1', audit.includes(`'${ver}'`) && audit.includes(`'${code}'`), 'expectedVersion/expectedCode');
  for (const rel of ['docs/version.json', 'releases/version.json']) {
    const d = JSON.parse(read(path.join(root, rel)));
    checkOne(rel, d.version === ver && Number(d.versionCode) === Number(code), `${d.version}/${d.versionCode}`);
  }
  for (const rel of ['docs/RELEASE.md', 'releases/README.md']) {
    const s = read(path.join(root, rel));
    checkOne(rel, s.includes(`## ${ver} / ${code}`), s.includes(`## ${ver} / ${code}`) ? '标题存在' : '缺少新版本条目');
    const hasHistory = /^## \d+\.\d+\.\d+ \/ \d+$/m.test(s);
    checkOne(`${rel} 历史标题`, hasHistory, hasHistory ? '历史标题完好' : '历史版本标题被破坏');
  }
} catch (e) {
  problems.push('自检异常：' + (e && e.message));
}

console.log(`\n目标版本: ${ver} / ${code}`);
if (changed.length) console.log('已修改:\n  ' + changed.join('\n  '));
else console.log('没有文件被修改（可能已是目标版本）');
console.log('\n自检:');
for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.label}  (${c.detail})`);

if (problems.length) {
  console.error('\nFAIL: ' + problems.length + ' 个问题');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('\nPASS: 8 处版本副本全部一致');
