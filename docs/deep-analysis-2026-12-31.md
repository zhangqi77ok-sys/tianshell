# TianShell 深层性能与架构调研（2026-12-31，v0.0.6 之后）

本轮只做调研与分析，不修改产品代码。基线为本机安装的 **v0.0.6**（提交 `689d8fa`），沿用真实 SSH/SFTP 协议测试服务（Node `ssh2`）与无头 Chrome 驱动真实界面；另用源码分析、微基准和原始接口测量定位下一层瓶颈。

---

## 1. 本轮补充测量

### 1.1 SFTP 大目录

服务端为 10,020 项目录 `/bigdir`，预热了测试服务器目录项缓存以排除测试服务器自身的 `stat` 噪音。

| 测量项 | 结果 |
|---|---:|
| `GET /api/sessions/:id/sftp/list?path=/bigdir` 后端耗时（10,020 条） | **354 ms** |
| 响应 JSON 大小 | **1,545,870 B** |
| 浏览器 `JSON.parse` 耗时 | 5 ms |
| 界面打开 `/bigdir` 总耗时 | 482 ms |
| 打开期间主线程长任务 | **71 ms** |
| 按大小排序（10,020 项） | 24 ms |
| 输入过滤 `app`（含 100 ms 防抖等待 + 双 rAF） | 198 ms，无 >50 ms 长任务 |
| 清空过滤 | 197 ms，无 >50 ms 长任务 |
| F5 强制刷新 `/bigdir` | 518 ms，无 >50 ms 长任务 |

结论：首屏打开约 **73% 时间在远端 `readdir`**（354 / 482 ms），前端虚拟列表已不是主要瓶颈；但每次打开仍有一次约 71 ms 的主线程长任务，刷新/筛选也仍有可削减的重复工作。

### 1.2 终端约 10 MiB 输出

| 路径 | 10,490,481 B 完成耗时 |
|---|---:|
| Direct Node `ssh2` 客户端直连同一 SSH 服务 | **427–454 ms**（约 23 MB/s） |
| 安装版 TianShell 界面（全新浏览器） | **1,278 ms**（约 8.2 MB/s） |

`createTerminalOutput` 的 10 MiB 分块（1281 × 8 KiB）解析微基准：

| 处理方式 | 耗时 |
|---|---:|
| 现有路径：`TextDecoder('latin1')` + 全局 `BOUNDARIES` 正则 `matchAll` | **110–145 ms** |
| 无 `ESC`/`BEL` 快速路径：逐字节扫描后直接 `term.write(data)` | **16–19 ms** |

### 1.3 前端包体组成（esbuild metafile）

`renderer.js` 解压后 492,174 B：

- `@xterm/xterm`：**288,410 B（58.6%）**
- `renderer.ts`：56,591 B
- `sftp-panel.ts`：53,478 B
- `host-tree.ts`：42,476 B
- `monitor-panel.ts`：16,600 B
- 其余模块合计约 35 KB

### 1.4 其他已有数据（v0.0.5 → v0.0.6 端到端）

- 静态资源冷加载 JS+CSS+favicon：625,590 B → 184,963 B（−70.4%）；二次加载 JS/CSS `transferSize=0`。
- SFTP 10,020 项打开：4,664 ms → 551 ms；DOM 140,260 → 444；长任务 404+3,773 ms → 78 ms；全选 3,103 → 82 ms。
- 8×8 MiB 并发上传：新建元素 12,693 → 543；卡片 childList 963 → 466。
- 监控 6.2 s 采样：新建元素 96 → 0。
- 450 台主机树展开/清空搜索：新建元素 3,623 → 23。

---

## 2. 深层发现（按优先级）

### P0-1　PTY 读取线程每 128 KB 固定等待 12 ms，给终端吞吐加了硬上限

代码位置：`rust/src/shared_ssh.rs` `pty_actor_loop`、`rust/src/shared_ssh/shell.rs` `drain_shell`。

- `drain_shell` 每轮最多读 `16 × 8 KiB = 128 KiB`，随后 `pty_actor_loop` 无条件执行 `rx.recv_timeout(Duration::from_millis(12))`。
- 即使远端还有大量输出，每读 128 KB 后也会睡 12 ms：理论上限约 `128 KiB / 12 ms ≈ 10.7 MB/s`。这与界面实测 10 MiB / 1.28 s（约 8.2 MB/s）高度吻合，而直连 SSH 客户端可达约 23 MB/s。
- 同时每块只有 8 KiB：10 MiB 产生 1,282 个 `TermData` 事件，每个事件还要 `Bytes::copy_from_slice` 并进入广播/回放缓冲，放大了锁、分配、WS 帧合并和前端回调开销。
- 输入空闲时等待 12 ms 可以降低 CPU 唤醒；但**输出饱和时不应等待**。

