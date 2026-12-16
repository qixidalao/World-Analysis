#!/usr/bin/env node
/* zip 导入在旧 WebView 的降级断言（0.9.x）
 *  · 生成 store + deflate 混合 zip：多层目录、UTF-8 中文名、GBK 中文名（无 UTF-8 flag）、
 *    site.json、1.2MB 大文件、固定 Huffman / stored 块 deflate；
 *  · 在屏蔽 DecompressionStream 的 VM 上下文里跑：store 与 deflate 都必须成功、内容逐字节一致；
 *  · 有原生 DecompressionStream 时：native / js / auto 三条路径结果一致；
 *  · CRC 错、zip 截断、数据截断、deflate 截断/损坏、zip64（哨兵与 locator）、加密（flag / AES）
 *    都必须报明确错误；
 *  · 单文件 2MB / 总 16MB 上限触发；声明大小说谎的 zip 炸弹由解压输出硬上限拦住；
 *  · site.json / manifest 入口解析与 sourceverse-sites/1 包识别保持。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] || path.join(here, '..', '..');
const packPath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'import-pack.js');
const packSrc = fs.readFileSync(packPath, 'utf8');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 260) : ''));
}

/* ---------------- zip writer ---------------- */
const CRC_TABLE = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function u16(v) { const b = Buffer.alloc(2); b.writeUInt16LE(v >>> 0, 0); return b; }
function u32(v) { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0, 0); return b; }
function makeZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const ent of entries) {
    const nameBuf = ent.nameBytes ? Buffer.from(ent.nameBytes) : Buffer.from(String(ent.name), 'utf8');
    const data = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(String(ent.data == null ? '' : ent.data), 'utf8');
    const store = !!ent.store;
    const comp = ent.comp ? Buffer.from(ent.comp) : (store ? data : zlib.deflateRawSync(data));
    const method = ent.method != null ? ent.method : (store ? 0 : 8);
    const flags = ent.flags != null ? ent.flags : (ent.nameBytes && ent.utf8 !== true ? 0 : 0x0800);
    const crc = ent.crc != null ? ent.crc : crc32(data);
    const usize = ent.usize != null ? ent.usize : data.length;
    const csize = ent.csize != null ? ent.csize : comp.length;
    const extra = ent.extra ? Buffer.from(ent.extra) : Buffer.alloc(0);
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(flags), u16(method), u16(0), u16(0),
      u32(crc), u32(comp.length), u32(usize),
      u16(nameBuf.length), u16(extra.length), nameBuf, extra, comp
    ]);
    const central = Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(flags), u16(method), u16(0), u16(0),
      u32(crc), u32(csize), u32(usize),
      u16(nameBuf.length), u16(extra.length), u16(0), u16(0), u16(0), u32(0), u32(offset),
      nameBuf, extra
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(cd.length), u32(offset), u16(0)
  ]);
  return Buffer.concat([Buffer.concat(locals), cd, eocd]);
}

/* ---------------- VM contexts ---------------- */
function loadPack(noNative) {
  const ctx = {
    console, TextDecoder, TextEncoder, Blob, Response, Error, JSON, Math, Promise,
    setTimeout, clearTimeout, URL
  };
  if (!noNative) ctx.DecompressionStream = DecompressionStream;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(packSrc + '\n;globalThis.__IP=ImportPack;', ctx);
  return { IP: ctx.__IP, ctx };
}
function sameFiles(actual, expected) {
  const ak = Object.keys(actual).sort();
  const ek = Object.keys(expected).sort();
  if (JSON.stringify(ak) !== JSON.stringify(ek)) return false;
  for (const k of ek) {
    if (Buffer.compare(Buffer.from(actual[k], 'utf8'), Buffer.from(expected[k], 'utf8')) !== 0) return false;
  }
  return true;
}
async function expectErr(IP, buf, re, name, opts) {
  let err = null;
  try { await IP.readZip(new Uint8Array(buf), opts); } catch (e) { err = e; }
  const msg = err ? String((err && err.message) || err) : '';
  check(name, !!err && re.test(msg), msg || '没有抛错');
  return msg;
}

