/* import-pack.js — 多文件脚本包导入（0.8.1）
 *
 * 支持三种输入，单文件脚本保持完全兼容：
 *   1) 单个 { files: {...}, entry, name, site, type } 对象；
 *   2) zip：目录里的文件自动成为 files，入口取 index.js / index.py 或 manifest；
 *   3) sourceverse-sites/1 包里的每个站点可以带 files + entry。
 *
 * 只做静态校验（JS 只编译不执行；Python 入口只做宽松形状检查，AST/callable 以
 * engine.py 的 check_entry / set_files / _require_parse 为准），不跑用户代码。
 * 供 newscript.js 的导入 UI 使用；Node 里可直接 require 做回归断言。
 */
(function (root) {
  const TEXT_EXT = /\.(js|mjs|cjs|py|json|txt|md|html|css|ya?ml|xml|toml|ini|cfg|conf)$/i;
  const MAX_FILES = 500;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
  const PACKAGE_JSONS = ['sourceverse.json', 'sv-site.json', 'site.json', 'manifest.json', 'package.json'];

  function absUrl(u, base) {
    try { return new URL(String(u || ''), base).href; } catch (e) { return ''; }
  }

  /* 包内路径：拒绝绝对路径/..，统一 /；目录条目返回 ''。 */
  function safeRel(p) {
    let s = String(p == null ? '' : p).replace(/\\/g, '/').trim();
    if (!s || s.slice(-1) === '/') return '';
    if (s.charAt(0) === '/' || /^[A-Za-z]:/.test(s)) return '';
    const segs = s.split('/');
    const out = [];
    for (const seg of segs) {
      if (!seg || seg === '.') continue;
      if (seg === '..') return '';
      out.push(seg);
    }
    return out.join('/');
  }

  function normFiles(raw) {
    const files = {};
    let total = 0;
    if (!raw || typeof raw !== 'object') return files;
    const names = Object.keys(raw);
    for (let i = 0; i < names.length && i < MAX_FILES; i++) {
      const rel = safeRel(names[i]);
      if (!rel) continue;
      let v = raw[names[i]];
      if (v == null) v = '';
      if (typeof v !== 'string') {
        try { v = JSON.stringify(v); } catch (e) { continue; }
      }
      if (v.length > MAX_FILE_BYTES) continue;
      total += v.length;
      if (total > MAX_TOTAL_BYTES) break;
      files[rel] = v;
    }
    return files;
  }

  function pickEntry(files, hint, type) {
    const h = safeRel(hint || '');
    if (h && files[h]) return h;
    const order = type === 'py'
      ? ['index.py', 'main.py', 'app.py', '__init__.py']
      : ['index.js', 'main.js', 'index.mjs', 'app.js', 'index.cjs'];
    for (const n of order) if (files[n]) return n;
    const names = Object.keys(files);
    const want = type === 'py' ? /\.py$/i : /\.(m?js|cjs)$/i;
    return names.find(function (n) { return want.test(n); }) || '';
  }

  function guessType(files, entry, type) {
    const t = String(type || '').toLowerCase();
    if (t === 'js' || t === 'py') return t;
    if (entry && /\.py$/i.test(entry)) return 'py';
    if (entry && /\.(m?js|cjs)$/i.test(entry)) return 'js';
    return Object.keys(files).some(function (n) { return /\.py$/i.test(n); }) ? 'py' : 'js';
  }

  function sanitizeId(s) {
    return String(s || '').replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, '_').slice(0, 48);
  }

  /* Python 入口静态门禁（0.8.2）。
     JS 侧拿不到 Python AST，这里只做宽松的「可能导出 parse」形状检查，
     不再用 /def parse\\(/ 误杀纯 re-export：from backend.api import parse
     本来就是合法入口。真正的 AST / callable 校验在 engine.py
     （check_entry / set_files / _require_parse），导入后第一次 dispatch 复核。 */
  function pyEntryLooksLikeParse(src) {
    const s = String(src == null ? '' : src);
    if (/(?:^|\n)\s*(?:async\s+)?def\s+parse\s*\(/.test(s)) return true;
    if (/(?:^|\n)\s*parse\s*(?::[^=\n]+)?=(?!=)/.test(s)) return true;
    if (/(?:^|\n)\s*from\s+[.\w]+\s+import\s+(?:[^\n#]*\bparse\b|\*)/.test(s)) return true;
    if (/(?:^|\n)\s*from\s+[.\w]+\s+import\s*\([\s\S]{0,300}?\bparse\b/.test(s)) return true;
    if (/(?:^|\n)\s*import\s+[A-Za-z_][\w.]*\s+as\s+parse\b/.test(s)) return true;
    return false;
  }

  /* 由 files+entry 组装一条站点记录（不写 DB）。返回 {ok, record, files, entry} / {ok:false,error}。 */
  function siteFromFiles(meta, rawFiles, entryHint, typeHint) {
    meta = meta || {};
    const files = normFiles(rawFiles);
    const names = Object.keys(files);
    if (!names.length) return { ok: false, error: '包里没有可导入的文件' };
    const type = guessType(files, safeRel(entryHint || meta.entry), typeHint || meta.type);
    const entry = pickEntry(files, entryHint || meta.entry, type);
    if (!entry) return { ok: false, error: '找不到入口：需要 index.js / index.py，或在包里写 entry' };
    if (!files[entry]) return { ok: false, error: 'entry 指向的文件不存在：' + entry };
    const name = String(meta.name || '').trim();
    if (!name) return { ok: false, error: '缺少 name' };
    const site = String(meta.site || '').trim();
    if (site && !/^https?:\/\//i.test(site)) return { ok: false, error: 'site 必须是 http(s) 地址' };

    if (type === 'js') {
      const E = root.Engine || (typeof window !== 'undefined' ? window.Engine : null);
      if (E) {
        try {
          if (typeof E.validateBundle === 'function') E.validateBundle(files, entry);
          else if (typeof E.validate === 'function') E.validate(files[entry], 'import-pack');
        } catch (e) { return { ok: false, error: 'JS 语法错误：' + e.message }; }
      }
    } else {
      if (!pyEntryLooksLikeParse(files[entry] || '')) {
        return { ok: false, error: 'Python 入口未导出 parse(url, html)（需 def parse / parse = ... / from x import parse；最终以 Python AST 门禁为准）' };
      }
    }

    const id = sanitizeId(meta.id || name) || ('site_' + Date.now().toString(36));
    const record = {
      id: id,
      name: name,
      site: site,
      icon: String(meta.icon || (type === 'py' ? '🐍' : '🌐')),
      group: String(meta.group || '').trim(),
      type: type,
      enabled: meta.enabled !== false,
      script: files[entry],
      files: files,
      entry: entry,
      encoding: String(meta.encoding || 'utf-8')
    };
    if (meta.ua) record.ua = String(meta.ua);
    if (meta.net && typeof meta.net === 'object') record.net = meta.net;
    if (meta.referer) record.referer = String(meta.referer);
    if (Array.isArray(meta.folders)) record.folders = meta.folders.slice();
    /* 站点脚本热更新配置随包导入（docs/SITE-UPDATE.md）：zip / sourceverse-sites/1 的
       manifest.update 原样带上，缺省由 DB.saveSite 补齐 mode:'prompt' / from:'config'。 */
    if (meta.update && typeof meta.update === 'object') {
      record.update = {
        source: String(meta.update.source == null ? '' : meta.update.source),
        mode: String(meta.update.mode == null ? '' : meta.update.mode),
        from: String(meta.update.from == null ? '' : meta.update.from)
      };
    }
    return { ok: true, record: record, files: files, entry: entry, type: type };
  }

  /* ---------------- zip ---------------- */

  async function inflateRaw(u8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前系统 WebView 不支持 zip 解压（DecompressionStream 缺失）');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  function decodeText(u8) {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(u8); } catch (e) { return ''; }
  }

  /* 读 zip：返回 {files, manifest, package}。
     package 非空 = 压缩包里直接带了 sourceverse-sites/1 JSON（不是站点文件本身）。 */
  async function readZip(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!u8.length) throw new Error('zip 为空');
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    const min = Math.max(0, u8.length - 22 - 65535);
    for (let i = u8.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效 zip（找不到 EOCD）');
    const count = dv.getUint16(eocd + 10, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    if (cdOff <= 0 || cdOff >= u8.length) throw new Error('zip 中央目录损坏');
    let p = cdOff;
    const files = {};
    const extras = {};
    for (let i = 0; i < count; i++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录条目损坏（第 ' + (i + 1) + ' 个）');
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = decodeText(u8.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      p += 46 + nameLen + extraLen + commentLen;
      if (!name || name.slice(-1) === '/' || name.indexOf('__MACOSX/') === 0) continue;
      const rel = safeRel(name);
      if (!rel) continue;
      if (localOff + 30 > u8.length || dv.getUint32(localOff, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataOff = localOff + 30 + lNameLen + lExtraLen;
      const data = u8.subarray(dataOff, dataOff + csize);
      let raw;
      if (method === 0) raw = data;
      else if (method === 8) raw = await inflateRaw(data);
      else continue;
      if (!TEXT_EXT.test(rel)) continue;
      if (Object.keys(files).length >= MAX_FILES) break;
      files[rel] = decodeText(raw);
    }
    if (!Object.keys(files).length) throw new Error('zip 里没有可导入的文本文件（js/py/json…）');
    let manifest = null, pkg = null;
    for (const jn of PACKAGE_JSONS) {
      if (!files[jn]) continue;
      let parsed = null;
      try { parsed = JSON.parse(files[jn]); } catch (e) { continue; }
      if (parsed && typeof parsed === 'object' && parsed.kind && String(parsed.kind).indexOf('sourceverse-sites') === 0) {
        pkg = parsed;
        break;
      }
      if (!manifest && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) manifest = parsed;
    }
    return { files: files, manifest: manifest, package: pkg };
  }

  /* zip → {ok, package} 或 {ok, record, files, entry, type}。nameFallback 用文件名。 */
  async function zipToSite(input, nameFallback) {
    const z = await readZip(input);
    if (z.package) return { ok: true, package: z.package, files: z.files };
    const m = z.manifest || {};
    const meta = {
      name: m.name || nameFallback || '导入的脚本包',
      site: m.site || '',
      icon: m.icon,
      group: m.group,
      type: m.type,
      entry: m.entry,
      encoding: m.encoding,
      update: m.update
    };
    const r = siteFromFiles(meta, z.files, m.entry, m.type);
    if (!r.ok) return r;
    return { ok: true, record: r.record, files: r.files, entry: r.entry, type: r.type, manifest: m };
  }

  /* ---------------- 建包模板（0.8.1 一键生成目录结构 + 入口 + 示例） ---------------- */

  function template(kind) {
    if (kind === 'py-pkg') {
      const files = {
        'index.py': "NAME = 'Python 多级包示例'\nSITE = 'https://example.com'\nICON = '🐍'\nGROUP = '示例'\n\nfrom backend.parse import parse_list\nfrom frontend.view import render_list\n\n\ndef home():\n    return SITE\n\n\ndef parse(url, html):\n    items = parse_list(html, url)\n    return render_list(items, url)\n",
        'backend/parse.py': "from urllib.parse import urljoin\nimport re\n\n\ndef parse_list(html, base_url):\n    \"\"\"把页面里的链接解析成卡片；多级包示例，可换成自己的逻辑。\"\"\"\n    out = []\n    for m in re.finditer(r'<a[^>]+href=[\"\\']([^\"\\']+)[\"\\'][^>]*>(.*?)</a>', html or '', re.I | re.S):\n        href, text = m.group(1), re.sub(r'<[^>]+>', ' ', m.group(2))\n        text = re.sub(r'\\s+', ' ', text).strip()\n        if not text:\n            continue\n        out.append({'title': text, 'url': urljoin(base_url, href), 'pic': '', 'desc': ''})\n        if len(out) >= 20:\n            break\n    return out\n",
        'frontend/view.py': "def render_list(items, url):\n    \"\"\"视图层：只负责把数据变成页面结构。\"\"\"\n    return {'type': 'list', 'title': 'Python 多级包示例', 'cards': items}\n",
        'README.md': '# Python 多级包模板\n\n- `index.py`：入口（NAME/SITE/home/parse）\n- `backend/parse.py`：解析层，`from backend.parse import parse_list`\n- `frontend/view.py`：视图层\n\n子目录按相对路径落盘；不需要 `__init__.py`（PEP 420 命名空间包）。\n'
      };
      return { kind: kind, type: 'py', name: 'Python 多级包示例', site: 'https://example.com', icon: '🐍', group: '示例', entry: 'index.py', files: files, folders: ['backend', 'frontend'] };
    }
    const files = {
      'index.js': "import { parseList } from './lib/parse.js';\nimport { renderList } from './views/list.js';\n\nexport default {\n  name: 'JS 多文件示例',\n  site: 'https://example.com',\n  icon: '📜',\n  group: '示例',\n  home() { return this.site; },\n  async parse(url, html) {\n    const items = parseList(html, url);\n    return renderList(items, url);\n  }\n};\n",
      'lib/parse.js': "export function parseList(html, base) {\n  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');\n  return Array.from(doc.querySelectorAll('a[href]')).slice(0, 20).map(function (a) {\n    return {\n      title: String(a.textContent || '').replace(/\\s+/g, ' ').trim(),\n      url: (function (u) { try { return new URL(u, base).href; } catch (e) { return ''; } })(a.getAttribute('href')),\n      pic: '',\n      desc: ''\n    };\n  }).filter(function (x) { return x.title && x.url; });\n}\n",
      'views/list.js': "export function renderList(items, url) {\n  return { type: 'list', title: 'JS 多文件示例', cards: items };\n}\n",
      'config.js': "export const CONFIG = [\n  { key: 'cookie', label: 'Cookie', type: 'string', default: '', desc: '登录凭据' }\n];\n",
      'README.md': '# JS 多文件模板\n\n- `index.js`：入口（export default { name, site, home, parse }）\n- `lib/parse.js`：解析层\n- `views/list.js`：视图层\n- `config.js`：站点参数\n\n相对 import（`./lib/parse.js`）由引擎内置打包器处理。\n'
    };
    return { kind: 'js-multi', type: 'js', name: 'JS 多文件示例', site: 'https://example.com', icon: '📜', group: '示例', entry: 'index.js', files: files, folders: ['lib', 'views'] };
  }

  const API = {
    safeRel: safeRel,
    normFiles: normFiles,
    pyEntryLooksLikeParse: pyEntryLooksLikeParse,
    pickEntry: pickEntry,
    siteFromFiles: siteFromFiles,
    readZip: readZip,
    zipToSite: zipToSite,
    template: template
  };
  if (typeof window !== 'undefined') window.ImportPack = API;
  if (root) root.ImportPack = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
