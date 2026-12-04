# GPT Local Bridge

**让 ChatGPT 网页端读取、搜索你授权的 Windows 文件，还能预览本地图片。** 本地工作台管理连接和权限。免费版无需激活码，默认只读。

[![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-14645b)](https://github.com/ForeverCG/gpt-local-bridge/releases/tag/v1.0.0)
[![Windows x64](https://img.shields.io/badge/Windows-x64-1264a3)](https://github.com/ForeverCG/gpt-local-bridge/releases/tag/v1.0.0)
[![MIT](https://img.shields.io/badge/license-MIT-486860)](LICENSE)

**[下载 Windows x64 ZIP](https://github.com/ForeverCG/gpt-local-bridge/releases/download/v1.0.0/gpt-local-bridge-1.0.0-win-x64-runtime.zip)** · [双版图文指南](免费版本地桥-新人图文接入说明.pdf) · [版本记录](CHANGELOG.md)

## 快速开始

1. 下载本仓库的 Windows ZIP，完整解压，双击 BridgeClient.exe。首次按提示补齐基础组件，回到工作台点「启动本地桥」。
2. 在工作台选临时或固定 HTTPS，点「应用接入方式」，再复制完整 MCP 地址。打开 [ChatGPT 插件页](https://chatgpt.com/plugins)，添加自定义 MCP 服务器，粘贴地址并选 OAuth。
3. 在工作台找到「Owner 授权密码」，点「复制」。在浏览器出现本桥授权页时贴入密码，由本人点「批准连接」。
4. 在网页新聊天里用 @ 选中刚接入的桥，发送下面这句。看到正文「本地桥云电脑测试通过」后，在工作台核对同一次成功调用。

> 请读取「首测.txt」，只返回正文。找不到就告诉我，不要创建文件。

网页没有新建入口时，请核对平台的账号和工作区权限。使用临时 HTTPS 地址时，重启后请核对网页保存的连接地址。

## 工作台与功能

```mermaid
flowchart LR
    ai["ChatGPT 网页"] <-->|HTTPS / MCP| bridge["本机桥服务"]
    desktop["Windows 工作台"] -->|管理权限与连接| bridge
    bridge --> work["授权工作区"]
```

| 功能 | 能做什么 |
| --- | --- |
| 文件与检索 | 读取、列目录和搜索授权文件。需要修改时再开启写入。 |
| 命令与后台任务 | 按需启用，可选 Python 和 Windows 桌面组件。 |
| ChatGPT 版 | 预览工作区里的 PNG/JPEG 图片。 |
| 本机管理 | 查看工具调用，按需收紧权限或紧急暂停。 |

## 下载与源码

日常使用下载 **[Windows 运行包](https://github.com/ForeverCG/gpt-local-bridge/releases/download/v1.0.0/gpt-local-bridge-1.0.0-win-x64-runtime.zip)**。包内有工作台、运行文件、安装脚本、首测样例和许可证。GitHub 自动生成的 Source code 归档供开发者使用。

[SHA-256 校验单](https://github.com/ForeverCG/gpt-local-bridge/releases/download/v1.0.0/SHA256SUMS-runtime.txt) · [数据流向](使用条件与数据流向.md) · [更新、回退与报障](维护与报障.md)

工作台需要 WebView2 Runtime。当前 EXE 未签名，Windows 可能提示未知发布者。下载后请核对来源和 SHA-256。

## 参与项目

- [报告问题或提建议](https://github.com/ForeverCG/gpt-local-bridge/issues/new/choose)
- [从源码构建和测试](CONTRIBUTING.md)
- [私下报告安全或隐私问题](SECURITY.md)

本项目采用 [MIT 许可](LICENSE)。第三方组件保留各自的许可与署名。
