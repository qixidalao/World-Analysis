/* Device/WebView controller: keeps the app alive, keeps adb forward + CDP connected,
 * survives pid changes (app restart) and re-establishes the tunnel on demand. */
import { Adb } from './adb.mjs';
import { CdpClient, fetchJson } from './cdp.mjs';
import { RouError, sleep, pngSize } from './util.mjs';

export class DeviceController {
  constructor({ pkg, adb, cdpPort } = {}) {
    this.pkg = pkg || process.env.ROU_APP_PACKAGE || 'com.rou.parser';
    this.cdpPort = Number(cdpPort || process.env.ROU_CDP_PORT || 9222);
    this.adb = adb || new Adb();
    this.pid = null;
    this.cdp = null;
    this.targetInfo = null;
    this.forward = null;
    this._ensuring = null;
    this._deviceInfo = null;
    this._deviceInfoAt = 0;
  }

  get cdpBase() {
    return `http://127.0.0.1:${this.cdpPort}`;
  }

  async ensure() {
    if (!this._ensuring) {
      this._ensuring = this.#ensure(0).finally(() => {
        this._ensuring = null;
      });
    }
    return this._ensuring;
  }

  async #ensure(depth) {
    let pid = await this.adb.pidof(this.pkg);
    if (!pid) {
      const started = await this.adb.startApp(this.pkg);
      pid = started.pid;
      this.forward = null;
    }
    if (String(this.pid) !== String(pid)) {
      this.reset();
      this.pid = pid;
    }

    if (this.cdp && !this.cdp.closed) {
      /* The adb forward can be removed externally (or lost on reconnect): verify it
       * every call and recreate it before touching the existing WebSocket. */
      this.forward = await this.adb.ensureForward(this.cdpPort, `webview_devtools_remote_${pid}`);
      try {
        await this.cdp.send('Runtime.evaluate', { expression: '1', returnByValue: true }, { timeout: 3000 });
        return this;
      } catch (e) {
        this.reset();
        if (depth >= 1) throw e;
        return this.#ensure(depth + 1);
      }
    }

    this.forward = await this.adb.ensureForward(this.cdpPort, `webview_devtools_remote_${pid}`);
    const target = await this.#waitForTarget(20000);
    const cdp = await CdpClient.connect(target.webSocketDebuggerUrl, { timeout: 10000 });
    cdp.onclose = () => {
      if (this.cdp === cdp) {
        this.cdp = null;
        this.targetInfo = null;
      }
    };
    try {
      await cdp.send('Page.enable', {}, { timeout: 5000 });
      await cdp.send('Runtime.enable', {}, { timeout: 5000 });
    } catch (e) {
      /* enable is best-effort; captureScreenshot works without it in most builds */
    }
    this.cdp = cdp;
    this.targetInfo = {
      id: target.id,
      title: target.title,
      url: target.url,
      type: target.type,
      wsUrl: target.webSocketDebuggerUrl,
    };
    return this;
  }

  async #waitForTarget(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const list = await fetchJson(`${this.cdpBase}/json/list`, { timeout: 2500 });
        const pages = (Array.isArray(list) ? list : []).filter((t) => t && t.type === 'page' && t.webSocketDebuggerUrl);
        const target =
          pages.find((t) => /android_asset|com\.rou\.parser/i.test(String(t.url || '') + String(t.title || ''))) || pages[0];
        if (target) return target;
      } catch (e) {
        lastErr = e;
      }
      /* the process may have been restarted while we waited: refresh the tunnel */
      try {
        const pid = await this.adb.pidof(this.pkg);
        if (pid && String(pid) !== String(this.pid)) {
          this.pid = pid;
          this.forward = await this.adb.ensureForward(this.cdpPort, `webview_devtools_remote_${pid}`);
        }
      } catch (e) {
        /* keep waiting */
      }
      await sleep(300);
    }
    throw new RouError(
      'E_TARGET',
      `no WebView devtools page at ${this.cdpBase}/json/list within ${timeoutMs}ms` +
        (lastErr ? ` (${lastErr.message})` : ''),
      { status: 503 }
    );
  }

  reset() {
    if (this.cdp) {
      try { this.cdp.close(); } catch (e) { /* ignore */ }
    }
    this.cdp = null;
    this.targetInfo = null;
  }

  async evaluate(expression, opts = {}) {
    await this.ensure();
    return this.cdp.evaluate(expression, opts);
  }

  async dispatch(method, params, opts = {}) {
    await this.ensure();
    return this.cdp.send(method, params, opts);
  }

  async screenshot() {
    await this.ensure();
    const r = await this.cdp.send(
      'Page.captureScreenshot',
      { format: 'png', fromSurface: true, captureBeyondViewport: false },
      { timeout: 20000 }
    );
    const buf = Buffer.from(r.data || '', 'base64');
    if (!pngSize(buf)) {
      throw new RouError('E_SCREENSHOT', 'Page.captureScreenshot returned a non-PNG payload', { status: 502 });
    }
    return buf;
  }

  async deviceInfo() {
    if (this._deviceInfo && Date.now() - this._deviceInfoAt < 60000) return this._deviceInfo;
    const serial = await this.adb.resolveSerial();
    const safe = async (fn, dflt) => {
      try { return await fn(); } catch (e) { return dflt; }
    };
    const [model, release, sdk, size, density] = await Promise.all([
      safe(() => this.adb.getProp('ro.product.model'), null),
      safe(() => this.adb.getProp('ro.build.version.release'), null),
      safe(() => this.adb.getProp('ro.build.version.sdk'), null),
      safe(() => this.adb.wmSize(), { width: null, height: null }),
      safe(() => this.adb.wmDensity(), null),
    ]);
    this._deviceInfo = {
      serial,
      model,
      release,
      sdk,
      screen: { width: size.width, height: size.height, density },
    };
    this._deviceInfoAt = Date.now();
    return this._deviceInfo;
  }
}
