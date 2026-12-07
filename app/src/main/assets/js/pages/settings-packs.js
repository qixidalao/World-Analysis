(function () {

  function renderSettingsPacks(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '扩展包' }));
    var body = Kit.el('div');
    root.appendChild(body);

    function packRow(p) {
      var m = p.manifest || {};
      var con = m.contributes || {};
      var tags = [];
      if (con.syntax) tags.push('语法 ' + con.syntax.join('/'));
      if (con.components) tags.push('组件 ' + con.components.join('/'));
      if (con.parsers) tags.push('解析器');
      if (con.themes) tags.push('主题 ' + con.themes.join('/'));
      if (con.pages) tags.push('页面 ' + con.pages.join('/'));
      if (con.layouts) tags.push('布局 ' + con.layouts.join('/'));
      if (m.permissions && m.permissions.length) tags.push('权限 ' + m.permissions.join('/'));

      var r = Kit.row({
        title: (m.name || p.id) + '  v' + (m.version || ''),
        desc: (tags.join(' · ') || '无贡献点') + ' · ' + p.id
      });
      var sw = Kit.el('div', 'switch' + (p.enabled ? ' on' : ''));
      sw.appendChild(Kit.el('i'));
      sw.addEventListener('click', function (e) {
        e.stopPropagation();
        var res = Packs.setEnabled(p.id, !p.enabled);
        UI.toast(res.ok ? '已更新，重启编辑器或页面后生效' : (res.err || '失败'));
        draw();
      });
      r.appendChild(sw);
      if (!p.builtin) {
        var del = Kit.el('div', 'arw', { text: '🗑' });
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          UI.dialog({
            title: '删除扩展包', msg: '删除后其语法/组件不再可用。', danger: true, okText: '删除',
            onOk: function () {
              var res = Packs.remove(p.id);
              UI.toast(res.ok ? '已删除' : (res.err || '失败'));
              draw();
            }
          });
        });
        r.appendChild(del);
      }
      return r;
    }

    function openInstall() {
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">安装扩展包</div>' +
        '<div class="d1-note">粘贴 {"manifest":{...},"code":"..."}。manifest 必须有 id/version/engines.jiexi/contributes。</div>' +
        '<input class="input" data-pack-url placeholder="https://example.com/pack.json">' +
        '<div class="d1-steprow"><button class="btn ghost" data-pack-fetch>从 URL 拉取</button></div>' +
        '<textarea class="input" rows="8" data-pack-json placeholder="{&quot;manifest&quot;:{...},&quot;code&quot;:&quot;...&quot;}"></textarea>' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>安装</button></div></div>', {
        onOpen: function (pb) {
          $('[data-c]', pb).onclick = function () { UI.closeSheet(); };
          var pf = $('[data-pack-fetch]', pb);
          if (pf) pf.onclick = function () {
            var u = String($('[data-pack-url]', pb).value || '').trim();
            if (!/^https?:\/\//i.test(u)) { UI.toast('请输入 http(s) URL'); return; }
            UI.toast('正在拉取…');
            Promise.resolve(Net.request('GET', u)).then(function (r) {
              if (!r || (r.status && r.status >= 400)) { UI.toast('拉取失败'); return; }
              $('[data-pack-json]', pb).value = r.txt || r.text || '';
              UI.toast('已拉取，确认后点安装');
            }, function (e) { UI.toast('拉取失败：' + (e.message || e)); });
          };
          $('[data-ok]', pb).onclick = function () {
            var obj;
            try { obj = JSON.parse($('[data-pack-json]', pb).value || '{}'); } catch (e) { UI.toast('JSON 解析失败'); return; }
            function installNow() {
              var r = Packs.install(obj);
              if (!r.ok) { UI.toast(r.err || '安装失败'); return; }
              UI.closeSheet(); UI.toast(r.upgraded ? '已升级' : '已安装'); draw();
            }
            var perms = (obj.manifest && obj.manifest.permissions) || [];
            if (!perms.length) { installNow(); return; }
            UI.sheet('<div class="st-grp">权限确认</div><div class="st-note">扩展包声明了以下权限，安装后代码仍与 App 同上下文：</div>' +
              '<div class="rows">' + perms.map(function (p) {
                return '<div class="row"><div class="t"><div class="nm mono">' + esc(String(p)) + '</div></div></div>';
              }).join('') + '</div>' +
              '<div class="btn-row"><button class="btn ghost" data-pc>取消</button><button class="btn" data-pi>确认安装</button></div>', {
              onOpen: function (p2) {
                $('[data-pc]', p2).onclick = function () { UI.closeSheet(); };
                $('[data-pi]', p2).onclick = function () { installNow(); };
              }
            });
          };
        }
      });
    }

    function draw() {
      body.innerHTML = '';
      if (!window.Packs) {
        body.appendChild(Kit.el('div', 'st-note', { text: '扩展包管理器未加载' }));
        return;
      }
      var list = Packs.list();
      var builtin = list.filter(function (x) { return x.builtin; });
      var ins = list.filter(function (x) { return !x.builtin; });

      body.appendChild(Kit.el('div', 'st-note', {
        text: '扩展包基础版：目前开放语法/组件贡献点；JS 包与 App 同上下文，只安装可信来源。'
      }));
      body.appendChild(Kit.section('内置包'));
      var builtinRows = Kit.el('div', 'rows');
      builtin.forEach(function (p) { builtinRows.appendChild(packRow(p)); });
      body.appendChild(builtinRows);

      body.appendChild(Kit.section('已安装'));
      if (ins.length) {
        var insRows = Kit.el('div', 'rows');
        ins.forEach(function (p) { insRows.appendChild(packRow(p)); });
        body.appendChild(insRows);
      } else {
        body.appendChild(Kit.el('div', 'st-note', { text: '还没有第三方扩展包。' }));
      }

      body.appendChild(Kit.section('安装'));
      var installRow = Kit.row({
        title: '粘贴扩展包 JSON', desc: '{"manifest":{...},"code":"..."}；只接受可信来源',
        right: '›', onClick: openInstall
      });
      var installRows = Kit.el('div', 'rows');
      installRows.appendChild(installRow);
      body.appendChild(installRows);
      body.appendChild(Kit.el('div', 'st-note', {
        text: '核心版本 ' + Packs.core + ' · 已注册语法：' + ((Packs.languages() || []).join(', ') || '无')
      }));

      var themes = Packs.themes();
      if (themes.length) {
        var cur = (DB.cfg() || {}).themePack || '';
        body.appendChild(Kit.section('主题'));
        var themeRows = Kit.el('div', 'rows');
        themeRows.appendChild(Kit.row({
          title: '默认主题', desc: '取消扩展主题，恢复跟随外观设置', right: cur ? '应用' : '当前',
          onClick: function () { Packs.clearTheme(); UI.toast('已恢复默认主题'); draw(); }
        }));
        themes.forEach(function (t) {
          themeRows.appendChild(Kit.row({
            title: t.name, desc: '来自 ' + t.pack, right: cur === t.name ? '当前' : '应用',
            onClick: function () { Packs.applyTheme(t.name); UI.toast('主题已应用'); draw(); }
          }));
        });
        body.appendChild(themeRows);
      }

      var pgs = Packs.pages();
      if (pgs.length) {
        body.appendChild(Kit.section('页面'));
        var pageRows = Kit.el('div', 'rows');
        pgs.forEach(function (p) {
          pageRows.appendChild(Kit.row({
            title: p.title, desc: '来自 ' + p.pack, right: '›',
            onClick: function () { App.go(p.key); }
          }));
        });
        body.appendChild(pageRows);
      }
    }

    draw();
  }

  var page = function (root) {
    try { return renderSettingsPacks(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.packs'); } }); }
  };
  App.pages['settings.packs'] = page;
  if (window.Kernel) Kernel.registerPage('settings.packs', page);
})();
