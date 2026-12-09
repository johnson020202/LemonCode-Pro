//! LemonCode Pro v6.0 — Native Windows x64 Desktop Launcher (Zero Electron Bloat!)
//! 1. Starts bundled single-file runtime (`entry-http.mjs`) + `lemoncode-turbo.exe` hidden (`CREATE_NO_WINDOW`)
//! 2. Polls `127.0.0.1:31230` until ready (<20ms)
//! 3. Launches chromeless Microsoft Edge WebView2 App Window (`--app=http://127.0.0.1:31230/?desktop=1`)

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::time::Duration;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

const GATEWAY_PORT: u16 = 31230;
const UPSTREAM_PORT: u16 = 31231;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn resolve_node_exe(exe_dir: &PathBuf) -> PathBuf {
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

    if TcpStream::connect(("127.0.0.1", UPSTREAM_PORT)).is_err() && entry_mjs.exists() {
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

    if TcpStream::connect(("127.0.0.1", GATEWAY_PORT)).is_err() && turbo_exe.exists() {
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

    for _ in 0..150 {
        if TcpStream::connect(("127.0.0.1", UPSTREAM_PORT)).is_ok()
            && TcpStream::connect(("127.0.0.1", GATEWAY_PORT)).is_ok()
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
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
        let _ = fb.status();
        if let Some(mut c) = turbo_child.take() {
            let _ = c.wait();
        }
        if let Some(mut s) = server_child.take() {
            let _ = s.kill();
        }
        return;
    }

    if let Some(mut c) = turbo_child {
        let _ = c.kill();
    }
    if let Some(mut s) = server_child {
        let _ = s.kill();
    }
}
