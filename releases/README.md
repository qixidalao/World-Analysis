# 发布包

## 1.10.106 / 162

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.106-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.106/SourceVerse-1.10.106-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2792BB427B5BC3FFFFF6425436800312304177CE7880E48E1465C091233615BA` |
| [SourceVerse-1.10.106-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.106/SourceVerse-1.10.106-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C82E255DF0075AF6F4AF92D2F38E3849578A7BC2C363A9377835534E559AA3AC` |
| [SourceVerse-1.10.106-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.106/SourceVerse-1.10.106-lean.apk) | 无 Python 运行时，体积小 | `1177C86E793DACF9D2C4E20591F08BEDC73795F0614E5E303622F472483B79BE` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.106-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.106：下载记录空状态保留操作
