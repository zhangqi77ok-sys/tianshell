# TianShell 前后端全面审查与“百倍优化”路线

- 审查日期：2026-12-30
- 代码基线：`main` @ `60c383d`（`v0.0.3`），`git fetch --all --prune` / `git pull --ff-only` 已确认与 `origin/main` 一致
- 审查范围：`rust/src`（约 3 万行，含测试）、`src/renderer` + `src/shared` + `scripts`（约 1.3 万行），以及构建产物与关键运行路径
- 原则：先测量、再排序；只改真正决定吞吐与交互延迟的路径，不做“看起来很忙”的微优化

---

## 0. 结论摘要

**这个项目的 SSH/SFTP 基础能力已经做得比多数同类工具更扎实：**PTY、监控/SFTP 侧通道、传输连接池三路隔离，SFTP 大文件已有 4 路并行、滑动窗口、断点续传、原子提交，安全侧也有 Host/Origin/Token 校验、桌面授权隔离、下载一次性票、主机标签隔离与路径防穿越。

**真正阻碍性能的不是 SSH 网络，而是应用内部的主线程/单线程热路径。** 最突出的三个事实：

1. **终端屏幕跟踪器 `Screen::ingest` 实测只有 0.61–1.9 MB/s**。它对每个可见字符都把整行 `String` 拆成 `Vec<char>` 改完再拼回；同一份 1 MiB 彩色输出喂给线性行缓冲原型可达 52–122 MB/s（实测 **34–144 倍**）。这是当前最确定的百倍收益点。
2. **每条命令都会同步重写整个命令历史并 fsync 两次**。300 条历史、106 KB 文件时实测每条记录 **15–20 ms**，而它发生在 WebSocket 入站处理和终端回放线程上；回车、多行粘贴、命令完成都会被它卡住。
3. **每执行一条命令，后端文件监视器和前端 `refreshLive('disk')` 会把历史、设置、主机、快捷命令全部刷新一遍，并重置终端尺寸、触发 `term:resize`。** 这是前后端联动造成的持续刷新风暴，不是单个函数慢。

**“整体所有操作都提升 100 倍”不现实，但下面这些主导路径可以达到 30–150 倍，组合后用户感知是数量级提升：**

| 指标 | 当前实测/估算 | 目标 | 提升 |
| --- | --- | --- | --- |
| 终端跟踪吞吐（80 列彩色 / 480 列长行） | 1.8–1.9 / 0.66–0.70 MB/s | ≥ 100 MB/s | 约 34–144×（原型已实测 52–122 MB/s） |
| 命令历史记录阻塞 | 15–20 ms/条，且阻塞 WS 入站 | 入队 < 0.1 ms，后台批量落盘 | ~150× 延迟 |
| 10,000 项目录首屏 | 1.8 MB JSON、约 14 万 DOM 节点、约 10 万监听器 | 首页 < 50 KB、可见行 < 40 行、DOM < 2,000 | 节点数 ~70×，综合 > 20× |
| 并发传输时 UI 更新 | 每个进度事件全量重建全部卡片（可达 30–40 次/秒） | 每事件 O(1) 原地更新、rAF 合并 | DOM 操作 ~100× 下降 |
| 命令完成后的副作用 | 4–5 个 HTTP 请求 + 全量重建 + resize RPC | 0 个无关请求、0 次无关 resize | 消除 100% 无效工作 |
| 首屏 JS | 748 KB（gzip 148 KB） | 483 KB（minify）→ gzip 123 KB / brotli 103 KB + 缓存 | 传输 ~7× 下降，解析时间约 -35% |

> 说明：下文的“实测”均指在本机 Windows、rustc 1.100.0、release 构建上，对当前仓库代码或独立原型进行的微基准；具体方法见文末“复现与口径”。

---

## 1. 基线测量与工程健康度

### 1.1 测试与静态检查

| 检查 | 结果 |
| --- | --- |
| `npm test` | **53 / 53 通过**，约 14.4 s（其中 1 个 SFTP 流程测试本身耗时 9.7 s） |
| `npm run typecheck` | 通过，无输出 |
| `cargo test --locked` | lib 测试 **160 / 164 通过**；4 个 `hub::*` 本机 PTY 测试失败：`failed to create psuedo console: HRESULT -2147024890`。当前自动化会话没有可用的 ConPTY 伪控制台，属于**执行环境限制**，不是断言失败；因 cargo 在 lib 失败后停止，集成测试未继续执行 |
| `cargo clippy --locked --lib --bins --tests` | 退出码 0；lib 18 条 warning，全部目标合计约 50 条（含测试与重复统计），无 error |
| 前端产物 | `ui/renderer.js` 748,563 B；`renderer.css` 103,078 B；`index.html` 49,677 B |

工程上建议把 Clippy 告警清零并接入 CI；目前 `.github/workflows/ci.yml` 只跑测试、类型检查、构建一致性和打包，没有性能回归门槛。

### 1.2 微基准结果（release，单机单次，存在 ±20% 波动）

| 场景 | 当前代码 | 优化原型 | 倍率 |
| --- | --- | --- | --- |
| A. 80 列彩色 Shell 输出（约 128 B/行，8 KiB 分块，1 MiB） | 1.8–1.9 MB/s（541–575 ms） | 52–65 MB/s（15–19 ms） | **~30–36×** |
| B. 480 列长行输出（约 0.94 MiB） | 0.66–0.70 MB/s（1.43–1.53 s） | 94.5–94.8 MB/s（约 10 ms） | **~135–144×** |
| C. 进度条/回车刷新流（`\r` + `ESC[K`，1 MiB） | 1.61–1.74 MB/s（622–630 ms） | 77.6–122 MB/s（8–13 ms） | **~50–76×** |
| D. `LineAssembler::feed` 一次粘贴 8000 字符 | 2.6–3.4 ms | — | 次要 |
| E. `parse_metrics_sample` 1 KB 样本 × 1000 次 | 18.7–28.0 ms（约 20–28 µs/次） | — | 不是主瓶颈 |
| F. `CommandHistory::record` 连续 300 条（文件到 106 KB） | 前 20 条均值 19.6 ms；第 281–300 条均值 14.9 ms | 入队应为 µs 级 | **阻塞时间 > 100× 下降** |

原型不是生产补丁，只是把行存储换成 `VecDeque<Vec<char>>`、当前格 O(1) 原地改写、日志增量 `drain`，保留 ESC/CSI/CR/LF/退格/UTF-8 分片处理。它证明 `Screen` 的 30–144× 提升是数据结构问题，不是 Rust 或 libssh2 的极限。

---

## 2. 后端架构速览

每个交互式 SSH 标签当前有三类 SSH 连接：

- **PTY 会话**：独占线程，负责终端读写、resize、keepalive。
- **Side 会话**：`SideSsh` 单线程 actor，队列深度 64，负责该标签的目录浏览、文本编辑、chmod/rename/delete 以及后台监控采样；短请求 30 s 超时，传输用无超时入口。
- **传输池 `TransferPool`**：独立连接池，供大文件上传/下载/分片续传复用，最多 16 条空闲连接，TTL 90 s。

这个隔离方向是对的，但产生了两个结构性问题：

1. **单个 Side actor 是串行队列**：一次大文本读取/写入、一次慢 `readdir` 或一次卡住的探测，会把它后面的所有目录/编辑/监控请求排队；队列满 64 后直接报“SSH 后台队列已满”。（`shared_ssh.rs:35-99`、`hub.rs:865-886`）
2. **工作台只有一个全局终端回放线程**（`hub.rs:268-283`），所有标签的 `term:data` 都在这一个线程里做 JSON 解析、Base64 解码、`Screen::ingest`；一个标签 `cat` 大文件，会拖慢所有标签的屏幕状态更新与命令完成检测。

---

## 3. P0：决定“百倍”的四个瓶颈

### P0-1 终端屏幕跟踪器逐字符重建整行 String

**位置**

- `rust/src/screen.rs:382-400` `put_char()`：每来一个可见字符就执行
  - `let mut chars: Vec<char> = self.current().chars().collect();`
  - 修改第 `col` 个字符
  - `*self.current() = chars.into_iter().collect();`
- `rust/src/screen.rs:359-369` 退格同样 `chars().collect()` + `remove(col)` + 重新拼回。
- `rust/src/screen.rs:297-307` `erase_line` 同样 `chars().collect()`。
- 长行每个字符还会走到 `push_log_char`（`screen.rs:415-427`），日志超过 180 KB 时每次 `drain(..~90KB)` 会搬移剩余内容。

**影响链**

1. `Screen::ingest` 在 `apply_terminal_output` 中持有 `TabMind` 互斥锁执行（`hub.rs:1008-1017`）。1 个 8 KiB 分块在 80 列彩色场景要 ~4.5 ms，在 480 列场景要 ~12 ms；期间用户按键回显路径 `write_input` 也要拿同一把锁读屏幕尾部（`hub.rs:580-599`），输入会被输出阻塞。
2. 一个全局回放线程串行处理所有标签；慢跟踪器直接限制整个事件总线排水速度。
3. 事件总线满时 `send_when_room` 在 PTY 线程上最多自旋等待 400 ms（200 × 2 ms），之后仍然发送并丢弃最旧事件（`shared_ssh.rs:106-132`）；WebSocket 侧遇到 `Lagged` 直接 `continue`（`http_server.rs:500`），**终端字节被静默丢弃**。
4. 如果某个标签有 MCP `begin_command` 任务在跑，`apply_terminal_output` 的每个分块还会调用 `observe_job` → `mind.screen.since(log_mark)`（`hub.rs:943-952`、`screen.rs:124-133`）。`since()` 会克隆从标记到当前的全部日志（最长 180 KB）；输出越长，每 8 KiB 分块复制越多，形成第二层写放大。

**优化方案**

