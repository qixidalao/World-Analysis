(function () {
  var K = window.SettingsKit || {};


  function row(o) {
    return Kit.row(o);
  }

  function renderSettingsPy(root) {
    var pyOk = !!(window.Py && Py.available());
    var pi = pyOk ? (Py.info() || {}) : {};
    var ver = pyOk ? Py.versionText() : '';
    var py = DB.cfg().py || {};
    var autoMount = py.autoMount === false ? false : true;
    var installed = [];
    try {
      if (pyOk && window.Native && Native.pipList) {
        var pl = JSON.parse(Native.pipList() || '{}');
        installed = (pl && pl.packages) || [];
      }
    } catch (e) { }
    if (!installed.length) installed = DB.installed() || [];
    var userDir = (pi && pi.userDir) ? pi.userDir : 'files/py/';
    var plannedPath = [userDir, 'assets/python/'];
    var sysInfo = (pyOk && Py.sysPath) ? Py.sysPath() : null;
    var paths = (sysInfo && sysInfo.ok && Array.isArray(sysInfo.items) && sysInfo.items.length) ? sysInfo.items : plannedPath;

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: 'Python' }));

    var body = Kit.el('div');
    body.appendChild(Kit.el('div', 'st-note', {
      html: pyOk
        ? '<b>CPython ' + esc(ver) + ' 已内置</b>：可执行、语法检查、测试抓取；脚本保存在 ' + esc(userDir) + '。'
        : '<b>未接入</b>：当前 APK 没有打包 Python 运行时；仅记录配置，不能执行 Python 脚本。'
    }));

    body.appendChild(Kit.section('解释器'));
    var runRows = Kit.el('div', 'rows');
    runRows.appendChild(row({ title: '解释器信息', desc: pyOk ? 'ABI ' + (pi.abi || '') : '未内置 Python', right: pyOk ? ver : '未接入' }));
    runRows.appendChild(row({
      title: '模块管理', desc: pyOk ? '预编译模块 / 安装记录' : '安装记录来自 DB.installed，不是真实解释器',
      right: installed.length + ' 个', onClick: function () { K.goFirst(['module', 'modules'], '模块页未注册'); }
    }));
    runRows.appendChild(row({
      title: 'sys.path', desc: pyOk ? '当前解释器路径' : '未接入时不可用', right: paths.length + ' 项',
      onClick: function () {
        UI.sheet('<div class="st-grp">sys.path</div>' +
          '<div class="st-note">' + (pyOk ? '当前解释器路径。' : '解释器未接入，以下路径尚不可用。') + '</div>' +
          paths.map(function (p) {
            return '<div class="row"><div class="t"><div class="nm mono">' + esc(p) + '</div>' +
              '<div class="ds">' + (pyOk ? '可写' : '未挂载') + '</div></div></div>';
          }).join(''));
      }
    }));
    body.appendChild(runRows);

    body.appendChild(Kit.section('行为'));
    var behaviorRows = Kit.el('div', 'rows');
    behaviorRows.appendChild(Kit.switchRow({
      title: '自动挂载已装包',
      desc: pyOk ? '启动后自动加载已安装模块（可能增加启动时间）' : '解释器未接入，开关仅记录',
      on: autoMount,
      onChange: function (on) {
        DB.setCfg({ py: { autoMount: on } });
        Log.info('Python 自动挂载开关 ' + (on ? '开' : '关'));
        if (!pyOk) UI.toast('仅记录，Python 未接入');
      }
    }));
    behaviorRows.appendChild(row({ title: '脚本目录', desc: pyOk ? '多文件站点目录' : '未接入', right: userDir }));
    body.appendChild(behaviorRows);

    body.appendChild(Kit.section('危险操作'));
    var dangerRows = Kit.el('div', 'rows');
    dangerRows.appendChild(row({
      title: '重置解释器', desc: '清空 Python 相关配置（不影响站点与脚本）', right: '', arrow: true,
      onClick: function () {
        UI.dialog({
          title: '重置解释器',
          msg: '将清空 Python 相关配置（自动挂载、sys.path 记录），不影响站点、脚本、收藏与历史。',
          okText: '重置', cancelText: '取消', danger: true,
          onOk: function () {
            DB.setCfg({ py: { autoMount: true } });
            Log.ok('Python 配置已重置');
            UI.toast('已重置配置');
            App.refresh();
          }
        });
      }
    }));
    body.appendChild(dangerRows);

    body.appendChild(Kit.el('div', 'st-note', {
      text: pyOk ? 'Python 脚本通过 Chaquopy 在本地运行，不经过远程服务。' : '接入内置 Python 后，终端会切换 >>>，pip 才能真实安装模块。'
    }));
    root.appendChild(body);
  }

  App.pages['settings.py'] = function (root) {
    try { return renderSettingsPy(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.py'); } }); }
  };
  if (window.Kernel) Kernel.registerPage('settings.py', App.pages['settings.py']);
})();