建议方案：

1. 让 `ShellIo::drain` 返回本轮读取字节数或是否读满预算；`pty_actor_loop` 在“读满预算/持续有数据”时先 `try_recv` 处理输入，无输入则立即继续 `drain`，只有真正读空时才进入 12 ms 等待。
2. `buf` 从 8 KiB 提升到 32–64 KiB；一轮 `drain` 最多读取 256–512 KiB 后再让出一次调度，保持输入处理与关闭响应。
3. 在一次 `drain` 内把多个小读合并成一个 `emit_data`（或至少 32–64 KiB 一块），把 10 MiB 的事件数从 1,282 降到约 160–320，减少 EventBus/WS/前端回调次数。
4. 为“饱和读取不等待 / 空闲时等待 / 输入优先”补充无 PTY 的模拟测试（`shared_ssh::tests` 已有 `ShellIo` 抽象，可直接测）。

预期：10 MiB 终端输出从约 1.28 s 降到约 0.5–0.7 s（接近直连 SSH），事件/帧数下降 4–8 倍；输入延迟不退化。

### P0-2　EventBus 背压会阻塞唯一 PTY 读取线程，且 8 ms/256 KB 的 WS 合并策略放大高吞吐延迟

代码位置：`rust/src/shared_ssh.rs` `send_when_room` / `EVENT_BUS_CAPACITY=256` / `EVENT_BUS_WAIT_SPINS=200` / `EVENT_BUS_WAIT_STEP=2ms`；`rust/src/http_server.rs` `ws_loop`。

- 广播通道接近容量时，PTY 线程在 `send_when_room` 里最多自旋 200 × 2 ms = **400 ms 等待**。这意味着任意一个慢 WS 客户端都可能拖住该会话的 shell 读取线程，连带拖慢其他快客户端、shell 回显，并让远端 SSH 窗口背压。
- 项目已经有 `RecvError::Lagged` → `term:lagged` + `term:reset` + 2 MB 有界回放 的精确重同步路径；理论上慢客户端可以走“丢弃 + 重放”，而不应该阻塞生产者。
- WS 出站合并为“首块起固定 8 ms 或 256 KB 立即 flush”；对交互小输出可接受，但配合 8 KiB 小块会产生大量小帧；后端 WS 单客户端复测波动在 1.6–3.3 s 才能收完 10 MiB，明显慢于直连 SSH 的 0.43–0.45 s（部分也受 P0-1 限制）。

建议方案：

- 把 PTY 读取线程和 UI 扇出彻底解耦：PTY 线程只做 `ReplayBuffer` 追加 + 尽快发布到一个无阻塞的内部队列/环形缓冲；每个 WS 连接各自持有有界队列，队列满时本连接丢弃最旧块并标记需要重同步（复用现有 `term:reset` + replay 协议）。
- 移除 PTY 线程上的自旋等待；`broadcast::Sender` 如果保留，应由独立聚合任务消费后分发到各连接队列，而不是让生产者等消费者。
- 与 P0-1 的更大块合并配合；`ws_loop` 可在累计到 64 KB 时立即 flush，否则最多等 4–8 ms；需要压测交互按键回声延迟与慢客户端恢复时间。

预期：慢窗口不再冻结其他终端；10 MiB 吞吐提升到与 PTY 读取上限一致；降低 CPU 自旋和 8 KiB 级事件开销。

### P0-3　每个标签只有一条 SSH 侧通道线程，目录列举会造成队头阻塞

代码位置：`rust/src/shared_ssh.rs` `SideSsh` 单线程 `side_actor`；`rust/src/hub.rs` `with_ssh`；`rust/src/hub/metrics.rs` `exec_probe`；`rust/src/http_server.rs` SFTP 短操作；`rust/src/mcp.rs` `with_host_ssh`。

- 同一标签的 SFTP 列目录、SFTP stat/chmod/文本读写、监控探针、MCP 的 `list_dir` / 短命令都通过 `SideSsh` 的单线程顺序执行。
- 10,020 项目录在本地回环下仅 SFTP `readdir` 就占 **354 ms**（测试服务器每包 100 条，共约 101 次 SFTP 往返）；如果真实链路 RTT 为 20–50 ms，一次大目录列举可能占住该线程 **2–5 秒**。期间同一会话的监控页采样、MCP 文件操作、在线编辑读取都会排队等待；虽然上传/下载走独立 `transfer_pool`，不受此影响，但控制面仍被冻结。
- `SideSsh` 单任务超时是 30 s；队列满 64 后直接报“SSH 后台队列已满”，高延迟下列举风暴会放大失败。

