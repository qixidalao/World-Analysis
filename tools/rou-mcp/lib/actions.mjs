/* All high-level operations shared by the HTTP router and the stdio MCP server. */
import path from 'node:path';
import fs from 'node:fs/promises';
import { RouError, numArg, toBool, clampInt, sleep, pngSize, ensureDir, nowIso } from './util.mjs';
import {
  pageState,
  callSource,
  domTree,
  findNodes,
  resolveTarget,
  focusInput,
  waitCheck,
} from './dom.mjs';

export const VERSION = '0.1.0';

const DOM_ERRORS = {
  NOT_FOUND: ['E_NOT_FOUND', 404],
  BAD_SELECTOR: ['E_BAD_REQUEST', 400],
  BAD_REQUEST: ['E_BAD_REQUEST', 400],
  NO_FOCUSED_ELEMENT: ['E_NO_FOCUSED_ELEMENT', 409],
  NOT_EDITABLE: ['E_NOT_EDITABLE', 409],
  NO_APP: ['E_NO_APP', 503],
  BAD_TAB: ['E_BAD_REQUEST', 400],
};

function domError(result, fallback) {
  const mapped = result && result.error && DOM_ERRORS[result.error];
  const code = mapped ? mapped[0] : 'E_JS';
  const status = mapped ? mapped[1] : 502;
  return new RouError(code, (result && result.message) || fallback || 'page evaluation failed', {
    status,
    details: result && result.target ? { target: result.target } : null,
  });
}

async function dispatchMouseTap(device, x, y) {
  await device.dispatch('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
    buttons: 0,
    pointerType: 'mouse',
  });
  await sleep(20);
  await device.dispatch('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
    pointerType: 'mouse',
  });
  await sleep(40);
  await device.dispatch('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
    pointerType: 'mouse',
  });
}

