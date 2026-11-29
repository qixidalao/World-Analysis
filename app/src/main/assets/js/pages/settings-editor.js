(function () {
  function renderSettingsEditor(root) {
    var c = DB.cfg(); var e = c.editor || {};
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '编辑器' }));
    var body = document.createElement('div');
    body.innerHTML = '<div class="st-grp">格式化</div><div class="rows">' +
      UI.row({ title: '缩进宽度', desc: '格式化与自动缩进使用', right: (e.indent || 2) + ' 空格', arrow: true, act: 'indent' }) +
      UI.switchRow({ title: '使用 Tab', desc: '关闭时使用空格', on: !!e.useTabs, act: 'tabs' }) +
      UI.switchRow({ title: '保存前格式化', desc: '按当前文件类型自动整理', on: !!e.formatOnSave, act: 'formatSave' }) +
      UI.switchRow({ title: '去除行尾空格', desc: '格式化时清理', on: e.trim !== false, act: 'trim' }) +
      '</div>' +
      '<div class="st-grp">语法</div><div class="rows">' +
      UI.row({ title: '自定义语法', desc: '扩展名 路 关键字 路 注释高亮', right: (window.Packs ? (Packs.syntaxes() || []).length : 0) + ' 个', arrow: true, act: 'syntax' }) +
      UI.row({ title: '语法配色', desc: '关键字 / 类型 / 字符串 / 注释', right: '调整', arrow: true, act: 'syncolor' }) +
      '</div>' +
      '<div class="st-note">格式化按当前文件类型执行：JSON 美化、JS/CSS/HTML 基础缩进、Python 规整空白。详细编辑器设置都在这里，不再占用工具栏。</div>';
    root.appendChild(body);
    $('[data-act=indent]', body).onclick = function () {
      var n = (e.indent || 2) === 2 ? 4 : 2;
      DB.setCfg({ editor: { indent: n } }); UI.toast('缩进已设为 ' + n + ' 空格'); renderSettingsEditor(root);
    };
    ['tabs', 'formatSave', 'trim'].forEach(function (k) {
      var el = $('[data-act=' + k + ']', body);
      if (!el) return;
      el.onclick = function () {
        var key = k === 'tabs' ? 'useTabs' : (k === 'formatSave' ? 'formatOnSave' : 'trim');
        var patch = {}; patch[key] = !e[key];
        if (k === 'trim') patch[key] = e.trim === false ? true : false;
        DB.setCfg({ editor: patch });
        renderSettingsEditor(root);
      };
    });
    var sy = $('[data-act=syntax]', body);
    if (sy) sy.onclick = function () { App.go('settings.ui'); };
    var sc = $('[data-act=syncolor]', body);
    if (sc) sc.onclick = function () { UI.openSyntaxColorSheet(); };
  }


  App.pages['settings.editor'] = function (root) {
    try { return renderSettingsEditor(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.editor'); } }); }
  };
})();
