#!/usr/bin/env node
/**
 * 站点脚本防泄漏门禁（audit-site-scripts）
 * ------------------------------------------------------------
 * 私有站点脚本（rou.video / bad.news）**不允许进入 git 仓库**。
 * 判据（命中即 FAIL）：
 *   1) 被追踪文件名命中站点脚本产物：
 *      *.site.js / *.site.py / *.readable.js / *.readable.py / sites-pack.json / sites-index.json
 *   2) 被追踪文件里出现「站点脚本骨架」：
 *      - JS：`site: 'https://rou.video'`（或 bad.news）且同文件含 `parse(` 与 `render(`/`home(`
 *      - PY：`SITE = 'https://rou.video'`（或 bad.news）且同文件含 `def parse(url, html)`
 * 说明：docs/HANDOFF/README 里对域名的普通提及（不带 `site:`/`SITE =` 赋值）不会误报。
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = process.argv[2] || process.cwd();
const show = (m) => console.log(m);
let fail = 0;

let tracked = [];
try {
  tracked = execSync('git ls-files', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n').filter(Boolean);
} catch {
  show('SKIP 不是 git 仓库，跳过站点脚本门禁');
  process.exit(0);
}

/* 1) 文件名 */
const BAD_NAME = /(^|\/)(rou|bad)[^/]*\.(site|readable)\.(js|py)$|(^|\/)(sites-pack|sites-index)\.json$/i;
const badFiles = tracked.filter((f) => BAD_NAME.test(f));
if (badFiles.length) {
  fail++;
  show('FAIL  仓库里出现站点脚本产物：');
  badFiles.forEach((f) => show('       ' + f));
}

/* 2) 内容：站点域名被赋值 + 脚本骨架 */
const JS_SITE = /site\s*:\s*['"`]https?:\/\/(www\.)?(rou\.video|bad\.news)/i;
const PY_SITE = /(SITE|BASE|BASE_URL)\s*=\s*['"]https?:\/\/(www\.)?(rou\.video|bad\.news)/i;
const JS_BODY = /parse\s*\(/;
const JS_VIEW = /render\s*\(|home\s*\(/;
const PY_BODY = /def\s+parse\s*\(\s*url\s*,\s*html\s*\)\s*:/;
const TEXT_EXT = /\.(js|mjs|cjs|py)$/i;

let scanned = 0;
for (const f of tracked) {
  if (!TEXT_EXT.test(f)) continue;
  /* 门禁脚本自身包含用于检测的正则字面量，跳过 */
  if (/^scripts\/audit-/.test(f)) continue;
  let s;
  try { s = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
  scanned++;
  const isJs = /\.(js|mjs|cjs)$/i.test(f);
  const isPy = /\.py$/i.test(f);
  if (isJs && JS_SITE.test(s) && JS_BODY.test(s) && JS_VIEW.test(s)) {
    fail++;
    show(`FAIL  ${f} 疑似私有站点 JS 脚本（site 赋值私有域名 + parse + render/home）`);
  }
  if (isPy && PY_SITE.test(s) && PY_BODY.test(s)) {
    fail++;
    show(`FAIL  ${f} 疑似私有站点 PY 脚本（SITE 赋值私有域名 + def parse(url, html)）`);
  }
}

if (!fail) show(`PASS: 未发现站点脚本入库（扫描 ${scanned} 个脚本文件 / ${tracked.length} 个追踪文件）`);
process.exit(fail ? 1 : 0);
