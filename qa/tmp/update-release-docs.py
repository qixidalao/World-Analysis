# -*- coding: utf-8 -*-
import io, os, re
root = r'C:\Users\one\apkdev\wt-060'
H = {
    'arm64': 'CED12E4E76393BAEFD3B2100E3DA21FB7E2B4B820AFEB697165D05D41F610236',
    'x86_64': 'AACE6C5A3AEA9E54CA0EE00ED1AAA9E351D0E38088FD75C6165818EAB393E16C',
    'lean': '7BF9C10DE5E9BF147066C70C6DC228205F697FC6ACE9443799AE1DDEA5FB102D',
}
body = '''内置站点调试器（DevTools）：JS 站点 true 断点（CDP），Python 站点 sys.settrace 级断点。

```text
新增：
  1) js/devtools.js：App 内全屏调试面板（设置→开发者选项→内置调试器；站点页右下角「调试」）。
     源码+行号、点行号设/消断点、继续/步过/步入/步出/暂停、调用栈、作用域变量（对象展开一层）、
     暂停帧内求值、断点按站点持久化（localStorage）。
  2) JS 后端：Java CdpClient 用 LocalSocket 连本进程 webview_devtools_remote_<pid>，
     自实现最小 HTTP /json/list + RFC6455 WebSocket（掩码、64KB 分片、ping/pong）。
     事件用 CDP Runtime.evaluate 注入 window.__cdp（页面被断点暂停时实测仍可刷新 UI）。
     Engine.compile 给用户脚本追加 //# sourceURL=sv-user-<站点id>.js，Sources 可见、可按下断点。
  3) Python 后端：engine.py sys.settrace/threading.settrace；命中写 filesDir/dbg/events.jsonl，
     命令读 cmd.jsonl；支持断点/步过/步入/步出/f_locals/调用栈/帧内 eval；
     dispatch 结束 finally 清 trace，dbg_state().trace_active 可验。
  4) 默认关闭，只在「开发者选项」开启并有风险二次确认；关闭销毁 socket/WS 与 trace。
     release 包首次开启 WebView 调试后建议重启 App；debug 构建恒开。
  5) 文档：docs/DEVTOOLS.md（能力/操作/限制/与桌面 F12 差距）。
  6) 版本 0.6.0 / 128；8 处版本镜像同步；audit-info.ps1 保持 UTF-8 BOM。

离线验证：
  · node --check devtools.js / engine.js / settings-dev.js / settings-about.js
  · python -m py_compile engine.py
  · scripts/qa-all.ps1 全部 PASS
  · release.ps1 三包构建通过（javac 含 CdpClient + PyBridge）
  · Python settrace 离线单测：断点 6/9 → 暂停 5 次，步过/步入 _sv_render/步出回 parse/
    f_locals/调用栈/trace 关闭全部断言通过（qa/tmp/pytrace-test.py）

限制：JS 无 DOM/Network 面板、无 source map/条件断点；Python 多文件站点不追踪。
真机验收：由发布负责人按交接单复验（本轮开发环境不允许 adb）。
```

SHA-256（delivery/SourceVerse-0.6.0/）：

```text
{h1}  SourceVerse-0.6.0-arm64.apk
{h2}  SourceVerse-0.6.0-x86_64.apk
{h3}  SourceVerse-0.6.0-lean.apk
```
'''.format(h1=H['arm64'], h2=H['x86_64'], h3=H['lean'])

for rel in (r'docs\RELEASE.md', r'releases\README.md'):
    p = os.path.join(root, rel)
    s = io.open(p, encoding='utf-8').read()
    start = s.index('## SourceVerse 0.6.0 / 128')
    end = s.index('## SourceVerse 0.5.3 / 125', start)
    head = s[:start]
    tail = s[end:]
    s = head + '## SourceVerse 0.6.0 / 128\n\n' + body + '\n' + tail
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
    print('updated', rel)

p = r'C:\Users\one\apkdev\delivery\SourceVerse-0.6.0\README.md'
if os.path.exists(p):
    s = io.open(p, encoding='utf-8').read()
    if '## SourceVerse 0.6.0 / 128' in s:
        start = s.index('## SourceVerse 0.6.0 / 128')
        end = s.index('## SourceVerse 0.5.3 / 125', start) if '## SourceVerse 0.5.3 / 125' in s[start:] else len(s)
        s = s[:start] + '## SourceVerse 0.6.0 / 128\n\n' + body + '\n' + s[end:]
        io.open(p, 'w', encoding='utf-8', newline='').write(s)
        print('updated delivery README')
    else:
        print('delivery README header not found')
else:
    print('no delivery README')
