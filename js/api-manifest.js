/* api-manifest.js — 内置模块 API 清单（纯数据 + 两个补全辅助函数）
   用途：编辑器补全 / 文档检索。站点脚本在页面上下文里执行，
   UI / Kit / Net / DB / App / Engine / Kernel / Log / Py / CacheStore /
   Themes / C(Components) / SandboxHtml / Screenshot 都是全局可用的内置模块，
   不需要 import。这里只描述真实存在的公开方法，签名里的 `?` 表示可选参数。

   schema（每个模块）：
     { name, kind: 'js'|'py'|'both', doc, methods: [ { name, sig, doc,
       params: [{name, type, doc}], ret, example } ] }

   辅助：
     ApiManifest.search(q)        → [{ module, method }]
     ApiManifest.completions(预)  → [{ label, detail, info, insert }]
*/
(function () {
  'use strict';

  var ApiManifest = {
    version: '1',
    modules: [

      /* ================= UI ================= */
      {
        name: 'UI',
        kind: 'js',
        doc: '界面与组件：状态页、浮层、toast、blocks 组件渲染',
        methods: [
          {
            name: 'state',
            sig: 'UI.state(el, kind, o?)',
            doc: '把 7 态状态（loading/empty/error/offline/invalid）渲染进元素并绑定重试按钮',
            params: [
              { name: 'el', type: 'Element', doc: '容器元素' },
              { name: 'kind', type: 'string', doc: 'loading / empty / error / offline / invalid' },
              { name: 'o', type: 'object?', doc: '{ msg, title, btn, retry, trace, noBtn, kind }' }
            ],
            ret: 'void',
            example: "UI.state(document.getElementById('pageview'), 'error', { msg: '加载失败', retry: function () { App.refresh() } })"
          },
          {
            name: 'stateHTML',
            sig: 'UI.stateHTML(kind, o?)',
            doc: '返回状态页 HTML 字符串（loading 时按 o.kind 给骨架）',
            params: [
              { name: 'kind', type: 'string', doc: '状态名' },
              { name: 'o', type: 'object?', doc: '{ msg, title, btn, trace, noBtn, kind }' }
            ],
            ret: 'string',
            example: "box.innerHTML = UI.stateHTML('empty', { msg: '还没有收藏' })"
          },
          {
            name: 'skeleton',
            sig: 'UI.skeleton(kind?)',
            doc: '骨架屏 HTML：hero / list / rows，其它值给通用骨架',
            params: [{ name: 'kind', type: 'string?', doc: '骨架类型' }],
            ret: 'string',
            example: "document.getElementById('tabpage').innerHTML = UI.skeleton('list')"
          },
          {
            name: 'errbar',
            sig: 'UI.errbar(msg, retry?, el?)',
            doc: '区块级降级错误条（返回 DOM 元素，点「重试」调用 retry）',
            params: [
              { name: 'msg', type: 'string', doc: '错误文案' },
              { name: 'retry', type: 'function?', doc: '重试回调' },
              { name: 'el', type: 'Element?', doc: '预留参数' }
            ],
            ret: 'Element',
            example: "box.appendChild(UI.errbar('加载失败', function () { load() }))"
          },
          {
            name: 'topbar',
            sig: 'UI.topbar(o?)',
            doc: '生成顶栏元素（返回按钮 + 标题 + 右侧图标按钮）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ title, sub, html, back=false 隐藏返回, right:[{i,act,label,cls,dot,on}], solid }'
            }],
            ret: 'Element',
            example: "root.appendChild(UI.topbar({ title: '详情', right: [{ i: '点', act: 'more', on: function () { UI.toast('more') } }] }))"
          },
          {
            name: 'sheet',
            sig: 'UI.sheet(html, o?)',
            doc: '打开底部面板（可叠加），返回面板内容节点',
            params: [
              { name: 'html', type: 'string', doc: '面板 HTML' },
              { name: 'o', type: 'object?', doc: '{ onOpen(panelBody) }' }
            ],
            ret: 'Element',
            example: "UI.sheet('<div class=\"pad\">你好</div>')"
          },
          {
            name: 'closeSheet',
            sig: 'UI.closeSheet()',
            doc: '关闭底部面板；有叠加层时先回退到上一层',
            params: [],
            ret: 'void',
            example: 'UI.closeSheet()'
          },
          {
            name: 'dialog',
            sig: 'UI.dialog(o?)',
            doc: '确认对话框（危险操作给 danger:true）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ title, msg, okText, cancelText, cancel=false 隐藏取消, danger, onOk, onOpen }'
            }],
            ret: 'void',
            example: "UI.dialog({ title: '删除', msg: '不可恢复', danger: true, onOk: function () { UI.toast('已删除') } })"
          },
          {
            name: 'closeDialog',
            sig: 'UI.closeDialog()',
            doc: '关闭确认对话框',
            params: [],
            ret: 'void',
            example: 'UI.closeDialog()'
          },
          {
            name: 'toast',
            sig: 'UI.toast(msg, ms?)',
            doc: '显示一条短提示（自动消失）',
            params: [
              { name: 'msg', type: 'string', doc: '提示文案' },
              { name: 'ms', type: 'number?', doc: '显示时长，默认 1600' }
            ],
            ret: 'void',
            example: "UI.toast('已保存')"
          },
          {
            name: 'copyText',
            sig: 'UI.copyText(text, okMsg?, failMsg?)',
            doc: '复制文本到剪贴板；失败时弹面板让用户手动复制',
            params: [
              { name: 'text', type: 'string', doc: '要复制的文本' },
              { name: 'okMsg', type: 'string?', doc: '成功提示，默认「已复制」' },
              { name: 'failMsg', type: 'string?', doc: '预留失败文案' }
            ],
            ret: 'void',
            example: "UI.copyText('https://example.com', '已复制链接')"
          },
          {
            name: 'loading.start',
            sig: 'UI.loading.start(o?)',
            doc: '开始加载指示：顶部进度条 / 文字胶囊 / 自定义 HTML；返回本次加载的 token（也支持 .progress()/.text()/.done() 链式调用）',
            params: [{
              name: 'o', type: 'object?',
              doc: "{ mode: 'bar'|'progress'|'spinner'|'none'|'custom', text, progress, html }"
            }],
            ret: 'token',
            example: "UI.loading.start({ mode: 'spinner', text: '加载中' })"
          },
          {
            name: 'loading.progress',
            sig: 'UI.loading.progress(p)',
            doc: '设置确定进度（0–100），自动切换到进度条模式',
            params: [{ name: 'p', type: 'number', doc: '百分比' }],
            ret: 'UI.loading',
            example: 'UI.loading.progress(60)'
          },
          {
            name: 'loading.text',
            sig: 'UI.loading.text(t)',
            doc: '更新文字胶囊内容',
            params: [{ name: 't', type: 'string', doc: '文案' }],
            ret: 'UI.loading',
            example: "UI.loading.text('正在解析第 2 页')"
          },
          {
            name: 'loading.done',
            sig: 'UI.loading.done(token?)',
            doc: '结束本次加载指示（至少显示 320ms 后淡出）；传入 start 返回的 token 时只结算那一次，旧请求迟到的 done 不会关掉新加载；不传时结算最早一次未完成的 start',
            params: [{ name: 'token', type: 'any?', doc: 'start() 返回的 token（可选）' }],
            ret: 'void',
            example: 'UI.loading.done()'
          },
          {
            name: 'loading.cancel',
            sig: 'UI.loading.cancel()',
            doc: '立即收起加载指示并作废所有在途代际（切 Tab / 返回 / 跳转时由 App 自动调用）',
            params: [],
            ret: 'void',
            example: 'UI.loading.cancel()'
          },
          {
            name: 'loading.fail',
            sig: 'UI.loading.fail(msg?)',
            doc: '加载失败态：进度条转红并显示错误文案',
            params: [{ name: 'msg', type: 'string?', doc: '失败文案' }],
            ret: 'void',
            example: "UI.loading.fail('请求超时')"
          },
          {
            name: 'registerComponent',
            sig: 'UI.registerComponent(type, def)',
            doc: '注册 blocks 组件：def 可以是渲染函数或 { render }',
            params: [
              { name: 'type', type: 'string', doc: '块类型名（小写）' },
              { name: 'def', type: 'function|object', doc: 'render(b) → HTML 字符串' }
            ],
            ret: 'boolean',
            example: "UI.registerComponent('hello', function (b) { return '<b>' + String(b.text || '') + '</b>' })"
          },
          {
            name: 'blocks',
            sig: 'UI.blocks(list)',
            doc: '把组件块数组渲染成 HTML（白名单字段，自动套 .cb 外壳）',
            params: [{ name: 'list', type: 'Array', doc: '块对象数组' }],
            ret: 'string',
            example: "el.innerHTML = UI.blocks([{ type: 'title', text: '你好' }, { type: 'text', text: '正文' }])"
          },
          {
            name: 'block',
            sig: 'UI.block(b)',
            doc: '渲染单个组件块',
            params: [{ name: 'b', type: 'object', doc: '块对象，至少有 type' }],
            ret: 'string',
            example: "UI.block({ type: 'button', text: '打开', action: { type: 'load', url: '/list' } })"
          },
          {
            name: 'bindBlocks',
            sig: 'UI.bindBlocks(root, ctx?)',
            doc: '给已插入的 blocks 绑定事件（on/action/data-cb-url/菜单/拖动）',
            params: [
              { name: 'root', type: 'Element', doc: '包含 blocks 的容器' },
              { name: 'ctx', type: 'object?', doc: '{ load(url), open(url), play() }' }
            ],
            ret: 'void',
            example: "root.innerHTML = UI.blocks(blocks); UI.bindBlocks(root, { load: function (u) { App.go('list', { url: u }) } })"
          },
          {
            name: 'bindCards',
            sig: 'UI.bindCards(root)',
            doc: '给 .card[data-u] 卡片绑定点击：跳转详情页',
            params: [{ name: 'root', type: 'Element', doc: '卡片容器' }],
            ret: 'void',
            example: 'UI.bindCards(root)'
          },
          {
            name: 'applyActionResult',
            sig: 'UI.applyActionResult(out, el, ctx?)',
            doc: '处理后端/回调返回协议：URL 字符串、{url}、{reload}、{toast}、{patch}、{data}、{sheet}',
            params: [
              { name: 'out', type: 'any', doc: '回调返回值' },
              { name: 'el', type: 'Element', doc: '触发元素' },
              { name: 'ctx', type: 'object?', doc: '命令式上下文（可省略）' }
            ],
            ret: 'void',
            example: "Engine.callAction(App.siteId, 'apply', {}, ctx).then(function (r) { if (r.ok) UI.applyActionResult(r.result, el, ctx) })"
          },
          {
            name: 'patchBlock',
            sig: 'UI.patchBlock(id, props)',
            doc: '按组件 id 局部更新：text/value/checked/disabled/hidden/className/style',
            params: [
              { name: 'id', type: 'string', doc: '块的 id' },
              { name: 'props', type: 'object', doc: '要更新的属性' }
            ],
            ret: 'boolean',
            example: "UI.patchBlock('title1', { text: '新标题' })"
          },
          {
            name: 'renderTarget',
            sig: 'UI.renderTarget(id, blocks)',
            doc: '把 blocks 渲染进 id 容器（frame 区域），不重载页面',
            params: [
              { name: 'id', type: 'string', doc: '容器块 id' },
              { name: 'blocks', type: 'Array', doc: '块数组' }
            ],
            ret: 'boolean',
            example: "UI.renderTarget('listbox', [{ type: 'text', text: '已更新' }])"
          },
          {
            name: 'appendTarget',
            sig: 'UI.appendTarget(id, blocks, before?)',
            doc: '向 id 容器追加 blocks（before=true 插到最前）',
            params: [
              { name: 'id', type: 'string', doc: '容器块 id' },
              { name: 'blocks', type: 'Array', doc: '块数组' },
              { name: 'before', type: 'boolean?', doc: '是否插到开头' }
            ],
            ret: 'boolean',
            example: "UI.appendTarget('logbox', [{ type: 'text', text: '新一行' }])"
          },
          {
            name: 'replaceTarget',
            sig: 'UI.replaceTarget(id, blocks)',
            doc: '用 blocks 替换 id 容器自身',
            params: [
              { name: 'id', type: 'string', doc: '要替换的块 id' },
              { name: 'blocks', type: 'Array', doc: '块数组' }
            ],
            ret: 'boolean',
            example: "UI.replaceTarget('oldbox', [{ type: 'text', text: '换掉了' }])"
          },
          {
            name: 'removeTarget',
            sig: 'UI.removeTarget(id)',
            doc: '按组件 id 删除元素',
            params: [{ name: 'id', type: 'string', doc: '块 id' }],
            ret: 'boolean',
            example: "UI.removeTarget('tmpbox')"
          },
          {
            name: 'makeActionCtx',
            sig: 'UI.makeActionCtx(el, base?)',
            doc: '构造命令式动作上下文：render/append/prepend/replace/remove/patch/navigate/toast/loading',
            params: [
              { name: 'el', type: 'Element', doc: '触发元素' },
              { name: 'base', type: 'object?', doc: '{ load, reload, data }' }
            ],
            ret: 'object',
            example: "var ctx = UI.makeActionCtx(el, { load: function (u) { App.go('list', { url: u }) } }); ctx.toast('ok')"
          },
          {
            name: 'card',
            sig: 'UI.card(it, i?)',
            doc: '单张卡片 HTML（.card[data-u]），配合 UI.bindCards 使用',
            params: [
              { name: 'it', type: 'object', doc: '{ url, title, pic, desc, site }' },
              { name: 'i', type: 'number?', doc: '序号（预留）' }
            ],
            ret: 'string',
            example: "UI.card({ title: '示例', pic: 'https://x/1.jpg', url: 'https://x/v/1' })"
          },
          {
            name: 'grid',
            sig: 'UI.grid(cards, cls?)',
            doc: '卡片网格 HTML',
            params: [
              { name: 'cards', type: 'Array', doc: '卡片数组' },
              { name: 'cls', type: 'string?', doc: '额外 class' }
            ],
            ret: 'string',
            example: "el.innerHTML = UI.grid(cards); UI.bindCards(el)"
          },
          {
            name: 'row',
            sig: 'UI.row(o)',
            doc: '设置行 HTML（标题/说明/右值/箭头）',
            params: [{
              name: 'o', type: 'object',
              doc: '{ title, desc, right, arrow, danger, act, icon }'
            }],
            ret: 'string',
            example: "UI.row({ title: '语言', right: '简体中文', arrow: true })"
          },
          {
            name: 'switchRow',
            sig: 'UI.switchRow(o)',
            doc: '开关行 HTML（data-swrow，配合页面的开关事件）',
            params: [{ name: 'o', type: 'object', doc: '{ title, desc, on, act }' }],
            ret: 'string',
            example: "UI.switchRow({ title: '自动播放', on: true, act: 'autoplay' })"
          },
          {
            name: 'badge',
            sig: 'UI.badge(t)',
            doc: '小徽标 HTML',
            params: [{ name: 't', type: 'string', doc: '徽标文本' }],
            ret: 'string',
            example: "UI.badge('新')"
          },
          {
            name: 'avatarHTML',
            sig: 'UI.avatarHTML(v, fb?)',
            doc: '头像 HTML：emoji 直接显示，URL 走 img 并在失败时回退',
            params: [
              { name: 'v', type: 'string', doc: 'emoji 或图片 URL' },
              { name: 'fb', type: 'string?', doc: '回退 emoji，默认 🐍' }
            ],
            ret: 'string',
            example: "UI.avatarHTML('🐍')"
          },
          {
            name: 'applyTheme',
            sig: 'UI.applyTheme()',
            doc: '按 DB.cfg() 重新应用主题/皮肤/强调色/字号/用户 CSS',
            params: [],
            ret: 'void',
            example: 'UI.applyTheme()'
          },
          {
            name: 'injectStyles',
            sig: 'UI.injectStyles(styles, scope?)',
            doc: '注入自定义 CSS（按 id 去重），返回生效的 id 数组',
            params: [
              { name: 'styles', type: 'object|Array', doc: '{ id: css } 或 [{ id, css }]' },
              { name: 'scope', type: 'string?', doc: '作用域，默认 global' }
            ],
            ret: 'Array',
            example: "UI.injectStyles({ card: '.ui-card{outline:1px solid #333}' })"
          },
          {
            name: 'clearAllStyles',
            sig: 'UI.clearAllStyles()',
            doc: '清掉所有通过 injectStyles 注入的样式（切页面时调用）',
            params: [],
            ret: 'void',
            example: 'UI.clearAllStyles()'
          }
        ]
      },

      /* ================= Kit ================= */
      {
        name: 'Kit',
        kind: 'js',
        doc: 'DOM/布局/控件门面：返回真实 DOM 元素（UI 的同名方法多返回 HTML 字符串）',
        methods: [
          {
            name: 'el',
            sig: 'Kit.el(tag, cls?, attrs?)',
            doc: '创建元素；attrs 支持 text/html/onClick，其余走 setAttribute',
            params: [
              { name: 'tag', type: 'string', doc: '标签名' },
              { name: 'cls', type: 'string?', doc: 'className' },
              { name: 'attrs', type: 'object?', doc: '{ text, html, onClick, ...attributes }' }
            ],
            ret: 'Element',
            example: "var box = Kit.el('div', 'pad', { text: '你好' })"
          },
          {
            name: 'button',
            sig: 'Kit.button(o?)',
            doc: '按钮元素（.btn，variant: pri/ghost/soft/danger）',
            params: [{ name: 'o', type: 'object?', doc: '{ label, variant, block, disabled, onClick }' }],
            ret: 'Element',
            example: "Kit.button({ label: '保存', variant: 'pri', onClick: function () { UI.toast('已保存') } })"
          },
          {
            name: 'input',
            sig: 'Kit.input(o?)',
            doc: '单行输入框元素',
            params: [{ name: 'o', type: 'object?', doc: '{ type, placeholder, value, onInput(value, event) }' }],
            ret: 'Element',
            example: "Kit.input({ placeholder: '搜索', onInput: function (v) { Log.info(v) } })"
          },
          {
            name: 'select',
            sig: 'Kit.select(o?)',
            doc: '下拉选择元素',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ options: [{ v, label }], value, cls, onChange(v) }'
            }],
            ret: 'Element',
            example: "Kit.select({ options: [{ v: 'a', label: 'A' }], value: 'a', onChange: function (v) { Log.info(v) } })"
          },
          {
            name: 'textarea',
            sig: 'Kit.textarea(o?)',
            doc: '多行输入框元素',
            params: [{ name: 'o', type: 'object?', doc: '{ rows, placeholder, value, onInput(value) }' }],
            ret: 'Element',
            example: "Kit.textarea({ rows: 4, placeholder: '备注' })"
          },
          {
            name: 'picker',
            sig: 'Kit.picker(o?)',
            doc: '底部弹出选择器（自动上下翻转，点外部关闭）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ options: [{ v, label }], value, placeholder, onChange(v) }'
            }],
            ret: 'Element',
            example: "Kit.picker({ options: [{ v: 1, label: '第一集' }], value: 1, onChange: function (v) { Log.info(v) } })"
          },
          {
            name: 'field',
            sig: 'Kit.field(o?)',
            doc: '设置字段（标题 + 控件 + 说明）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ label|title, value, desc, control（缺省用 input） }'
            }],
            ret: 'Element',
            example: "Kit.field({ title: '超时', desc: '秒', control: Kit.input({ value: '20' }) })"
          },
          {
            name: 'slider',
            sig: 'Kit.slider(o?)',
            doc: '滑块字段（带数值显示）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ min, max, step, value, title, desc, format(v), onChange(n) }'
            }],
            ret: 'Element',
            example: "Kit.slider({ min: 0, max: 100, value: 30, title: '音量', onChange: function (n) { Log.info(n) } })"
          },
          {
            name: 'segmented',
            sig: 'Kit.segmented(o?)',
            doc: '分段选择控件',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ items: [{ v, label }], value, onChange(v) }'
            }],
            ret: 'Element',
            example: "Kit.segmented({ items: [{ v: 'a', label: '列表' }, { v: 'b', label: '网格' }], value: 'a' })"
          },
          {
            name: 'row',
            sig: 'Kit.row(o?)',
            doc: '设置行元素（返回 DOM，不是 HTML 字符串）',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ title, desc, right, arrow, onClick }'
            }],
            ret: 'Element',
            example: "Kit.row({ title: '关于', arrow: true, onClick: function () { App.go('settings.about') } })"
          },
          {
            name: 'switchRow',
            sig: 'Kit.switchRow(o?)',
            doc: '开关行元素；onChange 返回 false 表示用户取消，开关回弹',
            params: [{
              name: 'o', type: 'object?',
              doc: '{ title, desc, on, onChange(next) }'
            }],
            ret: 'Element',
            example: "Kit.switchRow({ title: '完全权限', on: false, onChange: function (on) { DB.setCfg({ fullAccess: on }); return true } })"
          }
        ]
      },

      /* ================= Net ================= */
      {
        name: 'Net',
        kind: 'js',
        doc: '网络层：优先 Java 桥（OkHttp + DoH/代理/站点 headers），无桥时退化浏览器 fetch',
        methods: [
          {
            name: 'request',
            sig: 'Net.request(method, url, opt?)',
            doc: '底层请求；Promise 额外带 .id / .cancel()，失败 reject 带 .code',
            params: [{
              name: 'opt', type: 'object?',
              doc: '{ headers, site, encoding, timeout(秒), binary, body, method }'
            }],
            ret: 'Promise<{status,url,txt,bytes,ms,headers}>',
            example: "Net.request('GET', 'https://example.com', { timeout: 10 }).then(function (r) { Log.info(r.status + ' ' + r.txt.length + 'B') })"
          },
          {
            name: 'get',
            sig: 'Net.get(url, opt?)',
            doc: 'GET 并返回文本（自动带站点 headers）',
            params: [
              { name: 'url', type: 'string', doc: '地址' },
              { name: 'opt', type: 'object?', doc: '{ site, headers, timeout, encoding }' }
            ],
            ret: 'Promise<string>',
            example: "Net.get('https://example.com', { site: App.siteId }).then(function (html) { Log.info(html.length + ' 字节') })"
          },
          {
            name: 'bytes',
            sig: 'Net.bytes(url, opt?)',
            doc: 'GET 并返回二进制（Uint8Array）',
            params: [
              { name: 'url', type: 'string', doc: '地址' },
              { name: 'opt', type: 'object?', doc: '{ site, headers, timeout }' }
            ],
            ret: 'Promise<Uint8Array>',
            example: "Net.bytes('https://example.com/a.png').then(function (u8) { Log.info(u8.length) })"
          },
          {
            name: 'webFetch',
            sig: 'Net.webFetch(url, opt?)',
            doc: '用 WebView 抓页面（带真实 UA/Cookie，可过部分挑战页）',
            params: [
              { name: 'url', type: 'string', doc: '地址' },
              { name: 'opt', type: 'object?', doc: '{ ua, timeout(ms，默认 120000) }' }
            ],
            ret: 'Promise<{txt,url,status,webview,ms}>',
            example: "Net.webFetch(url).then(function (r) { Log.info(r.txt.length + ' 字节') })"
          },
          {
            name: 'webOpen',
            sig: 'Net.webOpen(url)',
            doc: '打开内嵌登录窗口，返回最终地址与 Cookie',
            params: [{ name: 'url', type: 'string', doc: '登录页地址' }],
            ret: 'Promise<{url,cookie,ms}>',
            example: "Net.webOpen('https://example.com/login').then(function (r) { Log.info(r.cookie) })"
          },
          {
            name: 'cookies',
            sig: 'Net.cookies(url)',
            doc: '同步读取 WebView 里该地址的 Cookie（无桥返回空串）',
            params: [{ name: 'url', type: 'string', doc: '地址' }],
            ret: 'string',
            example: "var ck = Net.cookies('https://example.com'); Log.info(ck)"
          },
          {
            name: 'mediaProxy',
            sig: 'Net.mediaProxy(url, site?)',
            doc: '给媒体地址套站点代理，返回可用地址（不支持时原样返回）',
            params: [
              { name: 'url', type: 'string', doc: '媒体地址' },
              { name: 'site', type: 'string?', doc: '站点 id' }
            ],
            ret: 'string',
            example: "var src = Net.mediaProxy(m3u8, App.siteId)"
          },
          {
            name: 'config',
            sig: 'Net.config(patch?)',
            doc: '更新网络配置并同步给 Java 桥',
            params: [{ name: 'patch', type: 'object?', doc: '{ mode, proxy, doh, ua, timeout }' }],
            ret: 'object',
            example: "Net.config({ timeout: 30 })"
          },
          {
            name: 'cfg',
            sig: 'Net.cfg()',
            doc: '读取当前网络配置副本',
            params: [],
            ret: 'object',
            example: 'var c = Net.cfg(); Log.info(c.mode)'
          },
          {
            name: 'headersFor',
            sig: 'Net.headersFor(site?)',
            doc: '合并请求头：站点 > 全局 > 默认（UA/Referer/Cookie/自定义）',
            params: [{ name: 'site', type: 'string?', doc: '站点 id' }],
            ret: 'object',
            example: 'var h = Net.headersFor(App.siteId)'
          },
          {
            name: 'cancel',
            sig: 'Net.cancel(id, msg?)',
            doc: '取消一个进行中的请求（id 来自 request 返回的 Promise.id）',
            params: [
              { name: 'id', type: 'string', doc: '请求 id' },
              { name: 'msg', type: 'string?', doc: '取消原因' }
            ],
            ret: 'void',
            example: "var p = Net.request('GET', url); Net.cancel(p.id, '页面离开')"
          },
          {
            name: 'cancelAll',
            sig: 'Net.cancelAll(msg?)',
            doc: '取消所有进行中的请求',
            params: [{ name: 'msg', type: 'string?', doc: '取消原因' }],
            ret: 'void',
            example: "Net.cancelAll('切页')"
          },
          {
            name: 'pendingCount',
            sig: 'Net.pendingCount()',
            doc: '当前未完成请求数',
            params: [],
            ret: 'number',
            example: 'Log.info(Net.pendingCount())'
          },
          {
            name: 'errObj',
            sig: 'Net.errObj(e, extra?)',
            doc: '任意异常转统一错误对象 {ok:false, error, code, status?, url?, trace?}',
            params: [
              { name: 'e', type: 'Error|any', doc: '异常' },
              { name: 'extra', type: 'object?', doc: '附加字段' }
            ],
            ret: 'object',
            example: "Net.get(url).catch(function (e) { UI.toast(Net.errObj(e).error) })"
          },
          {
            name: 'classify',
            sig: 'Net.classify(e)',
            doc: '异常归类到稳定错误码：timeout/dns/tls/http/connect/cancel/script/parse/py/unknown',
            params: [{ name: 'e', type: 'any', doc: '异常或错误消息' }],
            ret: 'string',
            example: "var code = Net.classify(err)"
          },
          {
            name: 'unwrap',
            sig: 'Net.unwrap(u8)',
            doc: 'PNG roUd 解包 → {kind:"m3u8",text} 或 {kind:"ts",bytes}',
            params: [{ name: 'u8', type: 'Uint8Array', doc: 'PNG 字节' }],
            ret: 'Promise<object|null>',
            example: "Net.unwrap(u8).then(function (r) { if (r) Log.info(r.kind) })"
          },
          {
            name: 'playSource',
            sig: 'Net.playSource(url, opt?)',
            doc: '抓播放源：识别 m3u8 / PNG 封装 / JSON / 二进制',
            params: [
              { name: 'url', type: 'string', doc: '播放地址' },
              { name: 'opt', type: 'object?', doc: '{ site, headers }' }
            ],
            ret: 'Promise<{kind,text?,bytes?}>',
            example: "Net.playSource(url).then(function (s) { if (s.kind === 'm3u8') Player.open({ url: s.text }) })"
          }
        ]
      },

      /* ================= DB ================= */
      {
        name: 'DB',
        kind: 'js',
        doc: '本地存储：配置/站点/收藏/历史/下载/进度/日志/备份/缓存',
        methods: [
          {
            name: 'cfg',
            sig: 'DB.cfg()',
            doc: '读取完整配置（缺字段用默认值补齐）',
            params: [],
            ret: 'object',
            example: 'var c = DB.cfg(); Log.info(c.skin)'
          },
          {
            name: 'setCfg',
            sig: 'DB.setCfg(patch)',
            doc: '深合并写入配置，并自动刷新主题与网络配置',
            params: [{ name: 'patch', type: 'object', doc: '要合并的字段' }],
            ret: 'object',
            example: "DB.setCfg({ theme: 'light', home: { sites: false } })"
          },
          {
            name: 'netCfg',
            sig: 'DB.netCfg()',
            doc: '从配置派生的网络参数（mode/proxy/doh/timeout/ua）',
            params: [],
            ret: 'object',
            example: 'var n = DB.netCfg(); Log.info(n.mode)'
          },
          {
            name: 'sites',
            sig: 'DB.sites()',
            doc: '全部站点（脚本）数组',
            params: [],
            ret: 'Array',
            example: 'DB.sites().forEach(function (s) { Log.info(s.name) })'
          },
          {
            name: 'site',
            sig: 'DB.site(id)',
            doc: '按 id 取站点，不存在返回 null',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'object|null',
            example: 'var s = DB.site(App.siteId)'
          },
          {
            name: 'saveSite',
            sig: 'DB.saveSite(s)',
            doc: '新增/更新站点（按 id 合并）；重名会抛 DUPLICATE_NAME',
            params: [{ name: 's', type: 'object', doc: '站点对象，必须有 id' }],
            ret: 'object',
            example: "DB.saveSite({ id: 'demo', name: '示例站', type: 'js', site: 'https://example.com' })"
          },
          {
            name: 'delSite',
            sig: 'DB.delSite(id)',
            doc: '删除站点并清理其缓存/播放状态（可恢复快照）',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'void',
            example: "DB.delSite('demo')"
          },
          {
            name: 'toggleSite',
            sig: 'DB.toggleSite(id)',
            doc: '切换站点启用/禁用',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'void',
            example: 'DB.toggleSite(App.siteId)'
          },
          {
            name: 'enabledSites',
            sig: 'DB.enabledSites()',
            doc: '只返回启用中的站点',
            params: [],
            ret: 'Array',
            example: 'Log.info(DB.enabledSites().length)'
          },
          {
            name: 'fav',
            sig: 'DB.fav()',
            doc: '收藏列表（最多 500 条）',
            params: [],
            ret: 'Array',
            example: 'DB.fav().forEach(function (x) { Log.info(x.title) })'
          },
          {
            name: 'toFav',
            sig: 'DB.toFav(it)',
            doc: '切换收藏：已在收藏则移除并返回 false，否则加入并返回 true',
            params: [{ name: 'it', type: 'object', doc: '{ url, title, pic, site }' }],
            ret: 'boolean',
            example: "var on = DB.toFav({ url: url, title: '标题', site: App.siteId }); UI.toast(on ? '已收藏' : '已取消')"
          },
          {
            name: 'isFav',
            sig: 'DB.isFav(url)',
            doc: '判断 URL 是否已收藏',
            params: [{ name: 'url', type: 'string', doc: '地址' }],
            ret: 'boolean',
            example: "if (DB.isFav(url)) UI.toast('已收藏')"
          },
          {
            name: 'removeFav',
            sig: 'DB.removeFav(url)',
            doc: '移除一条收藏，返回移除数量',
            params: [{ name: 'url', type: 'string', doc: '地址' }],
            ret: 'number',
            example: "DB.removeFav(url)"
          },
          {
            name: 'hist',
            sig: 'DB.hist()',
            doc: '浏览历史（最多 500 条）',
            params: [],
            ret: 'Array',
            example: 'DB.hist().slice(0, 10)'
          },
          {
            name: 'pushHist',
            sig: 'DB.pushHist(it)',
            doc: '写一条浏览历史（同 URL 去重并置顶）',
            params: [{ name: 'it', type: 'object', doc: '{ site, id, title, pic, url }' }],
            ret: 'void',
            example: "DB.pushHist({ site: App.siteId, id: pid, title: d.title, pic: d.pic, url: url })"
          },
          {
            name: 'clearHist',
            sig: 'DB.clearHist()',
            doc: '清空浏览历史（先留快照）',
            params: [],
            ret: 'void',
            example: 'DB.clearHist()'
          },
          {
            name: 'addDownload',
            sig: 'DB.addDownload(rec)',
            doc: '新增下载记录（最多 100 条），返回带 id 的记录',
            params: [{ name: 'rec', type: 'object', doc: '{ name, url, status, ... }' }],
            ret: 'object',
            example: "var d = DB.addDownload({ name: 'a.mp4', url: 'https://x/a.mp4', status: 'running' })"
          },
          {
            name: 'updateDownload',
            sig: 'DB.updateDownload(id, patch)',
            doc: '更新下载记录字段',
            params: [
              { name: 'id', type: 'string', doc: '记录 id' },
              { name: 'patch', type: 'object', doc: '要更新的字段' }
            ],
            ret: 'boolean',
            example: "DB.updateDownload('d123', { status: 'done' })"
          },
          {
            name: 'progress',
            sig: 'DB.progress(site, id, ep?)',
            doc: '读取某集播放进度 {pos,dur,at}，没有返回 null',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'id', type: 'string', doc: '内容 id' },
              { name: 'ep', type: 'number?', doc: '集数，默认 0' }
            ],
            ret: 'object|null',
            example: "var p = DB.progress(App.siteId, 'vid123', 1)"
          },
          {
            name: 'setProgress',
            sig: 'DB.setProgress(site, id, ep, pos, dur)',
            doc: '写入播放进度（秒）',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'id', type: 'string', doc: '内容 id' },
              { name: 'ep', type: 'number', doc: '集数' },
              { name: 'pos', type: 'number', doc: '当前秒' },
              { name: 'dur', type: 'number', doc: '总秒' }
            ],
            ret: 'void',
            example: "DB.setProgress(App.siteId, 'vid123', 1, 125, 1440)"
          },
          {
            name: 'lastProgress',
            sig: 'DB.lastProgress(site, id)',
            doc: '该内容最近一集的进度（含 ep 字段），没有返回 null',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'id', type: 'string', doc: '内容 id' }
            ],
            ret: 'object|null',
            example: "var p = DB.lastProgress(App.siteId, pid); Log.info(p && p.ep)"
          },
          {
            name: 'intro',
            sig: 'DB.intro(site, series, ep)',
            doc: '读取片头尾设置 {start,end}',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'series', type: 'string', doc: '剧集 id' },
              { name: 'ep', type: 'number', doc: '集数' }
            ],
            ret: 'object|null',
            example: "var it = DB.intro(App.siteId, pid, ep)"
          },
          {
            name: 'setIntro',
            sig: 'DB.setIntro(site, series, ep, v)',
            doc: '写入片头尾设置',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'series', type: 'string', doc: '剧集 id' },
              { name: 'ep', type: 'number', doc: '集数' },
              { name: 'v', type: 'object', doc: '{ start, end }' }
            ],
            ret: 'void',
            example: "DB.setIntro(App.siteId, pid, ep, { start: 5, end: 85 })"
          },
          {
            name: 'pushSearch',
            sig: 'DB.pushSearch(kw)',
            doc: '记录搜索词（最多 20 条，去重置顶）',
            params: [{ name: 'kw', type: 'string', doc: '关键词' }],
            ret: 'void',
            example: "DB.pushSearch('世界')"
          },
          {
            name: 'pushLog',
            sig: 'DB.pushLog(rec)',
            doc: '把一条日志落盘（Log.add 在 cfg.logPersist=true 时自动调用）',
            params: [{ name: 'rec', type: 'object', doc: '{ t, lv, msg, site }' }],
            ret: 'void',
            example: "DB.pushLog({ lv: 'info', msg: '测试', site: App.siteId })"
          },
          {
            name: 'logs',
            sig: 'DB.logs()',
            doc: '读取已落盘的日志',
            params: [],
            ret: 'Array',
            example: 'DB.logs().slice(-20)'
          },
          {
            name: 'stats',
            sig: 'DB.stats()',
            doc: '统计：{videos, hours, hist, sites, scripts}',
            params: [],
            ret: 'object',
            example: 'var st = DB.stats(); Log.info(st.hours.toFixed(1) + " 小时")'
          },
          {
            name: 'exportAll',
            sig: 'DB.exportAll()',
            doc: '导出备份 JSON 字符串（不含搜索历史/模块/日志）',
            params: [],
            ret: 'string',
            example: 'var txt = DB.exportAll(); UI.copyText(txt)'
          },
          {
            name: 'importAll',
            sig: 'DB.importAll(txt)',
            doc: '导入备份 JSON；格式不对抛异常，校验失败不动数据',
            params: [{ name: 'txt', type: 'string', doc: '备份 JSON' }],
            ret: 'boolean',
            example: 'DB.importAll(txt)'
          },
          {
            name: 'restoreBackup',
            sig: 'DB.restoreBackup(k)',
            doc: '从快照恢复某个存储键（sites/fav/hist/cfg/progress…）',
            params: [{ name: 'k', type: 'string', doc: '存储键名' }],
            ret: 'boolean',
            example: "DB.restoreBackup('sites')"
          },
          {
            name: 'cacheStats',
            sig: 'DB.cacheStats()',
            doc: '缓存占用：{img,video,page,total,keys}（不含 IndexedDB 时也会带上）',
            params: [],
            ret: 'object',
            example: 'var c = DB.cacheStats(); Log.info(c.total)'
          },
          {
            name: 'clearCache',
            sig: 'DB.clearCache(cats?)',
            doc: '按类清 localStorage 缓存 + IndexedDB 页面缓存：img/video/page，返回 Promise<{n,freed}>。' +
              '全量清缓存（含 HLS/文档/模块/WebView）请用 Cache.clearAll() / Cache.clear()',
            params: [{ name: 'cats', type: 'Array?', doc: "['img','video','page']" }],
            ret: 'Promise<object>',
            example: "DB.clearCache(['img', 'video'])"
          },
          {
            name: '_get',
            sig: 'DB._get(k, dflt?)',
            doc: '读取原始存储键（自动 JSON 解析、坏数据隔离）',
            params: [
              { name: 'k', type: 'string', doc: '键名（不含 NS 前缀）' },
              { name: 'dflt', type: 'any?', doc: '缺省值' }
            ],
            ret: 'any',
            example: "var last = DB._get('lastSite', '')"
          },
          {
            name: '_set',
            sig: 'DB._set(k, v)',
            doc: '写入原始存储键（JSON 序列化，带备份与容量处理）',
            params: [
              { name: 'k', type: 'string', doc: '键名' },
              { name: 'v', type: 'any', doc: '值' }
            ],
            ret: 'any',
            example: "DB._set('lastSite', App.siteId)"
          }
        ]
      },

      /* ================= App ================= */
      {
        name: 'App',
        kind: 'js',
        doc: '路由与站点状态：每个 Tab 一条页面栈',
        methods: [
          {
            name: 'go',
            sig: 'App.go(name, params?)',
            doc: '压栈打开第 2 层页面（name 需先 App.pages[name] 注册）',
            params: [
              { name: 'name', type: 'string', doc: '页面名' },
              { name: 'params', type: 'object?', doc: '页面参数' }
            ],
            ret: 'void',
            example: "App.go('detail', { site: App.siteId, url: url })"
          },
          {
            name: 'back',
            sig: 'App.back()',
            doc: '返回上一层（先处理编辑器守卫/对话框/面板）',
            params: [],
            ret: 'boolean',
            example: 'App.back()'
          },
          {
            name: 'replace',
            sig: 'App.replace(name, params?)',
            doc: '替换栈顶页面（不增加栈深）',
            params: [
              { name: 'name', type: 'string', doc: '页面名' },
              { name: 'params', type: 'object?', doc: '页面参数' }
            ],
            ret: 'void',
            example: "App.replace('detail', { site: App.siteId, url: url2 })"
          },
          {
            name: 'setTab',
            sig: 'App.setTab(t)',
            doc: '切换主导航 Tab：home/browse/fav/mine',
            params: [{ name: 't', type: 'string', doc: 'Tab 名' }],
            ret: 'void',
            example: "App.setTab('browse')"
          },
          {
            name: 'home',
            sig: 'App.home()',
            doc: '清空当前 Tab 的页面栈并回到 Tab 根',
            params: [],
            ret: 'void',
            example: 'App.home()'
          },
          {
            name: 'refresh',
            sig: 'App.refresh()',
            doc: '重挂当前页面（先跑清理），保留滚动位置',
            params: [],
            ret: 'void',
            example: 'App.refresh()'
          },
          {
            name: 'renderPage',
            sig: 'App.renderPage()',
            doc: '按当前栈顶渲染页面（有缓存 DOM 时直接放回）',
            params: [],
            ret: 'void',
            example: 'App.renderPage()'
          },
          {
            name: 'tree',
            sig: 'App.tree()',
            doc: '结构树：Tab/页面/状态树/运行时信息（调试与文档用）',
            params: [],
            ret: 'object',
            example: 'Log.info(JSON.stringify(App.tree().runtime))'
          },
          {
            name: 'ensureActiveSite',
            sig: 'App.ensureActiveSite()',
            doc: '保证当前站点存在且启用，否则选第一个启用的站点',
            params: [],
            ret: 'object|null',
            example: 'App.ensureActiveSite()'
          },
          {
            name: 'afterSiteChange',
            sig: 'App.afterSiteChange(reason, preferId?)',
            doc: '站点变更唯一入口：刷新当前站点/主页/浏览顶栏',
            params: [
              { name: 'reason', type: 'string', doc: '原因（写日志）' },
              { name: 'preferId', type: 'string?', doc: '优先选中的站点' }
            ],
            ret: 'void',
            example: "App.afterSiteChange('save:' + id, id)"
          },
          {
            name: 'siteToggle',
            sig: 'App.siteToggle(id)',
            doc: '启用/禁用站点并同步当前站点',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'void',
            example: 'App.siteToggle(App.siteId)'
          },
          {
            name: 'siteRemove',
            sig: 'App.siteRemove(id)',
            doc: '删除站点、使其脚本编译缓存失效并刷新状态',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'void',
            example: "App.siteRemove('demo')"
          },
          {
            name: 'auditState',
            sig: 'App.auditState()',
            doc: '结构化自检，返回 {ok, checks, failures}',
            params: [],
            ret: 'object',
            example: "var r = App.auditState(); if (!r.ok) Log.err('状态不一致 ' + r.failures.length)"
          },
          {
            name: 'cachePageGet',
            sig: 'App.cachePageGet(site, url)',
            doc: '读页面缓存（IndexedDB 优先，localStorage 兜底），按 browseCache 分钟数过期',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' }
            ],
            ret: 'Promise<any|null>',
            example: "App.cachePageGet(App.siteId, url).then(function (d) { if (d) render(d) })"
          },
          {
            name: 'cachePagePut',
            sig: 'App.cachePagePut(site, url, d)',
            doc: '写页面缓存（带脚本签名，脚本一变自动失效）',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'd', type: 'any', doc: '要缓存的数据' }
            ],
            ret: 'Promise<void>',
            example: "App.cachePagePut(App.siteId, url, data)"
          },
          {
            name: 'cachePageClear',
            sig: 'App.cachePageClear(site)',
            doc: '清掉某站点的页面缓存，返回删除的 localStorage 条数',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }],
            ret: 'number',
            example: 'App.cachePageClear(App.siteId)'
          },
          {
            name: 'invalidateHome',
            sig: 'App.invalidateHome()',
            doc: '标记主页缓存失效（站点增删改后调用）；重绘交给 App.dataChanged 合并',
            params: [],
            ret: 'void',
            example: 'App.invalidateHome()'
          },
          {
            name: 'dataChanged',
            sig: 'App.dataChanged(kinds)',
            doc: '数据变更 → 界面刷新的统一入口：让相关页面缓存失效并在下一帧合并重绘一次。' +
              'DB._set 写入 sites/cfg/fav/hist/downloads 时会自动调用，自定义数据源可手动调用。' +
              'kinds 支持 sites/scripts/downloads/history/fav/settings/cache/all。',
            params: [{ name: 'kinds', type: 'string|string[]', doc: '变化的数据类别（all = 全部）' }],
            ret: 'boolean',
            example: "App.dataChanged('sites')"
          },
          {
            name: 'refreshSites',
            sig: 'App.refreshSites(preferId?)',
            doc: '重新选当前站点并清浏览栈、失效主页',
            params: [{ name: 'preferId', type: 'string?', doc: '优先站点' }],
            ret: 'void',
            example: 'App.refreshSites()'
          },
          {
            name: 'apps',
            sig: 'App.apps()',
            doc: '应用库：声明了 app.type 的站点（webapp/blocks/parser/service）',
            params: [],
            ret: 'Array',
            example: 'Media = App.apps()'
          },
          {
            name: 'isApp',
            sig: 'App.isApp(id)',
            doc: '该站点是否声明为应用',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'boolean',
            example: 'if (App.isApp(id)) UI.toast("应用")'
          },
          {
            name: 'tab',
            sig: 'App.tab',
            doc: '当前 Tab 名（home/browse/fav/mine）',
            params: [],
            ret: 'string',
            example: 'Log.info(App.tab)'
          },
          {
            name: 'stacks',
            sig: 'App.stacks',
            doc: '每个 Tab 的页面栈对象 { home: [], browse: [], fav: [], mine: [] }',
            params: [],
            ret: 'object',
            example: "Log.info(App.stacks[App.tab].length)"
          }
        ]
      },

      /* ================= Engine ================= */
      {
        name: 'Engine',
        kind: 'js',
        doc: '脚本编译与执行：JS/Python/规则三类站点统一入口',
        methods: [
          {
            name: 'run',
            sig: 'Engine.run(id, url, opts?)',
            doc: '统一执行入口：抓页面 → 脚本 parse → 返回站点数据',
            params: [{
              name: 'opts', type: 'object?',
              doc: '{ html（已有 HTML 时跳过请求）, site, timeout(ms，默认 12000), signal, intent }'
            }],
            ret: 'Promise<{ok,data,ms}|{ok:false,error,code}>',
            example: "Engine.run(App.siteId, url, { timeout: 15000 }).then(function (r) { if (r.ok) render(r.data); else UI.toast(r.error) })"
          },
          {
            name: 'compile',
            sig: 'Engine.compile(src, id?)',
            doc: '编译 JS 脚本（会真的执行顶层代码），返回脚本对象',
            params: [
              { name: 'src', type: 'string', doc: '脚本源码' },
              { name: 'id', type: 'string?', doc: '脚本 id' }
            ],
            ret: 'object',
            example: "var mod = Engine.compile('export default { parse: function () { return { type: \"list\", cards: [] } } }', 'demo')"
          },
          {
            name: 'validate',
            sig: 'Engine.validate(src, id?)',
            doc: '只做语法检查、不执行脚本；失败抛错',
            params: [
              { name: 'src', type: 'string', doc: '脚本源码' },
              { name: 'id', type: 'string?', doc: '脚本 id' }
            ],
            ret: 'boolean',
            example: "try { Engine.validate(src) } catch (e) { UI.toast(e.message) }"
          },
          {
            name: 'invalidate',
            sig: 'Engine.invalidate(id)',
            doc: '丢弃某站点的已编译脚本缓存（改脚本后必须调用）',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'void',
            example: 'Engine.invalidate(App.siteId)'
          },
          {
            name: 'get',
            sig: 'Engine.get(id)',
            doc: '取已编译脚本对象（未编译时编译并缓存）',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'object',
            example: "var mod = Engine.get(App.siteId); mod.home()"
          },
          {
            name: 'source',
            sig: 'Engine.source(id)',
            doc: '取脚本源码：DB 优先，其次内置脚本',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'string',
            example: 'var src = Engine.source(App.siteId)'
          },
          {
            name: 'init',
            sig: 'Engine.init()',
            doc: '收集 index.html 里内置脚本（script[type="text/plain"][data-script]）',
            params: [],
            ret: 'Engine',
            example: 'Engine.init()'
          },
          {
            name: 'callAction',
            sig: 'Engine.callAction(id, name, args?, ctx?)',
            doc: '调脚本动作：JS 走 actions[name]，Python 走 action_<name>',
            params: [
              { name: 'id', type: 'string', doc: '站点 id' },
              { name: 'name', type: 'string', doc: '动作名' },
              { name: 'args', type: 'object?', doc: '参数' },
              { name: 'ctx', type: 'object?', doc: '动作上下文' }
            ],
            ret: 'Promise<{ok,result}|{ok:false,error}>',
            example: "Engine.callAction(App.siteId, 'apply', { id: 1 }, UI.makeActionCtx(el)).then(function (r) { if (r.ok) UI.applyActionResult(r.result, el) })"
          },
          {
            name: 'config',
            sig: 'Engine.config(id)',
            doc: '取脚本 CONFIG 字段声明',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'object',
            example: 'var c = Engine.config(App.siteId)'
          },
          {
            name: 'homeUrl',
            sig: 'Engine.homeUrl(id)',
            doc: '脚本的首页地址（Py 优先问 Python 的 home()）',
            params: [{ name: 'id', type: 'string', doc: '站点 id' }],
            ret: 'string',
            example: 'var home = Engine.homeUrl(App.siteId)'
          },
          {
            name: 'searchUrl',
            sig: 'Engine.searchUrl(id, kw)',
            doc: '脚本的搜索地址（没有 search() 时拼 /search?q=）',
            params: [
              { name: 'id', type: 'string', doc: '站点 id' },
              { name: 'kw', type: 'string', doc: '关键词' }
            ],
            ret: 'string',
            example: "var u = Engine.searchUrl(App.siteId, '世界')"
          },
          {
            name: 'template',
            sig: 'Engine.template(type?)',
            doc: "新建脚本模板：'js'（默认）/ 'py' / 'rule'",
            params: [{ name: 'type', type: 'string?', doc: '脚本类型' }],
            ret: 'string',
            example: "var src = Engine.template('js')"
          },
          {
            name: 'list',
            sig: 'Engine.list()',
            doc: '脚本清单（DB 站点 + 未落库的内置脚本）',
            params: [],
            ret: 'Array',
            example: 'Engine.list().forEach(function (s) { Log.info(s.id + " " + s.lines) })'
          },
          {
            name: 'ruleParse',
            sig: 'Engine.ruleParse(rule, url, html)',
            doc: '硬解规则执行：DOMParser + CSS 选择器，无需 Java',
            params: [
              { name: 'rule', type: 'object', doc: '规则对象 { list, detail, search, page }' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'html', type: 'string', doc: '页面 HTML' }
            ],
            ret: 'object',
            example: "var data = Engine.ruleParse(DB.site(App.siteId).rule, url, html)"
          },
          {
            name: 'errObj',
            sig: 'Engine.errObj(e, extra?)',
            doc: '异常转统一错误对象（复用 Net 的错误码）',
            params: [
              { name: 'e', type: 'any', doc: '异常' },
              { name: 'extra', type: 'object?', doc: '附加字段' }
            ],
            ret: 'object',
            example: "Engine.run(id, url).then(function (r) { if (!r.ok) UI.toast(r.error) })"
          }
        ]
      },

      /* ================= Kernel ================= */
      {
        name: 'Kernel',
        kind: 'js',
        doc: '应用内核 V2：服务、页面、事件、生命周期、错误边界',
        methods: [
          {
            name: 'registerService',
            sig: 'Kernel.registerService(name, service)',
            doc: '注册服务（同名覆盖），返回该服务',
            params: [
              { name: 'name', type: 'string', doc: '服务名' },
              { name: 'service', type: 'object', doc: '服务对象' }
            ],
            ret: 'object',
            example: "Kernel.registerService('myApi', { ping: function () { return 1 } })"
          },
          {
            name: 'service',
            sig: 'Kernel.service(name)',
            doc: '取已注册服务，没有返回 undefined',
            params: [{ name: 'name', type: 'string', doc: '服务名' }],
            ret: 'object|undefined',
            example: "var api = Kernel.service('myApi')"
          },
          {
            name: 'registerPage',
            sig: 'Kernel.registerPage(name, page)',
            doc: '注册页面渲染函数（App.go 的 name 由此解析）',
            params: [
              { name: 'name', type: 'string', doc: '页面名' },
              { name: 'page', type: 'function', doc: 'render(root, params, st)' }
            ],
            ret: 'function',
            example: "Kernel.registerPage('hello', function (root) { root.innerHTML = '<div class=\"pad\">你好</div>' })"
          },
          {
            name: 'page',
            sig: 'Kernel.page(name)',
            doc: '取已注册页面的渲染函数',
            params: [{ name: 'name', type: 'string', doc: '页面名' }],
            ret: 'function|undefined',
            example: "var def = Kernel.page('detail')"
          },
          {
            name: 'on',
            sig: 'Kernel.on(name, fn)',
            doc: '订阅事件，返回取消订阅函数',
            params: [
              { name: 'name', type: 'string', doc: '事件名，如 page:ready' },
              { name: 'fn', type: 'function', doc: '回调' }
            ],
            ret: 'function',
            example: "var off = Kernel.on('page:ready', function (e) { Log.info(e.params) })"
          },
          {
            name: 'emit',
            sig: 'Kernel.emit(name, payload?)',
            doc: '触发事件（监听器抛错不影响其它监听器）',
            params: [
              { name: 'name', type: 'string', doc: '事件名' },
              { name: 'payload', type: 'any?', doc: '负载' }
            ],
            ret: 'void',
            example: "Kernel.emit('site:changed', { id: App.siteId })"
          },
          {
            name: 'mount',
            sig: 'Kernel.mount(page, root, params, st?)',
            doc: '页面统一挂载入口：同步/异步页面共用错误边界与清理上下文',
            params: [
              { name: 'page', type: 'function', doc: '页面渲染函数' },
              { name: 'root', type: 'Element', doc: '根节点' },
              { name: 'params', type: 'object', doc: '页面参数' },
              { name: 'st', type: 'object?', doc: '栈项（保存 cleanups）' }
            ],
            ret: 'any',
            example: 'Kernel.mount(def, root, {})'
          },
          {
            name: 'runCleanup',
            sig: 'Kernel.runCleanup(st?)',
            doc: '执行页面注册的清理函数（先页面级，再全局队列）',
            params: [{ name: 'st', type: 'object?', doc: '栈项' }],
            ret: 'void',
            example: 'Kernel.runCleanup(st)'
          }
        ]
      },

      /* ================= Log ================= */
      {
        name: 'Log',
        kind: 'js',
        doc: '内存日志（环形 500 条，可落盘；URL 中的 token/key 会被脱敏）',
        methods: [
          {
            name: 'info',
            sig: 'Log.info(m, opt?)',
            doc: '写一条普通日志',
            params: [
              { name: 'm', type: 'string', doc: '内容' },
              { name: 'opt', type: 'string|object?', doc: '站点 id 或 { site }' }
            ],
            ret: 'object',
            example: "Log.info('加载完成')"
          },
          {
            name: 'err',
            sig: 'Log.err(m, opt?)',
            doc: '写一条错误日志',
            params: [
              { name: 'm', type: 'string', doc: '内容' },
              { name: 'opt', type: 'string|object?', doc: '站点 id 或 { site }' }
            ],
            ret: 'object',
            example: "Log.err('解析失败: ' + e.message)"
          },
          {
            name: 'ok',
            sig: 'Log.ok(m, opt?)',
            doc: '写一条成功日志',
            params: [
              { name: 'm', type: 'string', doc: '内容' },
              { name: 'opt', type: 'string|object?', doc: '站点 id 或 { site }' }
            ],
            ret: 'object',
            example: "Log.ok('同步完成')"
          },
          {
            name: 'add',
            sig: 'Log.add(level, m, opt?)',
            doc: '写任意级别日志：ok/info/err',
            params: [
              { name: 'level', type: 'string', doc: '级别' },
              { name: 'm', type: 'string', doc: '内容' },
              { name: 'opt', type: 'string|object?', doc: '站点 id 或 { site }' }
            ],
            ret: 'object',
            example: "Log.add('info', '自定义级别')"
          },
          {
            name: 'all',
            sig: 'Log.all()',
            doc: '取日志副本（最多 500 条）',
            params: [],
            ret: 'Array',
            example: 'Log.all().slice(-20)'
          },
          {
            name: 'clear',
            sig: 'Log.clear(site?)',
            doc: '清空全部日志，或只清某站点的日志',
            params: [{ name: 'site', type: 'string?', doc: '站点 id' }],
            ret: 'void',
            example: 'Log.clear()'
          }
        ]
      },

      /* ================= Py ================= */
      {
        name: 'Py',
        kind: 'py',
        doc: 'Python 运行时（APK 内置 Chaquopy 时可用，否则返回 python-not-linked）',
        methods: [
          {
            name: 'info',
            sig: 'Py.info(force?)',
            doc: '运行时信息（version/abi/ok），默认缓存一次',
            params: [{ name: 'force', type: 'boolean?', doc: '强制重新探测' }],
            ret: 'object',
            example: 'Log.info(Py.info().version)'
          },
          {
            name: 'available',
            sig: 'Py.available()',
            doc: 'Python 是否可用',
            params: [],
            ret: 'boolean',
            example: "if (!Py.available()) UI.toast('未内置 Python')"
          },
          {
            name: 'versionText',
            sig: 'Py.versionText()',
            doc: '版本显示文案（如 3.11.4 · arm64-v8a）',
            params: [],
            ret: 'string',
            example: 'Log.info(Py.versionText())'
          },
          {
            name: 'run',
            sig: 'Py.run(src, url, html)',
            doc: '测试运行 Python 脚本并解析，返回 {ok,data} 或 {ok:false,err}',
            params: [
              { name: 'src', type: 'string', doc: 'Python 源码' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'html', type: 'string', doc: '页面 HTML' }
            ],
            ret: 'Promise<{ok,data}|{ok:false,err}>',
            example: "Py.run(src, url, html).then(function (r) { if (r.ok) render(r.data); else UI.toast(r.err) })"
          },
          {
            name: 'dispatch',
            sig: 'Py.dispatch(site, url, html)',
            doc: '站点解析：把页面交给 Python 脚本 dispatch',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'html', type: 'string', doc: '页面 HTML' }
            ],
            ret: 'Promise<{ok,data}|{ok:false,err}>',
            example: "Py.dispatch(App.siteId, url, html).then(function (r) { if (r.ok) render(r.data) })"
          },
          {
            name: 'eval',
            sig: 'Py.eval(code)',
            doc: '执行一段 Python 代码（终端/调试用）',
            params: [{ name: 'code', type: 'string', doc: '代码' }],
            ret: 'Promise<object>',
            example: "Py.eval('1+1').then(function (r) { Log.info(r.out || '') })"
          },
          {
            name: 'check',
            sig: 'Py.check(src)',
            doc: '语法检查 Python 源码，返回 {ok} 或 {ok:false,err}',
            params: [{ name: 'src', type: 'string', doc: '源码' }],
            ret: 'Promise<object>',
            example: "Py.check(src).then(function (r) { if (!r.ok) UI.toast(r.err) })"
          },
          {
            name: 'action',
            sig: 'Py.action(site, name, args?)',
            doc: '调 Python 的 action_<name>(args)（blocks 按钮回调）',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'name', type: 'string', doc: '动作名' },
              { name: 'args', type: 'object?', doc: '参数' }
            ],
            ret: 'object',
            example: "var r = Py.action(App.siteId, 'apply', { id: 1 })"
          },
          {
            name: 'put',
            sig: 'Py.put(id, src)',
            doc: '把脚本源码落到 filesDir/py/<id>.py',
            params: [
              { name: 'id', type: 'string', doc: '站点 id' },
              { name: 'src', type: 'string', doc: '源码' }
            ],
            ret: 'Promise<object>',
            example: 'Py.put(App.siteId, src)'
          },
          {
            name: 'homeUrl',
            sig: 'Py.homeUrl(site)',
            doc: '脚本里的 SITE/home() 地址（同步）',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }],
            ret: 'string',
            example: 'var home = Py.homeUrl(App.siteId)'
          },
          {
            name: 'config',
            sig: 'Py.config(site)',
            doc: 'Python 脚本的 CONFIG 字段声明（同步）',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }],
            ret: 'object',
            example: 'var c = Py.config(App.siteId)'
          },
          {
            name: 'list',
            sig: 'Py.list()',
            doc: '列出已落盘的 Python 脚本',
            params: [],
            ret: 'Promise<object>',
            example: 'Py.list().then(function (r) { Log.info(r) })'
          }
        ]
      },

      /* ================= Cache（0.6.11 唯一入口；模块见 js/cache/） ================= */
      {
        name: 'Cache',
        kind: 'js',
        doc: '缓存唯一入口（存储层 = Kotlin SQLite com.rou.parser.cache；JS 门面 js/cache/）。地图/一致性/迁移见 docs/CACHE.md',
        methods: [
          { name: 'get', sig: 'Cache.get(site,url,sig)', doc: '读页面缓存（Kotlin cacheGet；过期/签名不符即删行）', params: [{ name: 'site', type: 'string' }, { name: 'url', type: 'string' }, { name: 'sig', type: 'string' }], ret: 'Promise<object|null>', example: 'Cache.get(App.siteId, url, App.cacheSig(App.siteId))' },
          { name: 'peek', sig: 'Cache.peek(site,url,sig)', doc: '同步读内存层（首帧渲染）', params: [{ name: 'site', type: 'string' }, { name: 'url', type: 'string' }, { name: 'sig', type: 'string' }], ret: 'object|null', example: 'Cache.peek(App.siteId, url, sig)' },
          { name: 'set', sig: 'Cache.set(site,url,d,sig,epoch?)', doc: '写页面缓存（Kotlin 一行原子；cacheSetIf 在事务里校验 epoch，清空后旧响应自动丢弃）', params: [{ name: 'site', type: 'string' }, { name: 'url', type: 'string' }, { name: 'd', type: 'object' }, { name: 'sig', type: 'string' }, { name: 'epoch', type: 'number?' }], ret: 'Promise<boolean>', example: 'Cache.set(App.siteId, url, data, sig, App.cacheEpoch())' },
          { name: 'remove', sig: 'Cache.remove(site,url)', doc: '删单页（索引+正文+内存）', params: [{ name: 'site', type: 'string' }, { name: 'url', type: 'string' }], ret: 'Promise<boolean>', example: 'Cache.remove(App.siteId, url)' },
          { name: 'clear', sig: 'Cache.clear(parts?)', doc: '按层清理：img/video/page/hls/docs/engine/webview；缺省全部。广播 dataChanged(cache)', params: [{ name: 'parts', type: 'Array?' }], ret: 'Promise<object>', example: "Cache.clear(['page','hls','docs'])" },
          { name: 'clearAll', sig: 'Cache.clearAll()', doc: '一次清空全部缓存层（不动站点/脚本/收藏/历史/日志）', params: [], ret: 'Promise<object>', example: 'Cache.clearAll()' },
          { name: 'clearSite', sig: 'Cache.clearSite(site)', doc: '站点级：页面正文/索引 + 旧 localStorage 页面键 + 编译模块', params: [{ name: 'site', type: 'string' }], ret: 'Promise<object>', example: 'Cache.clearSite(App.siteId)' },
          { name: 'stats', sig: 'Cache.stats()', doc: '各层真实字节+条目（先 drain+warm）：{ls,store,hls,docs,engine,total}', params: [], ret: 'Promise<object>', example: 'Cache.stats().then(s => Log.info(s.total))' },
          { name: 'display', sig: 'Cache.display(s)', doc: '统一显示口径：0 字节有条目时显示「N 项（内容缺失）」', params: [{ name: 's', type: 'object' }], ret: 'string', example: 'Cache.display(await Cache.stats())' },
          { name: 'epoch', sig: 'Cache.epoch()', doc: '缓存代际号（请求开始前取号）', params: [], ret: 'number', example: 'var ep = Cache.epoch()' },
          { name: 'defer', sig: 'Cache.defer(fn)', doc: '登记空闲写入；stats/clear 会先 drain', params: [{ name: 'fn', type: 'function' }], ret: 'object', example: 'Cache.defer(() => Cache.set(...))' },
          { name: 'drain', sig: 'Cache.drain()', doc: '立刻执行空闲写+写队列', params: [], ret: 'Promise<object>', example: 'Cache.drain()' },
          { name: 'audit', sig: 'Cache.audit()', doc: '索引/正文一致性审计（meta-only、page-only 自愈）', params: [], ret: 'Promise<object>', example: 'Cache.audit()' },
          { name: 'hls', sig: 'Cache.hls.get/put/stats/clear', doc: 'HLS 分片唯一访问入口（播放器用）', params: [], ret: 'object', example: 'Cache.hls.stats()' },
          { name: 'docs', sig: 'Cache.docs.stats/clear', doc: '远程文档正文统计/清理（读写仍归 docs-remote）', params: [], ret: 'object', example: 'Cache.docs.stats()' },
          { name: 'migrate', sig: 'Cache.migrate(force?)', doc: '一次性迁移旧 IndexedDB/localStorage 缓存到 SQLite（幂等；失败保留旧数据）', params: [{ name: 'force', type: 'boolean?' }], ret: 'Promise<object>', example: 'Cache.migrate()' },
          { name: 'selfTest', sig: 'Cache.selfTest()', doc: 'Kotlin 缓存后端自检（写→读→过期→清空→gen→统计→防回填），debug 用', params: [], ret: '{ok,pass,checks}', example: 'Cache.selfTest()' }
        ]
      },

      /* ================= CacheStore（兼容别名） ================= */
      {
        name: 'CacheStore',
        kind: 'js',
        doc: '兼容别名（0.6.11 起实现全部在 js/cache/，新代码请用 Cache.*）：get/put/peek/stats/purgeSite/clear/warm/pruneExpired/audit/epoch/defer/drain',
        methods: [
          {
            name: 'get',
            sig: 'CacheStore.get(site, url, sig?)',
            doc: '读缓存：热层命中或 Native.cacheGet，签名不符自动失效',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'sig', type: 'string?', doc: '脚本签名（App.cacheSig）' }
            ],
            ret: 'Promise<{d,at,sig,size,tier}|null>',
            example: "CacheStore.get(App.siteId, url, App.cacheSig(App.siteId)).then(function (e) { if (e) render(e.d) })"
          },
          {
            name: 'put',
            sig: 'CacheStore.put(site, url, d, sig?, epoch?)',
            doc: '写缓存（正文+索引同一事务；超大先精简再存摘要），返回是否入队。epoch 传请求开始前 CacheStore.epoch() 可让清空缓存后旧响应自动作废',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'd', type: 'any', doc: '数据（cache:false 时不缓存）' },
              { name: 'sig', type: 'string?', doc: '脚本签名' },
              { name: 'epoch', type: 'number?', doc: '请求开始前的 CacheStore.epoch()' }
            ],
            ret: 'Promise<boolean>',
            example: "var ep = CacheStore.epoch(); CacheStore.put(App.siteId, url, data, sig, ep)"
          },
          {
            name: 'epoch',
            sig: 'CacheStore.epoch()',
            doc: '缓存代际号；clear() 会 +1，用于作废清空前发出的写入',
            params: [],
            ret: 'number',
            example: 'var ep = CacheStore.epoch()'
          },
          {
            name: 'defer',
            sig: 'CacheStore.defer(fn)',
            doc: '登记延迟写入（空闲执行）；CacheClear.stats()/clear() 会先 drain，保证数字是真实落盘值',
            params: [{ name: 'fn', type: 'function', doc: '返回 Promise 的任务' }],
            ret: 'object',
            example: 'CacheStore.defer(function () { return CacheStore.put(site, url, data, sig) })'
          },
          {
            name: 'drain',
            sig: 'CacheStore.drain()',
            doc: '立即执行全部延迟写入 + 写队列，返回 {pending,deferred}',
            params: [],
            ret: 'Promise<object>',
            example: 'CacheStore.drain()'
          },
          {
            name: 'audit',
            sig: 'CacheStore.audit()',
            doc: '索引/正文一致性审计：meta-only、page-only 都自愈删除，返回 {checked,repaired}',
            params: [],
            ret: 'Promise<object>',
            example: 'CacheStore.audit()'
          },
          {
            name: 'peek',
            sig: 'CacheStore.peek(site, url, sig?)',
            doc: '同步读内存层（不 await），用于首帧渲染',
            params: [
              { name: 'site', type: 'string', doc: '站点 id' },
              { name: 'url', type: 'string', doc: '页面地址' },
              { name: 'sig', type: 'string?', doc: '脚本签名' }
            ],
            ret: 'object|null',
            example: "var hit = CacheStore.peek(App.siteId, url)"
          },
          {
            name: 'purgeSite',
            sig: 'CacheStore.purgeSite(site)',
            doc: '清掉某站点的全部缓存（索引/内存/旧 localStorage）',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }],
            ret: 'Promise<void>',
            example: 'CacheStore.purgeSite(App.siteId)'
          },
          {
            name: 'clear',
            sig: 'CacheStore.clear()',
            doc: '清空全部页面缓存',
            params: [],
            ret: 'Promise<void>',
            example: 'CacheStore.clear()'
          },
          {
            name: 'stats',
            sig: 'CacheStore.stats()',
            doc: '缓存统计：{diskBytes, diskCount, cost, pending, zeroSize}',
            params: [],
            ret: 'object',
            example: 'Log.info(CacheStore.stats().diskBytes)'
          },
          {
            name: 'pruneExpired',
            sig: 'CacheStore.pruneExpired(ttlMs)',
            doc: 'TTL 自然过期清扫：把超过 ttlMs 的页面从索引与 IndexedDB 真正删掉（默认 30 分钟口径由 browseCache 决定）',
            params: [{ name: 'ttlMs', type: 'number', doc: '过期毫秒数' }],
            ret: 'Promise<{removed,bytes}>',
            example: 'CacheStore.pruneExpired(30 * 60000)'
          },
          {
            name: 'remove',
            sig: 'CacheStore.remove(site, url)',
            doc: '删单页缓存（索引 + 落盘 + 内存）',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }, { name: 'url', type: 'string', doc: '页面地址' }],
            ret: 'Promise<boolean>',
            example: "CacheStore.remove(App.siteId, url)"
          }
        ]
      },

      /* ================= CacheClear（兼容别名，推荐 Cache.clear/clearAll） ================= */
      {
        name: 'CacheClear',
        kind: 'js',
        doc: '兼容别名：转调 Cache.stats/clear/clearSite/display。缓存总账在 js/cache/（地图见 docs/CACHE.md）',
        members: [
          {
            name: 'stats',
            sig: 'CacheClear.stats()',
            doc: '各层真实字节求和（先 drain + audit）：{ls,store,hls,docs,engine,total}',
            params: [],
            ret: 'Promise<object>',
            example: 'CacheClear.stats().then(function (s) { Log.info(s.total) })'
          },
          {
            name: 'display',
            sig: 'CacheClear.display(s)',
            doc: '统一显示口径：有字节显示字节；0 字节但有条目显示「N 项（内容缺失）」；写入中显示「写入中 N 项」',
            params: [{ name: 's', type: 'object', doc: 'CacheClear.stats() 结果' }],
            ret: 'string',
            example: 'CacheClear.display(await CacheClear.stats())'
          },
          {
            name: 'clear',
            sig: 'CacheClear.clear(parts?)',
            doc: '一次清掉多层；parts 缺省 = 全部。返回 {freed,before,after,db,hls,docs,engine,webview}，并广播 App.dataChanged',
            params: [{ name: 'parts', type: 'Array?', doc: "['img','video','page','hls','docs','engine','webview']" }],
            ret: 'Promise<object>',
            example: "CacheClear.clear(['page', 'hls', 'docs'])"
          },
          {
            name: 'clearSite',
            sig: 'CacheClear.clearSite(site)',
            doc: '站点级：该站点 localStorage 页面键 + CacheStore.purgeSite + Engine.invalidate',
            params: [{ name: 'site', type: 'string', doc: '站点 id' }],
            ret: 'Promise<{freed}>',
            example: 'CacheClear.clearSite(App.siteId)'
          }
        ]
      },

      /* ================= Themes ================= */
      {
        name: 'Themes',
        kind: 'js',
        doc: '主题注册表：内置皮肤（世界观）与切换',
        methods: [
          {
            name: 'list',
            sig: 'Themes.list()',
            doc: '全部内置主题数组（id/name/group/desc/accent/swatches）',
            params: [],
            ret: 'Array',
            example: 'Themes.list().forEach(function (t) { Log.info(t.name) })'
          },
          {
            name: 'get',
            sig: 'Themes.get(id)',
            doc: '按 id 取主题，未知 id 返回 null',
            params: [{ name: 'id', type: 'string', doc: '皮肤 id' }],
            ret: 'object|null',
            example: "var t = Themes.get('xuanye')"
          },
          {
            name: 'current',
            sig: 'Themes.current()',
            doc: '当前生效的主题',
            params: [],
            ret: 'object',
            example: 'Log.info(Themes.current().name)'
          },
          {
            name: 'apply',
            sig: 'Themes.apply(id, opt?)',
            doc: '切换主题：写配置 + 清残留变量 + 重绘主页',
            params: [
              { name: 'id', type: 'string', doc: '皮肤 id' },
              { name: 'opt', type: 'object?', doc: '{ silent:true 不弹 toast }' }
            ],
            ret: 'boolean',
            example: "Themes.apply('sakura')"
          },
          {
            name: 'previewHtml',
            sig: 'Themes.previewHtml(id)',
            doc: '主题预览缩略图 HTML',
            params: [{ name: 'id', type: 'string', doc: '皮肤 id' }],
            ret: 'string',
            example: "el.innerHTML = Themes.previewHtml('cyber')"
          }
        ]
      },

      /* ================= C / Components ================= */
      {
        name: 'C',
        kind: 'js',
        doc: '组件函数库（window.Components 别名）：返回 HTML 字符串，供脚本直接拼接；已注册 blocks 组件类型：callout/code/table/tabs/accordion/steps/timeline/split/quote/button',
        methods: [
          {
            name: 'title',
            sig: 'C.title(text, o?)',
            doc: '标题',
            params: [
              { name: 'text', type: 'string', doc: '标题文字' },
              { name: 'o', type: 'object?', doc: '{ size: xs/sm/md/lg/xl, style, id, cssId, className }' }
            ],
            ret: 'string',
            example: "C.title('你好')"
          },
          {
            name: 'text',
            sig: 'C.text(text, o?)',
            doc: '正文段落',
            params: [
              { name: 'text', type: 'string', doc: '正文' },
              { name: 'o', type: 'object?', doc: '{ style, id, className }' }
            ],
            ret: 'string',
            example: "C.text('第一行')"
          },
          {
            name: 'badge',
            sig: 'C.badge(text, o?)',
            doc: '小徽标',
            params: [
              { name: 'text', type: 'string', doc: '文本' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.badge('HD')"
          },
          {
            name: 'chips',
            sig: 'C.chips(items, o?)',
            doc: '标签组',
            params: [
              { name: 'items', type: 'Array', doc: '字符串或 { title } 数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.chips(['动作', '科幻'])"
          },
          {
            name: 'kbd',
            sig: 'C.kbd(text)',
            doc: '键盘按键样式',
            params: [{ name: 'text', type: 'string', doc: '按键名' }],
            ret: 'string',
            example: "C.kbd('Enter')"
          },
          {
            name: 'callout',
            sig: 'C.callout(text, o?)',
            doc: '提示块：kind 为 info/success/warn/danger',
            params: [
              { name: 'text', type: 'string', doc: '内容' },
              { name: 'o', type: 'object?', doc: '{ kind, title, style, id }' }
            ],
            ret: 'string',
            example: "C.callout('请先登录', { kind: 'warn', title: '提示' })"
          },
          {
            name: 'card',
            sig: 'C.card(o?)',
            doc: '卡片容器（title/desc/html 由调用方拼好）',
            params: [{ name: 'o', type: 'object?', doc: '{ title, desc, html, style, id }' }],
            ret: 'string',
            example: "C.card({ title: '卡片', html: C.text('内容') })"
          },
          {
            name: 'grid',
            sig: 'C.grid(cols, items, o?)',
            doc: '网格布局，cols 会夹在 1–4',
            params: [
              { name: 'cols', type: 'number', doc: '列数' },
              { name: 'items', type: 'Array', doc: 'HTML 字符串数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.grid(2, [C.text('A'), C.text('B')])"
          },
          {
            name: 'split',
            sig: 'C.split(left, right, o?)',
            doc: '左右分栏',
            params: [
              { name: 'left', type: 'string', doc: '左侧 HTML' },
              { name: 'right', type: 'string', doc: '右侧 HTML' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.split(C.text('左'), C.text('右'))"
          },
          {
            name: 'list',
            sig: 'C.list(items, o?)',
            doc: '列表（每项 { title, desc }）',
            params: [
              { name: 'items', type: 'Array', doc: '条目数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.list([{ title: '条目', desc: '说明' }])"
          },
          {
            name: 'steps',
            sig: 'C.steps(items, o?)',
            doc: '编号步骤条',
            params: [
              { name: 'items', type: 'Array', doc: '条目数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.steps([{ title: '打开设置' }, { title: '导入脚本' }])"
          },
          {
            name: 'timeline',
            sig: 'C.timeline(items, o?)',
            doc: '时间线',
            params: [
              { name: 'items', type: 'Array', doc: '条目数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.timeline([{ title: '第一集', desc: '2026-01-01' }])"
          },
          {
            name: 'table',
            sig: 'C.table(headers, rows, o?)',
            doc: '表格；o.editable=true 时单元格可编辑',
            params: [
              { name: 'headers', type: 'Array', doc: '表头' },
              { name: 'rows', type: 'Array', doc: '二维数组行' },
              { name: 'o', type: 'object?', doc: '{ editable, style, id }' }
            ],
            ret: 'string',
            example: "C.table(['名称', '数量'], [['苹果', '3']])"
          },
          {
            name: 'accordion',
            sig: 'C.accordion(items, o?)',
            doc: '折叠面板（第一项默认展开）',
            params: [
              { name: 'items', type: 'Array', doc: '{ title, html|text } 数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.accordion([{ title: '说明', text: '内容' }])"
          },
          {
            name: 'tabs',
            sig: 'C.tabs(items, o?)',
            doc: '标签页（点击切换由组件库全局事件处理）',
            params: [
              { name: 'items', type: 'Array', doc: '{ title, html|text } 数组' },
              { name: 'o', type: 'object?', doc: '样式与 id' }
            ],
            ret: 'string',
            example: "C.tabs([{ title: '第一页', text: 'A' }, { title: '第二页', text: 'B' }])"
          },
          {
            name: 'code',
            sig: 'C.code(code, o?)',
            doc: '代码卡片：只展示/复制，不执行',
            params: [
              { name: 'code', type: 'string', doc: '代码文本' },
              { name: 'o', type: 'object?', doc: '{ lang, lineNumbers, style, id }' }
            ],
            ret: 'string',
            example: "C.code('Net.get(url)', { lang: 'js' })"
          },
          {
            name: 'codeBlock',
            sig: 'C.codeBlock(code, o?)',
            doc: 'C.code 的别名',
            params: [
              { name: 'code', type: 'string', doc: '代码文本' },
              { name: 'o', type: 'object?', doc: '同 C.code' }
            ],
            ret: 'string',
            example: "C.codeBlock('return 1', { lang: 'js' })"
          },
          {
            name: 'button',
            sig: 'C.button(text, o?)',
            doc: '按钮；o.action 走 blocks 动作协议，o.href 走详情跳转',
            params: [
              { name: 'text', type: 'string', doc: '按钮文字' },
              { name: 'o', type: 'object?', doc: '{ action:{type,url,name,args}, href, style, id }' }
            ],
            ret: 'string',
            example: "C.button('打开', { action: { type: 'load', url: '/list' } })"
          },
          {
            name: 'image',
            sig: 'C.image(src, o?)',
            doc: '图片（带 caption 时输出 figcaption）',
            params: [
              { name: 'src', type: 'string', doc: '图片地址' },
              { name: 'o', type: 'object?', doc: '{ alt, caption, style, id }' }
            ],
            ret: 'string',
            example: "C.image('https://example.com/a.jpg', { caption: '封面' })"
          },
          {
            name: 'styleTag',
            sig: 'C.styleTag(styles, scope?)',
            doc: '注入自定义 CSS，等价 UI.injectStyles',
            params: [
              { name: 'styles', type: 'object|Array', doc: '{ id: css } 或 [{ id, css }]' },
              { name: 'scope', type: 'string?', doc: '作用域' }
            ],
            ret: 'Array',
            example: "C.styleTag({ box: '.ui-card{outline:1px solid #333}' })"
          },
          {
            name: 'isUiCode',
            sig: 'C.isUiCode(node)',
            doc: '判断节点是否在 .ui-code 内（文档页避免二次包壳）',
            params: [{ name: 'node', type: 'Node', doc: 'DOM 节点' }],
            ret: 'boolean',
            example: 'if (!C.isUiCode(pre)) wrap(pre)'
          }
        ]
      },

      /* ================= SandboxHtml ================= */
      {
        name: 'SandboxHtml',
        kind: 'js',
        doc: 'sandbox iframe 的信任分级与 srcdoc 组装（trusted/site/untrusted）',
        methods: [
          {
            name: 'build',
            sig: 'SandboxHtml.build(html, opts?)',
            doc: '按信任级别产出 {html,sandbox,allow,scripts,bridge,trust}',
            params: [
              { name: 'html', type: 'string', doc: '原始 HTML' },
              { name: 'opts', type: 'object?', doc: "{ trust: 'trusted'|'site'|'untrusted', allowScripts }" }
            ],
            ret: 'object',
            example: "var p = SandboxHtml.build(html, { trust: 'site', allowScripts: true }); frame.setAttribute('sandbox', p.sandbox); frame.srcdoc = p.html"
          }
        ]
      },

      /* ================= Screenshot ================= */
      {
        name: 'Screenshot',
        kind: 'js',
        doc: '软件内快速截图：WebView 自绘 PNG，不依赖系统截图权限',
        methods: [
          {
            name: 'available',
            sig: 'Screenshot.available()',
            doc: '当前安装包是否支持软件内截图',
            params: [],
            ret: 'boolean',
            example: 'Log.info(Screenshot.available())'
          },
          {
            name: 'capture',
            sig: 'Screenshot.capture(opt?)',
            doc: '截图，返回 {ok,dataUrl,base64,mimeType,path,bytes}',
            params: [{ name: 'opt', type: 'object?', doc: '{ save:true 写入文件, name }' }],
            ret: 'Promise<object>',
            example: "Screenshot.capture({ save: true }).then(function (s) { Log.info(s.path) })"
          },
          {
            name: 'share',
            sig: 'Screenshot.share(opt?)',
            doc: '截图并调系统分享（默认先保存）',
            params: [{ name: 'opt', type: 'object?', doc: '{ name }' }],
            ret: 'Promise<object>',
            example: 'Screenshot.share()'
          }
        ]
      }
    ],

    /* 按前缀搜索：命中模块名或方法名/sig/doc，返回 [{module, method}] */
    search: function (q) {
      var out = [];
      var s = String(q == null ? '' : q).trim().toLowerCase();
      if (!s) return out;
      var mods = this.modules || [];
      for (var i = 0; i < mods.length; i++) {
        var mod = mods[i] || {};
        var mn = String(mod.name || '');
        var modHit = mn.toLowerCase().indexOf(s) === 0;
        var ms = mod.methods || [];
        for (var j = 0; j < ms.length; j++) {
          var m = ms[j] || {};
          var name = String(m.name || '');
          var sig = String(m.sig || '');
          var doc = String(m.doc || '');
          if (!modHit && name.toLowerCase().indexOf(s) !== 0 &&
            sig.toLowerCase().indexOf(s) < 0 && doc.toLowerCase().indexOf(s) < 0) continue;
          out.push({ module: mn, method: name });
          if (out.length >= 60) return out;
        }
      }
      return out;
    },

    /* 补全：带点的前缀（'UI.' / 'UI.to'）返回方法；裸前缀返回模块名 */
    completions: function (prefix) {
      var out = [];
      var p = String(prefix == null ? '' : prefix);
      var dot = p.lastIndexOf('.');
      var mods = this.modules || [];
      if (dot >= 0) {
        var modName = p.slice(0, dot);
        var tail = p.slice(dot + 1).toLowerCase();
        var mod = null;
        for (var i = 0; i < mods.length; i++) {
          if (String((mods[i] || {}).name || '').toLowerCase() === modName.toLowerCase()) { mod = mods[i]; break; }
        }
        if (!mod) return out;
        var ms = mod.methods || [];
        for (var j = 0; j < ms.length; j++) {
          var m = ms[j] || {};
          var name = String(m.name || '');
          if (!name) continue;
          if (tail && name.toLowerCase().indexOf(tail) !== 0) continue;
          var info = String(m.doc || '');
          if (m.example) info += '\n例：' + String(m.example);
          out.push({
            label: name,
            detail: String(m.sig || ''),
            info: info,
            insert: name
          });
        }
        return out;
      }
      var pl = p.toLowerCase();
      for (var k = 0; k < mods.length; k++) {
        var mm = mods[k] || {};
        var modn = String(mm.name || '');
        if (!modn) continue;
        if (pl && modn.toLowerCase().indexOf(pl) !== 0) continue;
        out.push({
          label: modn,
          detail: String(mm.doc || ''),
          info: String(mm.doc || ''),
          insert: modn + '.'
        });
      }
      return out;
    }
  };

  window.ApiManifest = ApiManifest;
})();
