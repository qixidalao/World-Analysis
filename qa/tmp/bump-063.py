# -*- coding: utf-8 -*-
# 0.6.2/128 -> 0.6.3/129：8 处版本镜像 + 两份发布记录
import io, os, re

root = r'C:\Users\one\apkdev\wt-060'


def rd(p):
    return io.open(os.path.join(root, p), 'r', encoding='utf-8', newline='').read()


def wr(p, s):
    io.open(os.path.join(root, p), 'w', encoding='utf-8', newline='').write(s)


# 1) 代码/清单
p = r'app\build.gradle'
s = rd(p).replace('versionCode 128', 'versionCode 129').replace("versionName '0.6.2'", "versionName '0.6.3'")
wr(p, s)

p = r'app\src\main\AndroidManifest.xml'
s = rd(p).replace('android:versionCode="128"', 'android:versionCode="129"').replace('android:versionName="0.6.2"', 'android:versionName="0.6.3"')
wr(p, s)

p = r'app\src\main\assets\js\core.js'
s = rd(p).replace("version: '0.6.2', versionCode: 128", "version: '0.6.3', versionCode: 129")
wr(p, s)

# 2) audit-info.ps1：必须保持 UTF-8 BOM
p = r'scripts\audit-info.ps1'
raw = io.open(os.path.join(root, p), 'rb').read()
assert raw.startswith(b'\xef\xbb\xbf'), 'audit-info.ps1 原本不是 UTF-8 BOM'
s = raw.decode('utf-8-sig')
s = s.replace("$expectedVersion = '0.6.2'", "$expectedVersion = '0.6.3'")
s = s.replace("$expectedCode = '128'", "$expectedCode = '129'")
io.open(os.path.join(root, p), 'wb').write(b'\xef\xbb\xbf' + s.encode('utf-8'))

# 3) README / docs/index.md
for p in (r'README.md', r'docs\index.md'):
    s = rd(p)
    s = s.replace('0.6.2 / versionCode 128', '0.6.3 / versionCode 129')
    s = s.replace('SourceVerse-0.6.2', 'SourceVerse-0.6.3')
    s = s.replace('v0.6.2', 'v0.6.3')
    wr(p, s)

# 4) version.json（两份镜像）
notes = ('0.6.3：修复 release 包开启「内置调试器」后站点页右下角不出现「调试」FAB。'
         '真因是 FAB 样式写成后代选择器 #dt .fab，而 FAB 是 #dt 的兄弟节点（append 到 body），'
         '一条规则都不匹配 → 元素停在 static 布局被 .screen/#tabbar 盖住，className 却仍是 "fab on"，'
         '所以 CDP 断言看起来通过。修复：样式改 #dt-fab（fixed/右下角/z-index），FAB 只在'
         '「开关已开启 + 当前是站点页」时显示，与 devtools socket 状态解耦；开关在 boot 后补同步；'
         '点 FAB 用 Native.cdpListTargets() 只读探活，未就绪时提示「调试通道未就绪，请重启 App」'
         '并给一键重启引导（复用现有 UI.dialog）；release 首次开启探活失败提示「已开启，重启 App 后生效」。'
         'debug 与 release 的 web assets 字节一致，行为一致。')
for p in (r'docs\version.json', r'releases\version.json'):
    s = rd(p)
    s = s.replace('"versionName": "0.6.2"', '"versionName": "0.6.3"')
    s = s.replace('"versionCode": 128', '"versionCode": 129')
    s = s.replace('v0.6.2/SourceVerse-0.6.2-arm64.apk', 'v0.6.3/SourceVerse-0.6.3-arm64.apk')
    s = s.replace('SourceVerse-0.6.2-arm64.apk', 'SourceVerse-0.6.3-arm64.apk')
    s = re.sub(r'"notes": ".*?",', '"notes": "' + notes.replace('"', '\\"') + '",', s, count=1, flags=re.S)
    wr(p, s)

# 5) 两份发布记录：在最前面插入 0.6.3 段（保留 0.6.2 历史）
section = '''## SourceVerse 0.6.3 / 129

修复：release 包开启「内置调试器」后，站点页右下角不出现「调试」FAB。

真因（静态读码 + headless 复现）：
  1) FAB 的 CSS 写成 `#dt .fab { position:fixed; display:none }` / `#dt .fab.on { display:flex }`，
     但 FAB 节点是 `#dt` 的**兄弟**（`document.body.appendChild(fab)`，devtools.js:216），
     选择器一条都匹配不上：元素只剩默认 `position:static`，被 `.screen`（root）与 #tabbar 盖住；
  2) 因为 `refreshFab()` 仍在 `className` 上加 `on`，CDP 断言 `className === "fab on"` 通过，
     所以 debug 上「看起来正常」，而 release 上肉眼看不到——差异在验证方式，不在构建：
     release 0.6.2 与 debug 包的 assets（index.html/devtools.js/debug-hooks.js）sha256 完全一致；
  3) 控制台开关键只影响 socket，不影响 `DT.enabled`；FAB 显示条件本身不依赖 socket。

修复：
  1) FAB 样式改为 `#dt-fab`（`position:fixed`、右下角、`z-index:99980`），`.on` 才 `display:flex`；
  2) FAB 显示只依赖「开关已开启 + 当前是站点页」，与 devtools socket / CDP 连接状态解耦；
     boot 后对原生偏好补同步（Native 桥晚到也不会一直 false，回到前台再同步一次）；
  3) 点 FAB 时用 `Native.cdpListTargets()` 只读探活；未就绪 → toast「调试通道未就绪，请重启 App」
     + 一键重启引导（复用现有 UI.dialog，不新增原生 API），面板仍可打开看日志（不发起连接）；
  4) release 首次开启后探活失败 → toast「已开启，重启 App 后生效」；debug 满足即用，行为一致；
  5) 非站点页、关闭态一律不显示 FAB。

离线验证：
  · node --check devtools.js / pages/settings-dev.js
  · headless Edge 加载真实 index.html 复现：修前 `pos=static`、rect(0,0)、elementFromPoint=.topbar；
    修后 `pos=fixed`、`display=flex`、rect≈(799,1389,63,38)、DevTools.fabVisible()=true；
    未就绪点击 → dialog 打开 + 面板可看日志 + status「调试通道未就绪…」；就绪点击 → 正常 connected
  · scripts/qa-all.ps1 PASS；check-docs.py / audit-encoding.py PASS
  · release.ps1 三包构建通过（不装机）

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.3.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.3/）：

```text
{{SHA256}}
```

'''
for p in (r'docs\RELEASE.md', r'releases\README.md'):
    s = rd(p)
    if '## SourceVerse 0.6.3 / 129' in s:
        continue
    marker = '## SourceVerse 0.6.2 / 128'
    assert marker in s, p
    s = s.replace(marker, section + marker, 1)
    wr(p, s)

print('bump done')
