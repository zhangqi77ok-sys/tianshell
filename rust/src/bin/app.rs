#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::time::Duration;
use tianshell_core::http_server::{start_workbench, ServerOptions};
use tianshell_core::VERSION;

const MAX_DEBUG_LOG_BYTES: u64 = 2 * 1024 * 1024;

/// 优先遵循 TIANSHELL_HOME，否则回退到 APPDATA/tianshell。
fn resolve_debug_log_dir(home_override: Option<&str>, appdata: Option<&str>) -> Option<std::path::PathBuf> {
    if let Some(dir) = home_override.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(std::path::PathBuf::from(dir));
    }
    appdata
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|dir| std::path::PathBuf::from(dir).join("tianshell"))
}

/// 当 debug.log 超过上限时轮转为 debug.log.old，防止长期运行日志无限膨胀。
fn rotate_log_if_oversized(log_path: &std::path::Path, max_bytes: u64) {
    if let Ok(meta) = std::fs::metadata(log_path) {
        if meta.len() >= max_bytes {
            let backup = log_path.with_extension("log.old");
            let _ = std::fs::remove_file(&backup);
            let _ = std::fs::rename(log_path, &backup);
        }
    }
}

#[cfg(any(feature = "desktop", test))]
fn resolve_webview_data_dir(
    home_override: Option<&str>,
    local_appdata: Option<&str>,
    appdata: Option<&str>,
) -> Option<std::path::PathBuf> {
    if let Some(dir) = home_override.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(std::path::PathBuf::from(dir).join("WebView2"));
    }
    if let Some(dir) = local_appdata.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(std::path::PathBuf::from(dir).join("TianShell").join("WebView2"));
    }
    appdata
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|dir| std::path::PathBuf::from(dir).join("tianshell").join("WebView2"))
}

fn log_debug(msg: &str) {
    let home_override = std::env::var("TIANSHELL_HOME").ok();
    let appdata = std::env::var("APPDATA").ok();
    if let Some(dir) = resolve_debug_log_dir(home_override.as_deref(), appdata.as_deref()) {
        let _ = std::fs::create_dir_all(&dir);
        let log_path = dir.join("debug.log");
        rotate_log_if_oversized(&log_path, MAX_DEBUG_LOG_BYTES);
        use std::io::Write;
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(log_path) {
            let _ = writeln!(file, "[{}] {}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0), msg);
        }
    }
}

#[cfg(target_os = "windows")]
fn show_error_dialog(title: &str, message: &str) {
    extern "system" {
        fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, utype: u32) -> i32;
    }
    let text_w: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
    let title_w: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        // MB_OK (0x0) | MB_ICONERROR (0x10)
        MessageBoxW(0, text_w.as_ptr(), title_w.as_ptr(), 0x10);
    }
}

#[cfg(not(target_os = "windows"))]
fn show_error_dialog(_title: &str, _message: &str) {}

/// 对 URL 中的 token 查询参数做脱敏，防止本地调试日志泄露明文访问令牌。
fn redact_url_token(url: &str) -> String {
    let Some(value_start) = ["?token=", "&token="]
        .iter()
        .filter_map(|pat| url.find(pat).map(|pos| pos + pat.len()))
        .min()
    else {
        return url.to_string();
    };
    let tail = &url[value_start..];
    match tail.find('&') {
        Some(amp) => format!("{}***{}", &url[..value_start], &tail[amp..]),
        None => format!("{}***", &url[..value_start]),
    }
}

/// 解析工作台端口，保留显式的随机端口 0。
fn parse_port(args: &[String]) -> Result<Option<u16>, String> {
    let mut port = None;
    let mut index = 0;
    while index < args.len() {
        if args[index] == "--port" {
            let value = args.get(index + 1).ok_or("缺少端口号，请在 --port 后填写 0 到 65535 的数字。")?;
            port = Some(value.parse().map_err(|_| "端口号无效，请在 --port 后填写 0 到 65535 的数字。")?);
            index += 2;
            continue;
        }
        index += 1;
    }
    Ok(port)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    log_debug("=== tianshell main() started ===");

    #[cfg(target_os = "windows")]
    unsafe {
        init_windows_session_and_app_id();
    }

    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--help" || arg == "-h" || arg == "help") {
        #[cfg(target_os = "windows")]
        unsafe {
            extern "system" {
                fn AttachConsole(dwProcessId: u32) -> i32;
            }
            AttachConsole(0xFFFFFFFF);
        }
        print!("{}", help_text());
        let _ = std::io::Write::flush(&mut std::io::stdout());
        return Ok(());
    }
    let serve_only = args.iter().any(|arg| arg == "serve" || arg == "--serve" || arg == "--no-window");
    let no_open = args.iter().any(|arg| arg == "--no-open");

    #[cfg(target_os = "windows")]
    if !serve_only {
        if activate_existing_window() {
            log_debug("activate_existing_window returned true, exiting main");
            return Ok(());
        }
    }
    log_debug("start_workbench starting");
    let port = parse_port(&args)?;
    let running = match start_workbench(ServerOptions {
        data_dir: None,
        port,
        open_browser: false,
    }) {
        Ok(r) => {
            log_debug(&format!("start_workbench OK, url: {}", redact_url_token(&r.url)));
            r
        }
        Err(err) => {
            log_debug(&format!("start_workbench FAILED: {}", err));
            if !serve_only {
                show_error_dialog(
                    "TianShell 启动失败",
                    &format!("工作台无法启动：{err}\n\n如因端口被占用，请关闭冲突程序或通过 --port 指定端口。"),
                );
            }
            return Err(err.into());
        }
    };
    eprintln!("{}", banner(&running));
    let use_window = cfg!(feature = "desktop") && !serve_only;
    log_debug(&format!("use_window: {}", use_window));
    if use_window {
        #[cfg(feature = "desktop")]
        {
            if let Err(err) = run_window(&running.url, &running.desktop_grant, running.port) {
                log_debug(&format!("run_window returned Err: {}", err));
                eprintln!("原生窗口没有打开：{err}");
                eprintln!("可以改用浏览器打开上面的地址。");
                if !no_open {
                    open_browser(&running.url);
                }
                wait_for_ctrl_c();
            } else {
                log_debug("run_window exited Ok(())");
            }
        }
    } else {
        if !no_open {
            open_browser(&running.url);
        }
        wait_for_ctrl_c();
    }
    Ok(())
}

