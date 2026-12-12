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

  /* 种子数据：空库时看不到下载行/历史卡片，等于没验证到最该看的地方 */
  /* 种子数据：直接改写 DB 的读方法，避免 file:// 下 localStorage 不可用导致写不进去 */
  const SEED = `(function(){
    try {
      if (typeof DB === "undefined") return "no-db";
      var HIST = [
        { url:"https://v.example.com/a.m3u8", title:"演示：一个很长的视频标题用来测试省略号是否正常显示", site:"demo", play:"https://v.example.com/a.m3u8", pos:128, dur:600, at:Date.now() },
        { url:"https://v.example.com/b.mp4", title:"第二个历史", site:"demo", play:"https://v.example.com/b.mp4", pos:12, dur:90, at:Date.now()-3600e3 }
      ];
      var DLS = [
        { id:"d1", name:"演示_下载中.mp4", path:"/tmp/files/downloads/d1.mp4", kind:"internal", status:"downloading", bytes:1258291, total:2097152, at:Date.now(), url:"https://cdn.example.com/videos/demo_1.m3u8?token=abcdef123456&exp=9999999", site:"demo", dur:612 },
        { id:"d2", name:"演示_失败的长名字资源_需要被截断.mp4", path:"", kind:"internal", status:"failed", err:"下载失败（HTTP 403）", bytes:0, total:0, at:Date.now()-60000, url:"https://cdn.example.com/very/long/path/to/some/video/file_403.mp4", site:"demo", dur:0 },
        { id:"d3", name:"演示_已下载.mp4", path:"/tmp/files/downloads/d3.mp4", kind:"internal", status:"complete", bytes:3145728, total:3145728, at:Date.now()-120000 }
      ];
      var SITES = [{ id:'demo', name:'示例站点', url:'https://demo.example.com', enabled:true, icon:'' }];
      var SCRIPTS = [
        { id:'s1', name:'示例脚本', site:'demo', enabled:true, rule:{ host:'demo.example.com' }, at:Date.now() },
        { id:'s2', name:'另一个脚本', site:'demo2', enabled:false, rule:{ host:'demo2.example.com' }, at:Date.now()-86400e3 }
      ];
      DB.sites = function(){ return SITES.slice(); };
      DB.hist = function(){ return HIST.slice(); };
      DB.downloads = function(){ return DLS.slice(); };
      DB.clearHist = function(){};
      DB.addDownload = function(){};
      DB.updateDownload = function(){};
      DB.removeHist = function(){};
    } catch (e) { return "seed-err:" + e.message }
    return "seeded";
})()`;

  const pages = [
    { name: 'home', go: "'home'" },
  { name: 'browse-demo', go: "'home'", pre: "try{DB.saveSite({id:'demo_site',name:'示例站点',site:'https://example.com',icon:'🌐',group:'示例',type:'js',enabled:true,script:''})}catch(e){}; App.siteId='demo_site'; try{DB._set('lastSite','demo_site')}catch(e){}; App.setTab('browse')" },
    { name: 'player', go: "'player'" },
    { name: 'detail', go: "'detail', { site: 'demo', url: 'https://demo.example.com/item/1', title: '演示详情页' }" },
    { name: 'downloads', go: "'downloads'" },
    { name: 'files', go: "'files'" },
    { name: 'scripts', go: "'scripts'" },
    { name: 'settings', go: "'settings'" },
    { name: 'settings-dev', go: "'settings.dev'" },
    { name: 'dlTest', go: "'dlTest'" },
    { name: 'logs', go: "'logs'" },
    { name: 'newscript', go: "'newscript'" },
    { name: 'scriptEdit', go: "'scriptEdit', { id: 's1' }" },
    { name: 'terminal', go: "'terminal'" },
    { name: 'module', go: "'module'" },
    { name: 'apps', go: "'apps'" },
    { name: 'fetchdiag', go: "'fetchdiag'" },
    { name: 'search', go: "'search'" },
    { name: 'fav', go: "'fav'" },
    { name: 'images', go: "'images'" },
    { name: 'audio', go: "'audio'" },
    { name: 'doc', go: "'doc', { name: 'README' }" },
    { name: 'settings-ui', go: "'settings.ui'" },
    { name: 'settings-net', go: "'settings.net'" },
    { name: 'settings-play', go: "'settings.play'" },
    { name: 'settings-storage', go: "'settings.storage'" }
  ];

  const report = { at: new Date().toISOString(), viewports: [], errors: logs };
  for (const vp of VIEWPORTS) {
    const [w, h] = vp.split('x').map(Number);
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    await wait(300);
    const row = { vp, pages: {} };
    const seedRes = await evalJs(SEED);
    for (const p of pages) {
      if (p.pre) { await evalJs('(function(){ try { ' + p.pre + '; return "pre-ok" } catch(e) { return "PRE-ERR:" + (e && e.message) } })()'); await wait(1200); }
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
        var dls = Array.prototype.slice.call(document.querySelectorAll('.pl-dlrow'));
        out.dlRows = dls.map(function(r){
          var b = r.querySelector('.pl-name');
          var badge = r.querySelector('.pl-badge');
          var bar = r.querySelector('.pl-bar');
          var pct = r.querySelector('.pl-pct');
          var rb = r.getBoundingClientRect();
          return {
            h: Math.round(rb.height), w: Math.round(rb.width),
            overflowRight: Math.round(rb.right - window.innerWidth),
            nameTrunc: b ? b.scrollWidth > b.clientWidth : null,
            badgeInBox: badge ? Math.round(badge.getBoundingClientRect().right) <= Math.round(rb.right) : null,
            barW: bar ? Math.round(bar.getBoundingClientRect().width) : null,
            pctW: pct ? Math.round(pct.getBoundingClientRect().width) : null
          };
        });
        out.histCards = document.querySelectorAll('.pl-hcard, .pl-histcard, .pl-card').length;
        var tv = document.getElementById('tabview'), pv = document.getElementById('pageview'), ap = document.getElementById('app');
        out.layers = {
          tabClass: tv ? tv.className : null, tabDisp: tv ? getComputedStyle(tv).display : null, tabZ: tv ? getComputedStyle(tv).zIndex : null,
          pgClass: pv ? pv.className : null, pgDisp: pv ? getComputedStyle(pv).display : null, pgZ: pv ? getComputedStyle(pv).zIndex : null,
          pgBg: pv ? getComputedStyle(pv).backgroundColor : null, pgPos: pv ? getComputedStyle(pv).position : null,
          appBottom: ap ? getComputedStyle(ap).bottom : null,
          pageBg: (document.querySelector('.page') ? getComputedStyle(document.querySelector('.page')).backgroundColor : null)
        };
        return out;
      })()`);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      if (shot.result && shot.result.data) {
        const f = join(OUT, p.name + '-' + vp + '.png');
        writeFileSync(f, Buffer.from(shot.result.data, 'base64'));
        info.shot = f;
      }
      row.pages[p.name] = { nav: r, info };
      /* 播放器首页：点「多选」，验证下载中/已下载两段的多选条 */
      if (p.name === 'player') {
        const clicked = await evalJs('(function(){var bs=[].slice.call(document.querySelectorAll("[data-bulk]"));if(!bs.length)return "no-btn";bs[0].click();return "clicked:"+bs.length})()');
        await wait(500);
        const bulkInfo = await evalJs('(function(){return {cbs:document.querySelectorAll(".pl-v3-sec .dl-cb").length, bars:document.querySelectorAll(".pl-bulkbar").length, note:(document.querySelector(".pl-bulk-info")||{}).textContent||""}})()');
        const shot3 = await send('Page.captureScreenshot', { format: 'png' });
        if (shot3.result && shot3.result.data) { const f3 = join(OUT, 'player-bulk-' + vp + '.png'); writeFileSync(f3, Buffer.from(shot3.result.data, 'base64')); bulkInfo.shot = f3; }
        row.pages[p.name].bulk = { clicked: clicked, info: bulkInfo };
      }

      /* 下载记录页：再点一次「多选」，验证批量模式的复选框与工具条 */
      if (p.name === 'downloads') {
        const clicked = await evalJs('(function(){var bs=[].slice.call(document.querySelectorAll(".btn"));var b=bs.filter(function(x){return (x.textContent||"").trim()==="多选"})[0];if(!b)return "no-btn";b.click();return "clicked"})()');
        await wait(500);
        const selInfo = await evalJs('(function(){var cbs=document.querySelectorAll(".dl-cb");var btns=[].slice.call(document.querySelectorAll(".btn")).map(function(x){return (x.textContent||"").trim()});return {cbs:cbs.length, btns:btns.slice(-8), hScroll: document.documentElement.scrollWidth>window.innerWidth+1}})()');
        const shot2 = await send('Page.captureScreenshot', { format: 'png' });
        if (shot2.result && shot2.result.data) { const f2 = join(OUT, 'downloads-sel-' + vp + '.png'); writeFileSync(f2, Buffer.from(shot2.result.data, 'base64')); selInfo.shot = f2; }
        row.pages[p.name].batch = { clicked: clicked, info: selInfo };
      }
    if (p.name === 'home') row.seed = seedRes;
    }
    report.viewports.push(row);
  }

  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  try { ws.close(); } catch (e) { }
  try { child.kill(); } catch (e) { }
}

main().catch(e => { console.error('FAIL', e && e.message); process.exit(1); });
