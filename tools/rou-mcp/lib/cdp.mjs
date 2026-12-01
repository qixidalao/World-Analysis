/* Minimal CDP client on top of Node's built-in WebSocket (Node >= 22). No npm deps. */
import { RouError } from './util.mjs';

const WS_OPEN = 1;

export async function fetchJson(url, { timeout = 3000 } = {}) {
  let res;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(timeout),
      headers: { accept: 'application/json' },
    });
  } catch (e) {
    const cause = e && e.cause && (e.cause.code || e.cause.message);
    throw new RouError('E_CDP_HTTP', `GET ${url} failed: ${cause || (e && e.message) || e}`, { status: 503 });
  }
  if (!res.ok) {
    throw new RouError('E_CDP_HTTP', `GET ${url} -> HTTP ${res.status}`, { status: 502 });
  }
  try {
    return await res.json();
  } catch (e) {
    throw new RouError('E_CDP_HTTP', `GET ${url} -> invalid JSON`, { status: 502 });
  }
}

export class CdpClient {
  static async connect(wsUrl, { timeout = 10000 } = {}) {
    const client = new CdpClient(wsUrl);
    await client.open(timeout);
    return client;
  }

  constructor(wsUrl) {
    this.url = wsUrl;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = true;
    this.onclose = null;
  }

  async open(timeout = 10000) {
    if (typeof WebSocket !== 'function') {
      throw new RouError('E_CDP_UNSUPPORTED', 'global WebSocket is unavailable; Node.js >= 22 is required', { status: 500 });
    }
    await new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        reject(new RouError('E_CDP_CONNECT', `cannot create WebSocket: ${String(e && e.message || e)}`, { status: 502 }));
        return;
      }
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch (e) { /* ignore */ }
        reject(new RouError('E_CDP_TIMEOUT', `CDP connect timed out after ${timeout}ms: ${this.url}`, { status: 504 }));
      }, timeout);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.ws = ws;
        this.closed = false;
        resolve();
      };
      ws.onmessage = (ev) => {
        let raw = ev.data;
        if (typeof raw !== 'string') {
          try {
            raw = Buffer.from(raw instanceof ArrayBuffer ? raw : new Uint8Array(raw)).toString('utf8');
          } catch (e) {
            return;
          }
        }
        this.#handle(raw);
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new RouError('E_CDP_CONNECT', `CDP websocket error: ${this.url}`, { status: 502 }));
      };
      ws.onclose = () => {
        clearTimeout(timer);
        const wasOpen = !this.closed;
        this.closed = true;
        this.#rejectAll(new RouError('E_CDP_CLOSED', 'CDP websocket closed', { status: 503 }));
        if (!settled) {
          settled = true;
          reject(new RouError('E_CDP_CONNECT', 'CDP websocket closed before it opened', { status: 502 }));
        }
        if (wasOpen && typeof this.onclose === 'function') {
          try { this.onclose(); } catch (e) { /* ignore */ }
        }
      };
    });
  }

  #handle(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return;
    }
    if (msg.id != null) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.error) {
        pending.reject(
          new RouError(
            'E_CDP_METHOD',
            `${msg.error.message || 'CDP error'} (${msg.error.code})`,
            { status: 502, details: { method: pending.method, code: msg.error.code } }
          )
        );
      } else {
        pending.resolve(msg.result || {});
      }
      return;
    }
    if (msg.method) {
      const list = this.listeners.get(msg.method);
      if (list) {
        for (const fn of list.slice()) {
          try { fn(msg.params || {}, msg.sessionId); } catch (e) { /* ignore listener errors */ }
        }
      }
    }
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
    return () => {
      const list = this.listeners.get(method);
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  async send(method, params = {}, { timeout = 15000 } = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WS_OPEN) {
      throw new RouError('E_CDP_CLOSED', 'CDP is not connected', { status: 503 });
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RouError('E_CDP_TIMEOUT', `CDP ${method} timed out after ${timeout}ms`, { status: 504 }));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new RouError('E_CDP_SEND', `CDP send failed: ${String(e && e.message || e)}`, { status: 502 }));
      }
    });
  }

  async evaluate(expression, { timeout = 10000, awaitPromise = true, returnByValue = true } = {}) {
    const r = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue, awaitPromise, userGesture: true },
      { timeout }
    );
    if (r && r.exceptionDetails) {
      const ex = r.exceptionDetails;
      const desc =
        (ex.exception && (ex.exception.description || ex.exception.value)) ||
        ex.text ||
        'JavaScript evaluation failed';
      throw new RouError('E_JS', String(desc).split('\n')[0], {
        status: 502,
        details: { text: ex.text || null },
      });
    }
    return r && r.result ? r.result.value : undefined;
  }

  close() {
    this.closed = true;
    try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
    this.#rejectAll(new RouError('E_CDP_CLOSED', 'CDP closed by adapter', { status: 503 }));
  }

  #rejectAll(err) {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    this.pending.clear();
  }
}
