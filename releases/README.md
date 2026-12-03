# 发布包

## 1.10.93 / 149

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.93-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.93/SourceVerse-1.10.93-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `D69ADFB3D15C0D9B4BE97069781360C27DE1BB53DFC678FADE5F1F0034F2EBC7` |
| [SourceVerse-1.10.93-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.93/SourceVerse-1.10.93-x86_64.apk) | x86_64 模拟器/设备，含 Python | `DEA5AEE398CD39B9841DA669EE98FAE08F83A802B9121386500951DB6CECA890` |
| [SourceVerse-1.10.93-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.93/SourceVerse-1.10.93-lean.apk) | 无 Python 运行时，体积小 | `B6D96C3F4F739877F4D3571E869512123BB409D966FC4CEA3B4F6BB2AAFB18ED` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.93-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
- 1.10.93：同一标题的 HLS 下载记录使用唯一 ID，不再互相覆盖
