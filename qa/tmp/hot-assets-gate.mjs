/* qa/tmp/hot-assets-gate.mjs — 版本闸门与版本比较：资源包只能装进它声明的 shell 版本区间。
 *
 * 用法：node qa/tmp/hot-assets-gate.mjs
 */
import { gateOk, compareVer, parseManifest, sign } from '../../scripts/hot-assets-lib.mjs';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

/* ---- shell 版本闸门（当前 APK versionCode = 163） ---- */
const SHELL = 163;
check('shell 163 落在 [163,999]', gateOk(163, 163, 999) === true);
check('shell 999 边界', gateOk(999, 163, 999) === true);
check('shell 162 太旧被拒', gateOk(162, 163, 999) === false);
check('shell 1000 太新被拒', gateOk(1000, 163, 999) === false);
check('min > max 的清单被拒', gateOk(163, 999, 163) === false);
check('负数区间被拒', gateOk(163, -1, 999) === false);

/* ---- 清单版本升级判断（hasUpdate = compare(latest, effective) > 0） ---- */
const cases = [
  ['2026.12.14.1', '2026.12.14', 1, '日期版本递增'],
  ['2026.12.14', '2026.12.14', 0, '同一版本不算更新'],
  ['2026.12.13.9', '2026.12.14', -1, '旧日期不算更新'],
  ['2026.12.14.10', '2026.12.14.9', 1, '数字段按数值比较（10>9）'],
  ['2026.12.14', '2026.12.9', 1, '14 > 9 而不是字符串比较'],
  ['2026.12.14.1', '2026.12.14.1.0', 0, '末尾 .0 等价'],
  ['2026.12.14-1', '2026.12.14.1', 0, '分隔符（- 与 .）等价'],
  ['', '', 0, '空版本相等']
];
for (const [a, b, want, why] of cases) {
  const got = compareVer(a, b);
  check('compareVer("' + a + '","' + b + '")=' + want + '（' + why + '）', got === want, 'got ' + got);
}

function decide(latest, effective) {
  return compareVer(latest, effective) > 0;
}
check('服务器版本更新 → 提示有新版', decide('2026.12.14.1', '2026.12.14') === true);
check('服务器版本相同 → 已是最新', decide('2026.12.14', '2026.12.14') === false);
check('服务器版本更旧 → 不降级', decide('2026.12.1', '2026.12.14') === false);
check('当前为热更新版本时用热版本比较', decide('2026.12.15', '2026.12.14.1') === true);

/* ---- 清单层：shell 闸门 + 版本字段 ---- */
function mk(shell) {
  const m = {
    assets: '2026.12.14.1',
    shell,
    notes: '闸门测试',
    files: { 'js/core.js': 'sha256:' + 'a'.repeat(64) }
  };
  return { ...m, sig: sign(m) };
}
function parsedOrNull(m) { try { return parseManifest(m); } catch (e) { return null; } }

const c1 = parsedOrNull(mk({ min: 163, max: 999 }));
check('清单声明 [163,999] 可解析', !!c1 && c1.shell.min === 163 && c1.shell.max === 999);
check('清单 [163,999] 通过当前 shell=163 闸门', !!c1 && gateOk(SHELL, c1.shell.min, c1.shell.max) === true);

const c2 = parsedOrNull(mk({ min: 170, max: 999 }));
check('清单要求 >=170 → 当前 shell 163 被闸门拦下', !!c2 && gateOk(SHELL, c2.shell.min, c2.shell.max) === false);
check('清单 [170,999] 声明本身合法（能解析）', !!c2);
check('shell.max 过小同样拦下', gateOk(163, 100, 160) === false);

const badGate = parsedOrNull(mk({ min: 999, max: 163 }));
check('清单 min>max → 解析失败（整份拒绝）', badGate === null);

const badAssets = parsedOrNull({ ...mk({ min: 163, max: 999 }), assets: '2026/12/14' });
check('版本号带 / → 解析失败（防目录穿越）', badAssets === null);

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
