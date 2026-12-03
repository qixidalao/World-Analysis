# 真机安装与云更新清单

> 本页是操作清单，不代表已经执行。当前所有自动化验证都在 MuMu Android 15 x86_64 上完成，ARM64 真机仍待安装。

## 1. ARM64 安装

```sh
adb install -r SourceVerse-1.10.110-arm64.apk
```

或手机直接打开 APK，允许“安装未知应用”。

包信息：

```text
package: com.rou.parser
versionName: 1.10.110
versionCode: 166
签名: CN=apkdev
```

## 2. 首次启动检查

```text
[ ] 启动后显示“源界 v1.10.110”
[ ] 设置 → 关于 显示 v1.10.110 / #166
[ ] 设置 → Python 显示 3.14.8 · arm64-v8a
[ ] 文件系统可进入 App 私有目录
[ ] 终端可执行 ls
```

## 3. 下载检查

```text
[ ] 本地 HLS 样例下载完成
[ ] 文件出现在 Download/SourceVerse
[ ] 下载记录显示“已完成”
[ ] 同标题再次下载生成 (1)
[ ] 下载中杀进程后可重新进入记录页
```

## 4. 播放器 / 小窗

```text
[ ] 播放器打开本地或网络 mp4
[ ] 全屏按钮切横屏
[ ] 小窗进入 PiP
[ ] PiP 播放/暂停/快退/快进
[ ] 关闭 PiP 后回到 App
```

## 5. MCP

```text
[ ] 设置 → 开发者选项 → MCP 开启
[ ] 本机 curl initialize 成功
[ ] tools/list 返回 28 个工具
[ ] 完全权限默认关闭
[ ] 开启完全权限后 data_files 可写
```

## 6. 云更新

当前 cloud 仍是旧版本：

```text
https://cloud.lenv.top/pub/jiexi/version.json
{"versionName":"1.10.85","versionCode":141,...}
```

要发布 1.10.110，需要把该文件改为：

```json
{
  "versionName": "1.10.110",
  "versionCode": 166,
  "url": "https://github.com/qixidalao/World-Analysis/releases/download/v1.10.110/SourceVerse-1.10.110-arm64.apk",
  "notes": "删除记录二次确认 / fMP4 哈希修复 / 加密 fMP4 断点续传"
}
```

没有云主机写权限，这一步未执行；App 会在 cloud 版本不高于当前版本时回退 GitHub Releases。

## 7. 仍未验证

```text
ARM64 真机安装
系统三键导航栏视觉内边距
PiP 系统菜单按钮（当前镜像无此按钮）
App 内检查更新的最终提示
云 version.json 写入
```