async function dispatchTouchTap(device, x, y) {
  await device.dispatch('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, radiusX: 1, radiusY: 1, force: 1, id: 1 }],
  });
  await sleep(60);
  await device.dispatch('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

async function pressEnter(device) {
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await device.dispatch('Input.dispatchKeyEvent', {
    type: 'keyDown',
    ...key,
    text: '\r',
    unmodifiedText: '\r',
  });
  await device.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

export function createActions({ device, adb, term, config }) {
  const outDir = config.outDir;
  const startedAt = Date.now();

  async function savePng(buf, prefix) {
    await ensureDir(outDir);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(outDir, `${prefix}-${stamp}.png`);
    await fs.writeFile(file, buf);
    const dim = pngSize(buf) || { width: null, height: null };
    return { path: file, bytes: buf.length, width: dim.width, height: dim.height };
  }

  async function state() {
    let adbPid = null;
    let foreground = null;
    let adbError = null;
    try {
      adbPid = await adb.pidof(device.pkg);
    } catch (e) {
      adbError = { code: e.code || 'E_ADB', message: e.message };
    }
    if (adbPid) {
      try {
        foreground = await adb.foreground();
      } catch (e) {
        /* foreground is informational only */
      }
    }

    let page = null;
    let cdpError = null;
    let connected = false;
    try {
      await device.ensure();
      connected = true;
      page = await device.cdp.evaluate(callSource(pageState));
    } catch (e) {
      cdpError = { code: e.code || 'E_UNKNOWN', message: e.message };
      if (['E_NO_DEVICE', 'E_ADB_NOT_FOUND', 'E_APP_NOT_INSTALLED', 'E_ADB'].includes(cdpError.code)) {
        throw new RouError(cdpError.code, cdpError.message, { status: e.status || 503 });
      }
    }

    const info = await device.deviceInfo().catch(() => ({
      serial: null,
      model: null,
      release: null,
      sdk: null,
      screen: { width: null, height: null, density: null },
    }));

    return {
      app: {
        package: device.pkg,
        pid: device.pid || adbPid || null,
        running: !!(device.pid || adbPid),
        foreground: !!(foreground && String(foreground).startsWith(device.pkg + '/')),
        foregroundActivity: foreground,
        version: page && page.app ? page.app.version : null,
      },
      cdp: {
        port: device.cdpPort,
        base: device.cdpBase,
        connected,
        target: device.targetInfo,
        error: cdpError,
      },
      forward: device.forward,
      page,
      device: info,
      adbError,
      server: {
        version: VERSION,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        term: { enabled: term.allow, hostEnabled: term.allowHost },
        time: nowIso(),
      },
    };
  }

  async function uiTree(args) {
    const depth = clampInt(args.depth, 1, 30, 6);
    const max = clampInt(args.max ?? args.limit, 1, 2000, 400);
    const result = await device.evaluate(callSource(domTree, { depth, max, selector: args.selector || null }));
    if (!result || result.error) throw domError(result, 'ui/tree failed');
    return result;
  }

  async function uiFind(args) {
    if (!args.selector && !args.text) {
      throw new RouError('E_BAD_REQUEST', 'selector or text is required', { status: 400 });
    }
    const limit = clampInt(args.limit, 1, 100, 20);
    const result = await device.evaluate(
      callSource(findNodes, {
        selector: args.selector || null,
        text: args.text != null ? String(args.text) : null,
        exact: toBool(args.exact, false),
        includeHidden: toBool(args.includeHidden, false),
        limit,
      })
    );
    if (!result || result.error) throw domError(result, 'ui/find failed');
    return result;
  }

  async function tap(args) {
    let x = numArg(args.x, 'x');
    let y = numArg(args.y, 'y');
    let target = null;
    if (x === undefined || y === undefined) {
      if (!args.selector && args.text == null) {
        throw new RouError('E_BAD_REQUEST', 'provide x/y, selector or text', { status: 400 });
      }
      target = await device.evaluate(
        callSource(resolveTarget, {
          selector: args.selector || null,
          text: args.text != null ? String(args.text) : null,
          index: args.index != null ? clampInt(args.index, 0, 200, 0) : 0,
          scroll: toBool(args.scroll, true),
        })
      );
      if (!target || target.error) throw domError(target, 'tap target not found');
      if (!target.visible) {
        throw new RouError('E_NOT_VISIBLE', `target is not visible: ${target.path || target.text || ''}`, {
          status: 409,
          details: { target },
        });
      }
      if (!target.inViewport) {
        throw new RouError('E_OUT_OF_VIEWPORT', 'target center is still outside the viewport after scroll', {
          status: 409,
          details: { target },
        });
      }
      x = target.center.x;
      y = target.center.y;
    }

    const page = await device.evaluate(callSource(pageState));
    if (!(x >= 0 && y >= 0 && x < page.viewport.width && y < page.viewport.height)) {
      throw new RouError(
        'E_OUT_OF_VIEWPORT',
        `tap point (${x}, ${y}) is outside viewport ${page.viewport.width}x${page.viewport.height}`,
        { status: 400 }
      );
    }

    let mode = String(args.mode || process.env.ROU_MCP_TAP_MODE || 'touch').toLowerCase();
    if (!['touch', 'mouse', 'gesture', 'auto'].includes(mode)) {
      throw new RouError('E_BAD_REQUEST', 'mode must be touch, mouse, gesture or auto', { status: 400 });
    }
    let via = null;
    let touchError = null;
    if (mode === 'mouse') {
      await dispatchMouseTap(device, x, y);
      via = 'mouse';
    } else if (mode === 'gesture' || mode === 'auto') {
      try {
        await device.dispatch('Input.synthesizeTapGesture', { x, y, duration: 60, tapCount: 1 });
        via = 'gesture';
      } catch (e) {
        touchError = e;
      }
      if (!via) {
        try {
          await dispatchTouchTap(device, x, y);
          via = 'touch';
        } catch (e) {
          if (!touchError) touchError = e;
          if (mode === 'auto') {
            await dispatchMouseTap(device, x, y);
            via = 'mouse';
          } else {
            throw e;
          }
        }
      }
    } else {
      await dispatchTouchTap(device, x, y);
      via = 'touch';
    }
    await sleep(150);
    let after = null;
    let pageError = null;
    try {
      after = await device.evaluate(callSource(pageState));
    } catch (e) {
      pageError = e.message;
      device.reset();
    }
    return {
      x,
      y,
      mode: via,
      target,
      viewport: page.viewport,
      touchError: touchError ? touchError.message : undefined,
      page: after
        ? {
            url: after.url,
            title: after.title,
            app: after.app,
            activeElement: after.activeElement,
          }
        : null,
      pageError: pageError || undefined,
    };
  }

  async function input(args) {
    if (typeof args.text !== 'string') {
      throw new RouError('E_BAD_REQUEST', 'text must be a string', { status: 400 });
    }
    const focus = await device.evaluate(
      callSource(focusInput, {
        selector: args.selector || null,
        clear: toBool(args.clear, false),
      })
    );
    if (!focus || focus.error) throw domError(focus, 'input target not found');
    if (!focus.focused) {
      throw new RouError('E_NO_FOCUSED_ELEMENT', 'target could not be focused', { status: 409 });
    }
    await device.dispatch('Input.insertText', { text: args.text });
    let entered = false;
    if (toBool(args.enter, false)) {
      await pressEnter(device);
      entered = true;
    }
    await sleep(120);
    const after = await device.evaluate(callSource(pageState));
    return {
      selector: args.selector || null,
      target: focus,
      insertedLength: args.text.length,
      enter: entered,
      activeElement: after.activeElement,
      page: { url: after.url, title: after.title, app: after.app },
    };
  }

  async function scroll(args) {
    const dx = numArg(args.dx, 'dx') || 0;
    const dy = numArg(args.dy ?? args.amount, 'dy');
    if (dx === 0 && (dy === undefined || dy === 0)) {
      throw new RouError('E_BAD_REQUEST', 'dx or dy is required', { status: 400 });
    }
    const page = await device.evaluate(callSource(pageState));
    let x = numArg(args.x, 'x');
    let y = numArg(args.y, 'y');
    if (x === undefined) x = Math.round(page.viewport.width / 2);
    if (y === undefined) y = Math.round(page.viewport.height / 2);
    const mode = String(args.mode || 'wheel').toLowerCase();
    let via = mode;
    if (mode === 'swipe') {
      const endX = Math.max(1, Math.min(page.viewport.width - 1, Math.round(x - dx)));
      const endY = Math.max(1, Math.min(page.viewport.height - 1, Math.round(y - (dy || 0))));
      await device.dispatch('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, radiusX: 1, radiusY: 1, force: 1, id: 1 }],
      });
      const steps = 8;
      for (let i = 1; i <= steps; i += 1) {
        const px = Math.round(x + ((endX - x) * i) / steps);
        const py = Math.round(y + ((endY - y) * i) / steps);
        await device.dispatch('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: px, y: py, radiusX: 1, radiusY: 1, force: 1, id: 1 }],
        });
        await sleep(16);
      }
      await device.dispatch('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      via = 'swipe';
    } else {
      await device.dispatch('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX: dx,
        deltaY: dy || 0,
        pointerType: 'mouse',
      });
      via = 'wheel';
    }
    await sleep(250);
    const after = await device.evaluate(callSource(pageState));
    return { mode: via, x, y, dx, dy: dy || 0, before: page.scroll, after: after.scroll };
  }

  async function back(args) {
    let via = null;
    if (!toBool(args.system, false)) {
      const result = await device.evaluate(
        '(function(){try{if(typeof window.__back==="function"){return {handled:!!window.__back()};}}catch(e){return {handled:false,error:String(e&&e.message||e)}}return {handled:false};})()'
      );
      if (result && result.handled) via = 'app';
    }
    if (!via) {
      await adb.keyevent(4);
      via = 'android';
      await sleep(500);
    }
    let page = null;
    let pageError = null;
    try {
      page = await device.evaluate(callSource(pageState));
    } catch (e) {
      pageError = e.message;
      device.reset();
    }
    return { via, page, pageError: pageError || undefined };
  }

  async function navigate(args) {
    let requested = null;
    let applied = null;
    if (args.tab != null) {
      requested = { tab: String(args.tab) };
      applied = await device.evaluate(
        `(function(){if(!window.App)return {error:'NO_APP'};var t=${JSON.stringify(String(args.tab))};` +
          'if(!App.TABS.includes(t))return {error:"BAD_TAB",tabs:App.TABS};App.setTab(t);' +
          'return {ok:true,tab:App.tab};})()'
      );
    } else if (args.page != null) {
      requested = { page: String(args.page), params: args.params || {} };
      applied = await device.evaluate(
        `(function(){if(!window.App)return {error:'NO_APP'};var n=${JSON.stringify(String(args.page))};` +
          'if(!Object.prototype.hasOwnProperty.call(App.pages,n))return {error:"BAD_PAGE"};' +
          `App.go(n,${JSON.stringify(args.params || {})});` +
          'return {ok:true,tab:App.tab,depth:(App.stacks[App.tab]||[]).length};})()'
      );
      if (applied && applied.error === 'BAD_PAGE') {
        throw new RouError('E_BAD_REQUEST', `unknown app page: ${args.page}`, { status: 400 });
      }
    } else if (args.url != null) {
      const url = String(args.url);
      if (!/^https?:\/\//i.test(url) && !/^file:\/\//i.test(url)) {
        throw new RouError('E_BAD_REQUEST', 'url must be http(s):// or file://', { status: 400 });
      }
      if (/^https?:\/\//i.test(url) && !toBool(args.allowExternal, false)) {
        throw new RouError(
          'E_FORBIDDEN',
          'external URL navigation leaves the app shell; pass allowExternal:true if that is intended',
          { status: 403 }
        );
      }
      if (/^file:\/\//i.test(url)) {
        if (!/^file:\/\/\/android_asset\//i.test(url)) {
          throw new RouError('E_FORBIDDEN', 'only file:///android_asset/* is allowed', { status: 403 });
        }
        let pathname = null;
        try {
          /* URL pathname 不解码 %2F；必须先解码再规范化，否则 ..%2f 可绕过。 */
          pathname = decodeURIComponent(new URL(url).pathname);
          pathname = path.posix.normalize(pathname);
        } catch (e) {
          throw new RouError('E_BAD_REQUEST', 'invalid file URL', { status: 400 });
        }
        if (!pathname.startsWith('/android_asset/') || pathname.split('/').indexOf('..') >= 0 || pathname.indexOf('%') >= 0) {
          throw new RouError('E_FORBIDDEN', 'path traversal outside /android_asset is not allowed', { status: 403 });
        }
      }
      requested = { url };
      await device.evaluate(`(function(){location.href=${JSON.stringify(url)};return {ok:true};})()`);
      applied = { ok: true };
    } else if (args.hash != null) {
      const hash = String(args.hash).startsWith('#') ? String(args.hash) : `#${args.hash}`;
      requested = { hash };
      await device.evaluate(`(function(){location.hash=${JSON.stringify(hash)};return {ok:true};})()`);
      applied = { ok: true };
    } else {
      throw new RouError('E_BAD_REQUEST', 'provide tab, page (+params), url or hash', { status: 400 });
    }
    if (applied && applied.error && applied.error !== 'BAD_PAGE') throw domError(applied, 'navigate failed');
    await sleep(450);
    let page = null;
    let pageError = null;
    try {
      page = await device.evaluate(callSource(pageState));
    } catch (e) {
      pageError = e.message;
      device.reset();
    }
    return { requested, applied, page, pageError: pageError || undefined };
  }

  async function wait(args) {
    if (args.ms !== undefined) {
      const ms = clampInt(args.ms, 0, 60000, 0);
      await sleep(ms);
      return { waitedMs: ms };
    }
    if (!args.selector && args.text == null) {
      throw new RouError('E_BAD_REQUEST', 'provide ms, selector or text', { status: 400 });
    }
    const want = String(args.state || 'present').toLowerCase();
    if (!['present', 'visible', 'gone'].includes(want)) {
      throw new RouError('E_BAD_REQUEST', 'state must be present, visible or gone', { status: 400 });
    }
    const timeout = clampInt(args.timeout, 100, 60000, 10000);
    const interval = clampInt(args.interval, 50, 2000, 150);
    const started = Date.now();
    let last = null;
    let lastError = null;
    while (Date.now() - started <= timeout) {
      try {
        const r = await device.evaluate(
          callSource(waitCheck, { selector: args.selector || null, text: args.text != null ? String(args.text) : null })
        );
        if (r && r.error) throw domError(r, 'wait failed');
        last = r;
        const matched =
          want === 'gone'
            ? !(r && r.present)
            : want === 'visible'
              ? !!(r && r.present && r.visible)
              : !!(r && r.present);
        if (matched) return { matched: true, waitedMs: Date.now() - started, state: want, result: r };
      } catch (e) {
        lastError = e;
        if (e instanceof RouError && ['E_BAD_REQUEST', 'E_JS'].includes(e.code)) throw e;
      }
      await sleep(interval);
    }
    return {
      matched: false,
      waitedMs: Date.now() - started,
      state: want,
      result: last,
      lastError: lastError ? lastError.message : null,
    };
  }

  async function screenshot(args) {
    const buf = await device.screenshot();
    const saved = await savePng(buf, 'cdp');
    const out = { source: 'cdp', ...saved, target: device.targetInfo };
    if (toBool(args.base64, false)) out.base64 = buf.toString('base64');
    return out;
  }

  async function adbScreenshot(args) {
    const buf = await adb.screencap();
    const saved = await savePng(buf, 'adb');
    let foreground = null;
    try { foreground = await adb.foreground(); } catch (e) { /* ignore */ }
    const out = { source: 'adb', ...saved, foregroundActivity: foreground };
    if (toBool(args.base64, false)) out.base64 = buf.toString('base64');
    return out;
  }

  async function logs(args) {
    const lines = clampInt(args.lines ?? args.count, 1, 3000, 100);
    const limit = clampInt(args.limit, 1, 3000, lines);
    const source = String(args.source || 'adb').toLowerCase();
    if (source === 'app') {
      /* SourceVerse keeps an in-app ring buffer (Log.buf) of Chinese status lines. */
      const rows = await device.evaluate(
        `(function(){try{return (typeof Log!=='undefined'&&Log.all)?Log.all().slice(-${Math.max(lines, limit)}):[];}catch(e){return {error:String(e&&e.message||e)}}})()`
      );
      if (!Array.isArray(rows)) {
        throw new RouError('E_JS', (rows && rows.error) || 'app log buffer unavailable', { status: 502 });
      }
      const filter = args.filter != null && args.filter !== '' ? String(args.filter) : null;
      const filtered = filter
        ? rows.filter((row) => JSON.stringify(row).toLowerCase().includes(filter.toLowerCase()))
        : rows;
      return {
        source: 'app',
        filter,
        requested: lines,
        count: filtered.length,
        lines: filtered.slice(-limit).map((row) => `${row.lv || 'info'} ${row.msg || ''}`),
      };
    }
    let pid = null;
    if (toBool(args.pid, true)) {
      try { pid = await adb.pidof(device.pkg); } catch (e) { /* ignore */ }
    }
    const raw = await adb.logcat({ lines, pid });
    let rows = raw.split(/\r?\n/).filter(Boolean);
    const filter = args.filter != null && args.filter !== '' ? String(args.filter) : null;
    if (filter) {
      const needle = filter.toLowerCase();
      rows = rows.filter((l) => l.toLowerCase().includes(needle));
    }
    return {
      pid,
      filter,
      requested: lines,
      count: rows.length,
      lines: rows.slice(-limit),
      source: pid ? 'adb logcat --pid' : 'adb logcat',
      note: filter ? 'logcat -t window is read before the filter; raise lines if matches are missing' : undefined,
    };
  }

  async function termExec(args) {
    return term.exec({
      cmd: args.cmd ?? args.command,
      target: args.target || 'device',
      timeoutMs: clampInt(args.timeoutMs ?? args.timeout, 1000, 120000, 30000),
    });
  }

  async function termJobs(args) {
    if (args.kill) return { killed: term.killJob(String(args.kill)) };
    if (args.id) return { job: term.getJob(String(args.id)) };
    if (args.cmd) return { started: true, job: await term.startJob({ cmd: args.cmd, target: args.target || 'device' }) };
    return { jobs: term.listJobs(), enabled: term.allow, hostEnabled: term.allowHost };
  }

  const actions = {
    state,
    'ui/tree': uiTree,
    'ui/find': uiFind,
    tap,
    input,
    scroll,
    back,
    navigate,
    wait,
    screenshot,
    'term/exec': termExec,
    'term/jobs': termJobs,
    logs,
    'adb/screenshot': adbScreenshot,
  };

  return { actions, outDir };
}

