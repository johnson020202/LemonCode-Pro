//! LemonCode Pro v6.0 — Native Windows x64 Desktop Launcher (Zero Electron Bloat!)
//! 1. Starts bundled single-file runtime (`entry-http.mjs`) + `lemoncode-turbo.exe` hidden (`CREATE_NO_WINDOW`)
//! 2. Waits for an HTTP 200 from the UI served through the local gateway
//! 3. Launches chromeless Microsoft Edge App Window (`--app=http://127.0.0.1:31230/?desktop=1`)

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

const GATEWAY_PORT: u16 = 31230;
const UPSTREAM_PORT: u16 = 31231;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn resolve_node_exe(exe_dir: &Path) -> PathBuf {
    let candidates = [
        exe_dir.join("node.exe"),
        PathBuf::from(r"C:\Program Files\nodejs\node.exe"),
        PathBuf::from(r"C:\Program Files (x86)\nodejs\node.exe"),
    ];
    for c in candidates {
        if c.exists() {
            return c;
        }
    }
    PathBuf::from("node.exe")
}

fn wait_for_ui(address: SocketAddr, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return false;
        }
        // 只有网关实际能转发首页才打开窗口；TCP 端口监听时上游仍可能未启动。
        if probe_ui(address, remaining.min(Duration::from_millis(500))) {
            return true;
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        std::thread::sleep(remaining.min(Duration::from_millis(100)));
    }
}

fn probe_ui(address: SocketAddr, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    let Ok(mut stream) = TcpStream::connect_timeout(&address, timeout) else {
        return false;
    };
    let request = format!("GET /?desktop=1 HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n");
    if stream.set_write_timeout(Some(timeout)).is_err()
        || stream.write_all(request.as_bytes()).is_err()
    {
        return false;
    }
    let mut prefix = [0; 13];
    let mut received = 0;
    while received < prefix.len() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() || stream.set_read_timeout(Some(remaining)).is_err() {
            return false;
        }
        match stream.read(&mut prefix[received..]) {
            Ok(0) | Err(_) => return false,
            Ok(n) => received += n,
        }
    }
    matches!(&prefix, b"HTTP/1.1 200 " | b"HTTP/1.0 200 ")
}

fn stop_child(child: Option<Child>) {
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(target_os = "windows")]
fn show_startup_error(message: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(window: isize, text: *const u16, caption: *const u16, flags: u32) -> i32;
    }
    let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
    let caption: Vec<u16> = "LemonCode 启动失败".encode_utf16().chain(Some(0)).collect();
    // Windows GUI 子系统没有控制台，使用本地错误窗口显示启动失败。
    unsafe { MessageBoxW(0, text.as_ptr(), caption.as_ptr(), 0x10) };
}

#[cfg(not(target_os = "windows"))]
fn show_startup_error(message: &str) {
    eprintln!("{message}");
}

