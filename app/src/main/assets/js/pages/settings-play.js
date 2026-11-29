(function () {
  var K = window.SettingsKit || {};
  function renderSettingsPlay(root) {
    var p = DB.cfg().play;
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '播放' }));
    var body = document.createElement('div');
    body.innerHTML = [
      '<div class="st-grp">解码与缓存</div>',
      K.fieldHTML({
        title: '解码器', valAct: 'decoder', value: ({ auto: '自动', hw: '硬解', sw: '软解' })[p.decoder] || '自动',
        desc: 'WebView 下实际由系统决定硬解/软解，此项仅记录偏好',
        control: K.segHTML({ act: 'decoder', cur: p.decoder || 'auto', items: K.DECODERS.map(function (d) { return { v: d[0], label: d[1] } }) })
      }),
      K.fieldHTML({
        title: '分片缓存', valAct: 'cache', value: (p.cache || 128) + ' MB',
        desc: 'HLS 分片缓存到 IndexedDB，按上限 LRU 淘汰',
        control: K.segHTML({
          act: 'cache', cur: p.cache || 128,
          items: [64, 128, 256, 512].map(function (v) { return { v: v, label: v + 'M' } })
        })
      }),
      K.sliderHTML({
        act: 'rate', title: '默认倍速', desc: '0.75–2.0，步进 0.25', min: 0.75, max: 2, step: 0.25,
        val: p.rate == null ? 1 : p.rate, text: K.fmtRate(p.rate == null ? 1 : p.rate)
      }),

      '<div class="st-grp">手势</div>',
      K.fieldHTML({
        title: '长按倍速', valAct: 'longPress', value: (p.longPress || 2) + '×',
        desc: '长按画面临时提速（播放器读取）',
        control: K.segHTML({
          act: 'longPress', cur: p.longPress || 2,
          items: [1.5, 2, 3].map(function (v) { return { v: v, label: v + '×' } })
        })
      }),
      UI.switchRow({ title: '手势：亮度', desc: '左侧上下滑调亮度', on: p.gestureLight !== false, act: 'g.light' }),
      UI.switchRow({ title: '手势：音量', desc: '右侧上下滑调音量', on: p.gestureVol !== false, act: 'g.vol' }),
      UI.switchRow({ title: '手势：进度', desc: '横滑快进快退', on: p.gestureSeek !== false, act: 'g.seek' }),

      '<div class="st-grp">播放行为</div>',
      UI.switchRow({ title: '记忆播放进度', desc: '写入 DB.progress（键 site|内容|集），P-24 读取', on: p.resume !== false, act: 'resume' }),
      UI.switchRow({
        title: '后台播放', desc: '需系统 MediaSession；WebView 播放切后台会被系统暂停，开关仅记录', on: !!p.bgPlay, act: 'bg'
      }),
      K.fieldHTML({
        title: '画面比例', valAct: 'ratio', value: ({ fit: '适应', fill: '填充', crop: '裁切' })[p.ratio] || '适应',
        desc: '播放器默认缩放方式',
        control: K.segHTML({ act: 'ratio', cur: p.ratio || 'fit', items: K.RATIOS.map(function (r) { return { v: r[0], label: r[1] } }) })
      }),
      '<div class="st-note">当前播放器为 WebView + hls.js：<b>后台播放、硬解选择做不到；分片缓存已落盘 IndexedDB</b>，' +
      '上面对应项只做记录。切到 Native(ExoPlayer) 后这些设置才会真正生效。</div>'
    ].join('');
    root.appendChild(body);

    K.bindSegs(body, function (act, v) {
      if (act === 'decoder') { K.savePlay({ decoder: v }); K.setVal(body, 'decoder', ({ auto: '自动', hw: '硬解', sw: '软解' })[v] || v) }
      else if (act === 'cache') { K.savePlay({ cache: +v }); K.setVal(body, 'cache', v + ' MB') }
      else if (act === 'longPress') { K.savePlay({ longPress: +v }); K.setVal(body, 'longPress', v + '×') }
      else if (act === 'ratio') { K.savePlay({ ratio: v }); K.setVal(body, 'ratio', ({ fit: '适应', fill: '填充', crop: '裁切' })[v] || v) }
    });
    K.bindRanges(body, function (k, v) {
      if (k === 'rate') K.savePlay({ rate: v });
    }, function (k, v) {
      if (k === 'rate') return K.fmtRate(v);
      return String(v);
    });
    K.bindSwitch(body, 'g.light', function (on) { K.savePlay({ gestureLight: on }) });
    K.bindSwitch(body, 'g.vol', function (on) { K.savePlay({ gestureVol: on }) });
    K.bindSwitch(body, 'g.seek', function (on) { K.savePlay({ gestureSeek: on }) });
    K.bindSwitch(body, 'resume', function (on) { K.savePlay({ resume: on }) });
    K.bindSwitch(body, 'bg', function (on) {
      K.savePlay({ bgPlay: on });
      if (on) UI.toast('仅记录，需 MediaSession');
    });
  }


  App.pages['settings.play'] = function (root) {
    try { return renderSettingsPlay(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.play'); } }); }
  };
})();
