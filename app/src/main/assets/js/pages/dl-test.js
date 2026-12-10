/* dl-test.js — 下载自检（给"没有设备在身边"时的自我验证用）
   目的：在设备上一次性验证两条链路，产出可复制的文本报告：
     ① HLS(纯 TS)  下载 → 合并成 .ts → 用 hls.js 单分片 m3u8 播放 → 报告 readyState/错误码
     ② HLS(fMP4)   下载 → 合并成 .mp4 → 当普通视频播放 → 报告 readyState/错误码
   入口：设置 → 开发设置 → 下载自检（HLS）。
   不参与正常播放逻辑，出问题只影响这一页。 */
(function () {
  'use strict';

  var CASES = [
    {
      key: 'ts',
      label: '纯 TS 流',
      expect: '.ts',
      urls: [
        'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8'
      ]
    },
    {
      key: 'fmp4',
      label: 'fMP4 流',
      expect: '.mp4',
      urls: [
        'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
        'https://test-streams.mux.dev/tos_ismc/main.m3u8'
      ]
    }
  ];

  function now() { return Date.now(); }
  function fmt(ms) { return (ms / 1000).toFixed(1) + 's'; }

  /* 等 __hlsDl 回调（HlsDownloader 完成时会带着结果回调） */
  function downloadHls(url, name) {
    return new Promise(function (resolve) {
      if (!(window.Native && typeof Native.downloadHls === 'function')) {
        resolve({ ok: false, error: '原生缺少 downloadHls' });
        return;
      }
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve({ ok: false, error: '超时（180s 未回调）' });
      }, 180000);

      window.__hlsDl = function (cb, raw) {
        var r = {};
        try { r = JSON.parse(raw || '{}'); } catch (e) { r = { ok: false, error: '回调不是 JSON' }; }
        /* 只认自己发起的任务：__hlsDl 是全局回调，别把别的下载算进来 */
        if (r && r.name && String(r.name).indexOf(name) < 0) return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };

      var resp = Native.downloadHls(url, name, '{}', 'hlsDl');
      var j = {};
      try { j = JSON.parse(resp || '{}'); } catch (e) { j = { ok: false, error: 'downloadHls 返回不是 JSON' }; }
      if (!j.ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(j);
      }
    });
  }

  /* 用 hls.js 播 .ts（页面里生成单分片 m3u8，指向 __local），或用 <video> 播 .mp4 */
  function probePlayback(fileUrl, isTs) {
    return new Promise(function (resolve) {
      var v = document.createElement('video');
      v.muted = true;
      v.setAttribute('playsinline', '');
      v.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0';
      document.body.appendChild(v);
      var hls = null;
      var finished = false;
      function finish(res) {
        if (finished) return;
        finished = true;
        try { if (hls) hls.destroy(); } catch (e) { }
        try { v.pause(); } catch (e) { }
        try { v.removeAttribute('src'); v.load(); } catch (e) { }
        try { v.remove(); } catch (e) { }
        resolve(res);
      }
      v.onerror = function () {
        finish({ ok: false, ready: v.readyState, err: v.error ? v.error.code : -1, msg: 'video error' });
      };
      v.onloadedmetadata = function () {
        setTimeout(function () {
          finish({ ok: v.readyState >= 1, ready: v.readyState, dur: v.duration || 0, err: v.error ? v.error.code : 0 });
        }, 1200);
      };
      try {
        if (isTs) {
          if (typeof Hls === 'undefined' || !Hls.isSupported()) { finish({ ok: false, ready: 0, err: -2, msg: 'no hls.js' }); return; }
          var txt = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:3600\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-ENDLIST\n#EXTINF:3600,\n' + fileUrl + '\n';
          var mu = URL.createObjectURL(new Blob([txt], { type: 'application/vnd.apple.mpegurl' }));
          hls = new Hls({ maxBufferLength: 30 });
          hls.on(Hls.Events.ERROR, function (e, d) {
            if (d && d.fatal) finish({ ok: false, ready: v.readyState, err: -3, msg: String(d.details || 'hls fatal') });
          });
          hls.loadSource(mu);
          hls.attachMedia(v);
        } else {
          v.src = fileUrl;
        }
        var p = v.play();
        if (p && p.catch) p.catch(function () { });
      } catch (e) {
        finish({ ok: false, ready: 0, err: -4, msg: String(e && e.message) });
      }
      setTimeout(function () {
        if (!finished) finish({ ok: v.readyState >= 1, ready: v.readyState, dur: v.duration || 0, err: v.error ? v.error.code : 0, msg: 'timeout 25s' });
      }, 25000);
    });
  }

  async function runOne(c, log) {
    var out = { label: c.label, steps: [], tries: [] };
    var dl = null, used = '';
    for (var i = 0; i < c.urls.length; i++) {
      var t0 = now();
      log(c.label + '：尝试第 ' + (i + 1) + ' 个源（可能需要 1–3 分钟）…');
      var name = 'selftest-' + c.key + '-' + i + '-' + now().toString(36);
      dl = await downloadHls(c.urls[i], name);
      out.tries.push({ url: c.urls[i], ok: !!dl.ok, error: dl.error || '', sec: +(now() - t0) / 1000 });
      if (dl.ok) { used = c.urls[i]; out.steps.push('下载成功（源 ' + (i + 1) + '），耗时 ' + fmt(now() - t0)); break; }
      out.steps.push('源 ' + (i + 1) + ' 失败：' + (dl.error || '未知') + '（' + fmt(now() - t0) + '）');
    }
    out.url = used;
    if (!dl || !dl.ok) { out.ok = false; out.steps.push('所有候选源都失败，请把本报告发回'); return out; }

    var path = dl.path || '';
    out.path = path;
    out.ext = (/\.(ts|mp4)$/i.exec(path) || [])[0] || '(无扩展名)';
    out.steps.push('产物：' + out.ext + (out.ext === c.expect ? '（符合预期）' : '（期望 ' + c.expect + '）'));

    var lu = '';
    try { lu = Native.localMediaUrl(path) || ''; } catch (e) { }
    if (!lu) { out.ok = false; out.steps.push('localMediaUrl 解析失败'); return out; }
    out.steps.push('__local 地址：' + lu.slice(0, 60) + '…');

    var isTs = /\.ts$/i.test(path);
    log(c.label + '：播放中…');
    var pb = await probePlayback(lu, isTs);
    out.playback = pb;
    out.steps.push('播放：ready=' + pb.ready + ' dur=' + (typeof pb.dur === 'number' && isFinite(pb.dur) ? pb.dur.toFixed(1) + 's' : '?')
      + (pb.err ? (' err=' + pb.err) : '') + (pb.msg ? (' ' + pb.msg) : ''));
    out.ok = !!pb.ok;
    return out;
  }

  function render(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '下载自检', back: true }));
    var body = Kit.el('div', 'st-body d1-pad');
    root.appendChild(body);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '一键验证「HLS 下载 → 合并产物 → 播放」这条链路。会往模块目录下载两个公开测试流（各约几 MB），完成后自动播放并在下面给出报告；失败会写明是哪一步。'
    }));
    var logBox = Kit.el('div', 'st-note dlt-log', { text: '准备中…' });
    body.appendChild(logBox);
    var report = Kit.el('div', 'dlt-report'); /* 默认无边框，结果写进来时再加样式 */
    body.appendChild(report);
    var run = Kit.button({
      label: '开始自检', variant: 'pri block',
      onClick: async function () {
        run.disabled = true;
        var lines = [];
        var results = [];
        function log(s) { lines.push(s); logBox.textContent = lines.join('\n'); }
        for (var i = 0; i < CASES.length; i++) {
          log('—— ' + CASES[i].label + ' ——');
          var r = await runOne(CASES[i], log);
          results.push(r);
          (r.steps || []).forEach(function (s) { log('  ' + s); });
          log(r.ok ? '  ✅ 通过' : '  ❌ 未通过');
        }
        var text = ['# 下载自检 ' + new Date().toLocaleString()].concat(lines).join('\n');
        report.innerHTML = '';
        report.className = 'st-note dlt-report';
        var summary = Kit.el('div', 'dlt-summary', {
          text: results.map(function (r) { return (r.ok ? '✅ ' : '❌ ') + r.label + ' ' + (r.ext || ''); }).join('   ')
        });
        body.insertBefore(summary, report);
        var copy = Kit.button({
          label: '复制报告', variant: 'ghost block',
          onClick: function () { UI.copyText(text, '报告已复制'); }
        });
        report.appendChild(Kit.el('pre', 'dlt-pre', { text: text }));
        report.appendChild(copy);
        run.disabled = false;
        log('自检结束。' + (results.every(function (x) { return x.ok; }) ? '两条都通过 🎉' : '有未通过项，请把报告发我。'));
      }
    });
    body.appendChild(run);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '说明：纯 TS 流应产出 .ts（播放走 hls.js），fMP4 流应产出 .mp4（当普通视频播）。产物在「文件系统 → files/downloads」里，可直接播放或长按删除。'
    }));
  }

  App.pages['dlTest'] = function (root) { render(root); };
})();
