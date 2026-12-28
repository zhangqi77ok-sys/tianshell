<div align="center">

<img src="rust/assets/icon_128.png" width="76" alt="">

# TianShell

**SSH 终端、SFTP 和服务器监控，与你的 AI 助手共用一个工作台**

你在终端看到报错，Codex、Claude Code 或 Cursor 就能从当前会话开始排查，省去复制日志和重复登录。

[**下载 Windows 版**](https://github.com/zhangqi77ok-sys/tianshell/releases/latest) · [快速上手](#快速上手) · [接入 AI](#接入-ai) · [从源码运行](#从源码运行) · [MIT 许可](LICENSE)

</div>

![TianShell 工作台，左侧按环境分组并标记 AI 只读主机，中间查看 Git 变更，右侧浏览 SFTP 文件](docs/workbench.png)

*在隔离环境中实拍。左侧管理多台主机，中间查看提交记录，右侧通过 SFTP 浏览同一个仓库。*

## 快速上手

1. **安装。** 在 [最新发布页](https://github.com/zhangqi77ok-sys/tianshell/releases/latest) 下载 `TianShell-Setup-<版本号>.exe`。想用便携版，下载 [Windows ZIP](https://github.com/zhangqi77ok-sys/tianshell/releases/latest/download/TianShell-windows.zip)，解压后运行 `tianshell.exe`。
2. **连接。** 点击左侧 **+ 主机**，填写地址、端口和用户名，选择密码或私钥认证。保存后双击主机。也可以先点 **+ 本机终端** 试用。
3. **分屏。** 按 `Ctrl + \` 打开右侧文件面板。找到项目目录后点 **同步至终端**，就能在这个目录里执行命令。

无需配置 AI 即可使用终端、文件管理和监控。已安装的用户可在工作台中点击 **检查更新**。覆盖安装会关闭现有会话，请先保存工作并结束传输。

## 接入 AI

假设你刚发布了一个服务，终端里开始出现 502。保留这个标签页，给 AI 助手一条具体的任务：

> 查看「Web 网关」当前终端的报错，再到 `/var/log/nginx/error.log` 搜索同一时间的 upstream 错误。列出时间、上游地址和原始报错。只读取信息，不改配置、不重启服务。

TianShell 通过 MCP（模型上下文协议）让助手读取终端、搜索远端日志和查看主机指标。你可以先把权限设为**只读**，等看完证据再决定是否允许执行命令。

1. 启动 TianShell，点击左下角 **连接 MCP**。
2. 按界面提示配置 Codex、Claude Code、Cursor 或 TianCode。默认服务地址为 `http://127.0.0.1:53921/mcp`，实际端口和认证配置以当前窗口为准。
3. 在助手中输入「用 TianShell 查看当前工作台，只列出已打开的终端和权限模式」。将示例中的主机别名和日志路径换成你的实际值，再开始排查。

只支持标准输入输出的客户端可用 `tianshell-mcp --attach` 连接正在运行的工作台。令牌只供本机客户端使用，请勿提交到仓库或粘贴到对话中。详见 [MCP 客户端配置与工具说明](docs/mcp.md)。

### AI 能操作哪些主机？

| 想要的范围 | 在哪里设置 |
| --- | --- |
| 允许助手执行命令、编辑文件 | 顶栏选择 **完整**，仍受主机标签和高危命令拦截规则约束 |
| 可以看终端、查文件、读指标，禁止执行命令 | 顶栏选择 **只读**，或为单台主机添加 `ai:readonly` 标签 |
| 禁止 AI 操作某台主机 | 给它添加 `ai:deny` 标签 |
| 临时停止新的操作请求 | 顶栏选择 **暂停**，仍可查询工作台概况等基础信息 |

### sudo 提权和密码读取

**执行 sudo 命令通常不需要把密码交给模型。** 在新增或编辑主机时，可以分别设置自动提权和明文读取。

| 选项 | 默认状态 | 作用 |
| --- | --- | --- |
| 允许 AI 自动使用凭据提权 | 开启 | `sudo_run` 在独立 SSH 通道执行非交互命令，不向当前终端输入密码，也不会给当前标签页续期 `sudo -v` |
| 允许 AI 读取明文登录密码和 sudo 密码 | 关闭 | 桌面端逐台授权后，具备完整权限的 MCP 客户端可通过 `read_host_credentials` 获取密码。该工具不返回私钥或私钥口令 |

> [!WARNING]
> 开启明文读取后，所有连接到这份工作台且有相应权限的 AI 客户端都可能获得密码。密码可能留在模型上下文或对话记录中。撤销授权只能阻止后续读取。

<details>
<summary><strong>查看主机设置截图和 sudo 填写示例</strong></summary>

<p align="center"><img src="docs/host-settings.png" width="440" alt="编辑主机表单，sudo 账号和密码可选，自动提权已开启，明文读取未勾选"></p>

- **密码登录，sudo 用同一密码**。新增时两个字段都留空。
- **私钥登录，sudo 需要密码**。填写 sudo 密码。私钥口令只用于解锁私钥。
- **先切换到管理员账号**。填写 sudo 账号和密码。账号与登录用户不同时，TianShell 先用 `su` 切换身份，再使用同一份凭据执行 `sudo`。服务器必须允许这两步操作。
- **改回默认密码**。编辑时留空会保留已有的独立密码。勾选 **清除已保存的 sudo 密码** 并保存，才会恢复复用登录密码。

验证权限时，可以让助手用 `sudo_run` 执行 `id -u`，命令参数不带 `sudo` 前缀。返回 `0` 表示这次命令以 root 身份运行。两个工具都需要连接正在运行的工作台，且受完整权限和主机标签限制。

</details>

## 常用操作

| 场景 | 操作 |
| --- | --- |
| 同时看两台主机 | 用 **左右** 或 **上下** 分屏。需要同步输入时再开启 **广播**，先核对当前会话和勾选的目标 |
| 管理远端文件 | 拖放上传、下载、双击编辑文本。在 **传输** 中查看进度、取消任务或检查失败原因 |
| 定位资源瓶颈 | 在 **监控** 中查看 CPU、内存、磁盘和网络数据 |
| 复用一条命令 | 进入 **运维动作 → 执行历史** 搜索并回填，常用命令可存入快捷命令库 |
| 访问内网服务 | 在主机设置中指定跳板机，或通过 **隧道** 配置本地转发、远程转发和 SOCKS5 动态代理 |

<details>
<summary><strong>快捷键与历史命令</strong></summary>

| 快捷键 | 用途 |
| --- | --- |
| `Ctrl + \` | 切换终端与 SFTP 并排视图 |
| `Ctrl + PageUp` / `Ctrl + PageDown` | 切换终端标签 |
| `Ctrl + F` | 查找终端文本，或聚焦文件过滤框 |
| `↑` / `↓` | 在支持历史导航的 Shell 中切换命令 |
| `Backspace` / `Alt + ↑` | 在 SFTP 中返回上一级目录 |
| `F5` / `Ctrl + R` | 刷新 SFTP 目录 |
| `Esc` | 关闭菜单、退出过滤或取消路径编辑 |

SSH 终端的方向键由远端 Shell 处理，**执行历史**来自工作台。回填单行记录会把文字插入当前光标处，先检查输入行里是否已有内容。网络延迟较高时，长按左右键会等待上一次光标移动显示后再继续。

</details>

<details>
<summary><strong>私钥、凭据与文件操作限制</strong></summary>

- 支持 OpenSSH（含 ed25519）、PKCS#8、PEM RSA 和 EC 私钥。加密私钥需填写口令。PuTTY `.ppk`、FIDO 硬件密钥、DSA 和仅含证书的文件无法直接使用。
- 凭据加密保存在本机。Windows 使用当前用户的 DPAPI 保护 `vault.key`，macOS 和 Linux 通过文件权限限制访问。
- 删除符号链接只移除链接本身，修改权限会影响它指向的目标。在线编辑器只预览被截断的文本，完整修改前请先下载文件。
- 目录打包依赖远端 `tar`，不能打包文件系统根目录。

</details>

## 从源码运行

安装 Rust stable 和 Cargo。仓库已包含构建好的 [ui/](ui/)，直接启动无需 Node.js。Windows 桌面窗口依赖 WebView2，Linux 桌面窗口依赖 WebKitGTK。

```bash
git clone https://github.com/zhangqi77ok-sys/tianshell.git
cd tianshell
cargo run --bin tianshell
```

只用浏览器时运行 `cargo run --bin tianshell -- serve`。可追加 `--port 53922` 更换端口，或追加 `--no-open` 禁止自动打开浏览器。

<details>
<summary><strong>前端开发、测试与 Windows 打包</strong></summary>

界面源码位于 [src/renderer](src/renderer)，共享类型位于 [src/shared](src/shared)，SSH、SFTP、桌面窗口和 MCP 服务位于 [rust/src](rust/src)。

使用 Node.js 22 或更高版本。程序默认加载编译时内嵌的界面，修改前端后请先构建再编译 Rust。开发时可将 `TIANSHELL_UI` 显式指向本地构建产物目录。

```bash
npm ci
npm test
npm run typecheck
npm run build
cargo test --locked
cargo build --release --bin tianshell
```

在仓库根目录下用 PowerShell 运行以下脚本。生成安装包需要 NSIS，版本号来自 `Cargo.toml`。

| 产物 | 命令 |
| --- | --- |
| `target\TianShell-Setup-<版本号>.exe` | `powershell -ExecutionPolicy Bypass -File .\scripts\build-installer.ps1` |
| `dist\windows\TianShell-windows.zip` | `powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1` |

</details>

---

[发布记录](https://github.com/zhangqi77ok-sys/tianshell/releases) · [报告问题](https://github.com/zhangqi77ok-sys/tianshell/issues) · [作者 zq](https://github.com/zhangqi77ok-sys) · [MIT License](LICENSE)
