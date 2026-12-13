// block13-harness.mjs —— 块1/块3 断言共用：真实 index.html + Native 桩 + headless Edge。
// 只负责拼页、跑 Edge、把页面里 `TAG {json}` 形式的输出收集回来；断言在各 block13-*.mjs 里。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const root = path.resolve(here, '..', '..');
const assets = path.join(root, 'app/src/main/assets');

export const ROOT = root;
export const ASSETS = assets;

export function jsEmbed(src) {
  /* JSON 字符串嵌进 <script> 时把 </script> 打断，避免提前闭合 */
  return JSON.stringify(src).replace(/<\/script>/gi, '<\\/script>');
}

export function escReg(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 把 inject（一段 <script>…</script>）插到真实 index.html 尾部，跑 headless Edge，返回输出块数组。 */
export function runHeadless({ inject, tag, htmlName, timeout = 240000 }) {
  const page = path.join(here, htmlName);
  const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
  const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
  const i = withBase.lastIndexOf('</body>');
  fs.mkdirSync(path.dirname(page), { recursive: true });
  fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');

  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
  if (!edge) throw new Error('Edge not found');
  const ud = path.join(process.env.TEMP || '.', 'block13-' + Math.random().toString(16).slice(2, 8));
  const r = spawnSync(edge, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
    '--window-size=900,1600', '--virtual-time-budget=45000', '--dump-dom',
    'file:///' + page.replace(/\\/g, '/')
  ], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout });

  const found = [...String(r.stdout || '').matchAll(new RegExp(escReg(tag) + ' (\\{[\\s\\S]*?\\})<\\/pre>', 'g'))].map(m => m[1]);
  if (!found.length) {
    const dump = path.join(here, htmlName.replace(/\.html$/i, '') + '.dom.html');
    try { fs.writeFileSync(dump, String(r.stdout || ''), 'utf8'); } catch (e) { }
    const err = String(r.stderr || '').slice(0, 2000);
    const hasInject = String(r.stdout || '').indexOf(tag) >= 0;
    throw new Error('[' + tag + '] no output (status=' + r.status + ', hasTag=' + hasInject + ', dump=' + dump + ')' + (err ? ' stderr=' + err : ''));
  }
  return found.map(s => JSON.parse(s));
}

/** 页面里通用的 out() / wait / waitFor / 错误回调注入源码片段。 */
export function pagePrelude(tag) {
  return `
  window.Native = new Proxy({}, { get:function(t,k){
    if (typeof k !== 'string') return undefined;
    if (k === 'versionName') return function(){ return '0.8.1-test'; };
    if (k === 'versionCode') return function(){ return '{"versionCode":160}'; };
    if (k === 'deviceInfo') return function(){ return '{"model":"headless","sdk":34}'; };
    if (k === 'filesDir') return function(){ return '/tmp/files'; };
    return function(){ return '{"ok":true}'; };
  }, has:function(){ return true; } });
  window.Hls = window.Hls || { isSupported: function(){ return false; }, Events: { ERROR: 'e' } };
  function out(o){ var p=document.createElement('pre'); p.textContent='${tag} '+JSON.stringify(o); document.body.appendChild(p); }
  window.onerror=function(m,s,l,c){ try{out({error:String(m)+' @'+l+':'+c});}catch(e){} };
  window.addEventListener('unhandledrejection', function(e){ try{ out({error:'unhandled: '+String(e.reason && e.reason.message || e.reason)}); }catch(x){} });
  function wait(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
  function q(s){ return document.querySelector(s); }
  function qa(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  async function waitFor(fn, ms){
    var t0 = Date.now();
    while (Date.now() - t0 < (ms || 5000)) {
      try { if (fn()) return true; } catch (e) { }
      await wait(40);
    }
    return false;
  }
  function addSite(id, name, site, script, extra){
    var rec = Object.assign({ id: id, name: name, type: 'js', script: script, site: site, enabled: true }, extra || {});
    DB.saveSite(rec);
    try { Engine.invalidate(id); } catch (e) { }
  }
  function openSite(id){
    App.siteId = id;
    DB._set('lastSite', id);
    try { localStorage.removeItem('sv.ui.lastList.' + id); } catch (e) { }
    try { DB._set('browse.last.' + id, ''); } catch (e) { }
    App._browseUrl = '';
    App._covered = null;
    App.stacks.browse = [];
    App.tab = 'browse';
    App.renderPage();
    App.renderTab();
  }
  function report(checks){
    var fail = Object.keys(checks).filter(function (k) { return !checks[k]; });
    out({ pass: fail.length === 0, total: Object.keys(checks).length, fail: fail, checks: checks });
  }
  function mountData(box, res, siteId, url){
    return View.mount(box, res && res.data, { siteId: siteId, url: url, html: (res && res.html) || '' });
  }
  `;
}
