# Python API

## 运行环境

- 内置 CPython 3.14（with-python 包）；
- lean 包没有 Python 运行时；
- 解释器通过 Chaquopy 嵌入；
- 预编译模块必须匹配 ABI 和 Python 版本。
- 0.8.0 / engine-v2：站点脚本由 `runtime_server.py` 统一协议适配后调用 `engine.dispatch`，
  **解释器与 engine.py 的路径/import 逻辑不改**（0.7.1 多级包能力原样保留）；
  WebView 只渲染 `view`。旧 `pyr.js` / `Native.pyDispatch` 门面标 deprecated，仅服务兼容开关与编辑器测试运行。

## 脚本结构

```python
NAME = '示例站点'
SITE = 'https://example.com'

CONFIG = [
    {'key': 'cookie', 'label': 'Cookie', 'type': 'string', 'default': ''},
]

CFG = {}  # 运行时由 App 注入

def home():
    return SITE + '/'

def search(kw):
    return SITE + '/search?q=' + str(kw)

def parse(url, html):
    return {'cards': []}   # 数据形态自由；要出页面需返回 html/blocks 或 content
```

入口必须有 `parse(url, html)`。

## 返回结构

0.8.1 起 `parse()` 不再要求返回 `home/list/detail/player` 之一。返回「视图字段」（`html`/`blocks`/`content`）
就直接出页面；返回纯数据则只作为脚本数据，由 JS 侧 `render(ctx)` 或数据兜底消费。

```python
def parse(url, html):
    return {
        'html': '<div class="py">…</div>',
        'css': '.py{padding:12px}',
    }
```

### 返回字段表（谁读它 / 什么时候生效）

与 [SCRIPT_API.md](SCRIPT_API.md) §1.1 同一份契约：

| 字段 | 类型 | 谁读它 | 什么时候生效 |
|---|---|---|---|
| `html` | str | 容器 | 每次挂载时 sanitize 后注入（Python 没有 `render`，推荐直接返回它） |
| `css` / `styles` | str / dict | 容器 | 每次挂载前注入；换页/换站清同站点旧样式 |
| `blocks` | list | 容器 `UI.blocks` | 没有 `html`/`render` 时挂载；Python 端可用 `sui.py` 或 `widgets.py` 构建（`Html` / `Richtext` / `Rich` 都产出 `type:'html'`，支持 `maxLines`/`lines`，字段别名与 JS core.js 一致） |
| `cards` | list | 引擎只做别名归一化；真正读它的是视图脚本/播放器 | 挂载前：只给 `cards` → 补 `items`；只给 `items` → 补 `cards`；都给则原样保留 |
| `items` | list | 同上，`cards` 的别名 | 同上 |
| `type` | str | 引擎不读（只有调试摘要统计） | 0.8.1 不再按 type 分发页面；脚本可自己用 |
| `kind` | str | 引擎不读 | 旧 doc/images/audio/book/player 分流已删除；`content` 不再要求 `kind:'doc'` |
| `content` | str / list | **引擎兜底**（无 `html`/`blocks`/`render` 时） | 取 `detail.content` → 顶层 `content`；HTML 片段 sanitize，纯文本按行分段；有视图字段时不生效 |
| `next` | str | 引擎不读 | 需要下一页时在 `html`/`blocks` 里自己生成链接（`ctx` 不存在，用 URL 或 blocks 的 `action`） |
| `pagination` | dict | 只有 blocks 里的 `{'type':'pagination'}` 由 `UI.blocks` 读 | `parse()` 返回值里的同名字段不会自动生成分页器 |
| `filters` | list | 引擎不读 | 旧筛选栏已移除；脚本自己返回筛选 UI 的 HTML/blocks |
| `play` | str | 引擎不自动播放 | 返回 `<video controls src=…>` / blocks 播放按钮，或让 JS 侧显式 `ctx.go('player', {...})` |
| `episodes` | list | 播放器页参数（显式传入时） | `parse()` 返回值不会自动进播放器 |
| `related` | list | 播放器页参数（显式传入时） | 同上；只认 `{'title','pic','desc','url'}` |
| `tags` | list | 引擎不读 | 脚本自己生成标签 HTML，或显式传给播放器 |

