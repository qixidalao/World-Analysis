# 发布包

## 1.10.97 / 153

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.97-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.97/SourceVerse-1.10.97-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A5AAA8081FE4DF156D8B130B74186D72C4F918BB7FD82D61DC9FA23B88000B8F` |
| [SourceVerse-1.10.97-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.97/SourceVerse-1.10.97-x86_64.apk) | x86_64 模拟器/设备，含 Python | `85ACAA20B4FD31114107DCF4448A88659D8A9383926CC7E387CBA0FDF4B6B9DB` |
| [SourceVerse-1.10.97-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.97/SourceVerse-1.10.97-lean.apk) | 无 Python 运行时，体积小 | `36C8985929C5E7451FDF93C05DABBF8BD16E72B53B9A5BF00810DE4575D56E32` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.97-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.97：MCP `data_files` 写入接受 `content` 别名
