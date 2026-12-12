# -*- coding: utf-8 -*-
import io, os, re
root = r'C:\Users\one\apkdev\wt-060'

def rd(p):
    return io.open(os.path.join(root, p), encoding='utf-8').read()

def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)

# 代码/清单
p = r'app\build.gradle'
s = rd(p).replace('versionCode 128', 'versionCode 127').replace("versionName '0.6.0'", "versionName '0.6.1'")
wr(p, s)
p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="128"', 'android:versionCode="127"').replace('android:versionName="0.6.0"', 'android:versionName="0.6.1"')
wr(p, s)
p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.0', versionCode: 128", "version: '0.6.1', versionCode: 127")
wr(p, s)
p = r'scripts\audit-info.ps1'
s = rd(p).replace("$expectedVersion = '0.6.0'", "$expectedVersion = '0.6.1'").replace("$expectedCode = '128'", "$expectedCode = '127'")
wr(p, s)

# 下载页/README
for p in (r'README.md', r'docs\index.md'):
    s = rd(p).replace('0.6.0 / versionCode 128', '0.6.1 / versionCode 127')
    s = s.replace('SourceVerse-0.6.0', 'SourceVerse-0.6.1').replace('v0.6.0', 'v0.6.1')
    wr(p, s)

notes = ('0.6.1：内置站点调试器（DevTools）修复版。JS 站点 CDP 真断点；Python 站点 sys.settrace 修复：'
         'dispatch 失败/早退无条件复位 trace、异常写 events、断点按 basename 宽容匹配、'
         '新增 Native.pyDbgSelfTest()/DevTools.pySelfTest() 离线自测、pyDbgPoll 直接返回事件对象数组。'
         '统一面板支持行断点/继续/步过/步入/步出/变量/调用栈/帧内求值；默认关闭，开发者选项开启。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.0"', '"versionName": "0.6.1"')
    s = s.replace('"versionCode": 128', '"versionCode": 127')
    s = s.replace('v0.6.0/SourceVerse-0.6.1-arm64.apk', 'v0.6.1/SourceVerse-0.6.1-arm64.apk')
    s = s.replace('SourceVerse-0.6.0-arm64.apk', 'SourceVerse-0.6.1-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

# 发布记录：0.6.0→0.6.1 段落头/包名，并插修复说明
fix = ('0.6.1 修复（Python settrace）：\n'
       '  · dispatch finally 无条件 sys.settrace(None)/threading.settrace(None)，trace_active=false；\n'
       '  · dispatch/parse 失败写 events.jsonl：{"event":"error","type":"error","stage":"...","err":"<Class>: <msg>","tb_tail":"..."}；\n'
       '  · 断点文件按 co_filename basename 宽容匹配；paused.file 写实际 co_filename；\n'
       '  · 新增 Native.pyDbgSelfTest() / DevTools.pySelfTest()：8 行样例、第 4 行断点，返回 {ok,paused,steps}；\n'
       '  · pyDbgPoll 直接返回 JSON 对象数组（不再双重编码）。\n\n')
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    s = s.replace('## SourceVerse 0.6.0 / 128', '## SourceVerse 0.6.1 / 127')
    s = s.replace('delivery/SourceVerse-0.6.0/', 'delivery/SourceVerse-0.6.1/')
    s = s.replace('SourceVerse-0.6.0', 'SourceVerse-0.6.1')
    # 在 0.6.1 段首插入修复说明
    marker = '## SourceVerse 0.6.1 / 127\n\n'
    if marker in s and fix not in s:
        s = s.replace(marker, marker + fix, 1)
    wr(p, s)

print('bump done')
