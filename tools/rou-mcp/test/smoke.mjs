/* End-to-end smoke test for rou-mcp.
 *
 * Spawns its own adapter instance on port 18838 and CDP port 9223 so a live
 * session on 9222 is not disturbed. Injects a tiny transparent test overlay
 * into the page, clicks it through the public HTTP API, verifies real DOM
 * events fired, then removes the overlay. Writes test/last-run.json.
 *
 *   node test/smoke.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Adb } from '../lib/adb.mjs';
import { CdpClient, fetchJson } from '../lib/cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SERVER = path.join(ROOT, 'server.mjs');
const PORT = Number(process.env.ROU_MCP_SMOKE_PORT || 18838);
const CDP_PORT = Number(process.env.ROU_MCP_SMOKE_CDP_PORT || 9223);
const TOKEN = 'smoke-token';
const SCALE = Math.max(1, Math.min(10, Number(process.env.ROU_MCP_SMOKE_TIMEOUT_SCALE || 1) || 1));
const MCP_TIMEOUT = Math.round(20000 * SCALE);
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
const artifacts = [];
const stderrChunks = [];
let server = null;
let cdp = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 15000, interval = 200) {
  timeout = Math.round(timeout * SCALE);
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      lastError = e;
    }
    await sleep(interval);
  }
  throw new Error(`waitFor timed out after ${timeout}ms${lastError ? `: ${lastError.message}` : ''}`);
}

async function api(pathname, { method = 'GET', body, token = TOKEN, timeout = 30000 * SCALE } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  let json = null;
  try {
    json = await res.json();
  } catch (e) {
    json = { parseError: String(e && e.message) };
  }
  return { status: res.status, json };
}

function record(name, ok, detail = null, startedAt = null) {
  const entry = {
    name,
    ok,
    ms: startedAt ? Date.now() - startedAt : null,
    detail,
  };
  results.push(entry);
  const flag = ok ? 'PASS' : 'FAIL';
  console.log(`[${flag}] ${name}${entry.ms != null ? ` (${entry.ms}ms)` : ''}`);
  if (detail !== null && (!ok || process.env.ROU_MCP_SMOKE_VERBOSE === '1')) {
    console.log(typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2).slice(0, 4000));
  }
  return entry;
}

async function test(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    return record(name, true, detail, started);
  } catch (e) {
    return record(name, false, { error: e.message, code: e.code || null }, started);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function startServer() {
  server = spawn(process.execPath, [SERVER, '--port', String(PORT)], {
    cwd: ROOT,
    env: {
      ...process.env,
      ROU_MCP_PORT: String(PORT),
      ROU_MCP_TOKEN: TOKEN,
      ROU_MCP_ALLOW_TERM: '1',
      ROU_MCP_ALLOW_HOST_TERM: '0',
      ROU_CDP_PORT: String(CDP_PORT),
      ROU_ADB_TIMEOUT_SCALE: String(SCALE),
      ROU_MCP_OUT_DIR: path.join(ROOT, '.out'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  server.stdout.on('data', (c) => stderrChunks.push(String(c)));
  server.stderr.on('data', (c) => stderrChunks.push(String(c)));
  await waitFor(async () => {
    if (server.exitCode !== null) throw new Error(`server exited with code ${server.exitCode}: ${stderrChunks.join('').slice(-2000)}`);
    try {
      const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1000) });
      return res.ok;
    } catch (e) {
      return false;
    }
  }, 20000);
}

async function injectOverlay() {
  const target = await waitFor(async () => {
    const list = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`, { timeout: 1500 });
    return (list || []).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  }, 15000, 300);
  cdp = await CdpClient.connect(target.webSocketDebuggerUrl, { timeout: 8000 });
  const setup = await cdp.evaluate(`(() => {
    const host = document.createElement('div');
    host.id = 'rou-mcp-smoke';
    host.style.cssText = 'position:fixed;left:4px;top:300px;z-index:2147483647;display:flex;gap:4px;opacity:0.05;';
    const mk = (id, text) => {
      const b = document.createElement('button');
      b.id = id;
      b.textContent = text;
      b.style.cssText = 'width:20px;height:20px;font-size:8px;padding:0;';
      return b;
    };
    const b1 = mk('rou-mcp-tap-coords', 'A');
    const b2 = mk('rou-mcp-tap-selector', 'B');
    const inp = document.createElement('input');
    inp.id = 'rou-mcp-input';
    inp.style.cssText = 'width:20px;height:20px;font-size:8px;';
    const label = document.createElement('span');
    label.id = 'rou-mcp-text';
    label.textContent = 'rou-mcp-smoke-text';
    label.style.cssText = 'font-size:6px;line-height:20px;white-space:nowrap;';
    window.__rouMcpSmoke = { coords: 0, selector: 0, input: '', clicks: [] };
    b1.addEventListener('click', () => { window.__rouMcpSmoke.coords += 1; window.__rouMcpSmoke.clicks.push('A'); });
    b2.addEventListener('click', () => { window.__rouMcpSmoke.selector += 1; window.__rouMcpSmoke.clicks.push('B'); });
    inp.addEventListener('input', () => { window.__rouMcpSmoke.input = inp.value; });
    host.append(b1, b2, inp, label);
    document.body.appendChild(host);
    const rc = b1.getBoundingClientRect();
    const rs = b2.getBoundingClientRect();
    return {
      coords: { x: Math.round(rc.left + rc.width / 2), y: Math.round(rc.top + rc.height / 2) },
      selector: { x: Math.round(rs.left + rs.width / 2), y: Math.round(rs.top + rs.height / 2) },
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  })()`);
  return setup;
}

async function readOverlayState() {
  return cdp.evaluate(`(() => {
    const o = window.__rouMcpSmoke || null;
    const input = document.querySelector('#rou-mcp-input');
    return { smoke: o, inputValue: input ? input.value : null };
  })()`);
}

async function cleanupOverlay() {
  if (!cdp) return;
  try {
    await cdp.evaluate(`(() => { const h = document.querySelector('#rou-mcp-smoke'); if (h) h.remove(); return true; })()`);
  } catch (e) {
    /* page may have navigated */
  }
  try { cdp.close(); } catch (e) { /* ignore */ }
  cdp = null;
}

