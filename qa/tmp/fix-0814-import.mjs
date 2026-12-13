#!/usr/bin/env node
/* 0.8.1 第 8、9(JS 侧)、10 条断言：
 *  · files + entry（JS 多文件）静态校验/记录结构；
 *  · zip：真造一个含 index.js + lib/a.js + site.json 的 zip（deflate 与 store 混合），
 *          readZip/zipToSite 还原出 files/entry，Engine 能编译入口；
 *  · zip 直接带 sourceverse-sites/1 JSON 时识别为 package；
 *  · 建包模板：Python 多级包（py_compile 全过）与 JS 多文件（validateBundle 过）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const enginePath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'engine.js');
const packPath = path.join(root, 'app', 'src', 'main', 'assets', 'js', 'import-pack.js');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 240) : ''));
}

const ctx = {
  console: console, setTimeout, clearTimeout, Promise, Error, JSON, Object, String, Number, Array, Math,
  URL, URLSearchParams, TextDecoder, TextEncoder, Blob, Response, DecompressionStream
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(enginePath, 'utf8') + '\n;globalThis.Engine=Engine;', ctx);
vm.runInContext(fs.readFileSync(packPath, 'utf8') + '\n;globalThis.__IP=ImportPack;', ctx);
const E = ctx.Engine;
const IP = ctx.__IP;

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
    const name = Buffer.from(ent.name, 'utf8');
    const data = Buffer.from(ent.data, 'utf8');
    const store = !!ent.store;
    const comp = store ? data : zlib.deflateRawSync(data);
    const crc = crc32(data);
    const method = store ? 0 : 8;
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(method), u16(0), u16(0),
      u32(crc), u32(comp.length), u32(data.length), u16(name.length), u16(0), name, comp
    ]);
    const central = Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(method), u16(0), u16(0),
      u32(crc), u32(comp.length), u32(data.length), u16(name.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), name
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

/* ---------------- 1) files+entry 记录 ---------------- */
{
  const files = {
    'index.js': "import { v } from './lib/a.js';\nexport default { name: 'multi', site: 'https://example.com', parse(){ return v; } };",
    'lib/a.js': "export const v = 'lib-ok';"
  };
  const r = IP.siteFromFiles({ name: '多文件站点', site: 'https://example.com', type: 'js' }, files, 'index.js');
  check('files+entry JS 记录 ok', r.ok === true, r.error || '');
  check('record 带 files/entry/type', r.ok && r.record.files['lib/a.js'] && r.record.entry === 'index.js' && r.record.type === 'js', r.ok && JSON.stringify({ e: r.record.entry, t: r.record.type, n: Object.keys(r.record.files) }));
  let got = null;
  try { got = E.compileBundle(r.record.files, r.record.entry).parse(); } catch (e) { got = 'ERR:' + e.message; }
  check('files+entry 能被 Engine 编译运行', got === 'lib-ok', got);
}
{
  const r = IP.siteFromFiles({ name: 'py 多级', site: 'https://example.com' }, {
    'index.py': "from backend.parse import x\n\ndef parse(url, html):\n    return {'type': 'detail', 'detail': {'content': x}}\n",
    'backend/parse.py': "x = 'ok'\n"
  }, 'index.py');
  check('files+entry Python 多级记录 ok', r.ok === true && r.record.type === 'py' && r.record.entry === 'index.py', r.error || '');
}
{
  const r = IP.siteFromFiles({ name: 'bad', site: 'https://example.com' }, { 'index.js': 'export default {' }, 'index.js');
  check('坏 JS 入口被拒绝', r.ok === false && /JS 语法错误/.test(r.error), r.error);
}
{
  const r = IP.siteFromFiles({ name: 'badpy', site: 'https://example.com' }, { 'index.py': 'x=1\n' }, 'index.py');
  check('缺少 parse 的 Python 入口被拒绝', r.ok === false && /parse/.test(r.error), r.error);
}

