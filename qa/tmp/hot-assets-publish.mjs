/* qa/tmp/hot-assets-publish.mjs — 发布脚本 publish-hot-assets.mjs 的端到端断言。
 *
 * 覆盖：
 *   · 按白名单挑选 js/css，index.html / java 不进热包；
 *   · 生成签名清单（客户端 verify 通过）、文件内容正确；
 *   · 同内容复跑不产生新 commit（幂等）；
 *   · 内容变化才产生新 commit；
 *   · --dry-run 不创建分支、不写仓库；
 *   · --push 推到 remote，且可从 remote 分支继续发布（worktree from origin）；
 *   · 非法 --include 被拒绝。
 *
 * 用法：node qa/tmp/hot-assets-publish.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseManifest, verify, sha256Hex } from '../../scripts/hot-assets-lib.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const script = path.join(root, 'scripts', 'publish-hot-assets.mjs');
const tmp = path.join(root, 'qa', 'tmp', '.publish-e2e-' + process.pid);
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
function git(args, cwd, opts) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...(opts || {}) });
  return { code: r.status, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() };
}
function mustGit(args, cwd, opts) {
  const r = git(args, cwd, opts);
  if (r.code !== 0) throw new Error('git ' + args.join(' ') + ': ' + (r.err || r.out));
  return r.out;
}
function run(repo, extra, cwd) {
  const r = spawnSync(process.execPath, [script, '--repo', repo, '--assets', 'assets', ...extra], {
    cwd: cwd || repo, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
  });
  return { code: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}
function initRepo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, 'assets', 'js'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'css'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'js', 'a.js'), 'console.log("a")\n');
  fs.writeFileSync(path.join(dir, 'assets', 'css', 'b.css'), '.b{color:red}\n');
  fs.writeFileSync(path.join(dir, 'assets', 'index.html'), '<html></html>\n');
  fs.mkdirSync(path.join(dir, 'assets', 'java'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'java', 'Evil.java'), 'class Evil{}\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# test\n');
  mustGit(['init', '-q'], dir);
  mustGit(['config', 'user.name', 't'], dir);
  mustGit(['config', 'user.email', 't@t'], dir);
  mustGit(['add', '-A'], dir);
  mustGit(['commit', '-qm', 'init'], dir);
  return dir;
}
function readBranchFile(repo, branch, rel) {
  const r = git(['show', branch + ':' + rel], repo);
  return r.code === 0 ? r.out : null;
}

try {
  /* ---------- 1) 首次发布 ---------- */
  const repo = initRepo('repo');
  const r1 = run(repo, ['--version', '2026.12.16']);
  check('首次发布 exit 0', r1.code === 0, r1.out.slice(-300));
  const branchList = mustGit(['branch', '--list', 'hot-assets'], repo);
  check('创建 hot-assets 分支', branchList.includes('hot-assets'));
  const manifestRaw = readBranchFile(repo, 'hot-assets', 'resources.json');
  let manifest = null;
  try { manifest = parseManifest(manifestRaw); } catch (e) { }
  check('分支上的 resources.json 是合法清单', !!manifest, String(manifestRaw).slice(0, 80));
  check('清单版本正确', !!manifest && manifest.assets === '2026.12.16');
  check('清单签名可验证', !!manifest && verify(manifest) === true);
  check('白名单：只含 js/css',
    !!manifest && Object.keys(manifest.files).sort().join(',') === 'css/b.css,js/a.js',
    manifest && Object.keys(manifest.files).join(','));
  check('index.html 不进热包', !!manifest && !manifest.files['index.html']);
  check('java/ 不进热包', !!manifest && !Object.keys(manifest.files).some((k) => k.startsWith('java/')));
  const jsBody = readBranchFile(repo, 'hot-assets', 'js/a.js');
  check('分支上的文件内容正确', jsBody === 'console.log("a")', JSON.stringify(jsBody));
  check('清单哈希与文件内容一致',
    !!manifest && manifest.files['js/a.js'] === sha256Hex('console.log("a")\n'),
    manifest && manifest.files['js/a.js']);
  const mainLog = mustGit(['log', '--oneline', 'master'], repo).split('\n').filter(Boolean);
  check('main/master 分支未被污染', mainLog.length === 1 && mainLog[0].includes('init'), mainLog.join(' | '));
  const c1 = mustGit(['rev-parse', 'hot-assets'], repo);

  /* ---------- 2) 同内容复跑：幂等 ---------- */
  const r2 = run(repo, ['--version', '2026.12.16']);
  check('复跑 exit 0 且提示无变化', r2.code === 0 && r2.out.includes('内容无变化'), r2.out.slice(-200));
  const c2 = mustGit(['rev-parse', 'hot-assets'], repo);
  check('幂等：同内容不产生新 commit', c1 === c2, c1 + ' / ' + c2);

  /* ---------- 3) 内容变化 → 新 commit ---------- */
  fs.writeFileSync(path.join(repo, 'assets', 'js', 'a.js'), 'console.log("a2")\n');
  const r3 = run(repo, ['--version', '2026.12.16']);
  check('内容变化 → 产生新 commit', r3.code === 0 && r3.out.includes('已提交'), r3.out.slice(-200));
  const c3 = mustGit(['rev-parse', 'hot-assets'], repo);
  check('新 commit 与旧不同', c1 !== c3);

  /* ---------- 4) dry-run：不动 git ---------- */
  const dryRepo = initRepo('repo-dry');
  const r4 = run(dryRepo, ['--version', '2026.12.17', '--dry-run']);
  check('dry-run exit 0', r4.code === 0, r4.out.slice(-300));
  check('dry-run 打印文件与大小', /DRY-RUN/.test(r4.out) && /js\/a\.js/.test(r4.out) && /css\/b\.css/.test(r4.out));
  check('dry-run 打印清单目标', /resources.json -> 分支 hot-assets/.test(r4.out));
  check('dry-run 不创建 hot-assets 分支',
    !mustGit(['branch', '--list', 'hot-assets'], dryRepo).includes('hot-assets'));
  check('dry-run 不改仓库状态', git(['status', '--porcelain'], dryRepo).out === '');

  /* ---------- 5) --push 到 remote ---------- */
  const bare = path.join(tmp, 'remote.git');
  mustGit(['init', '-q', '--bare', bare], tmp);
  mustGit(['remote', 'add', 'origin', bare], repo);
  /* bare 的 HEAD 需要 master 存在，否则后面 clone 拿不到默认分支。 */
  mustGit(['push', '-q', 'origin', 'master'], repo);
  const r5 = run(repo, ['--version', '2026.12.18', '--push']);
  check('--push exit 0', r5.code === 0, r5.out.slice(-300));
  check('remote 上有 hot-assets 分支', mustGit(['branch', '--list', 'hot-assets'], bare).includes('hot-assets'));
  const remoteManifest = (() => {
    const r = git(['show', 'hot-assets:resources.json'], bare);
    try { return parseManifest(r.out); } catch (e) { return null; }
  })();
  check('remote 清单可验签', !!remoteManifest && verify(remoteManifest) === true);

  /* ---------- 6) 从 remote 分支继续发布 ---------- */
  const clone = path.join(tmp, 'clone');
  mustGit(['clone', '-q', bare, clone], tmp);
  mustGit(['config', 'user.name', 't'], clone);
  mustGit(['config', 'user.email', 't@t'], clone);
  fs.mkdirSync(path.join(clone, 'assets', 'js'), { recursive: true });
  fs.mkdirSync(path.join(clone, 'assets', 'css'), { recursive: true });
  fs.writeFileSync(path.join(clone, 'assets', 'js', 'a.js'), 'console.log("from-clone")\n');
  fs.writeFileSync(path.join(clone, 'assets', 'css', 'b.css'), '.b{color:red}\n');
  const r6 = run(clone, ['--version', '2026.12.19']);
  check('clone 里从 origin/hot-assets 继续发布 exit 0', r6.code === 0, r6.out.slice(-300));
  check('clone 的清单版本更新', (() => {
    try { return parseManifest(readBranchFile(clone, 'hot-assets', 'resources.json')).assets === '2026.12.19'; }
    catch (e) { return false; }
  })());

  /* ---------- 7) 非法 include 被拒绝 ---------- */
  const r7 = run(repo, ['--version', '2026.12.20', '--include', 'java/']);
  check('非法 --include 被拒绝（退出非 0）', r7.code !== 0, r7.out.slice(-160));

  /* ---------- 8) 缺 version 被拒绝 ---------- */
  const r8 = run(repo, ['--dry-run']);
  check('缺 --version 被拒绝', r8.code !== 0, r8.out.slice(-160));
} catch (e) {
  check('publish 未抛异常', false, String(e && e.stack || e));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const bad = results.filter((r) => !r.ok);
console.log('\n' + (results.length - bad.length) + '/' + results.length + ' PASS');
if (bad.length) {
  console.error('FAILED: ' + bad.map((r) => r.name).join('; '));
  process.exit(1);
}
