(function () {
  const TYPE_NAME = { rule: 'RULE', js: 'JS', py: 'PY' };
  const TYPE_ICON = { rule: '📋', js: '📜', py: '🐍' };
  function renderScripts(root) {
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
  }
  App.pages['scripts'] = function (root) {
    try { return renderScripts(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('scripts'); } }); }
  };
})();
