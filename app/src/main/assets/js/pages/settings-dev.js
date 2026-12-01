(function () {
  'use strict';

  App.pages['settings.dev'] = function (root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '开发者选项' }));
    var body = Kit.el('div');
    root.appendChild(body);

    var cfg = DB.cfg().dev || {};
    body.appendChild(Kit.section('站点调试'));
    body.appendChild(Kit.switchRow({
      title: '站点日志与控制台入口',
      desc: '在文档页顶部显示当前站点的日志、控制台入口；默认关闭',
      on: cfg.siteTools === true,
      onChange: function (on) {
        DB.setCfg({ dev: Object.assign({}, DB.cfg().dev || {}, { siteTools: !!on }) });
        UI.toast(on ? '已开启站点调试入口' : '已关闭站点调试入口');
      }
    }));
    body.appendChild(Kit.switchRow({
      title: '默认悬浮置顶',
      desc: '入口固定在文档页右上角，不随正文滚动消失；解析脚本可单独覆盖',
      on: cfg.siteToolsFloat !== false,
      onChange: function (on) {
        DB.setCfg({ dev: Object.assign({}, DB.cfg().dev || {}, { siteToolsFloat: !!on }) });
        UI.toast(on ? '入口默认悬浮置顶' : '入口改为随正文滚动');
      }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '站点脚本可在 parse() 的 detail 里返回 devtools: true，或 devtools: { enabled: true, floating: false }。' +
        '不写 devtools 时完全跟随这里的开关；脚本显式开启时默认悬浮，floating:false 可改为随正文滚动。'
    }));

    body.appendChild(Kit.section('外部 AI'));
    body.appendChild(Kit.switchRow({
      title: '允许外部 AI 调用',
      desc: '允许解析脚本/页面通过 ExternalAI.request 调用外部 http(s) 服务；默认关闭',
      on: cfg.externalAI === true,
      onChange: function (on) {
        DB.setCfg({ dev: Object.assign({}, DB.cfg().dev || {}, { externalAI: !!on }) });
        UI.toast(on ? '已允许外部 AI 调用' : '已禁止外部 AI 调用');
      }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '这是通用权限门，不绑定厂商。调用方自己提供 URL、鉴权和请求体；App 不会把站点 Cookie 自动发给第三方。' +
        '关闭时 ExternalAI.request 会直接抛出 external-ai-disabled。'
    }));

    body.appendChild(Kit.section('当前站点'));
    var site = App.siteId ? DB.site(App.siteId) : null;
    body.appendChild(Kit.row({
      title: site ? (site.name || site.id) : '没有活动站点',
      desc: '打开独立日志 / 解析控制台',
      right: '打开',
      arrow: !!site,
      onClick: site ? function () { App.go('site-console', { site: site.id }); } : null
    }));
  };
})();
