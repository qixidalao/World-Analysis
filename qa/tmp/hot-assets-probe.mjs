/* qa/tmp/hot-assets-probe.mjs — 页面自检（hot.js probe）的 headless 浏览器断言。
 *
 * 为什么需要：真机问题是「热版本 active 但页面实际仍用内置资源」。
 * probe 必须做到：asset origin + 探针命中才算生效；file:// 必须报未生效，不能静默通过。
 * 这里用 Edge headless 真跑 hot.js + 探针脚本加载（本地 HTTP 服务模拟 asset origin）。
 *
 * 用法：node qa/tmp/hot-assets-probe.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHotServer } from './hot-assets-server.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const hotJs = fs.readFileSync(path.join(root, 'app/src/main/assets/js/hot.js'), 'utf8');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
const ACTIVE = '2026.12.16';

function pageHtml(serverOrigin, requiredOrigin) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>probe</title></head><body>
<script>
window.Native = {
  hotAssetsStatus: function(){
    return JSON.stringify({ok:true,auto:true,current:${JSON.stringify(ACTIVE)},effective:${JSON.stringify(ACTIVE)},
      builtin:'2026.12.14',cacheTag:'hot-${ACTIVE}',state:'uptodate',lastCheck:0,lastError:'',
      lastErrorCode:'',appliedPending:'',rollbackAvailable:true,hotDir:'',shell:163,
      download:{active:false,done:0,total:0,bytes:0,percent:0,current:''},notice:''});
  },
  hotAssetsProbeReport: function(json){
    window.__REPORTS = (window.__REPORTS||[]).concat([JSON.parse(json)]);
    var p = document.createElement('pre'); p.textContent = 'PROBE ' + json; document.body.appendChild(p);
  },
  hotAssetsClearNotice: function(){}
};
window.DB = { _set: function(){}, _get: function(){ return null; } };
window.UI = { toast: function(){} };
</script>
<script>${hotJs.replace(/<\/script>/gi, '<\\/script>')}</script>
<script>
window.__hotProbeInit({
  expected: ${JSON.stringify(ACTIVE)},
  builtin: '2026.12.14',
  requiredOrigin: ${JSON.stringify(requiredOrigin || serverOrigin)},
  expectedTag: 'hot-${ACTIVE}',
  assetOrigin: true,
  at: Date.now()
});
</script>
</body></html>`;
}
function probeJs(active, tag) {
  return `try{window.__HOT_APPLIED={active:${JSON.stringify(active)},tag:${JSON.stringify(tag)},at:Date.now()};`
    + `if(window.__hotProbe){window.__hotProbe.assetLoaded=true;window.__hotProbe.assetTag=${JSON.stringify(tag)};}}catch(e){}`;
}

/* 必须用异步 spawn：spawnSync 会阻塞 Node 事件循环，同进程里的 HTTP 服务就没法响应 Edge。 */
function runEdge(url, userDataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(edge, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + userDataDir, '--window-size=800,600',
      '--virtual-time-budget=5000', '--dump-dom', url
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += String(d); });
    child.stderr.on('data', (d) => { err += String(d); });
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { } }, 60000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error('edge failed: status=' + code + ' signal=' + signal
          + ' stderr=' + err.slice(-300)));
        return;
      }
      resolve(out);
    });
  });
}

function parseReports(dom) {
  const out = [];
  for (const m of dom.matchAll(/PROBE (\{[^<]*\})/g)) {
    try { out.push(JSON.parse(m[1])); } catch (e) { }
  }
  return out;
}

const server = await createHotServer();
const tmp = path.join(root, 'qa', 'tmp', '.probe-edge-' + process.pid);
fs.mkdirSync(tmp, { recursive: true });
try {
  const origin = server.url;
  /* ---------- A) asset origin + 探针命中 → applied ---------- */
  server.setFile('probe.html', pageHtml(origin, origin));
  server.setFile('__hot_probe.js', probeJs(ACTIVE, 'hot-' + ACTIVE));
  let dom = await runEdge(origin + '/probe.html', path.join(tmp, 'ud-a'));
  let reports = parseReports(dom);
  check('A origin 匹配 + 探针命中 → 回报 applied=true',
    reports.length > 0 && reports[0].applied === true && reports[0].reason === 'applied',
    JSON.stringify(reports[0] || null).slice(0, 200));
  check('A 回报包含 active/expectedTag/origin',
    reports.length > 0 && reports[0].assetActive === ACTIVE
    && reports[0].expectedTag === 'hot-' + ACTIVE, JSON.stringify(reports[0] || null).slice(0, 200));

  /* ---------- B) 仍停在 file://（origin 不匹配）→ 必须报未生效 ---------- */
  const filePage = path.join(root, 'qa', 'tmp', '.probe-file-' + process.pid + '.html');
  fs.writeFileSync(filePage, pageHtml('', 'https://appassets.local'), 'utf8');
  dom = await runEdge('file:///' + filePage.replace(/\\/g, '/'), path.join(tmp, 'ud-b'));
  reports = parseReports(dom);
  check('B file:// 场景 → applied=false（不能静默通过）',
    reports.length > 0 && reports[0].applied === false, JSON.stringify(reports[0] || null).slice(0, 200));
  check('B 失败原因标记 origin_file',
    reports.length > 0 && reports[0].reason === 'origin_file', (reports[0] || {}).reason);
  fs.rmSync(filePage, { force: true });

  /* ---------- C) 探针返回旧版本 → version_mismatch ---------- */
  server.setFile('probe.html', pageHtml(origin, origin));
  server.setFile('__hot_probe.js', probeJs('2026.12.14', 'hot-2026.12.14'));
  dom = await runEdge(origin + '/probe.html', path.join(tmp, 'ud-c'));
  reports = parseReports(dom);
  check('C 探针版本不一致 → applied=false reason=version_mismatch',
    reports.length > 0 && reports[0].applied === false && reports[0].reason === 'version_mismatch',
    JSON.stringify(reports[0] || null).slice(0, 200));

  /* ---------- D) 探针脚本 404 → 必须报未生效（probe_error/timeout） ---------- */
  server.setFile('probe.html', pageHtml(origin, origin));
  server.removeFile('__hot_probe.js');
  dom = await runEdge(origin + '/probe.html', path.join(tmp, 'ud-d'));
  reports = parseReports(dom);
  check('D 探针缺失 → applied=false（probe_error/probe_timeout）',
    reports.length > 0 && reports[0].applied === false
    && /probe_(error|timeout)/.test(String(reports[0].reason)),
    JSON.stringify(reports[0] || null).slice(0, 200));
} catch (e) {
  check('probe headless 未抛异常', false, String(e && e.stack || e));
} finally {
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
