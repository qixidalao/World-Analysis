/* qa/tmp/hot-assets-wiring.mjs — 接线断言：列表入口 / 页面注册 / 脚本顺序 / 只读 API / 文档。
 *
 * 这些是「删掉就静默失效」的接线点（设置页挂不上、脚本顺序错、SV.hot 暴露写接口），
 * 用静态断言锁住，避免只能靠真机点页面才发现。
 *
 * 用法：node qa/tmp/hot-assets-wiring.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

/* ---------- index.html 脚本顺序 ---------- */
const html = read('app/src/main/assets/index.html');
const iData = html.indexOf('js/data.js');
const iHot = html.indexOf('js/hot.js');
const iSettings = html.indexOf('js/pages/settings-update.js');
const iBoot = html.indexOf('js/boot.js');
check('index.html 引入 js/hot.js', iHot >= 0);
check('hot.js 在 data.js 之后加载（依赖 DB/UI）', iData >= 0 && iHot > iData);
check('index.html 引入 settings-update.js', iSettings >= 0);
check('settings-update.js 在 boot.js 之前加载', iSettings >= 0 && iBoot >= 0 && iSettings < iBoot);

/* ---------- 设置列表入口 ---------- */
const main = read('app/src/main/assets/js/pages/settings-main.js');
check('设置列表有「App 资源库更新」行', /App 资源库更新/.test(main));
check('该行跳转 settings.update', /App\.go\('settings\.update'\)/.test(main));
check('该行状态从 DB hotAssets 缓存读取', /DB\._get\('hotAssets'/.test(main));

/* ---------- 页面注册与按钮 ---------- */
const page = read('app/src/main/assets/js/pages/settings-update.js');
check('页面注册 App.pages["settings.update"]', /App\.pages\['settings\.update'\]/.test(page));
for (const label of ['检查更新', '立即更新', '重启生效', '回滚', '更新说明']) {
  check('页面有按钮「' + label + '」', page.includes("label: '" + label + "'") || page.includes('label: "' + label + '"'));
}
check('自动更新开关默认开（auto !== false）', /auto !== false/.test(page));
check('状态持久化 DB._set("hotAssets", …)', /DB\._set\(DB_KEY/.test(page));
check('页面无原生 <select>', !/<select\b/i.test(page));
check('页面无 createElement("select")', !/createElement\s*\(\s*['"]select['"]\s*\)/i.test(page));
check('页面监听原生事件 sv:hot-assets', /sv:hot-assets/.test(page));
check('页面卸载清定时器（Kernel.cleanup）', /Kernel\.cleanup/.test(page));

/* ---------- SV.hot 只读面 ---------- */
const hot = read('app/src/main/assets/js/hot.js');
const apiBlock = hot.match(/var api = \{([\s\S]*?)\n  \};/);
check('SV.hot 存在 api 对象', !!apiBlock);
const apiSrc = apiBlock ? apiBlock[1] : '';
check('SV.hot 暴露 status', /status\s*:/.test(apiSrc));
check('SV.hot 暴露 check', /check\s*:/.test(apiSrc));
for (const forbidden of ['update', 'apply', 'rollback', 'setAuto']) {
  check('SV.hot 不暴露 ' + forbidden, !new RegExp('\\b' + forbidden + '\\s*:').test(apiSrc));
}
check('SV.hot 被 Object.freeze', /Object\.freeze\(api\)/.test(hot));
check('SV.hot 不接收清单源参数（check 无参）', /check:\s*function\s*\(\s*\)/.test(hot));

/* ---------- 启动成功标记 ---------- */
const boot = read('app/src/main/assets/js/boot.js');
check('boot.js 首屏后调用 hotAssetsBootOk', /hotAssetsBootOk/.test(boot));
const iReady = boot.indexOf('Native.ready');
const iBootOk = boot.indexOf('hotAssetsBootOk');
check('bootOk 在 Native.ready 之后调用', iReady >= 0 && iBootOk > iReady);

/* ---------- 内置清单默认值 ---------- */
const builtin = JSON.parse(read('app/src/main/assets/resources.json'));
check('内置 resources.json 有 assets 版本', /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(builtin.assets || ''));
check('内置 resources.json 有 shell 闸门', !!builtin.shell && Number(builtin.shell.min) >= 0
  && Number(builtin.shell.max) >= Number(builtin.shell.min));
check('内置 resources.json files 为空对象（不覆盖 APK 资源）',
  !!builtin.files && typeof builtin.files === 'object' && Object.keys(builtin.files).length === 0);

/* ---------- 文档 ---------- */
const doc = read('docs/HOT-UPDATE.md');
for (const need of ['hmac-sha256', '白名单', '回滚', '排障', '增量', '缓存', '并发',
  'raw.githubusercontent.com', 'cdn.jsdelivr.net', 'publish-hot-assets', 'base']) {
  check('HOT-UPDATE.md 覆盖「' + need + '」', doc.includes(need));
}
check('HOT-UPDATE.md 明确不更新 java/native', /java \/ native|java、native|不更新 java/.test(doc));
check('HOT-UPDATE.md 有 asset origin + 自检章节',
  /为什么必须 asset origin/.test(doc) && /自检/.test(doc));

/* ---------- asset origin 强制 + 自检 ---------- */
const mainAct = read('app/src/main/java/com/rou/parser/MainActivity.java');
for (const needle of ['loadInitialPage', 'enableOriginForHot', 'revertOriginAfterHot',
  'beginOriginReverseMigration', 'serveHotProbe', 'serveVersionedHtml', 'versionHtml',
  'hotAssetsProbeReport', 'hot_forced_origin']) {
  check('MainActivity 含 ' + needle, mainAct.includes(needle));
}
check('file:// 拦截分支也处理探针/版本化',
  /"file"\.equalsIgnoreCase\(scheme0\)[\s\S]{0,900}__hot_probe\.js/.test(mainAct)
  && /"file"\.equalsIgnoreCase\(scheme0\)[\s\S]{0,900}serveVersionedHtml/.test(mainAct));
const jsBridge = read('app/src/main/java/com/rou/parser/JsBridge.java');
check('JsBridge 暴露 hotAssetsProbeReport', jsBridge.includes('hotAssetsProbeReport'));
check('hot.js 定义 __hotProbeInit', hot.includes('__hotProbeInit'));
check('hot.js 回报 hotAssetsProbeReport', hot.includes('Native.hotAssetsProbeReport'));
check('hot.js 区分 origin_file', hot.includes('origin_file'));
check('mig-write.html 存在且有 SvMigWrite',
  fs.existsSync(path.join(root, 'app/src/main/assets/mig-write.html'))
  && read('app/src/main/assets/mig-write.html').includes('SvMigWrite'));
check('设置页显示「生效自检」', page.includes('生效自检'));
check('设置页显示「热资源未生效（origin=」', page.includes('热资源未生效（origin='));

/* ---------- GitHub 通道 ---------- */
const hotJava = read('app/src/main/java/com/rou/parser/update/HotAssets.java');
check('默认清单 = GitHub raw hot-assets 分支',
  hotJava.includes('raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/resources.json'));
check('镜像清单 = jsDelivr',
  hotJava.includes('cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/resources.json'));
check('HotAssets 支持清单 base', /String base/.test(hotJava) && /fileBaseFor/.test(hotJava));
check('HotAssets 有镜像回退（两个 URL 都进错误）',
  /MIRROR_MANIFEST_URL/.test(hotJava) && /主源/.test(hotJava) && /镜像/.test(hotJava));
check('发布脚本存在', fs.existsSync(path.join(root, 'scripts/publish-hot-assets.mjs')));
const pub = read('scripts/publish-hot-assets.mjs');
for (const needle of ['--dry-run', '--push', '--include', '--version', 'worktree', 'resources.json']) {
  check('发布脚本支持 ' + needle, pub.includes(needle));
}

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