fn help_text() -> String {
    format!(
        "\
TianShell {version}

用法:
  tianshell                  打开桌面工作台（默认带原生窗口）
  tianshell serve            只在浏览器中打开，不创建原生窗口
  tianshell --no-window      同 serve
  tianshell --no-open        不自动打开浏览器
  tianshell --port <端口>    指定监听端口，默认 53921（默认端口不可用时自动改用系统分配的可用端口）
  tianshell --help           显示这份说明并退出，不启动工作台

工作台只监听 127.0.0.1。MCP 随工作台一起启动。
说明见 docs/mcp.md。令牌不会写在启动日志里。
",
        version = VERSION
    )
}

fn banner(running: &tianshell_core::http_server::RunningServer) -> String {
    format!(
        "TianShell {version} 工作台已启动（Rust，不需要 Node.js）\n界面  http://127.0.0.1:{port}/ （直接打开时需输入本地令牌，或通过托盘「在浏览器中打开」免输进入）\nMCP   {mcp}   Streamable HTTP，随工作台自动启动\nSSE   {sse}   旧版 HTTP+SSE\n数据  {data}\n连接  打开界面后点左下角「连接 MCP」。令牌保存在数据目录 runtime.json，不写在这行日志里。\n说明  docs/mcp.md",
        version = VERSION,
        port = running.port,
        mcp = running.mcp_url,
        sse = running.sse_url,
        data = running.data_dir.display()
    )
}

#[cfg(target_os = "windows")]
unsafe fn init_windows_session_and_app_id() {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    extern "system" {
        fn SetCurrentProcessExplicitAppUserModelID(AppID: *const u16) -> i32;
    }

    let app_id: Vec<u16> = OsStr::new("TianShell.Workbench.Desktop.0.0.1")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let _ = SetCurrentProcessExplicitAppUserModelID(app_id.as_ptr());
}

