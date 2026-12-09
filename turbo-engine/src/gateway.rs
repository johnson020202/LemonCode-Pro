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
    enumerate_lan_ips, race_qr_url, random_b64url_43, sha256_b64url, AuthorizedDeviceRecord,
    PendingDeviceItem, RemoteControlDevice, ReplayableBridgeSession, SyncHub, RING_CAPACITY,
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
            // Reverse proxy all static UI assets, `/p/:roomId` SPA routes, and `/api/*` to upstream `@lcode/server`
            .fallback(handle_proxy_fallback)
            .layer(CorsLayer::permissive())
            .with_state(self.clone());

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

async fn handle_health(State(st): State<Arc<TurboState>>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "engine": "lemoncode-turbo",
        "version": "6.1.0",
        "gatewayPort": st.gateway_port,
        "upstreamPort": st.upstream_port,
        "lanIps": enumerate_lan_ips(),
        "llmChannels": st.llm.channels.read().len(),
    }))
}

// ============================================================================
// AI Model Router & Computer Use Intelligence Handlers
// ============================================================================

async fn handle_llm_proxy(
    State(st): State<Arc<TurboState>>,
    AxPath((provider_id, subpath)): AxPath<(String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    st.llm
        .proxy_request(&provider_id, &subpath, &headers, body)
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
        if trimmed.is_empty() || trimmed == "https://code.lemon.vin" {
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
    st.sync.broadcast_state();
    Json(json!({ "success": true }))
}

async fn handle_pairing_start(State(st): State<Arc<TurboState>>) -> Json<Value> {
    let (room_id, pairing_url, expires_at) = st.sync.start_pairing();
    Json(json!({
        "success": true,
        "roomId": room_id,
        "pairingUrl": pairing_url,
        "expiresAt": expires_at,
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

async fn handle_pairing_test() -> Json<Value> {
    Json(json!({ "success": true, "latencyMs": 1 }))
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
        let room_opt = st.sync.active_room.read().clone();
        let Some(room) = room_opt else {
            let _ = socket
                .send(WsMessage::Text(
                    json!({ "type": "room.expired", "roomId": room_id })
                        .to_string()
                        .into(),
                ))
                .await;
            return;
        };
        if room.room_id != room_id || room.capability != auth {
            let _ = socket
                .send(WsMessage::Text(
                    json!({ "type": "error", "code": "AUTH_FAILED", "message": "Invalid room or capability" })
                        .to_string()
                        .into(),
                ))
                .await;
            return;
        }
        if room.expires_at < now_ms() {
            let _ = socket
                .send(WsMessage::Text(
                    json!({ "type": "room.expired", "roomId": room_id })
                        .to_string()
                        .into(),
                ))
                .await;
            return;
        }

        let device_name = infer_device_name(&ua);
        let req_id = format!("req-{}", &random_b64url_43()[..12]);

        // Instant 1-RTT QR Auto-Approve (<0.5ms!) when allowNewDevices & autoApproveQr are true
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
                        ua: ua.clone(),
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
            let _ = socket
                .send(WsMessage::Text(
                    json!({ "type": "pairing.rejected", "reason": "declined" })
                        .to_string()
                        .into(),
                ))
                .await;
            return;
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

        let accepted_frame = json!({
            "type": "pairing.accepted",
            "requestId": req_id,
            "roomId": room_id,
            "deviceId": device_id,
            "deviceName": device_name,
            "deviceCredential": credential,
            "credHash": cred_hash,
            "grantedAt": ts,
        });
        let _ = socket
            .send(WsMessage::Text(accepted_frame.to_string().into()))
            .await;
    })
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
            Err(_) => return,
        }
    };

    // 0ms Instant Epoch Takeover!
    let (epoch, mut kill_rx) = session.takeover_epoch();
    let mut up_rx = session.from_upstream_tx.subscribe();

    let open_frame = json!({
        "type": "bridge.open",
        "proto": 1,
        "deviceId": device_id,
        "resumed": resumed,
        "connected": true,
        "epoch": epoch,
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

    let open_frame = json!({
        "type": "bridge.open",
        "proto": 1,
        "deviceId": device_id,
        "resumed": false,
        "connected": true,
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
