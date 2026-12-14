/* hot-assets-lib.mjs — App 资源库清单的 Node 侧参考实现（签名 / 校验 / 白名单 / 版本闸门）。
 *
 * 与 Java 侧 com.rou.parser.update.HotAssets 的规则逐字节一致：
 *   canonicalPayload / hmacHex / normHash / isAllowedPath / gateOk / compareVer
 * 维护清单时用 scripts/hot-assets-sign.mjs 生成 sig；QA 断言在 qa/tmp/hot-assets-*.mjs。
 *
 * 用法（被其它脚本 import）：
 *   import { sign, verify, canonicalPayload, parseManifest } from './hot-assets-lib.mjs'
 * 直接运行只打印提示，不做断言。
 */
import crypto from 'node:crypto';

/** 与 HotAssets.java 的 HMAC_KEY 必须完全相同。 */
export const HMAC_KEY = 'SourceVerse-HotAssets-v1:9a4c1f7d2b8e6053cc1e7b42f9d0a6e3';
export const SIG_PREFIX = 'hmac-sha256:';
export const SHA_PREFIX = 'sha256:';
export const SHA_RE = /^[0-9a-f]{64}$/;
export const VER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** 白名单路径前缀：只允许 App 前端文本资源。 */
export const ALLOWED_PREFIX = ['js/', 'css/', 'assets/docs/'];
/** 命中即整批拒绝（大小写不敏感）：java/native/dex/清单文件。 */
export const FORBIDDEN = ['java/', '.so', 'androidmanifest', 'classes.dex', 'meta-inf/', 'lib/', 'res/'];

export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function oneLine(s) {
  return String(s == null ? '' : s).replace(/\r/g, ' ').replace(/\n/g, ' ').trim();
}

export function normHash(v) {
  let s = String(v == null ? '' : v).trim().toLowerCase();
  if (s.startsWith(SHA_PREFIX)) s = s.slice(SHA_PREFIX.length);
  if (!SHA_RE.test(s)) throw new Error('哈希格式非法: ' + v);
  return s;
}

/** 规范化签名载荷；格式见 docs/HOT-UPDATE.md，任何字节变化都必须同步 Java 侧。
 *  兼容性：`base` 为空时不写 base 行，保证老清单（无 base）签名不变。 */
export function canonicalPayload(m) {
  const files = new Map();
  for (const rel of Object.keys((m && m.files) || {})) files.set(rel, normHash(m.files[rel]));
  const sorted = [...files.keys()].sort();
  const shell = (m && m.shell) || {};
  const base = String((m && m.base) || '').trim();
  let s = 'hot-assets/v1\n';
  s += 'assets=' + (m && m.assets != null ? m.assets : '') + '\n';
  s += 'shell.min=' + Number(shell.min) + '\n';
  s += 'shell.max=' + Number(shell.max) + '\n';
  if (base) s += 'base=' + base + '\n';
  s += 'notes=' + oneLine(m && m.notes) + '\n';
  s += 'files=' + sorted.length + '\n';
  for (const rel of sorted) s += rel + '=' + files.get(rel) + '\n';
  return s;
}

export function hmacHex(key, payload) {
  return crypto.createHmac('sha256', String(key)).update(String(payload), 'utf8').digest('hex');
}

export function sign(m, key = HMAC_KEY) {
  return SIG_PREFIX + hmacHex(key, canonicalPayload(m));
}

/** 清单签名（整份清单）。注意：不校验文件内容，只校验清单本身未被改。 */
export function verify(m, key = HMAC_KEY) {
  try {
    const sig = String((m && m.sig) || '').toLowerCase();
    if (!sig.startsWith(SIG_PREFIX)) return false;
    return hmacHex(key, canonicalPayload(m)) === sig.slice(SIG_PREFIX.length).trim();
  } catch (e) {
    return false;
  }
}

/** 白名单判定（与 Java HotAssets.isAllowedPath 同规则）。 */
export function isAllowedPath(rel) {
  if (rel == null) return false;
  const p = String(rel).trim();
  if (p === '' || p.length > 200 || p !== String(rel)) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('\0')) return false;
  if (p.includes('..') || p.includes('//')) return false;
  const low = p.toLowerCase();
  for (const bad of FORBIDDEN) if (low.includes(bad)) return false;
  for (const pre of ALLOWED_PREFIX) if (p.startsWith(pre) && p.length > pre.length) return true;
  return false;
}

/** 校验清单可选 `base`：空白/穿越/非 http(s) 绝对地址一律拒绝。 */
export function normBase(base) {
  const b = String(base == null ? '' : base).trim();
  if (!b) return '';
  if (b.length > 500 || /\s/.test(b) || b.includes('..') || b.includes('\\')) {
    throw new Error('base 非法');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(b) && !/^https?:\/\//i.test(b)) {
    throw new Error('base 只允许相对路径或 http(s) 地址');
  }
  return b;
}

