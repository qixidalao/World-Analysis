// editor-tree-workspace.mjs —— 编辑器「工作区 + 标签」真跑断言（真实 index.html + Native 桩 + headless Edge）
// 用法：node qa/tmp/editor-tree-workspace.mjs
// 覆盖：
//   A. 20 文件 / 3 层目录：首次进入只打开 entry；文件树只展开 entry 目录链；折叠/展开写 localStorage 并跨刷新保持
//   B. 标签区 = 已打开集合：点文件开标签、点标签切换、长按关闭/关闭其他/关闭全部、空态、按站点恢复
//   C. 新建嵌套目录（含空目录 .keep 占位、.keep 不显示）→ 目录内新建文件（自动打开标签）→ 删除目录连带子文件
//   D. dirty 标签关闭弹确认；取消后标签保留；保存并关闭后空态
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runHeadless, pagePrelude } from './block13-harness.mjs';

const TAG = 'EDTREE';

const FILES = {
  'files.json': JSON.stringify({ entry: 'backend/parse/home.py' }),
  'config.py': "CONFIG = []\n",
  'README.md': '# Tree test\n',
  'backend/__init__.py': '',
  'backend/parse/__init__.py': '',
  'backend/parse/home.py': "def parse(url, html):\n    return {'items': []}\n",
  'backend/parse/util.py': "def norm(x):\n    return x\n",
  'backend/parse/http.py': "def get(u):\n    return u\n",
  'backend/parse/clean.py': "def clean(x):\n    return x\n",
  'backend/parse/deep/one.py': "def one():\n    return 1\n",
  'backend/parse/deep/two.py': "def two():\n    return 2\n",
  'backend/core/base.py': "BASE = 1\n",
  'backend/core/net.py': "def net():\n    return 1\n",
  'backend/core/cache.py': "def cache():\n    return 1\n",
  'backend/core/log.py': "def log():\n    return 1\n",
  'frontend/view/page.py': "def page():\n    return 1\n",
  'frontend/view/list.py': "def lst():\n    return 1\n",
  'frontend/widgets/card.py': "def card():\n    return 1\n",
  'assets/parser/helper.py': "def helper():\n    return 1\n",
  'assets/parser/meta.py': "def meta():\n    return 1\n"
};

const FILES2 = {
  'index.py': "def parse(url, html):\n    return {'items': []}\n",
  'lib/tool.py': "def tool():\n    return 1\n",
  'notes.md': '# notes\n'
};

