#!/usr/bin/env node
/* Log.redact 回归：直接抽取 core.js 中的 redact 方法体执行。 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'core.js'), 'utf8');
const m = src.match(/redact\(msg\) \{([\s\S]*?)\n  \},/);
if (!m) { console.log('FAIL extract'); process.exit(1); }
const redact = new Function('msg', m[1]);

const cases = [
  ['url-token', 'GET https://a.test/x?token=abc123&page=2', 'token=***&page=2'],
  ['url-key', 'https://a.test/?api_key=SECRET', 'api_key=***'],
  ['auth', 'Authorization: Bearer abc.def.ghi', 'Authorization: Bearer ***'],
  ['cookie', 'Cookie: sid=123; theme=dark', 'Cookie: ***'],
  ['plain', '打开 https://a.test/page?id=7', 'id=7']
];
let fail = 0;
for (const [name, input, want] of cases) {
  const got = redact(input);
  const ok = got.indexOf(want) >= 0 && !/abc123|SECRET|abc\.def|sid=123/.test(got);
  console.log(ok ? 'OK' : 'FAIL', name, '=>', got);
  if (!ok) fail++;
}
console.log(fail ? 'LOG REDACT FAIL' : 'LOG REDACT PASS');
process.exit(fail ? 1 : 0);
