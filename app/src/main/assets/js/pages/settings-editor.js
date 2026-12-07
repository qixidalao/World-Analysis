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
      onClick: function () { openCustomSyntax(root); }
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

    function openCustomSyntax(pageRoot) {
      var list = (window.Packs && Packs.syntaxes()) || [];
      var listHtml = list.length ? list.map(function (s) {
        return '<div class="row"><div class="t"><div class="nm">' + esc(s.name) + '</div>' +
          '<div class="ds mono">.' + esc(s.exts) + ' · ' + esc((s.keywords || []).join(' ')) + '</div></div>' +
          '<button class="btn ghost" data-delsyn="' + esc(s.name) + '">删除</button></div>';
      }).join('') : '<div class="st-note">还没有自定义语法。</div>';
      UI.sheet('<div class="sheet-hd">自定义语法</div>' +
        '<div class="st-note">注册后，编辑器按扩展名自动启用关键字/注释高亮。关键字用空格或逗号分隔。</div>' +
        '<div class="rows">' + listHtml + '</div>' +
        '<div class="sh-grp">新增</div>' +
        '<div class="d1-pad">' +
        '<input class="input" data-syn-name placeholder="名称，例如 mylang">' +
        '<input class="input" data-syn-exts placeholder="扩展名，例如 my,myx">' +
        '<input class="input" data-syn-kw placeholder="关键字：if else return">' +
        '<input class="input" data-syn-types placeholder="类型：int str bool">' +
        '<input class="input" data-syn-consts placeholder="常量：true false null">' +
        '<input class="input" data-syn-fns placeholder="函数：print len open">' +
        '<input class="input" data-syn-line placeholder="行注释，例如 //">' +
        '<input class="input" data-syn-block placeholder="块注释，例如 /*,*/">' +
        '<button class="btn pri block" data-syn-save>保存语法</button></div>', {
        onOpen: function (pb) {
          $$('[data-delsyn]', pb).forEach(function (b) {
            b.onclick = function () {
              Packs.removeCustomSyntax(b.dataset.delsyn);
              UI.closeSheet();
              UI.toast('已删除');
              renderSettingsEditor(pageRoot);
            };
          });
          var sv = $('[data-syn-save]', pb);
          if (sv) sv.onclick = function () {
            var name = String($('[data-syn-name]', pb).value || '').trim();
            var exts = String($('[data-syn-exts]', pb).value || '').trim();
            if (!name || !exts) { UI.toast('名称和扩展名必填'); return; }
            var block = String($('[data-syn-block]', pb).value || '').split(',');
            var ok = Packs.addCustomSyntax({
              name: name,
              exts: exts,
              keywords: String($('[data-syn-kw]', pb).value || '').split(/[,\s]+/).filter(Boolean),
              types: String($('[data-syn-types]', pb).value || '').split(/[,\s]+/).filter(Boolean),
              constants: String($('[data-syn-consts]', pb).value || '').split(/[,\s]+/).filter(Boolean),
              functions: String($('[data-syn-fns]', pb).value || '').split(/[,\s]+/).filter(Boolean),
              lineComment: String($('[data-syn-line]', pb).value || '').trim(),
              blockComment: block.length === 2 && block[0].trim() ? [block[0].trim(), block[1].trim()] : null
            });
            UI.closeSheet();
            UI.toast(ok ? '语法已保存' : '保存失败');
            if (ok) renderSettingsEditor(pageRoot);
          };
        }
      });
    }

    root.appendChild(body);
  }

  const page = function (root) {
    try { return renderSettingsEditor(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.editor'); } }); }
  };
  App.pages['settings.editor'] = page;
  if (window.Kernel) Kernel.registerPage('settings.editor', page);
})();
