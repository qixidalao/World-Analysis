#!/usr/bin/env node
/* UI.withRestrictedNative 白名单回归：抽取 core.js 方法体执行。 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'core.js'), 'utf8');
const m = src.match(/withRestrictedNative\(fn\) \{([\s\S]*?)\n  \},/);
if (!m) { console.log('FAIL extract'); process.exit(1); }
const body = m[1];

const raw = {
  appInfo() { return 'info' },
  openUrl() { return 'open' },
  haptic() { return 'haptic' },
  termExecSync() { return 'term' },
  pyEval() { return 'py' },
  downloadHls() { return 'hls' },
  mcpStart() { return 'mcp' },
  installApk() { return 'apk' }
};
const window = { Native: raw };
const run = new Function('fn', 'window', body);
let seen = null;
const out = run(function () {
  seen = Object.keys(window.Native).sort();
  return 'done';
}, window);

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log('OK', name);
  else { console.log('FAIL', name, extra == null ? '' : extra); fail++; }
}
ok('returns-fn-value', out === 'done');
ok('allow-appInfo', seen.indexOf('appInfo') >= 0, seen.join(','));
ok('allow-openUrl', seen.indexOf('openUrl') >= 0);
ok('allow-haptic', seen.indexOf('haptic') >= 0);
ok('deny-term', seen.indexOf('termExecSync') < 0);
ok('deny-py', seen.indexOf('pyEval') < 0);
ok('deny-hls', seen.indexOf('downloadHls') < 0);
ok('deny-mcp', seen.indexOf('mcpStart') < 0);
ok('deny-install', seen.indexOf('installApk') < 0);
ok('restore-raw', window.Native === raw, Object.keys(window.Native).length);

console.log(fail ? 'RESTRICTED NATIVE FAIL' : 'RESTRICTED NATIVE PASS');
process.exit(fail ? 1 : 0);
