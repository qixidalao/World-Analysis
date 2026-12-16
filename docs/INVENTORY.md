# 功能清单

## 核心

```text
应用库 / 沙箱运行时
编辑器 / 文件系统 / 终端 / 播放器
纯容器视图：render(ctx) 统一挂载（引擎不提供现成页面；无 render 显示最小空态）
页面导航与交互（多级页面/分类/筛选/标签面板/分页）由脚本 render 自己实现
运行时请求参数（UA / headers / proxy / timeout）
loopback 媒体代理
engine-v2 原生运行时（Node 18.20.4 / CPython 3.14，统一协议 + sv.* 宿主能力 + legacy 回退）
站点脚本热更新（site.update 双份：脚本 API / 站点配置；auto/prompt/off、条件请求、回滚；与 App 资源热更新无关）
```

## 边界

```text
仓库与 APK 不包含站点专用脚本
站点脚本只通过运行时导入
敏感站点内容不进入公开构建
```
