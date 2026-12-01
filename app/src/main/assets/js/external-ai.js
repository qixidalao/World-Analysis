/* external-ai.js — 外部 AI / 外部 HTTP 调用的统一权限门。
 * 默认关闭；只有“设置 → 开发者选项 → 允许外部 AI 调用”打开后，
 * 解析脚本/页面才能通过 ExternalAI.request 访问外部服务。
 *
 * 这是权限门，不是内置模型：URL、鉴权、请求体由调用方提供，
 * App 不绑定任何厂商，也不把站点 Cookie 自动发到第三方。
 */
(function () {
  'use strict';

  function allowed() {
    try { return !!(DB.cfg().dev && DB.cfg().dev.externalAI === true); } catch (e) { return false; }
  }

  const ExternalAI = {
    enabled: allowed,

    /* 通用请求：method / headers / body / timeout / binary
       关闭时抛出明确错误；打开后直接走 Net，仍受站点/全局代理设置控制。 */
    async request(url, opt) {
      if (!allowed()) {
        const e = new Error('外部 AI 调用未开启：设置 → 开发者选项 → 允许外部 AI 调用');
        e.code = 'external-ai-disabled';
        throw e;
      }
      const u = String(url || '');
      if (!/^https?:\/\//i.test(u)) throw new Error('外部 AI 只允许 http(s) 地址');
      const o = Object.assign({}, opt || {});
      const method = String(o.method || 'POST').toUpperCase();
      if (o.body && typeof o.body === 'object' && !(o.body instanceof Uint8Array)) {
        o.body = JSON.stringify(o.body);
        o.headers = Object.assign({ 'Content-Type': 'application/json' }, o.headers || {});
      }
      o.externalAI = true;
      return Net.request(method, u, o);
    },

    /* 便捷方法：OpenAI 兼容的 chat/completions。
       opts: {baseUrl, model, apiKey, temperature, maxTokens, headers} */
    async chat(messages, opt) {
      const o = opt || {};
      const base = String(o.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const body = {
        model: o.model || 'gpt-4o-mini',
        messages: Array.isArray(messages) ? messages : [{ role: 'user', content: String(messages || '') }]
      };
      if (o.temperature != null) body.temperature = o.temperature;
      if (o.maxTokens != null) body.max_tokens = o.maxTokens;
      const headers = Object.assign({}, o.headers || {});
      if (o.apiKey) headers.Authorization = 'Bearer ' + o.apiKey;
      return this.request(base + '/chat/completions', { method: 'POST', headers: headers, body: body, timeout: o.timeout });
    }
  };

  window.ExternalAI = ExternalAI;
})();
