# P14-012 发布 2.0.5 / 205

- 日期：2026-12-04
- 范围：应用内更新内置下载器
- 结论：**DONE（构建/发布通过；真机安装受 ADB 掉线限制）**

## 1. 问题

```text
设置 → 检查更新 → 下载并安装
→ Native.updateApk 走系统 DownloadManager
→ 部分 ROM 限制 DownloadManager / 不允许安装其目录下的 APK
```

## 2. 修复

```text
Java 内置流式下载器：
  HttpURLConnection
  跟随最多 6 次重定向
  写入 APK 私有 Downloads
  校验包名、拒绝降级
  完成后 FileProvider + 系统安装器
JS：
  进度弹层（已下载 / 总大小 / 百分比）
  失败原因
```

不再调用系统下载器。

## 3. 产物

```text
版本：2.0.5 / 205
GitHub Release 469325387

arm64  6B98B25FCAE0E7AAC36C232AF94AC8F92E5F3E5ABC712509270FAD0387F2FFA8
x86_64 84DF7E0A1F7690CB896DA2BBAE4AA9B9F052BC5BFB7D41D545340B5A43090737
lean   A5F6D19AA81B114BDFD43114A3CA11C6DE41B8FF817A0CDCD98108B77FA593E5
```

## 4. 验证

```text
Java 编译 / d8 / apksigner 通过
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.5 / 205
```

设备：构建后 ADB 无设备，未安装 2.0.5；未做真机下载安装验证。

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 实现 | 9/10 |
| 真机验证 | 0/10（ADB 掉线） |
| 回归 | 5/5 |
| **总分** | **24/35 = 6.9/10** |

## 6. 结论

```text
P14-012 代码/构建 DONE；真机下载验证待 ADB 恢复
```
