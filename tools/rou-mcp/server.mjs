#!/usr/bin/env node
/* rou-mcp entry: HTTP JSON API (127.0.0.1 only) and optional stdio MCP server.
 *
 *   node server.mjs                 # HTTP on 127.0.0.1:18738
 *   node server.mjs --stdio         # HTTP + MCP over stdio
 *   node server.mjs --stdio-only    # MCP only, no TCP listener
 */
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Adb } from './lib/adb.mjs';
import { DeviceController } from './lib/device.mjs';
import { TermManager } from './lib/term.mjs';
import {
  createActions,
  TOOL_DEFS,
  TOOL_TO_ACTION,
  HTTP_ROUTES,
  VERSION,
} from './lib/actions.mjs';
import { RouError, toBool, nowIso } from './lib/util.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgv(argv) {
  const opts = { stdio: false, stdioOnly: false, port: Number(process.env.ROU_MCP_PORT || 18738), help: false, version: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--stdio') opts.stdio = true;
    else if (arg === '--stdio-only') {
      opts.stdio = true;
      opts.stdioOnly = true;
    } else if (arg === '--http-only') {
      opts.stdio = false;
      opts.stdioOnly = false;
    } else if (arg === '--port') opts.port = Number(argv[++i]);
    else if (arg.startsWith('--port=')) opts.port = Number(arg.slice('--port='.length));
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--version' || arg === '-v') opts.version = true;
    else console.error(`[rou-mcp] ignoring unknown argument: ${arg}`);
  }
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) {
    throw new Error(`invalid port: ${opts.port}`);
  }
  return opts;
}

function usage() {
  const lines = [
    'rou-mcp - SourceVerse external AI adapter (adb + WebView CDP)',
    '',
    'Usage:',
    '  node server.mjs [--port 18738] [--stdio | --stdio-only]',
    '',
    'Env:',
    '  ROU_MCP_PORT=18738             HTTP port (always bound to 127.0.0.1)',
    '  ROU_MCP_TOKEN=...              optional bearer token for HTTP',
    '  ROU_MCP_ALLOW_TERM=1           enable term/exec + term/jobs (default off)',
    '  ROU_MCP_ALLOW_HOST_TERM=1      additionally allow target=host (PC) shells',
    '  ROU_APP_PACKAGE=com.rou.parser App package',
    '  ROU_ADB_PATH=...               adb executable path',
    '  ROU_ADB_SERIAL=...             adb serial (default: first online device)',
    '  ROU_CDP_PORT=9222              local adb forward port for WebView devtools',
    '  ROU_MCP_OUT_DIR=...            screenshot output directory (default .out/)',
    '  ROU_MCP_TAP_MODE=touch         default tap mode (touch/mouse/gesture/auto)',
    '',
    'HTTP:  curl http://127.0.0.1:18738/state',
    'MCP:   add {"command":"node","args":["<abs>/tools/rou-mcp/server.mjs","--stdio"]} to your MCP client',
  ];
  console.log(lines.join('\n'));
}

const opts = parseArgv(process.argv.slice(2));
if (opts.help) {
  usage();
  process.exit(0);
}
if (opts.version) {
  console.log(`rou-mcp ${VERSION} (node ${process.version})`);
  process.exit(0);
}

const config = {
  token: process.env.ROU_MCP_TOKEN || '',
  allowTerm: toBool(process.env.ROU_MCP_ALLOW_TERM, false),
  allowHostTerm: toBool(process.env.ROU_MCP_ALLOW_HOST_TERM, false),
  outDir: process.env.ROU_MCP_OUT_DIR || path.join(__dirname, '.out'),
  httpPort: opts.port,
};

const adb = new Adb();
const device = new DeviceController({ adb });
const term = new TermManager({ adb, allow: config.allowTerm, allowHost: config.allowHostTerm && config.allowTerm });
const { actions } = createActions({ device, adb, term, config });

const startedAt = Date.now();
let server = null;
let shuttingDown = false;

function log(...args) {
  console.error('[rou-mcp]', ...args);
}

function errorPayload(err) {
  if (err instanceof RouError) {
    return { status: err.status, body: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } };
  }
  return {
    status: 500,
    body: { code: 'E_INTERNAL', message: String(err && err.message ? err.message : err) },
  };
}

function sendJson(res, status, payload) {
  const payloadBody = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payloadBody),
  });
  res.end(payloadBody);
}