const inject = String.raw`
<script>
${pagePrelude(TAG)}
(function(){
  var FILES = ${JSON.stringify(FILES)};
  var FILES2 = ${JSON.stringify(FILES2)};
  function cssAttr(v){ return String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"'); }
  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      function check(name, ok, detail){ checks[name] = !!ok; if (!ok && detail) window.__edDetail = (window.__edDetail || '') + ' | ' + name + ': ' + detail; }
      function tabs(){ return qa('#pageview .ed-filetab').map(function(e){ return e.dataset.file }); }
      function activeTab(){ var e = q('#pageview .ed-filetab.on'); return e ? e.dataset.file : ''; }
      function treeDirs(){ return qa('#sheet .ed-tdir').map(function(e){ return e.dataset.dir }); }
      function treeFiles(){ return qa('#sheet .ed-tfile').map(function(e){ return e.dataset.file }); }
      function tabState(id){ try { return JSON.parse(localStorage.getItem('sv.editor.tabs.' + id) || 'null') } catch(e) { return null } }
      function treeState(id){ try { return JSON.parse(localStorage.getItem('sv.editor.tree.' + id) || 'null') } catch(e) { return null } }
      function hasDir(d){ return !!q('#sheet [data-dir="' + cssAttr(d) + '"]') }
      function hasFile(f){ return !!q('#sheet [data-file="' + cssAttr(f) + '"]') }
      function openSheet(){ return !!q('#sheet.on') }
      async function click(sel){ var el = q(sel); if (!el) return false; el.click(); await wait(90); return true }
      async function closeTree(){ await click('#sheet [data-t="close"]'); }
      async function openTree(){
        if (openSheet()) return true;
        var b = q('#pageview .ed-filemenu') || q('#pageview [data-empty-tree]');
        if (!b) return false;
        b.click(); await wait(180);
        return openSheet();
      }
      async function revealDir(full){
        var segs = full.split('/'), acc = '';
        for (var i = 0; i < segs.length; i++) {
          acc = acc ? acc + '/' + segs[i] : segs[i];
          var el = q('#sheet [data-dir="' + cssAttr(acc) + '"]');
          if (!el) return false;
          if (!el.classList.contains('open')) { el.click(); await wait(60); }
        }
        return true;
      }
      async function openFileByTree(f){
        if (!await openTree()) return false;
        var segs = f.split('/'); segs.pop();
        if (segs.length && !await revealDir(segs.join('/'))) return false;
        var el = q('#sheet [data-file="' + cssAttr(f) + '"]');
        if (!el) return false;
        el.click(); await wait(300);
        return true;
      }
      function longPress(el, ms){
        return new Promise(function(res){
          function ev(type){ try { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 12, clientY: 12 })); } catch(e) { } }
          ev('mousedown');
          setTimeout(function(){ ev('mouseup'); res(true); }, ms || 620);
        });
      }
      async function longPressTab(f){
        var el = q('#pageview .ed-filetab[data-file="' + cssAttr(f) + '"]');
        if (!el) return false;
        await longPress(el, 620);
        await wait(180);
        return openSheet();
      }
      async function createFolder(p){
        if (!await openTree()) return false;
        if (!await click('#sheet [data-t="newfolder"]')) return false;
        await wait(120);
        var inp = q('#sheet [data-fn]'); if (!inp) return false;
        inp.value = p;
        await click('#sheet [data-ok]');
        await wait(650);
        return true;
      }
      async function createFileHere(name){
        if (!await click('#sheet [data-t="newfile"]')) return false;
        await wait(120);
        var inp = q('#sheet [data-fn]'); if (!inp) return false;
        inp.value = name;
        await click('#sheet [data-ok]');
        await wait(650);
        return true;
      }
      async function bootSite(id){
        try { localStorage.removeItem('sv.editor.tabs.' + id); localStorage.removeItem('sv.editor.tree.' + id); } catch(e) { }
        App.go('scriptEdit', { id: id });
        await wait(700);
      }
      function rec(id){ return DB.site(id) || {} }

      try {
        try { localStorage.setItem('rouparser.editor.auto', '0'); } catch(e) { }
        await wait(400);

        /* ---------------- 站点 A：20 文件 / 3 层目录 ---------------- */
        DB.saveSite({ id: 't_tree', name: '编辑器树测试', type: 'py', site: 'https://tree.invalid', enabled: true, files: FILES });
        await bootSite('t_tree');

        /* A. 首次进入：标签只有 entry（entry 由 files.json 提供） */
        check('A1 首次进入标签数=1', tabs().length === 1, JSON.stringify(tabs()));
        check('A2 唯一标签是 entry（files.json 的 entry）', tabs()[0] === 'backend/parse/home.py', JSON.stringify(tabs()));
        check('A3 激活的是 entry', activeTab() === 'backend/parse/home.py', activeTab());
        check('A4 不是空态', !q('#pageview .ed-empty'));
        var ts0 = tabState('t_tree');
        check('A5 tabs 状态写入 localStorage', !!ts0 && ts0.open.length === 1 && ts0.open[0] === 'backend/parse/home.py' && ts0.active === 'backend/parse/home.py', JSON.stringify(ts0));

        /* A. 文件树默认只展开入口目录链 */
        check('A6 打开文件树', await openTree());
        var dirs0 = treeDirs();
        check('A7 backend 展开（入口目录链）', dirs0.indexOf('backend') >= 0 && q('#sheet [data-dir="backend"]').classList.contains('open'), JSON.stringify(dirs0));
        check('A8 backend/parse 展开（入口所在目录）', dirs0.indexOf('backend/parse') >= 0 && q('#sheet [data-dir="backend/parse"]').classList.contains('open'), JSON.stringify(dirs0));
        check('A9 backend/parse/deep 未展开（深层默认收起）', dirs0.indexOf('backend/parse/deep') >= 0 && !q('#sheet [data-dir="backend/parse/deep"]').classList.contains('open'), JSON.stringify(dirs0));
        check('A10 frontend 未展开（其余目录收起）', dirs0.indexOf('frontend') >= 0 && !q('#sheet [data-dir="frontend"]').classList.contains('open'), JSON.stringify(dirs0));
        check('A11 assets 未展开', dirs0.indexOf('assets') >= 0 && !q('#sheet [data-dir="assets"]').classList.contains('open'), JSON.stringify(dirs0));
        check('A12 entry 文件行可见', hasFile('backend/parse/home.py'), JSON.stringify(treeFiles()));
        check('A13 未展开目录里的文件不渲染', !hasFile('frontend/view/page.py') && !hasFile('backend/parse/deep/one.py'), JSON.stringify(treeFiles()));
        check('A14 目录行显示子文件数', /个文件/.test(q('#sheet [data-dir="backend"]').textContent || ''), q('#sheet [data-dir="backend"]') && q('#sheet [data-dir="backend"]').textContent);
        var tr0 = treeState('t_tree');
        check('A15 默认展开状态写入 localStorage', !!tr0 && tr0.expanded.indexOf('backend') >= 0 && tr0.expanded.indexOf('backend/parse') >= 0 && tr0.expanded.indexOf('frontend') < 0, JSON.stringify(tr0));

        /* A. 点击目录展开/收起 + 持久化 */
        await click('#sheet [data-dir="backend/parse"]');
        check('A16 点目录收起：子文件隐藏', !hasFile('backend/parse/home.py'), JSON.stringify(treeFiles()));
        var tr1 = treeState('t_tree');
        check('A17 收起后状态写入 localStorage', !!tr1 && tr1.expanded.indexOf('backend/parse') < 0, JSON.stringify(tr1));
        await click('#sheet [data-dir="backend/parse"]');
        check('A18 再点目录展开：子文件出现', hasFile('backend/parse/home.py'), JSON.stringify(treeFiles()));
        var tr2 = treeState('t_tree');
        check('A19 展开后状态写回 localStorage', !!tr2 && tr2.expanded.indexOf('backend/parse') >= 0, JSON.stringify(tr2));
        await click('#sheet [data-dir="backend/parse/deep"]');
        check('A20 深层目录展开：缩进行出现', hasFile('backend/parse/deep/one.py') && hasFile('backend/parse/deep/two.py'), JSON.stringify(treeFiles()));
        check('A21 深层缩进 12px/级', (q('#sheet [data-file="backend/parse/deep/one.py"]').getAttribute('style') || '').indexOf('padding-left:46px') >= 0, q('#sheet [data-file="backend/parse/deep/one.py"]') && q('#sheet [data-file="backend/parse/deep/one.py"]').getAttribute('style'));
        await closeTree();

        /* ---------------- B. 标签区 = 已打开文件集合 ---------------- */
        check('B1 从文件树打开 frontend/view/page.py', await openFileByTree('frontend/view/page.py'));
        check('B2 打开后标签数=2', tabs().length === 2, JSON.stringify(tabs()));
        check('B3 新打开文件成为激活标签', activeTab() === 'frontend/view/page.py', activeTab());
        var ts1 = tabState('t_tree');
        check('B4 标签列表/激活写入 localStorage', !!ts1 && ts1.open.indexOf('frontend/view/page.py') >= 0 && ts1.active === 'frontend/view/page.py', JSON.stringify(ts1));
        check('B5 文件树行显示已打开圆点', await openTree() && q('#sheet [data-file="frontend/view/page.py"]').classList.contains('opened'), 'opened');
        await closeTree();

        /* B. 点已打开标签切换 */
        await click('#pageview .ed-filetab[data-file="backend/parse/home.py"]');
        check('B6 点标签切换激活项', activeTab() === 'backend/parse/home.py', activeTab());
        var ts2 = tabState('t_tree');
        check('B7 切换后激活项持久化', !!ts2 && ts2.active === 'backend/parse/home.py', JSON.stringify(ts2));

        /* B. 长按标签 → 关闭（非当前） */
        check('B8 长按标签弹出菜单', await longPressTab('frontend/view/page.py'));
        check('B9 菜单有 关闭/关闭其他/关闭全部/复制路径', !!q('#sheet [data-m="close"]') && !!q('#sheet [data-m="others"]') && !!q('#sheet [data-m="all"]') && !!q('#sheet [data-m="copy"]'));
        await click('#sheet [data-m="close"]');
        await wait(200);
        check('B10 关闭非当前标签：数量-1', tabs().length === 1, JSON.stringify(tabs()));
        check('B11 关闭非当前标签：激活不变', activeTab() === 'backend/parse/home.py', activeTab());

        /* B. 打开 3 个标签 → 关闭其他 */
        check('B12 重新打开 page.py', await openFileByTree('frontend/view/page.py'));
        check('B13 再打开 util.py', await openFileByTree('backend/parse/util.py'));
        check('B14 三个标签', tabs().length === 3, JSON.stringify(tabs()));
        /* 关闭当前标签 → 自动切到相邻（右侧优先） */
        await click('#pageview .ed-filetab[data-file="frontend/view/page.py"]');
        check('B14b 激活中间标签', activeTab() === 'frontend/view/page.py', activeTab());
        check('B14c 长按当前标签', await longPressTab('frontend/view/page.py'));
        await click('#sheet [data-m="close"]');
        await wait(250);
        check('B14d 关闭当前后数量-1', tabs().length === 2, JSON.stringify(tabs()));
        check('B14e 关闭当前后切到相邻标签（右侧）', activeTab() === 'backend/parse/util.py', activeTab());
        check('B14f 重新打开 page.py', await openFileByTree('frontend/view/page.py'));
        check('B14g 再次三个标签', tabs().length === 3, JSON.stringify(tabs()));
        await click('#pageview .ed-filetab[data-file="backend/parse/util.py"]');
        await wait(120);
        check('B15 长按当前标签', await longPressTab('backend/parse/util.py'));
        await click('#sheet [data-m="others"]');
        await wait(250);
        check('B16 关闭其他：只留当前', tabs().length === 1 && tabs()[0] === 'backend/parse/util.py', JSON.stringify(tabs()));
        check('B17 关闭其他：激活正确', activeTab() === 'backend/parse/util.py', activeTab());

        /* B. 关闭全部 → 空态 */
        check('B18 长按当前标签准备关闭全部', await longPressTab('backend/parse/util.py'));
        await click('#sheet [data-m="all"]');
        await wait(300);
        check('B19 关闭全部：标签数=0', tabs().length === 0, JSON.stringify(tabs()));
        check('B20 关闭全部：出现空态', !!q('#pageview .ed-empty'), 'no empty');
        var ts3 = tabState('t_tree');
        check('B21 空态写入 localStorage（open=[]）', !!ts3 && ts3.open.length === 0 && ts3.active === '', JSON.stringify(ts3));

        /* B. 从空态文件树重新打开 */
        check('B22 空态按钮打开文件树', await openTree());
        await click('#sheet [data-file="backend/parse/home.py"]');
        await wait(350);
        check('B23 从空态打开后标签数=1', tabs().length === 1 && activeTab() === 'backend/parse/home.py', JSON.stringify(tabs()));

        /* B. 刷新页面：恢复上次标签 + 目录展开状态 */
        App.refresh();
        await wait(800);
        check('B24 刷新后标签恢复', tabs().length === 1 && activeTab() === 'backend/parse/home.py', JSON.stringify(tabs()));
        check('B25 刷新后文件树展开状态恢复', await openTree() && hasFile('backend/parse/deep/one.py') && dirsHasDeep(), 'deep not restored');
        function dirsHasDeep(){ return q('#sheet [data-dir="backend/parse/deep"]') && q('#sheet [data-dir="backend/parse/deep"]').classList.contains('open'); }
        check('B26 刷新后 backend/parse/deep 仍展开', !!dirsHasDeep());
        await closeTree();

        /* ---------------- D. dirty 标签关闭确认 ---------------- */
        var ta = q('#pageview .ce-ta');
        check('D1 找到编辑器输入层', !!ta);
        if (ta) {
          ta.value = ta.value + '\n# dirty-marker-editor-tree\n';
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          await wait(150);
        }
        check('D2 dirty 后标签出现圆点', !!q('#pageview .ed-filetab.on .dot'), 'no dot');
        check('D3 长按 dirty 标签', await longPressTab('backend/parse/home.py'));
        await click('#sheet [data-m="close"]');
        await wait(150);
        check('D4 dirty 关闭弹确认', /未保存/.test((q('#sheet .pbody') || {}).textContent || ''), (q('#sheet .pbody') || {}).textContent);
        await click('#sheet [data-x="cancel"]');
        await wait(150);
        check('D5 取消后标签保留', tabs().length === 1 && activeTab() === 'backend/parse/home.py', JSON.stringify(tabs()));
        check('D6 取消后没有关闭确认框', !openSheet());
        /* 再关一次并保存，清掉 dirty，后续可安全返回 */
        check('D7 再次长按 dirty 标签', await longPressTab('backend/parse/home.py'));
        await click('#sheet [data-m="close"]');
        await wait(150);
        await click('#sheet [data-x="save"]');
        await wait(600);
        check('D8 保存并关闭：空态', !!q('#pageview .ed-empty') && tabs().length === 0, 'not empty');
        check('D9 保存并关闭：改动落盘', String((rec('t_tree').files || {})['backend/parse/home.py'] || '').indexOf('dirty-marker-editor-tree') >= 0, 'not saved');

        /* ---------------- C. 新站点：嵌套目录 + 空目录占位 + 目录内新建 ---------------- */
        App.back();
        await wait(500);
        DB.saveSite({ id: 't_tree2', name: '编辑器树新建测试', type: 'py', site: 'https://tree2.invalid', enabled: true, entry: 'index.py', files: FILES2 });
        await bootSite('t_tree2');
        check('C1 新站点首次进入只开 entry', tabs().length === 1 && tabs()[0] === 'index.py' && activeTab() === 'index.py', JSON.stringify(tabs()));
        check('C2 新站点不是空态', !q('#pageview .ed-empty'));
        /* 从根新建嵌套目录 backend/parse（必填嵌套路径） */
        check('C3 新建嵌套目录 backend/parse', await createFolder('backend/parse'));
        check('C4 嵌套目录出现在树里', hasDir('backend') && hasDir('backend/parse'), JSON.stringify(treeDirs()));
        var f2 = (rec('t_tree2').files || {});
        check('C5 空目录用 .keep 占位落盘', Object.prototype.hasOwnProperty.call(f2, 'backend/parse/.keep') && f2['backend/parse/.keep'] === '', JSON.stringify(Object.keys(f2)));
        check('C6 .keep 不在树里显示', !hasFile('backend/parse/.keep') && (q('#sheet .pbody').textContent || '').indexOf('.keep') < 0, 'keep visible');
        check('C7 目录展开状态写入 localStorage', !!treeState('t_tree2') && treeState('t_tree2').expanded.indexOf('backend/parse') >= 0, JSON.stringify(treeState('t_tree2')));
        /* 新建后处于该目录，直接新建文件（自动打开标签） */
        check('C8 目录内新建文件', await createFileHere('util.py'));
        var f3 = (rec('t_tree2').files || {});
        check('C9 文件落盘', typeof f3['backend/parse/util.py'] === 'string', JSON.stringify(Object.keys(f3)));
        check('C10 有真实文件后 .keep 移除', !Object.prototype.hasOwnProperty.call(f3, 'backend/parse/.keep'), JSON.stringify(Object.keys(f3)));
        check('C11 新建文件自动打开标签', tabs().indexOf('backend/parse/util.py') >= 0 && activeTab() === 'backend/parse/util.py', JSON.stringify(tabs()));
        check('C12 新文件在树里显示', hasFile('backend/parse/util.py'), JSON.stringify(treeFiles()));

        /* 长按目录 → 在此新建文件 */
        var dirRow = q('#sheet [data-dir="backend/parse"]');
        check('C12b 长按目录弹菜单', !!dirRow && await longPress(dirRow, 620));
        await wait(150);
        await click('#sheet [data-m="newfile"]');
        await wait(150);
        var inp2 = q('#sheet [data-fn]');
        check('C12c 目录菜单新建文件弹窗', !!inp2);
        if (inp2) {
          inp2.value = 'nested.py';
          await click('#sheet [data-ok]');
          await wait(650);
        }
        var f3b = (rec('t_tree2').files || {});
        check('C12d 长按目录即可在指定目录新建', typeof f3b['backend/parse/nested.py'] === 'string', JSON.stringify(Object.keys(f3b)));

        /* 删除含子文件的目录：二次确认 + 一起删除 */
        var dirEl = q('#sheet [data-dir="backend/parse"]');
        check('C13 长按目录弹菜单', !!dirEl && await longPress(dirEl, 620));
        await wait(150);
        check('C14 目录菜单有新建/删除', !!q('#sheet [data-m="newfile"]') && !!q('#sheet [data-m="del"]'));
        await click('#sheet [data-m="del"]');
        await wait(150);
        var body2 = (q('#sheet .pbody') || {}).textContent || '';
        check('C15 删除目录二次确认（含子文件数）', /2 个文件/.test(body2), body2);
        await click('#sheet [data-ok]');
        await wait(700);
        var f4 = (rec('t_tree2').files || {});
        check('C16 目录及子文件一起删除', !Object.prototype.hasOwnProperty.call(f4, 'backend/parse/util.py') && !Object.prototype.hasOwnProperty.call(f4, 'backend/parse/nested.py') && !Object.prototype.hasOwnProperty.call(f4, 'backend/parse/.keep'), JSON.stringify(Object.keys(f4)));
        check('C17 目录从树里消失', !hasDir('backend/parse'), JSON.stringify(treeDirs()));
        check('C18 被删目录里的标签自动关闭', tabs().indexOf('backend/parse/util.py') < 0, JSON.stringify(tabs()));

        /* 返回再进：标签按站点恢复 */
        App.back();
        await wait(500);
        App.go('scriptEdit', { id: 't_tree2' });
        await wait(700);
        check('C19 重开站点恢复上次标签', tabs().length === 1 && activeTab() === 'index.py', JSON.stringify(tabs()));

        report(checks);
      } catch (e) {
        out({ pass: false, error: String((e && e.stack) || e), checks: checks, detail: window.__edDetail || '' });
      }
    })();
  });
})();
</script>
`;

const head = runHeadless({ inject, tag: TAG, htmlName: 'editor-tree-workspace.html' });
let results = [];
for (const o of head) {
  if (o.error) results.push({ name: 'harness error', ok: false, detail: o.error });
  for (const k of Object.keys(o.checks || {})) results.push({ name: k, ok: !!o.checks[k] });
  if (o.detail) results.push({ name: '诊断', ok: true, detail: o.detail });
}

let ok = true;
for (const r of results) {
  console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  if (!r.ok) ok = false;
}
const total = results.length, passed = results.filter(r => r.ok).length;
console.log(ok ? ('EDITOR TREE PASS: ' + passed + '/' + total) : ('EDITOR TREE FAILED: ' + passed + '/' + total));
process.exit(ok ? 0 : 1);
