# -*- coding: utf-8 -*-
# 0.6.5/131 -> 0.6.6/132：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


# 1) 代码/清单
p = r'app\build.gradle'
s = rd(p).replace('versionCode 131', 'versionCode 132').replace("versionName '0.6.5'", "versionName '0.6.6'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="131"', 'android:versionCode="132"').replace('android:versionName="0.6.5"', 'android:versionName="0.6.6"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.5', versionCode: 131", "version: '0.6.6', versionCode: 132")
wr(p, s)

# 2) audit-info.ps1：保持 UTF-8 BOM
p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.5'", "$expectedVersion = '0.6.6'")
s = s.replace("$expectedCode = '131'", "$expectedCode = '132'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

# 3) README / docs/index.md
for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.5 / versionCode 131', '0.6.6 / versionCode 132')
    s = s.replace('SourceVerse-0.6.5', 'SourceVerse-0.6.6')
    s = s.replace('v0.6.5', 'v0.6.6')
    wr(p, s)

# 4) version.json 两份镜像
notes = ('0.6.6：修复「点暂停后页面和面板一起卡死」。根因是面板与页面在同一 WebView，Debugger.pause/断点命中会挂起整个 JS 线程，'
         '而面板按钮也在这个线程里，只有外部 CDP 能 resume。0.6.6 改为捕获-即恢复：暂停/断点命中后立即抓函数、行号、调用栈、'
         '局部变量与快照时间戳，然后立刻 Debugger.resume；下一步/步入/步出=短暂 pause → 真实 Debugger.step* → 命中抓快照 → 立即 resume，'
         '两次点击之间页面保持可交互。原生新增 2s 看门狗（paused 后 2s 未恢复就强制 resume 并提示），JS resume 失败则 cdpClose 断开'
         '（V8 调试器断开自动恢复）；Python settrace 暂停循环加 30s 超时放行。顶部常驻「捕获模式：页面保持可交互」，变量/调用栈显示'
         '命中时刻快照。另重做脚本下拉：默认只列 sv-user-* 站点脚本并按站点分组、当前站点默认选中，「引擎脚本」开关才显示'
         '「引擎脚本（高级）」分组与友好名，未解析时显示「等待站点脚本…」；Python 站点显示 <站点>.py。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.5"', '"versionName": "0.6.6"')
    s = s.replace('"versionCode": 131', '"versionCode": 132')
    s = s.replace('v0.6.5/SourceVerse-0.6.5-arm64.apk', 'v0.6.6/SourceVerse-0.6.6-arm64.apk')
    s = s.replace('SourceVerse-0.6.5-arm64.apk', 'SourceVerse-0.6.6-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

# 5) 两份发布记录
section = '''## SourceVerse 0.6.6 / 132

修复：调试面板点「暂停」后**整页和面板一起卡死**（用户真机截图确认）。

根因（架构层）：
  · 面板和站点页面在**同一个 WebView**；`Debugger.pause` / 断点命中会让 V8 挂起整个 JS 线程，
    面板的按钮事件也排不到队列 —— 只有页面外的 CDP 客户端能解开。旧实现命中后 `renderPaused()` 等用户
    点继续/步过，等于把页面永久挂住。

修复（捕获-即恢复）：
  1) 点「暂停」= 捕获一次：命中后抓 函数名/行号/调用栈/局部变量 + **快照时间戳**，然后**立即 Debugger.resume**；
     状态栏「已捕获 · fn · 第 N 行（已自动继续） · 快照 HH:MM:SS.mmm」，页面保持可交互。
  2) 「下一步 / 步入 / 步出」= 短暂 pause 取得执行点 → 发真实 `Debugger.step*` → 下一条语句命中时抓快照
     → 立即 resume；两次点击之间页面是活的。用户断点命中同样抓快照后自动继续。
  3) 原生 2s 看门狗（JsBridge）：收到 paused 后 2s 内页面没有自己 resume/step，Java 强制发 `Debugger.resume`
     并注入 `__cdpForcedResume`，面板提示「已强制恢复」；JS 侧 resume 失败则 `cdpClose()` 断开 CDP
     （V8 在调试器断开时自动恢复），**绝不允许页面永久卡死**。
  4) 顶部常驻「捕获模式：页面保持可交互，命中断点后自动继续」；变量/调用栈 tab 顶部标注命中快照时间戳；
     不再用「已暂停」这种让人以为可以慢慢看变量的措辞。
  5) Python settrace：暂停循环（engine.py）补 30s 超时放行，UI 文案与 JS 侧一致（「Python 已捕获 … 快照」）；
     页面本来就不冻，仍可用命令步进。
  6) 脚本下拉重做：默认只列站点脚本 `sv-user-*.js`（按站点分组、当前站点默认选中）；引擎/库脚本默认隐藏，
     工具栏「引擎脚本」开关才显示「引擎脚本（高级）」分组（`core.js · 引擎` 等友好名）；未解析时显示
     「（等待站点脚本…）」；Python 站点显示 `<站点>.py · Python 站点`。

离线自证（qa/tmp/devtools-066.mjs，真实 index.html + Native CDP 桩）：
  · 暂停 → 捕获行号/变量/时间戳 + 已自动继续；随后 DOM 更新与 click 派发均成功（页面未卡死）
  · 连点 3 次「下一步」→ 捕获行号递增 3 次，每次点击之间页面可交互，paused=false（无长暂停）
  · resume 失败 → cdpClose 强制断开 + 状态「已强制恢复」+ toast，页面仍可交互
  · 下拉：默认 1 个 sv-user-* / 无引擎分组；开开关后 4 个引擎项（· 引擎）；未解析显示占位
  · 回归：bp-repro 18 项、devtools-065 11 项仍全 PASS；node --check、qa-all、check-docs、audit-encoding 全 PASS

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.6.md 复验（本轮不碰设备）。
同页面内仍无法「暂停后慢慢看/改变量」，那需要页面外控制端（0.7.x 路线）。

SHA-256（delivery/SourceVerse-0.6.6/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.6 / 132' in s:
        continue
    marker = '## SourceVerse 0.6.5 / 131'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump done')