- 行缓冲改成每行 `Vec<char>`（或固定 512 槽的 `Box<[char; 512]>` + `len`），`put_char` 直接索引赋值，退格 `remove` 只在罕见路径付出 O(n)。
- 日志改成字节环形缓冲（`VecDeque<u8>` 或分块 ring），不再用 `String::drain` 搬移 90 KB；`written` 作为单调逻辑偏移，`since(mark)` 复制连续区间。
- 在 `ingest` 内加 ASCII 快路径：`0x20..=0x7E` 直接写入当前格和日志；只有高位字节走现有 UTF-8 增量状态机；CSI 参数解析用固定小数组而不是 `Vec`（`parse_params` 现在每个 CSI 都分配）。
- `observe_job` 改为增量扫描：为当前 job 维护“已扫描到的日志游标”，每来新分块只检查新增字节里是否出现结束标记前缀，而不是每次 `since()` 克隆整段历史。
- 中期选项：按会话分片到多个回放线程/actor（每会话一个顺序队列），避免一个吵闹标签拖垮其他标签；若保留单线程，则 P0-1 做完后单线程也能到 50–100 MB/s，不再是瓶颈。

**预期收益与验收**

- 实测原型在 A/B/C 三类输入上达到 52–122 MB/s；继续做字节快路径后，长行场景目标是 **≥ 100 MB/s**，混合彩色 80 列目标 ≥ 50 MB/s。
- 验收：单 8 KiB 分块 `ingest` p99 < 0.2 ms；`term-screen` 线程在 50 MB/s 输入下 CPU < 20%；输入锁等待 < 0.5 ms；新增 criterion 基准守住不退化。
- 风险：必须保留现有 `screen.rs` 测试（多字节 UTF-8 分片、`ESC ]` 标题、标记位于 512 列之外、负退出码、退格与 `\r`），再加属性测试覆盖随机分块与随机 ESC 序列。

---

### P0-2 输入热路径同步落盘命令历史（15–20 ms/条，阻塞 WebSocket 入站）

**位置**

- `rust/src/history.rs:78-106` `record()`：内存 push 后同步调用 `persist()`。
- `rust/src/history.rs:167-174` `persist()`：持 `entries` 锁期间调用 `Snapshot::persist`。
- `rust/src/snapshot.rs:83-95` `commit()`：序列化整个历史；获取跨进程文件锁；**读取整个旧文件做比较**；把旧内容写入 `.bak`（`write_private_atomic` 内 `sync_all`）；再把新内容写入主文件（再次 `sync_all` + 重命名）。
- `rust/src/util.rs:53-95` `write_private_atomic()`：`write_all` → `sync_all` → 重命名失败时最多重试 6 次并睡眠 20/40/…/100 ms。
- 调用点：
  - `hub.rs:600-617` 用户回车/多行粘贴时按行 `history.record(...)`；多行粘贴 100 行就是 100 次全量落盘。
  - `hub.rs:1021-1025` 命令完成时在**终端回放线程**里调用 `history.finish(...)`，再次同步落盘；期间它无法处理任何新的 `term:data`。
  - `hub.rs:654-668` MCP `begin_command` 同样同步落盘。
- `http_server.rs:505-516` WebSocket 入站循环对每个文本消息 `spawn_blocking(...).await`，**串行等待** `hub.dispatch` 返回后才读下一条消息。于是回车记录历史时，紧随其后的按键、Ctrl+C、resize 全部排在后面。

**实测**

300 条历史、文件 106 KB 时单条 `record` 15–20 ms（含两次 fsync 与备份），两次落盘（record + finish）每条命令约 30–40 ms；2000 条上限时文件约 700 KB，耗时会继续增长。100 行粘贴约 1.5–2 s 的入站冻结。

**优化方案**

- 将 `CommandHistory` 改为“内存索引 + 追加日志（JSONL / 小型 WAL）”：`record()` 只生成 id、更新内存、把事件丢进有界通道后立即返回；`finish()` 追加一个 `{id, exitCode, cwd, ok}` 事件。
- 单独一个写线程按 50–100 ms 或 128 KB 批量 `write_all` + 一次 `sync_all`，定期（例如每小时或启动后空闲时）压缩为当前 `command-history.json` 快照；退出时 flush。
- 如需保留“写完才算保存”的 MCP 审计语义，可只对 MCP 来源等待批量提交确认，用户键入路径始终异步；或把“等落盘完成”下沉为可选回调，不阻塞输入分发。
- `ws_loop` 去掉逐消息 `spawn_blocking` + `.await`：给每个连接建立有界输入队列，由一个专用阻塞线程处理 `dispatch`（或把 `term:input/resize` 在纯内存阶段直接处理，只把历史事件入队）。
- 广播侧：多行提交只广播一次 `catalog:changed`；历史量变化由写线程合并通知。

**预期收益与验收**

- `record`/`finish` 调用方 p99 < 0.1 ms；100 行粘贴入站处理 < 5 ms；终端回放线程永不执行 fsync。
- 崩溃丢失窗口最多一个批次（50–100 ms），比当前每条 15–20 ms 的同步卡顿更可用；若需零丢失，可保留逐条追加（单次顺序写而非全量重写 + 备份）并关闭 `sync_all` 或按批 fsync。
- 验收：命令回车后 10 ms 内，后续 10 个 WS 消息均被处理；10 次命令连续提交，`term:data` 回放延迟无尖峰。

---

### P0-3 终端事件管道：base64/JSON 往返 + 逐帧 WebSocket + 静默丢包

**位置**

- `rust/src/shared_ssh/shell.rs:103-127` 每次 `read` 最多 8 KiB，直接 `emit_data`。
- `rust/src/shared_ssh.rs:134-141` 每块 Base64 编码（体积 +33%），再拼成 `json!({"type":"term:data", ...})` 字符串。
- `rust/src/hub.rs:997-1027` 回放线程把同一份 JSON 重新 `serde_json::from_str`，再 Base64 解码，最后喂 `Screen`。
- `rust/src/http_server.rs:492-503` 每个广播字符串作为一条 WebSocket Text 帧发送；收到 `RecvError::Lagged(_)` 时直接 `continue`。
- `src/renderer/api-client.ts:298-330` 每条消息 `JSON.parse`。
- `src/renderer/renderer.ts:497-501` 每条 `term:data` 调 `decodeTerminalBytes`（Base64 解码）再 `tab.output`。
- `src/renderer/terminal-output.ts:78-120` 每个分块做 `TextDecoder('latin1')` 整块转字符串、`suffix +` 拼接、`matchAll(BOUNDARIES)` 正则扫描，并为每个命中边界 `await new Promise(resolve => term.write(bytes, resolve))`；所有分块排成 Promise 链。

**代价**

- 一份终端字节路径上至少有：PTY 读缓冲 → Base64 String → JSON String → 广播 `String` 克隆（每个订阅者）→ JSON 解析（分配整棵 `Value`）→ Base64 解码字节 → `Screen` 逐字节处理 → WebSocket 文本帧 → 浏览器 JSON 解析 → Base64 解码 → latin1 字符串/正则/ Promise → xterm 解析。Base64+JSON 让线上和内存体积比原始字节多约 1/3 到 1/2，且制造大量短命分配。
- 高吞吐时一帧 8 KiB 就触发一次前端 Promise 链和一次 `term.write`；`cat` 10 MB 就是约 1,280 条消息和 1,280 次完整前端调度。
- 慢客户端（主线程被 SFTP 全量重渲染卡住、断网恢复、调试暂停）会触发 `Lagged`，当前实现**静默丢掉终端字节**，后续屏幕内容错位，却没有重连或重同步提示。

**优化方案**

- 内部事件总线改为枚举：`HubEvent::Term { session: Arc<str>, bytes: Bytes }` 与 `Control(String)`。PTY 线程只读字节并发送 `Bytes`（引用计数切片，零拷贝）；回放线程直接拿同一份 `Bytes` 喂 `Screen`，不再解析自己刚序列化的 JSON/Base64。
- 对 WebSocket 客户端：控制事件继续用 Text JSON；终端数据改为**二进制帧**，帧头包含类型、会话短 id（例如按连接分配 u16）与长度，载荷为原始字节。前端 `new Uint8Array(ev.data)` 直接喂 xterm，去掉 Base64 编解码和 JSON 包装。
- 服务端按连接/会话合并输出：每 8–16 ms 或累计 256 KB 合并一次发送，代替每个 8 KiB 一条帧；帧内可拼接多个会话的块（`[streamId, len, payload]*`）。
- 前端按会话累积队列，用 `requestAnimationFrame` 或 8–16 ms 定时器批量 `term.write`；对不含 `0x07`/`0x1b` 的块直接 `term.write(data)`，跳过 `TextDecoder('latin1')` 和正则（`terminal-output.ts` 的边界逻辑只对包含 ESC/BEL 的块执行）。
- 背压与正确性：为每个 WebSocket 连接维护有界发送队列；如果客户端落后超过阈值（例如 2 s 或 8 MB），明确关闭连接并让前端重连/请求屏幕重同步（或至少在 UI 提示“终端输出已截断”），不要 `Lagged => continue`。`send_when_room` 的 400 ms 自旋等待改为基于条件变量/信号量的可中断等待，避免无意义 CPU 空转。
- `ws_loop` 入站不再逐消息 `spawn_blocking`（见 P0-2）。

**预期收益与验收**

- 本地 10 MB 突发输出：事件零丢失（服务端计数 + 前端字节计数一致），端到端可见延迟 p95 < 100 ms；`term-screen` 与 WS 之间不再有 Base64/JSON 二次往返。
- 线上传输字节减少约 25–33%（去掉 Base64），前端每 MB 的主线程调度次数下降 10–100×（取决于合并窗口）。
- 需要同步修改协议版本并保留兼容开关；为 `Lagged` 增加集成测试（慢客户端必须被明确断开/提示，而不是静默缺字节）。

---

### P0-4 每条命令触发“全局刷新风暴”与终端 resize

**触发链（后端）**

- `http_server.rs:1667-1697` `spawn_catalog_watch` 每 400 ms 扫描 `hosts.json`、`snippets.json`、`tunnels.json`、`settings.json`、`command-history.json`、`bindings.json` 的 mtime + 长度，只要变化就广播 `{"type":"catalog:changed","kind":"disk"}`。
- 命令历史被写：`hub.rs:600-617`（回车记录）、`hub.rs:1021-1025`（完成）都会改变 `command-history.json`，所以每条命令至少额外触发一次 `kind:'disk'`。同时它们还显式广播 `kind:'history'`。

