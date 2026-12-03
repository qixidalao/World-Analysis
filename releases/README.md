# 发布包

## 1.10.100 / 156

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.100-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.100/SourceVerse-1.10.100-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B01F120B3E31CE708A6C2806E76817178BD698D782E115F0D454BFD04D2731D7` |
| [SourceVerse-1.10.100-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.100/SourceVerse-1.10.100-x86_64.apk) | x86_64 模拟器/设备，含 Python | `30BC223891B397BB10A86080F984812F49B8284F3AEC8318EC1456A373AF3A41` |
| [SourceVerse-1.10.100-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.100/SourceVerse-1.10.100-lean.apk) | 无 Python 运行时，体积小 | `51BBED3FC80907084CC2AD953301610FF35C272AF2EBFE0D197F7FC7447F0969` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.100-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.100：PiP 动作执行后记录状态，±10 秒可精确验证
