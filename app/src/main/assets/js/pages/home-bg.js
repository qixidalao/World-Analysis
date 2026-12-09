(function () {
  function applyHomeBg(root) {
    const hc = DB.cfg().home || {};
    const bg = hc.bgPath ? ('file://' + hc.bgPath) : (hc.bgData || '');
    if (!bg) {
      root.classList.remove('has-bg');
      root.style.backgroundImage = '';
      return;
    }
    root.classList.add('has-bg');
    root.style.backgroundImage = 'linear-gradient(rgba(8,11,15,.72), rgba(8,11,15,.9)), url("' + bg + '")';
    root.style.backgroundSize = 'cover';
    root.style.backgroundPosition = 'center top';
  }

  function compressImage(file, cb) {
    const fr = new FileReader();
    fr.onload = function () {
      const img = new Image();
      img.onload = function () {
        const max = 1600;
        let w = img.width, h = img.height;
        if (w > max || h > max) {
          const k = Math.min(max / w, max / h);
          w = Math.round(w * k); h = Math.round(h * k);
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        cb(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { cb(''); };
      img.src = fr.result;
    };
    fr.onerror = function () { cb(''); };
    fr.readAsDataURL(file);
  }

  function openBgSheet() {
    const hc = DB.cfg().home || {};
    UI.sheet('<div class="sheet-hd">主页背景图</div>' +
      '<div class="rows"><div class="row"><div class="t"><div class="nm">当前</div>' +
      '<div class="ds">' + (hc.bgData ? '已缓存到本地，启动不再重复请求' : '未设置') + '</div></div></div></div>' +
      '<div class="d1-pad"><div class="d1-note">在线地址：第一次下载后缓存到本地，只有 URL 变化才重新请求。</div>' +
      '<input class="input" data-bg-url placeholder="https://…/bg.jpg" value="' + esc(hc.bgUrl && hc.bgUrl.indexOf('local:') !== 0 ? hc.bgUrl : '') + '">' +
      '<div class="d1-steprow"><button class="btn ghost" data-bg-file>选择本地图片</button>' +
      '<button class="btn pri" data-bg-url-save>缓存在线图</button></div>' +
      '<input type="file" accept="image/*" data-bg-input style="display:none">' +
      '<div class="d1-steprow"><button class="btn ghost" data-bg-clear>清除背景</button>' +
      '<button class="btn ghost" data-bg-close>关闭</button></div></div>',
      {
        onOpen: function (pb) {
          $('[data-bg-close]', pb).onclick = function () { UI.closeSheet() };
          $('[data-bg-clear]', pb).onclick = function () {
            /* 必须一起清 bgPath：缩略图/渲染优先用 bgPath，只清 bgUrl+bgData 会让背景看起来还在。 */
            DB.setCfg({ home: { bgUrl: '', bgData: '', bgPath: '' } });
            UI.closeSheet(); App.renderTab(); UI.toast('已清除背景');
          };
          $('[data-bg-file]', pb).onclick = function () { $('[data-bg-input]', pb).click() };
          $('[data-bg-input]', pb).onchange = function (e) {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            UI.toast('正在压缩…');
            compressImage(f, function (data) {
              if (!data) { UI.toast('图片读取失败'); return }
              var nm = 'local_' + Date.now();
              var saved = null;
              try { if (window.Native && Native.saveImageData) { var raw = Native.saveImageData(nm, data); saved = raw ? JSON.parse(raw) : null; } } catch (e) { }
              if (saved && saved.ok && saved.path) DB.setCfg({ home: { bgUrl: 'local:' + nm, bgPath: saved.path, bgData: '' } });
              else DB.setCfg({ home: { bgUrl: 'local:' + nm, bgPath: '', bgData: data } });
              UI.closeSheet(); App.renderTab(); UI.toast('本地背景已保存');
            });
          };
          $('[data-bg-url-save]', pb).onclick = function () {
            const u = String($('[data-bg-url]', pb).value || '').trim();
            if (!/^https?:\/\//i.test(u)) { UI.toast('请输入 http(s) 图片地址'); return }
            if (hc.bgUrl === u && (hc.bgPath || hc.bgData)) { UI.closeSheet(); UI.toast('地址未变，使用已缓存图片'); return }
            if (!(window.Native && Native.imgFetch)) { UI.toast('当前版本不支持后台下载'); return }
            var token = 'bg_' + Date.now();
            window.__imgFetch = function (id, raw) {
              if (id !== token) return;
              var j = null;
              try { j = JSON.parse(raw || '{}'); } catch (e) { }
              if (j && j.ok && j.path) {
                DB.setCfg({ home: { bgUrl: u, bgPath: j.path, bgData: '' } });
                UI.closeSheet(); App.renderTab(); UI.toast('已缓存到本地');
              } else {
                UI.toast('下载失败：' + ((j && j.err) || 'unknown'));
              }
            };
            UI.toast('已开始下载，完成后自动应用…');
            try { Native.imgFetch(u, 'bg_' + Date.now(), token); }
            catch (e) { UI.toast('下载失败'); }
          };
        }
      });
  }

  /* ---------------- V-09 主页自定义（5 开关 + 2 组布局，即时生效） ---------------- */

  window.HomeBg = { apply: applyHomeBg, open: openBgSheet };
})();
