# 参与 GPT Local Bridge

## 本机检查

需要 Node.js 22.13 或更新版本。在仓库根目录运行 npm ci，再运行 npm test。测试在隔离目录运行。请勿提交本机状态、授权密码或日志原文。

## 重建工作台

如需重建 Windows 工作台，请使用 Windows x64、Python 和 .NET Framework 的 C# 编译器。从[官方 WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3595.46)获取 1.0.3595.46。解包后，把 lib/net462 内的 Microsoft.Web.WebView2.Core.dll、Microsoft.Web.WebView2.WinForms.dll 和 runtimes/win-x64/native 内的 WebView2Loader.dll 复制到源码根目录，然后执行：

```powershell
python .\client\prepare-workbench.py .\Workbench.html .\src\console.html
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /t:winexe /platform:x64 /win32icon:client\bridge.ico /define:GPT_FREE /r:System.Web.Extensions.dll /r:System.Net.Http.dll /r:Microsoft.Web.WebView2.Core.dll /r:Microsoft.Web.WebView2.WinForms.dll /resource:Workbench.html,Workbench.html /out:BridgeClient.exe client\DesktopWorkbench.cs client\DesktopSetup.cs client\RouteCheck.cs
```

## 提交改动

说明改动影响、复现方法和已运行的检查。涉及个人信息或授权时请走 [安全反馈](SECURITY.md)。
