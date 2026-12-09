/* widgets.js — PyQt 风格的组件构建器（JS 站点脚本用）
 *
 * 设计目标（用户要求）：
 *   var btn = W.Button('保存').icon('💾').tooltip('保存草稿').onClick('save');
 *   return { type: 'detail', detail: { blocks: [ btn.build() ] } };
 *
 * - 每个 blocks 类型对应一个构造函数，参数名与渲染器读取的字段一一对应
 *   （清单来自 js/blocks-manifest.js，运行时生成，因此永远不会"漏参数"）。
 * - setter 一律返回 this，可链式；setter 名字就是参数名。
 * - 另有 Qt 风格别名 setText()/setIcon()/setEnabled()/setToolTip()…
 * - .build() 返回纯对象，可直接放进 detail.blocks。
 * - .prop(k,v) / .props(obj) 通用写入；未知参数会抛出并列出合法参数名。
 * - W.of(type) 拿到任意类型（含未在 W 上暴露别名的），W.describe(type) 返回签名，
 *   W.list() 返回全部类型。
 */
(function () {
  'use strict';

  /* 首个位置参数落到哪个字段（Qt 里 QPushButton 的第一个参数就是 text）。 */
  var PRIMARY = {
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

  /* Qt6 命名 → 本渲染器字段名。用户要求"参数参考 Qt6 系列"。 */
  var QT_ALIAS = {
    setText: 'text', setLabel: 'text', setTitle: 'title',
    setIcon: 'icon', setToolTip: 'tip', setTooltip: 'tip',
    setEnabled: 'enabled', setDisabled: 'disabled',
    setCheckable: 'checkable', setChecked: 'checked',
    setValue: 'value', setPlaceholder: 'placeholder',
    setPlaceholderText: 'placeholder', setReadOnly: 'readonly',
    setMinimum: 'min', setMaximum: 'max', setSingleStep: 'step',
    setAlignment: 'align', setFixedWidth: 'width', setFixedHeight: 'height',
    setObjectName: 'cssId', setStyleSheet: 'style', setVisible: 'visible',
    setCurrentIndex: 'index', setItems: 'items', setUrl: 'url',
    setSource: 'src', setHtml: 'html', setSelected: 'selected'
  };

  var registry = {};          /* type -> def */
  var CTORS = {};             /* type -> 构造函数 */
  var W = {};

  function manifest() { return window.BlocksManifest || null; }

  function load() {
    var m = manifest();
    registry = {};
    CTORS = {};
    if (!m || !m.types) return W;
    m.types.forEach(function (def) {
      if (!def || !def.type) return;
      registry[def.type] = def;
      CTORS[def.type] = makeCtor(def);
    });
    return W;
  }

  function paramNames(def) {
    return (def.params || []).map(function (p) { return p.name; });
  }

  function makeCtor(def) {
    var type = def.type;
    var names = paramNames(def);
    var primary = PRIMARY[type] || (def.params && def.params[0] ? def.params[0].name : 'text');

    function Widget(first) {
      /* 允许 W.Button('x') 不带 new：和 PyQt 的 QPushButton('x') 写法一致 */
      if (!(this instanceof Widget)) return new Widget(first);
      this._type = type;
      this._p = {};
      if (first !== undefined && primary) this._p[primary] = first;
    }

    Widget.prototype.type = function () { return type; };
    Widget.prototype.def = function () { return def; };

    /* 每个参数一个同名 setter */
    names.forEach(function (n) {
      if (Object.prototype.hasOwnProperty.call(Widget.prototype, n)) return;
      Widget.prototype[n] = function (v) { this._p[n] = v; return this; };
    });
    /* Qt6 风格别名 */
    Object.keys(QT_ALIAS).forEach(function (qt) {
      var field = QT_ALIAS[qt];
      if (names.indexOf(field) < 0) return;
      Widget.prototype[qt] = function (v) { this._p[field] = v; return this; };
    });

    /* 便捷外观/动作（渲染器通用字段，允许出现在任何类型上） */
    /* 通用链式别名：渲染器里提示字段叫 tip，Qt 里叫 tooltip */
    Widget.prototype.tooltip = function (v) { this._p.tip = v; return this; };
    Widget.prototype.setToolTip = function (v) { this._p.tip = v; return this; };
    ['mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'shadow',
      'align', 'width', 'on', 'id', 'cssId', 'className', 'style', 'tip', 'action',
      'variant', 'disabled', 'visible', 'hidden'].forEach(function (n) {
      if (Widget.prototype[n]) return;
      Widget.prototype[n] = function (v) { this._p[n] = v; return this; };
    });

    Widget.prototype.classNameOf = function (v) { return this.className(v); };

    /* 通用写入：未知参数抛错并列出合法名字（避免"写了没生效"） */
    Widget.prototype.prop = function (k, v) {
      var ok = names.indexOf(k) >= 0;
      if (!ok) {
        throw new Error('「' + type + '」没有参数 ' + k + '；可用：' + names.join(', '));
      }
      this._p[k] = v;
      return this;
    };
    Widget.prototype.props = function (o) {
      var self = this;
      Object.keys(o || {}).forEach(function (k) { self.prop(k, o[k]); });
      return this;
    };
    /* 事件：onClick('动作名') 等价于 {action:'动作名'}；也支持函数（仅同页可用） */
    Widget.prototype.onClick = function (v) { this._p.action = v; return this; };
    Widget.prototype.onAction = function (v) { this._p.action = v; return this; };

    Widget.prototype.build = function () {
      var out = { type: type };
      Object.keys(this._p).forEach(function (k) {
        if (this._p[k] !== undefined) out[k] = this._p[k];
      }, this);
      return out;
    };
    Widget.prototype.toJSON = function () { return this.build(); };
    Widget.prototype.toString = function () { return JSON.stringify(this.build()); };

    return Widget;
  }

  /* ---- 公开 API ---- */
  W.of = function (type) {
    if (!CTORS[type]) load();
    var C = CTORS[type];
    if (!C) throw new Error('未知组件类型：' + type + '（W.list() 查看全部）');
    return C;
  };
  W.create = function (type, first) {
    var C = W.of(type);
    return new C(first);
  };
  W.list = function () {
    load();
    return Object.keys(registry);
  };
  W.describe = function (type) {
    var m = manifest();
    if (m && m.describe) { try { return m.describe(type); } catch (e) { } }
    var def = registry[type] || (m && m.byType ? m.byType(type) : null);
    if (!def) return '';
    return type + '(' + (def.params || []).map(function (p) {
      return p.name + (p.required ? '*' : '');
    }).join(', ') + ')';
  };
  W.params = function (type) {
    var def = registry[type] || (manifest() && manifest().byType ? manifest().byType(type) : null);
    return def ? (def.params || []).slice() : [];
  };
  W.search = function (q) {
    var m = manifest();
    return (m && m.search) ? m.search(q) : [];
  };

  /* 布局便捷：一次构造多个 */
  W.row = function (items) { return W.create('row', items); };
  W.col = function (items) { return W.create('group', items); };
  W.actions = function (items) { return W.create('row', items).className('acts'); };

  /* 把构造器挂到 W 上：W.Button / C.Button 都能用（首字母大写） */
  function publicName(type) {
    return String(type).replace(/(^|[-_])(\w)/g, function (m, a, b) { return b.toUpperCase(); });
  }
  function expose() {
    load();
    Object.keys(registry).forEach(function (type) {
      var name = publicName(type);
      if (!W[name]) W[name] = CTORS[type];
    });
    return W;
  }

  window.W = W;
  window.Widgets = W;
  /* BlocksManifest 是普通 script 先加载的；若顺序不同，首次访问时再补一次 */
  expose();
  window.addEventListener('load', expose, { once: true });
})();
