# -*- coding: utf-8 -*-
# 0.6.7/133 -> 0.6.8/135：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


p = r'app\build.gradle'
s = rd(p).replace('versionCode 133', 'versionCode 135').replace("versionName '0.6.7'", "versionName '0.6.8'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="133"', 'android:versionCode="135"').replace('android:versionName="0.6.7"', 'android:versionName="0.6.8"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.7', versionCode: 133", "version: '0.6.8', versionCode: 135")
wr(p, s)

p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.7'", "$expectedVersion = '0.6.8'")
s = s.replace("$expectedCode = '133'", "$expectedCode = '135'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.7 / versionCode 133', '0.6.8 / versionCode 135')
    s = s.replace('SourceVerse-0.6.7', 'SourceVerse-0.6.8')
    s = s.replace('v0.6.7', 'v0.6.8')
    wr(p, s)

notes = ('0.6.8：新增组件库下拉 UI.picker，替换全仓原生 select。UI.picker({title,value,options,anchor,onPick}) '
         '使用 UI.sheet + 主题 tokens 的应用内底部面板，支持 role=listbox/aria-selected、Esc/遮罩关闭、'
         '选中高亮、≥12 项自动搜索、Promise<value|null> 与 onPick 回调双返回。日志窗级别筛选、抓取诊断站点选择、'
         '声明式 select block、编辑器高级模式文件选择全部改走 picker；S.select 标记 deprecated（渲染层已是 picker）。'
         'qa-all 新增 lint-native-select：pages 与 js 根目录出现原生 select/createElement(select) 即 FAIL。'
         '文档 COMPONENT_LIBRARY（签名/参数/返回/可访问性/截图位）、API_INDEX 与开发者约定同步。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.7"', '"versionName": "0.6.8"')
    s = s.replace('"versionCode": 133', '"versionCode": 135')
    s = s.replace('v0.6.7/SourceVerse-0.6.7-arm64.apk', 'v0.6.8/SourceVerse-0.6.8-arm64.apk')
    s = s.replace('SourceVerse-0.6.7-arm64.apk', 'SourceVerse-0.6.8-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

section = '''## SourceVerse 0.6.8 / 135

修复：日志窗「级别」下拉是**系统原生 select 弹窗**（白底、圆点、与主题不符）。

新增组件：`UI.picker`（组件库，core.js）
  · 签名：`UI.picker({ title, value, options:[{value,label,hint?}], anchor, onPick, align, searchThreshold=12 })`
  · 应用内底部面板（`UI.sheet` + 主题 tokens），不再出现系统白底菜单；
  · `role="listbox"` / 选项 `role="option"` + `aria-selected`；Esc / 点击遮罩关闭；
  · 当前项高亮（accent 圆点/勾）；列表最高 52vh 可滚动；≥12 项自动搜索框（实时过滤 label/value/hint）；
  · 返回 `Promise<value|null>`，同时支持 `onPick(value, option)` 回调；取消 resolve null。

替换所有原生下拉：
  · `logwin.js` 级别筛选 → `UI.picker`（选中后仍实时过滤日志）；
  · `pages/fetchdiag.js` 站点选择 → 应用内按钮 + `UI.picker`；
  · 声明式 `{type:'select'}` block → 按钮 + 隐藏 input + `UI.picker`（保留 `.value`/`change` 语义）；
  · 编辑器高级模式文件选择 → 按钮 + `UI.picker`；
  · `S.select` 标记 deprecated：仍生成 select block，但渲染层已改为 picker，不再产生原生元素。

防回归：
  · 新增 `scripts/lint-native-select.js`：扫描 `js/pages/**` 与 `js/*.js`，出现 `<select` 或
    `createElement('select')` 即 FAIL 并打印文件:行号；已接入 `scripts/qa-all.ps1`。

文档：
  · `docs/COMPONENT_LIBRARY.md` 新增「UI.picker」完整章节与截图位；
  · 顶部新增开发者约定「新 UI 前先查组件库；能用库组件就不许写原生控件」；
  · `docs/API_INDEX.md` 挂 UI.picker 索引。

离线自证（qa/tmp/picker-068.mjs，真实 index.html）19 项 PASS：
  · picker 打开应用内 sheet / listbox / aria-selected / 勾选样式；
  · 点击选中 resolve + onPick；Esc 返回 null；遮罩返回 null；
  · 长列表搜索框、实时过滤、ArrowDown+Enter 选择；
  · 日志窗级别按钮走 picker 且过滤生效；fetchdiag 站点按钮走 picker 且选中更新；
  · 全 DOM 无原生 select；lint-native-select PASS。

SHA-256（delivery/SourceVerse-0.6.8/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.8 / 135' in s:
        continue
    marker = '## SourceVerse 0.6.7 / 133'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump 0.6.8 done')
