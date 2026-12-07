(function () {
  var K = window.SettingsKit || {};


  function savePlay(patch) {
    K.savePlay(patch);
  }

  function renderSettingsPlay(root) {
    var p = DB.cfg().play;
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '播放' }));

    var body = Kit.el('div');
    body.appendChild(Kit.section('解码与缓存'));

    body.appendChild(Kit.field({
      title: '解码器', value: ({ auto: '自动', hw: '硬解', sw: '软解' })[p.decoder] || '自动',
      desc: 'WebView 下实际由系统决定硬解/软解，此项仅记录偏好',
      control: Kit.segmented({
        value: p.decoder || 'auto',
        items: K.DECODERS.map(function (d) { return { v: d[0], label: d[1] }; }),
        onChange: function (v) { savePlay({ decoder: v }); }
      })
    }));

    body.appendChild(Kit.field({
      title: '分片缓存', value: (p.cache || 128) + ' MB',
      desc: 'HLS 分片缓存到 IndexedDB，按上限 LRU 淘汰',
      control: Kit.segmented({
        value: p.cache || 128,
        items: [64, 128, 256, 512].map(function (v) { return { v: v, label: v + 'M' }; }),
        onChange: function (v) { savePlay({ cache: +v }); }
      })
    }));

    body.appendChild(Kit.slider({
      title: '默认倍速', desc: '0.75–2.0，步进 0.25',
      min: 0.75, max: 2, step: 0.25, value: p.rate == null ? 1 : p.rate,
      format: function (v) { return K.fmtRate(v); },
      onChange: function (v) { savePlay({ rate: v }); }
    }));

    body.appendChild(Kit.section('手势'));
    body.appendChild(Kit.field({
      title: '长按倍速', value: (p.longPress || 2) + '×',
      desc: '长按画面临时提速（播放器读取）',
      control: Kit.segmented({
        value: p.longPress || 2,
        items: [1.5, 2, 3].map(function (v) { return { v: v, label: v + '×' }; }),
        onChange: function (v) { savePlay({ longPress: +v }); }
      })
    }));
    body.appendChild(Kit.switchRow({
      title: '手势：亮度', desc: '左侧上下滑调亮度', on: p.gestureLight !== false,
      onChange: function (on) { savePlay({ gestureLight: on }); }
    }));
    body.appendChild(Kit.switchRow({
      title: '手势：音量', desc: '右侧上下滑调音量', on: p.gestureVol !== false,
      onChange: function (on) { savePlay({ gestureVol: on }); }
    }));
    body.appendChild(Kit.switchRow({
      title: '手势：进度', desc: '横滑快进快退', on: p.gestureSeek !== false,
      onChange: function (on) { savePlay({ gestureSeek: on }); }
    }));

    body.appendChild(Kit.section('播放行为'));
    body.appendChild(Kit.switchRow({
      title: '记忆播放进度', desc: '写入 DB.progress（键 site|内容|集），P-24 读取', on: p.resume !== false,
      onChange: function (on) { savePlay({ resume: on }); }
    }));
    body.appendChild(Kit.switchRow({
      title: '后台播放', desc: '需系统 MediaSession；WebView 播放切后台会被系统暂停，开关仅记录', on: !!p.bgPlay,
      onChange: function (on) {
        savePlay({ bgPlay: on });
        if (on) UI.toast('仅记录，需 MediaSession');
      }
    }));
    body.appendChild(Kit.field({
      title: '画面比例', value: ({ fit: '适应', fill: '填充', crop: '裁剪' })[p.ratio] || '适应',
      desc: '播放器默认缩放方式',
      control: Kit.segmented({
        value: p.ratio || 'fit',
        items: K.RATIOS.map(function (r) { return { v: r[0], label: r[1] }; }),
        onChange: function (v) { savePlay({ ratio: v }); }
      })
    }));

    body.appendChild(Kit.el('div', 'st-note', {
      text: '当前播放器为 WebView + hls.js：后台播放、硬解选择做不到；分片缓存已落盘 IndexedDB。上面对应项只做记录。切到 Native(ExoPlayer) 后这些设置才会真正生效。'
    }));
    root.appendChild(body);
  }

  var page = function (root) {
    try { return renderSettingsPlay(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.play'); } }); }
  };
  App.pages['settings.play'] = page;
  if (window.Kernel) Kernel.registerPage('settings.play', page);
})();