建议方案：

- 把 HTTP/MCP 的只读 SFTP 操作（list/stat/read）改走 `transfer_pool` 或一条独立的“控制/列举连接”，与监控探针、交互侧通道隔离；`transfer_pool` 已经按主机维护额外 SSH 连接并支持链式跳板，复用成本最低。
- 或者为监控探针/目录列举各建独立轻量 SSH 会话（同一主机凭据，libssh2 线程独占）；注意连接数上限和会话回收。
- 给 `sftp_list` 增加按 `(host_id, path)` 的服务端目录快照缓存（见 P1-1），把重复列举从“每次 101 次往返”降到内存命中。

### P1-1　SFTP 列表仍是“全量拉取 + 前端本地分页”；后端分页接口没有消费者，MCP 分页每页都重列目录

代码位置：`rust/src/http_server.rs` `sftp_list`、`rust/src/sftp.rs` `page_list_entries`、`rust/src/mcp.rs` `tool_sftp_list`、`src/renderer/sftp-panel.ts` `load`。

- 本次测量 `/bigdir` 后端列举 + JSON 序列化 354 ms，响应 **1.55 MB**；前端 `JSON.parse` 只花 5 ms，但传输和内存峰值都随项目数线性增长。
- v0.0.6 新增的 `limit/offset/sort/order/glob/showHidden` 分页接口目前**没有前端或 MCP 调用**；`tool_sftp_list` 仍每次 `list_dir` 完整列目录后再 `filter_list_entries`，AI 翻页/过滤 N 页就会做 N 次完整的远端 `readdir`。
- 前端仍一次拉取全部条目以保持全选、上传覆盖检测 `listedNames` 和排序语义；这解释了为什么首屏还必须等 354 ms。
- `page_list_entries` 的名称排序用小写字符串，前端用 `localeCompare(..., numeric: true)`；后端分页如果直接给前端用会出现 `file-2`/`file-10` 排序不一致。

建议方案（按投入排序）：

1. **服务端目录快照缓存**：以 `(host_id, path)` 为键缓存 `resolved + entries`（TTL 2–5 s，带字节/条目预算），任何写操作（mkdir/rename/chmod/delete/upload complete）使对应路径失效。HTTP `/sftp/list`、分页接口、MCP `sftp_list` 共享同一缓存；重复打开、刷新、AI 分页从 354 ms 降到近内存耗时。
2. **统一分页与游标**：用快照版本号 + `offset` 或 `cursor`，前端大目录可以先渲染第一页（如 200–500 条）再按需加载；上传冲突检查改为单独的 `names` 列表接口或后台补齐，不要阻塞首屏。
3. **共享排序比较器**：Rust 与 TS 对齐目录优先 + 自然数字排序规则，或前端分页统一使用后端排序结果，避免两种排序语义。

### P1-2　SFTP 打开大目录仍有 71 ms 主线程长任务；选择/刷新路径存在重复排序与高开销签名

代码位置：`src/renderer/sftp-panel.ts` `load`（`lastSig`）、`applyFilter`、`sortEntries`、`visibleEntries`、`renderEntries`、`dirCache`。

- `load` 每次成功列表都会构造 `${visible.map(e => `${e.path}:${e.size}:${e.mtimeMs}:${e.mode}`).join('|')}`；10,020 项会创建 1 万字符串并拼出数百 KB 的临时字符串，刷新（518 ms）和上传完成刷新都会重复；打开大目录的 71 ms 长任务中它占一部分。
- 全选/清空选择调用 `applyFilter(false)` → 仍执行 `sortEntries(visibleEntries())` + `renderEntries` 构建 10,020 项 `visibleSet`；实测全选 82 ms，其中大部分是选择变化却重新排序/过滤。
- `visibleEntries()` 每次对全部条目 `name.toLowerCase()`；每次勾选复选框 `updateBatchBar()` 又调用一次；10 万级目录会明显放大。
- `sortEntries` 每次比较都传 `localeCompare` 选项对象，没有复用 `Intl.Collator`；筛选输入即使排序字段/方向未变也重新排序。
- `dirCache` 按“目录数量”最多 100 个，不按字节/条目数限制，也不在会话关闭时清理；最坏情况 100 × 10,000 条完整 `SftpEntry` 对象可能占用数百 MB JS 堆，且旧会话的对象一直保留。