fn open_browser(url: &str) {
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd").args(["/c", "start", "", url]).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

fn wait_for_ctrl_c() {
    let (tx, rx) = std::sync::mpsc::channel();
    if ctrlc::set_handler(move || {
        let _ = tx.send(());
    })
    .is_err()
    {
        loop {
            std::thread::sleep(Duration::from_secs(3600));
        }
    }
    let _ = rx.recv();
}

#[cfg(feature = "desktop")]
#[derive(Debug, Clone, Copy)]
enum AppWindowEvent {
    ShowAndFocus,
    Minimize,
    Maximize,
    Close,
    Quit,
    Drag,
}

#[cfg(feature = "desktop")]
#[cfg(target_os = "windows")]
use std::sync::Mutex;

#[cfg(feature = "desktop")]
#[cfg(target_os = "windows")]
static GLOBAL_PROXY: Mutex<Option<tao::event_loop::EventLoopProxy<AppWindowEvent>>> = Mutex::new(None);
#[cfg(feature = "desktop")]
#[cfg(target_os = "windows")]
static GLOBAL_URL: Mutex<String> = Mutex::new(String::new());
#[cfg(feature = "desktop")]
#[cfg(target_os = "windows")]
static GLOBAL_WINDOW_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

#[cfg(target_os = "windows")]
unsafe fn force_foreground_window(hwnd: isize) {
    if hwnd == 0 {
        return;
    }
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hWnd: isize, lpdwProcessId: *mut u32) -> u32;
        fn GetCurrentThreadId() -> u32;
        fn AttachThreadInput(idAttach: u32, idAttachTo: u32, fAttach: i32) -> i32;
        fn ShowWindow(hWnd: isize, nCmdShow: i32) -> i32;
        fn SetWindowPos(hWnd: isize, hWndInsertAfter: isize, X: i32, Y: i32, cx: i32, cy: i32, uFlags: u32) -> i32;
        fn BringWindowToTop(hWnd: isize) -> i32;
        fn SetForegroundWindow(hWnd: isize) -> i32;
        fn SwitchToThisWindow(hWnd: isize, fAltTab: i32);
        fn AllowSetForegroundWindow(dwProcessId: u32) -> i32;
    }

    let _ = AllowSetForegroundWindow(0xFFFFFFFF); // ASFW_ANY

    let h_fore = GetForegroundWindow();
    let fore_thread = if h_fore != 0 {
        GetWindowThreadProcessId(h_fore, std::ptr::null_mut())
    } else {
        0
    };
    let cur_thread = GetCurrentThreadId();

    if fore_thread != 0 && fore_thread != cur_thread {
        AttachThreadInput(cur_thread, fore_thread, 1);
        ShowWindow(hwnd, 9); // SW_RESTORE
        ShowWindow(hwnd, 5); // SW_SHOW
        SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0003); // HWND_TOPMOST, SWP_NOMOVE | SWP_NOSIZE
        SetWindowPos(hwnd, -2, 0, 0, 0, 0, 0x0003); // HWND_NOTOPMOST, SWP_NOMOVE | SWP_NOSIZE
        BringWindowToTop(hwnd);
        SetForegroundWindow(hwnd);
        SwitchToThisWindow(hwnd, 1);
        AttachThreadInput(cur_thread, fore_thread, 0);
    } else {
        ShowWindow(hwnd, 9); // SW_RESTORE
        ShowWindow(hwnd, 5); // SW_SHOW
        SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0003);
        SetWindowPos(hwnd, -2, 0, 0, 0, 0, 0x0003);
        BringWindowToTop(hwnd);
        SetForegroundWindow(hwnd);
        SwitchToThisWindow(hwnd, 1);
    }
}

