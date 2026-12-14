/* qa/tmp/hot-assets-e2e.mjs — App 资源库热更新端到端断言（本地清单服务器 + Node 参考客户端）。
 *
 * 覆盖 Lead 追加的硬性要求：
 *   1) 增量比对（只下变化文件）+ 单文件失败只重试该文件；
 *   2) 临时目录 → 逐文件 sha256 → 全量校验 → rename；失败整批丢弃且不残留 .tmp；
 *   3) 断电/杀进程残留 .tmp 在启动时清理；
 *   4) 磁盘满 / 签名错 / shell 闸门 / 清单 404 各有 code + 文案；
 *   5) active 指针原子写、启动成功标记、连续 3 次失败自动回滚并保留原因；
 *   6) 切换/回滚后缓存失效（clearCache 计数 + cacheTag 变化）；
 *   7) 同一时刻只有一个任务，重复点击复用（started=false）。
 *
 * 用法：node qa/tmp/hot-assets-e2e.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHotServer } from './hot-assets-server.mjs';
import { HotAssetsClient } from './hot-assets-client.mjs';
import {
  decideLoad, afterEnable, afterRevert, evaluateProbe, shouldAutoFix, ORIGIN
} from './hot-assets-origin.mjs';
import { parseManifest, sign, sha256Hex, versionHtml } from '../../scripts/hot-assets-lib.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const work = path.join(root, 'qa', 'tmp', '.hot-e2e-' + process.pid);
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
const sha = (s) => sha256Hex(Buffer.from(String(s)));

const server = await createHotServer();
const BUILTIN = {
  version: '2026.12.14',
  'js/core.js': '/* builtin core */',
  'css/a.css': '/* builtin css */'
};

let seq = 0;
function newClient(opts) {
  opts = opts || {};
  const hotDir = opts.hotDir || path.join(work, 'hot-' + (++seq));
  const cleared = [];
  const client = new HotAssetsClient({
    hotDir,
    manifestUrl: opts.manifestUrl || (server.url + '/resources.json'),
    mirrorUrl: opts.mirrorUrl || '',
    builtin: BUILTIN,
    shell: 163,
    clearCache: (why, tag) => cleared.push({ why, tag }),
    diskBytesLeft: opts.diskBytesLeft,
    retries: 3
  });
  client.cleared = cleared;
  client.hotDir = hotDir;
  return client;
}
function manifest(assets, extra) {
  return {
    assets,
    shell: { min: 163, max: 999 },
    notes: 'e2e ' + assets,
    files: {},
    ...(extra || {})
  };
}
function fileList(...rels) {
  const out = {};
  for (const rel of rels) out[rel] = null;
  return out;
}
function setRemote(files, assets, extra) {
  server.reset();
  for (const rel of Object.keys(files)) server.setFile(rel, files[rel]);
  const m = manifest(assets, extra);
  m.files = fileList(...Object.keys(files));
  server.setManifest(m);
  return m;
}