function isLoopback(req) {
  const addr = req.socket.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function tokenOk(req) {
  if (!config.token) return true;
  const auth = String(req.headers.authorization || '');
  /* Headers only: a token in the URL would leak into shell history, proxy logs
   * and browser history, so ?token= is deliberately not accepted. */
  const supplied =
    (auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '') ||
    String(req.headers['x-rou-token'] || '');
  if (!supplied || supplied.length !== config.token.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(config.token));
  } catch (e) {
    return false;
  }
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new RouError('E_BAD_REQUEST', `request body larger than ${limit} bytes`, { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', (e) => reject(new RouError('E_BAD_REQUEST', `failed to read body: ${e.message}`, { status: 400 })));
  });
}

function publicInfo() {
  return {
    service: 'rou-mcp',
    version: VERSION,
    node: process.version,
    http: `http://127.0.0.1:${config.httpPort}`,
    bind: '127.0.0.1',
    routes: HTTP_ROUTES,
    mcpTools: TOOL_DEFS.map((t) => t.name),
    auth: config.token ? 'bearer-token' : 'none',
    term: { enabled: config.allowTerm, hostEnabled: config.allowHostTerm && config.allowTerm },
    app: { package: device.pkg, pid: device.pid || null },
    startedAt: new Date(startedAt).toISOString(),
    time: nowIso(),
  };
}

async function handleHttp(req, res) {
  if (!isLoopback(req)) {
    sendJson(res, 403, { ok: false, error: { code: 'E_FORBIDDEN', message: 'loopback clients only' } });
    return;
  }
  let url;
  try {
    url = new URL(req.url || '/', `http://127.0.0.1:${config.httpPort}`);
  } catch (e) {
    sendJson(res, 400, { ok: false, error: { code: 'E_BAD_REQUEST', message: 'invalid URL' } });
    return;
  }
  const pathname = (() => {
    try { return decodeURIComponent(url.pathname); } catch (e) { return url.pathname; }
  })();

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { allow: 'GET, POST' });
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'E_METHOD', message: 'GET or POST only' } });
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    sendJson(res, 200, { ok: true, data: publicInfo() });
    return;
  }
  if (pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      data: {
        service: 'rou-mcp',
        version: VERSION,
        time: nowIso(),
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        term: { enabled: config.allowTerm, hostEnabled: config.allowHostTerm && config.allowTerm },
        auth: config.token ? 'token' : 'none',
      },
    });
    return;
  }

  if (!tokenOk(req)) {
    sendJson(res, 401, {
      ok: false,
      error: { code: 'E_UNAUTHORIZED', message: 'missing or invalid token (Authorization: Bearer ... or X-Rou-Token)' },
    });
    return;
  }

  const route = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const action = actions[route];
  if (!action) {
    sendJson(res, 404, {
      ok: false,
      error: { code: 'E_NOT_FOUND', message: `unknown route: /${route}`, details: { routes: HTTP_ROUTES } },
    });
    return;
  }

  const started = Date.now();
  try {
    let body = {};
    if (req.method === 'POST') {
      const raw = await readBody(req);
      if (raw.trim()) {
        try {
          body = JSON.parse(raw);
        } catch (e) {
          throw new RouError('E_BAD_REQUEST', 'request body must be valid JSON', { status: 400 });
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw new RouError('E_BAD_REQUEST', 'JSON body must be an object', { status: 400 });
        }
      }
    }
    const params = { ...Object.fromEntries(url.searchParams.entries()), ...body };
    const data = await action(params);
    sendJson(res, 200, { ok: true, data, meta: { tool: route, ms: Date.now() - started } });
  } catch (err) {
    const payload = errorPayload(err);
    log(`HTTP ${route} failed: ${payload.body.code} ${payload.body.message}`);
    if (!(err instanceof RouError)) log(err && err.stack ? err.stack : err);
    sendJson(res, payload.status, {
      ok: false,
      error: payload.body,
      meta: { tool: route, ms: Date.now() - started },
    });
  }
}

/* ---------------- MCP over stdio (newline-delimited JSON-RPC 2.0) ---------------- */

function writeStdout(obj) {
  try {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  } catch (e) {
    log('stdout write failed:', e.message);
  }
}

function rpcResult(id, result) {
  writeStdout({ jsonrpc: '2.0', id, result });
}

function rpcError(id, code, message, data) {
  writeStdout({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } });
}

