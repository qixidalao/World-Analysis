# 发布包

## 1.10.122 / 178

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.122-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.122/SourceVerse-1.10.122-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `08FF71616BC338CD94A8F7DD8C86877941B2A8DA8D9D7C9FA32EA08A8B28B158` |
| [SourceVerse-1.10.122-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.122/SourceVerse-1.10.122-x86_64.apk) | x86_64 模拟器/设备，含 Python | `8F6F31D3808FBFA8061706A558B7929794FA6D9A531950DC18F295A89B0D5776` |
| [SourceVerse-1.10.122-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.122/SourceVerse-1.10.122-lean.apk) | 无 Python 运行时，体积小 | `CF1E46607F34B3096FB334F377E5866D5C34625399427C927ED0D1AB2264A3AC` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.122-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.122：入口校验接受 parse(url, html) 与 parse: function 两种写法
