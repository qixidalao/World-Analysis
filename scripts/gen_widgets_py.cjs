#!/usr/bin/env node
/* gen_widgets_py.cjs — 从 blocks 清单生成 Python 组件与 components 文档。
 *
 * 用法：
 *   node scripts/gen_widgets_py.cjs            # 写 app/src/main/python/widgets.py 与 docs/BLOCKS.md
 *   node scripts/gen_widgets_py.cjs --check    # 只校验，文件与清单不一致时退出 1
 *
 * 清单来源：app/src/main/assets/js/blocks-manifest.js（window.BlocksManifest）。
 * 输出带有稳定顺序、稳定格式：重复运行结果不变。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = path.join(ROOT, 'app/src/main/assets/js/blocks-manifest.js');
const OUT_PY = path.join(ROOT, 'app/src/main/python/widgets.py');
const OUT_DOC = path.join(ROOT, 'docs/BLOCKS.md');

/* 首个位置参数落到哪个字段；与 assets/js/widgets.js 的 PRIMARY 对齐。
   没列出的类型用 params[0]（如 html → html）。 */
const PRIMARY = {
  text: 'text', label: 'text', title: 'text', button: 'text', badge: 'text',
  notice: 'text', callout: 'text', quote: 'text', code: 'code', heading: 'text',
  paragraph: 'text', link: 'href', image: 'url', video: 'url', audio: 'url',
  input: 'name', textarea: 'name', number: 'name', select: 'name',
  checkbox: 'name', radio: 'name', slider: 'name', switch: 'name',
  progress: 'value', rating: 'value', avatar: 'src', icon: 'name',
  iconbutton: 'icon', section: 'title', group: 'title', card: 'title',
  list: 'items', table: 'rows', tabs: 'items', accordion: 'items',
  steps: 'items', timeline: 'items', menu: 'items', form: 'fields',
  grid: 'items', gallery: 'items', chips: 'items', pagination: 'page',
  hero: 'title', banner: 'title', breadcrumb: 'items', meta: 'items',
  row: 'items', frame: 'html', split: 'left', spacer: 'size'
};

/* Qt6 风格别名 → 参数名，与 widgets.js / widgets.py 的 _QT_ALIAS 一致。 */
const QT_ALIAS = {
  setText: 'text', setLabel: 'text', setTitle: 'title', setIcon: 'icon',
  setToolTip: 'tip', setTooltip: 'tip', setEnabled: 'enabled',
  setDisabled: 'disabled', setCheckable: 'checkable', setChecked: 'checked',
  setValue: 'value', setPlaceholder: 'placeholder',
  setPlaceholderText: 'placeholder', setReadOnly: 'readonly',
  setMinimum: 'min', setMaximum: 'max', setSingleStep: 'step',
  setAlignment: 'align', setFixedWidth: 'width', setFixedHeight: 'height',
  setObjectName: 'cssId', setStyleSheet: 'style', setVisible: 'visible',
  setCurrentIndex: 'index', setItems: 'items', setUrl: 'url',
  setSource: 'src', setHtml: 'html', setSelected: 'selected'
};

/* 渲染器通用字段：所有组件都接受（与 widgets.js 的兜底列表一致）。 */
const COMMON_FIELDS = [
  'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'shadow',
  'align', 'width', 'on', 'id', 'cssId', 'className', 'style', 'tip',
  'action', 'variant', 'disabled', 'visible', 'hidden'
];

function loadManifest() {
  const src = fs.readFileSync(MANIFEST, 'utf8');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: MANIFEST });
  const m = ctx.window.BlocksManifest;
  if (!m || !Array.isArray(m.types)) throw new Error('blocks-manifest.js 没有导出 BlocksManifest.types');
  return m;
}

function publicName(type) {
  return String(type).replace(/(^|[-_])(\w)/g, (m, a, b) => b.toUpperCase());
}

function className(type) {
  return '_' + publicName(type);
}

function typeAliasesFor(m, type) {
  return Object.keys(m.aliases || {}).filter(k => m.aliases[k] === type && k !== type).sort();
}

function fieldAliases(def) {
  const canonical = new Set(def.params.map(p => p.name));
  const out = {};
  for (const p of def.params) {
    for (const a of p.alias || []) {
      if (!a || a === p.name) continue;
      if (canonical.has(a)) continue; // 规范字段名优先，避免别名遮住同名字段
      if (out[a] && out[a] !== p.name) continue; // 多个字段共用别名时先到先得
      out[a] = p.name;
    }
  }
  return out;
}