/** 清单所在目录（去掉 query/fragment 与最后一段）。 */
export function manifestDir(url) {
  const u = String(url == null ? '' : url).split('#')[0].split('?')[0];
  const i = u.lastIndexOf('/');
  return i >= 0 ? u.slice(0, i + 1) : u + '/';
}

/** 文件根地址：显式 base 优先，否则清单所在目录。相对 base 相对清单目录解析。 */
export function fileBase(m, manifestUrl) {
  const base = normBase(m && m.base);
  const dir = manifestDir(manifestUrl);
  if (!base) return dir;
  if (/^https?:\/\//i.test(base)) return base.endsWith('/') ? base : base + '/';
  return dir + base.replace(/^\.?\//, '').replace(/\/+$/, '') + '/';
}

/** 单个资源文件的完整 URL（rel 已在白名单内，encodeURI 保留 /）。 */
export function fileUrl(m, manifestUrl, rel) {
  return fileBase(m, manifestUrl) + encodeURI(String(rel));
}

/**
 * 给 HTML 里的本地 js/css 引用加 `?v=<tag>`（与 Java HotAssets.versionHtml 同规则）：
 * 只改 <script>/<link> 标签内的 src/href；http(s)/data/blob/javascript/绝对路径不动。
 */
export function versionHtml(html, tag) {
  if (html == null || html === '' || !tag) return html;
  try {
    return String(html).replace(/<(?:script|link)\b[^>]*>/gi, (one) =>
      one.replace(
        /(\s(?:src|href)\s*=\s*")(?!(?:https?:|data:|blob:|javascript:|\/\/|\/))([^"?#]+\.(?:js|css))(?:\?[^"]*)?(")/gi,
        (m, a, rel, q) => a + rel + '?v=' + tag + q
      ));
  } catch (e) {
    return html;
  }
}

/** 版本闸门。 */
export function gateOk(shell, min, max) {
  return Number(shell) >= Number(min) && Number(shell) <= Number(max)
    && Number(min) >= 0 && Number(max) >= Number(min);
}

function splitVer(v) {
  const s = String(v == null ? '' : v).trim();
  return s === '' ? [] : s.split(/[^0-9A-Za-z]+/);
}

function trimZeros(s) {
  return String(s).replace(/^0+(?=\d)/, '');
}

export function compareVer(a, b) {
  const pa = splitVer(a);
  const pb = splitVer(b);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = i < pa.length ? pa[i] : '0';
    const y = i < pb.length ? pb[i] : '0';
    const nx = /^[0-9]+$/.test(x);
    const ny = /^[0-9]+$/.test(y);
    let c;
    if (nx && ny) {
      const ax = trimZeros(x), ay = trimZeros(y);
      c = ax.length !== ay.length ? (ax.length < ay.length ? -1 : 1) : (ax < ay ? -1 : ax > ay ? 1 : 0);
    } else {
      c = x < y ? -1 : x > y ? 1 : 0;
    }
    if (c !== 0) return c < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * 解析并做结构/白名单/哈希格式校验（不含签名校验，签名用 verify()）。
 * 抛错即整批拒绝。
 */
export function parseManifest(raw) {
  let m;
  try {
    m = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    throw new Error('清单不是合法 JSON');
  }
  if (!m || typeof m !== 'object') throw new Error('清单不是对象');
  const assets = String(m.assets == null ? '' : m.assets).trim();
  if (!VER_RE.test(assets)) throw new Error('assets 版本格式非法');
  const sh = m.shell || {};
  const min = Number(sh.min);
  const max = Number(sh.max);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min) {
    throw new Error('shell 版本闸门非法');
  }
  const files = {};
  const src = m.files;
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('缺少 files');
  for (const rel of Object.keys(src)) {
    if (!isAllowedPath(rel)) throw new Error('白名单外路径: ' + rel);
    files[rel] = normHash(src[rel]);
  }
  return { assets, shell: { min, max }, base: normBase(m.base), notes: oneLine(m.notes), files, sig: String(m.sig || '') };
}

/**
 * 「整批丢弃」的参考实现：先验签，再逐文件校验内容哈希。
 * 任何一项不符就返回 ok:false 且 files 为空——不产生部分安装。
 */
export function validateBatch(m, contents) {
  try {
    if (!verify(m)) return { ok: false, error: '签名校验失败' };
    const out = {};
    for (const rel of Object.keys(m.files || {})) {
      const want = normHash(m.files[rel]);
      const data = contents && Object.prototype.hasOwnProperty.call(contents, rel) ? contents[rel] : null;
      if (data == null) return { ok: false, error: '缺少文件: ' + rel };
      if (sha256Hex(data) !== want) return { ok: false, error: '哈希不匹配: ' + rel };
      out[rel] = data;
    }
    return { ok: true, files: out };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* 直接运行：提示这是库文件，避免误当断言跑。 */
if (process.argv[1] && process.argv[1].endsWith('hot-assets-lib.mjs')) {
  console.log('hot-assets-lib.mjs: 清单签名/校验参考实现（被 qa/tmp/hot-assets-*.mjs import）');
}
