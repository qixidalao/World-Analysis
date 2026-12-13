# -*- coding: utf-8 -*-
# 0.6.4/130 -> 0.6.5/131：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


# 1) 代码/清单
p = r'app\build.gradle'
s = rd(p).replace('versionCode 130', 'versionCode 131').replace("versionName '0.6.4'", "versionName '0.6.5'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="130"', 'android:versionCode="131"').replace('android:versionName="0.6.4"', 'android:versionName="0.6.5"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.4', versionCode: 130", "version: '0.6.5', versionCode: 131")
wr(p, s)

# 2) audit-info.ps1：保持 UTF-8 BOM
p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.4'", "$expectedVersion = '0.6.5'")
s = s.replace("$expectedCode = '130'", "$expectedCode = '131'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

# 3) README / docs/index.md
for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.4 / versionCode 130', '0.6.5 / versionCode 131')
    s = s.replace('SourceVerse-0.6.4', 'SourceVerse-0.6.5')
    s = s.replace('v0.6.4', 'v0.6.5')
    wr(p, s)

# 4) version.json 两份镜像
notes = ('0.6.5：调试面板新增「刷新」与「跳到行」，解决 release 真机无法稳定验证断点命中。'
         '刷新 = Engine.invalidate(当前站点) + 当前站点页强制重载（复用 App._browseReload()，即 load(true) 忽略缓存重新抓取），'
         '并在站点日志写一条 manual refetch；栈顶页面若有 reload 钩子优先用，最后兜底 App.refresh()。'
         '跳到行 = 工具栏「行号」输入 + 「跳转」（回车同效），源码滚到该行并高亮 .jump，状态栏提示「已跳到第 N 行」。'
         '面板暴露 DevTools.refetch() / DevTools.gotoLine(n)，state() 增 jumpLine。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.4"', '"versionName": "0.6.5"')
    s = s.replace('"versionCode": 130', '"versionCode": 131')
    s = s.replace('v0.6.4/SourceVerse-0.6.4-arm64.apk', 'v0.6.5/SourceVerse-0.6.5-arm64.apk')
    s = s.replace('SourceVerse-0.6.4-arm64.apk', 'SourceVerse-0.6.5-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

# 5) 两份发布记录
section = '''## SourceVerse 0.6.5 / 131

新增：调试面板「刷新」（强制重新解析当前站点）与「跳到行」。

背景（release 真机断点验证卡点）：
  · 断点落在注释行（第 11 行）永远不命中；想改到第 14 行又被像素换算误差点不中；
  · 切 tab（home→browse）走缓存，没有新的 GET，无法制造一次真正的重新解析。

改动：
  1) 工具栏「刷新」按钮（#dt-refetch）：`Engine.invalidate(站点)` 清掉已编译模块；
     优先当前页面 reload 钩子，其次复用站点页现有 `App._browseReload()`（= `load(true)`，
     忽略缓存重新抓取），最后兜底 `App.refresh()`；并在站点日志写一条 `manual refetch · <站点>`，
     状态栏「已触发重新解析」。真机可据此确认确实发生了一次新的 fetch/parse。
  2) 工具栏「行号」输入框 + 「跳转」（回车同效）：源码滚到该行并高亮（`.jump`），
     状态栏「已跳到第 N 行（点该行设/消断点）」，方便在大脚本里按行号精确下断点，不依赖像素换算。
  3) 面板 API：`DevTools.refetch()` / `DevTools.gotoLine(n)`；`DevTools.state()` 增 `jumpLine`。
  4) 文档 DEVTOOLS/DEBUGGER 同步；版本 0.6.5 / 131，8 处版本镜像 + 2 份发布记录，audit-info.ps1 保持 BOM。

离线自证（qa/tmp/devtools-065.mjs，真实 index.html + Native CDP 桩 + 真实 browse 渲染路径）：
  · 点「刷新」→ Engine.invalidate(站点) 被调用、Engine.run 新增 1 次、日志出现 manual refetch、状态「已触发重新解析」
  · 输入 24 + 跳转 → 第 24 行 `.jump` 高亮且在 #dt-src 视口内、state.jumpLine=24、状态「已跳到第 24 行」
  · 输入 40 + 回车 → 同样高亮/滚动
  · 其余回归：bp-repro 18 项断言仍全 PASS；node --check、qa-all、check-docs、audit-encoding 全 PASS

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.5.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.5/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.5 / 131' in s:
        continue
    marker = '## SourceVerse 0.6.4 / 130'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump done')
