# 站点名称 / 配置与代码元数据

## 1. 以哪个名称为准

**站点配置里的 `name` 是显示名称。**

代码里的 `NAME`（Python）或 `name`（JS）只是脚本元数据：

```text
新建 / 导入脚本 → 作为初始站点名称
之后修改代码 → 2.0.6 起保存脚本时同步到站点配置
```

所以“测试”和“测试站点”不是两个同时生效的名字：

```text
站点配置写“测试”，代码 NAME 写“测试站点”
保存脚本之前：显示“测试”
保存脚本之后：代码 NAME 写入，显示“测试站点”
```

规则是：**最后保存者生效。**

## 2. 站点配置现在可改

脚本详情 → 基本信息：

```text
名称   可点开修改
域名   可点开修改
图标   可点开修改
```

修改后立即写入 `site`，主页和浏览页刷新。

## 3. JS 脚本写法

```js
export default {
  name: '测试站点',
  site: 'https://example.com',
  icon: '🦊',
  group: '影视',

  parse(url, html) { /* ... */ }
}
```

保存时同步：

```text
name  → site.name
site  → site.site
icon  → site.icon
group → site.group
```

字段没写就保留原值。

## 4. Python 脚本写法

```python
NAME = '测试站点'
SITE = 'https://example.com'
ICON = '🦊'
GROUP = '影视'

def parse(url, html):
    ...
```

保存 Python 脚本后，读取模块的 `NAME / SITE / ICON / GROUP` 同步到站点配置。

## 5. 规则 JSON

```json
{
  "name": "测试站点",
  "site": "https://example.com",
  "icon": "🦊",
  "group": "影视"
}
```

保存时同样同步。

## 6. 工作目录

编辑器 → 文件 → **打开站点工作目录**：

| 引擎 | 目录 |
|---|---|
| JS | `<filesDir>/site-workspaces/<id>` |
| Python | `<filesDir>/py/<id>` |

不再是 APK HOME，也不是 `/sdcard`。

站点脚本的虚拟文件仍在“站点文件”面板；工作目录是该站点自己的私有目录。

## 7. 注意

```text
代码元数据在“保存脚本”时写入，不是运行 parse 时写入
手动改站点配置后，如果再保存带 name 的脚本，会被代码覆盖
不想让代码覆盖：删掉脚本里的 name / NAME 字段
```
