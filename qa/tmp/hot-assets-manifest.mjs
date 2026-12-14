/* qa/tmp/hot-assets-manifest.mjs — App 资源库清单：规范化载荷 / HMAC 签名 / 篡改检测。
 *
 * 断言目标（与 Java HotAssets 同规则）：
 *   1) canonicalPayload 逐字节稳定（Java 单元测试断言同一个字符串）；
 *   2) 同一份清单签名固定（跨语言交叉校验，防止两边实现漂移）；
 *   3) 改 assets / shell / notes / 任一文件哈希 → 验签失败（整批拒绝）；
 *   4) 文件哈希大小写、sha256: 前缀不影响签名；
 *   5) 缺少必要字段的清单直接拒绝。
 *
 * 用法：node qa/tmp/hot-assets-manifest.mjs
 */
import {
  HMAC_KEY, canonicalPayload, hmacHex, sign, verify, parseManifest, validateBatch, sha256Hex,
  fileBase, fileUrl, versionHtml
} from '../../scripts/hot-assets-lib.mjs';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

/* ---- 固定夹具：内容哈希由真实字符串算出，签名是预先算好的常量 ---- */
const H1 = '71574a765083705fb89f559575ae04adb55b4a57d2d2815174246e3aef9ebfc7'; // sha256('/* extra-d2.css fixture */')
const H2 = '8e46ee1d0d4274d6a5d4507234ae93b85bc98f454a7b98fd0363e79e6994c687'; // sha256('/* newscript.js fixture */')
const CONTENT = {
  'css/extra-d2.css': '/* extra-d2.css fixture */',
  'js/pages/newscript.js': '/* newscript.js fixture */'
};
check('夹具内容哈希 1 一致', sha256Hex(CONTENT['css/extra-d2.css']) === H1);
check('夹具内容哈希 2 一致', sha256Hex(CONTENT['js/pages/newscript.js']) === H2);

const fixture = {
  assets: '2026.12.14.1',
  shell: { min: 163, max: 999 },
  notes: '修复脚本列表排序与设置页文案',
  files: {
    'css/extra-d2.css': 'sha256:' + H1,
    'js/pages/newscript.js': 'sha256:' + H2
  }
};

const EXPECT_CANON = 'hot-assets/v1\n'
  + 'assets=2026.12.14.1\n'
  + 'shell.min=163\n'
  + 'shell.max=999\n'
  + 'notes=修复脚本列表排序与设置页文案\n'
  + 'files=2\n'
  + 'css/extra-d2.css=' + H1 + '\n'
  + 'js/pages/newscript.js=' + H2 + '\n';

const EXPECT_SIG = 'hmac-sha256:97ef4fb521b9b20aa4f122c6b1fc78875136cbd82c17e1b990b5b5a223fec530';

check('规范化载荷与 Java 常量逐字节一致', canonicalPayload(fixture) === EXPECT_CANON);
check('HMAC-SHA256 与 Java 常量一致', sign(fixture) === EXPECT_SIG);

/* ---- 可选 base：非空才进载荷（空 base 与老清单签名完全一致） ---- */
const baseFixture = {
  ...fixture,
  base: 'https://cdn.example.com/hot/'
};
const EXPECT_BASE_CANON = 'hot-assets/v1\n'
  + 'assets=2026.12.14.1\n'
  + 'shell.min=163\n'
  + 'shell.max=999\n'
  + 'base=https://cdn.example.com/hot/\n'
  + 'notes=修复脚本列表排序与设置页文案\n'
  + 'files=2\n'
  + 'css/extra-d2.css=' + H1 + '\n'
  + 'js/pages/newscript.js=' + H2 + '\n';
const EXPECT_BASE_SIG = 'hmac-sha256:e62ea566403d9a1a0f7b6ddeb01a775318b9416bb354bf6aed49c8359e8866f6';
check('base 参与规范化载荷（与 Java 常量一致）', canonicalPayload(baseFixture) === EXPECT_BASE_CANON);
check('base 签名与 Java 常量一致', sign(baseFixture) === EXPECT_BASE_SIG);
check('base 为空时载荷与老清单完全一致（向后兼容）',
  canonicalPayload({ ...fixture, base: '' }) === EXPECT_CANON);
check('base 清单验签通过', verify({ ...baseFixture, sig: EXPECT_BASE_SIG }) === true);
check('篡改 base → 验签失败',
  verify({ ...baseFixture, base: 'https://evil.example.com/', sig: EXPECT_BASE_SIG }) === false);

const manifestUrl = 'https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/resources.json';
check('缺省文件根 = 清单目录', fileBase({}, manifestUrl)
  === 'https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/');
check('绝对 base 直接使用', fileBase({ base: 'https://cdn.example.com/hot/' }, manifestUrl)
  === 'https://cdn.example.com/hot/');
check('绝对 base 末尾补 /', fileBase({ base: 'https://cdn.example.com/hot' }, manifestUrl)
  === 'https://cdn.example.com/hot/');
check('相对 base 相对清单目录', fileBase({ base: 'files/' }, manifestUrl)
  === 'https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/files/');
check('文件 URL 拼接（保留 /、转义空格）',
  fileUrl({ base: 'https://cdn.example.com/hot/' }, manifestUrl, 'js/pages/a b.js')
  === 'https://cdn.example.com/hot/js/pages/a%20b.js');
check('parseManifest 保留 base', parseManifest({ ...baseFixture, sig: EXPECT_BASE_SIG }).base
  === 'https://cdn.example.com/hot/');