建议方案：

- 目录到达时一次性生成查询索引：`nameLower`、稳定排序键、条目版本号；比较器改用单个 `Intl.Collator` 实例；按 `(sortField, sortOrder, filterQuery, dataVersion)` 缓存排序/过滤结果，选择变化只重绘视口行、不重新排序。
- `lastSig` 改成轻量版本/哈希（条目数 + 首尾/摘要 + 目录 mtime 或服务端版本），或直接比较缓存的上一份列表引用/版本号，避免巨型字符串。
- `dirCache` 增加最大条目/字节预算（例如 50k 条或 20 MB 估算），命中时移动到 LRU 尾部，并在会话关闭/切换清理该会话的缓存。
- 虚拟列表进一步改为行池 + 事件委托（每类事件一个监听器，行节点按 key 复用），把滚动时每帧 30+ 行的节点/监听器创建降为接近零；当前 16.6 ms 平均帧间隔已经在 60 fps 边界，4K/高刷或更低配机器上仍可能掉帧。

### P1-3　终端前端解析热路径对无控制序列的普通输出做了不必要的整块字符串化与正则扫描

代码位置：`src/renderer/terminal-output.ts` `createTerminalOutput` / `writeChunk`。

- 每个 8 KiB 块都 `decoder.decode(data)` 成字符串，再执行全局 `BOUNDARIES` 正则 `matchAll`，即使输出是纯文本（无 `ESC`、无 `BEL`）。
- 微基准：10 MiB 该路径耗时 110–145 ms，纯字节扫描快速路径 16–19 ms；这部分加上 `term.write` 才是前端相对直连的额外成本。
- 带 ANSI 颜色的输出仍有 `ESC`，但也只有极少数控制序列是提示符/括号粘贴边界；可以用字节级 `indexOf(0x1b)` / `indexOf(0x07)` 判断，只有含控制字节时才进入现有解码/正则逻辑。

建议方案：

- `SshShell` 输出在进入 `createTerminalOutput` 前按块扫描：不含 `0x1b` 与 `0x07` 时直接 `term.write(data)`（同时维护 `suffix`/`submitted` 状态按需重置），完全跳过 `TextDecoder`、字符串拼接与正则；含控制字节才走慢路径。
- 对大量带颜色日志，考虑缓存常见 SGR 前缀或只搜索有限的固定字节串（`\r\n\x1b[?2004l\r`、`\x1b[?2004h`、`\x1b]133;A`、`\x1b\\`、`\x07`），避免全局正则扫描全文。
- 必须保留并扩展 `terminal-output` 单元测试，覆盖“无 ESC 快速路径不影响提示符状态/换行/重放 reset”。

### P1-4　主机树/历史列表仍有全量 DOM 边界；下一步关注“千级主机/千级历史”

- 主机树 450 台仍有 3,150 个 `.host-item` 后代节点；v0.0.6 缓存行后展开/清空搜索新建元素降到 23，但仍有 90 ms 左右的移动/布局耗时（450 行整体重挂载），`syncSelectionDom` 每次选择都 `querySelectorAll('#host-tree .host-item')` 遍历全部行；5,000 台主机时初始渲染、折叠展开、框选和每次 Ctrl 点击都会线性放大。
- `hostRowCache` 为了复用会保留所有隐藏/过滤掉的行 DOM（只清理已删除主机）；大主机表时内存与节点数同样线性增长。
- 监控页的运维命令历史 `refreshHistory` 每次全量重建卡片（每条 5 个节点 + 多个监听器）；运维菜单保持打开时每条新命令都会触发重建，历史条数很大时会卡。

建议：主机树做固定行高虚拟滚动或至少只渲染当前展开组 + 直接 `Map<hostId, el>` 做选择同步；历史列表改为增量前插/尾部裁剪，或在面板关闭时不刷新。

### P2-1　静态资源与启动：xterm 占 bundle 58.6%，可考虑延迟加载

- `renderer.js` 解压 492 KB，其中 `@xterm/xterm` 288 KB（58.6%），但用户在只看主机/文件/监控时不需要 xterm 解析。冷加载 DCL 已降到 405–412 ms，继续压缩收益有限；若改成 ESM 代码分割，把 xterm + addon-fit 延迟到第一次连接终端再加载，可减少首屏解析/编译约 60% 字节。
- `favicon.ico` 54 KB 仍未压缩且每次 `no-cache` 重验证（会走 304），`index.html` 50 KB no-store；属于小项。
- API 大目录 JSON 1.55 MB 未压缩；在本地回环下主要耗时是 354 ms 的后端列举而非传输，压缩 API 收益有限，不建议为此引入运行时压缩依赖，除非将来支持远程浏览器访问。

