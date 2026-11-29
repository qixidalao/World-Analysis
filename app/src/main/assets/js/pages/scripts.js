/* scripts.js — P-04 脚本列表 / P-05 脚本编辑 / P-06 脚本详情 / P-19 新建脚本向导
   数据：DB.sites()（localStorage，key 见 docs/06 §6.2）；执行：Engine（本期只接 JS 执行器）
   样式：css/extra-d1.css（agent-d1 负责；若 index.html 尚未补 <link>，ensureStyles 会兜底加载一次）
   约定：ES2019（不用 ?. / ?? / at()），注释中文，颜色间距字号一律取 var(--*)。
   诚实边界：
     - rule 类型保存 JSON 规则源码，由 engine.js 的 ruleParse（DOMParser + CSS 选择器）执行；
       P-05/P-19 的「测试」只做浏览器 CSS 选择器前端预览，界面上如实标注。
     - py 类型使用内置 CPython 3.14（with-python 包），支持语法检查、测试抓取与执行。 */

(function () {
  'use strict';

  /* ================= 共用小工具 ================= */

  const TYPE_NAME = { rule: 'RULE', js: 'JS', py: 'PY' };
  const TYPE_FULL = { rule: '硬解规则', js: 'JavaScript', py: 'Python' };
  const TYPE_ICON = { rule: '📋', js: '📜', py: '🐍' };
  const EMOJIS = ['🔥', '📚', '🖼', '🎬', '📺', '🐍', '🎧', '📖', '🌐', '🎵', '⭐', '🧩'];

  /* UA 预设：空值 = 不覆盖全局（Net.headersFor 会回退到设置里的 UA） */
  const UAS = [
    { label: '默认（跟随全局）', val: '' },
    { label: 'Android Chrome', val: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { label: 'iPhone Safari', val: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
    { label: '桌面 Chrome', val: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
  ];

  App.pages['scripts'] = function (root) {
    ensureStyles();
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '脚本管理' }));
    const body = document.createElement('div');
    root.appendChild(body);

    function addFoot(box) {
      const f = document.createElement('div');
      f.className = 'd1-foot';
      f.innerHTML = '脚本 = 一个站点。启用后出现在主页站点卡。<br>长按脚本可导出源码或删除。';
      box.appendChild(f);
    }

    function itemHTML(s) {
      const t = typeOf(s);
      const src = sourceOf(s);
      const lines = src ? src.split('\n').length : 0;
      const on = s.enabled !== false;
      return '<div class="d1-si" data-id="' + esc(s.id) + '">' +
        '<div class="d1-si-ico">' + esc(s.icon || TYPE_ICON[t]) + '</div>' +
        '<div class="d1-si-t">' +
        '<div class="d1-si-n">' + esc(s.name || s.id) + '</div>' +
        '<div class="d1-si-m">' + esc(siteDomain(s.site)) + ' · ' + lines + ' 行 · ' + TYPE_NAME[t] + (on ? '' : ' · 已停用') + '</div>' +
        '</div>' +
        '<div class="switch' + (on ? ' on' : '') + '" title="' + (on ? '点击停用' : '点击启用') + '"><i></i></div>' +
        '<div class="d1-si-arw" data-arw>›</div>' +
        '</div>';
    }

    function confirmDelete(id, name, after) {
      UI.dialog({
        title: '删除脚本',
        msg: '「' + name + '」和它的站点缓存会被删除，不可恢复。',
        danger: true,
        okText: '删除',
        onOk: function () {
          App.siteRemove(id);
          if (App.siteId === id) {
            const first = DB.sites()[0];
            App.siteId = first ? first.id : null;
            if (first) DB._set('lastSite', first.id);
          }
          UI.toast('已删除');
          if (after) after();
        }
      });
    }

    function openMenu(s) {
      const id = s.id;
      UI.sheet(
        '<div class="d1-sheet-h">' + esc(s.name || id) + '</div>' +
        '<div class="rows">' +
        '<div class="row tap" data-m="edit"><div class="t"><div class="nm">编辑脚本</div><div class="ds">打开完整编辑器</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="toggle"><div class="t"><div class="nm">' + (s.enabled === false ? '启用站点' : '停用站点') + '</div><div class="ds">停用后不出现在主页；配置保留</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="export"><div class="t"><div class="nm">导出脚本源码</div><div class="ds">复制到剪贴板</div></div><div class="arw">⤓</div></div>' +
        '<div class="row tap" data-m="detail"><div class="t"><div class="nm">脚本详情</div><div class="ds">请求头 / UA / 网络 / 缓存</div></div><div class="arw">›</div></div>' +
        '<div class="row tap danger" data-m="del"><div class="t"><div class="nm">删除脚本</div><div class="ds">连带清缓存，不可恢复</div></div><div class="arw">›</div></div>' +
        '</div>',
        {
          onOpen: function (pb) {
            $$('[data-m]', pb).forEach(function (el) {
              el.onclick = function () {
                const m = el.dataset.m;
                UI.closeSheet();
                if (m === 'edit') { App.go('scriptEdit', { id: id }); return }
                if (m === 'toggle') {
                  const on = s.enabled !== false;
                  App.siteSetEnabled(id, !on);
                  UI.toast(!on ? '已启用' : '已停用');
                  render();
                  return;
                }
                if (m === 'export') { copyText(sourceOf(s), '已复制'); return }
                if (m === 'detail') { App.go('scriptDetail', { id: id }); return }
                confirmDelete(id, s.name || id, render);
              };
            });
          }
        });
    }

    function render() {
      let list;
      try { list = DB.sites() || [] } catch (e) {
        UI.state(body, 'error', { msg: '读取脚本失败：' + e.message, retry: render });
        return;
      }
      body.innerHTML = '';

      const acts = document.createElement('div');
      acts.className = 'd1-acts';
      acts.innerHTML = '<button class="btn ghost" data-a="import">⤓ 导入</button>' +
        '<button class="btn pri" data-a="new">＋ 新建</button>';
      body.appendChild(acts);
      $('[data-a="import"]', acts).onclick = function () { App.go('newscript', { import: true }) };
      $('[data-a="new"]', acts).onclick = function () { App.go('newscript') };

      if (!list.length) {
        const em = document.createElement('div');
        em.innerHTML = '<div class="empty"><div class="e-ico">📜</div><div class="e-tt">还没有脚本</div>' +
          '<div class="e-ds">脚本 = 一个站点。新建一个，启用后出现在主页站点卡。</div>' +
          '<button class="btn pri" data-new>＋ 新建</button></div>';
        body.appendChild(em);
        $('[data-new]', em).onclick = function () { App.go('newscript') };
        addFoot(body);
        return;
      }

      const wrap = document.createElement('div');
      wrap.className = 'd1-list';
      let h = '';
      for (let i = 0; i < list.length; i++) h += itemHTML(list[i]);
      wrap.innerHTML = h;
      body.appendChild(wrap);

      $$('.d1-si', wrap).forEach(function (el) {
        const id = el.dataset.id;
        const s = DB.site(id);
        if (!s) return;
        bindLongPress(el, function () { openMenu(s) });
        el.onclick = function () { App.go('scriptEdit', { id: id }) };
        const sw = $('.switch', el);
        sw.onclick = function (e) {
          e.stopPropagation();
          App.siteToggle(id);
          const on = (DB.site(id) || {}).enabled !== false;
          sw.classList.toggle('on', on);
          UI.toast(on ? '已启用' : '已停用');
        };
        const arw = $('[data-arw]', el);
        arw.onclick = function (e) {
          e.stopPropagation();
          App.go('scriptDetail', { id: id });
        };
      });
      addFoot(body);
    }

    render();
    return Promise.resolve();
  };

  /* ================= P-05 脚本编辑（代码 / rule 表单） ================= */
  const RULE_FORM = [
    {
      g: '列表规则（CSS 选择器，&& 取子元素）',
      f: [
        ['list.container', '列表容器', '.post-list'],
        ['list.item', '每一项', 'li'],
        ['list.title', '标题', 'h3'],
        ['list.pic', '封面', 'img'],
        ['list.url', '链接', 'a'],
        ['list.desc', '时长/描述（可选）', '.meta']
      ]
    },
    {
      g: '详情与搜索',
      f: [
        ['detail.title', '详情标题', 'h1'],
        ['detail.playRe', '播放地址正则', 'm3u8\\?url=([^&]+)'],
        ['search.template', '搜索模板', 'https://example.com/search?q=**'],
        ['page.param', '分页参数', 'page'],
        ['page.start', '起始页', '1']
      ]
    }
  ];

  App.pages['scriptEdit'] = function (root, params) {
    ensureStyles();
    const id = params ? params.id : '';
    const draftSite = params && params.draftSite ? params.draftSite : null;
    const site = draftSite || DB.site(id);
    root.innerHTML = '';
    if (!site) {
      root.appendChild(UI.topbar({ title: '脚本编辑' }));
      const box = document.createElement('div');
      root.appendChild(box);
      UI.state(box, 'invalid', { msg: '脚本不存在或已删除' });
      return Promise.resolve();
    }

    const type = typeOf(site);
    let files = {}, entry = '', activeFile = '';
    let src = '';
    let rule = null;
    let mode = 'code';
    let initRuleError = '';
    if (type !== 'rule') {
      const ext = type === 'py' ? 'py' : 'js';
      if (site.files && Object.keys(site.files).length) {
        files = Object.assign({}, site.files);
        entry = (site.entry && files[site.entry]) ? site.entry : Object.keys(files)[0];
      } else {
        const nm = 'index.' + ext;
        files[nm] = sourceOf(site) || Engine.template(type);
        entry = nm;
      }
      activeFile = entry;
      src = files[activeFile];
    } else {
      src = sourceOf(site) || Engine.template('rule');
      const r = ruleFromScript(src);
      if (r.error) { mode = 'code'; initRuleError = '规则源码不是合法 JSON（' + r.error + '），已切到源码模式，修正后可切回表单。' }
      else { rule = r; mode = 'form'; src = JSON.stringify(r, null, 2) }
    }
    const dirtyFiles = {};

    let dirty = !!draftSite;
    let killed = false;
    let saveTimer = null;
    let autoSave = !!DB.cfg().editorAutoSave;
    let allowBack = false;
    let ceEd = null;
    let ceShell = null;

    const page = document.createElement('div');
    page.className = 'd1-edpage';
    root.appendChild(page);
    const bar = UI.topbar({ title: site.name || id, sub: TYPE_NAME[type] });
    page.appendChild(bar);
    const actions = document.createElement('div');
    actions.className = 'top-actions';
    actions.innerHTML = '<div class="ico" data-more>⋯</div>';
    bar.appendChild(actions);
    const saveBtn = null;
    const subEl = $('.tt small', bar);
    $('[data-more]', actions).onclick = function () { openMore() };

    const strip = document.createElement('div');
    strip.className = 'file-strip';
    if (type !== 'rule') page.appendChild(strip);

    function fileLang(name) {
      if (window.Packs && Packs.langForFile) return Packs.langForFile(name);
      const ext = String(name || '').split('.').pop().toLowerCase();
      return ext === 'py' ? 'py' : (ext === 'json' ? 'json' : 'js');
    }
    function renderStrip() {
      if (type === 'rule') return;
      strip.innerHTML = Object.keys(files).map(function (n) {
        return '<div class="file-tab' + (n === activeFile ? ' on' : '') + '" data-f="' + esc(n) + '">' +
          (dirtyFiles[n] ? '<i class="dot"></i>' : '') +
          (n === entry ? '<span class="star">★</span>' : '') + esc(n) + '</div>';
      }).join('') + '<div class="file-add" data-add title="新建文件">＋</div>';
      $$('[data-f]', strip).forEach(function (el) {
        const n = el.dataset.f;
        el.onclick = function () { switchFile(n) };
        bindLongPress(el, function () { openFileMenu(n) });
      });
      $('[data-add]', strip).onclick = newFile;
    }
    function switchFile(n) {
      if (!files[n] || n === activeFile) return;
      if (ceEd) files[activeFile] = ceEd.getValue();
      activeFile = n; src = files[n]; renderStrip(); renderMode();
    }
    function fileNameOk(n) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,48}$/.test(n)) return false;
      const ext = n.split('.').pop().toLowerCase();
      if (/^(js|py|json|mjs|md|html|css|txt)$/.test(ext)) return true;
      return !!(window.Packs && Packs.languages && Packs.languages().indexOf(ext) >= 0);
    }
    function newFileTemplate(n) {
      const ext = String(n || '').split('.').pop().toLowerCase();
      if (n === 'config.json') {
        return JSON.stringify({
          config: [
            { key: 'cookie', label: 'Cookie', type: 'string', default: '', desc: '登录凭据' }
          ]
        }, null, 2) + '\n';
      }
      if (n === 'config.py') {
        return "# 站点参数：编辑器 ⋮ → 站点参数 会读取这里\nCONFIG = [\n    {'key': 'cookie', 'label': 'Cookie', 'type': 'string', 'default': ''}\n]\n";
      }
      if (n === 'config.js') {
        return "// 站点参数：编辑器 ⋮ → 站点参数 会读取这里\n" +
          "export const CONFIG = [\n" +
          "  { key: 'cookie', label: 'Cookie', type: 'string', default: '', desc: '登录凭据' }\n" +
          "];\n";
      }
      if (ext === 'json') return '{\n}\n';
      if (ext === 'py') return '# 新建文件\n';
      if (ext === 'md') return '# 新建文件\n';
      if (ext === 'html') return '<!doctype html>\n<html>\n<body>\n\n</body>\n</html>\n';
      if (ext === 'css') return '/* 新建文件 */\n';
      return '// 新建文件\n';
    }
    function newFile() {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">新建文件</div>' +
        '<div class="d1-note">文件名带扩展名：.js / .py / .json。入口文件必须有 parse(url, html)。</div>' +
        '<input class="input" data-fn placeholder="例如 util.js">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>创建</button></div></div>', {
        onOpen: function (pb) {
          const inp = $('[data-fn]', pb); inp.focus();
          $('[data-c]', pb).onclick = function () { UI.closeSheet() };
          $('[data-ok]', pb).onclick = function () {
            const n = String(inp.value || '').trim();
            if (!fileNameOk(n)) { UI.toast('文件名不合法'); return }
            if (files[n]) { UI.toast('文件已存在'); return }
            files[n] = newFileTemplate(n);
            activeFile = n; src = files[n]; dirtyFiles[n] = true;
            UI.closeSheet(); renderStrip(); renderMode(); setDirty(true);
          };
        }
      });
    }
    function openFileMenu(n) {
      const isEntry = n === entry;
      const only = Object.keys(files).length <= 1;
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(n) + '</div><div class="rows">' +
        '<div class="row tap" data-m="entry"><div class="t"><div class="nm">' + (isEntry ? '已是入口文件' : '设为入口文件') + '</div><div class="ds">运行和测试使用这个文件</div></div><div class="arw">★</div></div>' +
        '<div class="row tap" data-m="rename"><div class="t"><div class="nm">重命名</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="dup"><div class="t"><div class="nm">复制文件</div></div><div class="arw">⧉</div></div>' +
        '<div class="row tap danger" data-m="del"><div class="t"><div class="nm">删除文件</div><div class="ds">' + (only ? '至少保留一个文件' : '不可恢复') + '</div></div><div class="arw">›</div></div>' +
        '</div></div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              const m = el.dataset.m;
              UI.closeSheet();
              if (m === 'entry') { entry = n; renderStrip(); UI.toast('已设为入口'); return }
              if (m === 'del') {
                if (only) { UI.toast('至少保留一个文件'); return }
                delete files[n]; delete dirtyFiles[n];
                if (entry === n) entry = Object.keys(files)[0];
                if (activeFile === n) activeFile = entry;
                src = files[activeFile] || '';
                renderStrip(); renderMode(); setDirty(true);
                return;
              }
              if (m === 'dup') {
                let k = n.replace(/(\.[^.]+)$/, '_copy$1');
                let i = 2; while (files[k]) k = n.replace(/(\.[^.]+)$/, '_copy' + (i++) + '$1');
                files[k] = files[n]; activeFile = k; src = files[k]; dirtyFiles[k] = true;
                renderStrip(); renderMode(); setDirty(true); return;
              }
              if (m === 'rename') {
                UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">重命名</div>' +
                  '<input class="input" data-fn value="' + esc(n) + '">' +
                  '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>确定</button></div></div>', {
                  onOpen: function (p2) {
                    $('[data-c]', p2).onclick = function () { UI.closeSheet() };
                    $('[data-ok]', p2).onclick = function () {
                      const nn = String($('[data-fn]', p2).value || '').trim();
                      if (!fileNameOk(nn)) { UI.toast('文件名不合法'); return }
                      if (files[nn]) { UI.toast('文件已存在'); return }
                      files[nn] = files[n]; delete files[n];
                      if (dirtyFiles[n]) { dirtyFiles[nn] = true; delete dirtyFiles[n]; }
                      if (entry === n) entry = nn;
                      if (activeFile === n) { activeFile = nn; src = files[nn]; }
                      UI.closeSheet(); renderStrip(); renderMode(); setDirty(true);
                    };
                  }
                });
              }
            };
          });
        }
      });
    }

    if (type === 'py' && !(window.Py && Py.available())) {
      const w = document.createElement('div');
      w.className = 'd1-warn';
      w.style.margin = '0 var(--pad) var(--s2)';
      w.textContent = '当前安装包没有内置 Python：只能编辑/保存，安装 with-python 包后可语法检查与运行。';
      page.appendChild(w);
    }

    let seg = null;
    if (type === 'rule') {
      seg = document.createElement('div');
      seg.className = 'd1-subseg';
      seg.innerHTML = '<div class="seg">' +
        '<b data-mode="form" class="' + (mode === 'form' ? 'on' : '') + '">表单</b>' +
        '<b data-mode="code" class="' + (mode === 'code' ? 'on' : '') + '">源码</b></div>';
      page.appendChild(seg);
    }

    const holder = document.createElement('div');
    holder.className = 'd1-holder';
    page.appendChild(holder);

    const resBox = document.createElement('div');
    resBox.className = 'd1-reswrap';
    resBox.style.display = 'none';
    page.appendChild(resBox);
    const errBox = document.createElement('div');
    errBox.className = 'd1-err';
    errBox.style.display = 'none';
    page.appendChild(errBox);

    function setDirty(d) {
      dirty = d;
      const state = draftSite ? (dirty ? '草稿 · 未保存' : '草稿') : (dirty ? '未保存' : '已保存');
      if (subEl) subEl.textContent = TYPE_NAME[type] + ' · ' + state;
      if (saveBtn) {
        saveBtn.textContent = draftSite ? '保存并启用' : '保存';
        saveBtn.disabled = !dirty && !draftSite;
      }
      if (d && autoSave && !draftSite) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () { if (dirty && !killed) save(true); }, 1500);
      }
    }
    setDirty(dirty);

    function confirmUnsaved() {
      const isDraft = !!draftSite;
      let h = '<div class="d1-pad"><div class="d1-sheet-h">' +
        (isDraft ? '保存草稿？' : '保存修改？') + '</div>' +
        '<div class="d1-note">' +
        (isDraft ? '保存后会加入主页并启用；不保存则丢弃这次草稿。' : '当前修改还没保存。') +
        '</div><div class="d1-steprow">' +
        '<button class="btn ghost" data-u="cancel">取消</button>' +
        '<button class="btn ghost" data-u="drop">' + (isDraft ? '不保存' : '放弃修改') + '</button>' +
        '<button class="btn pri" data-u="save">' + (isDraft ? '保存草稿' : '保存') + '</button>' +
        '</div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $('[data-u="cancel"]', pb).onclick = function () { UI.closeSheet() };
          $('[data-u="drop"]', pb).onclick = function () {
            allowBack = true;
            UI.closeSheet();
            App.back();
          };
          $('[data-u="save"]', pb).onclick = function () {
            UI.closeSheet();
            if (isDraft) {
              allowBack = true;
              save();
            } else {
              save();
              setTimeout(function () {
                if (!dirty && !killed) { allowBack = true; App.back(); }
              }, 120);
            }
          };
        }
      });
    }

    window.__editGuard = function () {
      if (!dirty || allowBack) return false;
      confirmUnsaved();
      return true;
    };

    function openMore() {
      const rows = '<div class="rows">' +
        '<div class="row tap" data-m="check"><div class="t"><div class="nm">语法检查</div><div class="ds">不运行，只检查语法</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="run"><div class="t"><div class="nm">测试运行</div><div class="ds">抓取首页并执行脚本</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="blocks"><div class="t"><div class="nm">组件库</div><div class="ds">预设 UI 组件与参数</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="cfg"><div class="t"><div class="nm">站点参数</div><div class="ds">脚本 config/CONFIG 自动生成表单</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="term"><div class="t"><div class="nm">在终端里跑</div><div class="ds">打开 shell / Python REPL</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="auto"><div class="t"><div class="nm">自动保存</div>' +
        '<div class="ds">' + (autoSave ? '已开启：编辑后 1.5 秒自动保存（草稿除外）' : '关闭中') + '</div></div>' +
        '<div class="switch' + (autoSave ? ' on' : '') + '"><i></i></div></div>' +
        '<div class="row tap" data-m="save"><div class="t"><div class="nm">立即保存</div><div class="ds">保存当前脚本</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="drop"><div class="t"><div class="nm">放弃修改</div><div class="ds">回到上次保存</div></div><div class="arw">›</div></div>' +
        '<div class="row tap" data-m="close"><div class="t"><div class="nm">关闭编辑器</div><div class="ds">未保存会先询问</div></div><div class="arw">›</div></div>' +
        '</div>';
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">编辑器</div>' + rows + '</div>', {
        onOpen: function (pb) {
          $$('[data-m]', pb).forEach(function (el) {
            el.onclick = function () {
              const m = el.dataset.m;
              UI.closeSheet();
              if (m === 'check') { check(); return }
              if (m === 'run') { run(); return }
              if (m === 'blocks') { openBlocks(); return }
              if (m === 'cfg') { openConfig(); return }
              if (m === 'term') { toTerminal(); return }
              if (m === 'auto') {
                autoSave = !autoSave;
                DB.setCfg({ editorAutoSave: autoSave });
                UI.toast(autoSave ? '已开启自动保存' : '已关闭自动保存');
                openMore();
                return;
              }
              if (m === 'save') { save(); return }
              if (m === 'drop') {
                setDirty(false);
                allowBack = true;
                App.back();
                return;
              }
              if (m === 'close') {
                if (dirty) confirmUnsaved();
                else { allowBack = true; App.back(); }
              }
            };
          });
        }
      });
    }

    function showErr(msg) {
      errBox.textContent = msg ? String(msg) : '';
      errBox.style.display = msg ? 'block' : 'none';
    }
    function setResult(html, open) {
      resBox.style.display = 'block';
      resBox.innerHTML = '<details class="d1-result"' + (open ? ' open' : '') + '><summary>测试结果</summary>' +
        '<div class="d1-result-body">' + html + '</div></details>';
    }
    function hideResult() {
      resBox.style.display = 'none';
      resBox.innerHTML = '';
    }
    function showRunError(msg) {
      setResult('<pre class="d1-pre d1-pre-err">' + esc(msg) + '</pre>', true);
    }
    function showJson(data, meta) {
      let txt;
      try { txt = JSON.stringify(data, null, 1) } catch (e) { txt = String(data) }
      const lines = String(txt).split('\n');
      const bodyTxt = lines.slice(0, 80).join('\n');
      const more = lines.length > 80 ? '\n… 共 ' + lines.length + ' 行，已截断（只显示前 80 行）' : '';
      setResult('<div class="d1-okline">✓ ' + esc(meta) + '</div>' +
        '<pre class="d1-pre">' + esc(bodyTxt + more) + '</pre>', true);
    }

    /* ---------- 编辑器 ---------- */
    function buildEditor() {
      if (ceShell) { try { ceShell.destroy(); } catch (e) { } ceShell = null; ceEd = null; }
      holder.innerHTML = '';
      const lang = type === 'rule' ? 'json' : fileLang(activeFile);
      if (window.EditorShell) {
        ceShell = window.EditorShell(holder, {
          value: src,
          lang: lang,
          filename: activeFile,
          draftKey: 'script-' + id + '-' + activeFile,
          getFiles: function () {
            var out = {};
            Object.keys(files).forEach(function (n) { out[n] = files[n] || ''; });
            if (ceShell) out[activeFile] = ceShell.getValue();
            return out;
          },
          onOpenFile: function (name, start, len) {
            if (!Object.prototype.hasOwnProperty.call(files, name)) return;
            if (ceShell) files[activeFile] = ceShell.getValue();
            if (name !== activeFile) {
              activeFile = name;
              src = files[name] || '';
              renderStrip();
              renderMode();
            }
            setTimeout(function () { if (ceShell) ceShell.select(start || 0, len || 0); }, 80);
          },
          onChange: function () {
            src = ceShell.getValue();
            files[activeFile] = src;
            dirtyFiles[activeFile] = true;
            setDirty(true);
          },
          onAutoSave: function () {
            src = ceShell.getValue();
            files[activeFile] = src;
            if (!draftSite) save(true);
          },
          onSave: function () { save(); }
        });
        ceEd = ceShell.editor;
        return;
      }
      holder.innerHTML = '<div class="d1-edwrap"><div class="d1-gutter"></div>' +
        '<textarea class="d1-ed" spellcheck="false" autocapitalize="off" autocorrect="off" wrap="off"></textarea></div>';
      const ta = $('.d1-ed', holder);
      const gut = $('.d1-gutter', holder);
      ta.value = src;
      const nums = function () {
        const n = ta.value.split('\n').length;
        let x = '';
        for (let i = 1; i <= n; i++) x += i + '\n';
        gut.textContent = x;
      };
      nums();
      ta.addEventListener('input', function () {
        src = ta.value; files[activeFile] = ta.value; dirtyFiles[activeFile] = true; nums(); setDirty(true);
      });
      ta.addEventListener('scroll', function () { gut.scrollTop = ta.scrollTop; });
      ceEd = { getValue: function () { return ta.value }, setValue: function (v) { ta.value = v }, focus: function () { ta.focus(); } };
    }

    /* ---------- rule 表单 ---------- */
    function buildRuleJSON() {
      const base = rule ? JSON.parse(JSON.stringify(rule)) : emptyRule();
      base.name = site.name || base.name || id;
      base.id = id;
      base.site = site.site || base.site || '';
      base.icon = site.icon || base.icon || '';
      base.group = site.group || base.group || '';
      if (!base.encoding) base.encoding = site.encoding || 'utf-8';
      base.page = base.page || {};
      base.page.start = parseInt(base.page.start, 10) || 1;
      return base;
    }
    function buildForm() {
      let h = '<div class="d1-form">';
      for (let i = 0; i < RULE_FORM.length; i++) {
        const grp = RULE_FORM[i];
        h += '<div class="rows"><div class="grp">' + grp.g + '</div>';
        for (let j = 0; j < grp.f.length; j++) {
          const f = grp.f[j];
          h += '<div class="d1-field"><div class="lb">' + f[1] + '</div>' +
            '<input data-p="' + f[0] + '" value="' + esc(getPath(rule, f[0])) + '" placeholder="' + esc(f[2]) + '" spellcheck="false" autocapitalize="off"></div>';
        }
        h += '</div>';
      }
      h += '<div class="d1-expr" id="expr">等价表达式：' + esc(exprOf(rule) || '（填完选择器后生成）') + '</div>';
      h += '<div class="d1-note">规则以 JSON 保存；rule 站点由 JS 规则执行器解析（DOMParser + CSS 选择器）：' +
        '「测试运行」只用浏览器 CSS 选择器做前端预览，结果仅供参考。</div>';
      h += '</div>';
      holder.innerHTML = h;
      $$('input[data-p]', holder).forEach(function (el) {
        el.addEventListener('input', function () {
          let v = el.value;
          if (el.dataset.p === 'page.start') v = parseInt(v, 10) || 1;
          setPath(rule, el.dataset.p, v);
          const ex = $('#expr', holder);
          if (ex) ex.textContent = '等价表达式：' + (exprOf(rule) || '（填完选择器后生成）');
          setDirty(true);
        });
      });
    }
    function renderMode() {
      if (seg) {
        $$('[data-mode]', seg).forEach(function (b) {
          b.classList.toggle('on', b.dataset.mode === mode);
        });
      }
      hideResult();
      if (mode === 'form') buildForm();
      else buildEditor();
    }
    if (seg) {
      $$('[data-mode]', seg).forEach(function (b) {
        b.onclick = function () {
          if (b.dataset.mode === mode) return;
          if (mode === 'form' && b.dataset.mode === 'code') {
            src = JSON.stringify(buildRuleJSON(), null, 2);
          }
          if (mode === 'code' && b.dataset.mode === 'form') {
            const r = ruleFromScript(src);
            if (r.error) { showErr('规则 JSON 解析失败：' + r.error); return }
            rule = r;
            mode = 'form';
            setDirty(true);
            renderMode();
            return;
          }
          mode = b.dataset.mode;
          setDirty(true);
          renderMode();
        };
      });
    }

    /* ---------- 四个动作 ---------- */
    function openConfig() {
      const s = DB.site(id) || draftSite;
      if (!s) { UI.toast('站点不存在'); return }
      let r;
      if (type === 'rule') r = { ok: true, config: [] };
      else if (type === 'py') r = (window.Py && Py.configFromSource) ? Py.configFromSource(files['config.py'] || src) : Engine.config(id);
      else r = Engine.configFromSource(src, files, entry);
      const schema = (r && r.ok === false) ? [] : ((r && r.config) || []);
      if (!schema.length) {
        const cfgName = type === 'py' ? 'config.py' : 'config.js';
        const has = !!files[cfgName];
        UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">站点参数</div>' +
          '<div class="d1-note">当前脚本没有读到参数声明。可以在 <span class="mono">' + cfgName + '</span> 里写参数' +
          (type === 'py' ? '（CONFIG）' : '（export const CONFIG）') + '，JS 也可以放 config.json；参数文件不需要被入口 import。</div>' +
          '<div class="d1-steprow"><button class="btn ghost" data-cc>取消</button>' +
          '<button class="btn pri" data-cg>' + (has ? '打开 ' + cfgName : '创建 ' + cfgName + ' 示例') + '</button></div></div>', {
          onOpen: function (pb) {
            $('[data-cc]', pb).onclick = function () { UI.closeSheet() };
            $('[data-cg]', pb).onclick = function () {
              if (!files[cfgName]) files[cfgName] = newFileTemplate(cfgName);
              activeFile = cfgName; src = files[activeFile];
              dirtyFiles[activeFile] = true;
              UI.closeSheet(); renderStrip(); renderMode(); setDirty(true);
              UI.toast('编辑 CONFIG 后保存，再点 ⚙');
            };
          }
        });
        return;
      }
      const val = Object.assign({}, s.config || {});
      const field = (f, i) => {
        const k = f.key || f.name;
        const type = f.type || 'string';
        const v = val[k] != null ? val[k] : (f.default != null ? f.default : '');
        let input;
        if (type === 'boolean') {
          input = '<div class="switch' + ((v === true || v === 'true') ? ' on' : '') + '" data-cfg="' + i + '" data-type="bool"><i></i></div>';
        } else if (type === 'select') {
          input = '<select class="input" data-cfg="' + i + '" data-type="select">' +
            (f.options || []).map(o => {
              const ov = typeof o === 'string' ? o : o.value;
              const ol = typeof o === 'string' ? o : (o.label || o.value);
              return '<option value="' + esc(ov) + '"' + (String(ov) === String(v) ? ' selected' : '') + '>' + esc(ol) + '</option>';
            }).join('') + '</select>';
        } else if (type === 'textarea') {
          input = '<textarea class="input" rows="3" data-cfg="' + i + '" data-type="string">' + esc(v) + '</textarea>';
        } else {
          input = '<input class="input" type="' + (type === 'password' ? 'password' : type === 'number' ? 'number' : 'text') +
            '" data-cfg="' + i + '" data-type="' + esc(type) + '" value="' + esc(v) + '">';
        }
        return '<div class="d1-cfg-row"><div class="d1-cfg-l"><b>' + esc(f.label || k) + '</b>' +
          (f.desc ? '<span>' + esc(f.desc) + '</span>' : '') + '</div>' + input + '</div>';
      };
      let h = '<div class="d1-pad"><div class="d1-sheet-h">站点参数 · ' + esc(s.name || id) + '</div>' +
        '<div class="d1-note">脚本里声明 config/CONFIG，App 自动生成表单；运行时 JS 读 CFG.key，Python 读 CFG["key"]。</div>' +
        schema.map(field).join('') +
        '<div class="d1-steprow"><button class="btn ghost" data-cfgc>取消</button>' +
        '<button class="btn pri" data-cfgs>保存参数</button></div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-cfg][data-type="bool"]', pb).forEach(el => {
            el.onclick = function () { el.classList.toggle('on') };
          });
          $('[data-cfgc]', pb).onclick = function () { UI.closeSheet() };
          $('[data-cfgs]', pb).onclick = function () {
            const cfg = {};
            schema.forEach(function (f, i) {
              const k = f.key || f.name;
              const el = $('[data-cfg="' + i + '"]', pb);
              if (!el) return;
              if (el.dataset.type === 'bool') cfg[k] = el.classList.contains('on');
              else if (el.dataset.type === 'number') cfg[k] = el.value === '' ? '' : Number(el.value);
              else cfg[k] = el.value;
            });
            if (draftSite) {
              draftSite.config = cfg;
              UI.closeSheet();
              UI.toast('参数已保存到草稿');
              return;
            }
            try { DB.saveSite({ id: id, config: cfg }) } catch (e) { UI.toast('保存失败'); return }
            Engine.invalidate(id);
            UI.closeSheet();
            UI.toast('参数已保存');
          };
        }
      });
    }

    function openBlocks() {
      if (!ceEd) { UI.toast('编辑器未就绪'); return }
      const py = type === 'py';
      const qs = (s) => py ? ("'" + String(s).replace(/'/g, "\\'") + "'") : JSON.stringify(s);
      const lit = (v) => {
        if (Array.isArray(v)) return '[' + v.map(lit).join(', ') + ']';
        if (v && typeof v === 'object') {
          return '{' + Object.keys(v).map(k => qs(k) + ': ' + lit(v[k])).join(', ') + '}';
        }
        if (typeof v === 'string') return qs(v);
        if (typeof v === 'boolean') return py ? (v ? 'True' : 'False') : String(v);
        return String(v);
      };
      const pretty = (v, ind) => {
        ind = ind || 0;
        const pad = '  '.repeat(ind), pad2 = '  '.repeat(ind + 1);
        if (Array.isArray(v)) {
          if (!v.length) return '[]';
          return '[\n' + v.map(x => pad2 + pretty(x, ind + 1)).join(',\n') + '\n' + pad + ']';
        }
        if (v && typeof v === 'object') {
          const ks = Object.keys(v);
          if (!ks.length) return '{}';
          return '{\n' + ks.map(k => pad2 + qs(k) + ': ' + pretty(v[k], ind + 1)).join(',\n') + '\n' + pad + '}';
        }
        return lit(v);
      };
      const defs = [
        {
          name: '🖼 图片框', type: 'image',
          desc: '按宽高比展示图片，可选圆角、固定高度和底部图注。',
          req: [{ k: 'url', label: '图片地址', type: 'string', desc: 'http(s) 图片地址；空字符串会显示占位块' }],
          opt: [
            { k: 'ratio', label: '宽高比', type: 'number', def: '1.5', range: '0.3–4', desc: '宽/高；1 为正方形，1.78 接近 16:9' },
            { k: 'height', label: '固定高度', type: 'number', def: '自动', range: '20–600', desc: '设置后忽略 ratio，单位 px' },
            { k: 'minHeight', label: '最小高度', type: 'number', def: '无', range: '0–600', desc: 'px' },
            { k: 'maxHeight', label: '最大高度', type: 'number', def: '400', range: '20–800', desc: 'px，超出裁剪' },
            { k: 'fit', label: '填充方式', type: 'string', def: 'cover', range: 'cover/contain/fill/none/scale-down', desc: 'cover 铺满裁剪；contain 完整显示' },
            { k: 'position', label: '裁剪位置', type: 'string', def: 'center', range: 'center/top/bottom/left/right', desc: 'object-position' },
            { k: 'radius', label: '圆角', type: 'number', def: '12', range: '0–60', desc: 'px；0 直角' },
            { k: 'radiusTL/TR/BL/BR', label: '四角圆角', type: 'number', def: '跟随 radius', range: '0–60', desc: '分别设置左上/右上/左下/右下' },
            { k: 'border', label: '边框宽度', type: 'number', def: '0', range: '0–10', desc: 'px' },
            { k: 'borderColor', label: '边框颜色', type: 'string', def: '主题线色', range: '#hex/rgb()/var()', desc: '配合 border 使用' },
            { k: 'shadow', label: '阴影', type: 'string', def: 'none', range: 'none/sm/md/lg', desc: '预设三级阴影' },
            { k: 'bg', label: '背景色', type: 'string', def: '透明', range: '#hex/rgb()/var()', desc: '图片加载前的底色' },
            { k: 'caption', label: '图注', type: 'string', def: '无', desc: '图片说明文字' },
            { k: 'captionPos', label: '图注位置', type: 'string', def: 'overlay', range: 'overlay/below', desc: 'overlay 叠在底部；below 在图下方' },
            { k: 'captionColor', label: '图注颜色', type: 'string', def: '#fff/主题', range: '#hex', desc: 'overlay 默认白色，below 默认次要色' },
            { k: 'overlay', label: '底部渐变', type: 'boolean', def: 'false', desc: '为 true 时加黑色渐变，便于白字' },
            { k: 'link', label: '点击跳转', type: 'string', def: '无', desc: '点击图片打开的详情 URL' },
            { k: 'alt', label: '替代文本', type: 'string', def: '空', desc: '图片加载失败/无障碍' },
            { k: 'lazy', label: '懒加载', type: 'boolean', def: 'true', desc: 'false 时立即加载' },
            { k: 'width', label: '宽度', type: 'string', def: '100%', range: 'full/half/third', desc: '半宽/三分之一宽' },
            { k: 'mt/mb', label: '上下外边距', type: 'number', def: '0/10', range: '0–80', desc: 'px' },
            { k: 'padding', label: '内边距', type: 'number', def: '0', range: '0–40', desc: 'px' }
          ],
          min: { type: 'image', url: 'https://example.com/cover.jpg' },
          full: { type: 'image', url: 'https://example.com/cover.jpg', ratio: 1.6, radius: 12, fit: 'cover', position: 'center', border: 1, borderColor: '#333', shadow: 'md', caption: '封面', captionPos: 'below', overlay: true, link: 'https://example.com/detail/1', alt: '封面' },
          notes: ['ratio 与 height 同时存在时，height 优先。', '圆角上限 40px，超过按 40 处理。']
        },
        {
          name: '🔠 标题', type: 'title',
          desc: '详情/分区标题，按字号层级显示。',
          req: [{ k: 'text', label: '标题文字', type: 'string', desc: '必填，纯文本（不支持 HTML）' }],
          opt: [
            { k: 'size', label: '字号', type: 'string', def: 'lg', range: 'xl/lg/md/sm', desc: 'xl 最大，sm 最小' },
            { k: 'color', label: '颜色', type: 'string', def: '主题色', range: '#hex', desc: '例如 #FF5A3C；留空用主题文字色' }
          ],
          min: { type: 'title', text: '标题文字' },
          full: { type: 'title', text: '标题文字', size: 'xl', color: '#FF5A3C' },
          notes: ['text 中的换行会保留。']
        },
        {
          name: '📝 正文', type: 'text',
          desc: '多行正文，可弱化颜色或限制显示行数。',
          req: [{ k: 'text', label: '正文内容', type: 'string', desc: '必填，纯文本；换行用 \\n' }],
          opt: [
            { k: 'muted', label: '弱化', type: 'boolean', def: 'false', range: 'true/false', desc: 'true 使用次要文字颜色' },
            { k: 'lines', label: '最大行数', type: 'number', def: '3', range: '1–12', desc: '超出后省略号截断' }
          ],
          min: { type: 'text', text: '这里是一段简介' },
          full: { type: 'text', text: '这里是一段简介，可以换行。', muted: false, lines: 4 },
          notes: []
        },
        {
          name: '🏷 标签', type: 'chips',
          desc: '一组圆角小标签，适合分类/属性。',
          req: [{ k: 'items', label: '标签数组', type: 'array', desc: '必填；元素是字符串，或 {"text":"..."}' }],
          opt: [],
          min: { type: 'chips', items: ['标签1', '标签2'] },
          full: { type: 'chips', items: ['标签1', '标签2', '标签3'] },
          notes: ['items 最多建议 12 个，超出自动换行。']
        },
        {
          name: '▦ 两列网格', type: 'grid',
          desc: '把子组件按列排列，子项放在 items 数组里。',
          req: [{ k: 'items', label: '子组件', type: 'array', desc: '必填；每个元素也是组件对象（image/title/text/...）' }],
          opt: [
            { k: 'cols', label: '列数', type: 'number', def: '2', range: '1–6', desc: '手机竖屏建议 2–3' },
            { k: 'gap', label: '间距', type: 'number', def: '8', range: '0–40', desc: '子项之间的间距，单位 px' }
          ],
          min: { type: 'grid', cols: 2, items: [{ type: 'image', url: 'https://example.com/a.jpg' }, { type: 'image', url: 'https://example.com/b.jpg' }] },
          full: { type: 'grid', cols: 2, gap: 10, items: [
            { type: 'image', url: 'https://example.com/a.jpg', ratio: 1, radius: 20 },
            { type: 'title', text: '子标题' }
          ] },
          notes: ['items 里可以继续嵌套 row/grid。']
        },
        {
          name: '↔ 横排', type: 'row',
          desc: '子组件横向平均排列，适合封面+文字。',
          req: [{ k: 'items', label: '子组件', type: 'array', desc: '必填；横向排列的组件数组' }],
          opt: [{ k: 'gap', label: '间距', type: 'number', def: '8', range: '0–40', desc: '子项间距 px' }],
          min: { type: 'row', items: [{ type: 'image', url: 'https://example.com/a.jpg' }, { type: 'text', text: '说明' }] },
          full: { type: 'row', gap: 10, items: [{ type: 'image', url: 'https://example.com/a.jpg', ratio: 1 }, { type: 'text', text: '说明文字' }] },
          notes: ['子项平均分宽度；图片建议设 ratio=1。']
        },
        {
          name: '➖ 分隔线', type: 'divider',
          desc: '一条 1px 分隔线。',
          req: [], opt: [],
          min: { type: 'divider' }, full: { type: 'divider' },
          notes: ['上下自带间距，无需再写 spacer。']
        },
        {
          name: '⬍ 空白间距', type: 'spacer',
          desc: '插入一段固定高度的空白。',
          req: [],
          opt: [{ k: 'height', label: '高度', type: 'number', def: '12', range: '0–200', desc: '单位 px' }],
          min: { type: 'spacer' }, full: { type: 'spacer', height: 24 },
          notes: []
        },
        {
          name: '🏅 徽章', type: 'badge',
          desc: '小号胶囊标签，适合评分/年份/状态。',
          req: [{ k: 'text', label: '文字', type: 'string', desc: '必填' }],
          opt: [],
          min: { type: 'badge', text: '评分 9.0' }, full: { type: 'badge', text: '2026' },
          notes: []
        },
        {
          name: '▶ 按钮', type: 'button',
          desc: '主/次按钮；可触发播放，或跳转到详情地址。',
          req: [],
          opt: [
            { k: 'text', label: '按钮文字', type: 'string', def: '打开', desc: '显示在按钮上的文字' },
            { k: 'style', label: '样式', type: 'string', def: 'ghost', range: 'pri/ghost', desc: 'pri 主按钮（橙），ghost 次按钮' },
            { k: 'action', label: '动作', type: 'string', def: '无', range: 'play', desc: 'play 表示立即播放当前详情' },
            { k: 'url', label: '跳转地址', type: 'string', def: '无', desc: '非 play 时点击打开的详情 URL' }
          ],
          min: { type: 'button', text: '▶ 播放', style: 'pri', action: 'play' },
          full: { type: 'button', text: '打开链接', style: 'ghost', url: 'https://example.com/detail/1' },
          notes: ['action=play 时忽略 url。', 'url 是站内详情地址时按详情页打开。']
        },
        {
          name: '👤 头像', type: 'avatar',
          desc: '圆形/圆角头像，可带描边和点击跳转。',
          req: [],
          opt: [
            { k: 'url', label: '头像地址', type: 'string', def: '无', desc: '为空时显示 fallback 文字' },
            { k: 'size', label: '尺寸', type: 'number', def: '48', range: '20–120', desc: '宽高相等，px' },
            { k: 'radius', label: '圆角', type: 'number', def: '999', range: '0–60', desc: '999 为圆形' },
            { k: 'fallback', label: '占位文字', type: 'string', def: '?', desc: '最多显示 2 个字' },
            { k: 'ring', label: '描边', type: 'boolean', def: 'false', desc: '主题色 2px 外圈' },
            { k: 'link', label: '点击跳转', type: 'string', def: '无', desc: '详情 URL' }
          ],
          min: { type: 'avatar', url: 'https://example.com/avatar.jpg' },
          full: { type: 'avatar', url: 'https://example.com/avatar.jpg', size: 56, ring: true, fallback: '用', link: 'https://example.com/u/1' },
          notes: ['url 为空时显示 fallback 文字。']
        },
        {
          name: '🌄 头图', type: 'hero',
          desc: '大图 + 标题/简介的头部横幅，可点击。',
          req: [{ k: 'url', label: '图片地址', type: 'string', desc: '必填' }],
          opt: [
            { k: 'title', label: '标题', type: 'string', def: '无', desc: '图片上的大标题' },
            { k: 'desc', label: '简介', type: 'string', def: '无', desc: '最多两行' },
            { k: 'height', label: '高度', type: 'number', def: '200', range: '100–600', desc: 'px' },
            { k: 'link', label: '点击跳转', type: 'string', def: '无', desc: '详情 URL' }
          ],
          min: { type: 'hero', url: 'https://example.com/hero.jpg' },
          full: { type: 'hero', url: 'https://example.com/hero.jpg', title: '标题', desc: '简介文字', height: 220, link: 'https://example.com/detail/1' },
          notes: ['文字自动带底部渐变。']
        },
        {
          name: '📊 键值信息', type: 'meta',
          desc: '两列/多列“标签: 值”信息块。',
          req: [{ k: 'items', label: '信息数组', type: 'array', desc: '必填；[{label,value}]' }],
          opt: [{ k: 'cols', label: '列数', type: 'number', def: '2', range: '1–4', desc: '每行几个' }],
          min: { type: 'meta', items: [{ label: '作者', value: '未知' }, { label: '年份', value: '2026' }] },
          full: { type: 'meta', cols: 2, items: [{ label: '评分', value: '9.0' }, { label: '时长', value: '120 分钟' }, { label: '地区', value: '日本' }] },
          notes: []
        },
        {
          name: '📈 数据统计', type: 'stats',
          desc: '大数字 + 单位的统计卡片组。',
          req: [{ k: 'items', label: '统计数组', type: 'array', desc: '必填；[{label,value,unit}]' }],
          opt: [{ k: 'cols', label: '列数', type: 'number', def: '3', range: '1–4', desc: '每行几个' }],
          min: { type: 'stats', items: [{ label: '播放', value: 1234 }, { label: '收藏', value: 56 }] },
          full: { type: 'stats', cols: 3, items: [{ label: '播放', value: '12.3', unit: '万' }, { label: '评分', value: '9.0' }, { label: '集数', value: 14 }] },
          notes: []
        },
        {
          name: '▰ 进度条', type: 'progress',
          desc: '带标签和百分比的进度条。',
          req: [{ k: 'value', label: '当前值', type: 'number', desc: '必填' }],
          opt: [
            { k: 'max', label: '最大值', type: 'number', def: '100', desc: 'value/max 计算百分比' },
            { k: 'label', label: '标签', type: 'string', def: '无', desc: '左侧文字' },
            { k: 'color', label: '颜色', type: 'string', def: '主题橙', desc: '#hex/rgb()' },
            { k: 'height', label: '粗细', type: 'number', def: '6', range: '2–20', desc: 'px' },
            { k: 'showValue', label: '显示百分比', type: 'boolean', def: 'true', desc: '右侧数值' }
          ],
          min: { type: 'progress', value: 60 },
          full: { type: 'progress', value: 7, max: 14, label: '已看 7 集', color: '#FF5A3C', height: 8 },
          notes: []
        },
        {
          name: '⭐ 评分', type: 'rating',
          desc: '五星评分（支持自定义星数）。',
          req: [{ k: 'value', label: '评分', type: 'number', desc: '必填，0–max' }],
          opt: [
            { k: 'max', label: '星数', type: 'number', def: '5', range: '1–10', desc: '总星数' },
            { k: 'color', label: '颜色', type: 'string', def: '#f5a524', desc: '星星颜色' },
            { k: 'showValue', label: '显示数值', type: 'boolean', def: 'true', desc: '右侧数字' }
          ],
          min: { type: 'rating', value: 4.5 },
          full: { type: 'rating', value: 4.5, max: 5, color: '#f5a524' },
          notes: ['星星按四舍五入点亮。']
        },
        {
          name: '💡 提示条', type: 'notice',
          desc: 'info/warn/err/ok 四种状态的提示条。',
          req: [{ k: 'text', label: '文字', type: 'string', desc: '必填' }],
          opt: [
            { k: 'kind', label: '类型', type: 'string', def: 'info', range: 'info/warn/err/ok', desc: '颜色与语义' },
            { k: 'icon', label: '图标', type: 'string', def: '无', desc: 'emoji' }
          ],
          min: { type: 'notice', text: '这是一条提示' },
          full: { type: 'notice', text: '资源来自网络，仅供学习', kind: 'warn', icon: '⚠️' },
          notes: []
        },
        {
          name: '🔗 链接行', type: 'link',
          desc: '一行可点击链接，右侧箭头。',
          req: [{ k: 'url', label: '链接地址', type: 'string', desc: '必填' }],
          opt: [{ k: 'text', label: '显示文字', type: 'string', def: 'URL', desc: '为空时显示 URL' }, { k: 'icon', label: '图标', type: 'string', def: '↗', desc: 'emoji' }],
          min: { type: 'link', url: 'https://example.com' },
          full: { type: 'link', text: '打开原站', url: 'https://example.com', icon: '🌐' },
          notes: []
        },
        {
          name: '📃 列表', type: 'list',
          desc: '带封面/标题/描述的列表项。',
          req: [{ k: 'items', label: '列表项', type: 'array', desc: '必填；[{title,desc,pic,url}]' }],
          opt: [],
          min: { type: 'list', items: [{ title: '项目一', desc: '描述', url: 'https://example.com/1' }] },
          full: { type: 'list', items: [
            { title: '项目一', desc: '描述一', pic: 'https://example.com/1.jpg', url: 'https://example.com/1' },
            { title: '项目二', desc: '描述二', url: 'https://example.com/2' }
          ] },
          notes: ['有 url 的项可点击。']
        },
        {
          name: '🖼 图集', type: 'gallery',
          desc: '九宫格图片，可设置列数/间距/圆角。',
          req: [{ k: 'items', label: '图片数组', type: 'array', desc: '必填；字符串 URL 或 {url,link}' }],
          opt: [
            { k: 'cols', label: '列数', type: 'number', def: '3', range: '1–6', desc: '每行几张' },
            { k: 'gap', label: '间距', type: 'number', def: '6', range: '0–30', desc: 'px' },
            { k: 'radius', label: '圆角', type: 'number', def: '8', range: '0–40', desc: 'px' },
            { k: 'ratio', label: '单图比例', type: 'number', def: '1', range: '0.3–4', desc: '宽/高' }
          ],
          min: { type: 'gallery', items: ['https://example.com/1.jpg', 'https://example.com/2.jpg'] },
          full: { type: 'gallery', cols: 3, gap: 8, radius: 10, ratio: 1, items: ['https://example.com/1.jpg', 'https://example.com/2.jpg', 'https://example.com/3.jpg'] },
          notes: []
        },
        {
          name: '❝ 引用', type: 'quote',
          desc: '带左边线的引用块，可附作者。',
          req: [{ k: 'text', label: '引用文字', type: 'string', desc: '必填' }],
          opt: [{ k: 'author', label: '作者/来源', type: 'string', def: '无', desc: '显示在右下' }],
          min: { type: 'quote', text: '一句话引用' },
          full: { type: 'quote', text: '一句话引用', author: '来源' },
          notes: []
        },
        {
          name: '📚 分区', type: 'section',
          desc: '标题 + 子组件的分组容器。',
          req: [{ k: 'title', label: '分区标题', type: 'string', desc: '必填' }, { k: 'items', label: '子组件', type: 'array', desc: '必填' }],
          opt: [{ k: 'more', label: '右侧文字', type: 'string', def: '无', desc: '如“更多”' }],
          min: { type: 'section', title: '分区', items: [{ type: 'text', text: '内容' }] },
          full: { type: 'section', title: '推荐', more: '更多', items: [{ type: 'title', text: '子标题' }, { type: 'text', text: '内容' }] },
          notes: []
        }
      ];

      function showHelp(def) {
        const prow = (x, opt) => {
          const meta = [x.type];
          if (opt) meta.push('默认 ' + x.def);
          if (x.range) meta.push(x.range);
          return '<div class="row"><div class="t">' +
            '<div class="nm"><span class="mono">' + esc(x.k) + '</span> <span class="tag">' + esc(x.label) + '</span></div>' +
            '<div class="ds">' + esc(meta.join(' · ')) + '</div>' +
            '<div class="ds">' + esc(x.desc) + '</div></div></div>';
        };
        const min = pretty(def.min), full = pretty(def.full);
        let h = '<div class="d1-pad"><div class="d1-sheet-h">' + esc(def.name) + ' · ' + esc(def.type) + '</div>' +
          '<div class="d1-note">' + esc(def.desc) + '</div>' +
          '<div class="d1-note"><b>放在哪</b>：<span class="mono">detail.blocks</span> 数组中的一项；多个组件按数组顺序渲染。</div>' +
          '<div class="d1-note"><b>所有组件通用</b>：<span class="mono">mt mb padding bg border borderColor radius shadow width align</span>（宽度 full/half/third，对齐 left/center/right）。</div>' +
          '<div class="st-grp">必填参数</div>' +
          (def.req.length ? def.req.map(x => prow(x, false)).join('') : '<div class="ms-empty">无（全部可选）</div>') +
          '<div class="st-grp">可选参数 / 默认值</div>' +
          (def.opt.length ? def.opt.map(x => prow(x, true)).join('') : '<div class="ms-empty">无</div>') +
          (def.notes && def.notes.length ? '<div class="st-grp">说明</div>' +
            def.notes.map(n => '<div class="d1-note">· ' + esc(n) + '</div>').join('') : '') +
          '<div class="st-grp">最小示例（' + (py ? 'Python dict' : 'JS 对象') + '）</div>' +
          '<pre class="d1-codebox d1-codebox-pre">' + esc(min) + '</pre>' +
          '<div class="st-grp">完整示例</div>' +
          '<pre class="d1-codebox d1-codebox-pre">' + esc(full) + '</pre>' +
          '<div class="d1-steprow"><button class="btn ghost" data-hc>关闭</button>' +
          '<button class="btn pri" data-hi>插入完整示例</button></div></div>';
        UI.sheet(h, {
          onOpen: function (pb) {
            $('[data-hc]', pb).onclick = function () { UI.closeSheet() };
            $('[data-hi]', pb).onclick = function () {
              try { ceEd.insert('\n' + full + ','); } catch (e) { UI.toast('插入失败'); return }
              UI.closeSheet(); setDirty(true);
            };
          }
        });
      }

      let h = '<div class="d1-pad"><div class="d1-sheet-h">组件库（插入到 detail.blocks）</div>' +
        '<div class="d1-note">轻点插入完整示例；<b>长按</b>查看参数：必填、可选默认值、中文说明和最小/完整示例。JS 对象与 Python dict 字段一致。</div>' +
        '<div class="rows">';
      for (let i = 0; i < defs.length; i++) {
        h += '<div class="row tap" data-blk="' + i + '"><div class="t"><div class="nm">' + defs[i].name +
          '</div><div class="ds">' + esc(defs[i].desc) + '</div></div><div class="arw">＋</div></div>';
      }
      h += '</div></div>';
      UI.sheet(h, {
        onOpen: function (pb) {
          $$('[data-blk]', pb).forEach(function (el) {
            const def = defs[+el.dataset.blk];
            let timer = null, moved = false, down = false;
            const cancel = function () { if (timer) clearTimeout(timer); timer = null };
            el.addEventListener('pointerdown', function (e) {
              down = true; moved = false;
              el._sx = e.clientX; el._sy = e.clientY;
              if (e.preventDefault) e.preventDefault();
              timer = setTimeout(function () {
                timer = null; el._lpAt = Date.now(); showHelp(def);
              }, 550);
            });
            el.addEventListener('pointermove', function (e) {
              if (!down) return;
              if (Math.abs(e.clientX - el._sx) > 10 || Math.abs(e.clientY - el._sy) > 10) {
                moved = true; cancel();
              }
            });
            el.addEventListener('pointerup', function () { down = false; cancel() });
            el.addEventListener('pointercancel', function () { down = false; cancel() });
            el.onclick = function () {
              if (el._lpAt && Date.now() - el._lpAt < 900) return;
              try { ceEd.insert('\n' + pretty(def.full) + ','); } catch (e) { UI.toast('插入失败'); return }
              UI.closeSheet(); setDirty(true);
            };
          });
        }
      });
    }
    function check() {
      hideResult();
      if (type === 'rule' && mode === 'form') {
        const r = buildRuleJSON();
        const l = r.list || {};
        if (!l.item || !l.url) {
          showErr('规则不完整：至少需要「每一项」和「链接」两个选择器');
          return;
        }
        showErr('');
        UI.toast('语法通过');
        return;
      }
      if (type === 'py') {
        if (!window.Py || !window.Py.available()) {
          showErr('Python 运行时未内置（安装 with-python 包后可用）');
          return;
        }
        showErr('');
        window.Py.check(src).then(r => {
          if (r.ok) { showErr(''); UI.toast('语法通过'); }
          else showErr('Python 语法错误：' + (r.error || r.err || '未知'));
        });
        return;
      }
      if (type === 'rule') {
        try { JSON.parse(src) } catch (e) { showErr('规则 JSON 解析失败：' + e.message); return }
        showErr('');
        UI.toast('语法通过');
        return;
      }
      try {
        Engine.compile(src);
        showErr('');
        UI.toast('语法通过');
      } catch (e) {
        showErr(e.message);
      }
    }

    function save(silent) {
      if (ceEd && type !== 'rule') { files[activeFile] = ceEd.getValue(); src = files[activeFile]; }
      let text = (type === 'rule') ? src : (files[entry] || '');
      if (type === 'rule' && mode === 'form') text = JSON.stringify(buildRuleJSON(), null, 2);
      if (!String(text || '').trim()) { showErr('脚本为空，无法保存'); return }
      if (type === 'js') {
        try {
          if (files && Object.keys(files).length > 1) Engine.compileBundle(files, entry);
          else Engine.compile(text);
        } catch (e) { showErr('保存失败：' + e.message); return }
      }
      if (type === 'py' && !/def\s+parse\s*\(/.test(text)) {
        showErr('保存失败：入口文件缺少 parse(url, html) 函数');
        return;
      }
      const recBase = (type === 'rule') ? { script: text } : { script: text, files: files, entry: entry };
      try { DB.saveSite(Object.assign({ id: id }, recBase)) } catch (e) { showErr('保存失败：' + e.message); return }
      if (draftSite) {
        const rec = Object.assign({}, draftSite, recBase, { enabled: true });
        try { DB.saveSite(rec) } catch (e) { showErr('保存失败：' + e.message); return }
        if (type === 'py' && window.Py && window.Py.available()) {
          if (window.Py.putFiles) window.Py.putFiles(id, files, entry).catch(function () { });
          else window.Py.put(id, text).catch(function () { });
        }
        Engine.invalidate(id);
        App.siteId = id;
        DB._set('lastSite', id);
        UI.toast('已保存并启用');
        App.home();
        App.setTab('home');
        return;
      }
      /* py 站点：把源码落盘到 filesDir/py，引擎执行时用最新版 */
      if (type === 'py' && window.Py && window.Py.available()) {
        if (window.Py.putFiles) window.Py.putFiles(id, files, entry).then(function (w) { if (w && !w.ok) showErr('保存到 Python 目录失败：' + (w.err || '')) });
        else window.Py.put(id, text).then(function (w) { if (!w.ok) showErr('保存到 Python 目录失败：' + (w.err || '')) });
      }
      Engine.invalidate(id);
      src = text;
      dirtyFiles[activeFile] = false;
      Object.keys(dirtyFiles).forEach(function (k) { delete dirtyFiles[k] });
      renderStrip();
      if (type === 'rule' && mode === 'form') {
        const r = ruleFromScript(text);
        if (!r.error) rule = r;
      }
      setDirty(false);
      showErr('');
      if (!silent) UI.toast('已保存，回浏览页刷新生效');
    }

    function safeHome() {
      let h = '';
      if (type === 'js') {
        try {
          const mod = Engine.compile(src);
          if (mod && typeof mod.home === 'function') h = mod.home();
        } catch (e) { }
      }
      if (!h) {
        try { h = Engine.homeUrl(id) } catch (e) { }
      }
      return h || site.site || '';
    }

    async function runRulePreview(r, home) {
      if (!Net.native() || navigator.onLine === false) {
        setResult('<div class="d1-note">' +
          (navigator.onLine === false ? '网络不可用' : '当前没有 Java 网络桥（桌面预览）') +
          '，未做真实抓取，因此没有运行规则预览。</div>', true);
        return;
      }
      setResult('<div class="d1-note">正在抓取 ' + esc(home) + ' …</div>', true);
      let html;
      try { html = await Net.get(home, { site: id }) } catch (e) {
        if (!killed) showRunError('抓取失败：' + e.message + '\n提示：example.com 需在设置里配置代理或 DoH');
        return;
      }
      if (killed) return;
      const t0 = Date.now();
      const out = previewRule(r, html, home);
      const ms = Date.now() - t0;
      if (out.error) { showRunError(out.error); return }
      const titles = out.cards.slice(0, 3).map(function (c, i) { return (i + 1) + '. ' + (c.title || '(无标题)') });
      setResult('<div class="d1-okline">✓ 前端预览抓到 ' + out.cards.length + ' 条 · 耗时 ' + ms + 'ms</div>' +
        '<div class="d1-test-b">' + titles.map(function (t) { return '<div class="d1-test-row">' + esc(t) + '</div>' }).join('') + '</div>' +
        '<div class="d1-note">这里用浏览器 CSS 选择器预览（与 App 内规则执行器同源）。编码按 UTF-8 解码，GBK 站点会乱码。</div>', true);
    }

    async function run() {
      hideResult();
      showErr('');
      if (type === 'py') {
        if (!window.Py || !window.Py.available()) { showErr('Python 运行时未内置（安装 with-python 包后可用）'); return }
        const pyHome = safeHome() || site.site || '';
        if (!pyHome) { showErr('缺少站点地址，无法测试'); return }
        setResult('<div class="d1-note">正在抓取 ' + esc(pyHome) + ' …</div>', true);
        let pyHtml = '';
        try { pyHtml = await Net.get(pyHome, { site: id }) } catch (e) { showRunError('抓取失败：' + e.message); return }
        if (killed) return;
        const t0py = Date.now();
        setResult('<div class="d1-note">Python 执行中…</div>', true);
        const res = await window.Py.run(src, pyHome, pyHtml);
        if (killed) return;
        if (res.ok) showJson(res.data, 'Python · 抓取 ' + pyHtml.length + 'B · 解析 ' + (Date.now() - t0py) + 'ms');
        else showRunError('Python 执行失败：' + res.err + (res.trace ? '\n' + String(res.trace).split('\n').slice(0, 6).join('\n') : ''));
        return;
      }
      const home = type === 'rule' ? (site.site || '') : safeHome();
      if (!home) { showErr('缺少站点地址，无法测试'); return }

      if (type === 'rule') {
        let r = null;
        if (mode === 'form') r = buildRuleJSON();
        else {
          const parsed = ruleFromScript(src);
          if (!parsed.error) r = parsed;
        }
        if (!r) { showErr('规则 JSON 无法解析，先修正后再测试'); return }
        await runRulePreview(r, home);
        return;
      }

      /* js：当前脚本（未保存也行）→ 真实抓取 → parse */
      let mod;
      try { mod = Engine.compile(src) } catch (e) { showErr('编译失败：' + e.message); return }
      if (!Net.native() || navigator.onLine === false) {
        setResult('<div class="d1-note">' +
          (navigator.onLine === false ? '网络不可用' : '当前没有 Java 网络桥（桌面预览）') +
          '，未做真实抓取，因此没有执行 parse。语法检查已通过。\n' +
          '请在 App 内联网后重试；离线自测可用电脑上的 fixtures/home.html 传给 parse(url, html)。</div>', true);
        return;
      }
      setResult('<div class="d1-note">正在抓取 ' + esc(home) + ' …</div>', true);
      const t0 = Date.now();
      let html;
      try {
        html = await Net.get(home, { site: id });
      } catch (e) {
        if (!killed) showRunError('抓取失败：' + e.message + '\n提示：example.com 需在设置里配置代理或 DoH');
        return;
      }
      if (killed) return;
      try {
        const t1 = Date.now();
        const data = await mod.parse(home, html);
        if (killed) return;
        showJson(data, '抓取 ' + html.length + 'B · 解析 ' + (Date.now() - t1) + 'ms · 总 ' + (Date.now() - t0) + 'ms');
      } catch (e) {
        if (killed) return;
        showRunError('parse 执行失败：' + e.message +
          (e.stack ? '\n' + String(e.stack).split('\n').slice(0, 4).join('\n') : ''));
      }
    }

    function toTerminal() {
      const home = safeHome() || site.site || '';
      let prefill;
      if (type === 'py') {
        prefill = 'python';
      } else if (type === 'rule') {
        prefill = 'rou parse ' + id + ' ' + home;
      } else {
        prefill = 'rou parse ' + id + ' ' + home;
      }
      App.go('terminal', { prefill: prefill });
    }

    const st = curStack();
    if (st) st.cleanup = function () {
      killed = true; clearTimeout(saveTimer);
      window.__editGuard = null;
      if (ceEd) { try { ceEd.destroy() } catch (e) { } ceEd = null; }
    };

    renderMode();
    renderStrip();
    if (initRuleError) showErr(initRuleError);
    return Promise.resolve();
  };

  /* ================= P-06 脚本详情 ================= */
;
})();
