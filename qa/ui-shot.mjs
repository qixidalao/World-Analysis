// ui-shot.mjs —— 无真机的界面快照/测量工具（Edge headless + CDP）
// 用途：批量改过 CSS 之后，用真实浏览器渲染 App 的几个关键页面，出截图 + 关键元素尺寸，
//       用来替代"等设备"的视觉复核。不依赖 adb，也不改仓库。
// 用法：
//   node ui-shot.mjs                 # 默认拍 4 个页面
//   node ui-shot.mjs 375x747 320x640 # 指定视口
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => existsSync(p));
const APP = 'file:///C:/Users/one/apkdev/repo-World-Analysis/app/src/main/assets/index.html';
const OUT = 'C:/Users/one/apkdev/qa/tmp/shots';
const PORT = 9333;
const sizes = process.argv.slice(2).filter(a => /^\d+x\d+$/.test(a));
const VIEWPORTS = sizes.length ? sizes : ['375x747'];

mkdirSync(OUT, { recursive: true });

/* 一个"够用"的 Native 桥：页面最怕的是 Native 某个方法不存在直接抛错，所以用 Proxy 兜底 */
const MOCK = `
(() => {
  const J = (o) => JSON.stringify(o === undefined ? {} : o);
  const known = {
    versionName: () => '0.3.81-mock',
    versionCode: () => J(93),
    deviceInfo: () => J({ model: 'headless', sdk: 34 }),
    filesDir: () => '/tmp/files',
    listFiles: () => J({ ok: true, items: [] }),
    fileList: () => J({ ok: true, items: [] }),
    downloads: () => J([]),
    settingsGet: () => '',
    settingsSet: () => J({ ok: true }),
    httpGet: () => J({ ok: false, error: 'mock' }),
    fetchText: () => J({ ok: false, error: 'mock' }),
    localMediaUrl: () => '',
    dlKeepAlive: () => J({ ok: true })
  };
  window.Native = new Proxy({}, {
    get(t, k) {
      if (typeof k !== 'string') return undefined;
      if (known[k]) return known[k];
      return function () { return J({ ok: true }); };
    },
    has() { return true; }
  });
  /* 避免 headless 下 hls/media 相关脚本报错打断启动 */
  window.Hls = window.Hls || { isSupported: () => false, Events: { ERROR: 'e' } };
})();
`;

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function listTargets() {
  const r = await fetch('http://127.0.0.1:' + PORT + '/json/list');
  return r.json();
}

async function main() {
  if (!EDGE) { console.error('找不到 Edge'); process.exit(2); }
  const profile = join(tmpdir(), 'ui-shot-' + Date.now());
  const child = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
    '--allow-file-access-from-files', '--window-size=375,900', APP
  ], { stdio: 'ignore' });

  let page = null;
  for (let i = 0; i < 60; i++) {
    await wait(400);
    try {
      const list = await listTargets();
      page = list.find(t => t.type === 'page' && /index\.html/.test(t.url)) || list.find(t => t.type === 'page');
      if (page) break;
    } catch (e) { }
  }
  if (!page) { console.error('页面没起来'); try { child.kill(); } catch (e) { } process.exit(3); }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws fail')); });
  let seq = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.consoleAPICalled') {
        const p = (m.params.args || []).map(a => a.value !== undefined ? a.value : a.description).join(' ');
        if (/error|Error|失败/.test(p)) logs.push('console: ' + p.slice(0, 160));
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        logs.push('exception: ' + (d.text || '') + ' ' + ((d.exception && d.exception.description) || '').slice(0, 160));
      }
    } catch (e) { }
  };
  const send = (method, params) => {
    const id = ++seq; ws.send(JSON.stringify({ id, method, params }));
    return new Promise(r => pending.set(id, r));
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 747, deviceScaleFactor: 2, mobile: true });

  await send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
  await send('Page.reload', { ignoreCache: true });
  await wait(2500);

  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) {
      const ex = r.result.exceptionDetails;
      return { __err: (ex.exception && (ex.exception.description || ex.exception.value)) || ex.text };
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  const pages = [
    { name: 'home', go: "'home'" },
    { name: 'player', go: "'player'" },
    { name: 'settings-dev', go: "'settingsDev'" },
    { name: 'dlTest', go: "'dlTest'" }
  ];

  const report = { at: new Date().toISOString(), viewports: [], errors: logs };
  for (const vp of VIEWPORTS) {
    const [w, h] = vp.split('x').map(Number);
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    await wait(300);
    const row = { vp, pages: {} };
    for (const p of pages) {
      const r = await evalJs('(function(){ try { App.go(' + p.go + '); return "ok" } catch(e) { return "ERR:" + (e && e.message) } })()');
      await wait(700);
      const info = await evalJs(`(function(){
        var out = {};
        var main = document.querySelector('.page') || document.querySelector('#tabview');
        out.mainBox = main ? [Math.round(main.getBoundingClientRect().width), Math.round(main.getBoundingClientRect().height)] : null;
        var tb = document.querySelector('.topbar');
        out.topbar = tb ? { h: Math.round(tb.getBoundingClientRect().height), top: Math.round(tb.getBoundingClientRect().top) } : null;
        var btns = Array.prototype.slice.call(document.querySelectorAll('.btn')).slice(0, 6);
        out.btnHeights = btns.map(function(b){ return Math.round(b.getBoundingClientRect().height); });
        out.hScroll = document.documentElement.scrollWidth > window.innerWidth + 1;
        out.scrollW = document.documentElement.scrollWidth;
        out.docH = document.documentElement.scrollHeight;
        return out;
      })()`);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      if (shot.result && shot.result.data) {
        const f = join(OUT, p.name + '-' + vp + '.png');
        writeFileSync(f, Buffer.from(shot.result.data, 'base64'));
        info.shot = f;
      }
      row.pages[p.name] = { nav: r, info };
    }
    report.viewports.push(row);
  }

  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  try { ws.close(); } catch (e) { }
  try { child.kill(); } catch (e) { }
}

main().catch(e => { console.error('FAIL', e && e.message); process.exit(1); });