function pyStr(s) {
  return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

function pyTuple(items) {
  if (!items.length) return '()';
  return '(' + items.map(pyStr).join(', ') + (items.length === 1 ? ',' : '') + ')';
}

function pyDict(map) {
  const keys = Object.keys(map).sort();
  if (!keys.length) return '{}';
  return '{' + keys.map(k => pyStr(k) + ': ' + pyStr(map[k])).join(', ') + '}';
}

function generatePython(m) {
  const totalFields = m.types.reduce((a, t) => a + t.params.length, 0);
  const L = [];
  L.push('"""widgets.py — PyQt 风格的组件构建器（Python 站点脚本用）');
  L.push('');
  L.push('用法（与 JS 侧 W.* 完全对应）：');
  L.push('');
  L.push('    from widgets import Button, Image, Html, row');
  L.push('');
  L.push('    btn = Button("保存").icon("💾").tooltip("保存草稿").onClick("save")');
  L.push('    img = Image("https://example.com/a.jpg").ratio(1.5)');
  L.push('    rich = Html("<p>正文 <b>加粗</b></p>").maxLines(3)');
  L.push('    bars = row([btn.build(), img.build()])');
  L.push('');
  L.push('    return {"type": "detail", "detail": {"blocks": [btn.build(), img.build()]}}');
  L.push('');
  L.push('也可以 import widgets as W 之后用 W.Button(...)；setter 一律返回 self，可链式。');
  L.push('html / richtext / rich 都构造 Html 块，build() 统一输出 type="html"；');
  L.push('参数别名（如 html 的 text/content、maxLines 的 lines）写进规范字段，与 core.js 读取语义一致。');
  L.push('');
  L.push('参数表与 js/blocks-manifest.js 一致：types=' + m.types.length +
    ', fields=' + totalFields + '。');
  L.push('"""');
  L.push('');
  L.push('_QT_ALIAS = {');
  for (const k of Object.keys(QT_ALIAS)) {
    L.push('    ' + pyStr(k) + ': ' + pyStr(QT_ALIAS[k]) + ',');
  }
  L.push('}');
  L.push('');
  L.push('_COMMON = ' + pyTuple(COMMON_FIELDS));
  L.push('');
  L.push('class _Widget(object):');
  L.push('    _type = ""');
  L.push('    _params = ()');
  L.push('    _aliases = {}');
  L.push('    _primary = ""');
  L.push('');
  L.push('    def __init__(self, first=None):');
  L.push('        self._p = {}');
  L.push('        if first is not None and self._primary:');
  L.push('            self._p[self._primary] = first');
  L.push('');
  L.push('    # 动态 setter：名字就是参数名（别名先归一到规范字段），未知参数报错并列出合法名字');
  L.push('    def __getattr__(self, name):');
  L.push('        if name.startswith("_"):');
  L.push('            raise AttributeError(name)');
  L.push('        field = _QT_ALIAS.get(name, name)');
  L.push('        field = self._aliases.get(field, field)');
  L.push('        if field not in self._params and field not in _COMMON:');
  L.push('            raise AttributeError(');
  L.push('                "「%s」没有参数 %s；可用：%s" % (self._type, name, ", ".join(self._params)))');
  L.push('');
  L.push('        def setter(v=None):');
  L.push('            self._p[field] = v');
  L.push('            return self');
  L.push('        return setter');
  L.push('');
  L.push('    def tooltip(self, v):');
  L.push('        self._p["tip"] = v');
  L.push('        return self');
  L.push('');
  L.push('    def onClick(self, v):');
  L.push('        self._p["action"] = v');
  L.push('        return self');
  L.push('    onAction = onClick');
  L.push('');
  L.push('    def prop(self, k, v):');
  L.push('        field = _QT_ALIAS.get(k, k)');
  L.push('        field = self._aliases.get(field, field)');
  L.push('        if field not in self._params and field not in _COMMON:');
  L.push('            raise KeyError("「%s」没有参数 %s；可用：%s" % (self._type, k, ", ".join(self._params)))');
  L.push('        self._p[field] = v');
  L.push('        return self');
  L.push('');
  L.push('    def props(self, **kw):');
  L.push('        for k, v in kw.items():');
  L.push('            self.prop(k, v)');
  L.push('        return self');
  L.push('');
  L.push('    def build(self):');
  L.push('        out = {"type": self._type}');
  L.push('        for k, v in self._p.items():');
  L.push('            if v is not None:');
  L.push('                out[k] = v');
  L.push('        return out');
  L.push('');
  L.push('    def to_json(self):');
  L.push('        import json');
  L.push('        return json.dumps(self.build(), ensure_ascii=False)');
  L.push('');
  L.push('    def __repr__(self):');
  L.push('        return "<%s %s>" % (type(self).__name__, self._p)');
  L.push('');
  for (const def of m.types) {
    const params = def.params.map(p => p.name);
    const aliases = fieldAliases(def);
    const primary = PRIMARY[def.type] || (params[0] || 'text');
    L.push('');
    L.push('class ' + className(def.type) + '(_Widget):');
    L.push('    _type = ' + pyStr(def.type));
    L.push('    _params = ' + pyTuple(params));
    if (Object.keys(aliases).length) L.push('    _aliases = ' + pyDict(aliases));
    L.push('    _primary = ' + pyStr(primary));
  }
  L.push('');
  L.push('');
  L.push('# ---- 对外名字：CamelCase 与原始 type 名都可调用 ----');
  for (const def of m.types) {
    const pn = publicName(def.type);
    L.push(pn + ' = ' + className(def.type));
  }
  L.push('');
  L.push('# 类型别名：与 js/blocks-manifest.js 的 aliases 一致；构建结果统一为规范类型');
  const exported = new Set(m.types.map(d => publicName(d.type)));
  for (const a of Object.keys(m.aliases || {}).sort()) {
    const canon = m.aliases[a];
    if (a === canon) continue;
    const pn = publicName(a);
    if (exported.has(pn)) continue;
    L.push(pn + ' = ' + className(canon));
  }
  L.push('');
  L.push('def create(type_name, first=None):');
  L.push('    key = str(type_name or "").strip().lower()');
  L.push('    key = _ALIASES.get(key, key)');
  L.push('    cls = globals().get(_TYPES.get(key, ""))');
  L.push('    if not cls:');
  L.push('        raise KeyError("未知组件类型：%s" % type_name)');
  L.push('    return cls(first)');
  L.push('');
  L.push('def types():');
  L.push('    return sorted(_TYPES.keys())');
  L.push('');
  L.push('def aliases():');
  L.push('    return sorted(_ALIASES.keys())');
  L.push('');
  L.push('_TYPES = {');
  for (const def of m.types) {
    L.push('    ' + pyStr(def.type) + ': ' + pyStr(publicName(def.type)) + ',');
  }
  L.push('}');
  L.push('');
  L.push('_ALIASES = {');
  for (const a of Object.keys(m.aliases || {}).sort()) {
    const canon = m.aliases[a];
    if (a === canon) continue;
    L.push('    ' + pyStr(a) + ': ' + pyStr(canon) + ',');
  }
  L.push('}');
  L.push('');
  L.push('');
  L.push('def row(items):');
  L.push('    return Row(items)');
  L.push('');
  L.push('def col(items):');
  L.push('    return Group(items)');
  L.push('');
  return L.join('\n');
}

function fmtDef(def) {
  if (def === undefined) return '';
  if (def === null) return 'null';
  if (Array.isArray(def)) return '`' + def.join(', ') + '`';
  if (typeof def === 'string') return def === '' ? '' : '`' + def + '`';
  return '`' + String(def) + '`';
}

function mdCell(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|');
}

function commonDoc(p) {
  let d = p.doc || '';
  if (p.def !== undefined && p.def !== '') d += '（默认 ' + fmtDef(p.def) + '）';
  return mdCell(d);
}

function paramAliasLabel(p) {
  const as = (p.alias || []).filter(a => a && a !== p.name);
  if (!as.length) return '';
  return ' <br>别名：' + as.map(a => '`' + a + '`').join(' ');
}

function docRow(p) {
  return '| `' + p.name + '`' + paramAliasLabel(p) + ' | ' + (p.type || '') + ' | ' +
    (p.required ? '是' : '') + ' | ' + fmtDef(p.def) + ' | ' + mdCell(p.doc || '') + ' |';
}

function generateDoc(m) {
  const totalFields = m.types.reduce((a, t) => a + t.params.length, 0);
  const commonCount = (m.commonNames || []).length;
  const ownParams = d => d.params.filter(p => !(m.isCommon && m.isCommon(p.name)));
  const groupOrder = [];
  for (const d of m.types) {
    const g = d.group || '其它';
    if (!groupOrder.includes(g)) groupOrder.push(g);
  }
  const L = [];
  L.push('# 组件库（blocks）');
  L.push('');
  L.push('> 组件 ' + m.types.length + ' 个 / 参数 ' + totalFields +
    ' 个 · 权威清单：`app/src/main/assets/js/blocks-manifest.js`');
  L.push('');
  L.push('站点脚本的 `render(ctx)` 可以返回 blocks 数组来画整页（引擎只负责挂载、绑事件、sanitize）。');
  L.push('`parse()` 返回 `{blocks:[...]}` 的旧写法仍可直接挂载，但没有 `render` 时不会再有默认页面。');
  L.push('两种写法：');
  L.push('');
  L.push('```js');
  L.push('// JS：用构建器（推荐，参数有校验）');
  L.push("var btn = W.Button('保存').icon('💾').tooltip('保存草稿').onClick('save');");
  L.push("var img = W.Image('https://example.com/a.jpg').ratio(1.5);");
  L.push('render(ctx) { return { blocks: [btn.build(), img.build()] }; }');
  L.push('');
  L.push('// 直接写对象也一样');
  L.push("render(ctx) { return { blocks: [{ type: 'button', text: '保存', action: { type: 'detail', url: '…' } }] }; }");
  L.push('```');
  L.push('');
  L.push('```python');
  L.push('# Python：同名构建器');
  L.push('from widgets import Button, Image, Html');
  L.push('');
  L.push("btn = Button('保存').icon('💾').tooltip('保存草稿').onClick('save')");
  L.push("img = Image('https://example.com/a.jpg').ratio(1.5)");
  L.push('def parse(url, html):');
  L.push("    return {'blocks': [btn.build(), img.build()]}");
  L.push('```');
  L.push('');
  L.push('> 构建器参数名 = 下表参数名；也支持 Qt6 风格别名 `setText/setIcon/setToolTip/setEnabled/setValue/...`。');
  L.push('> 未知参数会直接报错并列出合法参数，不会静默失效。');
  L.push('');
  L.push('## 自动 id 与 CSS 美化');
  L.push('');
  L.push('每个组件都支持 `id` 与 `cssId`，用于站点 CSS 单独美化：');
  L.push('');
  L.push('```js');
  L.push("W.Button('保存').id('save-btn').build();   // 渲染成 <div class=\"cb cb-button\" id=\"save-btn\">…");
  L.push("W.Button('保存').cssId('save').build();   // 额外得到 data-css-id=\"save\" 与 .ui-css-save");
  L.push('```');
  L.push('');
  L.push('**没写 `id` 时自动生成**：按文档顺序分配 `sv-<type>-<序号>`（从 0 开始，嵌套 row/grid/card 的子块也计入），');
  L.push('所以站点样式可以直接写死目标：');
  L.push('');
  L.push('```css');
  L.push('#sv-image-0 { border-radius: 16px; }        /* 第一个图片 */');
  L.push('#sv-button-1 { background: #ff5a3c; }       /* 第二个按钮 */');
  L.push('.d1-detail .cb-title { letter-spacing: .02em; }');
  L.push('```');
  L.push('');
  L.push('> 自动 id 在结构不变时是稳定的：增删中间某个块会让它后面的序号顺移，');
  L.push('> 需要长期稳定就显式写 `id`。');
  L.push('');
  L.push('## 富文本块与限行');
  L.push('');
  L.push('- `html` 块（类型别名 `richtext` / `rich`）接受任意 HTML 片段。`html` 字段也可写 `text` / `content`。');
  L.push('- 渲染时统一走 `UI.sanitizeHtml`（与整页 HTML 同一份规则）：`<script>/<object>/<embed>/<base>/<meta>/<link>`、');
  L.push('  `on*` 事件属性、`javascript:` / `vbscript:` / `data:text/html` 链接协议会被清掉；');
  L.push('  正文需要的 `a` / `b` / `strong` / `em` / `table` / `figure` / `figcaption` / `img` 等标签保留。');
  L.push('- `maxLines` 限制显示行数：不写或 `0` = 不限行（完整显示）；旧别名 `lines` 等价。');
  L.push('- Python 侧 `Html(...)` / `Richtext(...)` / `Rich(...)` 都产出 `type: "html"` 的块，`build()` 结果一致。');
  L.push('');
  L.push('## 通用参数（所有组件都支持）');
  L.push('');
  L.push('下面 ' + commonCount + ' 个参数每个组件都支持，组件表里不再重复列：');
  L.push('');
  L.push('| 参数 | 类型 | 说明 |');
  L.push('|---|---|---|');
  const commonAliases = {};
  for (const d of m.types) {
    for (const p of d.params) {
      if (!(m.isCommon && m.isCommon(p.name))) continue;
      for (const a of p.alias || []) {
        if (!a || a === p.name) continue;
        if (!commonAliases[p.name]) commonAliases[p.name] = new Set();
        commonAliases[p.name].add(a);
      }
    }
  }
  for (const p of m.common || []) {
    const as = commonAliases[p.name] ? Array.from(commonAliases[p.name]).sort() : [];
    const aliasCell = as.length ? ' <br>别名：' + as.map(a => '`' + a + '`').join(' ') : '';
    L.push('| `' + p.name + '`' + aliasCell + ' | ' + (p.type || '') + ' | ' + commonDoc(p) + ' |');
  }
  L.push('');
  L.push('## 组件索引');
  L.push('');
  L.push('| 类型 | 名称 | 专有参数 | 分组 |');
  L.push('|---|---|---|---|');
  for (const d of m.types) {
    L.push('| `' + d.type + '` | ' + (d.name || '') + ' | ' + ownParams(d).length + ' | ' + (d.group || '') + ' |');
  }
  L.push('');
  for (const g of groupOrder) {
    L.push('## ' + g);
    for (const d of m.types) {
      if ((d.group || '其它') !== g) continue;
      L.push('');
      L.push('### ' + (d.name || d.type) + ' · `' + d.type + '`' +
        (d.source === 'component-lib.js' ? '（component-lib）' : ''));
      L.push('');
      L.push(d.doc || '');
      L.push('');
      L.push('| 参数 | 类型 | 必填 | 默认 | 说明 |');
      L.push('|---|---|---|---|---|');
      for (const p of ownParams(d)) L.push(docRow(p));
      L.push('');
      L.push('> 另有 ' + commonCount + ' 个通用参数（id/css/间距/圆角/阴影…），见上面的「通用参数」。');
      const tas = typeAliasesFor(m, d.type);
      if (tas.length) {
        L.push('');
        L.push('> 类型别名：' + tas.map(a => '`' + a + '`').join('、') +
          ' 与 `' + d.type + '` 等价（大小写不敏感）。');
      }
      L.push('');
      L.push('```js');
      L.push(JSON.stringify(d.example, null, 2));
      L.push('```');
      L.push('');
      L.push('```python');
      L.push(d.pyExample || '');
      L.push('```');
    }
    L.push('');
  }
  L.push('## 构建器速查');
  L.push('');
  L.push('| 能力 | JS | Python |');
  L.push('|---|---|---|');
  L.push('| 创建 | `W.Button("保存")` / `W.of("button")` | `Button("保存")` / `widgets.create("button")` |');
  L.push('| 设参数 | `.icon("💾")` 链式 | 同 |');
  L.push('| 批量 | `.props({icon:"💾",tip:"x"})` | `.props(icon="💾", tip="x")` |');
  L.push('| Qt 别名 | `.setText("x").setToolTip("t")` | 同 |');
  L.push('| 产出 | `.build()` | `.build()` |');
  L.push('| 找类型 | `W.list()` / `W.describe("button")` | `widgets.types()` |');
  L.push('');
  return L.join('\n');
}

function main() {
  const check = process.argv.includes('--check');
  const m = loadManifest();
  const py = generatePython(m);
  const doc = generateDoc(m);
  const outputs = [
    [OUT_PY, py, 'app/src/main/python/widgets.py'],
    [OUT_DOC, doc, 'docs/BLOCKS.md']
  ];
  let drift = 0;
  for (const [file, content, rel] of outputs) {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (cur === content) {
      console.log('OK   ' + rel);
      continue;
    }
    if (check) {
      drift++;
      console.log('DIFF ' + rel);
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
    console.log('WROTE ' + rel);
  }
  console.log('TYPES ' + m.types.length + ' / FIELDS ' +
    m.types.reduce((a, t) => a + t.params.length, 0) + ' / ALIASES ' +
    Object.keys(m.aliases || {}).filter(k => k !== m.aliases[k]).length);
  if (check && drift) {
    console.error('GEN CHECK FAIL: ' + drift + ' file(s) out of date');
    process.exit(1);
  }
}

main();
