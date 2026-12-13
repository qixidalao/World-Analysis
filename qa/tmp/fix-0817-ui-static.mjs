#!/usr/bin/env node
/* 0.8.1 第 6(UI/JS 边界)、7、9、10、13 的静态断言：
 *  · Node 退出语义门禁（assets 无 process.exit；合并树含 in-process Node，退出走 bootstrap shutdown）；
 *  · 编辑器「测试运行」Python 走 putFiles + dispatch（与站点同通道），JS 走 compileBundle；
 *  · 导入 UI 接 zip 与 {files,entry}；脚本管理提供两种多文件模板入口；
 *  · set_files 错误字段 UI 同时读 error/err。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); };

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + String(detail).slice(0, 220) : ''));
}

/* 7) Node 退出语义：静态门禁 + 本树事实。 */
const lint = spawnSync(process.execPath, [path.join(root, 'scripts', 'lint-node-exit.js')], { encoding: 'utf8' });
check('node-exit 门禁 PASS', lint.status === 0, (lint.stdout || '').trim() + (lint.stderr || '').trim());
check('合并树含 in-process Node 且 bootstrap 无 process.exit',
  fs.existsSync(path.join(root, 'app', 'src', 'main', 'cpp', 'rou_node.cpp')) &&
  fs.existsSync(path.join(root, 'app', 'src', 'main', 'assets', 'node', 'bootstrap.js')) &&
  !/\bprocess\s*\.\s*exit\s*\(/.test(read('app/src/main/assets/node/bootstrap.js')),
  'container-engine 的 Node 运行时随合并进入；退出语义走 shutdown（关 socket）');
const qaAll = read('scripts/qa-all.ps1');
check('qa-all 接入 node-exit 门禁', qaAll.indexOf('lint-node-exit.js') >= 0, '');

/* 6) JS job 边界。 */
const engineSrc = read('app/src/main/assets/js/engine.js');
check('Engine.beginJob/endJob 存在并接入 run', /beginJob\(id\)/.test(engineSrc) && /this\.beginJob\(id\)/.test(engineSrc) && /endJob\(id\)/.test(engineSrc), '');
check('isEmptyData 详情补 content/desc/kind', /d\.detail\.content/.test(engineSrc) && /d\.detail\.desc/.test(engineSrc) && /d\.detail\.kind/.test(engineSrc), '');

/* 9) 测试运行通道统一。 */
const editSrc = read('app/src/main/assets/js/pages/script-edit.js');
check('Python 测试运行 putFiles + dispatch', /await window\.Py\.putFiles\(id, files, entry\)/.test(editSrc) && /await window\.Py\.dispatch\(id, pyHome, pyHtml\)/.test(editSrc), '');
check('JS 测试运行 files>0 走 compileBundle', /Object\.keys\(files\)\.length > 0\) return Engine\.compileBundle\(files, entry\)/.test(editSrc), '');
check('save/测试运行读 error 兼容 err', /w\.error \|\| w\.err/.test(editSrc), '');
check('set_files 失败会 toast 而不是静默', /写入脚本目录失败/.test(editSrc) && /保存到 Python 目录失败/.test(editSrc), '');

/* 8) 导入 UI：zip + {files,entry} + 批量包。 */
const newSrc = read('app/src/main/assets/js/pages/newscript.js');
check('导入 UI 接受 .zip', /\.zip,text\/plain/.test(newSrc) && /ImportPack\.zipToSite/.test(newSrc), '');
check('导入支持顶层 {files,entry}', /obj\.files && typeof obj\.files === "object"/.test(newSrc) && /文件包缺少 name/.test(newSrc), '');
check('站点包支持 files+entry', /ImportPack\.siteFromFiles/.test(newSrc) && /rec\.files = filePack\.files/.test(newSrc), '');
check('zip 导入后可直接进站点', /App\.home\(\); App\.setTab\('home'\)/.test(newSrc), '');
check('单文件导入路径保留', /if \(\/def\\s\+parse/.test(newSrc) || /def\\s\+parse/.test(newSrc), '');

/* 10) 模板入口。 */
check('脚本管理提供两种模板卡片', /Python 多级包模板/.test(newSrc) && /JS 多文件模板/.test(newSrc) && /openTemplate\(t\[0\]\)/.test(newSrc), '');
check('模板生成 files/entry/folders', /function openTemplate/.test(newSrc) && /IP\.template\(kind\)/.test(newSrc) && /draftSite: draft/.test(newSrc), '');
const packSrc = read('app/src/main/assets/js/import-pack.js');
check('模板函数含 py-pkg/js-multi', /kind === 'py-pkg'/.test(packSrc) && /kind: 'js-multi'/.test(packSrc), '');
check('index.html 引入 import-pack.js', read('app/src/main/assets/index.html').indexOf('js/import-pack.js') >= 0, '');

const fail = results.filter(function (r) { return !r.ok; });
console.log('\n' + (fail.length ? 'FIX-0817 FAIL (' + fail.length + ')' : 'FIX-0817 PASS (' + results.length + ')'));
process.exit(fail.length ? 1 : 0);
