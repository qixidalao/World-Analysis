# 组件事件与回调

> 状态：canonical（0.2.0；0.8.1 起组件由脚本 `render(ctx)` 返回）  
> 组件是「实例」：有 id、属性、样式、几何，以及**任意事件 → 命名回调**。
> 回调在脚本里执行，可返回局部更新、导航、提示、重渲染等结果。
> 引擎不提供任何默认页面：组件只是脚本页面里的积木。

## 1. 组件实例

```js
{
  type: 'button',            // 组件类型
  id: 'btn1',                // 实例 id（事件回传、patch 定位）
  text: '保存',              // 属性（各组件不同）
  value: '...', checked: false, disabled: false,
  style: { marginTop: 8, position: 'absolute', left: 12, top: 40, width: 120 },
  className: 'my-btn', cssId: 'my-css',
  on: {                      // 事件表：任意事件名 → 回调
    click: 'save',                                  // 简写
    longpress: { fn: 'menu', args: { kind: 'row' } }, // 带参数
    change: 'onChange',
    input: 'onInput',
    submit: 'onSubmit',
    keydown: 'shortcut',
    contextmenu: 'menu',
    swipeleft: 'onSwipe'
  }
}
```

### 容器组件 frame

`frame`（框架/容器，传统名 Frame；别名 `region`）渲染成
`<div data-bid="…" class="cb-frame">…children…</div>`，内部内容可被回调整体替换：

```js
Sui.frame([Sui.text('初始内容', { id: 'ptxt' })], { id: 'panel' })
```

```python
sui.frame([sui.text('初始内容', id='ptxt')], id='panel')
```

## 1.1 事件能力

| 组件 | 支持事件 |
|---|---|
| button | click / dblclick / longpress / contextmenu / dragstart / drag / dragend / focus / keydown / keyup |
| input / select / switch / textarea | input / change / focus / blur / keydown / submit |
| frame | click（冒泡）/ scroll / 任意自定义事件 |
| list / card | click / longpress / contextmenu |
| image | click / longpress / load / error |
| 任意组件 | swipeleft / swiperight / swipeup / swipedown；`ctx.emit(id,'自定义',detail)` |

组件只负责“能发什么事件”，做什么由回调决定。

## 1.2 命令式 ctx（回调第二参数）

```js
actions: {
  refresh(evt, ctx) {
    ctx.render('panel', [Sui.text('新内容')]);   // 换容器内容
    ctx.append('panel', [Sui.text('追加')]);
    ctx.patch('ptxt', { text: '改了' });          // 改属性
    ctx.navigate('/list?c=2', 'load');           // load/push/external
    ctx.toast('完成');
  }
}
```

`ctx` 动作集：`render / append / prepend / replace / remove / patch / navigate / load / toast / focus / scrollTo / emit / reload`。
Python 回调拿不到 ctx（跨进程），用返回协议做同样的动作。


- 事件名白名单：`[a-z][a-z0-9-]{1,20}`；回调名：字母/数字/`_$.:-`，最长 64；
- 位置/尺寸用 `style`（支持 `position/left/top/width/height/margin/zIndex/opacity` 等）或 `className` + `styles`；
- 组件类型：button / link / chips / input / select / switch / textarea / title / text / list / image / hero / banner / …（见 [PRESENTATION](PRESENTATION.md)）。

## 2. 回调签名

JS：

```js
actions: {
  save(evt) {          // evt = {id, type, fn, args, value, checked, data}
    return { patch: { id: 'status', props: { text: '已保存 ' + evt.id } } };
  }
}
```

Python：

```python
def action_save(evt):
    return {'patch': {'id': 'status', 'props': {'text': '已保存 ' + evt['id']}}}
```

`evt` 字段：

| 字段 | 含义 |
|---|---|
| `id` | 触发事件的组件实例 id |
| `type` | 事件名（click/longpress/change/input/…） |
| `fn` | 回调名 |
| `args` | 声明时带的参数（任意 JSON） |
| `value` | 当前值（输入框/选择器/文本） |
| `checked` | 开关状态 |
| `data` | 当前页面数据（只读快照） |

