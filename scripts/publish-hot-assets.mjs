#!/usr/bin/env node
/* publish-hot-assets.mjs — 从 assets 生成签名热包清单，发布到 GitHub 的 hot-assets 分支。
 *
 * 用法：
 *   node scripts/publish-hot-assets.mjs --version 2026.12.16 --dry-run
 *   node scripts/publish-hot-assets.mjs --version 2026.12.16 --push
 *   node scripts/publish-hot-assets.mjs --assets app/src/main/assets --include js/,css/ \
 *        --version 2026.12.16 --base https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/ --push
 *
 * 行为：
 *   1) 按白名单挑选文件（默认 js/、css/），算 sha256，生成/签名 resources.json；
 *   2) 输出到临时目录（stage），再用 git worktree 在 hot-assets 分支写入并提交；
 *   3) 同内容复跑不产生新 commit（幂等）；--dry-run 完全不动 git。
 *
 * 清单与文件放在仓库 `hot-assets` 分支（不是 main/release），避免污染发布分支。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { sign, sha256Hex, isAllowedPath, normBase, ALLOWED_PREFIX, parseManifest } from './hot-assets-lib.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

function log(msg) { console.log('[publish-hot-assets] ' + msg); }
function die(msg) { console.error('[publish-hot-assets] ERROR: ' + msg); process.exit(1); }

function parseArgs(argv) {
  const o = {
    repo: process.cwd(),
    assets: 'app/src/main/assets',
    include: ['js/', 'css/'],
    version: '',
    branch: 'hot-assets',
    remote: 'origin',
    shellMin: 163,
    shellMax: 999,
    notes: '',
    base: '',
    dryRun: false,
    push: false,
    stage: '',
    keep: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v == null) die('参数缺值: ' + a);
      return v;
    };
    if (a === '--repo') o.repo = val();
    else if (a === '--assets') o.assets = val();
    else if (a === '--include') o.include = val().split(',').map((x) => x.trim()).filter(Boolean);
    else if (a === '--version') o.version = val();
    else if (a === '--branch') o.branch = val();
    else if (a === '--remote') o.remote = val();
    else if (a === '--shell-min') o.shellMin = Number(val());
    else if (a === '--shell-max') o.shellMax = Number(val());
    else if (a === '--notes') o.notes = val();
    else if (a === '--base') o.base = val();
    else if (a === '--stage') o.stage = val();
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--push') o.push = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--help' || a === '-h') {
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 20).join('\n'));
      process.exit(0);
    } else die('未知参数: ' + a);
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(o.version || ''))) {
    die('--version 必填且只能包含 [A-Za-z0-9._-]（例：--version 2026.12.16）');
  }
  if (!Number.isInteger(o.shellMin) || !Number.isInteger(o.shellMax) || o.shellMin < 0 || o.shellMax < o.shellMin) {
    die('--shell-min/--shell-max 非法');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(o.branch)) die('--branch 非法');
  if (o.include.length === 0) die('--include 为空');
  for (const pre of o.include) {
    if (!ALLOWED_PREFIX.includes(pre.replace(/\/?$/, '/'))) {
      die('--include 只能取白名单前缀 ' + ALLOWED_PREFIX.join(',') + '，收到: ' + pre);
    }
  }
  return o;
}

/* ---------------- 收集文件 ---------------- */
function collectAssets(assetsDir, include) {
  const prefixes = include.map((p) => (p.endsWith('/') ? p : p + '/'));
  const out = [];
  function walk(dir, relBase) {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.')) continue;           // .DS_Store / .gitkeep 等不进热包
      const full = path.join(dir, name);
      const rel = (relBase ? relBase + '/' : '') + name;
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        if (prefixes.some((p) => (rel + '/').startsWith(p) || p.startsWith(rel + '/'))) walk(full, rel);
        continue;
      }
      if (!st.isFile()) continue;
      if (!prefixes.some((p) => rel.startsWith(p))) continue;
      if (!isAllowedPath(rel)) continue;
      const raw = fs.readFileSync(full);
      /* 0.10.1：热包按 LF 存（本仓库 core.autocrlf=true，git 入 index 时会把 CRLF 转成 LF，
         raw.githubusercontent 取到的也是 LF 字节）。清单哈希必须对「真正发出去的字节」算，
         否则客户端逐文件 sha256 必然不匹配 —— 就是界面上的「哈希不匹配: js/…」。 */
      const isText = /\.(js|mjs|css|md|json|txt|html|svg)$/i.test(rel);
      const body = isText ? Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'), 'utf8') : raw;
      out.push({ rel, size: body.length, sha256: sha256Hex(body), body });
    }
  }
  if (!fs.existsSync(assetsDir)) die('assets 目录不存在: ' + assetsDir);
  walk(assetsDir, '');
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  if (!out.length) die('没有匹配 --include 的文件（检查 --assets / --include）');
  return out;
}

