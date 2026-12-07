/* home.js — T-1 主页（软件门面，永不随站点变化）
   数据源：全部本地（DB.cfg / DB.sites / DB.hist），**主页不发任何网络请求**（docs/07 T-1 专属规则）。
   包含：顶栏站点切换（V-01）+ 🎨 主页自定义（V-09）/ 欢迎语 / 功能卡宫格（C-18）/
        我的站点 / 继续观看 / 公告条 / 底部署名。
   长按菜单（C-10 浮层）：站点卡（脚本小程序）/ 继续观看卡（历史）各一套操作菜单；
        手势 = 触摸按住 500ms（位移 >10px 或提前抬起不触发），桌面右键 contextmenu 等价。
   7 态：本页纯本地渲染（秒开）→ loading / offline / invalid 不适用；
        ready、empty（无站点 / 无历史）、error（整体渲染异常）、partial（单区块降级）已实现。 */
(function () {
  /* ---------------- 注册 Tab ---------------- */
  App.tabs['home'] = function (root) {
    root.innerHTML = '';
    try {
      HomeRender.render(root);
      HomeBg.apply(root);
    } catch (e) {
      /* boot 也会兜底，这里自己先兜：绝不白屏 */
      Log.err('主页渲染失败: ' + e.message);
      root.innerHTML = '';
      UI.state(root, 'error', { msg: '主页加载失败：' + HomeRender.firstLine(e.message), retry: () => App.renderTab() });
    }
  };

  App.tabs['home'].openCustomize = function () { if (window.HomeCustomize) window.HomeCustomize(); };

})();
