# -*- coding: utf-8 -*-
# 0.6.3/129 -> 0.6.4/130：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


# 1) 代码/清单
p = r'app\build.gradle'
s = rd(p).replace('versionCode 129', 'versionCode 130').replace("versionName '0.6.3'", "versionName '0.6.4'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="129"', 'android:versionCode="130"').replace('android:versionName="0.6.3"', 'android:versionName="0.6.4"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.3', versionCode: 129", "version: '0.6.4', versionCode: 130")
wr(p, s)

# 2) audit-info.ps1：保持 UTF-8 BOM
p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.3'", "$expectedVersion = '0.6.4'")
s = s.replace("$expectedCode = '129'", "$expectedCode = '130'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

# 3) README / docs/index.md
for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.3 / versionCode 129', '0.6.4 / versionCode 130')
    s = s.replace('SourceVerse-0.6.3', 'SourceVerse-0.6.4')
    s = s.replace('v0.6.3', 'v0.6.4')
    wr(p, s)

# 4) version.json 两份镜像
notes = ('0.6.4：修复调试面板「点源码行设不了断点、日志被误清空」。'
         '真因：断点点击绑在每行 .ln 的 click 上，但行高只有 16px、行号列只有 38px，真机手指微动会被滚动容器判成 scroll，'
         'tap 经常不产生 click；取消断点时先把 bs[line] 覆盖成 {on:false} 再读 id，CDP removeBreakpoint 永远拿不到句柄。'
         '修复：源码区改为整行大目标 pointerdown/up（位移>8px 或长按>700ms 视为滚动/长按，不设点；'
         '行号列/文本 pointer-events:none，事件目标恒为整行；click 兜底防老 WebView），'
         '行号列 min-width:44px、行高 22px、touch-action:manipulation；设/消断点即时红点 + 状态栏「断点 N 已设置/已取消」+ toast；'
         '断点立即写入 sv.devtools.breaks.<站点>，关面板重开仍在；取消时按保存的 breakpointId 真正 remove。'
         '清空日志只允许日志栏「清空」按钮，且新增二次确认；点源码行只 toggle 断点，绝不清日志。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.3"', '"versionName": "0.6.4"')
    s = s.replace('"versionCode": 129', '"versionCode": 130')
    s = s.replace('v0.6.3/SourceVerse-0.6.3-arm64.apk', 'v0.6.4/SourceVerse-0.6.4-arm64.apk')
    s = s.replace('SourceVerse-0.6.3-arm64.apk', 'SourceVerse-0.6.4-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

# 5) 两份发布记录：最前面插入 0.6.4 段（保留历史）
section = '''## SourceVerse 0.6.4 / 130

修复：调试面板里**点源码行设不了断点**，并且出现「点行号把日志清空」。

真因（file:line）：
  1) 断点事件绑在**每一行** `.ln` 的 click 上（0.6.3 devtools.js:580），但 `.ln` 行高只有 16px、
     行号列 `.g` 只有 38px；真机手指微动会被源码滚动容器判成 scroll，click 不产生 → 点行号/文本都「没反应」。
  2) 取消断点时 `bs[line] = {on:false}` 先把对象覆盖，再读 `bs[line].id` 必然 undefined，
     CDP `Debugger.removeBreakpoint` 永远不发 → 红点虽然没了，页面里的断点其实还在。
  3) 清空日志的唯一入口是日志栏「清空」按钮（`#dt-logclear` → `clearLog`）；0.6.3 没有确认，
     小目标/滑动手势误触就会静默清空。点源码行的代码路径本身不碰日志。

修复：
  1) 源码区改成**整行大目标**：`#dt-src` 容器级 `pointerdown/pointerup`，位移 > 8px 或按住 > 700ms
     视为滚动/长按，不设断点；`.g/.c { pointer-events:none }` 让 tap 目标恒为整行；
     另保留 click 兜底（老 WebView 无 PointerEvent），600ms 内已处理则跳过，避免双触发；
  2) 行号列 `min-width:44px`、`padding:0 9px 0 4px`、行高 22px、`touch-action:manipulation`；断点行加底色；
  3) 设/消断点**即时**反馈：红点 + 状态栏「断点 N 已设置/已取消」+ toast；断点立即写
     `sv.devtools.breaks.<站点>`；取消时用原本保存的 breakpointId 真正 `removeBreakpoint`；
  4) 清空日志加二次确认（只用日志栏「清空」按钮），并在 headless 断言「点行/点行内文本后日志行数不变」；
  5) 版本 0.6.4 / 130；8 处版本镜像同步；audit-info.ps1 保持 UTF-8 BOM。

离线验证（qa/tmp/bp-repro.mjs，加载真实 index.html + Native CDP 桩）：
  · phone(476px) 与 desktop(900px) 两套视口，18 项断言全 PASS：
    点行号→红点+「断点 5 已设置」；点行内文本→红点+「断点 6 已设置」；两次都不改变日志行数；
    再点取消→红点消失+「断点 5 已取消」+ 真发 removeBreakpoint；断点写入 localStorage；
    关面板重开→红点仍在、日志仍未被清；清空按钮先弹确认、确认后才清；click 兜底可设点；
    位移 30px 的滚动手势不设断点。
  · node --check devtools.js PASS；scripts/qa-all.ps1 PASS；check-docs.py / audit-encoding.py PASS
  · scripts/release.ps1 三包构建通过（不装机）

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.4.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.4/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.4 / 130' in s:
        continue
    marker = '## SourceVerse 0.6.3 / 129'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump done')