#[cfg(feature = "desktop")]
fn run_window(url: &str, grant: &str, port: u16) -> Result<(), Box<dyn std::error::Error>> {
    use tao::dpi::LogicalSize;
    use tao::event::{Event, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoopBuilder};
    use tao::window::WindowBuilder;
    use wry::WebViewBuilder;

    let event_loop = EventLoopBuilder::<AppWindowEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    #[cfg(target_os = "windows")]
    {
        *GLOBAL_PROXY.lock().unwrap() = Some(proxy.clone());
        *GLOBAL_URL.lock().unwrap() = url.to_string();
    }

    let mut window_builder = WindowBuilder::new()
        .with_title("TianShell · 全功能终端工作台")
        .with_inner_size(LogicalSize::new(1280.0, 800.0))
        .with_min_inner_size(LogicalSize::new(960.0, 600.0))
        .with_decorations(false)
        .with_resizable(true);

    // 注入应用图标 (Windows 任务栏与 Alt+Tab 即时生效)
    {
        use tao::window::Icon;
        use tianshell_core::icon_data::{ICON_32_HEIGHT, ICON_32_RGBA, ICON_32_WIDTH};
        if let Ok(icon) = Icon::from_rgba(ICON_32_RGBA.to_vec(), ICON_32_WIDTH, ICON_32_HEIGHT) {
            window_builder = window_builder.with_window_icon(Some(icon));
        }
    }

    #[cfg(target_os = "windows")]
    {
        use tao::platform::windows::WindowBuilderExtWindows;
        window_builder = window_builder.with_undecorated_shadow(true);
    }

    log_debug("run_window: calling window_builder.build");
    let window = match window_builder.build(&event_loop) {
        Ok(w) => {
            log_debug("run_window: window_builder.build SUCCESS");
            w
        }
        Err(e) => {
            log_debug(&format!("run_window: window_builder.build FAILED: {}", e));
            return Err(e.into());
        }
    };

    #[cfg(target_os = "windows")]
    unsafe {
        use tao::platform::windows::WindowExtWindows;
        let hwnd = window.hwnd() as isize;
        GLOBAL_WINDOW_HWND.store(hwnd, std::sync::atomic::Ordering::SeqCst);
        extern "system" {
            fn GetWindowLongW(hWnd: isize, nIndex: i32) -> i32;
            fn SetWindowLongW(hWnd: isize, nIndex: i32, dwNewLong: i32) -> i32;
            fn SetWindowPos(hWnd: isize, hWndInsertAfter: isize, X: i32, Y: i32, cx: i32, cy: i32, uFlags: u32) -> i32;
        }
        let ex_style = GetWindowLongW(hwnd, -20);
        let new_ex_style = (ex_style | 0x00040000) & !0x00000080;
        SetWindowLongW(hwnd, -20, new_ex_style);
        SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0027);
        force_foreground_window(hwnd);
        log_debug(&format!("run_window: hwnd=0x{:x} configured and shown", hwnd));

        // 挂载 Windows 系统托盘（通过独立后台常驻线程，确保桌面边界完全隔离且稳定运行）
        spawn_tray_thread(proxy.clone(), url.to_string());
    }

    log_debug("run_window: calling WebViewBuilder.build");
    let webview_dir = resolve_webview_data_dir(
        std::env::var("TIANSHELL_HOME").ok().as_deref(),
        std::env::var("LOCALAPPDATA").ok().as_deref(),
        std::env::var("APPDATA").ok().as_deref(),
    );
    if let Some(dir) = &webview_dir {
        let _ = std::fs::create_dir_all(dir);
    }
    let mut web_context = wry::WebContext::new(webview_dir);
    let _webview = match WebViewBuilder::with_web_context(&mut web_context)
        // 只向当前工作台顶层页面提供授权，浏览器链接和 MCP 配置均不携带此值。
        .with_initialization_script(&format!(
            "if(window===top && location.origin==='http://127.0.0.1:{port}' && location.pathname==='/') window.__TIANSHELL_DESKTOP__='{grant}';"
        ))
        .with_url(url)
        .with_ipc_handler(move |req| {
            let msg = req.body().trim();
            match msg {
                "min" => {
                    let _ = proxy.send_event(AppWindowEvent::Minimize);
                }
                "max" => {
                    let _ = proxy.send_event(AppWindowEvent::Maximize);
                }
                "close" => {
                    let _ = proxy.send_event(AppWindowEvent::Close);
                }
                "drag" => {
                    let _ = proxy.send_event(AppWindowEvent::Drag);
                }
                _ => {}
            }
        })
        .build(&window) {
        Ok(wv) => {
            log_debug("run_window: WebViewBuilder.build SUCCESS");
            wv
        }
        Err(e) => {
            log_debug(&format!("run_window: WebViewBuilder.build FAILED: {}", e));
            return Err(e.into());
        }
    };

    log_debug("WebViewBuilder built successfully, entering event_loop.run");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                log_debug("Event: CloseRequested -> Exiting");
                #[cfg(target_os = "windows")]
                unsafe {
                    remove_tray_icon();
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::WindowEvent {
                event: WindowEvent::Destroyed,
                ..
            } => {
                log_debug("Event: WindowDestroyed -> Exiting");
                #[cfg(target_os = "windows")]
                unsafe {
                    remove_tray_icon();
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(AppWindowEvent::ShowAndFocus) => {
                log_debug("Event: ShowAndFocus received");
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
                #[cfg(target_os = "windows")]
                unsafe {
                    use tao::platform::windows::WindowExtWindows;
                    let hwnd = window.hwnd() as isize;
                    force_foreground_window(hwnd);
                    log_debug(&format!("ShowAndFocus: restored hwnd=0x{:x}", hwnd));
                }
            }
            Event::UserEvent(AppWindowEvent::Minimize) => {
                window.set_minimized(true);
            }
            Event::UserEvent(AppWindowEvent::Maximize) => {
                window.set_maximized(!window.is_maximized());
            }
            Event::UserEvent(AppWindowEvent::Close) => {
                // 点击右上角 ✕ 隐藏到系统托盘（后台常驻），通过托盘菜单「彻底退出」
                window.set_visible(false);
                #[cfg(target_os = "windows")]
                unsafe {
                    use tao::platform::windows::WindowExtWindows;
                    let hwnd = window.hwnd() as isize;
                    extern "system" {
                        fn ShowWindow(hWnd: isize, nCmdShow: i32) -> i32;
                    }
                    ShowWindow(hwnd, 0); // SW_HIDE
                }
            }
            Event::UserEvent(AppWindowEvent::Quit) => {
                #[cfg(target_os = "windows")]
                unsafe {
                    remove_tray_icon();
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(AppWindowEvent::Drag) => {
                let _ = window.drag_window();
            }
            Event::LoopDestroyed => {
                log_debug("Event: LoopDestroyed");
                #[cfg(target_os = "windows")]
                unsafe {
                    remove_tray_icon();
                }
            }
            _ => {}
        }
    });
}

#[cfg(target_os = "windows")]
fn activate_existing_window() -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn FindWindowW(lpClassName: *const u16, lpWindowName: *const u16) -> isize;
    }

    let titles = [
        "TianShell · 全功能终端工作台",
        "TianShell",
    ];

    for t in titles {
        let title: Vec<u16> = OsStr::new(t)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        unsafe {
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if hwnd != 0 {
                force_foreground_window(hwnd);
                return true;
            }
        }
    }
    false
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIM_ADD: u32 = 0x00000000;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIM_DELETE: u32 = 0x00000002;

#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIF_MESSAGE: u32 = 0x00000001;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIF_ICON: u32 = 0x00000002;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIF_TIP: u32 = 0x00000004;

#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_APP: u32 = 0x8000;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_TRAY_CALLBACK: u32 = WM_APP + 42;

