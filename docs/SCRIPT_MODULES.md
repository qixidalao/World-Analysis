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

## 4. 限制

```text
import/export 必须各自独占一行
同一行写多条 import/export 不会被转换
单文件脚本不支持 require；请改用多文件
不支持 node: 前缀、fs/promises、第三方 npm 包
```

## 5. 报错含义

```text
模块不存在: fs
  → 旧版本未内置 fs；升级到 1.10.113+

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