### P2-2　AI / MCP 操作层面的调研结论

- MCP 的 `sftp_list` 分页当前每页重新完整列目录；P1-1 的服务端快照缓存与游标分页应同时服务 UI 和 MCP，让 AI 翻页/过滤大目录时不再反复支付 354 ms–数秒的远端 `readdir`。
- MCP `run_command` / `sftp_*` / `system_metrics` 与 UI 监控共用 `SideSsh` 单线程，大目录或慢探针会阻塞 AI 工具调用；P0-3 的隔离连接会让 AI 操作延迟更稳定。
- 目前没有把“目录快照版本”暴露给 AI，AI 连续分页期间目录变化会出现重复/漏项；服务端缓存 + 快照 ID 可以一并解决。

### P2-3　缺少自动化的性能回归防线

- 本次端到端脚本放在 `target/e2e/`（git 忽略），只在本地跑；CI 只检查功能测试、`git diff ui/` 和打包，没有静态资源体积预算、虚拟列表行数上限、压缩头/缓存头断言之外的性能门禁。
- 建议把轻量断言加入现有测试（无需真实 SSH）：`renderer.js` 压缩产物大小上限、虚拟列表 10k 行最多渲染 60 行、`page_list_entries` 目录优先与自然排序、`Accept-Encoding`/304/immutable、PTY 饱和读取测试（模拟 ShellIo）、EventBus 慢消费者不阻塞生产者测试。

---

## 3. 建议的下一轮实施顺序

### 第一优先级（收益/风险比最高）

1. **PTY 饱和读取修复 + 大块合并**（P0-1）：改 `ShellIo::drain` 返回读取量，饱和时跳过 12 ms 等待，缓冲 32–64 KiB，合并事件；补模拟测试。
2. **终端前端无 ESC 快速路径**（P1-3）：与 1 一起把 10 MiB 终端输出从 1.28 s 压到约 0.5–0.7 s。
3. **SFTP 服务端目录快照缓存 + 统一给 HTTP/MCP 使用**（P1-1）：TTL + 字节预算 + 写操作失效，MCP 分页不再重复远端 `readdir`。
4. **只读 SFTP/监控隔离连接**（P0-3）：优先复用 `transfer_pool` 连接处理 HTTP/MCP 的 list/stat/read，避免大目录冻结监控和 AI 操作。
5. **SFTP 前端移除重复排序/巨型签名 + 目录缓存 LRU/会话清理**（P1-2）：把 71 ms 长任务降到 20 ms 内，控制内存上限。

### 第二优先级（架构与更大范围）

6. **EventBus/WS 扇出去阻塞化**（P0-2）：每连接有界队列 + 丢弃重同步；慢标签不再拖住 PTY 线程和其他窗口。
7. **主机树虚拟化 / 选择同步走行缓存**（P1-4）：面向千级主机；历史列表增量更新。
8. **xterm 延迟加载**（P2-1）：ESM 分割，减少首屏字节 58%。
9. **性能回归门禁**（P2-3）：将关键预算和无 SSH 的模拟器单测放入 CI。

---

## 4. 仍需进一步验证的假设

- **libssh2 大目录往返数**：本次测试服务每 READDIR 返回 100 条（10,020 条约 101 次往返，354 ms 与“约 3.5 ms/往返”一致）；真实 OpenSSH `sftp-server` 的单包条数可能不同，需要在真实远端用 20/50/100 ms 人工延迟链路复测，才能给出高延迟下的准确优化收益。
- **PTY 12 ms 上限的最终比例**：`128 KiB / 12 ms ≈ 10.7 MB/s` 与 10 MiB UI 实测 8.2 MB/s 高度吻合，但 WebView2 与无头 Chrome 的 xterm 渲染差异、WS 调度、系统调度会叠加；实施 P0-1 后应复测 backend-only、UI 和慢客户端三种路径。
- **EventBus 自旋阻塞**：慢客户端场景需专门测试（例如暂停 Node WS 读取或人为节流），确认 `send_when_room` 是否会触发 400 ms 停等以及回放恢复是否符合预期。
- **主机树/历史列表规模**：本轮只有 450 台主机/默认历史样本；需要用 2,000–5,000 台主机与 1,000 条历史压测验证是否需要虚拟化与增量渲染。