**前端放大器（`src/renderer/renderer.ts:741-749`）**

```ts
async function refreshLive(kind: string): Promise<void> {
  if (kind === 'snippets' || kind === 'disk') void renderQuickOpsBar();   // GET /api/snippets + 重建
  if (kind === 'history' || kind === 'disk') await monCtrl.refreshHistory(); // GET /api/history + 重建 80 条
  if (kind === 'settings' || kind === 'disk') await applySettings();       // GET /api/settings + 应用所有终端
  if (kind === 'tunnels' || kind === 'disk') monCtrl.refreshTunnelsIfOpen();
  if (kind === 'hosts' || kind === 'disk' || kind === '') await treeCtrl.refresh(); // GET /api/hosts + 重建主机树
}
```

`applySettings()`（`renderer.ts:2282-2321`）还会：

- `sftpCtrl.setShowHidden(s.showHiddenFiles)` → 只要有活跃 SSH 会话就调用 `sftp.load(currentDir)`（`sftp-panel.ts:164-167`）；30 s 缓存过期时会真的发一次远端 `readdir`。
- 对每个标签重新设置 `term.options.fontSize/fontFamily`，即使值没变也触发 xterm 重新计算。
- 把每个标签的 `lastResize = null`，然后 `fitVisibleTabs()` → 必然发一条 `term:resize` WebSocket 消息（`renderer.ts:1012-1023`）。

**结果**：用户每敲一次回车/每条命令完成，前端会拉取历史、设置、主机、快捷命令（若传输隧道面板开着还拉隧道），重建历史列表与整个主机树，重置字体/字号并给终端发 resize。数据没变也照做，纯属无效工作，且发生在终端输出正忙的时候。

**优化方案**

- 后端：
  - 文件监视器按文件输出具体 kind（`history`/`settings`/`hosts`/`snippets`/`tunnels`/`bindings`），不要统一映射成 `disk`；把 `command-history.json` 排除在“全局配置”监视之外，或完全由进程内写事件驱动历史刷新。
  - 进程内写入已经显式广播，监视器只服务外部进程改动；对自身写入加 1–2 s 回声抑制窗口，或记录写入后的 stamp 跳过下一轮。没有 WebSocket 订阅者时直接不扫描（`events.receiver_count() == 0`）。
  - 长期可用 `notify` 之类文件事件通知替代 400 ms 轮询，减少空转唤醒（当前 6 个文件 × 2.5 次/秒 ≈ 15 次 stat 批次/秒）。
- 前端：
  - `refreshLive` 严格按 kind 刷新单一领域；`history` 只更新历史列表（且面板关闭时只标脏，不拉取/不建 DOM）；`settings` 只由用户保存触发或在值变化时应用。
  - `applySettings` 先比较新旧值，只有字体/字号/主题/隐藏文件等真的变化才触碰 xterm 与 `lastResize`；`setShowHidden` 值不变时直接返回。
  - `renderQuickOpsBar` 复用缓存，只在 `snippets` 事件时刷新；主机树只在 `hosts` 事件刷新。
- 验收：敲一次回车/完成一条命令后，除显式历史增量外 **0 次** `/api/hosts`、`/api/settings`、`/api/snippets`、`/api/tunnels` 请求；**0 次** `term:resize`；主机树 **0 次**重建；空闲状态近零唤醒。

---

## 4. P1：交互与大数据量场景的十倍级优化

### P1-1 SFTP 大目录：全量 JSON + 全量 DOM（10k 项 ≈ 14 万节点、10 万监听器）

**位置**

- `rust/src/http_server.rs:913-931` `sftp_list` 直接返回 `list_dir_resolved` 的全部条目；`rust/src/sftp.rs:130-173` 每项都构造完整 `path` 字符串（与 `name` 重复目录前缀），整体序列化为一个 JSON。
- MCP 侧已有 `filter_list_entries` 分页/过滤/排序（`sftp.rs:1981-2127`、`mcp.rs:704-725`），但 Web API 与前端没有使用。
- `src/renderer/sftp-panel.ts:532-623` 每个条目创建：`tr`、复选框 `td/input`、名称 `td/span`、3 个属性 `td`、操作 `td` + 4–5 个按钮。以文件行为例约 **14 个元素、10 个监听器/行**。
- 排序 `sftp-panel.ts:464-483` 使用 `localeCompare(..., {numeric:true})` 比较器，每次比较都可能分配/计算自然排序；`renderEntries` 清空 `tbody` 全量重建。

**量化估算**：每个条目 JSON 约 180 B（名称 + 完整路径 + 类型/大小/时间/权限），10,000 项约 **1.81 MB**；约 **13–14 万个 DOM 元素**、**9–10 万个事件监听器**。即使本机，解析、布局、样式计算和 GC 也会造成明显长任务，筛选/排序每次也都全量重建。

**优化方案**

- Web API 复用 `filter_list_entries`：新增 `offset/limit/sort/order/glob/kind` 查询参数，默认每页 200（上限 1000），响应带 `total/hasMore`；去掉每条的 `path` 字段（前端用 `currentDir + name` 派生），payload 可再省 35–45%。
- 前端虚拟滚动：固定行高，只渲染视口内约 30 行 + 少量 overscan；`tbody` 上用事件委托处理点击/复选框/右键（按 `data-entry-index` 查条目），避免每行 10 个闭包。
- 排序/筛选放到服务端，或者至少用 `sort()` 前缓存一次小写名称；输入过滤已有 100 ms 防抖（`sftp-panel.ts:1711-1718`），保留并配合虚拟列表。
- 大目录首屏先显示第一页，滚动/翻页按需取后续；目录缓存继续保留。
- 验收：10,000 项目录首屏 < 50 ms、DOM 节点 < 2,000、筛选按键响应 < 16 ms；单页响应 < 60 KB。

### P1-2 传输中心高频全量重建（每个进度事件重建全部卡片）

**位置**

- 后端 `PROGRESS_EMIT_INTERVAL = 100 ms`（`http_server.rs:60`），每个进行中的下载/上传各自每 100 ms 广播 `transfer:progress`；4 路并行下载时可达 40 条/秒，多任务并发更多。
- `src/renderer/sftp-panel.ts:419-452` `onTransferProgress`：上传时先遍历全部 `transfers` 找占位卡，然后 `transfers.set`、裁剪、调用 `renderTransfers()`。
- `sftp-panel.ts:1271-1345` `renderTransfers()`：计算汇总后用 `textContent=''` 清空底部状态列表并重建；**无论传输浮层是否打开**，都调用 `renderTransferPopoverList(all)`（1345 行）。
- `sftp-panel.ts:1348-1447` 为全部（最多 100 条）任务重新创建卡片、按钮、进度条、元信息，并逐个绑定事件。

**影响**：传输过程中每 100 ms（多任务时每 25–30 ms）就有一次“清空 + 重建数百个节点”的 DOM 风暴，且发生在终端输出、监控更新共用的大 JS 主线程上，造成进度条抖动、输入卡顿、GC 压力。

**优化方案**

- 维护 `Map<taskId, { root, fill, statusText, metaText, ... }>` 的卡片节点索引；进度事件只改当前任务的 `style.width`、文本和状态 class，O(1) 更新。
- 用 `requestAnimationFrame` 合并同一帧内的多次进度事件；只有增删任务或筛选/切换 tab 时才重排列表。
- 浮层关闭时只更新顶栏徽章/底部摘要（也不重建摘要列表的 DOM，保留固定几个节点更新文本）；打开时再用当前快照渲染一次。
- 按钮点击使用浮层容器上的事件委托（`data-task-id` + `data-action`），不再给每张卡片的每个按钮绑定闭包。
- 历史记录超过 100 条改为环形缓冲或虚拟列表；`onTransferProgress` 的上传占位合并改为 `Map<sessionId|remotePath, taskId>` 索引，去掉每次遍历。
- 验收：单个进度事件的 DOM 变更数从 O(任务数) 降到 O(1)；4 路并行传输时无 > 50 ms 长任务；传输浮层关闭时主线程几乎零额外工作量。

### P1-3 监控：每个 SSH 标签后台常驻探测 + 隐藏面板重建

**位置**

- `hub.rs:422-426`：每个 SSH 标签打开后无条件启动 `metrics_loop` 线程。
- `hub/metrics.rs:36-63`：按 `monitorIntervalMs`（默认 2500 ms，最低 1000 ms）循环采样；停止检测用 200 ms 步进休眠。
- `monitor.rs:7-16` `PROBE_COMMAND`：每拍通过 `exec_command` 新建一个 SSH exec 通道，执行 `hostname`、读多个 `/proc` 文件、`df -kP`、`ps ... | head` 等（`ssh.rs:481-526` 每次 `exec_bounded` 以 5 ms 休眠轮询读取）。
- `monitor.rs:110-152`、`295-336`、`354-408`：同一份 raw 文本被 `split_sections` 重复解析多次（`parse_metrics_sample` 一次、`cpu_jiffies` 两次、`net_totals_raw` 两次、`disk_io_totals_raw` 两次）。
- 前端 `renderer.ts:516-520`：`metrics:update` 只要属于当前 activeId 就调用 `showMetricsFor`，**不判断当前是否在监控视图**；`monitor-panel.ts:98-150` 每次清空重建磁盘列表（最多 4 行）和进程表头 + 最多 8 行进程的 DOM。

**影响**：10 个 SSH 标签、默认 2.5 s 间隔 → 全应用每秒约 4 次远端探测；若用户把间隔调到 1 s → 10 次/秒，每个探测在远端启动多条命令并创建新 SSH 通道。即使窗口最小化到托盘、监控页从没打开也照跑。同时探测和目录/文本编辑共享同一个 Side actor，慢探测会排在其他 SFTP 操作前面。前端在终端视图下也持续重建隐藏的监控 DOM。

**优化方案**