/* ---------------- fixtures ---------------- */
const GBK_NAME = '中文/脚本.js';
const GBK_NAME_BYTES = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4, 0x2F, 0xBD, 0xC5, 0xB1, 0xBE, 0x2E, 0x6A, 0x73]);
const siteJson = JSON.stringify({
  name: '旧 WebView 站点', site: 'https://example.com', entry: 'index.js', type: 'js',
  update: { source: 'https://example.com/site.json', mode: 'prompt' }
});
const indexJs = "import { parseIt } from './lib/工具/解析.js';\nexport default { name: '旧 WebView 站点', site: 'https://example.com', parse() { return parseIt(); } };\n";
const parseJs = "export function parseIt() { return '解析-ok'; }\n";
const gbkJs = "export const gbkName = '中文文件名-ok';\n";
const deepJs = "export const deep = true;\n";
const dataJson = JSON.stringify({ 中文: '内容', list: [1, 2, 3] });
const storedTxt = 'stored-file-content-中文\n';
const fixedTxt = 'fixed-' + '0123456789abcdef'.repeat(4000) + '\n';
const level0Txt = 'stored-block-' + 'xyz'.repeat(5000) + '\n';
let bigTxt = '';
while (bigTxt.length < 1200000) bigTxt += '第' + bigTxt.length + '行：站点多文件包 zip 内容校验 abcdefghijklmnopqrstuvwxyz 0123456789\n';

