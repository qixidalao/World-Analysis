# 发布包

## 1.10.128 / 184

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.128-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.128/SourceVerse-1.10.128-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9932BBD1E0F9F41E2402AD89497849C6F85D4E29EF8B57FE61A4253CA1A3EA74` |
| [SourceVerse-1.10.128-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.128/SourceVerse-1.10.128-x86_64.apk) | x86_64 模拟器/设备，含 Python | `8FD8DDE59A0315942F311776B08A4D6D19E74A7919E9C0A75B4817FBDA7E46C2` |
| [SourceVerse-1.10.128-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.128/SourceVerse-1.10.128-lean.apk) | 无 Python 运行时，体积小 | `26B476C055D2DAF1ACCCD216E8041BD5D5456F79C1C8E7CACCD3D1C4CCE879A4` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.128-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.128：播放时预置自动小窗；切后台先等系统进 PiP，900ms 未进再普通暂停
