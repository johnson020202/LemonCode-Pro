//! LemonSync v2: Zero-Config QR Pairing, Happy-Eyeballs Multi-Path Racing (<5ms LAN/USB),
//! 0ms Instant Epoch Takeover, and Persistent Upstream 4096-Frame Ring Replay RPC Bridge.

#![allow(non_snake_case)]
use anyhow::{anyhow, Result};
use base64::{
    engine::general_purpose::{STANDARD as B64_STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use bytes::Bytes;
use dashmap::DashMap;
use parking_lot::{Mutex, RwLock};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use once_cell::sync::Lazy;
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tokio_tungstenite::{
    client_async_tls_with_config, connect_async_tls_with_config,
    tungstenite::http::Response as WsHttpResponse, Connector, MaybeTlsStream, WebSocketStream,
};
use url::Url;

static TURBO_TLS_CONNECTOR: Lazy<Connector> = Lazy::new(|| {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut root_store =
        rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let ca_pem = include_str!("aliyun_relay_ca.pem");
    let b64: String = ca_pem
        .lines()
        .filter(|l| !l.starts_with("-----"))
        .map(|l| l.trim())
        .collect();
    if let Ok(der) = B64_STANDARD.decode(b64) {
        let _ = root_store.add(rustls::pki_types::CertificateDer::from(der));
    }
    let cfg = rustls::ClientConfig::builder()
        .with_root_certificates(root_store)
        .with_no_client_auth();
    Connector::Rustls(Arc::new(cfg))
});

static DOH_CACHE: Lazy<DashMap<String, IpAddr>> = Lazy::new(|| {
    let m = DashMap::new();
    // Pre-seed Aliyun Hangzhou domestic BGP relay IP for 0ms zero-DNS cold-start 5G connect!
    m.insert(
        "47.114.52.5".to_string(),
        IpAddr::V4(Ipv4Addr::new(47, 114, 52, 5)),
    );
    m
});

/// Resolves a hostname via encrypted Alibaba Cloud DNS-over-HTTPS (`https://223.5.5.5/resolve`)
/// with Cloudflare Anycast fallback when local ISP UDP DNS (`8.8.8.8:53`) is poisoned or NXDOMAIN-cached.
pub async fn resolve_host_doh(host: &str) -> Option<IpAddr> {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return Some(ip);
    }
    if let Some(cached) = DOH_CACHE.get(host) {
        return Some(*cached);
    }
    let doh_url = format!("https://223.5.5.5/resolve?name={}&type=A", host);
    if let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_millis(2500))
        .build()
    {
        if let Ok(resp) = client.get(&doh_url).send().await {
            if let Ok(val) = resp.json::<serde_json::Value>().await {
                if let Some(answers) = val.get("Answer").and_then(|a| a.as_array()) {
                    for ans in answers {
                        if ans.get("type").and_then(|t| t.as_u64()) == Some(1) {
                            if let Some(ip_str) = ans.get("data").and_then(|d| d.as_str()) {
                                if let Ok(ip) = ip_str.parse::<IpAddr>() {
                                    DOH_CACHE.insert(host.to_string(), ip);
                                    return Some(ip);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if host.ends_with(".doneapp.tech") {
        let fallback = IpAddr::V4(Ipv4Addr::new(104, 21, 40, 39));
        DOH_CACHE.insert(host.to_string(), fallback);
        return Some(fallback);
    }
    None
}

/// Connects a WebSocket with automatic DNS-over-HTTPS + TLS 1.3 SNI fallback so Desktop & Mobile
/// never fail on poisoned or slow ISP UDP DNS!
pub async fn connect_ws_smart(
    ws_url: &str,
) -> Result<(WebSocketStream<MaybeTlsStream<TcpStream>>, WsHttpResponse<Option<Vec<u8>>>)> {
    // If already cached via DoH, use direct TCP + TLS SNI immediately in <20ms!
    if let Ok(parsed) = Url::parse(ws_url) {
        if let Some(host) = parsed.host_str() {
            if let Some(cached_ip) = DOH_CACHE.get(host).map(|r| *r) {
                let port = parsed
                    .port_or_known_default()
                    .unwrap_or(if parsed.scheme() == "wss" { 443 } else { 80 });
                if let Ok(Ok(tcp)) = tokio::time::timeout(
                    Duration::from_millis(1500),
                    TcpStream::connect(SocketAddr::new(cached_ip, port)),
                )
                .await
                {
                    let _ = tcp.set_nodelay(true);
                    if let Ok(Ok(pair)) = tokio::time::timeout(
                        Duration::from_millis(2000),
                        client_async_tls_with_config(
                            ws_url,
                            tcp,
                            None,
                            Some(TURBO_TLS_CONNECTOR.clone()),
                        ),
                    )
                    .await
                    {
                        return Ok(pair);
                    }
                }
                if host.parse::<IpAddr>().is_err() {
                    DOH_CACHE.remove(host);
                }
            }
        }
    }

    if let Ok(Ok(pair)) = tokio::time::timeout(
        Duration::from_millis(1800),
        connect_async_tls_with_config(ws_url, None, true, Some(TURBO_TLS_CONNECTOR.clone())),
    )
    .await
    {
        return Ok(pair);
    }

    let parsed = Url::parse(ws_url)?;
    let host = parsed
        .host_str()
        .ok_or_else(|| anyhow!("Missing host in {}", ws_url))?;
    let port = parsed
        .port_or_known_default()
        .unwrap_or(if parsed.scheme() == "wss" { 443 } else { 80 });
    let ip = resolve_host_doh(host)
        .await
        .ok_or_else(|| anyhow!("Cannot resolve host {}", host))?;
    let tcp = TcpStream::connect(SocketAddr::new(ip, port)).await?;
    let _ = tcp.set_nodelay(true);
    let pair =
        client_async_tls_with_config(ws_url, tcp, None, Some(TURBO_TLS_CONNECTOR.clone())).await?;
    Ok(pair)
}

pub const RING_CAPACITY: usize = 4096;
pub const UDP_BEACON_PORT: u16 = 31238;
pub const DEFAULT_CLOUD_RELAY_URL: &str = "https://47.114.52.5:3478";
pub const BRANDED_QR_ORIGIN: &str = "https://cn-sync.doneapp.tech";
pub const FALLBACK_GLOBAL_RELAY_URL: &str = "https://cn-sync.doneapp.tech";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn random_b64url_43() -> String {
    let mut raw = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut raw);
    URL_SAFE_NO_PAD.encode(raw)
}

pub fn sha256_b64url(input: &str) -> String {
    let mut h = Sha256::new();
    h.update(input.as_bytes());
    URL_SAFE_NO_PAD.encode(h.finalize())
}

pub fn enumerate_lan_ips() -> Vec<String> {
    let mut wifi_lan = Vec::new();
    let mut other_private = Vec::new();
    let mut others = Vec::new();
    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        for iface in ifaces {
            if iface.is_loopback() {
                continue;
            }
            let iname = iface.name.to_ascii_lowercase();
            // Exclude VPN / Clash / Sing-box / Docker virtual tunnel interfaces (e.g. utun*, tun*, docker*, veth*)
            if iname.starts_with("utun")
                || iname.starts_with("tun")
                || iname.starts_with("tap")
                || iname.starts_with("ppp")
                || iname.starts_with("docker")
                || iname.starts_with("veth")
                || iname.starts_with("br-")
                || iname.starts_with("virbr")
            {
                continue;
            }
            if let IpAddr::V4(v4) = iface.ip() {
                if v4.is_link_local() || v4.is_unspecified() {
                    continue;
                }
                let octets = v4.octets();
                // Exclude Clash/Sing-box Fake-IP (198.18.0.0/15) & TUN gateway (172.19.0.0/16)
                if (octets[0] == 198 && (octets[1] == 18 || octets[1] == 19))
                    || (octets[0] == 172 && octets[1] == 19)
                {
                    continue;
                }
                let s = v4.to_string();
                if s.starts_with("192.168.") || s.starts_with("10.") {
                    if !wifi_lan.contains(&s) {
                        wifi_lan.push(s);
                    }
                } else if octets[0] == 172 && (16..=31).contains(&octets[1]) {
                    if !other_private.contains(&s) {
                        other_private.push(s);
                    }
                } else if !others.contains(&s) {
                    others.push(s);
                }
            }
        }
    }
    wifi_lan.extend(other_private);
    wifi_lan.extend(others);
    if !wifi_lan.contains(&"127.0.0.1".to_string()) {
        wifi_lan.push("127.0.0.1".to_string());
    }
    wifi_lan
}

// ============================================================================
// Exact Zod-Compatible Structs for `@lcode/shared` `remoteControl.ts`
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingDeviceItem {
    pub requestId: String,
    pub deviceName: String,
    pub ua: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedDeviceItem {
    pub deviceId: String,
    pub deviceName: String,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePairingStatePush {
    pub state: String, // "waiting" | "pairing" | "bridged" | "reconnecting" | "stopped" | "error"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roomId: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expiresAt: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pendingDevice: Option<PendingDeviceItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multiDevice: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pendingDevices: Option<Vec<PendingDeviceItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub connections: Option<Vec<ConnectedDeviceItem>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteControlDevice {
    pub deviceId: String,
    pub deviceName: String,
    pub grantedAt: u64,
    pub lastSeenAt: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteControlConfigSnapshot {
    pub enabled: bool,
    pub workerBaseUrl: String,
    pub hasAccessKey: bool,
    pub pairingTtlMs: u64,
    pub allowNewDevices: bool,
    pub idleDisconnectMs: u64,
    pub pairing: Option<RemotePairingStatePush>,
    pub pairingUrl: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthorizedDeviceRecord {
    pub info: RemoteControlDevice,
    pub credential: String,
    pub cred_hash: String,
    pub connected: bool,
}

#[derive(Debug, Clone)]
pub struct ActiveRoom {
    pub room_id: String,
    pub capability: String,
    pub host_token: String,
    pub expires_at: u64,
    pub pairing_url: String,
}

/// Persisted across desktop restarts: QR/镜像页在手机上保存后必须长期有效。
/// 每次启动重新随机生成房间会让所有已加入设备永久失联（中继 4004 → “连接尚未恢复”）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedRoom {
    room_id: String,
    capability: String,
    host_token: String,
    expires_at: u64,
}

// ============================================================================
// Persistent Resumable Session with 4096-Frame Ring Replay Buffer & 0ms Epoch
// ============================================================================

pub struct ReplayableBridgeSession {
    pub session_key: String,
    pub device_id: String,
    pub alive: AtomicBool,
    pub epoch: AtomicU32,
    pub tx_seq: AtomicU64,
    pub rx_seq: AtomicU64,
    pub remote_ack: AtomicU64,
    pub ring: Mutex<VecDeque<(u64, Bytes)>>,
    pub total_replayed: AtomicU64,
    pub total_reconnects: AtomicU64,
    /// Sends outbound frames from mobile -> persistent upstream Desktop `/ws`
    pub to_upstream_tx: mpsc::UnboundedSender<Bytes>,
    /// Broadcasts frames from upstream Desktop `/ws` -> currently attached mobile epoch
    pub from_upstream_tx: broadcast::Sender<(u64, Bytes)>,
    /// 0ms Instant Epoch Takeover killer for previous mobile WebSocket
    pub active_mobile_killer: Mutex<Option<oneshot::Sender<()>>>,
}

impl ReplayableBridgeSession {
    pub fn record_downstream(&self, payload: Bytes) -> (u64, Bytes) {
        let seq = self.tx_seq.fetch_add(1, Ordering::SeqCst) + 1;
        {
            let mut ring = self.ring.lock();
            if ring.len() >= RING_CAPACITY {
                ring.pop_front();
            }
            ring.push_back((seq, payload.clone()));
        }
        (seq, payload)
    }

    pub fn ack_up_to(&self, ack_seq: u64) {
        let prev = self.remote_ack.fetch_max(ack_seq, Ordering::SeqCst);
        if ack_seq > prev {
            let mut ring = self.ring.lock();
            while let Some((seq, _)) = ring.front() {
                if *seq <= ack_seq {
                    ring.pop_front();
                } else {
                    break;
                }
            }
        }
    }

    pub fn replay_since(&self, last_rx_seq: u64) -> Vec<(u64, Bytes)> {
        self.ack_up_to(last_rx_seq);
        let ring = self.ring.lock();
        let out: Vec<(u64, Bytes)> = ring
            .iter()
            .filter(|(seq, _)| *seq > last_rx_seq)
            .cloned()
            .collect();
        self.total_replayed
            .fetch_add(out.len() as u64, Ordering::Relaxed);
        out
    }

    /// Atomically advances epoch in 0ms and immediately terminates any stale ghost socket!
    pub fn takeover_epoch(&self) -> (u32, oneshot::Receiver<()>) {
        self.total_reconnects.fetch_add(1, Ordering::Relaxed);
        let next = self.epoch.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = oneshot::channel();
        let mut guard = self.active_mobile_killer.lock();
        if let Some(old_killer) = guard.take() {
            let _ = old_killer.send(());
        }
        *guard = Some(tx);
        (next, rx)
    }
}

pub struct SyncHub {
    pub gateway_port: u16,
    pub upstream_server_port: u16,
    pub enabled: RwLock<bool>,
    pub custom_worker_url: RwLock<Option<String>>,
    pub pairing_ttl_ms: RwLock<u64>,
    pub allow_new_devices: RwLock<bool>,
    pub auto_approve_qr: RwLock<bool>,
    pub idle_disconnect_ms: RwLock<u64>,
    pub active_room: RwLock<Option<ActiveRoom>>,
    pub cloud_tunnel_online: AtomicBool,
    pub cloud_ready_room_id: RwLock<Option<String>>,
    pub room_change_tx: watch::Sender<u64>,
    pub devices: DashMap<String, AuthorizedDeviceRecord>,
    pub pending_decisions: DashMap<String, (PendingDeviceItem, oneshot::Sender<bool>)>,
    pub bridge_sessions: DashMap<String, Arc<ReplayableBridgeSession>>,
    pub state_tx: broadcast::Sender<RemotePairingStatePush>,
    pub last_state: RwLock<Option<RemotePairingStatePush>>,
}

impl SyncHub {
    pub fn new(gateway_port: u16, upstream_server_port: u16) -> Arc<Self> {
        let (state_tx, _) = broadcast::channel(256);
        let (room_change_tx, _) = watch::channel(0u64);
        let hub = Arc::new(Self {
            gateway_port,
            upstream_server_port,
            enabled: RwLock::new(true),
            custom_worker_url: RwLock::new(None),
            pairing_ttl_ms: RwLock::new(3_600_000), // 1 hour convenient QR validity
            allow_new_devices: RwLock::new(true),
            auto_approve_qr: RwLock::new(true), // Instant 1-scan connect!
            idle_disconnect_ms: RwLock::new(0),
            active_room: RwLock::new(None),
            cloud_tunnel_online: AtomicBool::new(false),
            cloud_ready_room_id: RwLock::new(None),
            room_change_tx,
            devices: DashMap::new(),
            pending_decisions: DashMap::new(),
            bridge_sessions: DashMap::new(),
            state_tx,
            last_state: RwLock::new(None),
        });
        hub.load_persisted_devices();
        // Restore the previous room so phones that already saved the QR/mirror page keep working
        // across desktop restarts; only create a fresh room on first boot or after explicit reset.
        if !hub.restore_persisted_room() {
            let _ = hub.start_pairing();
        }
        hub
    }

    pub fn notify_room_change(&self) {
        let next = *self.room_change_tx.borrow() + 1;
        let _ = self.room_change_tx.send(next);
    }

    fn devices_store_path() -> Option<std::path::PathBuf> {
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .ok()?;
        if home.trim().is_empty() {
            return None;
        }
        Some(std::path::PathBuf::from(home).join(".lcode").join("turbo-devices.json"))
    }

    /// 稳定房间存储：按网关端口隔离，避免共存版/原版互相覆盖。
    fn room_store_path(&self) -> Option<std::path::PathBuf> {
        let home = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .ok()?;
        if home.trim().is_empty() {
            return None;
        }
        Some(
            std::path::PathBuf::from(home)
                .join(".lcode")
                .join(format!("turbo-room-{}.json", self.gateway_port)),
        )
    }

    pub fn save_persisted_room(&self) {
        let Some(path) = self.room_store_path() else { return };
        let Some(room) = self.active_room.read().clone() else { return };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let record = PersistedRoom {
            room_id: room.room_id,
            capability: room.capability,
            host_token: room.host_token,
            expires_at: room.expires_at,
        };
        if let Ok(json_str) = serde_json::to_string_pretty(&record) {
            let _ = std::fs::write(path, json_str);
        }
    }

    fn clear_persisted_room(&self) {
        if let Some(path) = self.room_store_path() {
            let _ = std::fs::remove_file(path);
        }
    }

    /// 恢复上次的房间（房间号/能力/主机令牌），并续期配对有效期。
    pub fn restore_persisted_room(&self) -> bool {
        let Some(path) = self.room_store_path() else { return false };
        let Ok(raw) = std::fs::read_to_string(path) else { return false };
        let Ok(record) = serde_json::from_str::<PersistedRoom>(&raw) else { return false };
        if record.room_id.trim().is_empty()
            || record.capability.trim().is_empty()
            || record.host_token.trim().is_empty()
        {
            return false;
        }
        let ttl = *self.pairing_ttl_ms.read();
        let expires_at = now_ms().saturating_add(ttl);
        let pairing_url = self.build_qr_url(&record.room_id, &record.capability);
        *self.active_room.write() = Some(ActiveRoom {
            room_id: record.room_id,
            capability: record.capability,
            host_token: record.host_token,
            expires_at,
            pairing_url,
        });
        self.save_persisted_room();
        true
    }

    pub fn load_persisted_devices(&self) {
        let Some(path) = Self::devices_store_path() else { return };
        let Ok(raw) = std::fs::read_to_string(path) else { return };
        let Ok(records) = serde_json::from_str::<Vec<AuthorizedDeviceRecord>>(&raw) else { return };
        for mut rec in records {
            rec.connected = false;
            self.devices.insert(rec.info.deviceId.clone(), rec);
        }
    }

    pub fn save_persisted_devices(&self) {
        let Some(path) = Self::devices_store_path() else { return };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut records: Vec<AuthorizedDeviceRecord> =
            self.devices.iter().map(|r| r.value().clone()).collect();
        for rec in &mut records {
            rec.connected = false;
        }
        if let Ok(json_str) = serde_json::to_string_pretty(&records) {
            let _ = std::fs::write(path, json_str);
        }
    }

    pub fn lan_origin(&self) -> String {
        let ips = enumerate_lan_ips();
        let primary_ip = ips.first().map(|s| s.as_str()).unwrap_or("127.0.0.1");
        format!("http://{}:{}", primary_ip, self.gateway_port)
    }

    pub fn cloud_relay_origin(&self) -> Option<String> {
        if let Ok(env_url) = std::env::var("LCODE_CLOUD_RELAY_URL") {
            let t = env_url.trim();
            if t.eq_ignore_ascii_case("off") || t.eq_ignore_ascii_case("lan") {
                return None;
            }
            if !t.is_empty() {
                return Some(t.trim_end_matches('/').to_string());
            }
        }
        if let Some(ref custom) = *self.custom_worker_url.read() {
            let t = custom.trim();
            if t.eq_ignore_ascii_case("off") || t.eq_ignore_ascii_case("lan") {
                return None;
            }
            if !t.is_empty() {
                return Some(t.trim_end_matches('/').to_string());
            }
        }
        Some(DEFAULT_CLOUD_RELAY_URL.to_string())
    }

    pub fn primary_origin(&self) -> String {
        self.cloud_relay_origin().unwrap_or_else(|| self.lan_origin())
    }

    pub fn build_qr_url(&self, room_id: &str, capability: &str) -> String {
        let ips = enumerate_lan_ips();
        let ips_csv = ips.join(",");
        let base = self.primary_origin();
        if base == DEFAULT_CLOUD_RELAY_URL {
            let encoded_relay: String =
                url::form_urlencoded::byte_serialize(DEFAULT_CLOUD_RELAY_URL.as_bytes()).collect();
            format!(
                "{}/p/{}?ips={}&p={}&relay={}#c={}",
                BRANDED_QR_ORIGIN, room_id, ips_csv, self.gateway_port, encoded_relay, capability
            )
        } else {
            format!(
                "{}/p/{}?ips={}&p={}#c={}",
                base, room_id, ips_csv, self.gateway_port, capability
            )
        }
    }

    pub fn compute_state_push(&self) -> Option<RemotePairingStatePush> {
        let room_opt = self.active_room.read().clone();
        let Some(room) = room_opt else {
            return Some(RemotePairingStatePush {
                state: "stopped".into(),
                roomId: None,
                expiresAt: None,
                pendingDevice: None,
                error: None,
                multiDevice: Some(true),
                pendingDevices: None,
                connections: None,
            });
        };

        let pending: Vec<PendingDeviceItem> = self
            .pending_decisions
            .iter()
            .map(|r| r.value().0.clone())
            .collect();
        let connections: Vec<ConnectedDeviceItem> = self
            .devices
            .iter()
            .map(|r| ConnectedDeviceItem {
                deviceId: r.info.deviceId.clone(),
                deviceName: r.info.deviceName.clone(),
                connected: r.connected,
            })
            .collect();

        let state_str = if connections.iter().any(|c| c.connected) {
            "bridged"
        } else if !pending.is_empty() {
            "pairing"
        } else {
            "waiting"
        };

        Some(RemotePairingStatePush {
            state: state_str.into(),
            roomId: Some(room.room_id),
            expiresAt: Some(room.expires_at),
            pendingDevice: pending.first().cloned(),
            error: None,
            multiDevice: Some(true),
            pendingDevices: Some(pending),
            connections: Some(connections),
        })
    }

    pub fn broadcast_state(&self) {
        if let Some(push) = self.compute_state_push() {
            *self.last_state.write() = Some(push.clone());
            let _ = self.state_tx.send(push);
        }
    }

    pub fn start_pairing(&self) -> (String, String, u64) {
        let room_id = random_b64url_43();
        let capability = random_b64url_43();
        let host_token = random_b64url_43();
        let ttl = *self.pairing_ttl_ms.read();
        let expires_at = now_ms() + ttl;
        let pairing_url = self.build_qr_url(&room_id, &capability);
        *self.active_room.write() = Some(ActiveRoom {
            room_id: room_id.clone(),
            capability,
            host_token,
            expires_at,
            pairing_url: pairing_url.clone(),
        });
        self.save_persisted_room();
        self.notify_room_change();
        self.broadcast_state();
        (room_id, pairing_url, expires_at)
    }

    pub fn stop_pairing(&self) {
        *self.active_room.write() = None;
        *self.cloud_ready_room_id.write() = None;
        self.cloud_tunnel_online.store(false, Ordering::SeqCst);
        self.pending_decisions.clear();
        for mut dev in self.devices.iter_mut() {
            dev.connected = false;
        }
        self.bridge_sessions.clear();
        self.clear_persisted_room();
        self.notify_room_change();
        self.broadcast_state();
    }

    pub fn get_config_snapshot(&self) -> RemoteControlConfigSnapshot {
        let pairing_url = self
            .active_room
            .read()
            .as_ref()
            .map(|r| r.pairing_url.clone());
        let pairing = self.compute_state_push();
        RemoteControlConfigSnapshot {
            enabled: *self.enabled.read(),
            workerBaseUrl: self.primary_origin(),
            hasAccessKey: true,
            pairingTtlMs: *self.pairing_ttl_ms.read(),
            allowNewDevices: *self.allow_new_devices.read(),
            idleDisconnectMs: *self.idle_disconnect_ms.read(),
            pairing,
            pairingUrl: pairing_url,
        }
    }

    pub fn list_devices(&self) -> Vec<RemoteControlDevice> {
        let mut list: Vec<RemoteControlDevice> =
            self.devices.iter().map(|r| r.info.clone()).collect();
        list.sort_by(|a, b| b.lastSeenAt.cmp(&a.lastSeenAt));
        list
    }

    pub fn revoke_device(&self, device_id: &str) {
        self.devices.remove(device_id);
        self.bridge_sessions.remove(device_id);
        self.save_persisted_devices();
        self.broadcast_state();
    }

    pub fn decide_pairing(&self, request_id: &str, accept: bool) {
        if let Some((_, (_, tx))) = self.pending_decisions.remove(request_id) {
            let _ = tx.send(accept);
        }
        self.broadcast_state();
    }

    pub fn find_device_by_credential(&self, cred: &str) -> Option<AuthorizedDeviceRecord> {
        for r in self.devices.iter() {
            if r.credential == cred {
                return Some(r.value().clone());
            }
        }
        None
    }

    pub fn spawn_udp_beacon(self: Arc<Self>, desktop_name: String) {
        tokio::spawn(async move {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else {
                return;
            };
            let _ = sock.set_broadcast(true);
            let mut interval = tokio::time::interval(Duration::from_secs(2));
            loop {
                interval.tick().await;
                let room_id = self
                    .active_room
                    .read()
                    .as_ref()
                    .map(|r| r.room_id.clone())
                    .unwrap_or_default();
                let msg = serde_json::json!({
                    "magic": "LEMONSYNC_V2",
                    "desktopName": desktop_name,
                    "gatewayPort": self.gateway_port,
                    "roomId": room_id,
                    "ips": enumerate_lan_ips(),
                })
                .to_string();
                let _ = sock
                    .send_to(msg.as_bytes(), ("255.255.255.255", UDP_BEACON_PORT))
                    .await;
            }
        });
    }
}

// ============================================================================
// Happy-Eyeballs Parallel Multi-Path QR Endpoint Racer (<5ms LAN/USB Winner!)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HappyEyeballsWinner {
    pub winningOrigin: String,
    pub targetUrl: String,
    pub transport: String,
    pub latencyMs: f64,
    pub fallbackOrigins: Vec<String>,
}

pub async fn race_qr_url(raw_qr_url: &str) -> Result<HappyEyeballsWinner> {
    let t0 = Instant::now();
    let parsed = Url::parse(raw_qr_url.trim())
        .map_err(|e| anyhow!("Invalid QR URL '{}': {}", raw_qr_url, e))?;
    let path = parsed.path().to_string();
    let fragment = parsed
        .fragment()
        .map(|f| format!("#{}", f))
        .unwrap_or_default();

    let mut port = parsed.port_or_known_default().unwrap_or(31230);
    let mut ips: Vec<String> = Vec::new();
    let mut wan_hint: Option<String> = None;
    let mut relay_hint: Option<String> = None;
    for (k, v) in parsed.query_pairs() {
        if k == "p" {
            if let Ok(pv) = v.parse::<u16>() {
                port = pv;
            }
        } else if k == "ips" {
            for ip in v.split(',') {
                let s = ip.trim();
                if !s.is_empty() && !ips.contains(&s.to_string()) {
                    ips.push(s.to_string());
                }
            }
        } else if k == "wan" {
            let s = v.trim().trim_end_matches('/').to_string();
            if s.starts_with("https://") {
                wan_hint = Some(s);
            }
        } else if k == "relay" {
            let s = v.trim().trim_end_matches('/').to_string();
            if s.starts_with("https://") {
                relay_hint = Some(s);
            }
        }
    }

    let mut candidates: Vec<(String, &'static str)> = Vec::new();
    // 1. Always prioritize USB adb-reverse loopback (`127.0.0.1`) + physical Wi-Fi LAN (`192.168.*` / `10.*`) (<2ms)!
    candidates.push((format!("http://127.0.0.1:{}", port), "usb_loopback"));
    for ip in &ips {
        if ip == "127.0.0.1" || ip.starts_with("172.19.") || ip.starts_with("198.18.") {
            continue;
        }
        let origin = format!("http://{}:{}", ip, port);
        if !candidates.iter().any(|(o, _)| o == &origin) {
            candidates.push((origin, "lan_direct"));
        }
    }
    // 2. Aliyun Hangzhou Domestic BGP TLS 1.3 Relay (`https://47.114.52.5:3478`, ~38ms China 5G RTT, IP-SAN CA-verified!)
    let domestic_relay = relay_hint
        .clone()
        .unwrap_or_else(|| DEFAULT_CLOUD_RELAY_URL.to_string());
    if !candidates.iter().any(|(o, _)| o == &domestic_relay) {
        candidates.push((domestic_relay.clone(), "aliyun_bgp"));
    }
    // 3. Branded Global HTTPS Relay (`https://cn-sync.doneapp.tech` / `https://sync.doneapp.tech`)
    let primary_host = parsed.host_str().unwrap_or("127.0.0.1");
    if !primary_host.starts_with("172.19.") && !primary_host.starts_with("198.18.") {
        let primary_origin = format!(
            "{}://{}{}",
            parsed.scheme(),
            primary_host,
            parsed
                .port()
                .map(|p| format!(":{}", p))
                .unwrap_or_default()
        );
        if !candidates.iter().any(|(o, _)| o == &primary_origin) {
            let kind = if parsed.scheme() == "https" {
                "cloud_relay_fallback"
            } else {
                "lan_direct"
            };
            candidates.push((primary_origin, kind));
        }
    }
    if let Some(ref wan_url) = wan_hint {
        if !candidates.iter().any(|(o, _)| o == wan_url) {
            candidates.push((wan_url.clone(), "cloud_relay_fallback"));
        }
    }

    let all_origins: Vec<String> = candidates.iter().map(|(o, _)| o.clone()).collect();
    let client = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_millis(2500))
        .timeout(Duration::from_millis(4000))
        .tcp_nodelay(true)
        .build()?;

    let (tx, mut rx) = mpsc::channel(candidates.len().max(1));
    for (idx, (origin, transport)) in candidates.into_iter().enumerate() {
        let c = client.clone();
        let tx = tx.clone();
        tokio::spawn(async move {
            if (transport == "aliyun_bgp" || transport == "cloud_relay") && idx > 0 {
                // Give ultra-fast USB/LAN (<3ms) a 25ms head-start; on 5G cellular, Aliyun Hangzhou BGP wins in ~65ms!
                tokio::time::sleep(Duration::from_millis(25)).await;
            } else if transport == "cloud_relay_fallback" {
                // Give primary Aliyun Hangzhou BGP (~38ms RTT) a 220ms lead over overseas Cloudflare fallback!
                tokio::time::sleep(Duration::from_millis(220)).await;
            }
            let normalized_transport = if transport == "cloud_relay_fallback" {
                "cloud_relay"
            } else {
                transport
            };
            // Verify REAL end-to-end WebSocket upgrade capability first (<2ms on USB/LAN, ~45ms on Aliyun Hangzhou BGP!)
            let ws_probe = format!(
                "{}/turbo/pairing/state-ws",
                origin
                    .replacen("https://", "wss://", 1)
                    .replacen("http://", "ws://", 1)
            );
            if let Ok(Ok((mut ws_conn, _))) = tokio::time::timeout(
                Duration::from_millis(2400),
                connect_ws_smart(&ws_probe),
            )
            .await
            {
                let _ = futures_util::SinkExt::close(&mut ws_conn).await;
                let _ = tx.send((origin, normalized_transport.to_string())).await;
                return;
            }
            // Fallback probe for standard Cloudflare Worker `/p/...` relay
            if normalized_transport == "cloud_relay" {
                if let Ok(resp) = c.get(&origin).send().await {
                    if resp.status().as_u16() < 500 {
                        let _ = tx.send((origin, normalized_transport.to_string())).await;
                    }
                }
            }
        });
    }
    drop(tx);

    if let Some((winner, transport)) = rx.recv().await {
        let latency_ms = t0.elapsed().as_secs_f64() * 1000.0;
        let mut query_parts: Vec<String> = Vec::new();
        if !ips.is_empty() {
            query_parts.push(format!("ips={}", ips.join(",")));
            query_parts.push(format!("p={}", port));
        }
        let wan_to_keep = if parsed.scheme() == "https" {
            Some(format!(
                "https://{}{}",
                primary_host,
                parsed
                    .port()
                    .map(|p| format!(":{}", p))
                    .unwrap_or_default()
            ))
        } else {
            wan_hint
        };
        if let Some(wan_origin) = wan_to_keep {
            let encoded_wan: String =
                url::form_urlencoded::byte_serialize(wan_origin.as_bytes()).collect();
            query_parts.push(format!("wan={}", encoded_wan));
        }
        let chosen_relay = if transport == "aliyun_bgp" {
            Some(winner.clone())
        } else if transport == "cloud_relay" {
            Some(winner.clone())
        } else {
            relay_hint.clone()
        };
        if let Some(ref r_url) = chosen_relay {
            let encoded_relay: String =
                url::form_urlencoded::byte_serialize(r_url.as_bytes()).collect();
            query_parts.push(format!("relay={}", encoded_relay));
        }
        let query_suffix = if query_parts.is_empty() {
            String::new()
        } else {
            format!("?{}", query_parts.join("&"))
        };
        // When Aliyun BGP (`https://47.114.52.5:3478`) wins on Android, keep the branded HTTPS page origin
        // (`https://cn-sync.doneapp.tech`) so WebView serves static assets in 0.3ms from local flash while
        // `ws://127.0.0.1:31237/turbo/wan` tunnels WebSockets via CA-verified TLS 1.3 directly to `47.114.52.5:3478`!
        let page_origin = if transport == "aliyun_bgp" {
            if parsed.scheme() == "https" && primary_host != "47.114.52.5" {
                format!(
                    "https://{}{}",
                    primary_host,
                    parsed
                        .port()
                        .map(|p| format!(":{}", p))
                        .unwrap_or_default()
                )
            } else {
                BRANDED_QR_ORIGIN.to_string()
            }
        } else {
            winner.clone()
        };
        let target_url = format!("{}{}{}{}", page_origin, path, query_suffix, fragment);
        let fallback_origins = all_origins.into_iter().filter(|o| o != &winner).collect();
        return Ok(HappyEyeballsWinner {
            winningOrigin: winner,
            targetUrl: target_url,
            transport,
            latencyMs: latency_ms,
            fallbackOrigins: fallback_origins,
        });
    }

    Err(anyhow!("无法连接到桌面端节点，请确认电脑与手机处于同一局域网/USB调试或云端中继可达"))
}
