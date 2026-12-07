/* ui/overlay.js — 浮层/对话框/Toast 适配层，统一走现有 UI 的单例机制。 */
(function () {
  'use strict';
  const Overlay = {
    sheet(html, o) { return UI.sheet(html, o); },
    dialog(o) { return UI.dialog(o); },
    toast(msg, ms) { return UI.toast(msg, ms); },
    ask(o) {
      o = o || {};
      UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">' + esc(o.title || '') + '</div>' +
        '<input class="input" id="d1val" value="' + esc(o.value || '') + '" placeholder="' + esc(o.placeholder || '') +
        '" enterkeyhint="done" autocomplete="off" spellcheck="false" autocapitalize="off">' +
        (o.hint ? '<div class="d1-note">' + esc(o.hint) + '</div>' : '') +
        '<div class="d1-sheet-acts"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>确定</button></div></div>', {
        onOpen: function (pb) {
          const input = $('#d1val', pb);
          let submitted = false;
          const submit = function () {
            if (submitted) return;
            submitted = true;
            const v = input.value;
            UI.closeSheet();
            if (o.onOk) o.onOk(v);
          };
          $('[data-c]', pb).onclick = function () { UI.closeSheet(); };
          $('[data-ok]', pb).onclick = submit;
          input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          });
          /* 打开即聚焦并全选，避免用户再点一次输入框；旧值可直接改。 */
          setTimeout(function () {
            try {
              input.focus({ preventScroll: true });
              input.select();
              input.scrollIntoView({ block: 'nearest' });
            } catch (e) { try { input.focus() } catch (_) { } }
          }, 80);
        }
      });
    },

    closeSheet() { return UI.closeSheet(); },
    closeDialog() { return UI.closeDialog(); }
  };
  window.KitOverlay = Overlay;
})();
