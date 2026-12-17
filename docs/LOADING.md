# 加载指示（脚本可控）

> 状态：canonical（0.3.26）  
> 默认：顶部细进度条。脚本可以声明加载方式，也可以在交互里实时控制它。

## 1. 默认行为

- 任何进入/切换/刷新的网络请求，默认显示**顶部细进度条**（不确定态）+ 可选文案；
- 下拉刷新、切换页面/原地换地址，都会先亮起进度条，请求完成自动收起；
- 请求很快时至少显示 320ms，避免一闪而过。

## 2. 脚本声明加载方式

脚本 export 一个 `loading` 字段（对象或函数）：

```js
export default {
  // 固定配置
  loading: { mode: 'bar', text: '正在加载…' },

  // 也可以按 URL/意图返回不同配置
  // loading(url, intent) { return intent === 'detail' ? {mode:'spinner', text:'打开详情…'} : {}; }
}
```

| mode | 表现 |
|---|---|
| `bar`（默认） | 顶部细进度条，不确定进度 |
| `progress` | 顶部进度条 + 用 `progress(n)` 控制宽度 |
| `spinner` | 只显示底部文字胶囊（带旋转） |
| `none` | 不显示任何加载指示 |
| `custom` | 显示脚本提供的 HTML（`html` 字段） |

`text` 可选，显示在底部胶囊里。

## 3. 交互里实时控制（JS actions）

```js
actions: {
  loadMore(evt, ctx) {
    ctx.loading.start({ mode: 'progress', text: '加载第 2 页…' });
    ctx.loading.progress(30);      // 0–100
    ctx.loading.text('快好了…');
    // …请求完成后
    ctx.loading.done();
    // 失败时
    // ctx.loading.fail('加载失败');
  }
}
```

`ctx.loading` 方法：`start(opts)` / `progress(0..100)` / `text(str)` / `done()` / `fail(msg)`。

> 代际 token（0.9.5）：`start()` 会返回一个 token（也可当句柄链式调用 `.progress()/.text()/.done()/.fail()`）。
> 每次 `start()` 必须配一次 `done()`；`done(token)` 只结算对应那一次，旧请求迟到的 `done` 不会把新请求的加载指示关掉。
> 不带参数的 `done()` 结算最早一次未完成的 `start`（FIFO）。切 Tab / 返回 / 跳转时 App 会自动 `cancel()` 全部代际并收起指示。
> 页面数据加载命中过期缓存时会先画缓存，但加载指示保留到联网刷新结果回来；新鲜缓存命中则直接收起。

## 4. 用返回值声明（JS / Python 通用）

动作回调返回 `loading` 字段时，App **先应用结果里的其它字段（如 `url`/`back`），再执行 loading**——
也就是说 `loading` 描述的是「跳转/重绘过程中显示的进度」，不会挡在动作前面。
确切顺序见 `app/src/main/assets/js/core.js` 的 `applyActionResult`。

```js
return { loading: { mode: 'spinner', text: '跳转中…' }, url: next };
```

Python 的 `action_xxx` 同样可以返回：

```python
return {'loading': {'mode': 'spinner', 'text': '跳转中…'}, 'url': next}
```

> 说明：模块级 `loading:` 配置目前由 JS 脚本读取；Python 脚本用动作返回值里的 `loading` 控制
> （页面加载阶段暂时使用默认进度条）。

## 5. 与「页面加载」的关系

- 页面数据加载（进站/换页面/刷新）：用脚本 `loading` 配置 + 默认进度条；
- 脚本页面（`render(ctx)` 返回的 `html`/`blocks`）里的按钮触发的请求：在 `actions` 里用 `ctx.loading` 控制；
- 不想显示：`loading: { mode: 'none' }`。