补充：

- Python 不能导出 `render` 函数；要自定义页面就返回 `html` 或 `blocks`。
- `detail.blocks` 不再自动挂载；blocks 请放在返回值顶层。
- 只返回纯数据且没有 `content` 时，页面显示最小空态「该站点未实现页面」。

### 调试输出 print

`parse()` 执行期间的 `print()` / stdout / stderr 会被 App 截获，逐行显示在日志窗（级别 `py`，橙色）和站点日志里，不影响返回值。调试时直接 `print('x =', x)` 即可；需要指定级别/结构化字段就用 `log('x', 'warn')`。

0.6.7 起断点调试已下线：页面不会被暂停。打开日志窗用脚本 API：JS 站点 `SV.log(...)` / `SV.console(...)`，Python 脚本 `log('msg','warn')` / `print(...)`。入口/参数见 [VIEW-API 第 7 节](VIEW-API.md) 与 [DEBUG-LOG.md](DEBUG-LOG.md)。

### 宿主能力 `sv.*`（0.8.0 / engine-v2）

站点脚本**不需要 import**：`runtime_server.py` 会把 `sv` 注入 builtins。与 Node 侧
`globalThis.sv` 同名同语义（详见 [NODE_RUNTIME.md §6](NODE_RUNTIME.md#6-宿主能力node-与-python-同名)）：

```python
def parse(url, html):
    r = sv.fetch(url + '?page=2', {'headers': {'Referer': url}})
    # r.status / r.bytes / r.text() / r.buffer() / r.json()

    sv.log('第二页 %s' % r.status, 'warn')      # 日志窗 py 分类（原级别）
    sv.fs.write('data/a.json', '{}')            # 只限 filesDir
    text = sv.fs.read('data/a.json')
    exists = sv.fs.exists('data/a.json')

    sv.cache.set('home:' + url, html, {'kind': 'page', 'ttlSec': 300})
    hit = sv.cache.get('home:' + url)           # str/bytes | None
    sv.cache.delete('home:' + url)

    info = sv.info()                            # {'abi','filesDir','pageSize',...}
    sv.app.toast('已更新')
    sv.app.open('https://example.com/v/1')
    sv.app.play('https://example.com/a.m3u8')
    sv.app.download('https://example.com/a.mp4', 'a.mp4')

    # 站点脚本热更新（与 App 资源热更新无关，见 SITE-UPDATE.md）
    info = sv.site.updateInfo()                 # {'source','mode','from','hash','checkedAt','latest',...}
    sv.site.update({'source': 'https://cdn.example.com/site.py', 'mode': 'auto'})
    chk = sv.site.checkUpdate()                 # 条件请求：{'ok','hasUpdate','notModified','latestHash'}
    sv.site.applyUpdate()                       # 下载 + 写 pending 替换指令（WebView 校验后落库）
    return {'title': 'ok', 'cards': [], 'html': '<div class="ok">ok</div>'}
```

- `sv.site` 与 WebView 的 `SV.site`、Node 的 `sv.site` 同名：查询来源是引擎带进 job 的
  站点配置（`opts.siteUpdate`），写入落到 `<filesDir>/home/site-update/<id>.json`，
  由 WebView `SiteUpdate.consumePending` 落库并同步到站点配置；zip 更新源请在 App 内操作；
- `sv.fetch` 走宿主 `NetClient`（共享代理/DoH/UA/超时；Cookie 由引擎侧 headers 注入），
  失败抛 `RuntimeError`；无 Android 环境（headless 测试）自动退化为 urllib；
- `sv.fs` 只允许 `filesDir` 内相对路径，越界抛错；
- `sv.cache` 与 App 页面缓存同一张 SQLite 表（`kind` 区分 page/hls/doc…）；
- `sv.app` 是 fire-and-forget（返回 `True` 表示已派发）。

### 视图数据

- **0.8.1 起引擎不提供任何现成页面**：`parse()` 必须自己产出视图；
- 返回 `{'html': '…', 'css': '…'}`：整页交给脚本 HTML，由 `js/view.js` sanitize + 挂载 + 绑事件；
- 返回 `{'blocks': [...]}`：组件树交给 `UI.blocks`（Python 端可用 `sui.py` 或 `widgets.py` 构建，见 [BLOCKS.md](BLOCKS.md)）；
- 只返回纯数据：页面显示最小空态「该站点未实现页面」，
  不再有 `home/list/detail/player` 的默认模板；
  但 `detail.content` / 顶层 `content` 是例外——无视图字段时容器会把正文渲染出来
  （HTML 片段保留链接/加粗/表格/图注，纯文本按行分段），不再要求 `kind:'doc'`；
- Python 运行时不执行 `render(ctx)`（Python 侧没有 DOM），如需自定义 HTML 请直接返回 `html`。

## 参数

```python
CONFIG = [
    {'key': 'mode', 'label': '模式', 'type': 'select', 'options': ['a', 'b'], 'default': 'a'}
]
```

运行时：

```python
mode = CFG.get('mode', 'a')
```

## 多文件

多文件站点会把文件按**相对路径原样**写到 `<userDir>/<id>/`，入口文件由目录里的
`.sv-entry.json` 记录。`backend/parse.py` 落盘后仍是 `backend/parse.py`，不会被压平成
`parse.py`。

```text
<userDir>/<id>/
  index.py
  backend/parse.py
  frontend/view.py
```

入口里直接按站点根导入：

```python
from backend.parse import parse
from frontend.view import render
```

入口同目录的相对导入也支持：

```python
from . import helper
```

入口门禁（0.8.2 起改为 AST/callable，不再用文本 `def parse(`）：

- 合法入口写法：`def parse(url, html)`、`async def parse(...)`、`parse = api.parse`
  （任意赋值）、`from backend.api import parse`、`from backend.api import *`；
- 纯 re-export 入口（`from backend.api import parse`）不再被误拒；
- 只写 `import backend.api` 而没有绑定 `parse` 的入口，`set_files` 会直接返回
  `入口文件校验失败（index.py）：入口没有导出 parse…`；
- 入口执行完还会做运行期 callable 校验：`parse = 123` 会得到
  `入口文件 … 没有可调用的 parse(url, html)（当前类型：int）`，而不是 AttributeError；
- 工具可调用 `engine.check_entry({files,entry})` 做同样的静态校验（不执行代码）。

规则：

- 入口所在目录与站点根目录都会挂进 `sys.path`；
- 子包用 PEP 420 命名空间包，**不需要**手写 `__init__.py`；已经有 `__init__.py` 也照常工作；
- 模块商店已有同名常规包时（`sys.modules['backend']` 已加载），站点包优先：挂载前会
  卸载来源不在站点目录的同名模块，并把站点的 PEP 420 目录注册成命名空间包；
  建议站点包加 `__init__.py` 更明确（日志会提示）；
- 入口可以放在子目录（例如 `entry = 'app/main.py'`），此时 `app/` 与站点根都在 `sys.path`；
- 同站点的子模块在下次请求前会失效重载，改完保存即可生效；每次挂载前会清理站点目录里的
  `__pycache__`，解析结束后也不会把 `.pyc` 留在站点目录（同一秒同大小改写也能拿到新值）；
- 只拦目录穿越：绝对路径与 `..` 会被拒绝，其余路径不做额外限制；
- 入口文件兼容 UTF-8 / UTF-16 / GBK。`files` 里的子模块按 UTF-8 落盘：UTF-16 被按
  UTF-8 误读的纯 ASCII 源码会自动转码还原；正文已丢字节时明确报
  `文件 "backend/x.py" 含无法解码的字节（疑似 UTF-16/GBK…）`，不会写入 NUL；
- 第三方模块仍通过“模块商店”装到 `files/py/site`，与站点包共用 `sys.path`。

## 预编译模块

模块商店里的 `android` 级别模块是预编译轮子：

- 必须匹配 ABI；
- 必须匹配 Python 3.14；
- 没有适配轮子时商店会提示，不下载；
- 安装后自动加载到当前 Python 会话。

## 自定义主页 py 区块

```py:
"<h2>你好</h2>"
```

- 表达式结果作为 HTML；
- 可以 import 已加载的预编译模块生成字符串；
- 失败会在区块内显示错误，不影响其他模块。

## 终端 Python

```sh
python
```

进入 `>>>`，`exit()` 或 Ctrl+D 回 shell。

## 多文件与 set_files（0.8.2）

- 多文件包按相对路径落盘到 `<userDir>/<key>/`，入口写在 `.sv-entry.json`；子包用 PEP 420 命名空间包，不需要 `__init__.py`。
- `key` 与 Node 运行时同一规则：站点 id 里非 `[0-9A-Za-z_.-]` 的字符折叠成 `_`、最多 48 字符。
  纯中文 id（如 `中文站点`）会落到 `____/`；`.sv-entry.json` 里保留原始 `site` id，
  两个非 ASCII id 折叠到同一目录时 `set_files` 明确报「站点 id 目录冲突」，不会覆盖旧站点。
  旧版本直接用原始 id 的目录仍可读取（回退兼容）。
- `engine.set_files(id, {files, entry})` 先校验后写入，并写 `.sv-files.json` 清单；下一次 set_files 会删除清单里已移除的文件/空目录（返回 `removed`），用户手放的文件不误删。
- 入口门禁在写入前用 `ast.parse` 静态检查（不执行用户代码）；`def parse` / `parse = ...` /
  `from x import parse` / `from x import *` 都算导出。纯 `import x` 不带绑定会被拒绝。
- 入口 import 失败直接报错，不再回退旧 `<id>.py` 或同名内置脚本；`list_scripts` 会显示「(加载失败)」。
- 解析结果序列化使用 `default=str`（bytes/datetime 可用）；循环引用等无法序列化时返回 `error.context.paths`。

## 超时预算与 UA（0.8.1）

### 超时

- engine-v2 原生 Python（默认路径）：`runtime_server.run_job` 受运行时 job 看门狗约束，
  默认 60s（设置页 5–300s）；`site.net.timeout` 只约束网络请求，不改变 job 预算。
- 旧 Python 兼容链（`window.Py.dispatch` → `JsBridge.pyDispatch` → `pyTimed`）：
  **固定 15s 看门狗**（调试模式 600s），`site.net.timeout` **不会**透传；
  超时返回 `{"ok":false,"err":"Python dispatch 超过 15 秒，已放弃等待"}`。
- 因此：**单次 `parse()` 必须 <15s**（走旧兼容链时）；需要更长解析请用原生运行时或拆分请求。
- 完整优先级表见 [SCRIPT_API.md](SCRIPT_API.md) §10.1。

### UA

- 引擎抓 `parse(url, html)` 的 `html` 时，UA 取 `site.ua`（原生运行时为 `site.ua || site.net.ua`）；
  **parse 收到的 html 由引擎 UA 决定**。
- `sv.fetch` 的默认 UA 与引擎一致（同一个 `net.ua`）；如果你在 `sv.fetch` 里显式传 `ua`，
  第二次抓取可能拿到另一套 DOM，导致同一选择器两个结果。
- Python 不经过 WebView 的 `render(ctx)`，没有 `ctx.ua`；需要时用 `sv.fetch(url, {'ua': ...})`
  显式对齐站点配置，或在返回值里写明 UA 依据。
- JS 侧的 `ctx.ua` 与 `Engine.run().meta.ua` 见 [SCRIPT_API.md](SCRIPT_API.md) §10.2。

## 常见错误

| 错误 | 原因 |
|---|---|
| `python-not-linked` | 当前是 lean 包 |
| `ModuleNotFoundError` | 模块未安装或未加载 |
| `ABI mismatch` | 预编译轮子与设备 ABI 不匹配 |
| 语法错误 | 用脚本编辑器语法检查定位 |
