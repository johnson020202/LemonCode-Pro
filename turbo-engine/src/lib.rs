pub mod bench;
pub mod cua;
pub mod gateway;
pub mod llm_router;
pub mod pty;
pub mod search;
pub mod sync;

use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};

static STARTED: AtomicBool = AtomicBool::new(false);
static ACTIVE_GATEWAY_PORT: AtomicU16 = AtomicU16::new(0);

/// Starts the embedded Rust Turbo Engine in a background Tokio thread (used by Android JNI & Desktop).
pub fn start_background_engine(bind_host: String, gateway_port: u16, upstream_port: u16) -> u16 {
    if STARTED.swap(true, Ordering::SeqCst) {
        return ACTIVE_GATEWAY_PORT.load(Ordering::SeqCst);
    }
    ACTIVE_GATEWAY_PORT.store(gateway_port, Ordering::SeqCst);
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("tokio runtime");
        rt.block_on(async move {
            if let Ok(st) = gateway::TurboState::new(gateway_port, upstream_port) {
                if bind_host != "127.0.0.1" {
                    st.sync
                        .clone()
                        .spawn_udp_beacon("LemonCode Desktop".to_string());
                }
                let _ = st.serve(&bind_host).await;
            }
        });
    });
    gateway_port
}

#[cfg(target_os = "android")]
mod android_jni {
    use super::*;
    use jni::objects::{JClass, JString};
    use jni::sys::{jint, jstring};
    use jni::JNIEnv;

    #[no_mangle]
    pub extern "system" fn Java_vin_lemon_android_NativeTurbo_startEngine(
        mut env: JNIEnv,
        _class: JClass,
        runtime_root: JString,
        gateway_port: jint,
        upstream_port: jint,
    ) -> jint {
        android_logger::init_once(
            android_logger::Config::default().with_max_level(log::LevelFilter::Info),
        );
        if let Ok(rt_str) = env.get_string(&runtime_root) {
            let s: String = rt_str.into();
            if !s.is_empty() {
                std::env::set_var("LCODE_ANDROID_RUNTIME_ROOT", s);
            }
        }
        let port = start_background_engine(
            "127.0.0.1".to_string(),
            gateway_port as u16,
            upstream_port as u16,
        );
        port as jint
    }

    #[no_mangle]
    pub extern "system" fn Java_vin_lemon_android_NativeTurbo_getGatewayPort(
        _env: JNIEnv,
        _class: JClass,
    ) -> jint {
        ACTIVE_GATEWAY_PORT.load(Ordering::SeqCst) as jint
    }

    /// JNI Happy-Eyeballs Multi-Path QR Endpoint Racer: returns fastest reachable target URL in <5ms!
    #[no_mangle]
    pub extern "system" fn Java_vin_lemon_android_NativeTurbo_raceQrUrl(
        mut env: JNIEnv,
        _class: JClass,
        raw_url: JString,
    ) -> jstring {
        let input: String = env
            .get_string(&raw_url)
            .map(|s| s.into())
            .unwrap_or_default();
        let resolved = std::thread::spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .ok()?;
            rt.block_on(async move { sync::race_qr_url(&input).await.ok().map(|w| w.targetUrl) })
        })
        .join()
        .ok()
        .flatten()
        .unwrap_or_default();

        env.new_string(resolved)
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut())
    }
}
