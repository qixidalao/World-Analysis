# 发布包

## 1.10.107 / 163

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.107-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.107/SourceVerse-1.10.107-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1B6CE073AA5CB9BA24E5BE57781D34799244E41801F82607BBC4B563650DC4C6` |
| [SourceVerse-1.10.107-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.107/SourceVerse-1.10.107-x86_64.apk) | x86_64 模拟器/设备，含 Python | `3970B1790E7EC5581EB188B104641001CBD088E3B7D8F2D3D1D8EE0A8CAE541B` |
| [SourceVerse-1.10.107-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.107/SourceVerse-1.10.107-lean.apk) | 无 Python 运行时，体积小 | `370011C7BC8EC175071BC7B12F9D711FDA1F10FA9251155BBA2F633F2EA43024` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.107-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.107：下载记录支持 SAF JSON 导入
