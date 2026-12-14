/* qa/tmp/hot-assets-server.mjs — 本地静态清单服务器（给 e2e 断言 / 手工联调用）。
 *
 * 端点与线上约定一致：`/resources.json` + 与 APK assets 相对路径同名的文件（`/js/...`、`/css/...`）。
 * 支持注入：清单 404、单文件间歇失败（验证「只重试该文件」）、延迟（验证并发复用）。
 *
 * 编程用法：
 *   import { createHotServer } from './hot-assets-server.mjs';
 *   const s = await createHotServer();
 *   s.setManifest(manifest); s.setFile('js/core.js', '...'); s.failFile('css/a.css', {times:2,status:500});
 *   s.url; s.requestCount('js/core.js'); await s.close();
 *
 * 直接运行：node qa/tmp/hot-assets-server.mjs [port]
 *   会把 qa/tmp/hot-assets-fixtures/ 当静态目录（没有就生成一个 demo 并提示）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { sign, sha256Hex } from '../../scripts/hot-assets-lib.mjs';

function mimeOf(p) {
  const s = String(p).toLowerCase();
  if (s.endsWith('.html') || s.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (s.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (s.endsWith('.css')) return 'text/css; charset=utf-8';
  if (s.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

export async function createHotServer(opts) {
  opts = opts || {};
  const state = {
    manifest: opts.manifest || null,
    manifestStatus: opts.manifestStatus || 200,
    manifestFail: new Map(),   // path -> http status（主源挂了、镜像正常）
    files: new Map(),
    fail: new Map(),        // rel -> { times, status }
    delay: new Map(),       // rel -> ms
    requests: []
  };
  for (const [rel, body] of Object.entries(opts.files || {})) state.files.set(rel, String(body));

  const server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    state.requests.push(p);
    if (p === '/resources.json' || p.endsWith('/resources.json')) {
      const forced = state.manifestFail.get(p);
      const status = forced || state.manifestStatus;
      const body = state.manifest == null ? '{}' : JSON.stringify(state.manifest);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'connection': 'close' });
      res.end(status === 200 ? body : 'not found');
      return;
    }
    const rel = p.replace(/^\//, '');
    const f = state.fail.get(rel);
    if (f && f.times > 0) {
      f.times--;
      res.writeHead(f.status || 500, { 'content-type': 'text/plain; charset=utf-8', 'connection': 'close' });
      res.end('injected failure');
      return;
    }
    const wait = state.delay.get(rel);
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const body = state.files.get(rel);
    if (body == null) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'connection': 'close' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': mimeOf(rel), 'connection': 'close' });
    res.end(body);
  });

  await new Promise((resolve) => server.listen(opts.port || 0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    url: 'http://127.0.0.1:' + port,
    port,
    /** 设置清单（对象，自动计算 files 的 sha256 并签名；也可传 opts.sign=false 保留 sig）。 */
    setManifest(manifest, o) {
      o = o || {};
      if (o.sign === false) { state.manifest = manifest; return; }
      const files = { ...(manifest.files || {}) };
      for (const rel of Object.keys(files)) {
        const raw = state.files.get(rel);
        if (raw == null) throw new Error('清单引用了不存在的文件: ' + rel);
        files[rel] = 'sha256:' + sha256Hex(raw);
      }
      state.manifest = { ...manifest, files, sig: sign({ ...manifest, files }) };
      state.manifestStatus = 200;
    },
    /** 直接放一份「坏」清单（签名后篡改 / 需要 404 时配合 setManifestStatus）。 */
    setRawManifest(m) { state.manifest = m; },
    setManifestStatus(code) { state.manifestStatus = code; },
    failManifest(pathname, status) { state.manifestFail.set(pathname, status || 500); },
    clearManifestFail() { state.manifestFail.clear(); state.manifestStatus = 200; },
    setFile(rel, body) { state.files.set(rel, String(body)); },
    removeFile(rel) { state.files.delete(rel); },
    failFile(rel, o) { state.fail.set(rel, { times: (o && o.times) || 1, status: (o && o.status) || 500 }); },
    setDelay(rel, ms) { state.delay.set(rel, ms); },
    requestCount(rel) { return state.requests.filter((p) => p === '/' + rel).length; },
    requestPaths() { return state.requests.slice(); },
    reset() { state.requests = []; state.fail.clear(); },
    close() { return new Promise((r) => server.close(r)); }
  };
}

/* ---------------- 直接运行：手工联调 ---------------- */
if (process.argv[1] && process.argv[1].endsWith('hot-assets-server.mjs')) {
  const port = Number(process.argv[2]) || 8123;
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
    'hot-assets-fixtures');
  const hot = await createHotServer({ port });
  /* 默认 demo：两份文件 + 一份真实签名清单，覆盖白名单里的 js/ 与 css/。 */
  hot.setFile('js/demo-hot.js', 'console.log("hot demo v1")');
  hot.setFile('css/demo-hot.css', '.hot-demo{color:#7cf}');
  hot.setManifest({
    assets: '2026.12.14.1',
    shell: { min: 163, max: 999 },
    notes: '本地联调 demo：js/css 各一份'
  });
  console.log('hot-assets server: ' + hot.url + '/resources.json');
  console.log('  files: ' + hot.url + '/js/demo-hot.js , ' + hot.url + '/css/demo-hot.css');
  if (!fs.existsSync(dir)) {
    console.log('  （可选）fixtures 目录不存在：' + dir + '，本次用内存 demo 清单');
  }
  const stop = async () => { await hot.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
