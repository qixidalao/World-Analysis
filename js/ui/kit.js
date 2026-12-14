/* ui/kit.js — Kit 门面：DOM + layout + overlay + 基础控件。
   页面优先用 Kit；旧页面继续使用 UI，二者共享同一套 class/token。 */
(function () {
  'use strict';
  const { el } = window.KitDom;

  const controls = {
    button(o) {
      o = o || {};
      const b = el('button', 'btn ' + (o.variant || ''), {
        type: 'button',
        disabled: o.disabled ? 'disabled' : null,
        text: o.label || ''
      });
      if (o.block) b.classList.add('block');
      if (o.onClick) b.addEventListener('click', o.onClick);
      return b;
    },

    input(o) {
      o = o || {};
      const i = el('input', 'input', {
        type: o.type || 'text',
        placeholder: o.placeholder || '',
        value: o.value == null ? '' : o.value,
        autocapitalize: 'off',
        autocomplete: 'off',
        spellcheck: 'false'
      });
      if (o.onInput) i.addEventListener('input', e => o.onInput(e.target.value, e));
      return i;
    },

    select(o) {
      o = o || {};
      const s = el('select', 'input ' + (o.cls || ''));
      (o.options || []).forEach(function (item) {
        const opt = el('option', '', { value: item.v, text: item.label });
        if (item.v === o.value) opt.selected = true;
        s.appendChild(opt);
      });
      if (o.onChange) s.addEventListener('change', function () { o.onChange(s.value); });
      return s;
    },

    textarea(o) {
      o = o || {};
      const t = el('textarea', 'input', { rows: o.rows || 4, placeholder: o.placeholder || '' });
      t.value = o.value == null ? '' : o.value;
      if (o.onInput) t.addEventListener('input', function () { o.onInput(t.value); });
      return t;
    },

    picker(o) {
      o = o || {};
      const wrap = el('div', 'kit-picker');
      const btn = el('button', 'input st-select kit-picker-btn', { type: 'button' });
      let cur = o.value;
      const labelOf = function (v) {
        const hit = (o.options || []).filter(function (x) { return String(x.v) === String(v); })[0];
        return hit ? hit.label : (o.placeholder || '请选择');
      };
      const paint = function () { btn.textContent = labelOf(cur); };
      paint();
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const old = document.querySelector('.kit-picker-menu');
        if (old) old.remove();
        const menu = el('div', 'kit-picker-menu');
        (o.options || []).forEach(function (item) {
          const b = el('button', 'kit-picker-item' + (String(item.v) === String(cur) ? ' on' : ''), { type: 'button', text: item.label });
          b.addEventListener('click', function () {
            cur = item.v; paint(); menu.remove();
            if (o.onChange) o.onChange(cur);
          });
          menu.appendChild(b);
        });
        document.body.appendChild(menu);
        const r = btn.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        const below = Math.max(0, vh - r.bottom - 8);
        const above = Math.max(0, r.top - 8);
        const openUp = below < 180 && above > below;
        menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 328)) + 'px';
        menu.style.width = Math.max(180, Math.min(320, window.innerWidth - 16, r.width)) + 'px';
        menu.style.maxHeight = Math.max(96, Math.min(320, openUp ? above : below)) + 'px';
        menu.style.top = openUp ? Math.max(8, r.top - menu.getBoundingClientRect().height - 4) + 'px'
                                : Math.min(vh - 8, r.bottom + 4) + 'px';
        setTimeout(function () {
          document.addEventListener('click', function h() {
            menu.remove();
            document.removeEventListener('click', h);
          }, { once: true });
        }, 0);
      });
      wrap.appendChild(btn);
      return wrap;
    },

    field(o) {
      o = o || {};
      const box = el('div', 'st-field');
      if (o.label || o.title) {
        const head = el('div', 'st-fh');
        head.appendChild(el('span', 'nm', { text: o.label || o.title }));
        if (o.value != null) head.appendChild(el('span', 'v', { text: String(o.value) }));
        box.appendChild(head);
      }
      box.appendChild(o.control || controls.input(o));
      if (o.desc) box.appendChild(el('div', 'st-fd', { text: o.desc }));
      return box;
    },

    slider(o) {
      o = o || {};
      const r = el('input', 'input', { type: 'range', min: o.min, max: o.max, step: o.step, value: o.value });
      const field = controls.field({ title: o.title, desc: o.desc, value: o.format ? o.format(o.value) : o.value, control: r });
      const v = field.querySelector('.st-fh .v');
      r.addEventListener('input', function () {
        if (v) v.textContent = o.format ? o.format(r.value) : r.value;
        if (o.onChange) o.onChange(Number(r.value));
      });
      return field;
    },

    segmented(o) {
      o = o || {};
      const seg = el('div', 'seg lg');
      (o.items || []).forEach(item => {
        const b = el('b', item.v === o.value ? 'on' : '', { text: item.label });
        b.addEventListener('click', () => {
          Array.from(seg.children).forEach(x => x.classList.remove('on'));
          b.classList.add('on');
          if (o.onChange) o.onChange(item.v);
        });
        seg.appendChild(b);
      });
      return seg;
    }
  };

  const Kit = Object.assign({}, window.KitDom, window.KitLayout, window.KitOverlay, controls);
  window.Kit = Kit;
  if (window.Kernel) Kernel.registerService('uiKit', Kit);
})();
