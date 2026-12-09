//! Real Cross-Platform Native Interactive PTY Terminal Manager:
//! - macOS & Windows: native POSIX PTY / Windows ConPTY via `portable-pty`
//! - Android (`aarch64-linux-android`): REAL Bionic POSIX `/dev/ptmx` (`posix_openpt`, `grantpt`,
//!   `unlockpt`, `ptsname_r`, `setsid`, `TIOCSCTTY`, `TIOCSWINSZ`) so `xterm.js` on Android gets a
//!   100% genuine controlling TTY with ANSI colors, `isatty() == 1`, `Ctrl+C`, and live resize!

use anyhow::{anyhow, Result};
use dashmap::DashMap;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::broadcast;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtyCreateResponse {
    pub id: String,
    pub pid: u32,
    pub shell: String,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PtyStreamEvent {
    pub id: String,
    pub kind: String, // "data" | "exit"
    pub data: String,
    pub exit_code: Option<i32>,
}

struct PtySession {
    writer: Mutex<Box<dyn Write + Send>>,
    #[cfg(not(target_os = "android"))]
    master: Mutex<Box<dyn portable_pty::MasterPty + Send>>,
    #[cfg(target_os = "android")]
    master_fd: i32,
    pid: u32,
    scrollback: Mutex<String>,
    alive: Mutex<bool>,
}

#[cfg(target_os = "android")]
impl Drop for PtySession {
    fn drop(&mut self) {
        unsafe {
            if self.pid > 0 {
                libc::kill(self.pid as i32, libc::SIGHUP);
            }
            if self.master_fd >= 0 {
                libc::close(self.master_fd);
            }
        }
    }
}

pub struct PtyManager {
    sessions: DashMap<String, Arc<PtySession>>,
    pub events_tx: broadcast::Sender<PtyStreamEvent>,
}

impl PtyManager {
    pub fn new() -> Arc<Self> {
        let (events_tx, _) = broadcast::channel(4096);
        Arc::new(Self {
            sessions: DashMap::new(),
            events_tx,
        })
    }

    pub fn detect_default_shell() -> String {
        #[cfg(target_os = "windows")]
        {
            if which_win("pwsh.exe") {
                return "pwsh.exe".into();
            }
            if which_win("powershell.exe") {
                return "powershell.exe".into();
            }
            return "cmd.exe".into();
        }
        #[cfg(target_os = "android")]
        {
            if let Ok(rt) = std::env::var("LCODE_ANDROID_RUNTIME_ROOT") {
                let bundled_bash = Path::new(&rt).join("usr/bin/bash");
                if bundled_bash.exists() {
                    return bundled_bash.to_string_lossy().to_string();
                }
            }
            if Path::new("/system/bin/sh").exists() {
                return "/system/bin/sh".into();
            }
            return "sh".into();
        }
        #[cfg(all(unix, not(target_os = "android")))]
        {
            std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into())
        }
    }

    pub fn get_scrollback(&self, id: &str) -> String {
        self.sessions
            .get(id)
            .map(|s| s.scrollback.lock().clone())
            .unwrap_or_default()
    }

    #[cfg(not(target_os = "android"))]
    pub fn create(
        &self,
        id_opt: Option<String>,
        cwd: &Path,
        shell_opt: Option<&str>,
        cols: u16,
        rows: u16,
        extra_env: &HashMap<String, String>,
    ) -> Result<PtyCreateResponse> {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};
        let pty_sys = native_pty_system();
        let cols = cols.max(20);
        let rows = rows.max(5);
        let pair = pty_sys.openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })?;
        let shell = shell_opt
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .unwrap_or_else(Self::detect_default_shell);
        let mut cmd = CommandBuilder::new(&shell);
        if cwd.exists() {
            cmd.cwd(cwd);
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
        let mut child = pair.slave.spawn_command(cmd)?;
        let pid = child.process_id().unwrap_or(0);
        let mut reader = pair.master.try_clone_reader()?;
        let writer = pair.master.take_writer()?;

        let id = id_opt.unwrap_or_else(|| Uuid::new_v4().to_string());
        let sess = Arc::new(PtySession {
            writer: Mutex::new(writer),
            master: Mutex::new(pair.master),
            pid,
            scrollback: Mutex::new(String::new()),
            alive: Mutex::new(true),
        });
        self.sessions.insert(id.clone(), sess.clone());

        let tx = self.events_tx.clone();
        let id_reader = id.clone();
        let sess_reader = sess.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match std::io::Read::read(&mut reader, &mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        {
                            let mut sb = sess_reader.scrollback.lock();
                            sb.push_str(&chunk);
                            if sb.len() > 128 * 1024 {
                                let drain = sb.len() - 64 * 1024;
                                sb.drain(..drain);
                            }
                        }
                        let _ = tx.send(PtyStreamEvent {
                            id: id_reader.clone(),
                            kind: "data".into(),
                            data: chunk,
                            exit_code: None,
                        });
                    }
                }
            }
            let code = child
                .wait()
                .map(|st| st.exit_code() as i32)
                .unwrap_or(0);
            *sess_reader.alive.lock() = false;
            let _ = tx.send(PtyStreamEvent {
                id: id_reader,
                kind: "exit".into(),
                data: String::new(),
                exit_code: Some(code),
            });
        });

        Ok(PtyCreateResponse {
            id,
            pid,
            shell,
            cols,
            rows,
        })
    }

    #[cfg(target_os = "android")]
    pub fn create(
        &self,
        id_opt: Option<String>,
        cwd: &Path,
        shell_opt: Option<&str>,
        cols: u16,
        rows: u16,
        extra_env: &HashMap<String, String>,
    ) -> Result<PtyCreateResponse> {
        use std::ffi::CString;
        use std::os::unix::io::FromRawFd;

        let cols = cols.max(20);
        let rows = rows.max(5);
        let shell = shell_opt
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .unwrap_or_else(Self::detect_default_shell);

        let master_fd = unsafe { libc::posix_openpt(libc::O_RDWR | libc::O_NOCTTY) };
        if master_fd < 0 {
            return Err(anyhow!("posix_openpt failed on Android"));
        }
        unsafe {
            if libc::grantpt(master_fd) != 0 || libc::unlockpt(master_fd) != 0 {
                libc::close(master_fd);
                return Err(anyhow!("grantpt/unlockpt failed"));
            }
        }

        let mut pts_buf = [0 as libc::c_char; 256];
        let rc = unsafe { libc::ptsname_r(master_fd, pts_buf.as_mut_ptr(), pts_buf.len()) };
        if rc != 0 {
            unsafe { libc::close(master_fd) };
            return Err(anyhow!("ptsname_r failed"));
        }
        let ws = libc::winsize {
            ws_row: rows,
            ws_col: cols,
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        unsafe {
            libc::ioctl(master_fd, libc::TIOCSWINSZ, &ws);
        }

        // Prepare environment before fork (async-signal-safe child exec!)
        let mut env_Map: HashMap<String, String> = std::env::vars().collect();
        env_Map.insert("TERM".into(), "xterm-256color".into());
        env_Map.insert("COLORTERM".into(), "truecolor".into());
        if let Ok(rt) = std::env::var("LCODE_ANDROID_RUNTIME_ROOT") {
            let bin = format!("{}/usr/bin:/system/bin:/system/xbin", rt);
            let lib = format!("{}/usr/lib", rt);
            env_Map.insert("PATH".into(), bin);
            env_Map.insert("LD_LIBRARY_PATH".into(), lib);
        }
        for (k, v) in extra_env {
            env_Map.insert(k.clone(), v.clone());
        }
        let c_envs: Vec<CString> = env_Map
            .into_iter()
            .filter_map(|(k, v)| CString::new(format!("{}={}", k, v)).ok())
            .collect();
        let mut c_env_ptrs: Vec<*const libc::c_char> = c_envs.iter().map(|s| s.as_ptr()).collect();
        c_env_ptrs.push(std::ptr::null());

        let c_shell = CString::new(shell.clone())?;
        let c_arg0 = CString::new(
            Path::new(&shell)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "sh".into()),
        )?;
        let c_args: [*const libc::c_char; 2] = [c_arg0.as_ptr(), std::ptr::null()];
        let c_cwd = CString::new(cwd.to_string_lossy().as_bytes()).ok();

        let pid = unsafe { libc::fork() };
        if pid < 0 {
            unsafe { libc::close(master_fd) };
            return Err(anyhow!("fork failed"));
        }
        if pid == 0 {
            unsafe {
                libc::close(master_fd);
                libc::setsid();
                let slave_fd = libc::open(pts_buf.as_ptr(), libc::O_RDWR);
                if slave_fd < 0 {
                    libc::_exit(127);
                }
                libc::ioctl(slave_fd, libc::TIOCSCTTY, 0);
                libc::dup2(slave_fd, 0);
                libc::dup2(slave_fd, 1);
                libc::dup2(slave_fd, 2);
                if slave_fd > 2 {
                    libc::close(slave_fd);
                }
                if let Some(ref dir) = c_cwd {
                    let _ = libc::chdir(dir.as_ptr());
                }
                libc::execve(c_shell.as_ptr(), c_args.as_ptr(), c_env_ptrs.as_ptr());
                libc::_exit(127);
            }
        }

        let writer_fd = unsafe { libc::dup(master_fd) };
        let reader_fd = unsafe { libc::dup(master_fd) };
        let writer_file = unsafe { std::fs::File::from_raw_fd(writer_fd) };
        let mut reader_file = unsafe { std::fs::File::from_raw_fd(reader_fd) };

        let id = id_opt.unwrap_or_else(|| Uuid::new_v4().to_string());
        let sess = Arc::new(PtySession {
            writer: Mutex::new(Box::new(writer_file)),
            master_fd,
            pid: pid as u32,
            scrollback: Mutex::new(String::new()),
            alive: Mutex::new(true),
        });
        self.sessions.insert(id.clone(), sess.clone());

        let tx = self.events_tx.clone();
        let id_reader = id.clone();
        let sess_reader = sess.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match std::io::Read::read(&mut reader_file, &mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        {
                            let mut sb = sess_reader.scrollback.lock();
                            sb.push_str(&chunk);
                            if sb.len() > 128 * 1024 {
                                let drain = sb.len() - 64 * 1024;
                                sb.drain(..drain);
                            }
                        }
                        let _ = tx.send(PtyStreamEvent {
                            id: id_reader.clone(),
                            kind: "data".into(),
                            data: chunk,
                            exit_code: None,
                        });
                    }
                }
            }
            let mut status: libc::c_int = 0;
            unsafe {
                libc::waitpid(pid, &mut status, 0);
            }
            let exit_code = if libc::WIFEXITED(status) {
                libc::WEXITSTATUS(status)
            } else {
                0
            };
            *sess_reader.alive.lock() = false;
            let _ = tx.send(PtyStreamEvent {
                id: id_reader,
                kind: "exit".into(),
                data: String::new(),
                exit_code: Some(exit_code),
            });
        });

        Ok(PtyCreateResponse {
            id,
            pid: pid as u32,
            shell,
            cols,
            rows,
        })
    }

    pub fn write(&self, id: &str, data: &str) -> Result<()> {
        let sess = self
            .sessions
            .get(id)
            .ok_or_else(|| anyhow!("terminal session not found: {}", id))?;
        let mut w = sess.writer.lock();
        w.write_all(data.as_bytes())?;
        w.flush()?;
        Ok(())
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<()> {
        let sess = self
            .sessions
            .get(id)
            .ok_or_else(|| anyhow!("terminal session not found: {}", id))?;
        let cols = cols.max(20);
        let rows = rows.max(5);
        #[cfg(not(target_os = "android"))]
        {
            let _ = sess.master.lock().resize(portable_pty::PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            });
        }
        #[cfg(target_os = "android")]
        unsafe {
            let ws = libc::winsize {
                ws_row: rows,
                ws_col: cols,
                ws_xpixel: 0,
                ws_ypixel: 0,
            };
            libc::ioctl(sess.master_fd, libc::TIOCSWINSZ, &ws);
        }
        Ok(())
    }

    pub fn dispose(&self, id: &str) {
        self.sessions.remove(id);
    }
}

#[cfg(target_os = "windows")]
fn which_win(bin: &str) -> bool {
    std::process::Command::new("where")
        .arg(bin)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}