/* ---------------- 2) zip ---------------- */
(async function () {
  const zip = makeZip([
    { name: 'site.json', data: JSON.stringify({ name: 'zip 站点', site: 'https://example.com', entry: 'index.js', type: 'js' }), store: true },
    { name: 'index.js', data: "import { v } from './lib/a.js';\nexport default { name: 'zip', site: 'https://example.com', parse(){ return v; } };" },
    { name: 'lib/a.js', data: "export const v = 'zip-ok';", store: true },
    { name: 'README.md', data: '# zip', store: true }
  ]);
  const z = await IP.readZip(new Uint8Array(zip));
  check('zip 解析出文件树', z.files['index.js'] && z.files['lib/a.js'] && z.files['site.json'], Object.keys(z.files).join(','));
  const r = await IP.zipToSite(new Uint8Array(zip), 'fallback');
  check('zip 导入记录 ok', r.ok === true && r.record.name === 'zip 站点' && r.entry === 'index.js', JSON.stringify(r.error || r.record && r.record.name));
  let got = null;
  try { got = E.compileBundle(r.record.files, r.record.entry).parse(); } catch (e) { got = 'ERR:' + e.message; }
  check('zip 导入的入口可编译运行', got === 'zip-ok', got);

  const pkgZip = makeZip([
    { name: 'sourceverse.json', data: JSON.stringify({ kind: 'sourceverse-sites/1', sites: [{ id: 'pack1', name: '包内站点', site: 'https://example.com', type: 'js', script: "export default { parse(){ return 'p'; } };" }] }), store: true }
  ]);
  const zp = await IP.zipToSite(new Uint8Array(pkgZip), 'x');
  check('zip 内 sourceverse-sites/1 识别为 package', zp.ok === true && zp.package && zp.package.kind === 'sourceverse-sites/1' && zp.package.sites.length === 1, JSON.stringify(zp.package && zp.package.kind));

  /* ---------------- 3) 模板 ---------------- */
  const py = IP.template('py-pkg');
  const pyFiles = Object.keys(py.files);
  check('Python 模板目录结构', py.entry === 'index.py' && pyFiles.indexOf('backend/parse.py') >= 0 && pyFiles.indexOf('frontend/view.py') >= 0 && pyFiles.indexOf('README.md') >= 0, pyFiles.join(','));
  const pyRec = IP.siteFromFiles(py, py.files, py.entry, py.type);
  check('Python 模板可导入', pyRec.ok === true && pyRec.record.files['backend/parse.py'], pyRec.error || '');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sv081-tpl-'));
  const pyPaths = [];
  for (const n of pyFiles) {
    if (!/\.py$/i.test(n)) continue;
    const p = path.join(tmp, ...n.split('/'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, py.files[n]);
    pyPaths.push(p);
  }
  const cp = spawnSync('py', ['-3', '-c',
    'import sys\nfor p in sys.argv[1:]:\n    compile(open(p, encoding="utf-8").read(), p, "exec")'
  ].concat(pyPaths), { encoding: 'utf8' });
  check('Python 模板 py_compile 通过', cp.status === 0, (cp.stderr || '') + (cp.stdout || ''));
  fs.rmSync(tmp, { recursive: true, force: true });

  const js = IP.template('js-multi');
  check('JS 模板目录结构', js.entry === 'index.js' && js.files['lib/parse.js'] && js.files['views/list.js'] && js.files['config.js'], Object.keys(js.files).join(','));
  let v = null, verr = null;
  try { v = E.validateBundle(js.files, js.entry); } catch (e) { verr = e.message; }
  check('JS 模板 validateBundle 通过', verr === null && v === true, verr || '');
  const jsRec = IP.siteFromFiles(js, js.files, js.entry, js.type);
  check('JS 模板可导入', jsRec.ok === true && jsRec.record.entry === 'index.js', jsRec.error || '');

  const fail = results.filter(function (x) { return !x.ok; });
  console.log('\n' + (fail.length ? 'FIX-0814 FAIL (' + fail.length + ')' : 'FIX-0814 PASS (' + results.length + ')'));
  process.exit(fail.length ? 1 : 0);
})().catch(function (e) {
  console.error('FIX-0814 ERROR', e);
  process.exit(1);
});
