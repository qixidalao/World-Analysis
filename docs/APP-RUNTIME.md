# 源界 App Runtime（3.0）

源界不是 APK 安装器，也不是解析器专用壳。

```text
站点 = 应用工程
源码直接保存
运行时在 App 内加载
不编译、不签名、不装外部 APK
```

## 应用声明

站点对象增加：

```json
{
  "app": {
    "type": "webapp",
    "mode": "embed",
    "entry": "app.html",
    "permissions": ["storage"],
    "source": "site-script"
  }
}
```

类型：

| type | 含义 |
|---|---|
| webapp | 沙箱 HTML/JS 应用 |
| blocks | 原生块渲染应用 |
| parser | 解析型应用（去广告/去推送入口） |
| service | 后台工具 |

`mode: embed`：从站点脚本的 `detail.embed` 取 HTML 运行。  
`entry`：直接使用站点文件里的 HTML，例如 `app.html`。

## 应用库

```text
首页 → 应用
```

列出所有 `site.app` 工程：

```text
俄罗斯方块
其他用户应用
```

点开进入 `appRun`，在 App 内运行。

## 打开方式

```text
应用库 → 应用 → 运行
```

应用页有：

```text
返回
重载
源码（进入脚本编辑器）
```

## 沙箱

webapp 在 iframe 中运行：

```html
sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock"
```

不直接拿 `Native`。需要能力时走桥接：

```js
parent.postMessage({ sv: 1, method: 'toast', args: ['你好'] }, '*')
```

P1 支持：

```text
toast
close
storage.get / storage.set
haptic
```

## 不做

```text
不做 APK 编译
不做系统安装器
不做企业审核
不做必须联网
```

分享只导出源码工程，不导出 dex/native。
