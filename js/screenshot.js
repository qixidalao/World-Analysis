/* screenshot.js — 软件内快速截图，不依赖系统截图权限。
 *
 * WebView 自己绘制 PNG；部分手机系统截图被限制/不支持时仍可用。
 * 用法：
 *   await Screenshot.capture()                 -> {dataUrl, base64, path?}
 *   await Screenshot.capture({save:true})      -> 同时写入 files/screenshots
 *   await Screenshot.share()                   -> 截图并调系统分享
 *
 * 也供 MCP 的 ui_screenshot 使用。
 */
(function () {
  'use strict';

  function parse(raw) {
    try { return JSON.parse(raw || '{}'); } catch (e) { return {}; }
  }

  var Screenshot = {
    available: function () {
      return !!(window.Native && typeof Native.mcpScreenshot === 'function');
    },

    async capture(opt) {
      opt = opt || {};
      if (!this.available()) throw new Error('当前安装包不支持软件内截图');
      var shot = parse(Native.mcpScreenshot());
      if (!shot.ok || !shot.data) throw new Error(shot.error || '截图失败');
      var dataUrl = 'data:image/png;base64,' + shot.data;
      var saved = null;
      if (opt.save === true) {
        try {
          var r = parse(Native.saveScreenshot(shot.data, opt.name || ('shot_' + Date.now())));
          if (r && r.ok) saved = r;
        } catch (e) { }
      }
      return {
        ok: true,
        dataUrl: dataUrl,
        base64: shot.data,
        mimeType: 'image/png',
        path: saved ? saved.path : '',
        bytes: saved ? saved.bytes : 0
      };
    },

    async share(opt) {
      opt = Object.assign({ save: true }, opt || {});
      var shot = await this.capture(opt);
      if (!shot.path) throw new Error('截图已生成但保存失败，无法分享');
      var r = parse(Native.shareFile(shot.path));
      if (r && r.ok === false) throw new Error(r.error || '分享失败');
      return shot;
    },

    async quick(opt) {
      var shot = await this.capture(opt || {});
      if (!opt || opt.toast !== false) UI.toast('截图已生成');
      return shot;
    }
  };

  window.Screenshot = Screenshot;
})();