- 只有“监控视图可见 + 文档可见 + 该会话是当前标签”时才轮询；切到监控页先展示缓存的上次采样并立即触发一次刷新；隐藏后暂停线程等待（用 `Condvar` 或 `tokio::sync::Notify`，不要 200 ms 轮询 stop）。
- 降低默认频率或做自适应（正常 5 s，用户打开监控 1–2 s）；在 `metrics_loop` 支持外部唤醒/暂停，而不是每个标签常驻固定节奏。
- 一次 `exec` 将原始输出按区段解析成结构化值，再基于上一次解析后的计数器算 CPU/网络/磁盘速率（去掉 4 次重复 `split_sections`）；把 `PROBE_COMMAND` 合并为更少的子进程，或使用长驻采样 shell 输出固定分隔记录。
- 前端 `acceptLiveMetrics` 增加 `currentView === 'monitor'`；用固定行节点更新 `textContent`/`width`，不重建列表。
- 验收：N 个标签的空闲监控远端探测从 N/2.5 s 降到“仅当前监控标签 ≤ 1/2 s”；终端视图下 0 次监控 DOM 操作；探测采样延迟稳定。

### P1-4 主机树：每次输入/刷新全量重建 DOM 与事件监听

**位置**

- `src/renderer/host-tree.ts:182-350` `render()`：`tree.textContent = ''` 清空整个 `#host-tree`，重新过滤主机、构建分组树、递归创建全部 DOM 并绑定拖拽/右键/点击监听。
- `host-tree.ts:1557` `#filter` 的 `input` 直接 `this.render()`，无防抖。
- `host-tree.ts:164-170` `syncSelectionDom()` 每次选择变化都全树 `querySelectorAll` 并 toggle class。

**影响**：主机/分组多时，每次键入搜索字符、每次 `refreshLive('disk')` 的 `treeCtrl.refresh()` 都全量重建；每个主机行 7–10 个监听器，拖拽处理也重新挂。配合 P0-4，每条命令会多一次全树重建。

**优化方案**

- 搜索输入 120 ms 防抖；维护一次性小写搜索索引（别名/地址/标签）避免每键重复 `toLowerCase()`。
- 以 hostId/groupId 为 key 复用行节点，只更新文本与 class；分组折叠/选中只切换 class，不重建。
- 事件委托到 `#host-tree` 根节点，按 `closest('[data-host-id]')` 分派；拖拽状态与 DOM 解耦。
- 验收：1,000 台主机过滤按键 < 16 ms；选中变化 0 次 DOM 重建；树结构不变时 `refresh()` 不重建。

### P1-5 静态资源体积、压缩与缓存

**现状**

- `scripts/build.mjs:12-22` 的 esbuild 配置没有 `minify`，产物：`renderer.js` 748,563 B、`renderer.css` 103,078 B、`index.html` 49,677 B。
- `http_server.rs:447-453` 的 `/renderer.js`、`/renderer.css` 响应没有任何 `Cache-Control`/`ETag`/`Content-Encoding`；首页是 `no-store`。
- `http_server.rs:2506-2521` 每次静态请求都调用 `std::env::var("TIANSHELL_UI")`；设置该环境变量时每次请求同步读磁盘（开发模式）。

**实测压缩潜力**

| 产物 | 当前 | minify 后 | gzip | brotli |
| --- | --- | --- | --- | --- |
| `renderer.js` | 748.6 KB | 482.8 KB（-35%） | 122.8 KB | 103.1 KB |
| `renderer.css` | 103.1 KB | 83.7 KB | 16.1 KB | 13.9 KB |
| `index.html` | 49.7 KB | — | 11.7 KB | 9.6 KB |

**优化方案**

- `esbuild` 打开 `minify: true`（可选 `legalComments: 'none'`），保持无 sourcemap 发布。
- 构建时用 brotli/gzip 预压缩 `ui` 资源并 `include_bytes!` 内嵌；按 `Accept-Encoding` 返回 br/gzip，设置 `Vary: Accept-Encoding`；为带内容哈希的文件设置 `Cache-Control: public, max-age=31536000, immutable`，否则 `ETag` + `no-cache`（304）。首页保留 `no-store`（含令牌）。
- 启动时用 `OnceLock` 解析 `TIANSHELL_UI` 目录并缓存覆盖文件（开发模式热重载可保留 mtime 检查，但不要在 async handler 同步读盘）。
- 验收：首次加载 JS 传输 < 110 KB（br），解析/编译时间下降约 35%；二次启动命中 304 或缓存；`cargo test` 中 `embedded_assets_do_not_allocate_per_request` 保持通过。

---

## 5. P2：后端与前端细节清单

按“有收益但排在 P0/P1 之后”排序；多数改动小、风险低，可顺手做。

| # | 位置 | 问题 | 建议 |
| --- | --- | --- | --- |
| 1 | `hub.rs:943-968`、`screen.rs:124-133` | MCP 任务运行中，每个终端分块都 `screen.since(log_mark)` 克隆最长 180 KB 并 `parse_end_marker` 扫描；大输出下是 20× 以上写放大 | 为 job 维护增量扫描游标/状态机，只检查新增字节；与 P0-1 一起做 |
| 2 | `screen.rs:454-520` `LineAssembler::feed` | 每个字符调用 `self.buf.chars().count() < 8000`，粘贴时 O(n²)；实测 8000 字符 2.6–3.4 ms | 维护字符计数或直接按字节长度上限（UTF-8 上限 4 字节/字符） |
| 3 | `ssh.rs:481-526` `exec_bounded` | 非阻塞读取循环每次无数据休眠 5 ms，短命令尾延迟被放大；监控探测与 MCP 搜索/批量执行都走它 | 用 `poll`/事件等待或 1 ms 起始退避；监控改用持久通道后收益更大 |
| 4 | `monitor.rs:93-152` 等 | 同一份样本重复 `split_sections` 7 次；`parse_mem` 每行 `split(':').collect()` 分配 | 先解析成一次 `ParsedSample`，速率计算只读已解析结构体 |
| 5 | `http_server.rs:1667-1697` | 400 ms 轮询 6 个文件元数据，空闲也永久唤醒 | P0-4 的事件驱动/按需监视；退出时用 `stopping` 信号条件变量而非 sleep 轮询 |
| 6 | `hub/metrics.rs:55-62` | 用 200 ms 步进 `sleep` 等间隔变化/停止，配置变化最多延迟 200 ms 且持续唤醒 | `Condvar::wait_timeout` 或 `Notify`，配置更新时唤醒 |
| 7 | `sftp.rs:130-173`、`2093-2127` | 目录项重复存完整 `path`；`filter_list_entries` 名称排序每次比较 `to_ascii_lowercase()` 分配 | 前端派生 path；排序用 `sort_by_cached_key` 或预计算小写键 |
| 8 | `store.rs:77-90`、`374-410` 等 | `list_public`/`list_groups_sorted` 每次 `clone` 并按比较器 `to_lowercase()`；主机/分组查找大量线性扫描 | 管理操作频率低；维护排序缓存/索引即可，非优先 |
| 9 | `src/renderer/renderer.ts:1346-1441` | `renderTabs` 每次选择/状态变化清空重建所有 tab 节点并重新绑监听 | 按 `sessionId` keyed 更新；事件委托 |
| 10 | `src/renderer/monitor-panel.ts:159-242` | `refreshHistory` 每次（含面板关闭时的 history/disk 事件）都清空重建最多 80 张历史卡片 | 面板关闭只标脏；打开时渲染；与 P0-4 一起解决 |
| 11 | `src/renderer/update-dialog.ts:87-95` | 启动 2.5 s 后自动向 GitHub 发检查请求（每次启动） | 保留但加失败缓存/用户开关；离线环境可跳过，减少首启外部请求 |
| 12 | `rust/src/fonts.rs:12-28` | 每次打开设置都同步枚举注册表/字体，未缓存 | 首次结果缓存到设置生命周期；非阻塞加载 |
| 13 | `mcp.rs:564-586`、`hands.rs` 多处 | MCP 大结果（如 200 KB 命令输出）`scrub_tool` 先解析 `/content/0/text` 的 JSON，递归脱敏后再 pretty 序列化，等于对大输出做一次完整 parse+stringify；`sftp_read` 还多次 clone content | 在生成阶段直接脱敏；避免 pretty 重排；大结果分页/增量游标（已有 `poll_command` cursor，可推广到 sftp_read） |
| 14 | `hands.rs:1004-1040` | `batch_run` 每台主机执行后同步 `history.record`，N 台就是 N 次全量落盘（放大 P0-2） | 与 P0-2 异步批量持久化一并解决 |
| 15 | `styles.css:156`、`342`、`1218` 等 | `backdrop-filter: blur()` 用于固定顶栏和多个浮层；低端 GPU 上可能增加合成开销 | 只在浮层打开时启用；终端高频输出时避免大面积模糊；用 Performance 面板实测后决定 |
| 16 | `src/renderer/sftp-panel.ts:1080-1090` | 分片上传重试固定 `300 * (attempt + 1)` 退避且无抖动；大文件 4 路并发时失败重试同步节奏 | 指数退避 + 抖动，仅对可重试网络错误重试（当前所有错误都重试 3 次） |
| 17 | `rust/src/http_server.rs:2163-2215` | Windows 选择目录通过 `powershell.exe` 启动新进程（数百 ms），每次点击都冷启动 | 可接受；若追求响应可换成原生 COM/IFileDialog 或缓存脚本会话 |

> 表中建议不改变安全边界；涉及协议/存储格式的改动需带版本号与回滚方案。

---

## 6. 安全与健壮性审查

### 做得好的部分