/* ---------------- 生成 stage（resources.json + 文件） ---------------- */
function buildStage(o, files) {
  const base = normBase(o.base);
  const manifest = {
    assets: o.version,
    shell: { min: o.shellMin, max: o.shellMax },
    notes: o.notes || ('热更新 ' + o.version)
  };
  if (base) manifest.base = base;
  manifest.files = {};
  for (const f of files) manifest.files[f.rel] = 'sha256:' + f.sha256;
  manifest.sig = sign(manifest);
  /* 发出去之前先按客户端规则自检一遍（结构/白名单/签名）。 */
  try {
    parseManifest(manifest);
  } catch (e) {
    die('生成的清单不合法: ' + e.message);
  }
  if (sign(manifest) !== manifest.sig) die('签名自检失败');

  const stage = o.stage ? path.resolve(o.stage) : fs.mkdtempSync(path.join(os.tmpdir(), 'hot-assets-stage-'));
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const f of files) {
    const dst = path.join(stage, f.rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, f.body);
  }
  fs.writeFileSync(path.join(stage, 'resources.json'),
    JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return { stage, manifest };
}

/* ---------------- git ---------------- */
function git(args, cwd, opts) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...(opts || {})
  });
  if (r.status !== 0) {
    throw new Error('git ' + args.join(' ') + ' 失败: ' + String(r.stderr || r.stdout || '').trim());
  }
  return String(r.stdout || '').trim();
}
function gitTry(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() };
}

function prepareWorktree(o) {
  const repo = path.resolve(o.repo);
  let top;
  try { top = git(['rev-parse', '--show-toplevel'], repo); } catch (e) { die('--repo 不是 git 仓库: ' + repo); }
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], top);
  if (current === o.branch) die('当前分支就是 ' + o.branch + '，拒绝写入（请切回 main/release）');

  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'hot-assets-wt-'));
  fs.rmSync(wt, { recursive: true, force: true });
  const local = gitTry(['show-ref', '--verify', '--quiet', 'refs/heads/' + o.branch], top);
  if (local.ok) {
    git(['worktree', 'add', wt, o.branch], top);
  } else {
    const remote = gitTry(['ls-remote', '--exit-code', '--heads', o.remote, o.branch], top);
    if (remote.ok) {
      git(['fetch', o.remote, o.branch], top);
      git(['worktree', 'add', '-b', o.branch, wt, o.remote + '/' + o.branch], top);
    } else {
      /* 分支还不存在：用 orphan 分支起步，工作树里只放热包内容。 */
      git(['worktree', 'add', '--detach', wt, 'HEAD'], top);
      git(['checkout', '--orphan', o.branch], wt);
      try { git(['rm', '-rf', '.'], wt); } catch (e) { /* 空树时忽略 */ }
    }
  }
  return { repo: top, wt, branch: o.branch };
}

function syncStageToWorktree(stage, wt) {
  for (const name of fs.readdirSync(wt)) {
    if (name === '.git') continue;
    fs.rmSync(path.join(wt, name), { recursive: true, force: true });
  }
  for (const name of fs.readdirSync(stage)) {
    fs.cpSync(path.join(stage, name), path.join(wt, name), { recursive: true });
  }
}

function cleanupWorktree(repo, wt) {
  try { git(['worktree', 'remove', '--force', wt], repo); } catch (e) { /* 手动删 */ }
  try { if (fs.existsSync(wt)) fs.rmSync(wt, { recursive: true, force: true }); } catch (e) { }
  try { git(['worktree', 'prune'], repo); } catch (e) { }
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const assetsDir = path.resolve(o.repo, o.assets);
  const files = collectAssets(assetsDir, o.include);
  const totalBytes = files.reduce((n, f) => n + f.size, 0);
  const { stage, manifest } = buildStage(o, files);

  log('版本 ' + manifest.assets + ' · 文件 ' + files.length + ' 个 · ' + totalBytes + ' B'
    + (manifest.base ? ' · base=' + manifest.base : ''));
  if (o.dryRun) {
    log('DRY-RUN（不写 git、不推送）');
    for (const f of files) {
      log('  ' + f.rel.padEnd(40) + String(f.size).padStart(8) + ' B  sha256:' + f.sha256);
    }
    log('  resources.json -> 分支 ' + o.branch + '（' + manifest.sig + '）');
    log('stage: ' + stage);
    if (!o.keep) fs.rmSync(stage, { recursive: true, force: true });
    return;
  }

  const { repo, wt } = prepareWorktree(o);
  try {
    syncStageToWorktree(stage, wt);
    git(['add', '-A'], wt);
    const status = git(['status', '--porcelain'], wt);
    let changed = false;
    let commit = '';
    if (status) {
      git(['-c', 'user.name=hot-assets', '-c', 'user.email=hot-assets@local',
        'commit', '-m', 'hot-assets: ' + manifest.assets], wt);
      changed = true;
      commit = git(['rev-parse', '--short', 'HEAD'], wt);
      log('已提交 ' + o.branch + ' @ ' + commit + '（' + manifest.assets + '）');
    } else {
      commit = git(['rev-parse', '--short', 'HEAD'], wt);
      log('内容无变化，跳过提交（' + o.branch + ' @ ' + commit + '）');
    }
    if (o.push) {
      git(['push', o.remote, 'HEAD:' + o.branch], wt);
      log('已推送 ' + o.remote + '/' + o.branch);
    } else {
      log('未推送（加 --push 才会 push）');
    }
    log('合入资源: ' + files.map((f) => f.rel).join(', '));
  } finally {
    cleanupWorktree(repo, wt);
    if (!o.keep) fs.rmSync(stage, { recursive: true, force: true });
  }
}

try {
  main();
} catch (e) {
  die(String(e && e.message || e));
}
