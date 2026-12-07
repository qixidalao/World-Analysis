# 验证矩阵

当前正式版：**1.10.131 / 187**。  
测试证据总表：[TEST_EVIDENCE.md](TEST_EVIDENCE.md)。

## 已通过（有实际测试）

| 能力 | 版本 | 证据 |
|---|---|---|
| HLS 下载写公共 Downloads | 1.10.123 | 1.133 |
| HLS AES / fMP4 / 断点续传 / 回退 | 1.10.x | 1.85–1.95，1.130 |
| 手动小窗 | 1.10.126 | 1.153 |
| 小窗系统关闭 X | 1.10.126 | 1.154 |
| 播放中按 Home 自动小窗（MP4） | 1.10.128 | 1.157 |
| 暂停后不进小窗 | 1.10.128 | 1.159 |
| 播放中按 Home 自动小窗（HLS） | 1.10.128 | 1.161 |
| 多文件文件树 / 入口 / 重命名 / 删除 | 1.10.120–1.125 | 1.120–1.137 |
| 切换文件不丢编辑 | 1.10.124 | 1.134 |
| 入口 parse 校验 | 1.10.123 | 1.128 |
| 文件栏 + 统一面板 | 1.10.125 | 1.137 |
| 单文件测试运行 | 1.10.128 | 1.168 |
| 多文件测试运行（含子目录 import） | 1.10.129 | 1.169 |
| 同行 import + export default | 1.10.129 | 1.170 |
| MCP 默认关闭 / 权限门禁 | 1.10.125 | 1.143–1.148 |
| MCP data_status / sites / controls / page | 1.10.125 | 1.145–1.146 |
| MCP ui_back / ui_click / ui_screenshot | 1.10.125 | 1.147 |
| MCP data_files 写读删（完全权限） | 1.10.125 | 1.149 |
| MCP data_files 路径边界（拒绝 ../、绝对路径、符号链接） | 1.10.131 | 1.182 |
| MCP data_script / data_terminal | 1.10.125 | 1.150 |
| MCP data_player 打开 HLS | 1.10.125 | 1.151 |
| GitHub Pages 更新通道 | 1.10.130 | 1.172–1.176 |
| GitHub Release 三包 + 哈希 | 1.10.130 | 1.173 |
| release 拒绝 intent 注入 | 1.10.125 | 1.143 |

## 部分通过

| 项 | 现状 |
|---|---|
| 三键导航 | 布局完整、系统返回正常；MuMu 桌面本身不画系统三键，无法在该镜像验证真机视觉 |
| 云更新 | cloud.lenv.top 仍停在 1.10.85；已用 GitHub Pages 补上可用通道 |
| HLS 小窗播放 | `real/test.m3u8` 正常；`test.m3u8` 在个别系统报 `fragParsingError` |

## 未验证

| 项 | 原因 |
|---|---|
| ARM64 真机安装/启动 | 没有 ARM64 设备；arm64 包在 MuMu x86 翻译环境可安装/启动、Python parse 执行、HLS 下载写公共 Downloads；真机仍未验证 |
| 三键导航真机视觉 | 同上 |
| 云主机 `version.json` 写入 | 无 SSH 凭据，22 端口超时 |

## 发布校验命令

```sh
python scripts/verify-release.py v1.10.131 --dir C:\Users\one\Downloads\SourceVerse-1.10.131-delivery
python scripts/verify-update-channel.py
python scripts/audit-structure.py
```