- **本机访问边界严格**：`auth.rs` 校验 `Host` 必须是 `127.0.0.1/localhost/[::1]`（拒绝 `@`、前缀仿冒、DNS Rebinding），校验 `Origin`，Token 比对使用常量时间实现（`auth.rs:24-116`）。
- **桌面授权隔离**：开启/修改 `allowCredentialRead` 的保存请求必须携带仅桌面窗口持有的 `desktop_grant`（`http_server.rs:531-552`），共享 Token 的 MCP/外部客户端无法替换登录身份或打开明文读取。
- **下载与本地打开**：下载使用一次性 `DownloadGrants` 票（不把长期 Token 放进下载 URL，`http_server.rs:1802-1908`）；`open_local_path` 只允许下载目录或本次下载白名单内的规范化路径，并禁止引号注入（`http_server.rs:2223-2308`）。
- **文件操作安全**：SFTP 写入采用同目录临时文件 + POSIX rename 原子替换；删除符号链接只 unlink 链接本身；递归深度/路径穿越/Windows 设备名校验齐全；私钥内容扫描覆盖读取、写入、上传与 MCP 输出。
- **MCP 权限**：全局 `paused/readonly`、主机 `ai:deny`/`ai:readonly`、跳板机继承 deny、执行前重新加载 hosts/settings、`batch_run` 逐主机复核（`mcp.rs:919-974`、`hands.rs:1004-1018`）都已实现，且测试覆盖较充分。
- **凭据存储**：AES-256-GCM 加密，Windows 用 DPAPI 保护主密钥；Unix 用 0600 权限。

### 风险与建议

1. **高危命令拦截不是安全边界**（`mcp.rs:1132-1160`）：只识别 fork 炸弹、`mkfs`、`dd of=/dev/`、`rm -r /` 等字面模式，引号、变量、脚本包装、base64 都能绕过。建议文档明确“启发式护栏”，并把真正保护放在：默认只读、逐次确认危险操作、可审计日志（记录谁在何时对哪台主机执行了什么）。
2. **默认 `mcpPolicy = "full"`**（`types.rs:209-222`）：用户一旦把 Token 配置给 AI 客户端，默认即可在未标 `ai:readonly/ai:deny` 的主机上执行命令和改文件。建议首次连接引导用户显式选择“只读/完整”，或默认只读，把“完整”作为明确授权动作。
3. **静态长期 Token + 内联脚本 CSP**：Token 永久保存在 `mcp.token` 并注入 `index.html` 的内联脚本，CSP 需要 `script-src 'unsafe-inline'`（`index.html:5-8`）。建议加 Token 轮换/吊销入口；将注入改为 CSP nonce 或外置 bootstrap，逐步去掉 `unsafe-inline`。WebSocket URL 也携带 Token（`api-client.ts:303`），可改为短时 WS ticket。
4. **终端丢字节是正确性问题**：`ws_loop` 的 `Lagged(_) => continue` 会让终端在慢客户端场景静默缺失输出，且没有任何提示（详见 P0-3）。这是比性能更优先的健壮性修复项，应纳入同一轮改造。
5. **Windows 私钥临时文件**：`ssh.rs:285-295` 的 `authenticate_key` 将解密后的私钥写入 `%TEMP%\ts_<uuid>.key`，Drop 时写零并删除；进程崩溃/断电仍可能留下残片。可改用 CNG/DPAPI 内存密钥或 ACL 限制的私有目录，至少把临时文件放到 `data_dir` 并沿用 0600 权限。
6. **测试可靠性**：当前自动化环境下 4 个 hub PTY 测试因无 ConPTY 失败。建议为这些测试加环境探测（无法创建伪控制台时 `skip` 并给出原因），避免在 CI/无桌面会话上把机器限制误报为回归。
7. **`Lagged` 与输出截断测试**：现有测试 `slow_subscriber_still_receives_every_terminal_chunk` 只验证 8 槽/2 ms 消费的慢订阅者；需要新增“消费停顿 > 400 ms”测试，明确断言是断开/重同步而不是丢字节。

---

## 7. 推荐实施顺序与验收门槛

### 阶段 0：建立可量化基线（0.5–1 天）

- 加 `cargo bench`（criterion）或 `#[bench]` 风格的独立基准：`Screen` 三类负载（80 列彩色、480 列长行、`\r` 进度条）、`LineAssembler` 粘贴、`Screen::since` + 标记扫描。
- 前端加 Performance 标记与 Playwright/WebView2 脚本：终端 10 MB 输出、10,000 项目录、4 路并行传输、1,000 台主机过滤；采集 `PerformanceObserver` 长任务、DOM 节点数、请求数。
- 调整 hub PTY 测试在无控制台环境自动跳过；Clippy 告警清零并加入 CI。

### 阶段 1：P0（约 4–7 天，收益最大）

| 顺序 | 项 | 验收 |
| --- | --- | --- |
| 1 | P0-1 `Screen` 线性化 + 增量 marker 扫描 | 80 列彩色 / 480 列 / 进度条均 ≥ 原吞吐 30×（目标 ≥ 100 MB/s 长行）；现有 screen/hub 测试全过 |
| 2 | P0-2 历史异步批量持久化 + WS 入站去串行阻塞 | `record`/`finish` 入队 < 0.1 ms；100 行粘贴处理 < 5 ms；回放线程无 fsync |
| 3 | P0-4 消除刷新风暴 | 命令后无关 API 请求 = 0、term:resize = 0、主机树重建 = 0 |
| 4 | P0-3 二进制/合并 WebSocket 终端帧 + 慢客户端策略 | 10 MB 突发零丢字节、p95 可见延迟 < 100 ms；慢客户端明确断开/提示 |

### 阶段 2：P1（约 3–5 天）

- SFTP 分页 + 虚拟列表；传输中心增量 DOM；监控按需采样 + 增量渲染；主机树 keyed 更新；静态资源 minify/br/ETag。
- 验收：10,000 项目录首屏 < 50 ms、DOM < 2,000；4 路并发传输无长任务；监控空闲远端探测只在当前可见标签发生；首屏 JS 传输 < 110 KB。

### 阶段 3：P2 与安全加固（持续）

- P2 表中低风险项随迭代消化；完成 Token 轮换/nonce CSP、默认只读引导、审计日志、PTY 测试环境守卫。

### “100×”目标口径（建议写进验收）

1. **终端跟踪内核**：同机同负载，`Screen::ingest` 吞吐从 0.66–1.9 MB/s 提升到 **≥ 100 MB/s**（实测目标 50–150×）；`term-screen` 线程在 50 MB/s 下不成为瓶颈。
2. **交互热路径**：命令回车到后续按键被处理 < 1 ms（当前被 15–20 ms 落盘串行阻塞）；命令历史记录不阻塞任何网络/回放线程。
3. **终端输出正确性**：10 MB 突发 + 故意冻结前端 1 s 的场景下，后端计数与前端接收字节完全一致，或明确断开重连，绝不静默缺字节。
4. **大目录**：10,000 项时页面 DOM 节点数下降 ~70×（14 万 → < 2,000），首屏交互延迟下降 ≥ 20×。
5. **传输 UI**：进度事件的 DOM 变更从 O(任务数) 降到 O(1)，传输期间主线程长任务为 0。
6. **空转与启动**：空闲时无 400 ms 文件轮询唤醒、无无关 API 请求；首屏 JS 体积/解析时间下降 35–85%。

---

## 8. 复现与口径

- Git：`git fetch --all --prune && git pull --ff-only` → `Already up to date`，`HEAD = 60c383d`。
- 前端：`npm test`（53/53）、`npm run typecheck`（通过）。
- Rust：`cargo test --locked`（lib 160/164，4 个 hub PTY 测试因 `HRESULT -2147024890: failed to create psuedo console` 失败，环境无 ConPTY；集成测试未继续）；`cargo clippy --locked --lib --bins --tests`（退出码 0，存在 warning）。
- 微基准：独立 Rust crate 以 `default-features = false` 依赖本仓库 `tianshell` 库，`cargo run --release`，当前 Windows 主机 / rustc 1.100.0。输入数据在内存中生成：80 列彩色行约 128 B/行共 8,192 行；480 列长行共 2,048 行；进度条由 64 B 单元重复至 1 MiB。每个场景以 8,192 B 分块调用 `Screen::ingest`。优化原型同样以 8,192 B 分块，把行存储改为 `VecDeque<Vec<char>>`、当前格原地写、日志增量 `drain`，保留 ESC/CSI/CR/LF/退格/UTF-8 分片处理。
- `CommandHistory` 基准：`CommandHistory::open(tempdir/command-history.json)` 后连续 `record` 300 条、每条约 150 B 的模拟命令；统计前 20 条与最后 20 条平均耗时；结束时文件 106 KB。
- 前端体积：对 `ui/renderer.js`、`ui/renderer.css` 用 Node `zlib` 计算 gzip(level 9)/brotli；minify 数据由同版本 `esbuild` CLI 以 `--bundle --format=iife --minify --loader:.css=css` 实测。
- 说明：本报告最初在审查阶段生成，未修改任何产品源码；v0.0.4 已按阶段 1 落地 P0 与部分 P1，实测与剩余项见下节。

---

## 9. v0.0.4 实施结果（2026-12-30）

### 已落地

- **P0-1 Screen 内核**：行存储改为 `VecDeque<Vec<char>>`，可打印 ASCII 走不经过转义/UTF-8 状态机的快速路径；`LiveJob` 增加 `scan_cursor` 与最长 32 字符前缀尾缓冲，命令结束标记按增量扫描。
  - 同一基准实测：80 列彩色 **58.7 MB/s**（原 1.8–1.9 MB/s，约 31×）；480 列长行 **89.4 MB/s**（原 0.66–0.70 MB/s，约 128–135×）；进度条 `\r` 流 **125.6 MB/s**（原 1.6–1.74 MB/s，约 72–78×）。
  - `LineAssembler::feed` 8000 字符粘贴从 2.6–3.4 ms 降到 **~0.09 ms**。
- **P0-2 历史异步批量持久化**：`CommandHistory` 使用后台写线程，80 ms 内的变更合并提交，持有独立条目快照写盘，不占用终端输入/回放线程；`Drop` 与 `flush()` 保证落盘。
  - 300 条记录基准：单条 `record` 从 15–20 ms 降到 **31–40 µs**（约 400–500×），300 条合并提交耗时 **~7.6 ms**，文件仍为 106 KB。