#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIN_SELECT: u32 = 0x0400;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const NIN_KEYSELECT: u32 = 0x0401;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_CONTEXTMENU: u32 = 0x007B;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_LBUTTONUP: u32 = 0x0202;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_LBUTTONDBLCLK: u32 = 0x0203;
#[cfg(all(target_os = "windows", feature = "desktop"))]
const WM_RBUTTONUP: u32 = 0x0205;

#[cfg(all(target_os = "windows", feature = "desktop"))]
#[repr(C)]
struct NOTIFYICONDATAW {
    cb_size: u32,
    hwnd: isize,
    u_id: u32,
    u_flags: u32,
    u_callback_message: u32,
    h_icon: isize,
    sz_tip: [u16; 128],
    dw_state: u32,
    dw_state_mask: u32,
    sz_info: [u16; 256],
    u_timeout_or_version: u32,
    sz_info_title: [u16; 64],
    dw_info_flags: u32,
    guid_item: [u8; 16],
    h_balloon_icon: isize,
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
#[repr(C)]
struct POINT {
    x: i32,
    y: i32,
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
#[repr(C)]
struct WNDCLASSW {
    style: u32,
    lpfn_wnd_proc: unsafe extern "system" fn(isize, u32, usize, isize) -> isize,
    cb_cls_extra: i32,
    cb_wnd_extra: i32,
    h_instance: isize,
    h_icon: isize,
    h_cursor: isize,
    hbr_background: isize,
    lpsz_menu_name: *const u16,
    lpsz_class_name: *const u16,
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
static TRAY_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
#[cfg(all(target_os = "windows", feature = "desktop"))]
static GLOBAL_NID: Mutex<Option<NOTIFYICONDATAW>> = Mutex::new(None);
#[cfg(all(target_os = "windows", feature = "desktop"))]
static WM_TASKBAR_CREATED: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

#[cfg(all(target_os = "windows", feature = "desktop"))]
fn spawn_tray_thread(proxy: tao::event_loop::EventLoopProxy<AppWindowEvent>, url: String) {
    let _ = std::thread::Builder::new()
        .name("tianshell-tray".into())
        .spawn(move || unsafe {
            tray_thread_main(proxy, url);
        });
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn tray_thread_main(_proxy: tao::event_loop::EventLoopProxy<AppWindowEvent>, _url: String) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn OpenDesktopW(lpszDesktop: *const u16, dwFlags: u32, fInherit: i32, dwDesiredAccess: u32) -> isize;
        fn SetThreadDesktop(hDesktop: isize) -> i32;
        fn CloseDesktop(hDesktop: isize) -> i32;
        fn GetMessageW(lpMsg: *mut MSG, hWnd: isize, wMsgFilterMin: u32, wMsgFilterMax: u32) -> i32;
        fn TranslateMessage(lpMsg: *const MSG) -> i32;
        fn DispatchMessageW(lpMsg: *const MSG) -> isize;
    }

    #[repr(C)]
    struct MSG {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt_x: i32,
        pt_y: i32,
    }

    let desk_name: Vec<u16> = OsStr::new("default").encode_wide().chain(std::iter::once(0)).collect();
    let h_desk = OpenDesktopW(desk_name.as_ptr(), 0, 0, 0x02000000 /* MAXIMUM_ALLOWED */ | 0x000F01FF);
    if h_desk != 0 {
        let _ = SetThreadDesktop(h_desk);
    }

    let tray_hwnd = create_tray_window();
    TRAY_HWND.store(tray_hwnd, std::sync::atomic::Ordering::SeqCst);
    setup_tray_icon(tray_hwnd);

