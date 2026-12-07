# 站点图标设置

入口：脚本代码里的 `icon` 字段。

## 1. 脚本里怎么写

```js
export default {
  name: '菜鸟教程',
  site: 'https://www.runoob.com',
  icon: '📘',           // 推荐：emoji
  // icon: 'https://www.runoob.com/favicon.ico', // 或用图片 URL
  // icon: 'data:image/png;base64,...',           // 或 data URI
  ...
}
```

`icon` 支持三种形式：

| 写法 | 示例 | 显示 |
|---|---|---|
| emoji | `'🦊'` | 直接显示 emoji |
| HTTP(S) 图片 | `'https://.../favicon.ico'` | `<img>` 显示 |
| data URI | `'data:image/png;base64,...'` | `<img>` 显示 |

## 2. 新建/导入脚本

新建脚本的「基本信息 → 图标」会写入站点：

```text
site.icon = 你选的 emoji
```

导入脚本时，如果脚本 `export default` 里有 `icon`：

```js
icon: '🔥'
```

会作为导入表单的初始图标。

## 3. 修改已有站点

从 **2.0.3** 起，编辑器保存脚本时会读取脚本里的 `icon` 并同步到站点：

```text
脚本管理 → 编辑脚本
把 icon: '📘' 改成 icon: '🦊'
保存
→ 主页 / 站点列表图标更新
```

如果脚本没有写 `icon` 字段：

```text
保留原站点图标，不会清空
```

如果写成空字符串：

```text
icon: ''
→ 主页回退为 🌐
```

## 4. 推荐

```text
优先 emoji：体积小、离线稳定、不依赖网站做防盗链
图片 URL：用站点自己的 favicon，尽量 64×64 以上
data URI：只适合很小的图标，太大拖慢主页
```

## 5. 注意

```text
icon 只影响显示，不影响解析
旧脚本没有 icon 时仍用站点已保存的图标
Python 脚本没有 export default 元数据，图标在新建/导入时设置
```