- **P0-3 终端事件管道**：事件总线改为 `HubEvent::{Text, Term{ session_id, data: Bytes }}`，PTY 输出零 Base64/JSON 往返；WebSocket 按 8 ms/256 KB 合并为带会话 ID 的二进制帧；前端按会话合并 12 ms 后一次性写入 xterm。慢客户端 `Lagged` 改为发送 `term:lagged`、显示提示并重置连接，不再静默丢字节。
- **P0-4 刷新风暴**：目录监视器移除 `command-history.json` 并按文件分别广播 `hosts/snippets/tunnels/settings/bindings`；`applySettings` 仅在字体相关值变化时重设终端尺寸；历史面板关闭时跳过历史 DOM 重建；SFTP `setShowHidden` 仅在值变化时重新列目录。
- **部分 P1**：传输进度用 `requestAnimationFrame` 合并，浮层关闭时不重建卡片列表；监控指标仅在监控页聚焦 SSH 标签时远端采样；主机搜索 90 ms 防抖；esbuild 启用 `minify`（`renderer.js` 748,563 B → **485,174 B**，`renderer.css` 103,078 B → **83,698 B**）；静态资源增加 ETag/304 与 `OnceLock` 缓存 UI 覆盖目录。

### 本轮未实施（保留在路线图）

- SFTP 万项目录后端分页 + 前端虚拟列表（P1-1）：涉及目录缓存、批量选择/上传冲突检测与 MCP 过滤语义联动，单独迭代更安全。
- 传输中心按 taskId keyed 原地更新（P1-2 的剩余部分）：本轮已完成 rAF 合并与隐藏浮层跳过重建，卡片仍为全量渲染。
- 主机树 keyed 节点复用（P1-4 的剩余部分）：本轮只增加搜索防抖，整树重建仍需后续改造。
- 预压缩 brotli/gzip 静态资源（P1-5 的剩余部分）：本轮只上线 minify + ETag，避免跨 Node 版本压缩产物导致 CI `ui/` 差异校验不稳定。
- P2 与安全项（默认 MCP 策略、Token 轮换/nonce CSP、PTY 测试环境跳过）保持原建议。

### 验证口径

- 本机：`npm test`（54/54）、`npm run typecheck`、`npm run build`、`cargo check --locked --lib --bins --tests` 通过；`cargo test --locked --lib` 除 4 个依赖 ConPTY 的 hub 本地终端测试受当前自动化会话 `HRESULT -2147024890` 环境限制外全部通过（含新增 Screen 增量扫描/历史批量落盘/二进制帧/ETag 测试）。
- 发布前由 GitHub Actions Windows 运行器执行完整 `npm ci → npm test → typecheck → build → git diff ui/ → cargo test --locked → NSIS 打包 → 便携包校验`。

---

## 10. v0.0.5 二次复审修复（2026-12-30）

针对 v0.0.4 复查发现的显性缺陷完成修复：

- **历史多实例冲突**：写入线程遇到 `Snapshot` 冲突时重新加载磁盘记录并按 `id` 合并后重试，不再永久失败；`flush()` 返回 `Result` 并在退出前调用；运行期写盘错误通过 `history:error` WebSocket 事件提示界面；写入线程失败后按 500ms 退避自动重试。
- **终端积压/重连精确恢复**：新增 `EventBus`，在广播前为每个会话保存最多 2MB 原始输出及全连接序号水位；WebSocket 建连或 `Lagged` 时发送 `term:sync` + `term:reset` + 原始字节回放，客户端用 `TerminalOutputWriter.reset()` 清空 xterm 与跨包解析状态后重放，并按序号水位去重，不再依赖断开重连或留下缺字节画面。
- **多窗口监控**：监控观看状态从全局单值改为按 WebSocket 连接记录（`MetricsWatch` + `Condvar`），多个窗口同时查看不同 SSH 会话互不覆盖；未查看时阻塞等待，不再每 100ms 唤醒探测。
- **WebSocket 合并与输入**：终端帧合并改为自首块起固定 8ms 截止时间；连接输入交回 `spawn_blocking`，断开时由输入任务自行清理监控订阅，不再同步 `join` 阻塞网络任务。
- **目录监视回声**：恢复对 `command-history.json` 的外部变更监视，并通过 `catalog_event_recent()` 抑制本进程刚广播过的同类变更，保存后不再二次刷新。
- **其他**：静态资源先匹配 ETag 再构造正文，304 零正文复制；`Screen::text()` 直接引用裁剪后的字符切片，去掉每行双份字符串分配；主机搜索防抖期间先刷新可见列表；NSIS 默认版本同步为 `0.0.5`。
- **验证**：前端 `npm test` 55/55、`typecheck`、`build` 通过；Rust `cargo test --locked --lib` 169 通过、4 个为本机无 ConPTY 环境限制（与基线一致）；新增历史双实例合并、EventBus 回放截断、多连接监控水位、ETag 匹配与 `TerminalOutputWriter.reset()` 测试。

---

## 11. v0.0.6 用户可见性能优化与端到端实测（2026-12-30）

### 11.1 本轮改动

- **SFTP 万项目录虚拟列表**：`SftpController.renderEntries` 改为只渲染视口附近约 30–40 行，上下用占位行撑起滚动条；滚动按 `requestAnimationFrame` 节流，容器尺寸变化由 `ResizeObserver` 重算。筛选、排序、全选、上传冲突检查仍基于完整目录列表，不改变原有语义。后端 `/api/sessions/:id/sftp/list` 新增可选 `limit/offset/sort/order/glob/showHidden` 分页参数（省略时保持旧响应格式），`sftp::page_list_entries` 与前端一致地按目录优先排序。
- **传输中心增量 DOM**：浮层卡片按任务 ID 缓存，仅进度/大小/状态文字变化时原地更新；状态、操作按钮等结构变化才重建单张卡片；顺序不变时不移动 DOM。底部 4 个传输药丸与顶栏徽章/摘要也复用节点。8 并发上传期间新建元素从 12,693 降到 543（约 −95.7%），卡片子树 childList 变更从 963 降到 466。
- **监控页增量 DOM**：磁盘与进程槽位行复用，后续采样只更新变化的文本/宽度/显示状态；6.2 秒采样窗口内新建元素 96 → 0，DOM 变更 52 → 22。
- **主机树行缓存**：主机行按显示/交互相关字段签名缓存；刷新、折叠展开、搜索过滤清空时复用未变化的行节点和事件监听器，只处理删除的主机。450 台主机下折叠/展开/清空搜索新建元素 3,623 → 23（−99.4%），过滤输入新建元素 92 → 12。
- **静态资源预压缩与长期缓存**：`build.rs` 在编译期用 `flate2`/`brotli` 生成 `renderer.js/css` 与 `favicon.svg` 的 `.br/.gz`，不写入 `ui/`，不影响 CI 的 `git diff -- ui/`；运行期按 `Accept-Encoding`（含 q 值）选择 brotli → gzip → 原文，ETag 带编码后缀并保留 304；`index.html` 注入带内容哈希的 `?v=` 资源地址，JS/CSS 使用 `public, max-age=31536000, immutable`。冷启动 `renderer.js` 486,314 B → 114,357 B（br，−76.5%），`renderer.css` 83,698 B → 15,028 B（gzip 约 −82%）；二次加载 JS/CSS 命中本地缓存 `transferSize=0`。
- **发布包**：`[profile.release] strip = true` 去掉符号表，减小安装包体积。

### 11.2 端到端测试方法（真实安装版 + 真实 SSH/SFTP 协议）

- 基线：本机安装的 **v0.0.5**（Release 安装包）；优化后：本机静默安装的 **v0.0.6**。两版均用安装目录的 `tianshell.exe serve --no-open --port ...` 在隔离 `TIANSHELL_HOME` 下启动真实后端与内嵌前端。
- 客户端：无头 Chrome（全新用户数据目录）通过 DevTools Protocol 驱动真实界面：点击主机连接、SFTP 路径跳转、传输中心、监控页和 450 台主机树；页面内用 `performance.now()`、`PerformanceObserver('longtask')`、`MutationObserver` 与 `document.createElement` 计数采样。
- 服务端：本地 Node `ssh2` 实现的真实 SSH/SFTP 服务（真实协议、真实文件读写），根目录含 10,020 项目录 `bigdir`；测试前预热目录项缓存以排除测试服务器自身 1 万次 `stat` 耗时，两版使用同一服务缓存状态对比。并发上传使用 8 个 8 MiB 文件，SFTP `WRITE` 固定 1 ms 延迟模拟中等速率链路；终端测试由 shell 一次输出约 10 MiB 文本后打印 `BURST_DONE`。
- 限制：无头 Chrome 的 rAF 在该环境约 31 ms/帧（30 fps 节流），因此传输/滚动帧间隔不作为主要结论；本地回环带宽高于真实公网，终端与传输绝对耗时不代表广域网表现，重点看同一环境下的前后对比与 DOM/长任务差异。

### 11.3 前后对比结果

| 场景 | 指标 | v0.0.5 基线 | v0.0.6 | 变化 |
|---|---|---:|---:|---:|
| 首屏冷加载 | `renderer.js` 传输字节 | 486,614 B | 114,657 B | −76.4% |
| 首屏冷加载 | `renderer.css` 传输字节 | 83,998 B | 15,328 B | −81.8% |
| 首屏冷加载 | JS+CSS+favicon 合计 | 625,590 B | 184,963 B | −70.4% |
| 首屏冷加载 | DOMContentLoaded / load | 442 / 448 ms | 405 / 412 ms | −8.4% / −8.0% |
| 二次加载 | JS/CSS 传输字节 | 304 重验证 | 0（immutable 缓存命中） | 无网络正文 |
| SFTP 10,020 项打开 | 点击跳转到表格可交互 | 4,664 ms | 551 ms | **8.5×** |
| SFTP 10,020 项打开 | tbody DOM 节点 | 140,260 | 444 | −99.7% |
| SFTP 10,020 项打开 | 按钮 / 复选框 | 50,080 / 10,020 | 145 / 33 | 仅渲染视口行 |
| SFTP 10,020 项打开 | 主线程长任务 | 404 ms + 3,773 ms | 78 ms | 长任务总时长 −98.1% |
| SFTP 10,020 项全选 | 点击到下一帧 | 3,103 ms | 82 ms | **37.8×** |
| SFTP 10,020 项滚动 | 平均帧间隔 / 最大 | 45.3 / 64.9 ms | 16.6 / 18.6 ms | 接近 60 fps |
| 终端约 10 MiB 输出 | 首帧到 `BURST_DONE` | 1,360 ms | 1,278 ms | 无回退（−6.0%） |
| 终端约 10 MiB 输出 | 最大帧间隔 / 长任务 | 50.1 ms / 0 | 33.3 ms / 0 | 更平稳 |
| 8×8 MiB 并发上传 | 新建 DOM 元素数 | 12,693 | 543 | **−95.7%** |
| 8×8 MiB 并发上传 | 卡片子树 childList 变更 | 963 | 466 | −51.6% |
| 8×8 MiB 并发上传 | 完成 8 个文件（校验 8 MiB） | 9,303 ms | 9,485 ms | 链路耗时持平 |
| 监控页 6.2 s 采样 | 新建 DOM 元素 / DOM 变更 | 96 / 52 | 0 / 22 | 新建 −100% |
| 主机树 450 台折叠+展开 | 新建 DOM 元素 | 1,222 + 3,623 | 22 + 23 | −99.1% |
| 主机树 450 台清空搜索 | 新建 DOM 元素 | 3,623 | 23 | −99.4% |

