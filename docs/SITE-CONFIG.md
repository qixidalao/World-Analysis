# 站点名称 / 配置与代码元数据

## 1. 以脚本为真

**脚本是元数据的唯一真源。**

```text
站点配置 name / site / icon / group = 脚本元数据的投影，不是第二个可以手改的真源
```

代码写：

```text
JS     export default { name, site, icon, group, runtime }
Python NAME / SITE / ICON / GROUP / RUNTIME
规则   JSON 的 name / site / icon / group
```

保存脚本时同步到站点配置。`runtime` 是 engine-v2 的运行位置（`node | python | webview`），
也可以不写、在「脚本详情 → 运行时」里用应用内选择器改（最后保存者生效）；
不写且兼容模式开启（默认）时走 0.7.1 原路径。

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
runtime → site.runtime（node/python/webview；不写=跟随兼容模式）
```

## 4. Python 脚本写法

```python
NAME = '测试站点'
SITE = 'https://example.com'
ICON = '🦊'
GROUP = '影视'
RUNTIME = 'node'   # 可选：node / python / webview

def parse(url, html):
    ...
```

保存后读取模块的 `NAME / SITE / ICON / GROUP / RUNTIME` 同步到站点配置。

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

## 7. 站点脚本更新源（site.update）

`site.update` 是站点记录里的**脚本热更新配置**，和「App 资源热更新」无关（详见
[SITE-UPDATE.md](SITE-UPDATE.md)）：

```js
site.update = {
  source, mode, from,            // 生效值：源 / auto|prompt|off / api|config
  hash, checkedAt, latest, latestHash, pending,
  api: {source, mode, at} | null,      // 脚本 SV.site.update() 写入
  config: {source, mode, at} | null    // 站点配置（UI）写入
}
```

- 双份存储：脚本设置过（api 层）就同步显示到站点配置；用户清空 UI 覆盖后回落 api 值。
- 保存脚本 / 导入 / zip 导入都走 `DB.saveSite`，不会丢这两层；重新导入时 `hash` 按新脚本重算。
- 「运行参数」之外，站点详情里现在还可以改：更新源、更新模式，并查看当前版本、
  上次检查结果与失败原因、来源标注（脚本设置 / 站点配置）。

## 8. 规则

```text
1. 元数据只在脚本里定义
2. 保存脚本时写入站点配置
3. 站点详情不单独修改 name/site/icon/group
4. 运行参数（请求头/UA/网络/编码）仍可在站点配置改
5. site.update 是双份的（api/config），生效值由 DB.resolveUpdate 解析，UI 与脚本读同一份
```
