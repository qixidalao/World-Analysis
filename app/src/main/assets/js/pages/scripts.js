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

;

  /* ================= P-06 脚本详情 ================= */
;
})();
