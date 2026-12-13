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
    return {'type': 'home', 'heroes': [], 'cats': [], 'sections': []}
```

入口必须有 `parse(url, html)`。

## 返回结构

与 JS 共用：

- `home`
- `list`
- `detail`
- `player`

```python
def parse(url, html):
    return {
        'type': 'list',
        'title': '列表',
        'cards': [
            {'title': '标题', 'pic': '', 'desc': '', 'url': 'https://example.com/1'}
        ]
    }
```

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
    return {'type': 'list', 'title': 'ok', 'cards': []}
```

- `sv.fetch` 走宿主 `NetClient`（共享代理/DoH/UA/超时；Cookie 由引擎侧 headers 注入），
  失败抛 `RuntimeError`；无 Android 环境（headless 测试）自动退化为 urllib；
- `sv.fs` 只允许 `filesDir` 内相对路径，越界抛错；
- `sv.cache` 与 App 页面缓存同一张 SQLite 表（`kind` 区分 page/hls/doc…）；
- `sv.app` 是 fire-and-forget（返回 `True` 表示已派发）。

### 视图数据

- **0.8.1 起引擎不提供任何现成页面**：`parse()` 必须自己产出视图；
- 返回 `{'html': '…', 'css': '…'}`：整页交给脚本 HTML，由 `js/view.js` sanitize + 挂载 + 绑事件；
- 返回 `{'blocks': [...]}`：组件树交给 `UI.blocks`（Python 端可用 `sui.py` 构建）；
- 只返回纯数据（没有 `html`/`blocks`）：页面显示最小空态「该站点未实现页面」，
  不再有 `home/list/detail/player` 的默认模板；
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

规则：

- 入口所在目录与站点根目录都会挂进 `sys.path`；
- 子包用 PEP 420 命名空间包，**不需要**手写 `__init__.py`；已经有 `__init__.py` 也照常工作；
- 入口可以放在子目录（例如 `entry = 'app/main.py'`），此时 `app/` 与站点根都在 `sys.path`；
- 同站点的子模块在下次请求前会失效重载，改完保存即可生效；
- 只拦目录穿越：绝对路径与 `..` 会被拒绝，其余路径不做额外限制；
- 入口文件兼容 UTF-8 / UTF-16 / GBK（子模块建议 UTF-8，走 CPython 标准导入）；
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

## 多文件与 set_files（0.8.1）

- 多文件包按相对路径落盘到 `<userDir>/<id>/`，入口写在 `.sv-entry.json`；子包用 PEP 420 命名空间包，不需要 `__init__.py`。
- `engine.set_files(id, {files, entry})` 先校验后写入，并写 `.sv-files.json` 清单；下一次 set_files 会删除清单里已移除的文件/空目录（返回 `removed`），用户手放的文件不误删。
- 入口 import 失败直接报错，不再回退旧 `<id>.py` 或同名内置脚本；`list_scripts` 会显示「(加载失败)」。
- 解析结果序列化使用 `default=str`（bytes/datetime 可用）；循环引用等无法序列化时返回 `error.context.paths`。

## 常见错误

| 错误 | 原因 |
|---|---|
| `python-not-linked` | 当前是 lean 包 |
| `ModuleNotFoundError` | 模块未安装或未加载 |
| `ABI mismatch` | 预编译轮子与设备 ABI 不匹配 |
| 语法错误 | 用脚本编辑器语法检查定位 |
