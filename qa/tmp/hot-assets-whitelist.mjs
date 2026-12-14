/* qa/tmp/hot-assets-whitelist.mjs — 白名单：只允许 js/、css/、assets/docs/，拒绝 java/native/dex/manifest。
 *
 * 用法：node qa/tmp/hot-assets-whitelist.mjs
 */
import { isAllowedPath, parseManifest, sign, sha256Hex } from '../../scripts/hot-assets-lib.mjs';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

/* ---- 允许的前缀 ---- */
const allowed = [
  'js/core.js',
  'js/pages/settings-update.js',
  'js/ui/kit.js',
  'css/extra-d2.css',
  'css/tokens.css',
  'assets/docs/HOT-UPDATE.md',
  'assets/docs/api/README.md'
];
for (const rel of allowed) check('允许 ' + rel, isAllowedPath(rel) === true);

/* ---- 拒绝：java/native/dex/manifest ---- */
const denied = [
  'java/com/rou/parser/MainActivity.java',
  'app/src/main/java/com/rou/parser/MainActivity.java',
  'lib/arm64-v8a/libnode.so',
  'js/libx.so',
  'AndroidManifest.xml',
  'androidmanifest.xml',
  'classes.dex',
  'assets/META-INF/cert.rsa',
  'res/values/strings.xml',
  'index.html',
  'resources.json',
  'hls.min.js',
  'js//core.js',
  'js/../java/X.java',
  '../js/core.js',
  '/js/core.js',
  'js\\core.js',
  'js/',
  'css/',
  'assets/docs/',
  '',
  '   ',
  null
];
for (const rel of denied) check('拒绝 ' + JSON.stringify(rel), isAllowedPath(rel) === false);

/* ---- 清单层面：混入一个坏路径 → 整份清单拒绝（不能只跳过那一个文件） ---- */
const h = sha256Hex('x');
const good = {
  assets: '2026.12.14.2',
  shell: { min: 163, max: 999 },
  notes: '白名单测试',
  files: { 'js/core.js': 'sha256:' + h }
};
const signedGood = { ...good, sig: sign(good) };
let goodParsed = null;
try { goodParsed = parseManifest(signedGood); } catch (e) { }
check('合法清单可解析', !!goodParsed && goodParsed.files['js/core.js'] === h);

const mixed = {
  ...good,
  files: { 'js/core.js': 'sha256:' + h, 'java/Evil.java': 'sha256:' + h }
};
const signedMixed = { ...mixed, sig: sign(mixed) };
let mixedErr = '';
try { parseManifest(signedMixed); } catch (e) { mixedErr = String(e.message || e); }
check('清单混入 java/ → 整份拒绝', /白名单外路径/.test(mixedErr), mixedErr);

for (const badRel of ['lib/x.so', 'AndroidManifest.xml', 'classes.dex', 'app/build.gradle']) {
  const m = { ...good, files: { 'js/core.js': 'sha256:' + h, [badRel]: 'sha256:' + h } };
  const sm = { ...m, sig: sign(m) };
  let err = '';
  try { parseManifest(sm); } catch (e) { err = String(e.message || e); }
  check('清单混入 ' + badRel + ' → 整份拒绝', /白名单外路径/.test(err), err);
}

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
