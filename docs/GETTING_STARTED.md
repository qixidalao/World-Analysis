# 零基础入门：从第一个站点到可用的解析器

> 适用版本：1.10.104 / 160  
> 前置：已安装源界，知道主页/浏览/详情三个基本页面。  
> 本文只讲“怎么写、怎么测、怎么排错”，完整字段表见 [通用 API](API_REFERENCE.md)。

## 1. 先理解四件事

```text
站点        一个 JSON/规则/JS/Python 配置
解析器      一个 home() + parse(url, html)
页面数据    home / list / detail / player
渲染        App 根据 type 选择页面，不需要你写站点布局
```

不是“爬虫写死在 App 里”，而是：

```text
App 提供通用页面
解析器把站点内容翻译成通用数据
```

## 2. 三种实现方式

| 方式 | 适合 | 难度 | 能否运行时更新 |
|---|---|---|---|
| 规则 | 结构稳定的列表/详情 | 低 | ✅ |
| JavaScript | 需要条件、字符串处理、复杂字段 | 中 | ✅ |
| Python | 已有 Python 逻辑/库 | 中 | ✅（需含 Python 的包） |

先选规则；规则不够再用 JS；不要一开始就上 Python。

## 3. 第一个规则站点

### 3.1 新建

```text
主页 → 脚本 → 新建 → 规则
```

填写：

```text
名称：示例规则
ID：demo_rule
站点地址：https://example.com
```

### 3.2 最小规则

```json
{
  "name": "示例规则",
  "site": "https://example.com",
  "list": {
    "url": "/",
    "item": "article",
    "title": "h2",
    "link": "a",
    "desc": "p"
  },
  "detail": {
    "title": "h1",
    "content": "article"
  }
}
```

### 3.3 测试

编辑器右上角测试：

```text
输入一个真实 URL → 运行
```

检查：

```text
返回 type 是否正确
列表是否有卡片
标题/链接是否为空
详情正文长度是否合理
```

## 4. 第一个 JS 站点

### 4.1 最小骨架

```js
export default {
  name: '我的第一个站点',
  icon: '🌐',
  site: 'https://example.com',
  group: '我的站点',

  home() {
    return 'https://example.com/';
  },

  search(kw) {
    return 'https://example.com/search?q=' + encodeURIComponent(kw);
  },

  parse(url, html) {
    return {
      type: 'home',
      heroes: [],
      cats: [],
      sections: []
    };
  }
};
```

先让 `home` 能返回空首页，再逐步加内容。

### 4.2 返回列表

```js
parse(url, html) {
  if (/\/search/.test(url)) {
    return {
      type: 'list',
      title: '搜索结果',
      cards: [
        {
          title: '结果一',
          pic: '',
          desc: '描述',
          url: 'https://example.com/a.html'
        }
      ]
    };
  }
  return { type: 'home', heroes: [], cats: [], sections: [] };
}
```

卡片必须：

```text
title  非空
url    绝对地址，或由站点根地址拼出的地址
```

### 4.3 返回详情

```js
return {
  type: 'detail',
  detail: {
    title: '标题',
    pic: '',
    desc: '简介',
    content: '<p>正文 HTML</p>',
    tags: [],
    related: []
  }
};
```

正文 HTML 会被 sanitize：

```text
script / iframe / on* / 危险 style 会被移除
```

不要把解析器脚本注入正文。

### 4.4 文档/章节

```js
detail: {
  kind: 'doc',
  title: '教程',
  content: '<p>当前节</p>',
  chapters: [
    { title: '第一节', url: 'https://example.com/1.html' },
    { title: '第二节', url: 'https://example.com/2.html' }
  ]
}

parse_chapter(url, html) {
  return '<p>这一节的正文</p>';
}
```

点击下一节时文档页会：

```text
请求章节 URL
→ parse_chapter
→ 失败/空则退回 parse(url, html).detail.content
→ 再退回通用正文提取
```

## 5. 用组件而不是拼整页 HTML

```js
const C = UI.C;

return {
  type: 'detail',
  detail: {
    kind: 'doc',
    title: '示例',
    content:
      C.callout('提示', { kind: 'success' }) +
      C.code('print(1)', { lang: 'python' }) +
      C.tabs([
        { title: '说明', html: '<p>内容</p>' },
        { title: '代码', html: C.code('console.log(1)', { lang: 'js' }) }
      ])
  }
};
```

所有组件和 blocks：

- [组件库](COMPONENT_LIBRARY.md)
- [通用 API](API_REFERENCE.md)

## 6. 测试与调试顺序

```text
1. 脚本编辑器 → 测试运行：看返回 JSON
2. 主页 → 选择站点 → 浏览：看首页
3. 点卡片：看详情
4. 详情 → 下一章：看 parse_chapter
5. 失败时看：设置 → 日志
```

日志会区分：

```text
网络失败
HTTP 状态
解析器异常
章节失败
站点独立日志
```

不要在解析器里吞掉异常；至少 `Log.err`。

## 7. 常见错误

### 首页空白

检查：

```text
home() 是否返回 URL
parse 是否返回 type:'home'
cards/heroes/sections 是否有内容
链接是否绝对地址
```

### 卡片点不开

```text
url 为空
url 是相对地址但 site 不对
url 不是 http(s)
```

### 详情空白

```text
detail.content 为空
正文被 sanitize 清空
返回了 detail.blocks 但 blocks 结构错误
```

### 下一章失败

```text
chapters URL 不对
parse_chapter 返回空
章节页需要 Referer/Cookie
```

### Python 不执行

```text
lean 包没有 Python
或脚本导入到了 JS 站点
```

## 8. 示例脚本

![俄罗斯方块脚本站点](images/tetris-parser.png)

> 截图：`tetris.parser.js` 作为脚本站点运行，不是 App 功能页。

```text
docs/examples/showcase.parser.js
docs/examples/showcase.parser.py
docs/examples/component-gallery.parser.js
docs/examples/tetris.parser.js
```

俄罗斯方块示例演示了：

```text
offline:true
detail.embed
sandbox iframe
本地游戏/工具如何作为一个“脚本站点”存在
```

它不是 App 内置功能页。

## 9. 发布前检查清单

```text
[ ] home() 可用
[ ] parse() 至少覆盖 home/list/detail 中实际需要的类型
[ ] 卡片 url 全部绝对地址
[ ] detail.content 或 blocks 有内容
[ ] 章节 chapters + parse_chapter 可用
[ ] 错误有 Log.err 记录
[ ] 没有把站点名/布局写死到 App 代码
[ ] 用真实设备测试首页/搜索/详情/下一章
```

## 10. 下一步

- [快速入门](QUICKSTART.md)
- [用户手册](USER_GUIDE.md)
- [脚本 API](SCRIPT_API.md)
- [通用 API](API_REFERENCE.md)
- [示例索引](EXAMPLES.md)
- [FAQ](FAQ.md)
