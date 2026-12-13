# 脚本模块与内置 fs/path

> 适用于站点脚本（JS）多文件模式：`index.js`、`els.html`、`helper.js` 等放在同一个脚本包里。

## 1. 支持的写法

```js
const fs = require('fs');
const path = require('path');
const helper = require('./helper.js');
const html = fs.readFileSync('./els.html', 'utf8');
```

```js
import fs from 'fs';
import path from 'path';
import { helper } from './h.js';
```

## 2. 内置模块

### fs

```text
readFileSync(path[, encoding])  读取同包文本文件，返回字符串
existsSync(path)                是否存在
readdirSync(path)               同包目录下的文件名
```

路径相对当前脚本文件解析：

```js
// index.js
fs.readFileSync('./els.html')   // → els.html
```

### path

```text
join / resolve
basename / dirname / extname
```

## 3. 相对模块

```js
require('./helper.js')
import { helper } from './helper.js'
```

模块按包内路径解析，不需要加 `.js` 也可指向同名文件。

## 4. 支持边界

```text
静态 import/export 支持行首或分号后；同一行写多条 import/export 已支持
import { x as y } / import def, { x as y } / import * as ns 已支持
export { x as y } 已支持
动态 import('./m.js') 支持简单单参数
module.exports / exports.x 已支持（require 返回默认导出或命名空间）
单文件脚本不支持 require；请改用多文件
不支持 export * / export { x } from、node: 前缀、fs/promises、第三方 npm 包
```

回归脚本：`node scripts/test-engine-bundle.js`（10 个用例）。

## 5. 报错含义

```text
模块不存在: fs
  → 旧版本未内置 fs；升级到 0.3.29+

模块不存在: x
  → 包内没有 x 文件，且 x 不是 fs/path

文件不存在: els.html
  → fs.readFileSync 的路径不在当前脚本包内
```

## 6. 实测

```text
compileBundle 自检：
BUNDLE_TEST <h1>ok</h1>|c.html|b.html
```

覆盖 fs 读取、path.basename、相对模块和 ESM 导入。

## 7. Python 多文件站点

Python 站点同样支持多文件；文件按相对路径原样写到 `<userDir>/<id>/`：

```text
index.py
backend/parse.py
frontend/view.py
```

```python
# index.py
from backend.parse import parse
from frontend.view import render
```

- 入口所在目录与站点根都进 `sys.path`；子包用 PEP 420 命名空间包，不需要 `__init__.py`；
- 入口可以用 `entry = 'app/main.py'` 放在子目录；
- 与 JS 一样，只有绝对路径与 `..` 会被拒绝，其余路径不做限制。

详见 [PYTHON_API 多文件](PYTHON_API.md)。