### 11.4 验证

- 前端：`npm run typecheck`、`npm test` 55/55（新增万项虚拟列表滚动窗口断言）、`npm run build` 通过。
- Rust：`cargo test --locked --lib` 173 通过、4 个依赖 ConPTY 的本机终端测试受当前自动化会话 `HRESULT -2147024890` 环境限制（与基线一致）；新增 `page_list_entries` 目录优先分页、`Accept-Encoding` 解析、brotli/gzip 协商与 304/immutable 缓存响应测试。
- 真实安装版 0.0.6 端到端覆盖：真实 SSH 会话、10 MiB 终端输出、8×8 MiB 并发上传、10,020 项 SFTP 目录打开/滚动/全选、监控采样与 450 台主机树；上传文件逐个校验为 8,388,608 B。
---

## 12. v0.0.7 终端吞吐与 SFTP 缓存优化（2026-12-31）

### 12.1 本轮改动

- **PTY 饱和读取与事件合并**：`shared_ssh.rs` 的 `ShellIo::drain` 返回 `DrainResult { bytes, more }`；`SshShell` 缓冲区从 8 KiB 增至 32 KiB，单轮最多读取 8 次（约 256 KiB），`drain_shell` 在批内聚合约 64 KiB 才广播一次事件。`pty_actor_loop` 读满预算（`more=true`）时用 `try_recv` 处理输入/关闭后立即继续读取，不进入 12ms 等待；有输出但未饱和等待 2ms，完全空闲才等待 12ms。保留现有 EventBus 背压与慢订阅者不丢字节语义。
- **终端前端无控制字符快速路径**：`terminal-output.ts` 对长度 ≥64 字节、不含 ESC(0x1b)/BEL(0x07) 且无跨包后缀/待匹配彩色提示符的纯文本直接 `term.write(Uint8Array)` 并等待解析完成，跳过 latin1 逐字节转字符串与全局正则扫描；含控制序列、逐字节控制序列分包与提示符逻辑仍走原慢路径。
- **SFTP 服务端目录快照缓存**：`sftp.rs` 新增 `DirListCache`（默认 TTL 3s，最多 32 目录、总条目 60,000 条，超预算大目录不缓存）；`SessionHub` 持有一份实例供 HTTP 与 MCP 共享，`McpHandler` 复用工作台 hub 的实例。HTTP `/api/sessions/:id/sftp/list` 和 MCP `sftp_list` 缓存未命中时才向远端列目录；HTTP 支持 `refresh=true` 强制重新列举并更新快照；`filter_list_entries/page_list_entries` 改为借用切片过滤，仅分页结果克隆；目录写操作（mkdir/rename/chmod/delete/write/upload complete/abort、MCP 对应工具）成功后按主机立即失效缓存。
- **SFTP 前端去重、签名与缓存预算**：`sftp-panel.ts` 用滚动哈希签名替代 `visible.map(...).join('|')` 巨型字符串；排序/过滤缓存带列表数据版本 key，全选/清空调用 `applyFilter(false, true)` 跳过高成本排序仅重绘视口；排序使用复用的 `Intl.Collator`，过滤使用名称小写 `WeakMap` 缓存；前端目录列表缓存增加 LRU 命中更新、50 目录 / 60,000 条目双重预算、超大目录不缓存，并在会话切换时清理旧会话缓存；`load(..., force)` 将强制刷新传给 HTTP `refresh=true`。

### 12.2 真实安装版端到端对比（本机无头 Chrome + Node ssh2 真实 SSH/SFTP）

| 场景 | 指标 | v0.0.6 | v0.0.7 | 变化 |
|---|---|---:|---:|---:|
| 终端约 10 MiB 连续输出 | 首帧到 `BURST_DONE` | 1,278 ms | 600 ms（另两次 548 / 735 ms） | 约 **2.1×** |
| 终端约 10 MiB 连续输出 | 平均帧间隔 / 主线程长任务 | 33.3 ms 最大帧 / 0 | 18.2 ms 平均、66.6 ms 最大 / 0 | 保持无长任务 |
| SFTP 10,020 项目录打开 | 点击跳转到表格可交互 | 482–551 ms | 382 ms | 约 **1.3–1.4×** |
| SFTP 10,020 项目录打开 | tbody 节点 / 按钮 / 复选框 | 444 / 145 / 33 | 444 / 145 / 33 | 保持虚拟列表 |
| SFTP 10,020 项全选 | 点击到下一帧 | 82 ms | 30 ms | 约 **2.7×** |
| SFTP 10,020 项滚动 | 平均帧间隔 / 最大 | 16.6 / 18.6 ms | 16.66 / 18.0 ms | 保持 60fps 附近 |
| SFTP 10,020 项 HTTP 列表 | 首次（新缓存）/ 3s 内缓存命中 / `refresh=true` | — | 767 / 446 / 806 ms（含 PowerShell JSON 解析） | 缓存命中省去远端 100+ 次 READDIR 往返；采样用于验证缓存与强制刷新链路，非纯后端耗时对比 |
| SFTP 写后可见性 | mkdir 后马上带缓存列目录 | — | 立即包含新目录（`contains=1`） | 写后按主机失效生效 |
| 首屏冷加载 | DOMContentLoaded / load | 405 / 412 ms | 354 / 362 ms | 约 −12% |
| 监控 6.2 s 采样 | 新建 DOM 元素 / DOM 变更 | 0 / 22 | 0 / 22 | 无回退 |

- 测试方法沿用第 11 节：独立 `TIANSHELL_HOME`、`tianshell.exe serve --no-open --port 53994 --window-style Hidden`、无头 Chrome 驱动真实界面、本地 Node ssh2 服务预热 `/bigdir` 10,020 条目缓存；终端脚本从连接提示符稳定后发送 `BURST10MB` 到出现 `BURST_DONE` 计时；SFTP 脚本依次测量打开、滚动与全选。每次测量前重启测试 app 避免旧会话复用造成串扰。
- 说明：SFTP 单次打开仍受远端列目录 100+ 次 READDIR 往返与 1.5 MB JSON 传输约束，服务端快照缓存主要消除重复列目录（HTTP 刷新、MCP 连续分页、前端缓存失效后的再访问）；本轮未改变前端一次性拉取完整目录以保留全选和上传冲突语义。

### 12.3 验证

- 前端：`npm run typecheck`、`npm test` 55/55、`npm run build` 通过。
- Rust：`cargo check --locked` 通过；`cargo test --locked --lib` 175 通过、4 个依赖 ConPTY 的 `hub::*` 本地终端测试因当前自动化会话无伪控制台（`HRESULT -2147024890`）失败（与基线一致）；新增 `saturated_drain_continues_without_waiting_for_input`、`dir_list_cache_hits_expires_and_invalidates_by_host` 测试通过；`sftp::tests` 25/25、`shared_ssh::tests` 12/12、`http_server::tests` 12/12。
- 真实安装版端到端：终端 10 MiB 输出、SFTP 10,020 项目录打开/滚动/全选、首屏冷加载、监控采样；SFTP 缓存命中与写后失效通过真实 HTTP API 验证。

---

## 13. v0.0.8 默认端口被系统保留导致启动失败修复（2026-12-31）

- **现象**：Windows 上启动 v0.0.7 弹窗报错 `无法在 127.0.0.1:53921 启动工作台: ... os error 10013`。排查确认 `netsh interface ipv4 show excludedportrange protocol=tcp` 中 `53875–53974` 被系统动态排除（Hyper-V/WSL 保留端口区间），默认端口 53921 无法绑定，返回 `WSAEACCES`（`PermissionDenied`），并非程序已被占用。
- **修复**：`chosen_port` 返回是否允许回退；仅当未显式传 `--port` 且未设置 `TIANSHELL_PORT` 时，默认端口绑定遇到 `AddrInUse` / `PermissionDenied` 自动改用 `127.0.0.1:0`（系统分配可用端口），并用实际端口写入 `runtime.json`、启动日志和 MCP 客户端同步；显式指定端口仍严格失败，不静默改端口。帮助文案同步说明。
- **验证**：新增 `default_port_falls_back_when_occupied_but_explicit_port_does_not` 测试（`http_server::tests` 13/13 通过）；真实启动验证默认端口落入本机排除区间时自动回退并正常监听、写入实际端口。

---

## 14. v0.0.9 连接与事件流架构整合（2026-12-31）

### 14.1 架构改动

