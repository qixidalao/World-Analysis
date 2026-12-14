#!/usr/bin/env node
/* hot-assets-sign.mjs — 生成 / 校验 resources.json 的 HMAC-SHA256 签名。
 *
 * 用法：
 *   node scripts/hot-assets-sign.mjs [清单路径]           # 写入 sig（默认 app/src/main/assets/resources.json）
 *   node scripts/hot-assets-sign.mjs --check [清单路径]   # 只校验，签名不符退出 1
 *   node scripts/hot-assets-sign.mjs --print [清单路径]   # 打印规范化载荷（排查签名为啥对不上）
 *
 * 密钥与客户端内置的一致（见 HotAssets.HMAC_KEY）；它不是机密，只是完整性校验。
 */
import fs from 'node:fs';
import path from 'node:path';
import { sign, verify, canonicalPayload, parseManifest, isAllowedPath, SHA_RE } from './hot-assets-lib.mjs';

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const positional = args.filter((a) => !a.startsWith('--'));
const file = positional[0] || path.join('app', 'src', 'main', 'assets', 'resources.json');

if (!fs.existsSync(file)) {
  console.error('找不到清单: ' + file);
  process.exit(2);
}

let raw;
try {
  raw = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error('清单不是合法 JSON: ' + e.message);
  process.exit(2);
}

if (flags.includes('--print')) {
  try {
    console.log(canonicalPayload(raw));
    process.exit(0);
  } catch (e) {
    console.error('无法生成载荷: ' + e.message);
    process.exit(2);
  }
}

if (flags.includes('--check')) {
  const okValid = (() => {
    try {
      parseManifest(raw);
      return true;
    } catch (e) {
      console.error('结构校验失败: ' + e.message);
      return false;
    }
  })();
  const okSig = verify(raw);
  console.log((okValid && okSig ? 'PASS' : 'FAIL') + ' ' + file
    + ' ' + (okSig ? '签名一致' : '签名不一致'));
  process.exit(okValid && okSig ? 0 : 1);
}

/* 签名前先做结构 + 白名单校验：不合法就不签，避免把坏清单发出去。 */
try {
  parseManifest({ ...raw, sig: 'hmac-sha256:' + '0'.repeat(64) });
} catch (e) {
  console.error('拒绝签名：' + e.message);
  process.exit(2);
}
for (const rel of Object.keys(raw.files || {})) {
  if (!isAllowedPath(rel)) {
    console.error('拒绝签名：白名单外路径 ' + rel);
    process.exit(2);
  }
}
const out = {
  assets: String(raw.assets || '').trim(),
  shell: { min: Number(raw.shell && raw.shell.min), max: Number(raw.shell && raw.shell.max) },
  notes: String(raw.notes == null ? '' : raw.notes),
  files: {},
  sig: ''
};
/* base 可选：显式资源根（raw/jsDelivr 共用一份清单时填绝对地址，或相对清单目录）。 */
if (raw.base != null && String(raw.base).trim() !== '') out.base = String(raw.base).trim();
/* 输出按 key 排序、哈希统一 sha256:<小写 hex>，便于 review diff。 */
for (const rel of Object.keys(raw.files || {}).sort()) {
  const v = String(raw.files[rel] || '').trim().toLowerCase();
  const hex = v.startsWith('sha256:') ? v.slice(7) : v;
  if (!SHA_RE.test(hex)) {
    console.error('拒绝签名：' + rel + ' 哈希格式非法');
    process.exit(2);
  }
  out.files[rel] = 'sha256:' + hex;
}
out.sig = sign(out);
fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('signed ' + file);
console.log('  assets=' + out.assets + ' shell=' + out.shell.min + '–' + out.shell.max
  + ' files=' + Object.keys(out.files).length);
console.log('  ' + out.sig);
