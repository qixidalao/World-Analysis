(function () {

  function renderSettingsEditor(root) {
    const e = (DB.cfg().editor) || {};
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '编辑器' }));

    const body = Kit.el('div');
    const formatRows = Kit.el('div', 'rows');

    formatRows.appendChild(Kit.row({
      title: '缩进宽度',
      desc: '格式化与自动缩进使用',
      right: (e.indent || 2) + ' 空格',
      onClick: function () {
        const n = (e.indent || 2) === 2 ? 4 : 2;
        DB.setCfg({ editor: { indent: n } });
        Kit.toast('缩进已设为 ' + n + ' 空格');
        renderSettingsEditor(root);
      }
    }));

    formatRows.appendChild(Kit.switchRow({
      title: '使用 Tab',
      desc: '关闭时使用空格',
      on: !!e.useTabs,
      onChange: function (on) {
        DB.setCfg({ editor: { useTabs: on } });
        renderSettingsEditor(root);
      }
    }));

    formatRows.appendChild(Kit.switchRow({
      title: '保存前格式化',
      desc: '按当前文件类型自动整理',
      on: !!e.formatOnSave,
      onChange: function (on) {
        DB.setCfg({ editor: { formatOnSave: on } });
        renderSettingsEditor(root);
      }
    }));

    formatRows.appendChild(Kit.switchRow({
      title: '去除行尾空格',
      desc: '格式化时清理',
      on: e.trim !== false,
      onChange: function (on) {
        DB.setCfg({ editor: { trim: on } });
        renderSettingsEditor(root);
      }
    }));

    const syntaxRows = Kit.el('div', 'rows');
    syntaxRows.appendChild(Kit.row({
      title: '自定义语法',
      desc: '扩展名 · 关键字 · 注释高亮',
      right: (window.Packs ? (Packs.syntaxes() || []).length : 0) + ' 个',
      onClick: function () { App.go('settings.ui'); }
    }));
    syntaxRows.appendChild(Kit.row({
      title: '语法配色',
      desc: '关键字 / 类型 / 字符串 / 注释',
      right: '调整',
      onClick: function () { UI.openSyntaxColorSheet(); }
    }));

    body.appendChild(Kit.section('格式化'));
    body.appendChild(formatRows);
    body.appendChild(Kit.section('语法'));
    body.appendChild(syntaxRows);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '格式化按当前文件类型执行：JSON 美化、JS/CSS/HTML 基础缩进、Python 规整空白。详细编辑器设置都在这里，不再占用工具栏。'
    }));

    root.appendChild(body);
  }

  const page = function (root) {
    try { return renderSettingsEditor(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.editor'); } }); }
  };
  App.pages['settings.editor'] = page;
  if (window.Kernel) Kernel.registerPage('settings.editor', page);
})();