const expected = {
  'site.json': siteJson,
  'index.js': indexJs,
  'lib/工具/解析.js': parseJs,
  'lib/工具/数据.json': dataJson,
  [GBK_NAME]: gbkJs,
  'a/b/c/deep.js': deepJs,
  'big.txt': bigTxt,
  'fixed.txt': fixedTxt,
  'level0.txt': level0Txt,
  'stored.txt': storedTxt
};
const mainZip = makeZip([
  { name: 'site.json', data: siteJson, store: true },
  { name: 'index.js', data: indexJs },
  { name: 'lib/', data: '', store: true },
  { name: 'lib/工具/解析.js', data: parseJs },
  { name: 'lib/工具/数据.json', data: dataJson, store: true },
  { nameBytes: GBK_NAME_BYTES, data: gbkJs, utf8: false },
  { name: 'a/b/c/deep.js', data: deepJs, store: true },
  { name: 'big.txt', data: bigTxt },
  { name: 'fixed.txt', data: fixedTxt, comp: zlib.deflateRawSync(Buffer.from(fixedTxt), { strategy: zlib.constants.Z_FIXED }) },
  { name: 'level0.txt', data: level0Txt, comp: zlib.deflateRawSync(Buffer.from(level0Txt), { level: 0 }) },
  { name: 'stored.txt', data: storedTxt, store: true },
  { name: 'logo.png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 4, 5]) },
  { name: '__MACOSX/._index.js', data: 'junk', store: true }
]);

const cNo = loadPack(true);
const cNat = loadPack(false);
const IPjs = cNo.IP;
const IPnat = cNat.IP;
const LIMITS = IPjs.LIMITS || {};

/* ---------------- 断言 ---------------- */
(async function () {
  check('GBK 文件名夹具（无 UTF-8 flag）按 GBK 可解码', new TextDecoder('gbk').decode(GBK_NAME_BYTES) === GBK_NAME, new TextDecoder('gbk').decode(GBK_NAME_BYTES));
  check('屏蔽上下文里 DecompressionStream 确实不存在', typeof cNo.ctx.DecompressionStream === 'undefined', typeof cNo.ctx.DecompressionStream);
  check('有原生上下文里 DecompressionStream 存在', typeof cNat.ctx.DecompressionStream === 'function', typeof cNat.ctx.DecompressionStream);
  check('上限常量保持 500 文件 / 2MB 单文件 / 16MB 总大小',
    LIMITS.maxFiles === 500 && LIMITS.maxFileBytes === 2 * 1024 * 1024 && LIMITS.maxTotalBytes === 16 * 1024 * 1024,
    JSON.stringify(LIMITS));
  check('不再存在「DecompressionStream 缺失即失败」的硬失败文案',
    packSrc.indexOf('当前系统 WebView 不支持 zip 解压（DecompressionStream 缺失）') < 0, '');
  const infBlock = packSrc.match(/\/\* ---- 纯 JS deflate-raw[\s\S]*?\n  function inflateLimitError/);
  check('纯 JS inflate 源码 < 25KB', !!infBlock && Buffer.byteLength(infBlock[0], 'utf8') < 25 * 1024,
    infBlock ? Buffer.byteLength(infBlock[0], 'utf8') + ' B' : '未匹配到实现段');

  /* 1) 屏蔽 DecompressionStream：store + deflate 都必须成功 */
  const zJs = await IPjs.readZip(new Uint8Array(mainZip));
  check('无原生：zip 全部门禁通过并解出全部文本文件', sameFiles(zJs.files, expected),
    'got=' + Object.keys(zJs.files).sort().join(','));
  check('无原生：UTF-8 flag 中文路径存在', zJs.files['lib/工具/解析.js'] === parseJs, 'lib/工具/解析.js');
  check('无原生：GBK 兜底中文文件名存在', zJs.files[GBK_NAME] === gbkJs, GBK_NAME);
  check('无原生：1.2MB 大文件逐字节一致',
    Buffer.compare(Buffer.from(zJs.files['big.txt'] || '', 'utf8'), Buffer.from(bigTxt, 'utf8')) === 0,
    (zJs.files['big.txt'] || '').length + ' / ' + bigTxt.length);
  check('无原生：stored 条目（method 0）与 deflate 条目（method 8）都还原',
    zJs.files['stored.txt'] === storedTxt && zJs.files['index.js'] === indexJs && zJs.files['level0.txt'] === level0Txt && zJs.files['fixed.txt'] === fixedTxt,
    '');
  check('无原生：目录条目与 __MACOSX / 非文本文件被跳过', !zJs.files['lib/'] && !zJs.files['__MACOSX/._index.js'] && !zJs.files['logo.png'], '');

  const siteJs = await IPjs.zipToSite(new Uint8Array(mainZip), 'fallback');
  check('无原生：site.json 入口/名称/文件表解析保持',
    siteJs.ok === true && siteJs.record && siteJs.record.name === '旧 WebView 站点' && siteJs.entry === 'index.js' &&
    siteJs.record.files['lib/工具/解析.js'] === parseJs,
    siteJs.error || (siteJs.record && siteJs.record.name));
  check('无原生：site.json.update 随包导入',
    siteJs.ok === true && siteJs.record.update && siteJs.record.update.source === 'https://example.com/site.json' && siteJs.record.update.mode === 'prompt',
    JSON.stringify(siteJs.ok && siteJs.record.update));

  const pkgZip = makeZip([{
    name: 'sourceverse.json',
    data: JSON.stringify({ kind: 'sourceverse-sites/1', sites: [{ id: 'p1', name: '包内站点', site: 'https://example.com', type: 'js', script: "export default { parse() { return 'p'; } };" }] }),
    store: true
  }]);
  const zPkg = await IPjs.zipToSite(new Uint8Array(pkgZip), 'x');
  check('无原生：sourceverse-sites/1 包识别保持',
    zPkg.ok === true && zPkg.package && zPkg.package.kind === 'sourceverse-sites/1' && zPkg.package.sites.length === 1,
    JSON.stringify(zPkg.package && zPkg.package.kind));

  /* 2) 原生路径与 JS 路径一致 */
  const zNative = await IPnat.readZip(new Uint8Array(mainZip), { inflate: 'native' });
  const zJsInNat = await IPnat.readZip(new Uint8Array(mainZip), { inflate: 'js' });
  const zAuto = await IPnat.readZip(new Uint8Array(mainZip));
  check('有原生：强制 native 路径结果正确', sameFiles(zNative.files, expected), '');
  check('有原生：强制 js 路径结果正确', sameFiles(zJsInNat.files, expected), '');
  check('原生路径与 JS 路径结果一致（含大文件/中文名）', sameFiles(zNative.files, zJsInNat.files), '');
  check('默认 auto（有原生）与 JS 路径一致', sameFiles(zAuto.files, zJsInNat.files), '');

  /* 3) CRC 错 */
  await expectErr(IPjs, makeZip([{ name: 'index.js', data: 'export default {};', store: true, crc: 0x12345678 }]), /CRC32|CRC/, 'CRC 错（stored）：明确报错');
  await expectErr(IPjs, makeZip([{ name: 'index.js', data: "export default { name: 'crc', parse() { return 'crc'; } };\n", crc: 0x12345678 }]), /CRC32|CRC/, 'CRC 错（deflate）：明确报错');

  /* 4) 截断 / 损坏 */
  await expectErr(IPjs, mainZip.subarray(0, mainZip.length - 15), /截断|有效 zip/, 'zip 尾部截断（无 EOCD）：明确报错');
  await expectErr(IPjs, makeZip([{ name: 'index.js', data: 'export default {};', store: true, csize: 0x7FFFFFFF }]), /截断/, '中央目录声明大小越界：报数据截断');
  {
    const data = 'x'.repeat(200000);
    const full = zlib.deflateRawSync(Buffer.from(data));
    const cut = full.subarray(0, Math.floor(full.length / 2));
    const truncZip = makeZip([{ name: 'index.js', data, comp: cut }]);
    await expectErr(IPjs, truncZip, /截断|损坏|解压失败/, 'deflate 流截断（纯 JS）：明确报错');
    await expectErr(IPnat, truncZip, /截断|损坏|解压失败/, 'deflate 流截断（auto → 原生失败回落 JS）：明确报错');
    const bad = Buffer.from(full);
    for (let i = Math.floor(bad.length / 2); i < Math.min(bad.length, Math.floor(bad.length / 2) + 8); i++) bad[i] ^= 0xFF;
    await expectErr(IPjs, makeZip([{ name: 'index.js', data, comp: bad }]), /损坏|解压失败/, 'deflate 流损坏（纯 JS）：明确报错');
  }

  /* 5) zip64 */
  {
    const eocdPos = mainZip.length - 22;
    const zip64Sentinel = Buffer.from(mainZip);
    zip64Sentinel.writeUInt32LE(0xFFFFFFFF, eocdPos + 16);
    await expectErr(IPjs, zip64Sentinel, /不支持 zip64/, 'zip64 哨兵（中央目录偏移 0xFFFFFFFF）：明确报不支持');
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    const withLoc = Buffer.concat([mainZip.subarray(0, eocdPos), loc, mainZip.subarray(eocdPos)]);
    await expectErr(IPjs, withLoc, /不支持 zip64/, 'zip64 locator：明确报不支持');
    const z64extra = Buffer.concat([u16(0x0001), u16(0)]);
    await expectErr(IPjs, makeZip([{ name: 'index.js', data: 'export default {};', store: true, extra: z64extra }]), /不支持 zip64/, 'zip64 extra（0x0001）：明确报不支持');
  }

  /* 6) 加密 zip */
  await expectErr(IPjs, makeZip([{ name: 'index.js', data: 'export default {};', flags: 0x0801 }]), /不支持加密 zip/, '加密标志位（bit 0）：明确报不支持加密 zip');
  await expectErr(IPjs, makeZip([{ name: 'index.js', data: 'ciphertext', store: true, method: 99 }]), /不支持加密 zip/, 'AES 加密（method 99）：明确报不支持加密 zip');

  /* 7) 炸弹 / 大小上限 */
  const MAX_FILE = LIMITS.maxFileBytes || 2 * 1024 * 1024;
  const MAX_TOTAL = LIMITS.maxTotalBytes || 16 * 1024 * 1024;
  await expectErr(IPjs, makeZip([{ name: 'huge.txt', data: 'a'.repeat(MAX_FILE + 1) }]), /单文件上限/, '单文件超过 2MB：声明大小阶段拒绝');
  {
    const unit = 'a'.repeat(1900000);
    const entries = [];
    for (let i = 0; i < Math.ceil((MAX_TOTAL + 512 * 1024) / unit.length); i++) {
      entries.push({ name: 'total/' + i + '.txt', data: unit });
    }
    await expectErr(IPjs, makeZip(entries), /总大小上限/, '总大小超过 16MB：声明大小阶段拒绝（' + entries.length + ' 个文件）');
  }
  {
    /* 声明大小说谎：目录里 usize=1000，实际解压 2MB+5000；解压输出硬上限必须拦住 */
    const data = 'b'.repeat(MAX_FILE + 5000);
    const lying = makeZip([{ name: 'bomb.txt', data, comp: zlib.deflateRawSync(Buffer.from(data)), usize: 1000 }]);
    await expectErr(IPjs, lying, /单文件上限/, 'zip 炸弹（声明大小说谎，纯 JS 硬上限）：拒绝');
    await expectErr(IPnat, lying, /单文件上限/, 'zip 炸弹（声明大小说谎，原生流式上限）：拒绝');
  }

  const fail = results.filter(function (r) { return !r.ok; });
  console.log('\n' + (fail.length ? 'ZIP-FALLBACK FAIL (' + fail.length + ')' : 'ZIP-FALLBACK PASS (' + results.length + ')'));
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) {
  console.error('ZIP-FALLBACK ERROR', e);
  process.exit(1);
});
