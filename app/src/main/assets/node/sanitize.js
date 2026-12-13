/*
 * sanitize.js — Node 侧 view.html 统一净化（engine-v2，0.8.1 路线 E 问题 9）。
 *
 * 与 WebView 侧 app/src/main/assets/js/view.js 的 sanitize() 保持**同一套规则**：
 *   - 移除 script/object/embed/base/meta/link（能执行代码或改变文档基址）；
 *   - 移除所有 on* 事件属性；
 *   - 移除 URL 属性里的 javascript:/vbscript:/data:text/html 等脚本协议；
 *   - 移除带 expression()/javascript: url() 的 style；
 *   - 其它标签/属性原样保留（<video> 等仍然可用）。
 *
 * 只用作「数据被拼错进 HTML」的最后一道兜底；站点脚本仍应自己 esc()。
 * 规则一致性由 qa/tmp/nodenet-dom-sanitize.mjs 的 parity 断言守护：
 * 同一组输入必须与 view.js 的 View.sanitize（core.js UI.sanitizeHtml）输出完全一致。
 */
'use strict';

/* 返回 HTML 里一律移除的标签：它们能直接执行代码或改变文档基址 */
const BAD_TAGS = { script: 1, object: 1, embed: 1, base: 1, meta: 1, link: 1 };
/* 这些属性里的 URL 不允许脚本协议 */
const URL_ATTRS = /^(?:href|src|action|formaction|xlink:href|poster|cite|background)$/i;
const BAD_URL = /^\s*(?:javascript|vbscript|data:text\/html|data:application\/xhtml)/i;
const BAD_STYLE = /expression\s*\(|url\s*\(\s*['"]?\s*(?:javascript|vbscript|data:text\/html)/i;

/**
 * @param {string} html 待净化的 HTML 片段
 * @param {Function} DOMParserImpl linkedom 的 DOMParser（Node 全局未注入时显式传入）
 * @returns {string} 净化后的 body.innerHTML
 */
function sanitizeHtml(html, DOMParserImpl) {
  const s = String(html == null ? '' : html);
  if (!s) return '';
  const P = DOMParserImpl || (typeof DOMParser !== 'undefined' ? DOMParser : null);
  if (typeof P !== 'function') throw new Error('sanitize: 缺少 DOMParser');
  let doc = null;
  try {
    doc = new P().parseFromString('<!doctype html><html><body>' + s + '</body></html>', 'text/html');
  } catch (e) {
    return '';
  }
  if (!doc || !doc.body) return '';
  (function walk(node) {
    Array.prototype.slice.call(node.children || []).forEach(function (el) {
      const tag = String(el.tagName || '').toLowerCase();
      if (BAD_TAGS[tag]) { el.remove(); return; }
      Array.prototype.slice.call(el.attributes || []).forEach(function (a) {
        const name = String(a.name || '');
        const low = name.toLowerCase();
        if (low.indexOf('on') === 0) { el.removeAttribute(name); return; }
        if (low === 'style' && BAD_STYLE.test(a.value)) { el.removeAttribute(name); return; }
        if (URL_ATTRS.test(low) && BAD_URL.test(a.value)) el.removeAttribute(name);
      });
      walk(el);
    });
  })(doc.body);
  return doc.body.innerHTML;
}

module.exports = {
  sanitizeHtml: sanitizeHtml,
  rules: { BAD_TAGS: BAD_TAGS, URL_ATTRS: URL_ATTRS, BAD_URL: BAD_URL, BAD_STYLE: BAD_STYLE },
};
