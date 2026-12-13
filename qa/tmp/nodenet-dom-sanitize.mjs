/*
 * nodenet-dom-sanitize.mjs — 块5 断言 4/5：
 *   4) DOM 缺失启动自检：hello/result 带 degraded + stage=dom，状态卡可见，不抛 ReferenceError
 *   5) view.html 统一 sanitize（与 WebView UI.sanitizeHtml 同规则）+ 文档 CSP 建议
 *
 * 用法：node qa/tmp/nodenet-dom-sanitize.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { startBridge, okHtml, ROOT, APP_NODE } from './nodenet-harness.mjs';

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
}

/* ---------------- 4) DOM 缺失 ---------------- */
console.log('\n--- 4) DOM 缺失：启动自检 / degraded / stage=dom 状态卡 ---');
{
  const b = await startBridge({ withDom: false, onHttp: () => okHtml('<main></main>') });
  try {
    const h = b.state.hello;
    check('hello.degraded=true', h.degraded === true);
    check('hello.capabilities.dom=false', h.capabilities && h.capabilities.dom === false);
    check('hello.degradedReasons 指向 stage=dom',
      (h.degradedReasons || []).some((r) => r.stage === 'dom' && r.capability === 'dom'),
      JSON.stringify(h.degradedReasons).slice(0, 200));

    const st = await b.job('selftest');
    check('DOM 缺失时 selftest 仍返回结果', st.ok === true, JSON.stringify(st.error || {}).slice(0, 200));
    check('selftest 报告 degraded', st.view && st.view.degraded === true);
    const domCheck = ((st.view && st.view.checks) || []).find((c) => /linkedom/.test(c.name));
    check('selftest: linkedom 项 FAIL（不是抛异常）', domCheck && domCheck.ok === false, JSON.stringify(domCheck));
    const nhpCheck = ((st.view && st.view.checks) || []).find((c) => /node-html-parser/.test(c.name));
    check('selftest: node-html-parser 项 FAIL', nhpCheck && nhpCheck.ok === false, JSON.stringify(nhpCheck));
    check('selftest capabilities.dom=false', st.view && st.view.capabilities && st.view.capabilities.dom === false);

    const parse = await b.job('parse', {
      siteId: 'dom-missing', url: 'https://dom.example/', html: '<main></main>',
      opts: {
        entry: 'index.mjs',
        files: { 'index.mjs': `function parse(url, html) { return { type: 'x', title: 't', html: '<b>需要 DOM sanitize</b>' }; }\nexport default { parse: parse };` },
        config: {}, net: { headers: {}, timeout: 20 },
      },
    });
    check('需要 DOM 的 job 失败（ok=false）', parse.ok === false);
    check('错误 stage=dom（不是 ReferenceError）', parse.error && parse.error.stage === 'dom', parse.error && (parse.error.stage + ': ' + parse.error.message).slice(0, 200));
    check('错误信息点名 linkedom/已 degraded', /linkedom|DOM 不可用/.test((parse.error && parse.error.message) || ''), parse.error && parse.error.message);

    /* 状态卡链路（Java/前端源码；不构建 APK） */
    const nr = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/NodeRuntime.java'), 'utf8');
    const rr = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java'), 'utf8');
    const rt = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/runtime.js'), 'utf8');
    check('NodeRuntime.statusJson 把 degraded 写进状态卡 error',
      /visibleError = lastError;/.test(nr) && /DOM 缺失（degraded，stage=dom）/.test(nr));
    check('NodeRuntime hello 解析 degradedReasons', /o\.optJSONArray\("degradedReasons"\)/.test(nr));
    check('RuntimeRouter 顶层镜像 nodeDegraded/degradedReasons', /nodeDegraded/.test(rr) && /degradedReasons/.test(rr));
    check('runtime.js 状态卡显示降级原因', /nodeDegradedSuffix/.test(rt) && /degradedReasons/.test(rt));
  } finally {
    await b.close();
  }
}