check('parseManifest 拒绝 javascript: base', throws(() => parseManifest({ ...fixture, base: 'javascript:alert(1)' })));
check('parseManifest 拒绝穿越 base', throws(() => parseManifest({ ...fixture, base: '../evil/' })));
check('parseManifest 拒绝空白 base', throws(() => parseManifest({ ...fixture, base: 'a b/' })));

/* ---- HTML URL 版本化（与 Java HotAssets.versionHtml 同输出） ---- */
const rawHtml = '<head><link rel="stylesheet" href="css/ui.css">'
  + '<script src="js/core.js"></script>'
  + '<script src="hls.min.js"></script></head>'
  + '<a href="docs/x.html"></a>'
  + '<script src="https://cdn.example.com/x.js"></script>'
  + '<img src="js/logo.png">';
const vHtml = versionHtml(rawHtml, 'hot-2026.12.14.1');
check('HTML css 加 ?v=', vHtml.includes('href="css/ui.css?v=hot-2026.12.14.1"'));
check('HTML js 加 ?v=', vHtml.includes('src="js/core.js?v=hot-2026.12.14.1"'));
check('根目录 hls.min.js 也加 ?v=', vHtml.includes('src="hls.min.js?v=hot-2026.12.14.1"'));
check('外链 js 不动', !vHtml.includes('x.js?v='));
check('非 js/css 引用不动',
  vHtml.includes('href="docs/x.html"') && vHtml.includes('src="js/logo.png"'));
check('tag 为空原样返回', versionHtml(rawHtml, '') === rawHtml);
check('键盘大小写/前后空白不影响载荷（Java 同样处理）',
  canonicalPayload({
    assets: '2026.12.14.1', shell: { min: 163, max: 999 }, notes: '  修复脚本列表排序与设置页文案\r\n',
    files: { 'css/extra-d2.css': 'SHA256:' + H1.toUpperCase(), 'js/pages/newscript.js': H2 }
  }) === EXPECT_CANON);

/* ---- 验签 ---- */
const signed = { ...fixture, sig: EXPECT_SIG };
check('合法签名通过', verify(signed) === true);

const tamperNotes = { ...signed, notes: '修复脚本列表排序与设置页文案（已被改）' };
check('改 notes → 验签失败', verify(tamperNotes) === false);

const tamperAssets = { ...signed, assets: '2026.12.15.1' };
check('改 assets 版本 → 验签失败', verify(tamperAssets) === false);

const tamperShell = { ...signed, shell: { min: 163, max: 998 } };
check('改 shell 闸门 → 验签失败', verify(tamperShell) === false);

const tamperHash = { ...signed, files: { ...signed.files, 'css/extra-d2.css': 'sha256:' + '0'.repeat(64) } };
check('改任一文件哈希 → 验签失败', verify(tamperHash) === false);

const fakeKey = { ...signed, sig: 'hmac-sha256:' + hmacHex('another-key', canonicalPayload(fixture)) };
check('换密钥伪造签名 → 验签失败', verify(fakeKey) === false);

const upperSig = { ...signed, sig: EXPECT_SIG.replace('hmac-sha256:', 'HMAC-SHA256:').toUpperCase().replace('HMAC-SHA256:', 'HMAC-SHA256:') };
check('签名前缀大小写不改变结果（按小写比较）', verify(upperSig) === true);

check('缺 sig → 验签失败', verify({ ...fixture }) === false);
check('sig 为空串 → 验签失败', verify({ ...fixture, sig: '' }) === false);

/* ---- 整批校验：签名 + 每个文件内容哈希 ---- */
const batchOk = validateBatch(signed, CONTENT);
check('签名与内容都匹配 → 整批可安装', batchOk.ok === true && Object.keys(batchOk.files).length === 2);

const batchBadContent = validateBatch(signed, { ...CONTENT, 'js/pages/newscript.js': '/* changed */' });
check('一个文件内容被改 → 整批丢弃且不产生部分安装',
  batchBadContent.ok === false && !batchBadContent.files && /哈希不匹配/.test(batchBadContent.error));

const batchMissing = validateBatch(signed, { 'css/extra-d2.css': CONTENT['css/extra-d2.css'] });
check('缺文件 → 整批丢弃', batchMissing.ok === false && /缺少文件/.test(batchMissing.error));

/* ---- 结构校验 ---- */
function throws(fn) { try { fn(); return false; } catch (e) { return true; } }
check('parseManifest 接受合法清单', parseManifest(signed).assets === '2026.12.14.1');
check('parseManifest 拒绝空 assets', throws(() => parseManifest({ ...signed, assets: '' })));
check('parseManifest 拒绝非法字符版本', throws(() => parseManifest({ ...signed, assets: '../2026' })));
check('parseManifest 拒绝 shell.min > shell.max', throws(() => parseManifest({ ...signed, shell: { min: 999, max: 163 } })));
check('parseManifest 拒绝负数 shell.min', throws(() => parseManifest({ ...signed, shell: { min: -1, max: 999 } })));
check('parseManifest 拒绝缺 files', throws(() => parseManifest({ ...signed, files: undefined })));
check('parseManifest 拒绝非标准哈希', throws(() => parseManifest({ ...signed, files: { 'js/a.js': 'sha256:1234' } })));
check('parseManifest 拒绝白名单外路径', throws(() => parseManifest({ ...signed, files: { 'java/Evil.java': 'sha256:' + H1 } })));
check('parseManifest 拒绝非法 JSON', throws(() => parseManifest('{not json')));

/* ---- 汇总 ---- */
const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS  (key=' + HMAC_KEY.slice(0, 16) + '…)');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