- **EventBus 生产者与屏幕解析解耦**：`EventBus` 增加独立无损 pump 通道（`OnceLock<mpsc::Sender<HubEvent>>`），`SessionHub::new` 把终端屏幕/历史解析线程注册到该通道；广播队列仅服务 WebSocket 等订阅者。`send_term`/`send_text` 同步更新回放缓冲后非阻塞投递给 pump 和 tokio broadcast，彻底删除 `send_when_room` 的 200×2ms 自旋等待。慢订阅者触发 `Lagged` 后仍由 `ws_loop` 发送 `term:lagged`、重置并按 2MB 回放缓冲重同步，PTY 线程不再被慢客户端阻塞。
- **统一辅助 SSH 连接池**：删除每标签单线程 `SideSsh` actor 及侧通道任务队列。`SessionHub` 持有 `TransferPool`（`AppState.transfer_pool` 复用同一实例），`open_ssh` 把并行握手的侧通道连接直接投入池中作为首个空闲连接（首次连接后按更新过的主机指纹重新解析池键，保证零额外握手即可复用）。`AuxSsh` 封装借出/归还：HTTP 的 SFTP 列表、属性、文本读写、目录写操作，监控探针，MCP 短操作和既有上传下载/分片传输全部共享连接池但并发时各占独立连接；操作失败保守丢弃该连接，下次自动重拨。
- **生命周期与缓存收口**：`DirListCache` 命中更新 LRU、插入前清理过期条目、新增 `clear()`；`close_session` 在主机最后一个标签关闭时失效该主机目录缓存，`close_all` 清空缓存，HTTP 删除/批量删除主机同步失效；`SshShell` 复用 PTY 批处理缓冲避免空闲轮询分配；端口回退仅限 `PermissionDenied`，`AddrInUse` 仍严格报错。

### 14.2 测试与端到端验证

- 前端：`npm run typecheck`、`npm test` 55/55、`npm run build` 通过。
- Rust：`cargo check --locked --all-targets` 通过；`cargo test --locked --lib` 172 通过，4 个依赖 ConPTY 的 `hub::*` 本地终端测试因当前自动化会话无伪控制台（`HRESULT -2147024890`）失败（与基线一致）；`shared_ssh::tests` 7/7（新增慢广播订阅者不阻塞发送且 pump 无损、回放完整的测试），`http_server::tests` 14/14，`sftp::tests` 25/25。
- 真实测试环境（本机 Node ssh2 SSH/SFTP 服务 + 真实 `tianshell.exe serve` + 无头 Chrome / Node WebSocket 客户端）。当前机器同时运行多个 IDE/Vite/Chat 应用，绝对耗时波动明显，因此采用同一时段交替运行新旧版本的相对对比：
  - **连接隔离（HTTP SFTP `/bigdir` 10,020 项 refresh 与 `/metrics` 并发，30ms 后发起 metrics）**：
    - v0.0.8 旧版（单 `SideSsh` 串行）：旧版两次 metrics 分别为 453 / 2,685 ms，其中第二次几乎与 list 的 2,711 ms 同步结束（被目录列举阻塞）。
    - v0.0.9 新版（共享池独立借出）：metrics 分别为 430 / 184 ms，同轮 list 为 1,618 / 1,744 ms（metrics 不再等待目录列举完成）。
  - **后端 WebSocket 终端 10 MiB burst（交替）**：新版 2,066 / 1,681 ms vs 旧版 2,702 / 1,871 ms；均收到完整 10,490,481 字节，新版本 `lagged=0`，回放/重置行为正常。
  - **功能验证**：SFTP `/bigdir` 10,020 项打开 DOM 仍为 444 节点/145 按钮/33 复选框，滚动约 16.8–26.8 ms/帧，全选 39–50 ms；监控 6.2 s 采样新建元素 0、磁盘/进程行正常；终端画面 `BURST_DONE` 与中文输出正确。
  - 说明：受当前机器负载影响，浏览器终端绝对耗时波动大（旧版单次可到 24.8 s、新版 4.8–11.2 s），不作为结论依据；以交替后端 WS 与隔离对比为准。真实安装版将在构建后做最终功能验收。

---

## 15. v0.0.10 Phase 1：SFTP 单次 exec 流式枚举、不可变目录快照与首屏分层（2026-12-31）

### 15.1 本轮改动（按系统边界而不是逐点微调）

- **目录枚举从 100+ 次串行 READDIR 往返改为 1 次 SSH exec 往返**：`ssh.rs` 新增 `exec_command_bytes`（原始字节输出、64 KiB 批量排空、非阻塞同时排空 stderr 防止窗口互锁、超时与 32 MiB 输出上限）；`sftp.rs` 的 `list_dir_resolved` 对绝对路径以及 `~` / `~/...`（先用一次 SFTP `realpath` 解析家目录）执行 `test -d '<path>' && LC_ALL=C find -H '<path>' -mindepth 1 -maxdepth 1 -printf '%f\0%y\0%s\0%T@\0%m\0' 2>/dev/null`，任何退出码异常、空输出、字段损坏、非 POSIX `find` 或超时都自动回退原有 SFTP `readdir`，不改变错误语义。路径用 POSIX 单引号转义，已验证含空格、单引号、`&` 和中文的目录。
- **不可变目录快照 v2（HTTP / MCP 共享）**：`DirSnapshot` 持有 `Arc<Vec<SftpEntry>>`，按需懒构建 `name/size/mtime` 三套排序索引、目录优先分页索引、以及完整 API 的预序列化响应字节 `{"ok":true,"data":...}`；索引与响应缓存用 `OnceLock` 只构建一次。`DirListCache` 仍为 3 秒 TTL、32 目录 / 60,000 条目双重预算，命中更新 LRU，写入/上传/删除/重命名/改权限/关闭标签/删除主机后按主机失效。
- **HTTP 分页只切页，不再复制全量**：`sftp_list` 命中或新建快照后，分页请求走 `snapshot.page()`，返回 200 条页切片；完整列表请求直接返回快照预序列化字节（`full_api_json` / `full_with_dir_api_json`），重复访问零排序、零序列化。
- **MCP 分页共享同一快照**：`sftp_list` 工具改为 `snapshot.filter_page()`，AI 连续翻页/过滤不再反复向远端列目录。
- **前端首屏分层**：`api-client.ts` 新增 `sftpListPage`，`sftp-panel.ts` 的 `load()` 先取 `limit=200` 的第一页立即绘制并结束 loading，再在后台从同一次服务端快照缓存补齐完整列表（保持当前滚动位置）；`hasMore=false` 的小目录一次请求就是完整列表。补齐期间全选动作会延迟到完整列表到达后对全量执行，上传前等待补齐完成，避免只选中/漏检首屏 200 项之外的内容。
- **虚拟列表与既有语义保留**：仍只渲染视口附近行（约 34 行 DOM）；目录优先、自然排序、隐藏项、过滤、全选、批量下载、上传冲突检测与原有行为一致。

### 15.2 测试与实测

- 前端：`npm run typecheck`、`npm test` 55/55（新增“首屏补齐期间全选延迟到完整列表”回归断言）、`npm run build` 通过。
- Rust：`cargo check --locked --all-targets` 通过；`cargo test --locked --lib` 173 通过、4 个依赖 ConPTY 的 `hub::*` 本机终端测试仍受当前自动化会话 `HRESULT -2147024890` 环境限制（与基线一致）；`sftp::tests` 26/26（新增 `find -printf` NUL 解析、快照分页与缓存 JSON 一致性测试）；`ssh::tests` 12/12；`http_server::tests` 14/14；`mcp::tests` 27/27。
- 真实测试环境（本机 Node ssh2 SSH/SFTP 服务 + `tianshell.exe 0.0.10 serve` + 无头 Chrome / Node HTTP 客户端；测试服务启动时预热 `/bigdir` 10,020 条目，SFTP 与 exec 两条路径共享同一份目录属性缓存）。当前机器同时运行多个 IDE/Vite/Chat 应用，CPU 采样 66–100%，浏览器绝对耗时波动极大，因此以交替运行的 Node 直连 API 数据为主要结论：

| 场景（/bigdir 10,020 项） | v0.0.9 旧版 | v0.0.10 新版 | 变化 |
|---|---:|---:|---:|
| 冷首次完整列表 | 4,530 ms（1,545,870 B） | 272.7 ms 首屏页（30,420 B，200 项） | **约 16.6×**（同轮高负载冷启动，含建连波动） |
| 热完整列表 / 分页命中 | 113.6–138.2 ms / 页 | 6.7–10.4 ms 页响应 | **约 12–16×** |
| 刷新（真实重新远端枚举） | 无服务端快照（每次完整枚举） | 98.1–294.1 ms（中位约 104 ms） | 从 101 次 READDIR 往返降为 1 次 exec 往返 |
| 完整列表背景补齐 | 113.6–138.2 ms（含 1.5 MB 接收+解析） | 33.8–47.2 ms（预序列化快照字节） | **约 2.7–3.3×** |
| 首屏响应字节 / JSON 解析 | 1,545,870 B / 13.7–42.5 ms | 30,420 B / 0.3–3.1 ms | 约 **50× 字节**、约 **10–30× 解析** |

- 浏览器端到端（真实安装版同源代码）：在同机较低负载的一次采样中，新版本 `/bigdir` 首屏 230 ms、后台补齐完成 347 ms，DOM 444 节点 / 145 按钮 / 33 复选框，全选 34 ms 且 `已选 10020 项`；后续高负载重复采样中新版本首屏 1,007–1,591 ms、旧版本 2,007–18,158 ms，波动由机器负载主导，不作为绝对值结论。
- 正确性验证：`/special` 经 exec 快速路径与相对路径 `special` 经 SFTP 回退路径的条目字段一致（目录路径按各自输入不同）；含单引号/空格/`&` 目录、隐藏文件、中文文件名均正确列出；`~/bigdir` 首屏 96 ms 且返回解析后的 `/bigdir`。
- **100× 口径说明**：本轮把万项目录的远端串行往返从约 101 次（`readdir` 每包约 100 项）压缩到 1 次 exec，往返次数约 100× 削减；缓存页响应与首屏字节/解析成本也同步下降。本地回环测试服务预缓存了 SFTP 条目、RTT≈0，因此本机实测是上面的 12–16× / 2.7–3.3×；真实高延迟链路上旧方案 101×RTT 是主导项，新方案只有 1×RTT 加一次 exec 输出传输，用户可感知收益会随 RTT 增大向 100× 口径靠近。不把本地回环数字或预缓存命中当网络延迟收益。
