/* ui/dom.js — 组件库最小 DOM 工具，无业务依赖。 */
(function () {
  'use strict';
  function el(tag, cls, attrs) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) Object.keys(attrs).forEach(k => {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k === 'onClick') n.addEventListener('click', attrs[k]);
      else if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    return n;
  }
  window.KitDom = { el };
})();