async function pngInfo(file) {
  const buf = await fs.readFile(file);
  assert(buf.length > 24, `${file} is too small`);
  assert(buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a, `${file} is not PNG`);
  return { bytes: buf.length, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* ---------------- MCP stdio test ---------------- */
async function testMcpStdio() {
  const child = spawn(process.execPath, [SERVER, '--stdio-only'], {
    cwd: ROOT,
    env: { ...process.env, ROU_MCP_TOKEN: '', ROU_MCP_ALLOW_TERM: '0', ROU_CDP_PORT: String(CDP_PORT), ROU_ADB_TIMEOUT_SCALE: String(SCALE) },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const pending = new Map();
  let buffer = '';
  const stderr = [];
  child.stderr.on('data', (c) => stderr.push(String(c)));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) {
        try {
          const msg = JSON.parse(line);
          if (msg.id != null && pending.has(msg.id)) {
            const { resolve } = pending.get(msg.id);
            pending.delete(msg.id);
            resolve(msg);
          }
        } catch (e) {
          /* ignore non-JSON noise */
        }
      }
      idx = buffer.indexOf('\n');
    }
  });
  const request = (id, method, params) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP ${method} timed out; stderr: ${stderr.join('').slice(-1000)}`));
      }, MCP_TIMEOUT);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  try {
    const init = await request(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'rou-mcp-smoke', version: '0.0.1' },
    });
    assert(init.result && init.result.serverInfo && init.result.serverInfo.name === 'rou-mcp', 'initialize failed');
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const list = await request(2, 'tools/list', {});
    assert(Array.isArray(list.result.tools) && list.result.tools.length === 14, `expected 14 tools, got ${list.result.tools && list.result.tools.length}`);
    const stateCall = await request(3, 'tools/call', { name: 'rou_state', arguments: {} });
    const text = stateCall.result.content.find((c) => c.type === 'text').text;
    const parsed = JSON.parse(text);
    assert(parsed.ok === true, 'rou_state via MCP failed');
    assert(parsed.data.app.running === true, 'app not running via MCP');
    const shotCall = await request(4, 'tools/call', { name: 'rou_screenshot', arguments: {} });
    const image = shotCall.result.content.find((c) => c.type === 'image');
    assert(image && image.mimeType === 'image/png' && image.data.length > 1000, 'MCP screenshot image content missing');
    return {
      serverInfo: init.result.serverInfo,
      tools: list.result.tools.map((t) => t.name),
      state: { pid: parsed.data.app.pid, url: parsed.data.page.url },
      screenshotImageBlock: { mimeType: image.mimeType, base64Chars: image.data.length },
    };
  } finally {
    try { child.stdin.end(); } catch (e) { /* ignore */ }
    try { child.kill(); } catch (e) { /* ignore */ }
  }
}

/* ---------------- main ---------------- */

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`rou-mcp smoke: HTTP ${BASE}, CDP ${CDP_PORT}`);
  await startServer();

  const adb = new Adb();

  await test('health', async () => {
    const r = await api('/health', { token: null });
    assert(r.status === 200 && r.json.ok === true, `health failed: ${JSON.stringify(r)}`);
    return r.json.data;
  });

  await test('auth: missing token is rejected', async () => {
    const r = await api('/state', { token: null });
    assert(r.status === 401 && r.json.error.code === 'E_UNAUTHORIZED', `expected 401 E_UNAUTHORIZED, got ${r.status}`);
    return { status: r.status, code: r.json.error.code };
  });

  await test('state: real pid / foreground / CDP', async () => {
    const r = await api('/state');
    assert(r.status === 200 && r.json.ok, `state failed: ${JSON.stringify(r.json)}`);
    const d = r.json.data;
    const adbPid = await adb.pidof('com.rou.parser');
    assert(String(d.app.pid) === String(adbPid), `pid mismatch: ${d.app.pid} vs adb ${adbPid}`);
    assert(d.app.running === true, 'app not running');
    assert(d.cdp.connected === true, `cdp not connected: ${JSON.stringify(d.cdp.error)}`);
    assert(d.page.url === 'file:///android_asset/index.html', `unexpected url ${d.page.url}`);
    assert(d.forward.port === CDP_PORT, `forward port ${d.forward.port} != ${CDP_PORT}`);
    return {
      pid: d.app.pid,
      foreground: d.app.foreground,
      activity: d.app.foregroundActivity,
      target: { title: d.cdp.target.title, url: d.cdp.target.url },
      forward: d.forward,
      viewport: d.page.viewport,
      appTab: d.page.app && d.page.app.tab,
      device: d.device,
    };
  });

  await test('ui/tree: app DOM', async () => {
    const r = await api('/ui/tree?depth=3&max=40');
    assert(r.status === 200 && r.json.ok, `ui/tree failed: ${JSON.stringify(r.json)}`);
    const d = r.json.data;
    assert(Array.isArray(d.nodes) && d.nodes.length > 0, 'empty node list');
    assert(d.totalElements > 0, 'no DOM elements');
    return { totalElements: d.totalElements, returned: d.nodes.length, truncated: d.truncated, first: d.nodes.slice(0, 5) };
  });

  await test('ui/find: selector', async () => {
    const r = await api('/ui/find?selector=%23tabbar&includeHidden=1&limit=3');
    assert(r.status === 200 && r.json.ok, `ui/find failed: ${JSON.stringify(r.json)}`);
    assert(r.json.data.matched >= 1, 'tabbar not found');
    return { matched: r.json.data.matched, nodes: r.json.data.nodes };
  });

  await test('screenshot: CDP page', async () => {
    const r = await api('/screenshot');
    assert(r.status === 200 && r.json.ok, `screenshot failed: ${JSON.stringify(r.json)}`);
    const info = await pngInfo(r.json.data.path);
    artifacts.push(r.json.data.path);
    assert(info.width > 0 && info.height > 0, 'bad dimensions');
    return { ...r.json.data, ...info };
  });

  await test('screenshot: adb full screen', async () => {
    const r = await api('/adb/screenshot');
    assert(r.status === 200 && r.json.ok, `adb/screenshot failed: ${JSON.stringify(r.json)}`);
    const info = await pngInfo(r.json.data.path);
    artifacts.push(r.json.data.path);
    assert(info.width > 0 && info.height > 0, 'bad dimensions');
    return { ...r.json.data, ...info };
  });

  await test('logs: adb logcat', async () => {
    const r = await api('/logs?lines=40&limit=5');
    assert(r.status === 200 && r.json.ok, `logs failed: ${JSON.stringify(r.json)}`);
    assert(Array.isArray(r.json.data.lines), 'lines is not an array');
    return { pid: r.json.data.pid, count: r.json.data.count, lines: r.json.data.lines };
  });

  await test('logs: app ring buffer', async () => {
    const r = await api('/logs?source=app&lines=20&limit=10');
    assert(r.status === 200 && r.json.ok, `app logs failed: ${JSON.stringify(r.json)}`);
    assert(Array.isArray(r.json.data.lines), 'app lines is not an array');
    return { source: r.json.data.source, count: r.json.data.count, lines: r.json.data.lines };
  });

  await test('term/exec: enabled via env', async () => {
    const r = await api('/term/exec', { method: 'POST', body: { cmd: 'echo rou-term-ok', target: 'device' } });
    assert(r.status === 200 && r.json.ok, `term/exec failed: ${JSON.stringify(r.json)}`);
    assert(String(r.json.data.stdout).includes('rou-term-ok'), `stdout=${r.json.data.stdout}`);
    return { exitCode: r.json.data.exitCode, stdout: r.json.data.stdout.trim(), durationMs: r.json.data.durationMs };
  });

  await test('term/jobs: start, poll, output', async () => {
    const start = await api('/term/jobs', { method: 'POST', body: { cmd: 'echo rou-job-ok', target: 'device' } });
    assert(start.status === 200 && start.json.ok, `job start failed: ${JSON.stringify(start.json)}`);
    const id = start.json.data.job.id;
    const job = await waitFor(async () => {
      const r = await api(`/term/jobs?id=${encodeURIComponent(id)}`);
      const j = r.json.data.job;
      return j.status === 'running' ? null : j;
    }, 10000, 250);
    assert(job.status === 'exited' && String(job.stdout).includes('rou-job-ok'), `job=${JSON.stringify(job)}`);
    return { id, status: job.status, exitCode: job.exitCode, stdout: job.stdout.trim() };
  });

  const overlay = await injectOverlay();
  await test('overlay: injected for real-input tests', async () => {
    assert(overlay.coords.x > 0 && overlay.coords.y > 0, 'overlay coordinates invalid');
    return overlay;
  });

  await test('tap: coordinates (mouse events)', async () => {
    const r = await api('/tap', { method: 'POST', body: { x: overlay.coords.x, y: overlay.coords.y, mode: 'mouse' } });
    assert(r.status === 200 && r.json.ok, `tap failed: ${JSON.stringify(r.json)}`);
    const dom = await readOverlayState();
    assert(dom.smoke.coords === 1, `click counter=${dom.smoke.coords} via=${r.json.data.mode}`);
    return { tap: r.json.data.mode, counter: dom.smoke.coords, point: { x: overlay.coords.x, y: overlay.coords.y } };
  });

  await test('tap: selector (touch events)', async () => {
    const r = await api('/tap', { method: 'POST', body: { selector: '#rou-mcp-tap-selector' } });
    assert(r.status === 200 && r.json.ok, `tap failed: ${JSON.stringify(r.json)}`);
    const dom = await readOverlayState();
    assert(dom.smoke.selector === 1, `click counter=${dom.smoke.selector} via=${r.json.data.mode}`);
    return { tap: r.json.data.mode, counter: dom.smoke.selector, target: r.json.data.target };
  });

  await test('ui/find: text', async () => {
    const r = await api('/ui/find?text=rou-mcp-smoke-text&limit=5');
    assert(r.status === 200 && r.json.ok, `ui/find text failed: ${JSON.stringify(r.json)}`);
    assert(r.json.data.matched >= 1, 'text target not found');
    return { matched: r.json.data.matched, first: r.json.data.nodes[0] };
  });

  await test('input: real Input.insertText', async () => {
    const r = await api('/input', {
      method: 'POST',
      body: { selector: '#rou-mcp-input', text: 'hello-rou', clear: true },
    });
    assert(r.status === 200 && r.json.ok, `input failed: ${JSON.stringify(r.json)}`);
    const dom = await readOverlayState();
    assert(dom.inputValue === 'hello-rou', `input value=${dom.inputValue}`);
    assert(dom.smoke.input === 'hello-rou', `input event value=${dom.smoke.input}`);
    return { value: dom.inputValue, inputEvent: dom.smoke.input, focused: r.json.data.target };
  });

  await test('wait: visible / gone', async () => {
    const present = await api('/wait?selector=%23rou-mcp-smoke&state=visible&timeout=3000');
    assert(present.json.ok && present.json.data.matched === true, `visible wait failed: ${JSON.stringify(present.json)}`);
    const gone = await api('/wait?selector=%23rou-mcp-does-not-exist&state=gone&timeout=2000');
    assert(gone.json.ok && gone.json.data.matched === true, `gone wait failed: ${JSON.stringify(gone.json)}`);
    return { visible: present.json.data, gone: gone.json.data };
  });

  await test('errors: tap missing selector -> E_NOT_FOUND', async () => {
    const r = await api('/tap', { method: 'POST', body: { selector: '#rou-mcp-does-not-exist' } });
    assert(r.status === 404 && r.json.error.code === 'E_NOT_FOUND', `expected 404 E_NOT_FOUND, got ${r.status} ${JSON.stringify(r.json)}`);
    return { status: r.status, error: r.json.error };
  });

  await cleanupOverlay();

  await test('recovery: forward removed, state restores it', async () => {
    await adb.forwardRemove(CDP_PORT);
    const listBefore = await adb.forwardList();
    assert(!listBefore.some((e) => e.localPort === CDP_PORT), 'forward was not removed');
    const r = await api('/state');
    assert(r.status === 200 && r.json.ok, `state after forward removal failed: ${JSON.stringify(r.json)}`);
    assert(r.json.data.cdp.connected === true, `cdp not reconnected: ${JSON.stringify(r.json.data.cdp)}`);
    const pid = await adb.pidof('com.rou.parser');
    const remote = `localabstract:webview_devtools_remote_${pid}`;
    assert(r.json.data.forward.remote === remote, `forward remote ${r.json.data.forward.remote} != ${remote}`);
    const listAfter = await waitFor(async () => {
      const list = await adb.forwardList();
      return list.some((e) => e.localPort === CDP_PORT && e.remote === remote) ? list : null;
    }, 5000, 100);
    return { remote, forward: r.json.data.forward, listAfter };
  });

  await test('mcp: stdio initialize / tools/list / tools/call', async () => {
    return testMcpStdio();
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    node: process.version,
    endpoints: { http: BASE, cdpPort: CDP_PORT },
    summary: { total: results.length, passed, failed },
    results,
    artifacts,
    serverStderr: stderrChunks.join('').split(/\r?\n/).filter(Boolean).slice(-40),
  };
  await fs.writeFile(path.join(__dirname, 'last-run.json'), JSON.stringify(report, null, 2));
  console.log(`\n${passed}/${results.length} passed, ${failed} failed`);
  console.log(`report: ${path.join(__dirname, 'last-run.json')}`);
  if (failed) process.exitCode = 1;
}

async function stopServer() {
  await cleanupOverlay();
  if (server && server.exitCode === null) {
    server.kill();
    await waitFor(() => server.exitCode !== null, 5000, 100).catch(() => {});
  }
}

try {
  await main();
} catch (e) {
  console.error('smoke crashed:', e && e.stack ? e.stack : e);
  process.exitCode = 1;
} finally {
  await stopServer();
}