async function handleToolCall(id, params) {
  const name = params && params.name;
  const args = (params && params.arguments && typeof params.arguments === 'object') ? { ...params.arguments } : {};
  const actionKey = TOOL_TO_ACTION[name];
  if (!actionKey) {
    rpcError(id, -32602, `Unknown tool: ${name}`, { tools: TOOL_DEFS.map((t) => t.name) });
    return;
  }
  const started = Date.now();
  const isShot = actionKey === 'screenshot' || actionKey === 'adb/screenshot';
  if (isShot) args.base64 = true;
  try {
    const data = await actions[actionKey](args);
    let image = null;
    if (isShot && data && data.base64) {
      image = data.base64;
      delete data.base64;
    }
    const content = [
      { type: 'text', text: JSON.stringify({ ok: true, data, meta: { tool: name, ms: Date.now() - started } }, null, 2) },
    ];
    if (image) content.push({ type: 'image', data: image, mimeType: 'image/png' });
    rpcResult(id, { content, isError: false });
  } catch (err) {
    const payload = errorPayload(err);
    log(`MCP ${name} failed: ${payload.body.code} ${payload.body.message}`);
    const structured = { ok: false, error: payload.body, meta: { tool: name, ms: Date.now() - started } };
    rpcResult(id, {
      content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
      isError: true,
    });
  }
}

async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    rpcError(null, -32600, 'Invalid Request');
    return;
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (isNotification) {
    /* notifications/initialized, notifications/cancelled: nothing to do */
    return;
  }
  try {
    switch (method) {
      case 'initialize':
        rpcResult(id, {
          protocolVersion: '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'rou-mcp', version: VERSION },
          instructions:
            'SourceVerse (com.rou.parser) adapter. Use rou_state first. Real device input is sent through CDP. term tools require ROU_MCP_ALLOW_TERM=1.',
        });
        return;
      case 'ping':
        rpcResult(id, {});
        return;
      case 'tools/list':
        rpcResult(id, { tools: TOOL_DEFS });
        return;
      case 'tools/call':
        await handleToolCall(id, params || {});
        return;
      case 'resources/list':
        rpcResult(id, { resources: [] });
        return;
      case 'prompts/list':
        rpcResult(id, { prompts: [] });
        return;
      default:
        rpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    rpcError(id, -32603, `Internal error: ${err && err.message ? err.message : err}`);
  }
}

function startStdio() {
  let buffer = '';
  let queue = Promise.resolve();
  process.stdin.setEncoding('utf8');
  if (process.stdin.isTTY) log('stdio MCP requested but stdin is a TTY; waiting for newline-delimited JSON-RPC');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    if (buffer.length > 8 * 1024 * 1024) {
      log('stdio buffer overflow, dropping');
      buffer = '';
      return;
    }
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) {
        queue = queue
          .then(async () => {
            let msg;
            try {
              msg = JSON.parse(line);
            } catch (e) {
              rpcError(null, -32700, 'Parse error');
              return;
            }
            await handleRpcMessage(msg);
          })
          .catch((e) => log('stdio handler error:', e && e.stack ? e.stack : e));
      }
      idx = buffer.indexOf('\n');
    }
  });
  process.stdin.on('end', () => {
    log('stdin closed');
    if (opts.stdioOnly) void shutdown(0);
  });
  log('MCP stdio ready');
}

/* ---------------- lifecycle ---------------- */

async function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('shutting down');
  try { term.closeAll(); } catch (e) { /* ignore */ }
  try { device.reset(); } catch (e) { /* ignore */ }
  if (server) {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2000);
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  process.exit(code);
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
process.on('uncaughtException', (e) => log('uncaughtException:', e && e.stack ? e.stack : e));
process.on('unhandledRejection', (e) => log('unhandledRejection:', e && e.stack ? e.stack : e));

if (opts.stdio) startStdio();

if (!opts.stdioOnly) {
  server = http.createServer((req, res) => {
    handleHttp(req, res).catch((e) => {
      log('HTTP handler crashed:', e && e.stack ? e.stack : e);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: { code: 'E_INTERNAL', message: 'internal error' } });
      else res.end();
    });
  });
  server.requestTimeout = 180000;
  server.headersTimeout = 20000;
  server.on('error', (e) => {
    if (e && e.code === 'EADDRINUSE') {
      log(`port ${config.httpPort} is already in use; set ROU_MCP_PORT or stop the other process`);
      process.exit(2);
    }
    log('HTTP server error:', e && e.message ? e.message : e);
  });
  server.listen(config.httpPort, '127.0.0.1', () => {
    log(`HTTP listening on http://127.0.0.1:${config.httpPort} (loopback only)`);
    log(`app=${device.pkg} term=${config.allowTerm ? (config.allowHostTerm ? 'device+host' : 'device') : 'off'} auth=${config.token ? 'token' : 'none'}`);
    log('MCP stdio: run with --stdio (or --stdio-only)');
  });
} else {
  log(`stdio-only mode (no HTTP), app=${device.pkg} term=${config.allowTerm ? 'on' : 'off'}`);
}
