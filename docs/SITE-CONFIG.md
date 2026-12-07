# 站点名称 / 配置与代码元数据

## 1. 以脚本为真

**脚本是元数据的唯一真源。**

```text
站点配置 name / site / icon / group = 脚本元数据的投影，不是第二个可以手改的真源
```

代码写：

```text
JS     export default { name, site, icon, group }
Python NAME / SITE / ICON / GROUP
规则   JSON 的 name / site / icon / group
```

保存脚本时同步到站点配置。

视频里的情况：

```text
站点配置“测试”，代码 NAME = “测试站点”
→ 旧版显示“测试”
→ 2.0.6 起保存脚本后同步为“测试站点”
```

2.0.7 起不再让站点配置单独覆盖这些字段。

## 2. 站点详情里的名称/域名/图标

脚本详情 → 基本信息：

```text
名称（脚本）
域名（脚本）
图标（脚本）
```

这些是**只读投影**，避免出现“站点配置写一个、代码写一个”的两个真源。

要改就改脚本：

```text
编辑脚本 → 改 name/NAME → 保存
```

站点配置里仍然可以改的，是运行参数：

```text
请求头
UA
网络/代理
编码
```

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

## 4. Python 脚本写法

```python
NAME = '测试站点'
SITE = 'https://example.com'
ICON = '🦊'
GROUP = '影视'

def parse(url, html):
    ...
```

保存后读取模块的 `NAME / SITE / ICON / GROUP` 同步到站点配置。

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

站点虚拟文件仍在“站点文件”面板；工作目录是该站点自己的私有目录。

## 7. 规则

```text
1. 元数据只在脚本里定义
2. 保存脚本时写入站点配置
3. 站点详情不单独修改 name/site/icon/group
4. 运行参数（请求头/UA/网络/编码）仍可在站点配置改
```
