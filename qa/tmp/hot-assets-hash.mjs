/* qa/tmp/hot-assets-hash.mjs — 文件哈希：格式、大小写、sha256: 前缀、内容不符 → 整批丢弃。
 *
 * 用法：node qa/tmp/hot-assets-hash.mjs
 */
import { normHash, sha256Hex, sign, verify, validateBatch } from '../../scripts/hot-assets-lib.mjs';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
function throws(fn) { try { fn(); return false; } catch (e) { return true; } }

const content = {
  'js/pages/newscript.js': 'console.log("v2")',
  'css/extra-d2.css': '.x{color:red}'
};
const hashes = {};
for (const k of Object.keys(content)) hashes[k] = sha256Hex(content[k]);

const manifest = {
  assets: '2026.12.14.3',
  shell: { min: 163, max: 999 },
  notes: '哈希测试',
  files: {
    'js/pages/newscript.js': 'sha256:' + hashes['js/pages/newscript.js'],
    'css/extra-d2.css': hashes['css/extra-d2.css']            /* 无前缀也合法 */
  }
};
const signed = { ...manifest, sig: sign(manifest) };

/* ---- 格式规范化 ---- */
check('sha256: 前缀被剥离', normHash('sha256:' + hashes['css/extra-d2.css']) === hashes['css/extra-d2.css']);
check('大写 hex 归一为小写', normHash('SHA256:' + hashes['css/extra-d2.css'].toUpperCase()) === hashes['css/extra-d2.css']);
check('前后空白被裁剪', normHash('  ' + hashes['css/extra-d2.css'] + '  ') === hashes['css/extra-d2.css']);
check('短哈希被拒绝', throws(() => normHash('sha256:abcd')));
check('非 hex 字符被拒绝', throws(() => normHash('sha256:' + 'z'.repeat(64))));
check('哈希为空被拒绝', throws(() => normHash('')));
check('sha1 长度被拒绝', throws(() => normHash('sha1' + 'a'.repeat(40))));

/* ---- 整批内容校验 ---- */
const ok = validateBatch(signed, content);
check('全部内容匹配 → 可安装', ok.ok === true && Object.keys(ok.files).length === 2);

const changedOne = { ...content, 'css/extra-d2.css': '.x{color:blue}' };
const badBatch = validateBatch(signed, changedOne);
check('一个文件内容变 → 失败', badBatch.ok === false && /哈希不匹配: css\/extra-d2\.css/.test(badBatch.error), badBatch.error);
check('失败时绝不返回部分文件（整批丢弃）', !badBatch.files || Object.keys(badBatch.files).length === 0);

const missing = { 'js/pages/newscript.js': content['js/pages/newscript.js'] };
const miss = validateBatch(signed, missing);
check('少一个文件 → 失败且不落部分结果', miss.ok === false && !miss.files && /缺少文件/.test(miss.error));

/* ---- 清单被改：即使文件内容没变，也不信任 ---- */
const tampered = { ...signed, files: { ...signed.files, 'js/pages/newscript.js': 'sha256:' + '0'.repeat(64) } };
check('清单哈希被改 → 验签失败', verify(tampered) === false);
const batchTampered = validateBatch(tampered, content);
check('验签失败先于内容校验 → 整批拒绝', batchTampered.ok === false && /签名校验失败/.test(batchTampered.error));

/* ---- 哈希工具本身 ---- */
check('sha256Hex 与 Node crypto 一致', sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