/* ---------------- 5) sanitize + CSP ---------------- */
console.log('\n--- 5) view.html 统一 sanitize + CSP 建议 ---');
{
  const b = await startBridge({ withDom: true, onHttp: () => okHtml('<main></main>') });
  try {
    const evil = '<div id="s"><script>alert(1)</script>'
      + '<object data="x"></object><embed src="x">'
      + '<img src="https://ok.example/a.png" onerror="pwn()">'
      + '<a href="javascript:pwn()">bad</a>'
      + '<a href="https://ok.example/v/1">ok</a>'
      + '<video controls src="https://ok.example/v.mp4"></video>'
      + '<p style="background:url(javascript:pwn())">style</p></div>';
    const site = `
function parse(url, html) {
  return { type: 'x', title: 'sanitize', html: ${JSON.stringify(evil)} };
}
export default { name: 'sanitize', parse: parse };
`;
    const r = await b.job('parse', {
      siteId: 'sanitize', url: 'https://san.example/', html: '<main></main>',
      opts: { entry: 'index.mjs', files: { 'index.mjs': site }, config: {}, net: { headers: {}, timeout: 20 } },
    });
    check('sanitize 站点 parse ok', r.ok === true, JSON.stringify(r.error || {}).slice(0, 300));
    const html = String((r.view && r.view.html) || '');
    check('去掉 <script>', html.indexOf('<script') < 0 && !/alert\(1\)/.test(html), html.slice(0, 100));
    check('去掉 <object>/<embed>', !/<object|<embed/i.test(html));
    check('去掉 on* 事件属性', !/\son[a-z]+\s*=/i.test(html), html.match(/\son[a-z]+=/i));
    check('去掉 javascript: URL', !/javascript:/i.test(html), html.match(/javascript:[^"']*/i));
    check('去掉 style 里的脚本 url()', !/expression\s*\(|url\s*\(\s*['"]?\s*javascript/i.test(html));
    check('保留正常链接/图片/视频', /<a [^>]*href="https:\/\/ok\.example\/v\/1"/.test(html)
      && /<img [^>]*src="https:\/\/ok\.example\/a\.png"/.test(html) && /<video[^>]*controls/.test(html), html.slice(0, 200));
    check('stats.htmlSanitized=true', r.stats && r.stats.htmlSanitized === true, r.stats && r.stats.htmlSanitized);

    /* 与 WebView 侧规则 parity（静态常量/正则同源） */
    const core = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/core.js'), 'utf8');
    const san = fs.readFileSync(path.join(APP_NODE, 'sanitize.js'), 'utf8');
    const tagsOf = (src, name) => {
      const m = src.match(new RegExp('const ' + name + ' = \\{([^}]*)\\}'));
      if (!m) return null;
      return m[1].split(',').map((s) => s.split(':')[0].trim()).filter(Boolean).sort().join(',');
    };
    check('坏标签集合与 core.js 一致', tagsOf(core, 'SV_BAD_TAGS') && tagsOf(core, 'SV_BAD_TAGS') === tagsOf(san, 'BAD_TAGS'),
      tagsOf(san, 'BAD_TAGS'));
    const rx = (src, name) => {
      const m = src.match(new RegExp('const ' + name + ' = (\\/.*?\\/[a-z]*);'));
      return m ? m[1] : null;
    };
    check('URL 属性白名单与 core.js 一致', rx(core, 'SV_URL_ATTRS') === rx(san, 'URL_ATTRS'), rx(san, 'URL_ATTRS'));
    check('脚本协议黑名单与 core.js 一致', rx(core, 'SV_BAD_URL') === rx(san, 'BAD_URL'), rx(san, 'BAD_URL'));
    check('style 脚本过滤存在', /BAD_STYLE/.test(san) && /expression/.test(san));

    /* 打包/自检链路：bootstrap 必须能 require sanitize.js，文件必须在 assets */
    const boot = fs.readFileSync(path.join(APP_NODE, 'bootstrap.js'), 'utf8');
    check('assets 带 sanitize.js', fs.existsSync(path.join(APP_NODE, 'sanitize.js')));
    check('bootstrap require ./sanitize.js', /require\('\.\/sanitize\.js'\)/.test(boot));
    check('Node view.html 统一走 sanitizeViewHtml', /sanitizeViewHtml\(data\.html\)/.test(boot));

    /* CSP 文档建议 */
    const nodeDoc = fs.readFileSync(path.join(ROOT, 'docs/NODE_RUNTIME.md'), 'utf8');
    const secDoc = fs.readFileSync(path.join(ROOT, 'docs/SECURITY.md'), 'utf8');
    check('NODE_RUNTIME 写 CSP 建议', /Content-Security-Policy/.test(nodeDoc) && /script-src 'none'/.test(nodeDoc));
    check('NODE_RUNTIME 说明 sanitize 与 WebView 同规则', /sanitize\.js/.test(nodeDoc) && /UI\.sanitizeHtml/.test(nodeDoc));
    check('SECURITY 写 view.html sanitize+CSP', /4\.2/.test(secDoc) && /Content-Security-Policy|CSP/.test(secDoc) && /NODE_RUNTIME/.test(secDoc));
  } finally {
    await b.close();
  }
}

console.log('\nRESULT: ' + (fail === 0 ? 'ALL PASS' : 'FAILED') + '  pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
