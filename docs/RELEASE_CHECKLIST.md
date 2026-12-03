# 构建与交付检查清单

> 目标：每次交付都能复现、能校验、能安装，不靠“应该可以”。

## 1. 版本一致性

```text
AndroidManifest.xml  versionName / versionCode
app/build.gradle     versionName / versionCode
assets/js/core.js    App.info fallback
README / docs/index / RELEASE / releases/README / MINDMAP
```

当前：

```text
1.10.131 / 187
```

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1
```

结构对账：

```bash
python scripts/audit-structure.py
```

必须：

```text
STRUCTURE PASS
```

必须：

```text
AUDIT PASSED
```

## 2. 构建前

```text
[ ] 源码已同步到构建目录
[ ] 没有把旧 assets 留在构建目录
[ ] JDK / Android SDK / Chaquopy 可用
[ ] 签名密钥和密码可用
[ ] 构建目录版本与仓库一致
```

## 3. 构建

```powershell
cd C:\Users\one\apkdev\projects\rou_apk
$env:APKDEV_KS_PASS = 'apkdev123'

powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 `
  -WithPython -PyAbi arm64-v8a -PyVersion 3.14 `
  -OutName SourceVerse-arm64.apk

powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 `
  -WithPython -PyAbi x86_64 -PyVersion 3.14 `
  -OutName SourceVerse-x86_64.apk

powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 `
  -OutName SourceVerse-lean.apk
```

每个包必须看到：

```text
Verified using v2 scheme: true
Verified using v3 scheme: true
OK -> ...apk
```

## 4. 哈希

```powershell
Get-FileHash SourceVerse-arm64.apk -Algorithm SHA256
Get-FileHash SourceVerse-x86_64.apk -Algorithm SHA256
Get-FileHash SourceVerse-lean.apk -Algorithm SHA256
```

交付目录的 `SHA256SUMS.txt` 必须与实际文件一致。

## 5. 安装验证

```powershell
adb install -r SourceVerse-arm64.apk
```

或模拟器：

```powershell
adb -s 127.0.0.1:16384 install -r SourceVerse-x86_64.apk
adb -s 127.0.0.1:16384 shell monkey -p com.rou.parser -c android.intent.category.LAUNCHER 1
```

必须确认：

```text
[ ] 安装成功
[ ] 启动不崩
[ ] 主页版本号正确
[ ] 底部四个 Tab 可切换
[ ] 文档中心可打开
[ ] 设置页可进入
```

如果出现：

```text
INSTALL_FAILED_VERSION_DOWNGRADE
```

说明手机上的 versionCode 更高；不要强行降级。换更高版本或说明需要卸载。

## 6. 功能冒烟

```text
[ ] 主页站点选择器
[ ] 浏览首页
[ ] 列表翻页
[ ] 详情
[ ] 文档下一章
[ ] 播放器打开
[ ] HLS 播放
[ ] 下载按钮（mp4 / m3u8）
[ ] 小窗进入/退出
[ ] 文件页
[ ] 终端 shell
[ ] Python 终端（含 Python 包）
[ ] 日志页
[ ] MCP initialize / tools/list / data_sites
```

## 7. MCP 冒烟

```bash
adb forward tcp:8765 tcp:8765
curl -s http://127.0.0.1:8765/health
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
```

确认：

```text
[ ] initialize 200
[ ] notifications/initialized 202 空 body
[ ] data_sites 返回 content 包装
[ ] data_status 不超时
```

## 8. 文档

```text
[ ] README 版本
[ ] docs/index 链接
[ ] QUICKSTART
[ ] GETTING_STARTED
[ ] USER_GUIDE
[ ] EXAMPLES
[ ] MCP_QUICKSTART
[ ] FAQ
[ ] 本地链接扫描 0 失败
[ ] UTF-8 无替换字符
```

## 9. 交付目录

```text
SourceVerse-1.10.131-arm64.apk
SourceVerse-1.10.131-x86_64.apk
SourceVerse-1.10.131-lean.apk
SHA256SUMS.txt
示例 parser 文件
```

不要交付：

```text
旧版本 APK
临时签名包
未通过 audit 的包
含测试 token 的文件
R18/私密资料
```

## 10. 提交

```bash
git status
git diff --check
git add <changed files>
git commit -m "type(scope): summary"
git push origin main
```

提交后：

```text
[ ] 工作树干净（或只剩已知无关文件）
[ ] 远端分支已更新
[ ] 交付说明含提交号与哈希
```

## 11. 已知边界

```text
HLS 只做 TS 合并伪下载，不转 MP4
DRM/SAMPLE-AES 不支持
扩展包不是强沙箱
完全权限只限 App 沙箱
小窗不再主动显示操作条
```


Release 资产对账：

```bash
GITHUB_TOKEN=... python scripts/verify-release.py v1.10.131 --dir <delivery-dir>
```

必须：

```text
RELEASE PASS
```

## 云版本文件

- 模板：`releases/version.json`
- Pages：同步写入 `docs/version.json`，提交后 GitHub Pages 自动发布
- 云端（可选）：把同一文件上传到 `https://cloud.lenv.top/pub/jiexi/version.json`
- App 顺序：GitHub Pages → 云端 → GitHub Releases

## 更新通道检查

```sh
python scripts/verify-update-channel.py
```

输出云端版本、GitHub 最新 release、arm64 资产 HTTP 状态；任一失败退出码 1。
