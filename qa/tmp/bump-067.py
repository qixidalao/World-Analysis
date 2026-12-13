# -*- coding: utf-8 -*-
# 0.6.6/132 -> 0.6.7/133：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


p = r'app\build.gradle'
s = rd(p).replace('versionCode 132', 'versionCode 133').replace("versionName '0.6.6'", "versionName '0.6.7'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="132"', 'android:versionCode="133"').replace('android:versionName="0.6.6"', 'android:versionName="0.6.7"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.6', versionCode: 132", "version: '0.6.7', versionCode: 133")
wr(p, s)

# audit-info.ps1 保持 UTF-8 BOM
p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.6'", "$expectedVersion = '0.6.7'")
s = s.replace("$expectedCode = '132'", "$expectedCode = '133'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.6 / versionCode 132', '0.6.7 / versionCode 133')
    s = s.replace('SourceVerse-0.6.6', 'SourceVerse-0.6.7')
    s = s.replace('v0.6.6', 'v0.6.7')
    wr(p, s)

notes = ('0.6.7 方向调整：放弃断点调试，产品只保留通用日志/诊断浮窗。删除设置→开发者选项里的全部调试器项'
         '（含旧死开关「站点日志与控制台入口」「默认悬浮置顶」）、站点页「调试」FAB、CDP/settrace 断点/步进/调用栈/'
         '变量/求值 UI，以及 JS 侧 Native.cdp* 调用；release 启动不再启用 WebView 调试 socket。新增日志窗 API：'
         'ctx.log / SV.log / ctx.console / SV.console / SV.log.open|close|clear；参数 level/data/floating/height/filter/'
         'search/open/site；悬浮窗可拖动缩放、位置尺寸按站点记忆，抽屉高度 height；级别筛选、关键字搜索、复制到剪贴板、'
         '2000 条缓冲/UI 最多渲染 600 条。Python log(\'msg\',\'warn\') 通过标记行复用同一个 Log，print 仍为 py。'
         'SV.debugger/ctx.debugger 仅兼容为打开日志窗；0.6.6 的捕获模式代码随调试器一并移除。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.6"', '"versionName": "0.6.7"')
    s = s.replace('"versionCode": 132', '"versionCode": 133')
    s = s.replace('v0.6.6/SourceVerse-0.6.6-arm64.apk', 'v0.6.7/SourceVerse-0.6.7-arm64.apk')
    s = s.replace('SourceVerse-0.6.6-arm64.apk', 'SourceVerse-0.6.7-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

section = '''## SourceVerse 0.6.7 / 133

方向调整：**放弃断点调试**（页面内暂停必然冻结；页面外方案需独立进程/跨进程桥，成本高），
只保留**通用日志/诊断浮窗**。

删除（从产品里移除，不是隐藏）：
  · 设置 → 开发者选项里所有调试器项：内置调试器（DevTools）总开关、打开调试面板，以及已死的
    「站点日志与控制台入口」「默认悬浮置顶」；settings-about 的 WebView 调试入口也删除；
  · 站点页「调试」FAB、源码面板、断点红点、继续/暂停/步过/步入/步出、调用栈/变量/求值 tab；
  · JS 侧 Native.cdpSetEnabled / cdpOpen / cdpSend 调用；release 构建启动时不再启用
    WebView.setWebContentsDebuggingEnabled（仅 debuggable 测试包保留）；
  · 文档：DEBUGGER.md 删除，由 DEBUG-LOG.md 取代；DEVTOOLS/VIEW-API/SCRIPT_API/PYTHON_API 同步。

新增通用日志 API（JS / Python 语义一致）：
  · 视图脚本：ctx.log('msg', { level, data, floating, height, filter, search, open, site })；
    ctx.console(opts) / ctx.console('msg') 兼容别名；
  · 任意 JS 站点脚本：SV.log('msg') / SV.log('msg','warn') / SV.log('msg',{level:'err',data:{...}})；
    SV.log.open(opts) / SV.log.close() / SV.log.clear()；SV.console 同上；
  · Python：log('msg', 'warn')（engine.py 注入，经 \\x01SVLOG 标记回传）；print() 仍自动进日志窗（py）；
  · 非站点页/非当前站点：返回 false + toast，不弹窗；不再有 FAB、设置页入口、CDP 通道。

日志窗能力：
  · 级别筛选（全部/info/warn/err/py/ok/custom）、关键字搜索、按站点隔离；
  · 悬浮模式可拖动/右下角缩放，位置尺寸按站点记在 sv.logwin.<站点id>；抽屉模式 height 0..1；
  · 复制当前筛选结果到剪贴板（[HH:MM:SS] [level] msg）；清空需二次确认；
  · 关闭期间日志照常进缓冲；环形 2000 条，UI 最多渲染最近 600 条（筛选/搜索作用于全部）；
  · 旧 SV.debugger/ctx.debugger 兼容为打开日志窗，断点参数忽略。

离线自证（qa/tmp/logwin-067.mjs，真实 index.html）32 项 PASS：
  · 设置页无任何调试器项、站点页无 FAB、不暴露 window.DevTools；
  · SV.log/ctx.log 写入并打开；warn/err/custom/data 级别与结构化字段正确；
  · 级别筛选、关键字搜索、复制、关闭期间写入重开可见；
  · floating:true 悬浮可拖动、false 抽屉 40%、按站点记忆、另一站点回默认 45%；
  · Python \\x01SVLOG 标记写入同一 Log；清空后无残留。

说明：0.6.6 未单独发版；其「捕获-即恢复」代码已随 0.6.7 的调试器删除一并移除。

SHA-256（delivery/SourceVerse-0.6.7/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.7 / 133' in s:
        continue
    marker = '## SourceVerse 0.6.6 / 132'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    # 0.6.6 未发版：在旧段标题上加说明
    s = s.replace('## SourceVerse 0.6.6 / 132', '## SourceVerse 0.6.6 / 132（未单独发版，已并入 0.6.7；捕获调试已删除）', 1)
    wr(p, s)

print('bump 0.6.7 done')
