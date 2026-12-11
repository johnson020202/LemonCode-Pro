//! Axum HTTP + WebSocket Gateway for `lemoncode-turbo`:
//! - `/turbo/search/*`: Native Trigram + SIMD workspace search (<1.5ms)
//! - `/turbo/pty/*`: Cross-platform interactive PTY (macOS, Windows ConPTY, Android POSIX `/dev/ptmx`)
//! - `/turbo/pairing/*`: Out-of-the-box QR pairing + Happy-Eyeballs multi-path racer
//! - `/turbo/dialog/*`: Native macOS/Windows system folder & file pickers (zero Electron!)
//! - `/ws/pair`, `/ws`, `/*`: LemonSync v2 0ms Epoch Takeover + 4096-Frame Ring Replay RPC Gateway

use crate::cua::{CuaIntelligence, PlanIntentReq, UiElementNode};
use crate::llm_router::LlmTurboRouter;
use crate::pty::PtyManager;
use crate::search::SearchEngine;
use crate::sync::{
    connect_ws_smart, enumerate_lan_ips, race_qr_url, random_b64url_43, resolve_host_doh,
    sha256_b64url, AuthorizedDeviceRecord, PendingDeviceItem, RemoteControlDevice,
    ReplayableBridgeSession, SyncHub, RING_CAPACITY,
};
use anyhow::Result;
use axum::{
    body::Body,
    extract::{
        ws::{Message as WsMessage, WebSocket, WebSocketUpgrade},
        Path as AxPath, Query, Request, State,
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::{connect_async, tungstenite::Message as TungMsg};
use tower_http::cors::CorsLayer;

#[derive(Clone)]
pub struct TurboState {
    pub gateway_port: u16,
    pub upstream_port: u16,
    pub search: Arc<SearchEngine>,
    pub pty: Arc<PtyManager>,
    pub sync: Arc<SyncHub>,
    pub llm: Arc<LlmTurboRouter>,
    pub cua: Arc<CuaIntelligence>,
    pub http_client: reqwest::Client,
}

impl TurboState {
    pub fn new(gateway_port: u16, upstream_port: u16) -> Result<Arc<Self>> {
        let http_client = reqwest::Client::builder()
            .tcp_nodelay(true)
            .pool_max_idle_per_host(16)
            .timeout(Duration::from_secs(120))
            .build()?;
        let sync = SyncHub::new(gateway_port, upstream_port);
        let llm = LlmTurboRouter::new()?;
        let cua = CuaIntelligence::new();
        Ok(Arc::new(Self {
            gateway_port,
            upstream_port,
            search: SearchEngine::new(),
            pty: PtyManager::new(),
            sync,
            llm,
            cua,
            http_client,
        }))
    }

    pub async fn serve(self: Arc<Self>, bind_host: &str) -> Result<()> {
        let app = Router::new()
            .route("/turbo/health", get(handle_health))
            // Search endpoints
            .route("/turbo/search/files", post(handle_search_files))
            .route("/turbo/search/length", post(handle_search_length))
            .route("/turbo/search/range", post(handle_search_range))
            .route("/turbo/search/grep", post(handle_search_grep))
            .route("/turbo/search/invalidate", post(handle_search_invalidate))
            // Cross-platform interactive PTY endpoints (macOS / Windows / Android)
            .route("/turbo/pty/create", post(handle_pty_create))
            .route("/turbo/pty/write", post(handle_pty_write))
            .route("/turbo/pty/resize", post(handle_pty_resize))
            .route("/turbo/pty/dispose", post(handle_pty_dispose))
            .route("/turbo/pty/ws/{id}", get(handle_pty_ws))
            // Desktop Remote Control Platform Bridge + Happy-Eyeballs QR Racer
            .route(
                "/turbo/pairing/config",
                get(handle_pairing_get_config).post(handle_pairing_set_config),
            )
            .route("/turbo/pairing/start", post(handle_pairing_start))
            .route("/turbo/pairing/stop", post(handle_pairing_stop))
            .route("/turbo/pairing/decide", post(handle_pairing_decide))
            .route("/turbo/pairing/devices", get(handle_pairing_devices))
            .route("/turbo/pairing/revoke", post(handle_pairing_revoke))
            .route("/turbo/pairing/test", post(handle_pairing_test))
            .route("/turbo/pairing/race", post(handle_pairing_race))
            .route("/turbo/pairing/state-ws", get(handle_pairing_state_ws))
            // Native OS file/folder dialogs & shell openers (macOS + Windows)
            .route("/turbo/dialog/select-directory", post(handle_select_directory))
            .route("/turbo/dialog/select-file", post(handle_select_file))
            .route("/turbo/dialog/open-external", post(handle_open_external))
            .route("/turbo/dialog/open-in-file-manager", post(handle_open_file_manager))
            // AI Model Turbo Router (>100x Pooled Connect, Hot Cache & 0ms Auto-Failover)
            .route("/turbo/v1/{provider_id}/{*subpath}", axum::routing::any(handle_llm_proxy))
            .route("/turbo/llm/stats", get(handle_llm_stats))
            .route("/turbo/llm/reload", post(handle_llm_reload))
            // Smart Computer Use Semantic Grounding, Diff & Multi-Step Planner (>100x Smarter CUA)
            .route("/turbo/cua/rank", post(handle_cua_rank))
            .route("/turbo/cua/diff", post(handle_cua_diff))
            .route("/turbo/cua/plan", post(handle_cua_plan))
            // LemonSync v2 WebSocket Pairing & Zero-Drop Replay Data Bridge
            .route("/ws/pair", get(handle_ws_pair))
            .route("/ws", get(handle_ws_data))
            // Local Android JNI DoH + TLS 1.3 SNI 5G Edge WebSocket accelerator (`ws://127.0.0.1:31237/turbo/wan/...`)
            .route("/turbo/wan/ws/pair", get(handle_wan_proxy_pair))
            .route("/turbo/wan/ws", get(handle_wan_proxy_data))
            // Reverse proxy all static UI assets, `/p/:roomId` SPA routes, and `/api/*` to upstream `@lcode/server`
            .fallback(handle_proxy_fallback)
            .layer(CorsLayer::permissive())
            .with_state(self.clone());

        if bind_host != "127.0.0.1" {
            self.clone().spawn_cloud_relay_daemon();
        }
        let addr: SocketAddr = format!("{}:{}", bind_host, self.gateway_port).parse()?;
        let listener = TcpListener::bind(addr).await?;
        println!(
            "[lemoncode-turbo] listening on http://{} (upstream 127.0.0.1:{})",
            addr, self.upstream_port
        );
        axum::serve(listener, app).await?;
        Ok(())
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn resolve_default_conversation_workspace_dir() -> Option<String> {
    let base = std::env::var("LCODE_DATA_BASE_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            std::env::var("ZCODE_DATA_BASE_DIR")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .or_else(|| {
            std::env::var("HOME")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .or_else(|| {
            std::env::var("USERPROFILE")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })?;
    let dir = PathBuf::from(base.trim())
        .join(".lcode")
        .join("workspace")
        .join("default");
    let _ = std::fs::create_dir_all(&dir);
    let canonical = std::fs::canonicalize(&dir).unwrap_or(dir);
    Some(canonical.to_string_lossy().to_string())
}

async fn handle_health(State(st): State<Arc<TurboState>>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "engine": "lemoncode-turbo",
        "version": "6.6.1",
        "gatewayPort": st.gateway_port,
        "upstreamPort": st.upstream_port,
        "lanIps": enumerate_lan_ips(),
        "cloudRelayUrl": st.sync.cloud_relay_origin(),
        "fallbackRelayUrl": crate::sync::FALLBACK_GLOBAL_RELAY_URL,
        "cloudTunnelOnline": st.sync.cloud_tunnel_online.load(Ordering::Relaxed),
        "llmChannels": st.llm.channels.read().len(),
    }))
}

// ============================================================================
// AI Model Router & Computer Use Intelligence Handlers
// ============================================================================

async fn handle_llm_proxy(
    State(st): State<Arc<TurboState>>,
    method: axum::http::Method,
    uri: axum::http::Uri,
    AxPath((provider_id, subpath)): AxPath<(String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    st.llm
        .proxy_request(method, &provider_id, &subpath, uri.query(), &headers, body)
        .await
}

async fn handle_llm_stats(State(st): State<Arc<TurboState>>) -> Json<Value> {
    Json(st.llm.stats_snapshot())
}

async fn handle_llm_reload(State(st): State<Arc<TurboState>>) -> Json<Value> {
    let loaded = st.llm.reload_from_disk();
    st.llm.clone().spawn_connection_prewarmer();
    Json(json!({ "ok": true, "loadedChannels": loaded }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CuaRankReq {
    elements: Vec<UiElementNode>,
    query: String,
    #[serde(default)]
    limit: Option<usize>,
}

async fn handle_cua_rank(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<CuaRankReq>,
) -> Json<Value> {
    let (matches, elapsed_ms) =
        st.cua
            .rank_elements(&req.elements, &req.query, req.limit.unwrap_or(8));
    Json(json!({ "matches": matches, "elapsedMs": elapsed_ms }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CuaDiffReq {
    app_key: String,
    elements: Vec<UiElementNode>,
}

async fn handle_cua_diff(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<CuaDiffReq>,
) -> Json<Value> {
    Json(st.cua.diff_snapshot(&req.app_key, &req.elements))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CuaPlanReq {
    elements: Vec<UiElementNode>,
    intents: Vec<PlanIntentReq>,
}

async fn handle_cua_plan(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<CuaPlanReq>,
) -> Json<Value> {
    Json(st.cua.plan_steps(&req.elements, &req.intents))
}

// ============================================================================
// Search Handlers
// ============================================================================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchFilesReq {
    workspace_path: String,
    query: Option<String>,
    limit: Option<usize>,
}

async fn handle_search_files(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<SearchFilesReq>,
) -> Json<Value> {
    let idx = st.search.get_or_build(&PathBuf::from(&req.workspace_path));
    let files = idx.fuzzy_files(req.query.as_deref().unwrap_or(""), req.limit.unwrap_or(200));
    Json(json!({ "files": files, "total": idx.file_count(), "builtMs": idx.built_ms }))
}

async fn handle_search_length(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<SearchFilesReq>,
) -> Json<Value> {
    let idx = st.search.get_or_build(&PathBuf::from(&req.workspace_path));
    Json(json!({ "length": idx.file_count() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchRangeReq {
    workspace_path: String,
    offset: usize,
    limit: usize,
}

async fn handle_search_range(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<SearchRangeReq>,
) -> Json<Value> {
    let idx = st.search.get_or_build(&PathBuf::from(&req.workspace_path));
    Json(json!({ "files": idx.files_range(req.offset, req.limit), "total": idx.file_count() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchGrepReq {
    workspace_path: String,
    pattern: String,
    case_insensitive: Option<bool>,
    max_matches: Option<usize>,
}

async fn handle_search_grep(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<SearchGrepReq>,
) -> Json<Value> {
    let idx = st.search.get_or_build(&PathBuf::from(&req.workspace_path));
    match idx.grep(
        &req.pattern,
        req.case_insensitive.unwrap_or(false),
        req.max_matches.unwrap_or(200),
    ) {
        Ok(res) => Json(serde_json::to_value(res).unwrap_or_else(|_| json!({}))),
        Err(e) => Json(json!({ "error": e.to_string(), "matches": [] })),
    }
}

async fn handle_search_invalidate(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<SearchFilesReq>,
) -> Json<Value> {
    st.search.invalidate(&PathBuf::from(&req.workspace_path));
    Json(json!({ "ok": true }))
}

// ============================================================================
// Interactive PTY Terminal Handlers (macOS, Windows, and Android!)
// ============================================================================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PtyCreateReq {
    id: Option<String>,
    cwd: Option<String>,
    shell: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    env: Option<HashMap<String, String>>,
}

async fn handle_pty_create(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<PtyCreateReq>,
) -> Response {
    let cwd = req
        .cwd
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let env_map = req.env.unwrap_or_default();
    match st.pty.create(
        req.id,
        &cwd,
        req.shell.as_deref(),
        req.cols.unwrap_or(100),
        req.rows.unwrap_or(30),
        &env_map,
    ) {
        Ok(info) => Json(serde_json::to_value(info).unwrap_or_default()).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct PtyWriteReq {
    id: String,
    data: String,
}

async fn handle_pty_write(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<PtyWriteReq>,
) -> Json<Value> {
    match st.pty.write(&req.id, &req.data) {
        Ok(()) => Json(json!({ "ok": true })),
        Err(e) => Json(json!({ "ok": false, "error": e.to_string() })),
    }
}

#[derive(Deserialize)]
struct PtyResizeReq {
    id: String,
    cols: u16,
    rows: u16,
}

async fn handle_pty_resize(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<PtyResizeReq>,
) -> Json<Value> {
    match st.pty.resize(&req.id, req.cols, req.rows) {
        Ok(()) => Json(json!({ "ok": true })),
        Err(e) => Json(json!({ "ok": false, "error": e.to_string() })),
    }
}

#[derive(Deserialize)]
struct PtyDisposeReq {
    id: String,
}

async fn handle_pty_dispose(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<PtyDisposeReq>,
) -> Json<Value> {
    st.pty.dispose(&req.id);
    Json(json!({ "ok": true }))
}

async fn handle_pty_ws(
    ws: WebSocketUpgrade,
    AxPath(id): AxPath<String>,
    State(st): State<Arc<TurboState>>,
) -> Response {
    ws.on_upgrade(move |mut socket| async move {
        let mut rx = st.pty.events_tx.subscribe();
        let initial = st.pty.get_scrollback(&id);
        if !initial.is_empty() {
            let init_msg = json!({ "id": id, "kind": "data", "data": initial }).to_string();
            let _ = socket.send(WsMessage::Text(init_msg.into())).await;
        }
        loop {
            tokio::select! {
                Ok(ev) = rx.recv() => {
                    if ev.id == id {
                        let txt = serde_json::to_string(&ev).unwrap_or_default();
                        if socket.send(WsMessage::Text(txt.into())).await.is_err() {
                            break;
                        }
                        if ev.kind == "exit" {
                            break;
                        }
                    }
                }
                msg = socket.recv() => {
                    match msg {
                        Some(Ok(WsMessage::Text(t))) => {
                            let _ = st.pty.write(&id, &t);
                        }
                        Some(Ok(WsMessage::Binary(b))) => {
                            let _ = st.pty.write(&id, &String::from_utf8_lossy(&b));
                        }
                        Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                        _ => {}
                    }
                }
            }
        }
    })
}

// ============================================================================
// Desktop Remote Control Platform Bridge Handlers
// ============================================================================

async fn handle_pairing_get_config(State(st): State<Arc<TurboState>>) -> Json<Value> {
    Json(serde_json::to_value(st.sync.get_config_snapshot()).unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigSetReq {
    enabled: Option<bool>,
    worker_base_url: Option<String>,
    pairing_ttl_ms: Option<u64>,
    allow_new_devices: Option<bool>,
    idle_disconnect_ms: Option<u64>,
}

async fn handle_pairing_set_config(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<ConfigSetReq>,
) -> Json<Value> {
    if let Some(en) = req.enabled {
        *st.sync.enabled.write() = en;
    }
    if let Some(url) = req.worker_base_url {
        let trimmed = url.trim().to_string();
        if trimmed.is_empty()
            || trimmed == "https://code.lemon.vin"
            || trimmed == "https://sync.doneapp.tech"
            || trimmed == crate::sync::DEFAULT_CLOUD_RELAY_URL
        {
            *st.sync.custom_worker_url.write() = None;
        } else {
            *st.sync.custom_worker_url.write() = Some(trimmed);
        }
    }
    if let Some(ttl) = req.pairing_ttl_ms {
        *st.sync.pairing_ttl_ms.write() = ttl.max(60_000);
    }
    if let Some(allow) = req.allow_new_devices {
        *st.sync.allow_new_devices.write() = allow;
    }
    if let Some(idle) = req.idle_disconnect_ms {
        *st.sync.idle_disconnect_ms.write() = idle;
    }
    st.sync.notify_room_change();
    st.sync.broadcast_state();
    Json(json!({ "success": true }))
}

async fn handle_pairing_start(State(st): State<Arc<TurboState>>) -> Json<Value> {
    let (room_id, pairing_url, expires_at) = st.sync.start_pairing();
    // Wait up to 900ms for outbound 5G cloud tunnel (`wss://sync.doneapp.tech/ws/host-ctl`) to register the new room
    if st.sync.cloud_relay_origin().is_some() {
        let deadline = std::time::Instant::now() + Duration::from_millis(900);
        while std::time::Instant::now() < deadline {
            if st.sync.cloud_ready_room_id.read().as_deref() == Some(room_id.as_str()) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
    Json(json!({
        "success": true,
        "roomId": room_id,
        "pairingUrl": pairing_url,
        "expiresAt": expires_at,
        "cloudTunnelOnline": st.sync.cloud_tunnel_online.load(Ordering::Relaxed),
    }))
}

async fn handle_pairing_stop(State(st): State<Arc<TurboState>>) -> Json<Value> {
    st.sync.stop_pairing();
    Json(json!({ "ok": true }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DecideReq {
    request_id: String,
    accept: bool,
}

async fn handle_pairing_decide(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<DecideReq>,
) -> Json<Value> {
    st.sync.decide_pairing(&req.request_id, req.accept);
    Json(json!({ "ok": true }))
}

async fn handle_pairing_devices(State(st): State<Arc<TurboState>>) -> Json<Value> {
    Json(json!({ "devices": st.sync.list_devices() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RevokeReq {
    device_id: String,
}

async fn handle_pairing_revoke(
    State(st): State<Arc<TurboState>>,
    Json(req): Json<RevokeReq>,
) -> Json<Value> {
    st.sync.revoke_device(&req.device_id);
    Json(json!({ "ok": true }))
}

async fn handle_pairing_test(State(st): State<Arc<TurboState>>) -> Json<Value> {
    if let Some(relay_url) = st.sync.cloud_relay_origin() {
        let t0 = std::time::Instant::now();
        let ws_probe = format!(
            "{}/turbo/pairing/state-ws",
            relay_url
                .trim_end_matches('/')
                .replacen("https://", "wss://", 1)
                .replacen("http://", "ws://", 1)
        );
        match tokio::time::timeout(Duration::from_secs(5), connect_ws_smart(&ws_probe)).await {
            Ok(Ok((mut ws, _))) => {
                let _ = ws.close(None).await;
                let ms = (t0.elapsed().as_secs_f64() * 1000.0).round() as u64;
                let _ = resolve_host_doh("sync.doneapp.tech").await;
                Json(json!({
                    "success": true,
                    "latencyMs": ms.max(1),
                    "cloudTunnelOnline": st.sync.cloud_tunnel_online.load(Ordering::Relaxed),
                }))
            }
            Ok(Err(e)) => Json(json!({
                "success": false,
                "error": e.to_string(),
            })),
            Err(_) => Json(json!({
                "success": false,
                "error": "Edge relay probe timed out",
            })),
        }
    } else {
        Json(json!({ "success": true, "latencyMs": 1 }))
    }
}

#[derive(Deserialize)]
struct RaceReq {
    url: String,
}

async fn handle_pairing_race(Json(req): Json<RaceReq>) -> Response {
    match race_qr_url(&req.url).await {
        Ok(win) => Json(serde_json::to_value(win).unwrap_or_default()).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn handle_pairing_state_ws(
    ws: WebSocketUpgrade,
    State(st): State<Arc<TurboState>>,
) -> Response {
    ws.on_upgrade(move |mut socket| async move {
        let mut rx = st.sync.state_tx.subscribe();
        if let Some(init) = st.sync.compute_state_push() {
            if let Ok(txt) = serde_json::to_string(&init) {
                let _ = socket.send(WsMessage::Text(txt.into())).await;
            }
        }
        loop {
            tokio::select! {
                Ok(push) = rx.recv() => {
                    if let Ok(txt) = serde_json::to_string(&push) {
                        if socket.send(WsMessage::Text(txt.into())).await.is_err() {
                            break;
                        }
                    }
                }
                msg = socket.recv() => {
                    match msg {
                        Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                        _ => {}
                    }
                }
            }
        }
    })
}

// ============================================================================
// Native OS Dialogs & Shell Openers (macOS + Windows)
// ============================================================================

async fn handle_select_directory() -> Json<Value> {
    let res = tokio::task::spawn_blocking(pick_directory_native)
        .await
        .ok()
        .flatten();
    Json(json!({ "path": res }))
}

async fn handle_select_file() -> Json<Value> {
    let res = tokio::task::spawn_blocking(pick_file_native)
        .await
        .ok()
        .flatten();
    Json(json!({ "path": res }))
}

#[derive(Deserialize)]
struct PathOrUrlReq {
    target: String,
}

async fn handle_open_external(Json(req): Json<PathOrUrlReq>) -> Json<Value> {
    let t = req.target;
    let _ = tokio::task::spawn_blocking(move || open_target_native(&t, false)).await;
    Json(json!({ "success": true }))
}

async fn handle_open_file_manager(Json(req): Json<PathOrUrlReq>) -> Json<Value> {
    let t = req.target;
    let _ = tokio::task::spawn_blocking(move || open_target_native(&t, true)).await;
    Json(json!({ "success": true }))
}

fn pick_directory_native() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("osascript")
            .args([
                "-e",
                "POSIX path of (choose folder with prompt \"选择工作区文件夹\")",
            ])
            .output()
            .ok()?;
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return Some(s.trim_end_matches('/').to_string());
            }
        }
        None
    }
    #[cfg(target_os = "windows")]
    {
        let script = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }";
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", script])
            .output()
            .ok()?;
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return Some(s);
            }
        }
        None
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn pick_file_native() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("osascript")
            .args(["-e", "POSIX path of (choose file with prompt \"选择文件\")"])
            .output()
            .ok()?;
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return Some(s);
            }
        }
        None
    }
    #[cfg(target_os = "windows")]
    {
        let script = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; if ($f.ShowDialog() -eq 'OK') { Write-Output $f.FileName }";
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", script])
            .output()
            .ok()?;
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return Some(s);
            }
        }
        None
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn open_target_native(target: &str, reveal_in_folder: bool) {
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if reveal_in_folder {
            cmd.arg("-R");
        }
        let _ = cmd.arg(target).spawn();
    }
    #[cfg(target_os = "windows")]
    {
        if reveal_in_folder {
            let _ = std::process::Command::new("explorer.exe")
                .arg(format!("/select,{}", target))
                .spawn();
        } else {
            let _ = std::process::Command::new("cmd")
                .args(["/C", "start", "", target])
                .spawn();
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (target, reveal_in_folder);
    }
}

// ============================================================================
// LemonSync v2 WebSocket Pairing (`WS /ws/pair`) & Zero-Drop Data Bridge (`WS /ws`)
// ============================================================================

async fn handle_wan_proxy_pair(
    ws: WebSocketUpgrade,
    uri: axum::http::Uri,
    State(st): State<Arc<TurboState>>,
) -> Response {
    let raw_query = uri.query().unwrap_or_default().to_string();
    ws.on_upgrade(move |socket| run_wan_ws_accelerator(st, socket, "/ws/pair", raw_query))
}

async fn handle_wan_proxy_data(
    ws: WebSocketUpgrade,
    uri: axum::http::Uri,
    State(st): State<Arc<TurboState>>,
) -> Response {
    let raw_query = uri.query().unwrap_or_default().to_string();
    ws.on_upgrade(move |socket| run_wan_ws_accelerator(st, socket, "/ws", raw_query))
}

async fn run_wan_ws_accelerator(
    st: Arc<TurboState>,
    local_ws: WebSocket,
    remote_path: &'static str,
    raw_query: String,
) {
    let params: HashMap<String, String> = url::form_urlencoded::parse(raw_query.as_bytes())
        .into_owned()
        .collect();
    let relay_http = params
        .get("relay")
        .cloned()
        .or_else(|| params.get("wan").cloned())
        .or_else(|| st.sync.cloud_relay_origin())
        .unwrap_or_else(|| crate::sync::DEFAULT_CLOUD_RELAY_URL.to_string());
    let relay_ws = relay_http
        .trim_end_matches('/')
        .replacen("https://", "wss://", 1)
        .replacen("http://", "ws://", 1);
    let target_url = if raw_query.is_empty() {
        format!("{}{}", relay_ws, remote_path)
    } else {
        format!("{}{}?{}", relay_ws, remote_path, raw_query)
    };

    let Ok(Ok((remote_ws, _))) =
        tokio::time::timeout(Duration::from_secs(4), connect_ws_smart(&target_url)).await
    else {
        let mut s = local_ws;
        let _ = s.close().await;
        return;
    };

    let (mut loc_sink, mut loc_stream) = local_ws.split();
    let (mut rem_sink, mut rem_stream) = remote_ws.split();

    let c2s = async move {
        while let Some(Ok(msg)) = loc_stream.next().await {
            let out = match msg {
                WsMessage::Binary(b) => TungMsg::Binary(b.to_vec().into()),
                WsMessage::Text(t) => TungMsg::Text(t.to_string().into()),
                WsMessage::Ping(p) => TungMsg::Ping(p.to_vec().into()),
                WsMessage::Pong(p) => TungMsg::Pong(p.to_vec().into()),
                WsMessage::Close(cf) => {
                    if let Some(c) = cf {
                        let _ = rem_sink
                            .send(TungMsg::Close(Some(
                                tokio_tungstenite::tungstenite::protocol::CloseFrame {
                                    code: tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode::from(c.code),
                                    reason: c.reason.to_string().into(),
                                },
                            )))
                            .await;
                    }
                    break;
                }
            };
            if rem_sink.send(out).await.is_err() {
                break;
            }
        }
        let _ = rem_sink.close().await;
    };

    let s2c = async move {
        while let Some(Ok(msg)) = rem_stream.next().await {
            let out = match msg {
                TungMsg::Binary(b) => WsMessage::Binary(Bytes::from(b.to_vec())),
                TungMsg::Text(t) => WsMessage::Text(t.to_string().into()),
                TungMsg::Ping(p) => WsMessage::Ping(Bytes::from(p.to_vec())),
                TungMsg::Pong(p) => WsMessage::Pong(Bytes::from(p.to_vec())),
                TungMsg::Close(cf) => {
                    if let Some(c) = cf {
                        let code_u16: u16 = c.code.into();
                        let _ = loc_sink
                            .send(WsMessage::Close(Some(axum::extract::ws::CloseFrame {
                                code: code_u16,
                                reason: c.reason.to_string().into(),
                            })))
                            .await;
                    }
                    break;
                }
                _ => continue,
            };
            if loc_sink.send(out).await.is_err() {
                break;
            }
        }
        let _ = loc_sink.close().await;
    };

    tokio::select! {
        _ = c2s => {}
        _ = s2c => {}
    }
}

async fn handle_ws_pair(
    ws: WebSocketUpgrade,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
    State(st): State<Arc<TurboState>>,
) -> Response {
    let room_id = params.get("roomId").cloned().unwrap_or_default();
    let auth = params.get("auth").cloned().unwrap_or_default();
    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("Android LemonCode")
        .chars()
        .take(200)
        .collect::<String>();

    ws.on_upgrade(move |mut socket| async move {
        let reply = evaluate_pairing_handshake(&st, &room_id, &auth, &ua).await;
        let _ = socket
            .send(WsMessage::Text(reply.to_string().into()))
            .await;
    })
}

async fn evaluate_pairing_handshake(
    st: &Arc<TurboState>,
    room_id: &str,
    auth: &str,
    ua: &str,
) -> Value {
    let room_opt = st.sync.active_room.read().clone();
    let Some(room) = room_opt else {
        return json!({ "type": "room.expired", "roomId": room_id });
    };
    if room.room_id != room_id || room.capability != auth {
        return json!({ "type": "error", "code": "AUTH_FAILED", "message": "Invalid room or capability" });
    }
    if room.expires_at < now_ms() {
        return json!({ "type": "room.expired", "roomId": room_id });
    }

    let device_name = infer_device_name(ua);
    let req_id = format!("req-{}", &random_b64url_43()[..12]);

    let accepted = if *st.sync.allow_new_devices.read() && *st.sync.auto_approve_qr.read() {
        true
    } else {
        let (tx, rx) = oneshot::channel::<bool>();
        st.sync.pending_decisions.insert(
            req_id.clone(),
            (
                PendingDeviceItem {
                    requestId: req_id.clone(),
                    deviceName: device_name.clone(),
                    ua: ua.to_string(),
                },
                tx,
            ),
        );
        st.sync.broadcast_state();
        tokio::time::timeout(Duration::from_secs(120), rx)
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or(false)
    };

    if !accepted {
        return json!({ "type": "pairing.rejected", "reason": "declined" });
    }

    let device_id = format!("dev-{}", &random_b64url_43()[..16]);
    let credential = random_b64url_43();
    let cred_hash = sha256_b64url(&credential);
    let ts = now_ms();
    st.sync.devices.insert(
        device_id.clone(),
        AuthorizedDeviceRecord {
            info: RemoteControlDevice {
                deviceId: device_id.clone(),
                deviceName: device_name.clone(),
                grantedAt: ts,
                lastSeenAt: ts,
            },
            credential: credential.clone(),
            cred_hash: cred_hash.clone(),
            connected: false,
        },
    );
    st.sync.save_persisted_devices();
    st.sync.broadcast_state();

    json!({
        "type": "pairing.accepted",
        "requestId": req_id,
        "roomId": room_id,
        "deviceId": device_id,
        "deviceName": device_name,
        "deviceCredential": credential,
        "credHash": cred_hash,
        "grantedAt": ts,
    })
}

// ============================================================================
// Outbound 5G / WAN Cloud Edge Tunnel (`wss://sync.doneapp.tech/ws/host-ctl` & `/ws/host-bridge`)
// ============================================================================

impl TurboState {
    pub fn spawn_cloud_relay_daemon(self: Arc<Self>) {
        // Primary domestic BGP relay (`https://cn-sync.doneapp.tech:3478`, ~40ms China 5G RTT)
        self.clone().spawn_single_relay_worker(true);
        // Secondary global Anycast fallback (`https://sync.doneapp.tech`, overseas automatic failover)
        self.spawn_single_relay_worker(false);
    }

    fn spawn_single_relay_worker(self: Arc<Self>, is_primary: bool) {
        tokio::spawn(async move {
            let mut change_rx = self.sync.room_change_tx.subscribe();
            loop {
                let enabled = *self.sync.enabled.read();
                let room_opt = self.sync.active_room.read().clone();
                let relay_opt = if is_primary {
                    self.sync.cloud_relay_origin()
                } else {
                    match self.sync.cloud_relay_origin() {
                        Some(ref primary)
                            if primary == crate::sync::DEFAULT_CLOUD_RELAY_URL =>
                        {
                            Some(crate::sync::FALLBACK_GLOBAL_RELAY_URL.to_string())
                        }
                        _ => None,
                    }
                };

                let (Some(room), Some(relay_http)) = (room_opt, relay_opt) else {
                    if is_primary {
                        self.sync.cloud_tunnel_online.store(false, Ordering::SeqCst);
                        *self.sync.cloud_ready_room_id.write() = None;
                    }
                    let _ = change_rx.changed().await;
                    continue;
                };
                if !enabled {
                    if is_primary {
                        self.sync.cloud_tunnel_online.store(false, Ordering::SeqCst);
                        *self.sync.cloud_ready_room_id.write() = None;
                    }
                    let _ = change_rx.changed().await;
                    continue;
                }

                let relay_ws = relay_http
                    .replacen("https://", "wss://", 1)
                    .replacen("http://", "ws://", 1);
                let ctl_url = format!(
                    "{}/ws/host-ctl?roomId={}&hostToken={}",
                    relay_ws, room.room_id, room.host_token
                );

                match tokio::time::timeout(Duration::from_secs(5), connect_ws_smart(&ctl_url)).await {
                    Ok(Ok((ws_stream, _))) => {
                        if is_primary {
                            self.sync.cloud_tunnel_online.store(true, Ordering::SeqCst);
                            *self.sync.cloud_ready_room_id.write() = Some(room.room_id.clone());
                        }
                        let (mut sink, mut stream) = ws_stream.split();
                        // Strict bidirectional liveness watchdog: detect half-open TCP after Mac sleep
                        // or NAT timeout within <=24s instead of hanging for 15+ min kernel retransmit!
                        let mut ping_tick = tokio::time::interval(Duration::from_secs(10));
                        ping_tick.tick().await;
                        let mut last_inbound = std::time::Instant::now();
                        let (standby_cancel_tx, standby_cancel_rx) = tokio::sync::watch::channel(false);
                        let active_standby = Arc::new(std::sync::atomic::AtomicUsize::new(0));

                        loop {
                            tokio::select! {
                                _ = change_rx.changed() => {
                                    let _ = standby_cancel_tx.send(true);
                                    let _ = sink.close().await;
                                    break;
                                }
                                _ = ping_tick.tick() => {
                                    if last_inbound.elapsed() > Duration::from_secs(24) {
                                        let _ = standby_cancel_tx.send(true);
                                        let _ = sink.close().await;
                                        break;
                                    }
                                    if sink.send(TungMsg::Text("{\"type\":\"ping\"}".into())).await.is_err() {
                                        let _ = standby_cancel_tx.send(true);
                                        break;
                                    }
                                }
                                msg = stream.next() => {
                                    match msg {
                                        Some(Ok(TungMsg::Text(txt))) => {
                                            last_inbound = std::time::Instant::now();
                                            if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                                                match v.get("type").and_then(|t| t.as_str()) {
                                                    Some("relay.ready") if is_primary => {
                                                        let target = v
                                                            .get("standbyPool")
                                                            .and_then(|x| x.as_u64())
                                                            .unwrap_or(0)
                                                            .min(2) as usize;
                                                        for _ in 0..target {
                                                            let cur = active_standby.load(Ordering::SeqCst);
                                                            if cur >= 2 {
                                                                break;
                                                            }
                                                            active_standby.fetch_add(1, Ordering::SeqCst);
                                                            tokio::spawn(run_standby_cloud_bridge(
                                                                self.clone(),
                                                                relay_ws.clone(),
                                                                room.room_id.clone(),
                                                                room.host_token.clone(),
                                                                standby_cancel_rx.clone(),
                                                                active_standby.clone(),
                                                            ));
                                                        }
                                                    }
                                                    Some("replenish_standby") if is_primary => {
                                                        let needed = v
                                                            .get("needed")
                                                            .and_then(|x| x.as_u64())
                                                            .unwrap_or(1)
                                                            .min(2) as usize;
                                                        for _ in 0..needed {
                                                            let cur = active_standby.load(Ordering::SeqCst);
                                                            if cur >= 2 {
                                                                break;
                                                            }
                                                            active_standby.fetch_add(1, Ordering::SeqCst);
                                                            tokio::spawn(run_standby_cloud_bridge(
                                                                self.clone(),
                                                                relay_ws.clone(),
                                                                room.room_id.clone(),
                                                                room.host_token.clone(),
                                                                standby_cancel_rx.clone(),
                                                                active_standby.clone(),
                                                            ));
                                                        }
                                                    }
                                                    Some("spawn_bridge") => {
                                                        let conn_id = v.get("connId").and_then(|x| x.as_str()).unwrap_or_default().to_string();
                                                        let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("data").to_string();
                                                        let query = v.get("query").and_then(|x| x.as_str()).unwrap_or_default().to_string();
                                                        let ua = v.get("ua").and_then(|x| x.as_str()).unwrap_or("Android 5G").to_string();
                                                        if !conn_id.is_empty() {
                                                            tokio::spawn(run_cloud_host_bridge(
                                                                self.clone(),
                                                                relay_ws.clone(),
                                                                room.room_id.clone(),
                                                                room.host_token.clone(),
                                                                conn_id,
                                                                kind,
                                                                query,
                                                                ua,
                                                            ));
                                                        }
                                                    }
                                                    _ => {}
                                                }
                                            }
                                        }
                                        Some(Ok(TungMsg::Ping(payload))) => {
                                            last_inbound = std::time::Instant::now();
                                            if sink.send(TungMsg::Pong(payload)).await.is_err() {
                                                let _ = standby_cancel_tx.send(true);
                                                break;
                                            }
                                        }
                                        Some(Ok(TungMsg::Pong(_))) | Some(Ok(TungMsg::Binary(_))) => {
                                            last_inbound = std::time::Instant::now();
                                        }
                                        Some(Ok(TungMsg::Close(_))) | None | Some(Err(_)) => {
                                            let _ = standby_cancel_tx.send(true);
                                            break;
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                        let _ = standby_cancel_tx.send(true);
                        if is_primary {
                            self.sync.cloud_tunnel_online.store(false, Ordering::SeqCst);
                        }
                    }
                    _ => {
                        if is_primary {
                            self.sync.cloud_tunnel_online.store(false, Ordering::SeqCst);
                        }
                        tokio::select! {
                            _ = change_rx.changed() => {}
                            _ = tokio::time::sleep(Duration::from_millis(400)) => {}
                        }
                    }
                }
            }
        });
    }
}

async fn run_standby_cloud_bridge(
    st: Arc<TurboState>,
    relay_ws: String,
    room_id: String,
    host_token: String,
    mut cancel_rx: tokio::sync::watch::Receiver<bool>,
    active_standby: Arc<std::sync::atomic::AtomicUsize>,
) {
    struct StandbyGuard(Arc<std::sync::atomic::AtomicUsize>, bool);
    impl Drop for StandbyGuard {
        fn drop(&mut self) {
            if !self.1 {
                self.0.fetch_sub(1, Ordering::SeqCst);
            }
        }
    }
    let mut guard = StandbyGuard(active_standby, false);

    let standby_url = format!(
        "{}/ws/host-bridge-standby?roomId={}&hostToken={}",
        relay_ws, room_id, host_token
    );
    let Ok(Ok((mut bridge_ws, _))) =
        tokio::time::timeout(Duration::from_secs(8), connect_ws_smart(&standby_url)).await
    else {
        return;
    };

    loop {
        tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    let _ = bridge_ws.close(None).await;
                    return;
                }
            }
            msg = bridge_ws.next() => {
                match msg {
                    Some(Ok(TungMsg::Ping(payload))) => {
                        if bridge_ws.send(TungMsg::Pong(payload)).await.is_err() {
                            return;
                        }
                    }
                    Some(Ok(TungMsg::Text(txt))) => {
                        if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                            if v.get("type").and_then(|t| t.as_str()) == Some("claim_bridge") {
                                let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("data").to_string();
                                let query = v.get("query").and_then(|x| x.as_str()).unwrap_or_default().to_string();
                                let ua = v.get("ua").and_then(|x| x.as_str()).unwrap_or("Android 5G").to_string();
                                // Promoted out of standby pool into live mobile session -> decrement pool counter immediately
                                guard.0.fetch_sub(1, Ordering::SeqCst);
                                guard.1 = true;
                                serve_cloud_bridge_socket(st, bridge_ws, room_id, kind, query, ua).await;
                                return;
                            }
                        }
                    }
                    Some(Ok(TungMsg::Close(_))) | None | Some(Err(_)) => return,
                    _ => {}
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_cloud_host_bridge(
    st: Arc<TurboState>,
    relay_ws: String,
    room_id: String,
    host_token: String,
    conn_id: String,
    kind: String,
    query: String,
    ua: String,
) {
    let bridge_url = format!(
        "{}/ws/host-bridge?roomId={}&connId={}&hostToken={}",
        relay_ws, room_id, conn_id, host_token
    );
    let Ok(Ok((bridge_ws, _))) =
        tokio::time::timeout(Duration::from_secs(8), connect_ws_smart(&bridge_url)).await
    else {
        return;
    };

    serve_cloud_bridge_socket(st, bridge_ws, room_id, kind, query, ua).await;
}

async fn serve_cloud_bridge_socket(
    st: Arc<TurboState>,
    mut bridge_ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    room_id: String,
    kind: String,
    query: String,
    ua: String,
) {

    let params: HashMap<String, String> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();

    if kind == "pair" {
        let q_room = params.get("roomId").cloned().unwrap_or(room_id);
        let auth = params.get("auth").cloned().unwrap_or_default();
        let reply = evaluate_pairing_handshake(&st, &q_room, &auth, &ua).await;
        let _ = bridge_ws
            .send(TungMsg::Text(reply.to_string().into()))
            .await;
        let _ = bridge_ws.close(None).await;
        return;
    }

    // `kind == "data"`: Zero-Drop 4096-Frame Ring Replay Bridge over Global 5G Relay!
    let cred = params.get("auth").cloned().unwrap_or_default();
    let Some(dev) = st.sync.find_device_by_credential(&cred) else {
        let _ = bridge_ws
            .send(TungMsg::Close(Some(
                tokio_tungstenite::tungstenite::protocol::CloseFrame {
                    code: tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode::Library(4007),
                    reason: "device revoked".into(),
                },
            )))
            .await;
        let _ = bridge_ws.close(None).await;
        return;
    };

    let device_id = dev.info.deviceId.clone();
    if let Some(mut entry) = st.sync.devices.get_mut(&device_id) {
        entry.connected = true;
        entry.info.lastSeenAt = now_ms();
    }
    st.sync.broadcast_state();

    let session_key = params
        .get("session")
        .cloned()
        .unwrap_or_else(|| format!("wan-{}", device_id));
    let last_rx_seq = params
        .get("lastRxSeq")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    run_resumable_tung_bridge(st.clone(), bridge_ws, device_id.clone(), session_key, last_rx_seq)
        .await;

    if let Some(mut entry) = st.sync.devices.get_mut(&device_id) {
        entry.connected = false;
        entry.info.lastSeenAt = now_ms();
    }
    st.sync.broadcast_state();
}

async fn run_resumable_tung_bridge(
    st: Arc<TurboState>,
    mut mobile_ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    device_id: String,
    session_key: String,
    last_rx_seq: u64,
) {
    let reusable_session = if last_rx_seq > 0 {
        st.sync.bridge_sessions.get(&session_key).and_then(|existing| {
            if !existing.alive.load(Ordering::SeqCst) {
                return None;
            }
            let current_tx = existing.tx_seq.load(Ordering::SeqCst);
            let min_ring_seq = existing.ring.lock().front().map(|(s, _)| *s);
            let covered = match min_ring_seq {
                Some(first_seq) => first_seq <= last_rx_seq + 1 && last_rx_seq <= current_tx,
                None => last_rx_seq == current_tx,
            };
            if covered {
                Some(existing.clone())
            } else {
                None
            }
        })
    } else {
        None
    };

    let (session, resumed) = if let Some(existing) = reusable_session {
        (existing, true)
    } else {
        if let Some((_, stale)) = st.sync.bridge_sessions.remove(&session_key) {
            stale.alive.store(false, Ordering::SeqCst);
            let _ = stale.takeover_epoch();
        }
        match spawn_persistent_session(st.upstream_port, session_key.clone(), device_id.clone())
            .await
        {
            Ok(s) => {
                st.sync.bridge_sessions.insert(session_key.clone(), s.clone());
                (s, false)
            }
            Err(_) => {
                // Desktop RPC 上游暂不可用（重启/过载）：显式关闭并让手机立即重试，
                // 而不是让客户端空等 10s 建桥超时。
                let _ = mobile_ws
                    .send(TungMsg::Close(Some(
                        tokio_tungstenite::tungstenite::protocol::CloseFrame {
                            code: tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode::Library(1013),
                            reason: "upstream unavailable".into(),
                        },
                    )))
                    .await;
                return;
            }
        }
    };

    let (epoch, mut kill_rx) = session.takeover_epoch();
    let mut up_rx = session.from_upstream_tx.subscribe();

    let default_ws = resolve_default_conversation_workspace_dir();
    let open_frame = json!({
        "type": "bridge.open",
        "proto": 1,
        "deviceId": device_id,
        "resumed": resumed,
        "connected": true,
        "epoch": epoch,
        "transport": "aliyun-cn-5g-bgp",
        "defaultWorkspacePath": default_ws,
    });
    if mobile_ws
        .send(TungMsg::Text(open_frame.to_string().into()))
        .await
        .is_err()
    {
        return;
    }

    let effective_last_seq = if resumed { last_rx_seq } else { 0 };
    let mut delivered_up_to = effective_last_seq;
    for (seq, payload) in session.replay_since(effective_last_seq) {
        let _ = mobile_ws
            .send(TungMsg::Text(
                json!({ "type": "sync.seq", "seq": seq }).to_string().into(),
            ))
            .await;
        if mobile_ws
            .send(TungMsg::Binary(payload.to_vec().into()))
            .await
            .is_err()
        {
            return;
        }
        delivered_up_to = seq;
    }

    loop {
        tokio::select! {
            _ = &mut kill_rx => {
                let _ = mobile_ws.close(None).await;
                break;
            }
            Ok((seq, payload)) = up_rx.recv() => {
                if seq <= delivered_up_to {
                    continue;
                }
                let _ = mobile_ws
                    .send(TungMsg::Text(json!({ "type": "sync.seq", "seq": seq }).to_string().into()))
                    .await;
                if mobile_ws
                    .send(TungMsg::Binary(payload.to_vec().into()))
                    .await
                    .is_err()
                {
                    break;
                }
                delivered_up_to = seq;
            }
            msg = mobile_ws.next() => {
                match msg {
                    Some(Ok(TungMsg::Binary(b))) => {
                        session.rx_seq.fetch_add(1, Ordering::Relaxed);
                        let _ = session.to_upstream_tx.send(Bytes::from(b.to_vec()));
                    }
                    Some(Ok(TungMsg::Text(t))) => {
                        if let Ok(v) = serde_json::from_str::<Value>(&t) {
                            match v.get("type").and_then(|x| x.as_str()) {
                                Some("ping") => {
                                    if let Some(ack) = v.get("ack").and_then(|x| x.as_u64()) {
                                        session.ack_up_to(ack);
                                    }
                                    let _ = mobile_ws
                                        .send(TungMsg::Text(json!({ "type": "pong", "epoch": epoch }).to_string().into()))
                                        .await;
                                }
                                Some("ack") => {
                                    if let Some(ack) = v.get("seq").and_then(|x| x.as_u64()) {
                                        session.ack_up_to(ack);
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    Some(Ok(TungMsg::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
}

fn infer_device_name(ua: &str) -> String {
    if ua.contains("Android") {
        "Android 手机".into()
    } else if ua.contains("iPhone") || ua.contains("iPad") {
        "iOS 设备".into()
    } else {
        "移动远控设备".into()
    }
}

async fn handle_ws_data(
    ws: WebSocketUpgrade,
    Query(params): Query<HashMap<String, String>>,
    State(st): State<Arc<TurboState>>,
) -> Response {
    let room_id = params.get("roomId").cloned();
    let auth = params.get("auth").cloned();
    let resume_sid = params.get("session").cloned();
    let last_rx_seq = params
        .get("lastRxSeq")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    ws.on_upgrade(move |socket| async move {
        // Mode 1: QR-paired Mobile Bridge (`?roomId=...&auth=...`)
        if let (Some(_rid), Some(cred)) = (room_id, auth) {
            let Some(dev) = st.sync.find_device_by_credential(&cred) else {
                let mut s = socket;
                let _ = s
                    .send(WsMessage::Close(Some(axum::extract::ws::CloseFrame {
                        code: 4007,
                        reason: "device revoked".into(),
                    })))
                    .await;
                let _ = s.close().await;
                return;
            };
            let device_id = dev.info.deviceId.clone();
            if let Some(mut entry) = st.sync.devices.get_mut(&device_id) {
                entry.connected = true;
                entry.info.lastSeenAt = now_ms();
            }
            st.sync.broadcast_state();

            if let Some(sid) = resume_sid {
                // Persistent Resumable Ring-Replay Session (0ms Epoch Takeover + Zero-Drop Replay!)
                run_resumable_mobile_bridge(st.clone(), socket, device_id.clone(), sid, last_rx_seq)
                    .await;
            } else {
                // Standard `@lcode/web` `MirrorSessionGate` Bridge (0ms Epoch Takeover + Instant `bridge.open`!)
                run_standard_mobile_bridge(st.clone(), socket, device_id.clone()).await;
            }

            if let Some(mut entry) = st.sync.devices.get_mut(&device_id) {
                entry.connected = false;
                entry.info.lastSeenAt = now_ms();
            }
            st.sync.broadcast_state();
            return;
        }

        // Mode 2: Direct Desktop / Local WebSocket Proxy to `127.0.0.1:<upstream_port>/ws`
        run_direct_ws_proxy(st.upstream_port, socket).await;
    })
}

async fn spawn_persistent_session(
    upstream_port: u16,
    session_key: String,
    device_id: String,
) -> Result<Arc<ReplayableBridgeSession>> {
    let upstream_url = format!("ws://127.0.0.1:{}/ws", upstream_port);
    let (up_ws, _) = connect_async(&upstream_url).await?;
    let (mut up_sink, mut up_stream) = up_ws.split();

    let (to_up_tx, mut to_up_rx) = mpsc::unbounded_channel::<Bytes>();
    let (from_up_tx, _) = broadcast::channel::<(u64, Bytes)>(RING_CAPACITY);

    let session = Arc::new(ReplayableBridgeSession {
        session_key,
        device_id,
        alive: AtomicBool::new(true),
        epoch: AtomicU32::new(0),
        tx_seq: AtomicU64::new(0),
        rx_seq: AtomicU64::new(0),
        remote_ack: AtomicU64::new(0),
        ring: Mutex::new(VecDeque::with_capacity(512)),
        total_replayed: AtomicU64::new(0),
        total_reconnects: AtomicU64::new(0),
        to_upstream_tx: to_up_tx,
        from_upstream_tx: from_up_tx.clone(),
        active_mobile_killer: Mutex::new(None),
    });

    // Upstream writer task
    let sess_writer = session.clone();
    tokio::spawn(async move {
        while let Some(bytes) = to_up_rx.recv().await {
            if up_sink
                .send(TungMsg::Binary(bytes.to_vec().into()))
                .await
                .is_err()
            {
                break;
            }
        }
        sess_writer.alive.store(false, Ordering::SeqCst);
    });

    // Upstream reader -> 4096-Frame Ring Buffer + Broadcast
    let sess_reader = session.clone();
    tokio::spawn(async move {
        while let Some(Ok(msg)) = up_stream.next().await {
            match msg {
                TungMsg::Binary(b) => {
                    let (seq, bytes) = sess_reader.record_downstream(Bytes::from(b.to_vec()));
                    let _ = from_up_tx.send((seq, bytes));
                }
                TungMsg::Close(_) => break,
                _ => {}
            }
        }
        sess_reader.alive.store(false, Ordering::SeqCst);
    });

    Ok(session)
}

async fn run_resumable_mobile_bridge(
    st: Arc<TurboState>,
    mut mobile_ws: WebSocket,
    device_id: String,
    session_key: String,
    last_rx_seq: u64,
) {
    let reusable_session = if last_rx_seq > 0 {
        st.sync.bridge_sessions.get(&session_key).and_then(|existing| {
            if !existing.alive.load(Ordering::SeqCst) {
                return None;
            }
            let current_tx = existing.tx_seq.load(Ordering::SeqCst);
            let min_ring_seq = existing.ring.lock().front().map(|(s, _)| *s);
            let covered = match min_ring_seq {
                Some(first_seq) => first_seq <= last_rx_seq + 1 && last_rx_seq <= current_tx,
                None => last_rx_seq == current_tx,
            };
            if covered {
                Some(existing.clone())
            } else {
                None
            }
        })
    } else {
        None
    };

    let (session, resumed) = if let Some(existing) = reusable_session {
        (existing, true)
    } else {
        if let Some((_, stale)) = st.sync.bridge_sessions.remove(&session_key) {
            stale.alive.store(false, Ordering::SeqCst);
            let _ = stale.takeover_epoch();
        }
        match spawn_persistent_session(
            st.upstream_port,
            session_key.clone(),
            device_id.clone(),
        )
        .await
        {
            Ok(s) => {
                st.sync.bridge_sessions.insert(session_key.clone(), s.clone());
                (s, false)
            }
            Err(_) => {
                // 同云端桥：上游不可用时快速失败，让手机立刻重试。
                let _ = mobile_ws
                    .send(WsMessage::Close(Some(axum::extract::ws::CloseFrame {
                        code: 1013,
                        reason: "upstream unavailable".into(),
                    })))
                    .await;
                return;
            }
        }
    };

    // 0ms Instant Epoch Takeover!
    let (epoch, mut kill_rx) = session.takeover_epoch();
    let mut up_rx = session.from_upstream_tx.subscribe();

    let default_ws = resolve_default_conversation_workspace_dir();
    let open_frame = json!({
        "type": "bridge.open",
        "proto": 1,
        "deviceId": device_id,
        "resumed": resumed,
        "connected": true,
        "epoch": epoch,
        "defaultWorkspacePath": default_ws,
    });
    if mobile_ws
        .send(WsMessage::Text(open_frame.to_string().into()))
        .await
        .is_err()
    {
        return;
    }

    // Replay all missed frames > last_rx_seq from 4096-frame ring buffer!
    let effective_last_seq = if resumed { last_rx_seq } else { 0 };
    let mut delivered_up_to = effective_last_seq;
    for (seq, payload) in session.replay_since(effective_last_seq) {
        let _ = mobile_ws
            .send(WsMessage::Text(
                json!({ "type": "sync.seq", "seq": seq }).to_string().into(),
            ))
            .await;
        if mobile_ws.send(WsMessage::Binary(payload)).await.is_err() {
            return;
        }
        delivered_up_to = seq;
    }

    loop {
        tokio::select! {
            _ = &mut kill_rx => {
                // Superseded in 0ms by newer reconnect epoch!
                let _ = mobile_ws.close().await;
                break;
            }
            Ok((seq, payload)) = up_rx.recv() => {
                if seq <= delivered_up_to {
                    continue;
                }
                let _ = mobile_ws
                    .send(WsMessage::Text(json!({ "type": "sync.seq", "seq": seq }).to_string().into()))
                    .await;
                if mobile_ws.send(WsMessage::Binary(payload)).await.is_err() {
                    break;
                }
                delivered_up_to = seq;
            }
            msg = mobile_ws.recv() => {
                match msg {
                    Some(Ok(WsMessage::Binary(b))) => {
                        session.rx_seq.fetch_add(1, Ordering::Relaxed);
                        let _ = session.to_upstream_tx.send(b);
                    }
                    Some(Ok(WsMessage::Text(t))) => {
                        if let Ok(v) = serde_json::from_str::<Value>(&t) {
                            match v.get("type").and_then(|x| x.as_str()) {
                                Some("ping") => {
                                    if let Some(ack) = v.get("ack").and_then(|x| x.as_u64()) {
                                        session.ack_up_to(ack);
                                    }
                                    let _ = mobile_ws
                                        .send(WsMessage::Text(json!({ "type": "pong", "epoch": epoch }).to_string().into()))
                                        .await;
                                }
                                Some("ack") => {
                                    if let Some(ack) = v.get("seq").and_then(|x| x.as_u64()) {
                                        session.ack_up_to(ack);
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
}

async fn run_standard_mobile_bridge(
    st: Arc<TurboState>,
    mut mobile_ws: WebSocket,
    device_id: String,
) {
    // 0ms Epoch Takeover per device_id so stale sockets never block new connections!
    let key = format!("std-{}", device_id);
    let session = if let Some(existing) = st.sync.bridge_sessions.get(&key) {
        existing.clone()
    } else {
        let (dummy_tx, _) = mpsc::unbounded_channel();
        let (b_tx, _) = broadcast::channel(16);
        let s = Arc::new(ReplayableBridgeSession {
            session_key: key.clone(),
            device_id: device_id.clone(),
            alive: AtomicBool::new(true),
            epoch: AtomicU32::new(0),
            tx_seq: AtomicU64::new(0),
            rx_seq: AtomicU64::new(0),
            remote_ack: AtomicU64::new(0),
            ring: Mutex::new(VecDeque::new()),
            total_replayed: AtomicU64::new(0),
            total_reconnects: AtomicU64::new(0),
            to_upstream_tx: dummy_tx,
            from_upstream_tx: b_tx,
            active_mobile_killer: Mutex::new(None),
        });
        st.sync.bridge_sessions.insert(key, s.clone());
        s
    };
    let (_epoch, mut kill_rx) = session.takeover_epoch();

    let upstream_url = format!("ws://127.0.0.1:{}/ws", st.upstream_port);
    let Ok((up_ws, _)) = connect_async(&upstream_url).await else {
        let _ = mobile_ws.close().await;
        return;
    };
    let (mut up_sink, mut up_stream) = up_ws.split();

    let default_ws = resolve_default_conversation_workspace_dir();
    let open_frame = json!({
        "type": "bridge.open",
        "proto": 1,
        "deviceId": device_id,
        "resumed": false,
        "connected": true,
        "defaultWorkspacePath": default_ws,
    });
    if mobile_ws
        .send(WsMessage::Text(open_frame.to_string().into()))
        .await
        .is_err()
    {
        return;
    }

    loop {
        tokio::select! {
            _ = &mut kill_rx => {
                let _ = mobile_ws.close().await;
                break;
            }
            up_msg = up_stream.next() => {
                match up_msg {
                    Some(Ok(TungMsg::Binary(b))) => {
                        session.record_downstream(Bytes::from(b.to_vec()));
                        if mobile_ws.send(WsMessage::Binary(Bytes::from(b.to_vec()))).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(TungMsg::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
            mob_msg = mobile_ws.recv() => {
                match mob_msg {
                    Some(Ok(WsMessage::Binary(b))) => {
                        if up_sink.send(TungMsg::Binary(b.to_vec().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(WsMessage::Text(t))) => {
                        if t.contains("\"ping\"") {
                            let _ = mobile_ws.send(WsMessage::Text("{\"type\":\"pong\"}".into())).await;
                        }
                    }
                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
}

async fn run_direct_ws_proxy(upstream_port: u16, mut client_ws: WebSocket) {
    let upstream_url = format!("ws://127.0.0.1:{}/ws", upstream_port);
    let Ok((up_ws, _)) = connect_async(&upstream_url).await else {
        let _ = client_ws.close().await;
        return;
    };
    let (mut up_sink, mut up_stream) = up_ws.split();
    loop {
        tokio::select! {
            up_msg = up_stream.next() => {
                match up_msg {
                    Some(Ok(TungMsg::Binary(b))) => {
                        if client_ws.send(WsMessage::Binary(Bytes::from(b.to_vec()))).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(TungMsg::Text(t))) => {
                        if client_ws.send(WsMessage::Text(t.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(TungMsg::Ping(p))) => {
                        let _ = up_sink.send(TungMsg::Pong(p)).await;
                    }
                    Some(Ok(TungMsg::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
            cl_msg = client_ws.recv() => {
                match cl_msg {
                    Some(Ok(WsMessage::Binary(b))) => {
                        if up_sink.send(TungMsg::Binary(b.to_vec().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(WsMessage::Text(t))) => {
                        if up_sink.send(TungMsg::Text(t.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(WsMessage::Ping(p))) => {
                        let _ = client_ws.send(WsMessage::Pong(p)).await;
                    }
                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
}

// ============================================================================
// HTTP Reverse Proxy Fallback -> `http://127.0.0.1:<upstream_port>`
// ============================================================================

async fn handle_proxy_fallback(
    State(st): State<Arc<TurboState>>,
    req: Request,
) -> Response {
    let method = req.method().clone();
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or("/");
    let target_url = format!("http://127.0.0.1:{}{}", st.upstream_port, path_and_query);

    let req_headers = req.headers().clone();
    let Ok(body_bytes) = axum::body::to_bytes(req.into_body(), 64 * 1024 * 1024).await else {
        return (StatusCode::BAD_REQUEST, "Request body too large").into_response();
    };

    let Ok(req_method) = reqwest::Method::from_bytes(method.as_str().as_bytes()) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let mut builder = st.http_client.request(req_method, &target_url);
    for (k, v) in &req_headers {
        if k.as_str().eq_ignore_ascii_case("host")
            || k.as_str().eq_ignore_ascii_case("connection")
            || k.as_str().eq_ignore_ascii_case("content-length")
        {
            continue;
        }
        if let Ok(val_str) = v.to_str() {
            builder = builder.header(k.as_str(), val_str);
        }
    }
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes.to_vec());
    }

    match builder.send().await {
        Ok(up_resp) => {
            let status =
                StatusCode::from_u16(up_resp.status().as_u16()).unwrap_or(StatusCode::OK);
            let mut resp_builder = Response::builder().status(status);
            for (k, v) in up_resp.headers() {
                if k.as_str().eq_ignore_ascii_case("transfer-encoding")
                    || k.as_str().eq_ignore_ascii_case("connection")
                {
                    continue;
                }
                resp_builder = resp_builder.header(k.as_str(), v.as_bytes());
            }
            let bytes = up_resp.bytes().await.unwrap_or_default();
            resp_builder
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            format!("Upstream server 127.0.0.1:{} unavailable: {}", st.upstream_port, e),
        )
            .into_response(),
    }
}
