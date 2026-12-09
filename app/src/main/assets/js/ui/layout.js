/* ui/layout.js — 布局/行/开关/状态，复用既有 class 与 token。 */
(function () {
  'use strict';
  const { el } = window.KitDom;

  const Layout = {
    row(o) {
      o = o || {};
      const r = el('div', 'row');
      const t = el('div', 't');
      t.appendChild(el('div', 'nm', { text: o.title || '' }));
      if (o.desc) t.appendChild(el('div', 'ds', { text: o.desc }));
      r.appendChild(t);
      if (o.right != null) r.appendChild(el('div', 'v', { text: String(o.right) }));
      if (o.arrow) r.appendChild(el('div', 'arw', { text: '›' }));
      if (o.onClick) {
        r.classList.add('tap');
        r.addEventListener('click', o.onClick);
      }
      return r;
    },

    switchRow(o) {
      o = o || {};
      const r = Layout.row({ title: o.title, desc: o.desc });
      const sw = el('div', 'switch' + (o.on ? ' on' : ''));
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', o.on ? 'true' : 'false');
      sw.appendChild(el('i'));
      const setOn = (on) => {
        sw.classList.toggle('on', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
      };
      const toggle = () => {
        const next = !sw.classList.contains('on');
        setOn(next);
        if (!o.onChange) return;
        /* onChange 返回 false / Promise<false> 表示「用户取消了」→ 开关回弹。
           旧实现只翻转 UI 就回调：需要二次确认的开关（完全权限、局域网、清空数据…）
           在用户点「取消」后仍然停在打开状态，下次进页面还会显示已开启，实际没生效。 */
        let r;
        try { r = o.onChange(next); }
        catch (e) { setOn(!next); throw e; }
        if (r === false) { setOn(!next); return; }
        if (r && typeof r.then === 'function') {
          r.then((ok) => { if (ok === false) setOn(!next); })
            .catch(() => setOn(!next));
        }
      };
      /* 整行可点，符合设置页习惯；点开关本身只触发一次。 */
      r.classList.add('tap');
      r.addEventListener('click', toggle);
      sw.addEventListener('click', e => { e.stopPropagation(); toggle(); });
      r.appendChild(sw);
      return r;
    },

    section(title) { return el('div', 'st-grp', { text: title }); },

    toolbar(children) {
      const t = el('div', 'st-toolbar');
      (children || []).forEach(function (c) { if (c) t.appendChild(c); });
      return t;
    },

    state(root, kind, o) { return UI.state(root, kind, o); },
    card(data, i) { return UI.card(data, i); },
    grid(cards, cls) { return UI.grid(cards, cls); },
    topbar(o) { return UI.topbar(o); }
  };

  window.KitLayout = Layout;
})();
