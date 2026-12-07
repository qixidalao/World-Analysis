#!/usr/bin/env node
/* plugins.js semverOk 回归：从源码抽取 parseVer/cmpVer/semverOk。 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'plugins.js'), 'utf8');
const start = src.indexOf('function parseVer');
const end = src.indexOf('function validate');
if (start < 0 || end < 0) { console.log('FAIL extract'); process.exit(1); }
const body = src.slice(start, end);
const fn = new Function('CORE', body + '\nreturn semverOk;');
const semverOk = fn('1.10.132');

const cases = [
  ['>=1.8.0', true], ['<2.0.0', true], ['<1.10.0', false],
  ['^1.8.0', true], ['^2.0.0', false], ['~1.10.0', true],
  ['>=1.10.0 <2.0.0', true], ['1.10.x', true], ['1.8.x', false],
  ['1.10.132', true], ['1.10.131', false], ['', true],
  ['garbage', true], ['>=1.8.0 || <0.1.0', true]
];
let fail = 0;
for (const [range, want] of cases) {
  const got = semverOk(range);
  if (got === want) console.log('OK', JSON.stringify(range), got);
  else { console.log('FAIL', JSON.stringify(range), 'want', want, 'got', got); fail++; }
}
console.log(fail ? 'SEMVER RANGE FAIL' : 'SEMVER RANGE PASS');
process.exit(fail ? 1 : 0);
