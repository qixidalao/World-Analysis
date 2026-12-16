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
        from: String(meta.update.from || 'config')
      };
    }
    return { ok: true, record: record, files: files, entry: entry, type: type };
  }

  /* ---------------- zip ---------------- */

  /* CRC32（IEEE，zip 用）；表按需生成。 */
  let CRC_TABLE = null;
  function crc32(u8) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* ---- 纯 JS deflate-raw（RFC 1951）解压：旧 WebView 没有 DecompressionStream、
     或它不支持 deflate-raw 时使用。自写实现，不引入第三方代码；无网络依赖。
     支持 stored / 固定 Huffman / 动态 Huffman 三种块；输出有硬上限（防 zip 炸弹），
     截断与非法码表均抛明确错误。源码约 6KB。 ---- */
  const INF_LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const INF_LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const INF_DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const INF_DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const INF_CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const INF_FAST = 9;
  let INF_FIXED = null;

  /* canonical Huffman 表：counts/symbols 用于逐位回退，table 缓存低 9 位的快查结果。 */
  function infTable(lengths, n) {
    const counts = new Uint16Array(16);
    for (let i = 0; i < n; i++) {
      const l = lengths[i];
      if (l < 0 || l > 15) throw new Error('deflate 数据损坏（Huffman 码长非法）');
      counts[l]++;
    }
    counts[0] = 0;
    let left = 1;
    for (let i = 1; i < 16; i++) {
      left = (left << 1) - counts[i];
      if (left < 0) throw new Error('deflate 数据损坏（Huffman 码表过满）');
    }
    const offs = new Uint16Array(16);
    let sum = 0;
    for (let i = 1; i < 16; i++) { offs[i] = sum; sum += counts[i]; }
    const symbols = new Uint16Array(sum);
    const pos = offs.slice();
    for (let i = 0; i < n; i++) if (lengths[i]) symbols[pos[lengths[i]]++] = i;
    const table = new Int32Array(1 << INF_FAST);
    const next = new Uint16Array(16);
    let code = 0;
    for (let bits = 1; bits <= 15; bits++) {
      code = (code + counts[bits - 1]) << 1;
      next[bits] = code;
    }
    for (let sym = 0; sym < n; sym++) {
      const len = lengths[sym];
      if (!len || len > INF_FAST) continue;
      const cc = next[len]++;
      let rev = 0;
      for (let i = 0; i < len; i++) rev = (rev << 1) | ((cc >> i) & 1);
      for (let j = rev; j < (1 << INF_FAST); j += (1 << len)) table[j] = (len << 16) | sym;
    }
    return { counts: counts, symbols: symbols, table: table };
  }

  function infFixed() {
    if (INF_FIXED) return INF_FIXED;
    const lit = new Uint8Array(288);
    for (let i = 0; i < 144; i++) lit[i] = 8;
    for (let i = 144; i < 256; i++) lit[i] = 9;
    for (let i = 256; i < 280; i++) lit[i] = 7;
    for (let i = 280; i < 288; i++) lit[i] = 8;
    const dist = new Uint8Array(30);
    for (let i = 0; i < 30; i++) dist[i] = 5;
    INF_FIXED = [infTable(lit, 288), infTable(dist, 30)];
    return INF_FIXED;
  }

  function inflateRawJS(input, limit, bigMsg) {
    const src = input instanceof Uint8Array ? input : new Uint8Array(input);
    const cap = limit == null ? MAX_FILE_BYTES : limit;
    const tooBig = function () {
      const e = new Error(bigMsg || ('解压后大小超过上限（' + cap + ' 字节）'));
      e.zipLimit = true;
      return e;
    };
    let pos = 0, bitbuf = 0, bitcnt = 0;
    function fill(n) {
      while (bitcnt < n && pos < src.length) {
        bitbuf |= (src[pos++] << bitcnt) >>> 0;
        bitcnt += 8;
      }
    }
    function bits(n) {
      if (!n) return 0;
      fill(n);
      if (bitcnt < n) throw new Error('deflate 数据被截断（不完整）');
      const v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return v;
    }
    function rawByte() {
      if (bitcnt >= 8) {
        const b = bitbuf & 0xFF;
        bitbuf >>>= 8;
        bitcnt -= 8;
        return b;
      }
      if (pos >= src.length) throw new Error('deflate 数据被截断（不完整）');
      return src[pos++];
    }
    function decode(tree) {
      fill(INF_FAST);
      const e = tree.table[bitbuf & ((1 << INF_FAST) - 1)];
      if (e) {
        const len = e >>> 16;
        if (len <= bitcnt) {
          bitbuf >>>= len;
          bitcnt -= len;
          return e & 0xFFFF;
        }
      }
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        if (bitcnt < 1) fill(1);
        if (bitcnt < 1) throw new Error('deflate 数据被截断（不完整）');
        code |= bitbuf & 1;
        bitbuf >>>= 1;
        bitcnt--;
        const count = tree.counts[len];
        if (code >= first && code - first < count) return tree.symbols[index + (code - first)];
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
      }
      throw new Error('deflate 数据损坏（非法 Huffman 编码）');
    }
    let out = new Uint8Array(Math.min(cap, 65536));
    let outLen = 0;
    function ensure(n) {
      const need = outLen + n;
      if (need > cap) throw tooBig();
      if (need <= out.length) return;
      let size = out.length || 1;
      while (size < need) size <<= 1;
      if (size > cap) size = cap;
      const nxt = new Uint8Array(size);
      nxt.set(out.subarray(0, outLen));
      out = nxt;
    }

    for (;;) {
      const last = bits(1);
      const type = bits(2);
      if (type === 0) {
        /* stored 块：跳过当前字节剩余位，LEN/NLEN 按小端读 */
        const drop = bitcnt & 7;
        bitbuf >>>= drop;
        bitcnt -= drop;
        const len = bits(16);
        const nlen = bits(16);
        if ((len ^ 0xFFFF) !== nlen) throw new Error('deflate 数据损坏（stored 块长度校验失败）');
        ensure(len);
        for (let i = 0; i < len; i++) out[outLen++] = rawByte();
      } else if (type === 1 || type === 2) {
        let lit, dist;
        if (type === 1) {
          const fx = infFixed();
          lit = fx[0];
          dist = fx[1];
        } else {
          const hlit = bits(5) + 257;
          const hdist = bits(5) + 1;
          const hclen = bits(4) + 4;
          if (hlit > 286 || hdist > 30) throw new Error('deflate 数据损坏（动态块表头非法）');
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) clLens[INF_CLORDER[i]] = bits(3);
          const clTree = infTable(clLens, 19);
          const lens = new Uint8Array(hlit + hdist);
          let k = 0;
          while (k < lens.length) {
            const sym = decode(clTree);
            if (sym < 16) {
              lens[k++] = sym;
            } else {
              let rep = 0, val = 0;
              if (sym === 16) {
                if (!k) throw new Error('deflate 数据损坏（重复码无前置长度）');
                val = lens[k - 1];
                rep = bits(2) + 3;
              } else if (sym === 17) {
                rep = bits(3) + 3;
              } else if (sym === 18) {
                rep = bits(7) + 11;
              } else {
                throw new Error('deflate 数据损坏（码长符号非法）');
              }
              if (k + rep > lens.length) throw new Error('deflate 数据损坏（码长重复越界）');
              while (rep--) lens[k++] = val;
            }
          }
          if (!lens[256]) throw new Error('deflate 数据损坏（缺少结束码）');
          lit = infTable(lens.subarray(0, hlit), hlit);
          dist = infTable(lens.subarray(hlit), hdist);
        }
        for (;;) {
          const sym = decode(lit);
          if (sym < 256) {
            ensure(1);
            out[outLen++] = sym;
          } else if (sym === 256) {
            break;
          } else if (sym <= 285) {
            const li = sym - 257;
            const len = INF_LEN_BASE[li] + (INF_LEN_EXTRA[li] ? bits(INF_LEN_EXTRA[li]) : 0);
            const dsym = decode(dist);
            if (dsym >= 30) throw new Error('deflate 数据损坏（距离码非法）');
            const distance = INF_DIST_BASE[dsym] + (INF_DIST_EXTRA[dsym] ? bits(INF_DIST_EXTRA[dsym]) : 0);
            if (distance > outLen) throw new Error('deflate 数据损坏（距离超出已解压数据）');
            ensure(len);
            for (let i = 0; i < len; i++) {
              out[outLen] = out[outLen - distance];
              outLen++;
            }
          } else {
            throw new Error('deflate 数据损坏（长度码非法）');
          }
        }
      } else {
        throw new Error('deflate 数据损坏（块类型非法）');
      }
      if (last) break;
    }
    return out.subarray(0, outLen);
  }

  function inflateLimitError(msg) {
    const e = new Error(msg);
    e.zipLimit = true;
    return e;
  }

  async function inflateStream(ds, input, limit, bigMsg) {
    const src = input instanceof Uint8Array ? input : new Uint8Array(input);
    const cap = limit == null ? MAX_FILE_BYTES : limit;
    const reader = new Blob([src]).stream().pipeThrough(ds).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const chunk = step.value;
      total += chunk.length;
      if (total > cap) {
        try { await reader.cancel(); } catch (e) { /* 已中止即可 */ }
        throw inflateLimitError(bigMsg || ('解压后大小超过上限（' + cap + ' 字节）'));
      }
      chunks.push(chunk);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].length;
    }
    return out;
  }

  async function inflateRawNative(input, limit, bigMsg) {
    if (typeof DecompressionStream !== 'function') throw new Error('当前系统 WebView 不支持 DecompressionStream');
    return inflateStream(new DecompressionStream('deflate-raw'), input, limit, bigMsg);
  }

  /* 自动选择：有 DecompressionStream 且支持 deflate-raw 用原生（快、走流式上限）；
     构造失败/解压失败/没有该 API 时退回纯 JS（旧 WebView、或仅支持 gzip/deflate 的浏览器）。
     原生路径遇到 zip 炸弹（超上限）不退回，直接报上限。mode 仅供断言强制走某条路径。 */
  async function inflateRaw(input, limit, bigMsg, mode) {
    const m = mode || 'auto';
    if (m === 'js') return inflateRawJS(input, limit, bigMsg);
    if (typeof DecompressionStream === 'function') {
      let ds = null;
      try { ds = new DecompressionStream('deflate-raw'); } catch (e) {
        if (m === 'native') throw new Error('当前 WebView 的 DecompressionStream 不支持 deflate-raw');
      }
      if (ds) {
        try {
          return await inflateStream(ds, input, limit, bigMsg);
        } catch (e) {
          if (e && e.zipLimit) throw e;
          if (m === 'native') throw e;
        }
      }
    } else if (m === 'native') {
      throw new Error('当前系统 WebView 不支持 DecompressionStream');
    }
    return inflateRawJS(input, limit, bigMsg);
  }

  function decodeText(u8) {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(u8); } catch (e) { return ''; }
  }

  /* zip 文件名：UTF-8 flag（0x0800）优先；未置 flag 时严格 UTF-8 失败再按 GBK 兜底。 */
  function decodeZipName(bytes, flags) {
    if (flags & 0x0800) return decodeText(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* 非 UTF-8 */ }
    try { return new TextDecoder('gbk').decode(bytes); } catch (e) { /* 老 WebView 无 GBK 解码器 */ }
    return decodeText(bytes);
  }

  function zip64Error() {
    return new Error('不支持 zip64 格式的压缩包（请用普通 zip 重新打包）');
  }
  function encryptedError(name) {
    return new Error('不支持加密 zip' + (name ? '：' + name : '') + '（请先解密或去掉密码后重新打包）');
  }

  /* 读 zip：返回 {files, manifest, package}。
     package 非空 = 压缩包里直接带了 sourceverse-sites/1 JSON（不是站点文件本身）。
     先扫中央目录做格式/加密/zip64/声明大小校验，再解压（防 zip 炸弹在下载前就拒绝）。
     opts.inflate: 'auto'（默认）| 'js' | 'native'，只用于断言路径一致性。 */
  async function readZip(input, opts) {
    opts = opts || {};
    const mode = opts.inflate || 'auto';
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!u8.length) throw new Error('zip 为空');
    if (u8.length < 22) throw new Error('不是有效 zip（文件太小，可能被截断）');
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    const min = Math.max(0, u8.length - 22 - 65535);
    for (let i = u8.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) !== 0x06054b50) continue;
      const commentLen = dv.getUint16(i + 20, true);
      if (i + 22 + commentLen <= u8.length) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效 zip（找不到 EOCD，文件可能不完整/被截断）');
    /* zip64：EOCD 前的 zip64 locator，或 EOCD 哨兵字段（0xFFFF/0xFFFFFFFF） */
    if (eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) throw zip64Error();
    const diskNo = dv.getUint16(eocd + 4, true);
    const cdDisk = dv.getUint16(eocd + 6, true);
    const entriesDisk = dv.getUint16(eocd + 8, true);
    const count = dv.getUint16(eocd + 10, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    if (diskNo === 0xFFFF || cdDisk === 0xFFFF || entriesDisk === 0xFFFF || count === 0xFFFF ||
        cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) throw zip64Error();
    if (cdOff + cdSize > u8.length) throw new Error('zip 中央目录损坏或被截断');
    if (count > 0 && (cdOff <= 0 || cdOff >= u8.length)) throw new Error('zip 中央目录损坏');

    /* 第一遍：只读中央目录，收集待导入文本条目并检查声明大小上限。 */
    const entries = [];
    let declaredTotal = 0;
    let p = cdOff;
    for (let i = 0; i < count; i++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录条目损坏（第 ' + (i + 1) + ' 个）');
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const csize = dv.getUint32(p + 20, true);
      const usize = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const diskStart = dv.getUint16(p + 34, true);
      const localOff = dv.getUint32(p + 42, true);
      const next = p + 46 + nameLen + extraLen + commentLen;
      if (next > u8.length) throw new Error('zip 目录条目损坏或被截断（第 ' + (i + 1) + ' 个）');
      /* 中央目录 extra：0x0001 = zip64 扩展；0x9901 = AES 加密 */
      let aes = false;
      let ep = p + 46 + nameLen;
      const extraEnd = ep + extraLen;
      while (ep + 4 <= extraEnd) {
        const fid = dv.getUint16(ep, true);
        const fsz = dv.getUint16(ep + 2, true);
        if (fid === 0x0001) throw zip64Error();
        if (fid === 0x9901) aes = true;
        ep += 4 + fsz;
      }
      if (usize === 0xFFFFFFFF || csize === 0xFFFFFFFF || localOff === 0xFFFFFFFF || diskStart === 0xFFFF) throw zip64Error();
      const name = decodeZipName(u8.subarray(p + 46, p + 46 + nameLen), flags).replace(/\\/g, '/');
      p = next;
      if ((flags & 0x0001) || method === 99 || aes) throw encryptedError(name || ('第 ' + (i + 1) + ' 个条目'));
      if (!name || name.slice(-1) === '/' || name.indexOf('__MACOSX/') === 0) continue;
      const rel = safeRel(name);
      if (!rel) continue;
      if (!TEXT_EXT.test(rel)) continue;
      if (method !== 0 && method !== 8) continue;
      if (entries.length >= MAX_FILES) break;
      if (usize > MAX_FILE_BYTES) throw new Error('zip 条目超过单文件上限（2 MB）：' + rel);
      declaredTotal += usize;
      if (declaredTotal > MAX_TOTAL_BYTES) throw new Error('zip 解压后超过总大小上限（16 MB）：' + rel);
      entries.push({ rel: rel, method: method, crc: crc, csize: csize, usize: usize, localOff: localOff });
    }
    if (!entries.length) throw new Error('zip 里没有可导入的文本文件（js/py/json…）');

    /* 第二遍：逐条校验本地头、解压、CRC32。解压输出另有硬上限（即使声明大小说谎）。 */
    const files = {};
    let totalActual = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const rel = e.rel;
      if (e.localOff + 30 > u8.length) throw new Error('zip 本地文件头损坏或被截断：' + rel);
      if (dv.getUint32(e.localOff, true) !== 0x04034b50) throw new Error('zip 本地文件头损坏：' + rel);
      const lFlags = dv.getUint16(e.localOff + 6, true);
      if (lFlags & 0x0001) throw encryptedError(rel);
      const lNameLen = dv.getUint16(e.localOff + 26, true);
      const lExtraLen = dv.getUint16(e.localOff + 28, true);
      const dataOff = e.localOff + 30 + lNameLen + lExtraLen;
      if (dataOff > u8.length || dataOff + e.csize > u8.length) throw new Error('zip 数据被截断（文件不完整）：' + rel);
      const data = u8.subarray(dataOff, dataOff + e.csize);
      let raw;
      if (e.method === 0) {
        if (e.csize !== e.usize) throw new Error('zip 条目大小不一致：' + rel);
        raw = data;
      } else {
        const remainTotal = MAX_TOTAL_BYTES - totalActual;
        const cap = Math.min(MAX_FILE_BYTES, remainTotal);
        const bigMsg = remainTotal < MAX_FILE_BYTES
          ? 'zip 解压后超过总大小上限（16 MB）：' + rel
          : 'zip 条目超过单文件上限（2 MB）：' + rel;
        try {
          raw = await inflateRaw(data, cap, bigMsg, mode);
        } catch (err) {
          if (err && err.zipLimit) throw err;
          throw new Error('zip 解压失败：' + rel + '（' + ((err && err.message) || err) + '）');
        }
        if (raw.length !== e.usize) throw new Error('zip 条目大小与目录不一致：' + rel);
      }
      if (crc32(raw) !== e.crc) throw new Error('zip CRC32 校验失败（文件损坏）：' + rel);
      totalActual += raw.length;
      if (totalActual > MAX_TOTAL_BYTES) throw new Error('zip 解压后超过总大小上限（16 MB）：' + rel);
      files[rel] = decodeText(raw);
    }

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
  async function zipToSite(input, nameFallback, opts) {
    const z = await readZip(input, opts);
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
        'frontend/view.py': "def render_list(items, url):\n    \"\"\"视图层：只负责把数据变成页面结构。\"\"\"\n    return {'blocks': [\n        {'type': 'title', 'text': 'Python 多级包示例'},\n        {'type': 'list', 'items': [{'title': x.get('title', ''), 'desc': x.get('desc', ''), 'url': x.get('url', '')} for x in items]},\n    ]}\n",
        'README.md': '# Python 多级包模板\n\n- `index.py`：入口（NAME/SITE/home/parse）\n- `backend/parse.py`：解析层，`from backend.parse import parse_list`\n- `frontend/view.py`：视图层\n\n子目录按相对路径落盘；不需要 `__init__.py`（PEP 420 命名空间包）。\n'
      };
      return { kind: kind, type: 'py', name: 'Python 多级包示例', site: 'https://example.com', icon: '🐍', group: '示例', entry: 'index.py', files: files, folders: ['backend', 'frontend'] };
    }
    const files = {
      'index.js': "import { parseList } from './lib/parse.js';\nimport { renderList } from './views/list.js';\n\nexport default {\n  name: 'JS 多文件示例',\n  site: 'https://example.com',\n  icon: '📜',\n  group: '示例',\n  home() { return this.site; },\n  async parse(url, html) {\n    return { items: parseList(html, url) };\n  },\n  render(ctx) {\n    return renderList((ctx.data && ctx.data.items) || [], ctx.url);\n  }\n};\n",
      'lib/parse.js': "export function parseList(html, base) {\n  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');\n  return Array.from(doc.querySelectorAll('a[href]')).slice(0, 20).map(function (a) {\n    return {\n      title: String(a.textContent || '').replace(/\\s+/g, ' ').trim(),\n      url: (function (u) { try { return new URL(u, base).href; } catch (e) { return ''; } })(a.getAttribute('href')),\n      pic: '',\n      desc: ''\n    };\n  }).filter(function (x) { return x.title && x.url; });\n}\n",
      'views/list.js': "export function renderList(items, url) {\n  return {\n    blocks: [\n      { type: 'title', text: 'JS 多文件示例' },\n      { type: 'list', items: (items || []).map(function (x) { return { title: x.title || '', desc: x.desc || '', url: x.url || '' }; }) }\n    ]\n  };\n}\n",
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
    /* zip 低层（供 qa/tmp/zip-fallback.mjs 断言原生 / 纯 JS 两条路径） */
    crc32: crc32,
    inflateRawJS: inflateRawJS,
    inflateRawNative: inflateRawNative,
    inflateRaw: inflateRaw,
    LIMITS: { maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES },
    template: template
  };
  if (typeof window !== 'undefined') window.ImportPack = API;
  if (root) root.ImportPack = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