    log_debug("tray_thread_main: entering message loop");
    let mut msg: MSG = std::mem::zeroed();
    loop {
        let ret = GetMessageW(&mut msg, 0, 0, 0);
        if ret <= 0 {
            log_debug(&format!("tray_thread_main: GetMessageW returned {}", ret));
            break;
        }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    log_debug("tray_thread_main: message loop exited");

    remove_tray_icon();
    if h_desk != 0 {
        CloseDesktop(h_desk);
    }
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn create_tray_window() -> isize {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn RegisterClassW(lpWndClass: *const WNDCLASSW) -> u16;
        fn CreateWindowExW(
            dwExStyle: u32,
            lpClassName: *const u16,
            lpWindowName: *const u16,
            dwStyle: u32,
            X: i32,
            Y: i32,
            nWidth: i32,
            nHeight: i32,
            hWndParent: isize,
            hMenu: isize,
            hInstance: isize,
            lpParam: *mut std::ffi::c_void,
        ) -> isize;
        fn GetModuleHandleW(lpModuleName: *const u16) -> isize;
    }

    let cls_name: Vec<u16> = OsStr::new("TianShellTrayHiddenClass")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let h_instance = GetModuleHandleW(std::ptr::null());
    let wc = WNDCLASSW {
        style: 0,
        lpfn_wnd_proc: tray_wnd_proc,
        cb_cls_extra: 0,
        cb_wnd_extra: 0,
        h_instance,
        h_icon: 0,
        h_cursor: 0,
        hbr_background: 0,
        lpsz_menu_name: std::ptr::null(),
        lpsz_class_name: cls_name.as_ptr(),
    };
    RegisterClassW(&wc);

    CreateWindowExW(
        0,
        cls_name.as_ptr(),
        cls_name.as_ptr(),
        0x80000000 /* WS_POPUP */,
        0, 0, 0, 0,
        0, 0, h_instance,
        std::ptr::null_mut(),
    )
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe extern "system" fn tray_wnd_proc(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize {
    extern "system" {
        fn DefWindowProcW(hWnd: isize, Msg: u32, wParam: usize, lParam: isize) -> isize;
    }

    let taskbar_created = WM_TASKBAR_CREATED.load(std::sync::atomic::Ordering::SeqCst);
    if taskbar_created != 0 && msg == taskbar_created {
        setup_tray_icon(hwnd);
        return 0;
    }

    if msg == WM_TRAY_CALLBACK {
        let event_code = (lparam & 0xFFFF) as u32;
        log_debug(&format!("tray_wnd_proc: WM_TRAY_CALLBACK event_code=0x{:04x}", event_code));
        if event_code == NIN_SELECT || event_code == NIN_KEYSELECT || event_code == WM_LBUTTONUP || event_code == WM_LBUTTONDBLCLK {
            // 点击/双击/回车激活托盘图标 -> 唤醒置顶窗口
            log_debug("tray_wnd_proc: activation event -> sending ShowAndFocus");
            let main_hwnd = GLOBAL_WINDOW_HWND.load(std::sync::atomic::Ordering::SeqCst);
            if main_hwnd != 0 {
                force_foreground_window(main_hwnd);
            }
            if let Some(proxy) = GLOBAL_PROXY.lock().unwrap().as_ref() {
                let _ = proxy.send_event(AppWindowEvent::ShowAndFocus);
            }
            return 0;
        } else if event_code == WM_CONTEXTMENU || event_code == WM_RBUTTONUP {
            // 右键托盘图标 -> 弹出右键托盘菜单
            log_debug("tray_wnd_proc: context menu event -> showing popup menu");
            let url = GLOBAL_URL.lock().unwrap().clone();
            show_tray_popup_menu(hwnd, &url);
            return 0;
        }
    } else if msg == 0x0002 {
        // WM_DESTROY
        remove_tray_icon();
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn show_tray_popup_menu(hwnd: isize, url: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn CreatePopupMenu() -> isize;
        fn DestroyMenu(hMenu: isize) -> i32;
        fn AppendMenuW(hMenu: isize, uFlags: u32, uIDNewItem: usize, lpNewItem: *const u16) -> i32;
        fn TrackPopupMenu(hMenu: isize, uFlags: u32, x: i32, y: i32, nReserved: i32, hWnd: isize, prcRect: *const std::ffi::c_void) -> i32;
        fn GetCursorPos(lpPoint: *mut POINT) -> i32;
        fn SetForegroundWindow(hWnd: isize) -> i32;
        fn PostMessageW(hWnd: isize, Msg: u32, wParam: usize, lParam: isize) -> i32;
        fn SetMenuDefaultItem(hMenu: isize, uItem: u32, fByPos: u32) -> i32;
    }

    let hmenu = CreatePopupMenu();
    if hmenu == 0 {
        return;
    }

    let to_wide = |s: &str| -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    };

    let title_show = to_wide("显示工作台");
    let title_browser = to_wide("在浏览器中打开");
    let title_exit = to_wide("彻底退出 TianShell");

    // 0 = MF_STRING, 0x0800 = MF_SEPARATOR
    AppendMenuW(hmenu, 0, 101, title_show.as_ptr());
    AppendMenuW(hmenu, 0, 102, title_browser.as_ptr());
    AppendMenuW(hmenu, 0x0800, 0, std::ptr::null());
    AppendMenuW(hmenu, 0, 103, title_exit.as_ptr());

    // 粗体默认项
    SetMenuDefaultItem(hmenu, 101, 0);

    let mut pt = POINT { x: 0, y: 0 };
    GetCursorPos(&mut pt);

    // 必须在 TrackPopupMenu 之前调用 SetForegroundWindow，否则点击外部无法取消菜单
    SetForegroundWindow(hwnd);

    // 0x0100 = TPM_RETURNCMD, 0x0002 = TPM_RIGHTBUTTON
    let cmd = TrackPopupMenu(hmenu, 0x0102, pt.x, pt.y, 0, hwnd, std::ptr::null());
    PostMessageW(hwnd, 0, 0, 0);
    DestroyMenu(hmenu);

    match cmd {
        101 => {
            log_debug("tray_menu: item 101 selected (ShowAndFocus)");
            let main_hwnd = GLOBAL_WINDOW_HWND.load(std::sync::atomic::Ordering::SeqCst);
            if main_hwnd != 0 {
                force_foreground_window(main_hwnd);
            }
            if let Some(proxy) = GLOBAL_PROXY.lock().unwrap().as_ref() {
                let _ = proxy.send_event(AppWindowEvent::ShowAndFocus);
            }
        }
        102 => {
            log_debug("tray_menu: item 102 selected (open_browser)");
            open_browser(url);
        }
        103 => {
            log_debug("tray_menu: item 103 selected (Quit)");
            if let Some(proxy) = GLOBAL_PROXY.lock().unwrap().as_ref() {
                let _ = proxy.send_event(AppWindowEvent::Quit);
            }
        }
        _ => {}
    }
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn setup_tray_icon(hwnd: isize) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn Shell_NotifyIconW(dwMessage: u32, lpData: *const NOTIFYICONDATAW) -> i32;
        fn RegisterWindowMessageW(lpString: *const u16) -> u32;
    }

    let h_icon = get_or_create_app_icon(hwnd);

    let mut nid = NOTIFYICONDATAW {
        cb_size: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
        hwnd,
        u_id: 1001,
        u_flags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
        u_callback_message: WM_TRAY_CALLBACK,
        h_icon,
        sz_tip: [0u16; 128],
        dw_state: 0,
        dw_state_mask: 0,
        sz_info: [0u16; 256],
        u_timeout_or_version: 0,
        sz_info_title: [0u16; 64],
        dw_info_flags: 0,
        guid_item: [0u8; 16],
        h_balloon_icon: 0,
    };

    let tip = "TianShell · 全功能终端工作台";
    let tip_wide: Vec<u16> = OsStr::new(tip).encode_wide().collect();
    for (i, &c) in tip_wide.iter().enumerate().take(127) {
        nid.sz_tip[i] = c;
    }

    let mut success = false;
    for _ in 0..3 {
        nid.cb_size = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        if Shell_NotifyIconW(NIM_ADD, &nid) != 0 {
            success = true;
            break;
        }
        nid.cb_size = 968; // NOTIFYICONDATAW_V3_SIZE
        if Shell_NotifyIconW(NIM_ADD, &nid) != 0 {
            success = true;
            break;
        }
        nid.cb_size = 952; // NOTIFYICONDATAW_V2_SIZE
        if Shell_NotifyIconW(NIM_ADD, &nid) != 0 {
            success = true;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }

    if success {
        nid.u_timeout_or_version = 4; // NOTIFYICON_VERSION_4
        let _ = Shell_NotifyIconW(0x00000004 /* NIM_SETVERSION */, &nid);
    }

    if let Ok(appdata) = std::env::var("APPDATA") {
        let dir = std::path::PathBuf::from(appdata).join("tianshell");
        let _ = std::fs::create_dir_all(&dir);
        let log_path = dir.join("tray.log");
        let msg = format!("setup_tray_icon: success={}, cb_size={}, hwnd={:x}, icon={:x}\n", success, nid.cb_size, hwnd, h_icon);
        let _ = std::fs::write(log_path, msg);
    }

    *GLOBAL_NID.lock().unwrap() = Some(nid);

    let taskbar_name: Vec<u16> = OsStr::new("TaskbarCreated").encode_wide().chain(std::iter::once(0)).collect();
    let taskbar_msg = RegisterWindowMessageW(taskbar_name.as_ptr());
    WM_TASKBAR_CREATED.store(taskbar_msg, std::sync::atomic::Ordering::SeqCst);
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn remove_tray_icon() {
    log_debug("remove_tray_icon called");
    extern "system" {
        fn Shell_NotifyIconW(dwMessage: u32, lpData: *const NOTIFYICONDATAW) -> i32;
        fn DestroyWindow(hWnd: isize) -> i32;
    }
    if let Some(nid) = GLOBAL_NID.lock().unwrap().take() {
        Shell_NotifyIconW(NIM_DELETE, &nid);
    }
    let tray_hwnd = TRAY_HWND.swap(0, std::sync::atomic::Ordering::SeqCst);
    if tray_hwnd != 0 {
        DestroyWindow(tray_hwnd);
    }
}

#[cfg(all(target_os = "windows", feature = "desktop"))]
unsafe fn get_or_create_app_icon(hwnd: isize) -> isize {
    extern "system" {
        fn SendMessageW(hWnd: isize, Msg: u32, wParam: usize, lParam: isize) -> isize;
        fn GetClassLongPtrW(hWnd: isize, nIndex: i32) -> isize;
        fn GetDC(hWnd: isize) -> isize;
        fn ReleaseDC(hWnd: isize, hDC: isize) -> i32;
        fn CreateDIBSection(hdc: isize, pbmi: *const BITMAPINFOHEADER, usage: u32, ppvBits: *mut *mut u8, hSection: isize, offset: u32) -> isize;
        fn CreateBitmap(nWidth: i32, nHeight: i32, nPlanes: u32, nBitCount: u32, lpBits: *const u8) -> isize;
        fn CreateIconIndirect(piconinfo: *const ICONINFO) -> isize;
        fn DeleteObject(ho: isize) -> i32;
        fn LoadIconW(hInstance: isize, lpIconName: *const u16) -> isize;
    }

    #[repr(C)]
    struct BITMAPINFOHEADER {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_xpels_per_meter: i32,
        bi_ypels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct ICONINFO {
        f_icon: i32,
        x_hotspot: u32,
        y_hotspot: u32,
        hbm_mask: isize,
        hbm_color: isize,
    }

    let h = SendMessageW(hwnd, 0x007F /* WM_GETICON */, 0 /* ICON_SMALL */, 0);
    if h != 0 {
        return h;
    }
    let h = SendMessageW(hwnd, 0x007F, 1 /* ICON_BIG */, 0);
    if h != 0 {
        return h;
    }
    let h = GetClassLongPtrW(hwnd, -14 /* GCLP_HICON */);
    if h != 0 {
        return h;
    }

    use tianshell_core::icon_data::{ICON_32_HEIGHT, ICON_32_RGBA, ICON_32_WIDTH};
    let width = ICON_32_WIDTH as i32;
    let height = ICON_32_HEIGHT as i32;

    let bmi = BITMAPINFOHEADER {
        bi_size: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        bi_width: width,
        bi_height: -height, // top-down DIB
        bi_planes: 1,
        bi_bit_count: 32,
        bi_compression: 0, // BI_RGB
        bi_size_image: (width * height * 4) as u32,
        bi_xpels_per_meter: 0,
        bi_ypels_per_meter: 0,
        bi_clr_used: 0,
        bi_clr_important: 0,
    };

    let mut bits: *mut u8 = std::ptr::null_mut();
    let hdc = GetDC(0);
    let hbm_color = CreateDIBSection(hdc, &bmi, 0, &mut bits, 0, 0);
    ReleaseDC(0, hdc);

    if hbm_color != 0 && !bits.is_null() {
        for (i, chunk) in ICON_32_RGBA.chunks_exact(4).enumerate() {
            let r = chunk[0];
            let g = chunk[1];
            let b = chunk[2];
            let a = chunk[3];
            let offset = i * 4;
            std::ptr::write(bits.add(offset), b);
            std::ptr::write(bits.add(offset + 1), g);
            std::ptr::write(bits.add(offset + 2), r);
            std::ptr::write(bits.add(offset + 3), a);
        }

        let hbm_mask = CreateBitmap(width, height, 1, 1, std::ptr::null());
        let info = ICONINFO {
            f_icon: 1,
            x_hotspot: 0,
            y_hotspot: 0,
            hbm_mask,
            hbm_color,
        };

        let icon = CreateIconIndirect(&info);
        DeleteObject(hbm_color);
        DeleteObject(hbm_mask);
        if icon != 0 {
            return icon;
        }
    }

    LoadIconW(0, 32512 as *const u16)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_port_is_never_ignored() {
        assert!(parse_port(&["--port".into(), "70000".into()]).is_err());
        assert!(parse_port(&["--port".into()]).is_err());
        assert_eq!(parse_port(&["--port".into(), "0".into()]).unwrap(), Some(0));
    }

    #[test]
    fn redact_url_token_masks_only_exact_token_query_param() {
        assert_eq!(
            redact_url_token("http://127.0.0.1:8080/?token=secret123"),
            "http://127.0.0.1:8080/?token=***"
        );
        assert_eq!(
            redact_url_token("http://127.0.0.1:8080/?mytoken=keep&token=secret123&tab=1"),
            "http://127.0.0.1:8080/?mytoken=keep&token=***&tab=1"
        );
        assert_eq!(
            redact_url_token("http://127.0.0.1:8080/health"),
            "http://127.0.0.1:8080/health"
        );
    }

    #[test]
    fn debug_log_dir_and_rotation_work() {
        let dir = tempfile::tempdir().unwrap();
        let chosen = resolve_debug_log_dir(Some(dir.path().to_str().unwrap()), Some("C:\\ignored"));
        assert_eq!(chosen, Some(dir.path().to_path_buf()));
        assert_eq!(
            resolve_webview_data_dir(Some("D:\\portable"), Some("C:\\Local"), Some("C:\\App")),
            Some(std::path::PathBuf::from("D:\\portable").join("WebView2"))
        );
        assert_eq!(
            resolve_webview_data_dir(None, Some("C:\\Local"), Some("C:\\App")),
            Some(std::path::PathBuf::from("C:\\Local").join("TianShell").join("WebView2"))
        );

        let log_path = dir.path().join("debug.log");
        std::fs::write(&log_path, vec![b'x'; 64]).unwrap();
        rotate_log_if_oversized(&log_path, 32);
        assert!(!log_path.exists(), "oversized debug.log should be rotated");
        assert!(dir.path().join("debug.log.old").exists(), "rotated backup should exist");
    }
}
