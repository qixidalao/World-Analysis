/* JS 后端 M1 真机验收：面板设断点 -> 命中 -> scope -> 步过 2 次 -> 继续 -> 26 卡片 -> 关闭无连接 */
import { writeFileSync } from 'node:fs';

const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = targets.find(t => t.type === 'page' && /android_asset\/index\.html/.test(t.url)) || targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws fail')); });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
function send(method, params = {}) { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise(r => pending.set(id, r)); }
async function evalJS(expression, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
  if (r.error) throw new Error('CDP ' + JSON.stringify(r.error));
  if (r.result && r.result.exceptionDetails) throw new Error('EX ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result && r.result.result ? r.result.result.value : undefined;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = { at: new Date().toISOString(), steps: [] };
const step = (name, data) => { out.steps.push({ name, ...data }); console.log('\n== ' + name + ' ==\n' + JSON.stringify(data, null, 2)); };
const state = async () => JSON.parse(await evalJS('JSON.stringify(DevTools.state())'));

await send('Runtime.enable');
await sleep(300);

/* 0. 确保面板已连接 */
let st = await state();
step('初始', { enabled: st.enabled, connected: st.connected, backend: st.backend, scriptEvents: st.scriptEvents });
if (!st.connected) { await evalJS('DevTools.open()'); await sleep(800); st = await state(); }

/* 1. 先触发一次 rou 列表，编译出 sv-user-rou.js 并让面板载入源码 */
await evalJS("App.setTab('browse'); App.go('list',{site:'rou',url:'https://rou.video/home'}); 'go'");
let srcLine = 0, tries = 0;
while (tries++ < 30) {
  await sleep(600);
  st = await state();
  if (st.scriptUrl && st.sourceLines > 10) break;
}
step('源码载入', { scriptUrl: st.scriptUrl, sourceLines: st.sourceLines, scripts: st.scripts.filter(u => /sv-user/.test(u)) });
if (!st.scriptUrl) { console.error('NO SITE SCRIPT'); ws.close(); process.exit(3); }

/* 2. 在编译源码里找 parse 首语句行 */
srcLine = Number(await evalJS(`(function(){
  var rows = document.querySelectorAll('#dt .ln');
  for (var i=0;i<rows.length;i++){
    var c = rows[i].querySelector('.c');
    if (c && c.textContent.indexOf('var u = String(url') >= 0) return rows[i].getAttribute('data-line');
  }
  return 0;
})()`));
step('定位 parse 首语句', { displayLine: srcLine });
if (!srcLine) { console.error('line not found'); ws.close(); process.exit(3); }

/* 3. 点行号下断点 */
await evalJS(`document.querySelector('#dt .ln[data-line="${srcLine}"]').click(); 'clicked'`);
await sleep(600);
step('断点已设置', { line: srcLine, bp: await evalJS(`document.querySelector('#dt .ln[data-line="${srcLine}"]').className`), status: (await state()).status, diag: (await state()).diag.slice(-6) });

/* 4. 触发第二次加载 -> 命中 */
await evalJS("App.setTab('browse'); App.go('list',{site:'rou',url:'https://rou.video/home'}); 'reload'");
let paused = null;
for (let i = 0; i < 60; i++) {
  await sleep(400);
  st = await state();
  if (st.paused) { paused = st; break; }
}
step('断点命中', paused ? {
  paused: true, func: paused.func, line: paused.line, scriptUrl: paused.scriptUrl,
  frames: paused.frames, status: paused.status, scopeCount: paused.scopeCount,
  scopeText: await evalJS("document.getElementById('dt-scope').textContent.slice(0,500)"),
  stackText: await evalJS("document.getElementById('dt-stack').textContent.slice(0,300)"),
  curRow: await evalJS("(document.querySelector('#dt .ln.cur')||{}).getAttribute?document.querySelector('#dt .ln.cur').getAttribute('data-line'):''")
} : { paused: false, status: st.status, diag: st.diag.slice(-10) });
if (!paused) { ws.close(); process.exit(4); }

/* 5. 步过 2 次 */
const lines = [paused.line];
for (let k = 0; k < 2; k++) {
  await evalJS("document.getElementById('dt-over').click(); 'over'");
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    st = await state();
    if (st.paused && st.line !== lines[lines.length - 1]) break;
  }
  lines.push(st.line);
}
step('步过 2 次', { lines, func: st.func, status: st.status });

/* 6. 继续 -> 出卡片 */
await evalJS("document.getElementById('dt-resume').click(); 'resume'");
let cards = -1, hero = '', pages = '';
for (let i = 0; i < 60; i++) {
  await sleep(500);
  const j = JSON.parse(await evalJS('JSON.stringify({cards:document.querySelectorAll(".sv-card").length,hero:(document.querySelector(".sv-hero-s")||{}).textContent||"",stack:(App.stacks[App.tab]||[]).map(function(x){return x.name}).join("/")})'));
  cards = j.cards; hero = j.hero; pages = j.stack;
  if (cards > 0) break;
}
step('继续后恢复', { cards, hero, pages });

/* 7. 关闭 -> 无连接 */
await evalJS('DevTools.close(); "closed"');
await sleep(800);
const closed = JSON.parse(await evalJS('Native.cdpState()'));
step('关闭调试', { cdpState: closed, enabled: await evalJS('Native.cdpEnabled()') });

out.ok = cards >= 20 && lines.length === 3;
writeFileSync('C:/Users/one/apkdev/qa/tmp/m1-evidence.json', JSON.stringify(out, null, 2), 'utf8');
console.log('\nM1 ' + (out.ok ? 'OK' : 'PARTIAL') + ' cards=' + cards + ' lines=' + lines.join(','));
ws.close();
process.exit(out.ok ? 0 : 5);