export const TOOL_DEFS = [
  {
    name: 'rou_state',
    description:
      '真实状态：App 是否运行/前台、pid、adb forward、CDP target、当前页面 URL/title、viewport、App tab/栈、设备信息。调用它会自动启动 App 并恢复 9222 转发。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'rou_ui_tree',
    description: '读取当前页面 DOM 树（tag/id/class/role/text/rect/visible/input 等），可限定根选择器、深度与节点数。',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '根元素 CSS 选择器，默认 body' },
        depth: { type: 'integer', minimum: 1, maximum: 30, description: '最大深度，默认 6' },
        max: { type: 'integer', minimum: 1, maximum: 2000, description: '最多返回节点数，默认 400' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_ui_find',
    description: '按 CSS 选择器或可见文本查找元素，返回匹配元素的 rect/center/path/可见性。',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS 选择器（与 text 二选一）' },
        text: { type: 'string', description: '要匹配的可见文本' },
        exact: { type: 'boolean', description: '文本精确匹配，默认包含匹配' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多返回条数，默认 20' },
        includeHidden: { type: 'boolean', description: '是否包含不可见元素' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_tap',
    description: '在真实坐标点击（默认 CDP Input.dispatchTouchEvent，可切 mouse/gesture）。坐标可由 selector 或 text 查到，非 JS el.click()。',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'CSS 像素 X（与 y 一起用）' },
        y: { type: 'number', description: 'CSS 像素 Y' },
        selector: { type: 'string', description: '目标元素 CSS 选择器' },
        text: { type: 'string', description: '目标可见文本' },
        index: { type: 'integer', minimum: 0, description: '多个匹配时的序号' },
        mode: { type: 'string', enum: ['touch', 'mouse', 'gesture', 'auto'], description: '输入方式，默认 touch' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_input',
    description: '向输入框/可编辑元素输入文本：先真实 focus，再用 CDP Input.insertText；clear=true 时先全选替换，enter=true 时再发送回车。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要输入的文本' },
        selector: { type: 'string', description: '目标元素选择器；省略则用当前焦点元素' },
        clear: { type: 'boolean', description: '输入前清空/全选，默认 false' },
        enter: { type: 'boolean', description: '输入后按回车，默认 false' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'rou_scroll',
    description: '滚动页面：默认鼠标滚轮事件；mode=swipe 时用触摸滑动。dx/dy 为滚动量（正数向下/向右）。',
    inputSchema: {
      type: 'object',
      properties: {
        dx: { type: 'number', description: '水平滚动量，默认 0' },
        dy: { type: 'number', description: '垂直滚动量，默认 400；也可用 amount' },
        amount: { type: 'number', description: 'dy 的别名' },
        x: { type: 'number', description: '事件坐标 X，默认视口中心' },
        y: { type: 'number', description: '事件坐标 Y，默认视口中心' },
        mode: { type: 'string', enum: ['wheel', 'swipe'], description: '默认 wheel' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_back',
    description: '返回：优先调用 App 自己的 __back()（浮层/页面栈），否则发送 Android KEYCODE_BACK。system=true 强制系统返回键。',
    inputSchema: {
      type: 'object',
      properties: { system: { type: 'boolean', description: '强制使用 Android 系统返回键' } },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_navigate',
    description: '页面导航：切 App tab、打开 App 内部 page（name+params）、设置 hash，或（allowExternal=true 时）跳转 URL。',
    inputSchema: {
      type: 'object',
      properties: {
        tab: { type: 'string', enum: ['home', 'browse', 'fav', 'mine'], description: '底部 Tab' },
        page: { type: 'string', description: 'App 内部页面名（App.pages 的 key）' },
        params: { type: 'object', description: '传给页面渲染函数的参数' },
        hash: { type: 'string', description: 'location.hash' },
        url: { type: 'string', description: '要跳转的 http(s) 或 file:///android_asset/ URL' },
        allowExternal: { type: 'boolean', description: '允许离开 App shell 的外部 URL' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_wait',
    description: '等待：毫秒；或等待 selector/text 出现（present）、可见（visible）、消失（gone）。返回是否命中。',
    inputSchema: {
      type: 'object',
      properties: {
        ms: { type: 'integer', minimum: 0, maximum: 60000, description: '纯等待毫秒数' },
        selector: { type: 'string' },
        text: { type: 'string' },
        state: { type: 'string', enum: ['present', 'visible', 'gone'], description: '默认 present' },
        timeout: { type: 'integer', minimum: 100, maximum: 60000, description: '默认 10000ms' },
        interval: { type: 'integer', minimum: 50, maximum: 2000, description: '轮询间隔，默认 150ms' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_screenshot',
    description: 'WebView 页面截图（CDP Page.captureScreenshot）。返回 PNG 路径、宽高、字节数；base64=true 时附带 base64。',
    inputSchema: {
      type: 'object',
      properties: { base64: { type: 'boolean', description: '是否返回 base64' } },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_adb_screenshot',
    description: '整屏截图（adb exec-out screencap -p），包含状态栏和其他窗口。返回 PNG 路径、宽高、字节数；可附 base64。',
    inputSchema: {
      type: 'object',
      properties: { base64: { type: 'boolean', description: '是否返回 base64' } },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_logs',
    description: '读取 adb logcat（默认只取 App 进程，最近 100 行），可按子串过滤。',
    inputSchema: {
      type: 'object',
      properties: {
        lines: { type: 'integer', minimum: 1, maximum: 3000, description: 'logcat -t 行数，默认 100' },
        limit: { type: 'integer', minimum: 1, maximum: 3000, description: '过滤后最多返回行数' },
        filter: { type: 'string', description: '子串过滤（大小写不敏感）' },
        pid: { type: 'boolean', description: '只取 App 进程，默认 true' },
        source: { type: 'string', enum: ['adb', 'app'], description: 'adb=logcat（默认）；app=App 内 Log 环形缓冲' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rou_term_exec',
    description: '执行 shell（默认在设备上 adb shell；target=host 为 PC）。默认关闭，需环境变量 ROU_MCP_ALLOW_TERM=1；PC 还需 ROU_MCP_ALLOW_HOST_TERM=1。',
    inputSchema: {
      type: 'object',
      properties: {
        cmd: { type: 'string', description: '命令字符串' },
        target: { type: 'string', enum: ['device', 'host'], description: '默认 device' },
        timeoutMs: { type: 'integer', minimum: 1000, maximum: 120000, description: '默认 30000ms' },
      },
      required: ['cmd'],
      additionalProperties: false,
    },
  },
  {
    name: 'rou_term_jobs',
    description: '后台 job：传 cmd 启动；传 id 取输出；传 kill=id 终止；不带参数列出。受 ROU_MCP_ALLOW_TERM 门控。',
    inputSchema: {
      type: 'object',
      properties: {
        cmd: { type: 'string', description: '启动命令' },
        target: { type: 'string', enum: ['device', 'host'], description: '默认 device' },
        id: { type: 'string', description: '查询某个 job' },
        kill: { type: 'string', description: '终止某个 job' },
      },
      additionalProperties: false,
    },
  },
];

export const TOOL_TO_ACTION = {
  rou_state: 'state',
  rou_ui_tree: 'ui/tree',
  rou_ui_find: 'ui/find',
  rou_tap: 'tap',
  rou_input: 'input',
  rou_scroll: 'scroll',
  rou_back: 'back',
  rou_navigate: 'navigate',
  rou_wait: 'wait',
  rou_screenshot: 'screenshot',
  rou_adb_screenshot: 'adb/screenshot',
  rou_logs: 'logs',
  rou_term_exec: 'term/exec',
  rou_term_jobs: 'term/jobs',
};

export const HTTP_ROUTES = [
  'state',
  'ui/tree',
  'ui/find',
  'tap',
  'input',
  'scroll',
  'back',
  'navigate',
  'wait',
  'screenshot',
  'term/exec',
  'term/jobs',
  'logs',
  'adb/screenshot',
];
