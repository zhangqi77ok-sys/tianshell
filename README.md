# TianShell

TianShell 把 SSH 终端、SFTP 文件管理和服务器监控放在同一个工作台里。你可以在桌面窗口或浏览器中操作，也可以通过 MCP（模型上下文协议）让开发助手使用同一套主机与会话。

[下载 Windows 版](https://github.com/zhangqi77ok-sys/tianshell/releases/latest) · [从源码运行](#从源码运行) · [接入 MCP](docs/mcp.md) · [更新记录](CHANGELOG.md)

## 第一次连接

1. 从 [GitHub Releases](https://github.com/zhangqi77ok-sys/tianshell/releases) 下载 `TianShell-Setup-<版本号>.exe` 并安装。默认目录为 `%LOCALAPPDATA%\Programs\TianShell`。使用发布页的 ZIP 包时，解压后双击 `tianshell.exe`。
2. 打开工作台，点击左侧 **+ 主机**，填写地址、端口、用户名，选择密码或私钥认证并保存。只想在本机操作时，点击 **+ 本机终端**。
3. 双击主机建立连接。在当前标签中切换终端、文件和监控视图，或按 `Ctrl + \` 并排查看终端和 SFTP。

安装后可在工作台点击 **检查更新**。Windows 安装程序会读取已有安装路径。卸载时可选择是否保留用户配置。

## 常用操作

| 场景 | 操作 |
| --- | --- |
| 管理多台主机 | 用分组、标签或关键词查找主机。需要经过跳板机时，可配置多跳连接。 |
| 同时操作多个终端 | 开启广播并勾选目标标签。广播默认关闭，输入前先核对当前标签和其他选中的会话。 |
| 查找命令 | 打开 **运维动作 → 执行历史**，搜索后可复制或回填命令。常用命令可保存到快捷命令库。 |
| 管理远端文件 | 在 SFTP 视图中拖放上传、下载、修改权限或双击编辑文本。到传输中心查看进度、失败原因或取消传输。 |
| 查看负载 | 在监控视图查看 CPU、内存、磁盘与网络数据。 |
| 配置转发 | 点击左侧 **隧道**，管理本地转发、远程转发和 SOCKS5 动态代理。 |

### 快捷键

| 快捷键 | 用途 |
| --- | --- |
| `Ctrl + \` | 切换终端与 SFTP 并排视图 |
| `Ctrl + PageUp` / `Ctrl + PageDown` | 切换上一个或下一个终端标签 |
| `Ctrl + F` | 在终端内查找，或聚焦 SFTP 文件过滤框 |
| `↑` / `↓` | 在支持历史导航的 Shell 中切换命令 |
| `Backspace` / `Alt + ↑` | 在 SFTP 中返回上一级目录 |
| `F5` / `Ctrl + R` | 在 SFTP 中刷新当前目录 |
| `Escape` | 关闭菜单、退出过滤或取消路径编辑 |

### 为什么按 ↑ 调出的命令和执行历史不同？

在 SSH 终端中，方向键交给远端 Shell 处理。**执行历史**则来自工作台记录。点击一条单行记录时，文字会插入当前光标处，回填前请先检查输入行是否为空。

如果上一条命令的输出没有以换行结束，提示符可能紧跟在输出末尾。此时按 ↑ 再移动光标，Shell 重画命令时可能覆盖上一行。TianShell 在识别到 Bash 的成对粘贴模式切换或 OSC 133 A 提示符标记后，会在需要时让提示符另起一行。此操作只影响本地显示。

未发出这些标记的 Shell 会保留原始回显。使用 `curl` 查看没有末尾换行的响应时，可以让它在响应后打印换行，例如 `curl -w '\n' "$URL"`。

## 接入 MCP

工作台启动时会同时提供 MCP 服务，默认地址为 `http://127.0.0.1:53921/mcp`。在左下角点击 **连接 MCP**，获取当前实例的地址与客户端配置。令牌仅供本机客户端使用，请勿写入仓库或日志。

- 支持 TianCode、Cursor、Claude Code 和 Codex。可在顶栏切换完整、只读或暂停模式。
- 可以通过 `workbench_overview` 查看工作台状态，用 `list_terminal_sessions` 查找会话，用 `read_terminal` 读取屏幕。
- 只支持标准输入输出的客户端可运行 `tianshell-mcp --attach` 连接现有实例。需要独立运行时使用 `cargo run --bin tianshell-mcp`。

客户端配置、项目绑定、权限和工具用法见 [MCP 接入文档](docs/mcp.md)。

## 从源码运行

准备 Rust stable 和 Cargo。仓库已包含构建好的 `ui/`，直接运行无需 Node.js。默认桌面窗口在 Windows 上使用 WebView2，在 Linux 上依赖 WebKitGTK。

```bash
git clone https://github.com/zhangqi77ok-sys/tianshell.git
cd tianshell
cargo run --bin tianshell
```

只用浏览器时运行 `cargo run --bin tianshell -- serve`。默认监听 `127.0.0.1:53921`。可追加 `--port 53922` 更换端口，或追加 `--no-open` 禁止自动打开浏览器。用 `cargo run --bin tianshell -- --help` 查看参数。

### 修改界面与测试

使用 Node.js 22 或更高版本。先在仓库根目录构建前端，再编译 Rust，确保可执行文件内嵌最新界面。

```bash
npm ci
npm test
npm run typecheck
npm run build
cargo test
cargo build --release --bin tianshell
```

前端测试覆盖终端回显、历史命令编辑、广播、SFTP 和更新逻辑。Rust 测试覆盖鉴权、主机库、本机终端和 MCP。工作台在仓库根目录运行时优先读取磁盘上的 `ui/`。

### Windows 打包

在仓库根目录的 PowerShell 中根据需要选择一种方式。安装包需要 NSIS，版本号来自 `Cargo.toml`。

| 产物 | 命令 |
| --- | --- |
| `target\TianShell-Setup-<版本号>.exe` | `powershell -ExecutionPolicy Bypass -File .\scripts\build-installer.ps1` |
| `dist\windows\TianShell-windows.zip` | `powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1` |

ZIP 解压后也可以运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1` 安装开始菜单快捷方式。

使用 w64devkit 时，先通过 `rustup target add x86_64-pc-windows-gnu` 安装 GNU 目标，再在用户目录的 `%USERPROFILE%\.cargo\config.toml` 中配置本机路径。该目标的发布产物位于 `target/x86_64-pc-windows-gnu/release/`。

```toml
[build]
target = "x86_64-pc-windows-gnu"

[target.x86_64-pc-windows-gnu]
linker = "C:\\path\\to\\w64devkit\\bin\\gcc.exe"
ar = "C:\\path\\to\\w64devkit\\bin\\ar.exe"
```

## 私钥与文件操作

- 支持 OpenSSH（含 ed25519）、PKCS#8、PEM RSA 和 EC 私钥。加密私钥需要同时填写口令。PuTTY `.ppk`、FIDO 硬件密钥、DSA 和仅含证书的文件无法直接使用。
- 凭据加密保存在本机。Windows 使用当前用户的 DPAPI 保护 `vault.key`，macOS 和 Linux 限制钥匙文件仅当前用户可读。
- 删除符号链接只移除链接本身。对链接执行权限修改会影响它指向的目标。
- 在线编辑器对截断的文本只提供预览。需要完整修改时，先下载完整文件。目录打包使用远端 `tar`，不支持打包文件系统根目录。
- SSH 标签的交互终端独占一条连接，SFTP 和监控共用另一条连接。关闭标签时会一起释放这两条连接。

## 目录结构

| 位置 | 内容 |
| --- | --- |
| [src/renderer](src/renderer) | 终端、文件管理、监控和工作台界面 |
| [src/shared](src/shared) | 前端使用的数据类型 |
| [ui](ui) | 前端构建产物 |
| [rust](rust) | SSH、SFTP、本地服务、MCP 和桌面窗口 |
| [scripts](scripts) | 前端构建和 Windows 打包脚本 |

## 许可

[MIT](LICENSE) · [作者 zq](https://github.com/zhangqi77ok-sys)
