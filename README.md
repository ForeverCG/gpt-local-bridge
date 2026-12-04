# GPT Local Bridge

面向 **ChatGPT 网页端**的 Windows 本地 MCP 桥。它配有本机工作台，默认只读，免费使用无需激活码。

[下载 Windows x64 v1.0.0](https://github.com/ForeverCG/gpt-local-bridge/releases/tag/v1.0.0) · [快速开始 PDF](免费版本地桥-新人图文接入说明.pdf) · [反馈问题](https://github.com/ForeverCG/gpt-local-bridge/issues)

## 快速开始

1. 下载本仓库 Releases 的 GPT 版 ZIP，完整解压，打开 BridgeClient.exe。
2. 按提示补齐基础组件，启动本地桥。在工作台选 HTTPS 接入方式，复制完整 MCP 地址。
3. 在 ChatGPT「插件」中有新建入口时添加自定义 MCP 服务器，选 OAuth。 授权时，在本地工作台找到 Owner 授权密码，复制到本桥授权页，由本人点批准。
4. 回到新聊天，用 @ 选中刚创建的桥，请它读取默认工作区的 首测.txt。看到正文后，在工作台核对同一次成功调用。

接入入口由网页账号、地区及工作区权限决定。网页模式需要 HTTPS；使用临时地址时，重启后请核对连接地址。

## 能做什么

支持在授权工作区内读取、检索文本。文件写入、命令和后台任务可按需开启。可选 Windows 桌面组件。GPT 版支持预览工作区的 PNG/JPEG 图片。

[使用条件与数据流向](使用条件与数据流向.md) · [更新、回退和报障](维护与报障.md) · [安全反馈](SECURITY.md)

## 开发

本机服务需要 Node.js 22.13 或更新版本。运行 npm ci，再运行 npm test。

如需重建 Windows 工作台，请使用 Windows x64、Python 和 .NET Framework 的 C# 编译器。从[官方 WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3595.46)获取 1.0.3595.46。解包后，把 lib/net462 内的 Microsoft.Web.WebView2.Core.dll、Microsoft.Web.WebView2.WinForms.dll 和 runtimes/win-x64/native 内的 WebView2Loader.dll 复制到源码根目录，然后执行：

```powershell
python .\client\prepare-workbench.py .\Workbench.html .\src\console.html
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /t:winexe /platform:x64 /define:GPT_FREE /r:System.Web.Extensions.dll /r:System.Net.Http.dll /r:Microsoft.Web.WebView2.Core.dll /r:Microsoft.Web.WebView2.WinForms.dll /resource:Workbench.html,Workbench.html /out:BridgeClient.exe client\DesktopWorkbench.cs client\DesktopSetup.cs client\RouteCheck.cs
```

首次运行需要 WebView2 Runtime。Windows 下载包的客户端尚未签名，下载后可能遇到 SmartScreen 提示。请先核对下载来源和 Release 中的 SHA-256。

## 许可

[MIT](LICENSE)。第三方软件保留各自的许可与署名。