fn main() {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let runtime_dir = exe_dir.join("runtime");
    let entry_mjs = runtime_dir.join("entry-http.mjs");
    let www_dir = runtime_dir.join("www");
    let turbo_exe = exe_dir.join("lemoncode-turbo.exe");

    let mut server_child: Option<Child> = None;
    let mut turbo_child: Option<Child> = None;

    let pro_base_opt = std::env::var("USERPROFILE")
        .ok()
        .map(|u| PathBuf::from(u).join(".lemoncode-pro"));
    let default_ws_opt = pro_base_opt
        .as_ref()
        .map(|b| b.join(".lcode").join("workspace").join("default"));
    if let Some(ref ws) = default_ws_opt {
        let _ = std::fs::create_dir_all(ws);
    }

    let upstream = SocketAddr::from(([127, 0, 0, 1], UPSTREAM_PORT));
    let gateway = SocketAddr::from(([127, 0, 0, 1], GATEWAY_PORT));
    let connect_timeout = Duration::from_millis(250);
    if TcpStream::connect_timeout(&upstream, connect_timeout).is_err() && entry_mjs.exists() {
        let node_bin = resolve_node_exe(&exe_dir);
        let mut scmd = Command::new(node_bin);
        scmd.arg(&entry_mjs)
            .current_dir(default_ws_opt.as_ref().unwrap_or(&runtime_dir))
            .env("LCODE_SERVER_PORT", UPSTREAM_PORT.to_string())
            .env("LCODE_TURBO_PORT", GATEWAY_PORT.to_string())
            .env("LCODE_ANDROID_RUNTIME_ROOT", &runtime_dir)
            .env("LCODE_WEB_STATIC_ROOT", &www_dir);
        if let Some(ref pro_base) = pro_base_opt {
            scmd.env("LCODE_DATA_BASE_DIR", pro_base);
            scmd.env("LCODE_DESKTOP_HOME_DIR", pro_base);
        }
        if let Some(ref ws) = default_ws_opt {
            scmd.env("LCODE_SERVER_WORKSPACE", ws);
        }
        #[cfg(target_os = "windows")]
        scmd.creation_flags(CREATE_NO_WINDOW);
        server_child = scmd.spawn().ok();
    }

    if TcpStream::connect_timeout(&gateway, connect_timeout).is_err() && turbo_exe.exists() {
        let mut tcmd = Command::new(&turbo_exe);
        tcmd.args([
            "daemon",
            "--port",
            &GATEWAY_PORT.to_string(),
            "--upstream-port",
            &UPSTREAM_PORT.to_string(),
        ]);
        if let Some(ref pro_base) = pro_base_opt {
            tcmd.env("LCODE_DATA_BASE_DIR", pro_base);
        }
        #[cfg(target_os = "windows")]
        tcmd.creation_flags(CREATE_NO_WINDOW);
        turbo_child = tcmd.spawn().ok();
    }

    if !wait_for_ui(gateway, Duration::from_secs(15)) {
        stop_child(turbo_child);
        stop_child(server_child);
        show_startup_error("未能打开本地首页。请确认已安装 Node.js，安装包完整，且端口未被占用。");
        return;
    }

    let url = format!("http://127.0.0.1:{}/?desktop=1", GATEWAY_PORT);
    let browsers = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ];

    let mut launched = false;
    for b in browsers {
        if std::path::Path::new(b).exists() {
            let mut bcmd = Command::new(b);
            bcmd.args([
                &format!("--app={}", url),
                "--window-size=1440,920",
                "--disable-features=msEdgeSidebarV2",
            ]);
            if let Ok(mut proc) = bcmd.spawn() {
                launched = true;
                let _ = proc.wait();
                break;
            }
        }
    }

    if !launched {
        let mut fb = Command::new("cmd");
        fb.args(["/C", "start", "", &url]);
        #[cfg(target_os = "windows")]
        fb.creation_flags(CREATE_NO_WINDOW);
        if !fb.status().is_ok_and(|status| status.success()) {
            stop_child(turbo_child);
            stop_child(server_child);
            show_startup_error("无法打开浏览器。请安装 Microsoft Edge，或设置默认浏览器后重试。");
            return;
        }
        if let Some(mut c) = turbo_child.take() {
            let _ = c.wait();
        }
        if let Some(s) = server_child.take() {
            stop_child(Some(s));
        }
        return;
    }

    stop_child(turbo_child);
    stop_child(server_child);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn rejects_error_status_and_waits_for_ui() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            for status in ["502 Bad Gateway", "404 Not Found", "200 OK"] {
                let (mut stream, _) = listener.accept().unwrap();
                stream.set_read_timeout(Some(Duration::from_secs(1))).unwrap();
                let mut request = Vec::new();
                let mut byte = [0];
                while !request.ends_with(b"\r\n\r\n") {
                    stream.read_exact(&mut byte).unwrap();
                    request.push(byte[0]);
                }
                assert!(request.starts_with(b"GET /?desktop=1 HTTP/1.1\r\n"));
                write!(stream, "HTTP/1.1 {status}\r\nContent-Length: 0\r\n\r\n").unwrap();
            }
        });
        assert!(wait_for_ui(address, Duration::from_secs(2)));
        server.join().unwrap();
    }

    #[test]
    fn a_tcp_listener_without_http_is_not_ready() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        assert!(!probe_ui(listener.local_addr().unwrap(), Duration::from_millis(100)));
    }
}
