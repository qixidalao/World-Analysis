# P16-003 CSS 选择器手册真机验收

- 日期：2026-12-04
- 设备：Redmi 24090RA29C / Android 16 / 375dp
- 版本：2.0.1 / 201
- 结论：**DONE（搜索/复制/插入示例在真机通过）**

## 1. 安装

```text
adb install SourceVerse-2.0.1-arm64.apk → Success
versionCode=201
versionName=2.0.1
```

## 2. 入口

```text
设置 → 外观 → 自定义 CSS
按钮：选择器手册 / 保存并应用 CSS
```

截图：

```text
css201.png
```

## 3. 手册

手册内容：

```text
全局布局 / 主页 / 主题 / 浏览 / 播放器 / 设置
搜索 home → 只显示主页相关
复制 #home-welcome → Toast“已复制”
示例“全局强调色”插入 → 自定义 CSS 文本框出现 :root {...}
```

截图：

```text
manual.png
manual-search2.png
manual-copy.png
manual-insert2.png
```

## 4. 稳定 ID

```text
#home-welcome
#home-tiles
#home-sites
#home-sites-list
#home-cont
#home-notice
#home-foot
#home-custom-block
```

## 5. 验证

```text
REGRESSION PASS: 15 checks
JS SYNTAX AUDIT PASSED: 62 files
AUDIT PASSED: 源界 / 2.0.1 / 201
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 可发现性 | 10/10 |
| 页面完成度 | 14/15 |
| 真机验证 | 10/10 |
| 文档一致性 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **54/55 = 9.8/10** |

## 7. 结论

```text
P16-003 DONE
自定义 CSS 不再需要猜选择器
```