try {
  /* ================= 1) 清单 404：明确状态 ================= */
  {
    const c = newClient();
    server.reset();
    server.setManifestStatus(404);
    const r = await c.check();
    check('清单 404 → ok=false + code=manifest_404', !r.ok && r.code === 'manifest_404', r.code + ' / ' + r.error);
    check('清单 404 文案包含 HTTP 404', /HTTP 404/.test(r.error));
    check('清单 404 不下载任何文件', server.requestPaths().every((p) => p === '/resources.json'));
    check('失败写入 lastErrorCode', c.status().lastErrorCode === 'manifest_404');
  }

  /* ================= 2) 正常更新：下载→校验→pending→重启切换 ================= */
  const c2 = newClient();
  let m1 = setRemote({ 'js/core.js': 'hot core v1', 'css/a.css': 'hot css v1' }, '2026.12.14.1');
  {
    const ck = await c2.check();
    check('新清单 → hasUpdate=true', ck.ok && ck.hasUpdate === true);
    const upd = await c2.update();
    check('下载成功 → ok + downloaded=2', upd.ok && upd.downloaded === 2, JSON.stringify(upd));
    check('下载后已标记待生效（pending）', upd.applied === true && c2._pendingVersion() === '2026.12.14.1');
    check('重启前 active 仍为空（不提前换资源）', c2._read('active') === '');
    check('重启前拦截不到热文件', c2.openOverride('js/core.js') === null);
    check('临时目录已 rename（无 .tmp 残留）', !fs.existsSync(path.join(c2.hotDir, '2026.12.14.1.tmp')));
    check('目录内文件已落地', fs.existsSync(path.join(c2.hotDir, '2026.12.14.1', 'js/core.js')));
    check('下载进度收口为 100%（done=total=2）',
      upd.status.download.percent === 100 && upd.status.download.done === 2
      && upd.status.download.total === 2 && upd.status.download.active === false,
      JSON.stringify(upd.status.download));
    /* 模拟杀进程后重启：同一 hotDir 新实例 → onAppStart 切 active */
    const c2b = newClient({ hotDir: c2.hotDir });
    c2b.onAppStart();
    check('重启后 active 切到新版本', c2b._read('active') === '2026.12.14.1');
    check('重启后能拦截到热文件', String(c2b.openOverride('js/core.js')) === 'hot core v1');
    check('切换后清 WebView 缓存（cacheTag 变化触发一次）', c2b.cleared.length === 1, JSON.stringify(c2b.cleared));
    check('cacheTag 与 active 对账', c2b.status().cacheTag === 'hot-2026.12.14.1', c2b.status().cacheTag);
    check('prev 记录内置（空串）', c2b._read('prev') === '');
    c2.bootOk();
    /* 把继续用到的客户端指向这个已切换的目录 */
    c2.hotDir = c2.hotDir;
  }
  const c2r = newClient({ hotDir: c2.hotDir });
  c2r.onAppStart();
  c2r.bootOk();

  /* ================= 3) 增量：只下变化文件 ================= */
  {
    server.reset();
    server.setFile('css/a.css', 'hot css v1');                 /* 未变化 */
    server.setFile('js/core.js', 'hot core v2');               /* 变化 */
    const m = manifest('2026.12.14.2');
    m.files = fileList('js/core.js', 'css/a.css');
    server.setManifest(m);
    const upd = await c2r.update();
    check('增量更新成功', upd.ok === true, JSON.stringify(upd));
    check('只下载了变化的 1 个文件', upd.downloaded === 1 && upd.reused === 1,
      'downloaded=' + upd.downloaded + ' reused=' + upd.reused);
    check('未变化文件 0 次网络请求', server.requestCount('css/a.css') === 0,
      'css 请求=' + server.requestCount('css/a.css'));
    check('变化文件恰好 1 次网络请求', server.requestCount('js/core.js') === 1);
  }
  const c3 = newClient({ hotDir: c2.hotDir });
  c3.onAppStart();
  c3.bootOk();
  check('增量版本重启后 active=2026.12.14.2', c3._read('active') === '2026.12.14.2');
  check('重启后清缓存一次', c3.cleared.length === 1);
  check('v2 内容生效', String(c3.openOverride('js/core.js')) === 'hot core v2');
  check('未变化文件仍从旧热目录复用', String(c3.openOverride('css/a.css')) === 'hot css v1');

  /* ================= 4) 单文件失败只重试该文件 ================= */
  {
    setRemote({ 'js/core.js': 'retry core v3', 'css/a.css': 'retry css v3' }, '2026.12.14.3');
    server.failFile('css/a.css', { times: 2, status: 500 });
    const upd = await c3.update();
    check('单文件两次 500 后第三次成功 → 整批成功', upd.ok === true, JSON.stringify(upd));
    check('失败文件恰好请求 3 次（只重试该文件）', server.requestCount('css/a.css') === 3,
      'css=' + server.requestCount('css/a.css'));
    check('另一文件只请求 1 次（不整批重来）', server.requestCount('js/core.js') === 1,
      'js=' + server.requestCount('js/core.js'));
  }
  const c4 = newClient({ hotDir: c2.hotDir });
  c4.onAppStart();
  c4.bootOk();

  /* ================= 5) 半包/哈希不符：整批丢弃，不残留临时目录 ================= */
  {
    server.reset();
    server.setFile('js/core.js', 'bad sign core');
    server.setFile('css/a.css', 'bad sign css');
    const m = manifest('2026.12.14.4');
    m.files = fileList('js/core.js', 'css/a.css');
    server.setManifest(m);                       /* 按当前内容签名 */
    server.setFile('js/core.js', 'tampered after signing');   /* 签名后替换内容 */
    const before = c4._read('active');
    const upd = await c4.update();
    check('文件哈希不符 → 整批失败', upd.ok === false && upd.code === 'hash_mismatch', upd.code + ' / ' + upd.error);
    check('失败后临时目录已清理', !fs.existsSync(path.join(c4.hotDir, '2026.12.14.4.tmp')));
    check('失败后 active 不变', c4._read('active') === before);
    check('失败后旧版本仍可加载', String(c4.openOverride('js/core.js')) === 'retry core v3');
  }

  /* ================= 6) 签名错：清单不落盘、不下载 ================= */
  {
    server.reset();
    server.setFile('js/core.js', 'sig core');
    const m = manifest('2026.12.14.5');
    m.files = fileList('js/core.js');
    const good = parseManifest({ ...m, files: { 'js/core.js': 'sha256:' + sha('sig core') }, sig: sign({ ...m, files: { 'js/core.js': 'sha256:' + sha('sig core') } }) });
    const tampered = { assets: '2026.12.14.5', shell: { min: 163, max: 999 }, notes: 'tampered',
      files: { 'js/core.js': 'sha256:' + sha('sig core') }, sig: 'hmac-sha256:' + '0'.repeat(64) };
    server.setRawManifest(tampered);
    const ck = await c4.check();
    check('签名不符 → code=bad_sig', ck.ok === false && ck.code === 'bad_sig', ck.code);
    check('签名不符时 0 次文件请求', server.requestPaths().every((p) => p === '/resources.json'),
      JSON.stringify(server.requestPaths()));
    check('签名不符不覆盖已保存的 latest 清单', parseManifest(c4._readLarge('latest.json')).assets === '2026.12.14.3'
      || parseManifest(c4._readLarge('latest.json')).assets === '2026.12.14.4');
  }

  /* ================= 7) shell 版本闸门 ================= */
  {
    server.reset();
    server.setFile('js/core.js', 'gate core');
    const m = manifest('2026.12.14.6', { shell: { min: 170, max: 999 } });
    m.files = fileList('js/core.js');
    server.setManifest(m);
    const ck = await c4.check();
    check('shell 闸门不兼容 → code=shell_mismatch', ck.ok === false && ck.code === 'shell_mismatch', ck.code);
    check('闸门失败时 0 次文件请求', server.requestPaths().every((p) => p === '/resources.json'));
  }

  /* ================= 8) 磁盘满：明确 code，清理临时目录 ================= */
  {
    setRemote({ 'js/core.js': 'disk full core', 'css/a.css': 'disk full css' }, '2026.12.14.7');
    const small = newClient({ hotDir: path.join(work, 'hot-disk'), diskBytesLeft: 80 });
    server.reset();
    await small.check();
    const upd = await small.update();
    check('磁盘不足 → code=disk_full', upd.ok === false && upd.code === 'disk_full', upd.code + ' / ' + upd.error);
    check('磁盘不足文案包含「存储空间」', /存储空间/.test(upd.error || ''));
    check('磁盘不足不残留临时目录', !fs.existsSync(path.join(small.hotDir, '2026.12.14.7.tmp')));
    check('磁盘不足 active 保持内置', small._read('active') === '');
    check('磁盘不足不覆盖 latest 状态（lastErrorCode 落盘）', small.status().lastErrorCode === 'disk_full');
    const ok = newClient({ hotDir: path.join(work, 'hot-disk2') });
    const upd2 = await ok.update();
    check('同清单重试（新目录）→ 成功', upd2.ok === true && upd2.downloaded === 2, JSON.stringify(upd2));
  }

  /* ================= 9) 启动守卫：3 次未确认 → 自动回滚并保留原因 ================= */
  {
    const cb = newClient({ hotDir: path.join(work, 'hot-rollback') });
    setRemote({ 'js/core.js': 'rb v1', 'css/a.css': 'rb css' }, '2026.12.14.10');
    await cb.update();
    cb.onAppStart();            /* 切换 v10，未 bootOk：fails=1 */
    check('第 1 次启动未确认：active=v10、fails=1', cb._read('active') === '2026.12.14.10'
      && (cb._readJson('boot.json') || {}).fails === 1);
    cb.bootOk();                /* 正常启动一次 */
    setRemote({ 'js/core.js': 'rb v11', 'css/a.css': 'rb css' }, '2026.12.14.11');
    await cb.update();
    cb.onAppStart();            /* 切 v11，prev=v10，fails=1 */
    check('升级后 prev=v10', cb._read('prev') === '2026.12.14.10');
    cb.onAppStart();            /* fails=2 */
    const clearedBefore = cb.cleared.length;
    cb.onAppStart();            /* 第 3 次仍未确认 → 自动回滚 */
    check('第 3 次启动未确认 → 自动回滚到 v10', cb._read('active') === '2026.12.14.10', cb._read('active'));
    check('回滚后清缓存（cacheTag 变化）', cb.cleared.length > clearedBefore);
    const st = cb.status();
    check('回滚原因写入状态（UI 可读）', /连续 3 次启动未完成/.test(st.lastRollbackReason || ''), st.lastRollbackReason);
    check('回滚 from/to 正确', st.lastRollbackFrom === '2026.12.14.11' && st.lastRollbackTo === '2026.12.14.10');
    check('回滚一次性提示写入 notice', /已自动回滚/.test(st.notice || ''), st.notice);
    check('回滚后内容回到 v10', String(cb.openOverride('js/core.js')) === 'rb v1');
    /* 手动回滚：v10 的 prev 是内置（空）→ 回到内置 */
    const rb = cb.rollback('手动回滚');
    check('手动回滚无上一版 → 回内置', rb.ok && rb.to === '2026.12.14' && cb._read('active') === '');
    check('回内置后拦截不到热文件', cb.openOverride('js/core.js') === null);
    check('回内置后 cacheTag 回到内置', cb.status().cacheTag === 'hot-2026.12.14');
  }

  /* ================= 10) 残留 .tmp 启动清理 + 指针原子写 ================= */
  {
    const ct = newClient({ hotDir: path.join(work, 'hot-tmp') });
    fs.mkdirSync(path.join(ct.hotDir, '9.9.9.tmp'), { recursive: true });
    fs.writeFileSync(path.join(ct.hotDir, '9.9.9.tmp', 'junk.js'), 'junk');
    fs.writeFileSync(path.join(ct.hotDir, 'active.tmp.123'), 'half');
    ct.onAppStart();
    check('启动清理残留 .tmp 目录', !fs.existsSync(path.join(ct.hotDir, '9.9.9.tmp')));
    check('启动清理残留 .tmp 文件', !fs.existsSync(path.join(ct.hotDir, 'active.tmp.123')));
    /* 正常切换后 active 内容精确、无 .tmp 兄弟文件 */
    setRemote({ 'js/core.js': 'atomic core', 'css/a.css': 'atomic css' }, '2026.12.14.12');
    await ct.update();
    ct.onAppStart();
    check('active 指针内容精确（原子写）', ct._read('active') === '2026.12.14.12');
    const leftovers = fs.readdirSync(ct.hotDir).filter((n) => n.includes('.tmp'));
    check('切换后无 .tmp 残留', leftovers.length === 0, JSON.stringify(leftovers));
  }

  /* ================= 11) 并发保护：重复点击复用进行中任务 ================= */
  {
    const cc = newClient({ hotDir: path.join(work, 'hot-concurrent') });
    setRemote({ 'js/core.js': 'slow core', 'css/a.css': 'slow css' }, '2026.12.14.13');
    server.setDelay('js/core.js', 250);
    server.reset();
    const p = cc.update();
    await new Promise((r) => setTimeout(r, 40));
    const second = await cc.check();
    check('进行中再次检查 → started=false（复用）', second.ok === true && second.started === false,
      JSON.stringify(second).slice(0, 120));
    check('复用结果带 busy 状态', second.busy === 'update', second.busy);
    const upd = await p;
    check('进行中的更新正常完成', upd.ok === true, JSON.stringify(upd));
    check('并发期间没有重复下载文件', server.requestCount('js/core.js') === 1,
      'js=' + server.requestCount('js/core.js'));
  }

  /* ================= 12) 自动更新开关默认开 ================= */
  {
    const cd = newClient({ hotDir: path.join(work, 'hot-auto') });
    check('自动更新默认开启', cd.status().auto === true);
  }

  /* ================= 13) 热资源必须 asset origin + 自检 ================= */
  {
    const co = newClient({ hotDir: path.join(work, 'hot-origin') });
    setRemote({ 'js/core.js': 'origin core', 'css/a.css': 'origin css' }, '2026.12.14.20');
    await co.update();
    co.onAppStart();
    co.bootOk();
    const hot = co._read('active');
    check('origin 场景：热版本已 active', hot === '2026.12.14.20', hot);

    /* 启动决策：有热版本 + origin off → 迁移开 origin（不能提示用户自己切） */
    let st = { hot, origin: false, forced: false, migrates: 0 };
    check('有热版本 + origin 关 → 启动决策 enable', decideLoad(st) === 'enable');
    st = afterEnable(st, true);
    check('enable 后 origin=true（并记录是热更新强开）', st.origin === true && st.forced === true);
    check('enable 走了一次数据迁移', st.migrates === 1);

    /* 自检：asset origin + 探针命中 = 生效 */
    const okProbe = evaluateProbe({
      active: hot, origin: ORIGIN, requiredOrigin: ORIGIN,
      expectedTag: 'hot-' + hot, assetLoaded: true, assetActive: hot, assetTag: 'hot-' + hot
    });
    check('asset origin + 探针命中 → applied=true', okProbe.applied === true, okProbe.reason);

    /* 自检：仍停在 file:// → 必须报未生效，不能静默通过 */
    const fileProbe = evaluateProbe({
      active: hot, origin: 'file://', requiredOrigin: ORIGIN, expectedTag: 'hot-' + hot,
      assetLoaded: false
    });
    check('file:// 场景 → applied=false reason=origin_file',
      fileProbe.applied === false && fileProbe.reason === 'origin_file', JSON.stringify(fileProbe));
    check('未生效时允许自动修复一次',
      shouldAutoFix({ active: hot, applied: false, origin: false, lastFixAt: 0, now: 1000000 }) === true);
    check('10 分钟内不重复自动修复（防 reload 循环）',
      shouldAutoFix({ active: hot, applied: false, origin: false, lastFixAt: 1000000, now: 1000000 + 60000 }) === false);
    check('origin 已开但探针没命中 → 不盲目再开 origin',
      shouldAutoFix({ active: hot, applied: false, origin: true, lastFixAt: 0, now: 1000000 }) === false);
    /* 模拟 enable 失败：下次启动仍应重试 enable */
    const failSt = afterEnable({ hot, origin: false, forced: true }, false);
    check('enable 失败：origin 保持关 + 记录错误', failSt.origin === false
      && failSt.originError === 'origin_enable_failed');
    check('enable 失败后下次启动仍决策 enable', decideLoad({ hot, origin: failSt.origin, forced: false }) === 'enable');

    /* 缓存/版本化：切版本后 HTML 里的引用必须带新 ?v=，避免 Chromium 命中旧 JS */
    const html = '<script src="js/core.js"></script><link href="css/a.css">';
    check('版本化 URL 使用 hot-<版本>', versionHtml(html, 'hot-' + hot).includes('js/core.js?v=hot-' + hot)
      && versionHtml(html, 'hot-2026.12.14.21').includes('?v=hot-2026.12.14.21'));

    /* 回滚到内置：反向迁移 + 关闭 origin（不残留强开状态） */
    co.rollback('e2e 回滚');
    check('回滚后 active 为空（用内置）', co._read('active') === '');
    const rev = decideLoad({ hot: co._read('active'), origin: true, forced: true });
    check('无热版本 + origin 是强开的 → 启动决策 revert', rev === 'revert');
    const revSt = afterRevert({ hot: '', origin: true, forced: true, reverseMigrates: 0 }, true);
    check('revert 后 origin=false、forced=false', revSt.origin === false && revSt.forced === false);
    check('revert 走了一次反向迁移（数据不留在 origin）', revSt.reverseMigrates === 1);
    check('回内置后拦截不到热文件', co.openOverride('js/core.js') === null);
    check('无热版本自检视为 applied（no_hot）',
      evaluateProbe({ active: '', origin: 'file://' }).applied === true);

    /* 用户自己开过 origin（不是热更新强开）→ 回滚后不能擅自关掉 */
    check('origin 非热更新强开时不 revert', decideLoad({ hot: '', origin: true, forced: false }) === 'origin-normal');
  }

  /* ================= 14) GitHub 主源 + jsDelivr 镜像 + base ================= */
  {
    const primary = server.url + '/resources.json';
    const mirror = server.url + '/mirror/resources.json';
    server.reset();
    server.setFile('js/core.js', 'gh core');
    server.setFile('css/a.css', 'gh css');
    const m = manifest('2026.12.14.30', { base: server.url + '/' });
    m.files = fileList('js/core.js', 'css/a.css');
    server.setManifest(m);
    server.failManifest('/resources.json', 500);
    server.reset();
    const cm = newClient({
      hotDir: path.join(work, 'hot-gh'), manifestUrl: primary, mirrorUrl: mirror
    });
    const ck = await cm.check();
    check('主源 500 → 回退镜像成功', ck.ok === true && ck.hasUpdate === true, JSON.stringify(ck));
    check('镜像被访问（主源失败才回退）', server.requestCount('mirror/resources.json') === 1,
      'mirror=' + server.requestCount('mirror/resources.json'));
    check('清单来源记录为镜像', String(cm.status().manifestSource).indexOf('/mirror/resources.json') > 0,
      cm.status().manifestSource);
    const upd = await cm.update();
    check('镜像清单 + 绝对 base → 下载成功', upd.ok === true, JSON.stringify(upd));
    check('base 目录的文件被访问', server.requestPaths().includes('/js/core.js'));

    /* 主源成功时不碰镜像 */
    server.reset();
    server.clearManifestFail();
    const cm2 = newClient({
      hotDir: path.join(work, 'hot-gh2'), manifestUrl: primary, mirrorUrl: mirror
    });
    const ck2 = await cm2.check();
    check('主源成功 → 不走镜像', ck2.ok === true && server.requestCount('mirror/resources.json') === 0);
    check('主源成功时 manifestSource=主源', cm2.status().manifestSource === primary);

    /* 两个都失败：按 manifest_http 报错，并同时记录两个 URL */
    server.setManifestStatus(404);
    const cm3 = newClient({
      hotDir: path.join(work, 'hot-gh3'), manifestUrl: primary, mirrorUrl: mirror
    });
    const ck3 = await cm3.check();
    check('主源+镜像都失败 → code=manifest_http', ck3.ok === false && ck3.code === 'manifest_http',
      ck3.code);
    check('失败信息同时包含主源与镜像 URL',
      String(ck3.error).includes('/resources.json')
      && String(ck3.error).includes('/mirror/resources.json'), ck3.error);
    server.setManifestStatus(200);

    /* 清单可选 base（相对路径）：文件从清单目录下的 files/ 取 */
    server.reset();
    server.setFile('files/js/rel.js', 'relative base content');
    const relManifest = {
      assets: '2026.12.14.31', shell: { min: 163, max: 999 },
      notes: 'relative base', base: 'files/',
      files: { 'js/rel.js': 'sha256:' + sha('relative base content') }
    };
    relManifest.sig = sign(relManifest);
    server.setRawManifest(relManifest);
    const cm4 = newClient({ hotDir: path.join(work, 'hot-rel'), manifestUrl: primary });
    const ck4 = await cm4.check();
    const upd4 = ck4.ok ? await cm4.update() : { ok: false, error: 'check failed' };
    check('相对 base 从 manifest/filebase 下载成功', upd4.ok === true, JSON.stringify(upd4));
    check('相对 base 命中 /files/ 路径', server.requestPaths().includes('/files/js/rel.js'),
      JSON.stringify(server.requestPaths().filter((p) => p.endsWith('.js'))));
  }
} catch (e) {
  check('e2e 未抛异常', false, String(e && e.stack || e));
} finally {
  await server.close();
  fs.rmSync(work, { recursive: true, force: true });
}

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
