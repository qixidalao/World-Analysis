(function () {
  function renderSettingsPacks(root) {
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '扩展包' }));
    var body = document.createElement('div');
    root.appendChild(body);

    function draw() {
      if (!window.Packs) {
        body.innerHTML = UI.stateHTML('error', { msg: '扩展包管理器未加载' });
        return;
      }
      var list = Packs.list();
      var builtin = list.filter(function (x) { return x.builtin; });
      var ins = list.filter(function (x) { return !x.builtin; });
      var row = function (p) {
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
        return '<div class="row tap" data-pack="' + esc(p.id) + '">' +
          '<div class="t"><div class="nm">' + esc(m.name || p.id) + ' <span class="dim mono">v' + esc(m.version || '') + '</span></div>' +
          '<div class="ds">' + esc(tags.join(' · ') || '无贡献点') + ' · ' + esc(p.id) + '</div></div>' +
          '<div class="switch' + (p.enabled ? ' on' : '') + '" data-toggle="' + esc(p.id) + '"><i></i></div>' +
          (p.builtin ? '' : '<div class="arw" data-del="' + esc(p.id) + '">🗑</div>') + '</div>';
      };
      body.innerHTML = [
        '<div class="st-note">扩展包基础版：目前开放语法/组件贡献点；JS 包与 App 同上下文，只安装可信来源。</div>',
        '<div class="st-grp">内置包</div>',
        '<div class="rows">' + builtin.map(row).join('') + '</div>',
        '<div class="st-grp">已安装</div>',
        (ins.length ? '<div class="rows">' + ins.map(row).join('') + '</div>' : '<div class="st-note">还没有第三方扩展包。</div>'),
        '<div class="st-grp">安装</div>',
        '<div class="rows"><div class="row tap" data-install><div class="t"><div class="nm">粘贴扩展包 JSON</div>' +
        '<div class="ds">{"manifest":{...},"code":"..."}；只接受可信来源</div></div><div class="arw">＋</div></div></div>',
        '<div class="st-note">核心版本 ' + esc(Packs.core) + ' · 已注册语法：' + esc((Packs.languages() || []).join(', ') || '无') + '</div>'
      ].join('');
      $$('[data-toggle]', body).forEach(function (el) {
        el.onclick = function (e) {
          e.stopPropagation();
          var id = el.dataset.toggle;
          var cur = list.filter(function (x) { return x.id === id; })[0];
          var r = Packs.setEnabled(id, !(cur && cur.enabled));
          UI.toast(r.ok ? '已更新，重启编辑器或页面后生效' : (r.err || '失败'));
          draw();
        };
      });
      $$('[data-del]', body).forEach(function (el) {
        el.onclick = function (e) {
          e.stopPropagation();
          var id = el.dataset.del;
          UI.dialog({
            title: '删除扩展包', msg: '删除后其语法/组件不再可用。', danger: true, okText: '删除',
            onOk: function () { var r = Packs.remove(id); UI.toast(r.ok ? '已删除' : (r.err || '失败')); draw(); }
          });
        };
      });
      var ths = Packs.themes();
      if (ths.length) {
        var curTheme = (DB.cfg() || {}).themePack || '';
        body.insertAdjacentHTML('beforeend', '<div class="st-grp">主题</div><div class="rows">' +
          '<div class="row tap" data-theme=""><div class="t"><div class="nm">默认主题</div>' +
          '<div class="ds">取消扩展主题，恢复跟随外观设置</div></div><div class="arw">' + (curTheme ? '应用' : '当前') + '</div></div>' +
          ths.map(function (t) {
            return '<div class="row tap" data-theme="' + esc(t.name) + '"><div class="t"><div class="nm">' + esc(t.name) + '</div>' +
              '<div class="ds">来自 ' + esc(t.pack) + '</div></div><div class="arw">' + (curTheme === t.name ? '当前' : '应用') + '</div></div>';
          }).join('') + '</div>');
        $$('[data-theme]', body).forEach(function (el) {
          el.onclick = function () {
            var n = el.dataset.theme;
            if (!n) Packs.clearTheme(); else Packs.applyTheme(n);
            UI.toast(n ? '主题已应用' : '已恢复默认主题');
            draw();
          };
        });
      }
      var pgs = Packs.pages();
      if (pgs.length) {
        body.insertAdjacentHTML('beforeend', '<div class="st-grp">页面</div><div class="rows">' +
          pgs.map(function (p) {
            return '<div class="row tap" data-packpage="' + esc(p.key) + '"><div class="t"><div class="nm">' + esc(p.title) + '</div>' +
              '<div class="ds">来自 ' + esc(p.pack) + '</div></div><div class="arw">›</div></div>';
          }).join('') + '</div>');
        $$('[data-packpage]', body).forEach(function (el) {
          el.onclick = function () { App.go(el.dataset.packpage); };
        });
      }

      var insBtn = $('[data-install]', body);
      if (insBtn) insBtn.onclick = function () {
        UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">安装扩展包</div>' +
          '<div class="d1-note">粘贴 {"manifest":{...},"code":"..."}。manifest 必须有 id/version/engines.jiexi/contributes。</div>' +
          '<input class="input" data-pack-url placeholder="https://example.com/pack.json">' +
          '<div class="d1-steprow"><button class="btn ghost" data-pack-fetch>从 URL 拉取</button></div>' +
          '<textarea class="input" rows="8" data-pack-json placeholder="{&quot;manifest&quot;:{...},&quot;code&quot;:&quot;...&quot;}"></textarea>' +
          '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>安装</button></div></div>', {
          onOpen: function (pb) {
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            var pf = $('[data-pack-fetch]', pb);
            if (pf) pf.onclick = function () {
              var u = String($('[data-pack-url]', pb).value || '').trim();
              if (!/^https?:\/\//i.test(u)) { UI.toast('请输入 http(s) URL'); return }
              UI.toast('正在拉取…');
              Promise.resolve(Net.request('GET', u)).then(function (r) {
                if (!r || (r.status && r.status >= 400)) { UI.toast('拉取失败'); return; }
                var txt = r.txt || r.text || '';
                $('[data-pack-json]', pb).value = txt;
                UI.toast('已拉取，确认后点安装');
              }, function (e) { UI.toast('拉取失败：' + (e.message || e)); });
            };
            $('[data-ok]', pb).onclick = function () {
              var obj;
              try { obj = JSON.parse($('[data-pack-json]', pb).value || '{}') } catch (e) { UI.toast('JSON 解析失败'); return }
              function installNow() {
                var r = Packs.install(obj);
                if (!r.ok) { UI.toast(r.err || '安装失败'); return }
                UI.closeSheet(); UI.toast(r.upgraded ? '已升级' : '已安装'); draw();
              }
              var perms = (obj.manifest && obj.manifest.permissions) || [];
              if (!perms.length) { installNow(); return; }
              UI.sheet('<div class="st-grp">权限确认</div><div class="st-note">扩展包声明了以下权限，安装后代码仍与 App 同上下文：</div>' +
                '<div class="rows">' + perms.map(function (p) { return '<div class="row"><div class="t"><div class="nm mono">' + esc(String(p)) + '</div></div></div>'; }).join('') + '</div>' +
                '<div class="btn-row"><button class="btn ghost" data-pc>取消</button><button class="btn" data-pi>确认安装</button></div>', {
                onOpen: function (p2) {
                  $('[data-pc]', p2).onclick = function () { UI.closeSheet(); };
                  $('[data-pi]', p2).onclick = function () { installNow(); };
                }
              });
            };
          }
        });
      };
    }
    draw();
  }

  /* ================= P-15 Python ================= */

  App.pages['settings.packs'] = function (root) {
    try { return renderSettingsPacks(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.packs'); } }); }
  };
})();
