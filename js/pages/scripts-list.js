(function () {

  function renderScripts(root) {
    ensureStyles();
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '脚本管理' }));
    const body = Kit.el('div');
    root.appendChild(body);

    function addFoot() {
      body.appendChild(Kit.el('div', 'd1-foot', {
        html: '脚本 = 一个站点。启用后出现在主页站点卡。<br>长按脚本可导出源码或删除。'
      }));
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
        '<div class="row tap" data-m="export"><div class="t"><div class="nm">导出脚本源码</div><div class="ds">复制到剪贴板</div></div><div class="arw">⇩</div></div>' +
        '<div class="row tap" data-m="detail"><div class="t"><div class="nm">脚本详情</div><div class="ds">请求头 / UA / 网络 / 缓存</div></div><div class="arw">›</div></div>' +
        '<div class="row tap danger" data-m="del"><div class="t"><div class="nm">删除脚本</div><div class="ds">连缓存一起清除，不可恢复</div></div><div class="arw">›</div></div>' +
        '</div>',
        {
          onOpen: function (pb) {
            $$('[data-m]', pb).forEach(function (el) {
              el.onclick = function () {
                const m = el.dataset.m;
                UI.closeSheet();
                if (m === 'edit') { App.go('scriptEdit', { id: id }); return; }
                if (m === 'toggle') {
                  const on = s.enabled !== false;
                  App.siteSetEnabled(id, !on);
                  UI.toast(!on ? '已启用' : '已停用');
                  render();
                  return;
                }
                if (m === 'export') { copyText(sourceOf(s), '已复制'); return; }
                if (m === 'detail') { App.go('scriptDetail', { id: id }); return; }
                confirmDelete(id, s.name || id, render);
              };
            });
          }
        });
    }

    function siteNode(s) {
      const t = typeOf(s);
      const src = sourceOf(s);
      const lines = src ? src.split('\n').length : 0;
      const on = s.enabled !== false;

      const card = Kit.el('div', 'd1-si');
      card.dataset.id = s.id;
      card.appendChild(Kit.el('div', 'd1-si-ico', { text: s.icon || TYPE_ICON[t] }));
      const text = Kit.el('div', 'd1-si-t');
      text.appendChild(Kit.el('div', 'd1-si-n', { text: s.name || s.id }));
      text.appendChild(Kit.el('div', 'd1-si-m', {
        text: siteDomain(s.site) + ' · ' + lines + ' 行 · ' + TYPE_NAME[t] + (on ? '' : ' · 已停用')
      }));
      card.appendChild(text);

      const sw = Kit.el('div', 'switch' + (on ? ' on' : ''), { title: on ? '点击停用' : '点击启用' });
      sw.appendChild(Kit.el('i'));
      sw.addEventListener('click', function (e) {
        e.stopPropagation();
        App.siteToggle(s.id);
        const cur = (DB.site(s.id) || {}).enabled !== false;
        sw.classList.toggle('on', cur);
        UI.toast(cur ? '已启用' : '已停用');
      });
      card.appendChild(sw);

      const arw = Kit.el('div', 'd1-si-arw', { text: '›' });
      arw.addEventListener('click', function (e) {
        e.stopPropagation();
        App.go('scriptDetail', { id: s.id });
      });
      card.appendChild(arw);

      bindLongPress(card, function () { openMenu(s); });
      card.addEventListener('click', function () { App.go('scriptEdit', { id: s.id }); });
      return card;
    }

    function render() {
      let list;
      try { list = DB.sites() || []; } catch (e) {
        UI.state(body, 'error', { msg: '读取脚本失败：' + e.message, retry: render });
        return;
      }
      body.innerHTML = '';

      const acts = Kit.el('div', 'd1-acts');
      acts.appendChild(Kit.button({ label: '⤓ 导入', variant: 'ghost', onClick: function () { App.go('newscript', { import: true }); } }));
      acts.appendChild(Kit.button({ label: '＋ 新建', variant: 'pri', onClick: function () { App.go('newscript'); } }));
      body.appendChild(acts);

      if (!list.length) {
        const empty = Kit.el('div', 'empty');
        empty.innerHTML = '<div class="e-ico">📜</div><div class="e-tt">还没有脚本</div>' +
          '<div class="e-ds">脚本 = 一个站点。新建一个，启用后出现在主页站点卡。</div>';
        empty.appendChild(Kit.button({ label: '＋ 新建', variant: 'pri', onClick: function () { App.go('newscript'); } }));
        body.appendChild(empty);
        addFoot();
        return;
      }

      const wrap = Kit.el('div', 'd1-list');
      list.forEach(function (s) { wrap.appendChild(siteNode(s)); });
      body.appendChild(wrap);
      addFoot();
    }

    render();
    return Promise.resolve();
  }

  App.pages['scripts'] = function (root) {
    try { return renderScripts(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('scripts'); } }); }
  };
  if (window.Kernel) Kernel.registerPage('scripts', App.pages['scripts']);
})();
