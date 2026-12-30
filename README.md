# 随行助手

用安卓手机给自己的 Windows 电脑派活。电脑端通过本人已登录的 Codex CLI 处理问答、文档、邮件草稿和代码任务，手机负责交办、确认和查看结果。两端经 Tailscale 私网和 HTTPS 连接，不需要公网服务器。

当前版本：安卓 0.5.1，电脑中转 0.8.0。这是个人项目，与 OpenAI、Tailscale 无关。

## 目录

| 目录 | 内容 |
|---|---|
| `android/` | 安卓外壳与手机界面 |
| `bridge/` | 电脑中转：任务队列、授权、文档处理 |
| `console/` | 电脑控制台页面 |
| `private-net/` | 基于 tsnet 的私网入口（Go） |
| `tests/`、`evidence/` | 自动测试与脱敏的验收记录 |

## 构建与运行

仓库不含编译产物，文档中指向 `dist/` 的链接需要先自行构建。需要 Windows、Node 24 以上、已登录 ChatGPT 的 Codex CLI；构建还需要 JDK 21、Android SDK 和 Go。

```powershell
node build-android.mjs
```

首次构建会在 `.local/` 生成你自己的签名密钥，请自行备份，不要提交。私网组件的构建命令见[私网中转](docs/私网中转.md)。两者都完成后，双击 `启动随行助手.cmd`。

运行后端测试：

```powershell
node --test
```

## 文档

- [开发手册](开发手册.md)：各版本功能、修复记录和验收边界
- [首次使用教程](第一次使用.html)：下载后用浏览器打开
- [手机接口](contracts/phone.md)
- [第三方组件许可](private-net/THIRD-PARTY-NOTICES.txt)
