/* Thin adb wrapper: device discovery, process/APP lifecycle, forward, screenshots, logcat. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { RouError, sleep } from './util.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_ADB_PATH =
  process.env.ROU_ADB_PATH ||
  'C:\\Users\\one\\apkdev\\tools\\android-sdk\\platform-tools\\adb.exe';

export class Adb {
  constructor({ adbPath = DEFAULT_ADB_PATH, serial = process.env.ROU_ADB_SERIAL || '' } = {}) {
    this.adbPath = adbPath;
    this.serial = serial;
    this._serialPromise = null;
    const scale = Number(process.env.ROU_ADB_TIMEOUT_SCALE || 1);
    this.timeoutScale = Number.isFinite(scale) && scale > 0 ? Math.min(scale, 10) : 1;
  }

  async resolveSerial() {
    if (this.serial) return this.serial;
    if (!this._serialPromise) {
      this._serialPromise = this.#detectSerial().catch((e) => {
        this._serialPromise = null;
        throw e;
      });
    }
    return this._serialPromise;
  }

  async #detectSerial() {
    let out;
    try {
      const r = await execFileAsync(this.adbPath, ['devices', '-l'], { timeout: 10000, windowsHide: true });
      out = String(r.stdout || '');
    } catch (e) {
      if (e.code === 'ENOENT') {
        throw new RouError('E_ADB_NOT_FOUND', `adb executable not found: ${this.adbPath}`, { status: 500 });
      }
      throw new RouError('E_ADB', `adb devices failed: ${String((e.stderr || e.message || '')).trim()}`, { status: 502 });
    }
    const devices = out
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => l.split(/\s+/))
      .filter((parts) => parts[1] === 'device')
      .map((parts) => parts[0]);
    if (!devices.length) {
      throw new RouError('E_NO_DEVICE', 'no adb device in state "device" (check cable / wireless debugging)', { status: 503 });
    }
    this.serial = devices[0];
    return this.serial;
  }

  async run(args, { timeout = 15000, encoding = 'utf8', maxBuffer = 32 * 1024 * 1024, allowFail = true } = {}) {
    const serial = await this.resolveSerial();
    const full = serial ? ['-s', serial, ...args] : args;
    const effectiveTimeout = Math.max(1000, Math.round(timeout * this.timeoutScale));
    try {
      const r = await execFileAsync(this.adbPath, full, { timeout: effectiveTimeout, maxBuffer, encoding, windowsHide: true });
      return { code: 0, stdout: r.stdout, stderr: r.stderr };
    } catch (e) {
      if (e.code === 'ENOENT') {
        throw new RouError('E_ADB_NOT_FOUND', `adb executable not found: ${this.adbPath}`, { status: 500 });
      }
      if (e.killed || e.signal) {
        throw new RouError('E_TIMEOUT', `adb ${args[0]} timed out after ${effectiveTimeout}ms`, { status: 504 });
      }
      const result = {
        code: typeof e.code === 'number' ? e.code : 1,
        stdout: e.stdout == null ? '' : e.stdout,
        stderr: e.stderr == null ? '' : e.stderr,
        error: e.message,
      };
      if (!allowFail) {
        throw new RouError(
          'E_ADB',
          `adb ${args.join(' ')} failed (code ${result.code}): ${String(result.stderr || result.error).trim()}`,
          { status: 502 }
        );
      }
      return result;
    }
  }

  async shell(cmd, { timeout = 15000, allowFail = true } = {}) {
    return this.run(['shell', String(cmd)], { timeout, allowFail });
  }

  async shellText(cmd, opts = {}) {
    const r = await this.shell(cmd, opts);
    return String(r.stdout == null ? '' : r.stdout).trim();
  }

  async pidof(pkg) {
    const out = await this.shellText(`pidof ${pkg}`, { timeout: 8000 });
    if (!out) return null;
    return out.split(/\s+/)[0];
  }

  async pmPath(pkg) {
    const out = await this.shellText(`pm path ${pkg}`, { timeout: 10000 });
    return out || null;
  }

  async startApp(pkg) {
    const installed = await this.pmPath(pkg);
    if (!installed) {
      throw new RouError('E_APP_NOT_INSTALLED', `${pkg} is not installed on this device`, { status: 404 });
    }
    let component = null;
    const resolved = await this.shell(`cmd package resolve-activity --brief ${pkg}`, { timeout: 10000 });
    if (resolved.code === 0) {
      const lines = String(resolved.stdout || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const hit = [...lines]
        .reverse()
        .find((s) => s.includes('/') && !/^priority=/i.test(s) && !/^No /i.test(s));
      if (hit) component = hit.split(/\s+/).pop();
    }
    if (!component) component = `${pkg}/.MainActivity`;

    const started = await this.run(['shell', `am start -W -n ${component}`], { timeout: 25000 });
    const text = `${started.stdout || ''}${started.stderr || ''}`;
    const ok = /Status:\s*ok/i.test(text) || /Starting:/i.test(text) || started.code === 0;
    if (!ok) {
      throw new RouError('E_APP_LAUNCH', `am start failed for ${component}: ${text.trim()}`, { status: 502 });
    }

    const deadline = Date.now() + 20000;
    let pid = null;
    while (Date.now() < deadline) {
      pid = await this.pidof(pkg);
      if (pid) break;
      await sleep(300);
    }
    if (!pid) {
      throw new RouError('E_APP_LAUNCH', `${pkg} still has no pid 20s after am start (${component})`, { status: 504 });
    }
    return { component, pid };
  }

  async forwardList() {
    const r = await this.run(['forward', '--list'], { timeout: 8000 });
    return String(r.stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [serial, local, remote] = line.split(/\s+/);
        const m = /^tcp:(\d+)$/.exec(local || '');
        return { serial, local, localPort: m ? Number(m[1]) : null, remote };
      });
  }

  async ensureForward(localPort, remoteSocket) {
    const remote = `localabstract:${remoteSocket}`;
    const list = await this.forwardList();
    const existing = list.find((e) => e.localPort === localPort);
    if (existing && existing.remote === remote) {
      return { port: localPort, remote, created: false, replaced: null };
    }
    if (existing) {
      await this.run(['forward', '--remove', `tcp:${localPort}`], { timeout: 8000 });
      await this.#waitForwardAbsent(localPort);
    }
    const added = await this.run(['forward', `tcp:${localPort}`, remote], { timeout: 10000 });
    if (added.code !== 0) {
      throw new RouError(
        'E_FORWARD',
        `adb forward tcp:${localPort} ${remote} failed: ${String(added.stderr || added.error || '').trim()}`,
        { status: 502 }
      );
    }
    return { port: localPort, remote, created: true, replaced: existing ? existing.remote : null };
  }

  async #waitForwardAbsent(localPort) {
    for (let i = 0; i < 15; i += 1) {
      const list = await this.forwardList();
      if (!list.some((e) => e.localPort === localPort)) return true;
      await sleep(100);
    }
    return false;
  }

  async forwardRemove(localPort) {
    const r = await this.run(['forward', '--remove', `tcp:${localPort}`], { timeout: 8000 });
    await this.#waitForwardAbsent(localPort);
    return r;
  }

  async foreground() {
    const activities = await this.run(['shell', 'dumpsys activity activities'], { timeout: 20000 });
    const text = String(activities.stdout || '');
    let m = /(?:topResumedActivity|mResumedActivity|mFocusedActivity)=ActivityRecord\{[^}]*?\s([A-Za-z0-9_.]+)\/([A-Za-z0-9_.$]+)/.exec(text);
    if (!m) m = /ResumedActivity[^}]*?([A-Za-z0-9_.]+)\/([A-Za-z0-9_.$]+)/.exec(text);
    if (m) return `${m[1]}/${m[2]}`;
    const windows = await this.run(['shell', 'dumpsys window windows'], { timeout: 20000 });
    const w = String(windows.stdout || '');
    const wm = /mCurrentFocus=Window\{[^}]*?\s([A-Za-z0-9_.]+)\/([A-Za-z0-9_.$]+)/.exec(w);
    return wm ? `${wm[1]}/${wm[2]}` : null;
  }

  async screencap() {
    const r = await this.run(['exec-out', 'screencap', '-p'], {
      timeout: 30000,
      encoding: 'buffer',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.code !== 0) {
      throw new RouError('E_ADB_SCREENSHOT', `adb exec-out screencap failed: ${String(r.stderr || r.error || '').trim()}`, {
        status: 502,
      });
    }
    const buf = Buffer.isBuffer(r.stdout) ? r.stdout : Buffer.from(r.stdout || '');
    if (!(buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) {
      throw new RouError('E_ADB_SCREENSHOT', 'screencap did not return a PNG image', { status: 502 });
    }
    return buf;
  }

  async logcat({ lines = 200, pid = null } = {}) {
    const args = ['logcat', '-d', '-t', String(lines), '-v', 'threadtime'];
    if (pid) args.push(`--pid=${pid}`);
    const r = await this.run(args, { timeout: 25000, maxBuffer: 16 * 1024 * 1024 });
    return String(r.stdout || '');
  }

  async keyevent(code) {
    return this.shell(`input keyevent ${Number(code)}`, { timeout: 10000 });
  }

  async getProp(name) {
    return this.shellText(`getprop ${name}`, { timeout: 8000 });
  }

  async wmSize() {
    const out = await this.shellText('wm size', { timeout: 8000 });
    const m = /(\d+)\s*x\s*(\d+)/.exec(out);
    return m ? { width: Number(m[1]), height: Number(m[2]), raw: out } : { width: null, height: null, raw: out };
  }

  async wmDensity() {
    const out = await this.shellText('wm density', { timeout: 8000 });
    const m = /(\d+)/.exec(out);
    return m ? Number(m[1]) : null;
  }
}