JS 回调可以是 `async`；Python 为同步。

## 3. 回调返回值（可组合）

| 返回 | 效果 |
|---|---|
| `'https://…'` 或 `{url}` | 当前页原地加载（`ctx.page`） |
| `{navigate:{url, mode}}` | mode: `load` / `push` / `replace` / `external` / `back` |
| `{render:{id, blocks}}` | 整体替换容器内容 |
| `{append:{id, blocks}}` / `{prepend:…}` | 追加 / 前插 |
| `{replace:{id, blocks}}` / `{remove:id}` | 替换 / 删除组件 |
| `{patch:{id,props}}` | 局部更新一个组件 |
| `{set:{id1:{…}, id2:{…}}}` | 批量局部更新 |
| `{toast:'…'}` / `{focus:id}` / `{scrollTo:id}` | 提示 / 聚焦 / 滚动 |
| `{back:true}` / `{reload:true}` | 返回 / 重载当前页 |
| `{data:{…}}` | 整页重渲染（返回新数据） |
| `{sheet:{title,html}}` | 底部面板 |

`props` 支持：`text / value / checked / disabled / hidden / className / style`；
结构性属性（`year / month / items / children / rows / headers / options`）会触发该组件**局部重渲染**。

### 内置组件的 detail

| 组件 | 事件 | `evt.detail` |
|---|---|---|
| calendar | click | 点天：`{day:'2026-12-15'}`；翻月：`{nav:-1/1}` |
| pagination | click | `{page:3}` |
| table | click | `{row:1, cells:['3','4']}` |
| tree | click | `{text:'子1'}`（节点文字） |
| menu | 条目点击 | 条目自带 `url/action` 直接导航 |

## 4. 事件绑定与冒泡

- 事件绑在组件外层，冒泡自内部控件也能触发（`input/select/textarea` 的 change）；
- `longpress`：按住 500ms 触发，移动/抬手取消；
- 其他事件名直接 `addEventListener`（`focus/blur/submit/dragstart/…`）；
- 每个回调独立 try/catch，失败只 toast + 日志，不影响其他组件。

## 5. 示例

```js
render(ctx) {
  return Sui.page([
    Sui.text('未保存', { id: 'status' }),
    Sui.button('保存', { id: 'btn1', on: { click: 'save' } }),
    Sui.button('更多', { id: 'btn2', on: { longpress: 'menu' } }),
    Sui.select('a', [{value:'a',text:'A'},{value:'b',text:'B'}], { id: 'sel', on: { change: 'onSel' } }),
    Sui.input('', { id: 'kw', placeholder: '关键词', on: { input: 'onInput' } }),
    Sui.switch(false, { id: 'sw', text: '仅高清', on: { change: 'onSw' } })
  ]);
},
actions: {
  save() { return { patch: { id: 'status', props: { text: '已保存' } } }; },
  menu() { return { sheet: { title: '更多', html: '<p>长按菜单</p>' } }; },
  onSel(e) { return { patch: { id: 'status', props: { text: '选了 ' + e.value } } }; },
  onInput(e) { return { patch: { id: 'status', props: { text: '输入 ' + e.value } } }; },
  onSw(e) { return { patch: { id: 'status', props: { text: e.checked ? '开' : '关' } } }; }
}
```

## 6. 与 `action` 字段的关系

`action` 是「点击即执行」的简写（`{type:'load'|'detail'|'external'|'fn'}`）；
`on` 是完整事件模型（任意事件、带参数、可 patch）。两者可同时存在，互不覆盖。

## 7. 安全边界

- 只接受白名单事件名与合法回调名，不接受字符串代码；
- 回调在站点脚本上下文执行，与页面同权限；
- 颜色/样式仍走 `_color`/`_styleText` 校验，拒绝 `javascript:` 与 `expression()`。
