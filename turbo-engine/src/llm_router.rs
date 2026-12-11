//! Native Rust AI Model Router & Smart Auto-Failover Gateway (`LlmTurboRouter`):
//! 1. Persistent HTTP/1.1 keep-alive connection pool (`TCP_NODELAY`, 100% immune to HTTP/2 GOAWAY)
//! 2. Native WorkBuddy / WorkBuddy AI OAuth protocol headers, automatic `11128` WAF prompt folding, and `401` token refresh
//! 3. EWMA latency scoring + lock-free per-key Circuit Breaker (within-provider rotation + exact-model fallback only)
//! 4. Transparent HTTP method & query forwarding (`GET /models`, `POST /chat/completions`, `/responses`, `/messages`)

#![allow(non_snake_case)]
use anyhow::Result;
use axum::{
    body::Body,
    http::{HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
use bytes::Bytes;
use dashmap::DashMap;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CIRCUIT_COOLDOWN_MS: u64 = 15_000;
const RATE_LIMIT_COOLDOWN_MS: u64 = 30_000;
const AUTH_ERROR_COOLDOWN_MS: u64 = 300_000;
const CACHE_TTL_MS: u64 = 120_000;
const MAX_CACHE_ENTRIES: usize = 512;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn rand_hex_32() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct KeySlot {
    pub id: String,
    pub label: String,
    pub secret: String,
    #[serde(default)]
    pub uid: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub channel_id: Option<String>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub enterprise_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpstreamChannel {
    pub provider_id: String,
    pub provider_name: String,
    pub base_url: String,
    pub keys: Vec<KeySlot>,
    pub model_ids: Vec<String>,
}

#[derive(Debug)]
pub struct EndpointHealth {
    pub ewma_ttft_ms: AtomicU64, // scaled by 1000 (microseconds)
    pub consecutive_failures: AtomicU64,
    pub cooldown_until_ms: AtomicU64,
    pub total_requests: AtomicU64,
    pub total_failovers: AtomicU64,
}

impl EndpointHealth {
    pub fn new() -> Self {
        Self {
            ewma_ttft_ms: AtomicU64::new(150_000), // 150ms initial prior
            consecutive_failures: AtomicU64::new(0),
            cooldown_until_ms: AtomicU64::new(0),
            total_requests: AtomicU64::new(0),
            total_failovers: AtomicU64::new(0),
        }
    }

    pub fn is_healthy(&self, now: u64) -> bool {
        self.cooldown_until_ms.load(Ordering::Relaxed) <= now
    }

    pub fn record_success(&self, ttft_us: u64) {
        self.consecutive_failures.store(0, Ordering::Relaxed);
        self.cooldown_until_ms.store(0, Ordering::Relaxed);
        let prev = self.ewma_ttft_ms.load(Ordering::Relaxed);
        let next = ((prev * 7) + (ttft_us * 3)) / 10;
        self.ewma_ttft_ms.store(next.max(50), Ordering::Relaxed);
    }

    pub fn record_failure(&self, is_rate_limit: bool, is_auth_dead: bool) {
        let fails = self.consecutive_failures.fetch_add(1, Ordering::Relaxed) + 1;
        let penalty = if is_auth_dead {
            AUTH_ERROR_COOLDOWN_MS
        } else if is_rate_limit {
            (RATE_LIMIT_COOLDOWN_MS * fails.min(4)).min(120_000)
        } else {
            (CIRCUIT_COOLDOWN_MS * fails.min(4)).min(90_000)
        };
        self.cooldown_until_ms
            .store(now_ms() + penalty, Ordering::Relaxed);
        let prev = self.ewma_ttft_ms.load(Ordering::Relaxed);
        self.ewma_ttft_ms
            .store((prev * 2).min(10_000_000), Ordering::Relaxed);
    }
}

#[derive(Clone)]
struct CachedCompletion {
    status: u16,
    content_type: String,
    body: Bytes,
    created_ms: u64,
}

pub struct LlmTurboRouter {
    pub client: reqwest::Client,
    pub channels: RwLock<HashMap<String, UpstreamChannel>>,
    pub channel_order: RwLock<Vec<String>>,
    pub health: DashMap<String, Arc<EndpointHealth>>,
    cache: DashMap<String, CachedCompletion>,
    pub cache_hits: AtomicU64,
    pub total_routed: AtomicU64,
    pub total_auto_switches: AtomicU64,
    rr_cursor: AtomicU64,
}

fn non_empty_str(v: Option<&Value>) -> Option<String> {
    v.and_then(|x| x.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(String::from)
}

fn is_workbuddy_channel(ch: &UpstreamChannel, key_slot: &KeySlot) -> bool {
    ch.base_url.contains("workbuddy.ai")
        || ch.base_url.contains("copilot.tencent.com")
        || ch.provider_id.starts_with("inherited-oauth-workbuddy")
        || key_slot
            .channel_id
            .as_deref()
            .is_some_and(|c| c.starts_with("workbuddy"))
}

fn is_workbuddy_ai_channel(ch: &UpstreamChannel, key_slot: &KeySlot) -> bool {
    ch.base_url.contains("workbuddy.ai")
        || ch.provider_id == "inherited-oauth-workbuddy-ai"
        || key_slot.channel_id.as_deref() == Some("workbuddy-ai")
}

fn clean_waf_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for line in input.split_inclusive('\n') {
        if line
            .to_ascii_lowercase()
            .contains("x-anthropic-billing-header:")
        {
            continue;
        }
        out.push_str(line);
    }
    out.replace(
        "You are Claude Code, Anthropic's official CLI for Claude",
        "You are Claude Code, Anthropic's CLI for Claude",
    )
    .replace(
        "You are Claude Code, Anthropic\u{2019}s official CLI for Claude",
        "You are Claude Code, Anthropic's CLI for Claude",
    )
}

fn extract_content_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(arr) => arr
            .iter()
            .filter_map(|item| item.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn sanitize_workbuddy_body(orig: &Value, fold_system_into_user: bool) -> Bytes {
    let mut doc = orig.clone();
    if let Some(obj) = doc.as_object_mut() {
        // Rename `max_completion_tokens` -> `max_tokens`
        if let Some(mct) = obj.remove("max_completion_tokens") {
            if !obj.contains_key("max_tokens") {
                obj.insert("max_tokens".into(), mct);
            }
        }
        // Normalize `tool_choice`
        if let Some(tc) = obj.get("tool_choice").cloned() {
            match tc {
                Value::String(s) if s.trim().eq_ignore_ascii_case("none") => {
                    obj.remove("tool_choice");
                    obj.remove("tools");
                    obj.remove("functions");
                }
                Value::Object(tc_obj) => {
                    let kind = tc_obj
                        .get("type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_ascii_lowercase();
                    match kind.as_str() {
                        "none" => {
                            obj.remove("tool_choice");
                            obj.remove("tools");
                            obj.remove("functions");
                        }
                        "auto" | "required" => {
                            obj.insert("tool_choice".into(), Value::String(kind));
                        }
                        "function" => {
                            let fname = tc_obj
                                .get("function")
                                .and_then(|f| f.get("name"))
                                .and_then(|n| n.as_str())
                                .map(|s| s.trim())
                                .filter(|s| !s.is_empty())
                                .unwrap_or("auto");
                            obj.insert("tool_choice".into(), Value::String(fname.to_string()));
                        }
                        _ => {
                            obj.remove("tool_choice");
                        }
                    }
                }
                Value::String(_) => {}
                _ => {
                    obj.remove("tool_choice");
                }
            }
        }

        if let Some(msgs) = obj.get_mut("messages").and_then(|m| m.as_array_mut()) {
            for msg in msgs.iter_mut() {
                if let Some(mobj) = msg.as_object_mut() {
                    if mobj.get("role").and_then(|r| r.as_str()) == Some("developer") {
                        mobj.insert("role".into(), Value::String("system".into()));
                    }
                    if mobj.get("role").and_then(|r| r.as_str()) == Some("assistant") {
                        let rc = mobj
                            .remove("reasoning_content")
                            .and_then(|v| v.as_str().map(String::from));
                        let _rd = mobj.remove("reasoning_details");
                        if let Some(rtxt) = rc {
                            if !rtxt.is_empty() && !mobj.contains_key("reasoning") {
                                mobj.insert("reasoning".into(), Value::String(rtxt));
                            }
                        }
                    }
                    if let Some(content) = mobj.get_mut("content") {
                        match content {
                            Value::String(s) => {
                                *s = clean_waf_text(s);
                            }
                            Value::Array(parts) => {
                                for p in parts.iter_mut() {
                                    if let Some(t) = p.get_mut("text").and_then(|x| x.as_str().map(String::from)) {
                                        p["text"] = Value::String(clean_waf_text(&t));
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }

            if fold_system_into_user {
                let mut sys_chunks: Vec<String> = Vec::new();
                let mut non_sys: Vec<Value> = Vec::with_capacity(msgs.len());
                for m in msgs.drain(..) {
                    if m.get("role").and_then(|r| r.as_str()) == Some("system") {
                        let txt = m
                            .get("content")
                            .map(extract_content_text)
                            .unwrap_or_default();
                        let trimmed = txt.trim();
                        if !trimmed.is_empty() && trimmed != "You are a helpful assistant." {
                            sys_chunks.push(trimmed.to_string());
                        }
                    } else {
                        non_sys.push(m);
                    }
                }
                if !sys_chunks.is_empty() {
                    let block = format!("<instructions>\n{}\n</instructions>", sys_chunks.join("\n\n"));
                    if let Some(first_user) = non_sys
                        .iter_mut()
                        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
                    {
                        match first_user.get_mut("content") {
                            Some(Value::String(s)) => {
                                *s = format!("{}\n\n{}", block, s);
                            }
                            Some(Value::Array(arr)) => {
                                arr.insert(0, json!({ "type": "text", "text": block }));
                            }
                            _ => {
                                first_user["content"] = Value::String(block);
                            }
                        }
                    } else {
                        non_sys.insert(0, json!({ "role": "user", "content": block }));
                    }
                }
                msgs.push(json!({ "role": "system", "content": "You are a helpful assistant." }));
                msgs.extend(non_sys);
            } else {
                let has_leading_sys = msgs
                    .first()
                    .and_then(|m| m.get("role"))
                    .and_then(|r| r.as_str())
                    == Some("system");
                if !has_leading_sys {
                    msgs.insert(
                        0,
                        json!({ "role": "system", "content": "You are a helpful assistant." }),
                    );
                }
            }
        }
    }
    Bytes::from(serde_json::to_vec(&doc).unwrap_or_default())
}

fn origin_from_base_url(base_url: &str) -> String {
    if let Ok(parsed) = url::Url::parse(base_url) {
        if let Some(host) = parsed.host_str() {
            return match parsed.port() {
                Some(p) => format!("{}://{}:{}", parsed.scheme(), host, p),
                None => format!("{}://{}", parsed.scheme(), host),
            };
        }
    }
    base_url.trim_end_matches('/').to_string()
}

impl LlmTurboRouter {
    pub fn new() -> Result<Arc<Self>> {
        // HTTP/1.1 persistent keep-alive pool with TCP_NODELAY:
        // completely immune to Cloudflare / nginx HTTP/2 GOAWAY errors while preserving 0-handshake pooling!
        let client = reqwest::Client::builder()
            .http1_only()
            .tcp_nodelay(true)
            .pool_max_idle_per_host(32)
            .pool_idle_timeout(Duration::from_secs(45))
            .tcp_keepalive(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(300))
            .build()?;

        let router = Arc::new(Self {
            client,
            channels: RwLock::new(HashMap::new()),
            channel_order: RwLock::new(Vec::new()),
            health: DashMap::new(),
            cache: DashMap::new(),
            cache_hits: AtomicU64::new(0),
            total_routed: AtomicU64::new(0),
            total_auto_switches: AtomicU64::new(0),
            rr_cursor: AtomicU64::new(0),
        });
        router.reload_from_disk();
        router.clone().spawn_connection_prewarmer();
        Ok(router)
    }

    pub fn register_channel(&self, ch: UpstreamChannel) {
        let pid = ch.provider_id.clone();
        for k in &ch.keys {
            let hkey = format!("{}:{}", pid, k.id);
            self.health
                .entry(hkey)
                .or_insert_with(|| Arc::new(EndpointHealth::new()));
        }
        let mut order = self.channel_order.write();
        if !order.contains(&pid) {
            order.push(pid.clone());
        }
        self.channels.write().insert(pid, ch);
    }

    /// Loads upstream provider channels from `LCODE_UPSTREAM_PROVIDER_CONFIG_FILE` or `~/.lemoncode-pro/.lcode/v2/provider_config.upstream.json` / `~/.lcode/v2/provider_config.json`.
    pub fn reload_from_disk(&self) -> usize {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(explicit) = std::env::var("LCODE_UPSTREAM_PROVIDER_CONFIG_FILE") {
            if !explicit.trim().is_empty() {
                candidates.push(PathBuf::from(explicit));
            }
        }
        if let Ok(rt_root) = std::env::var("LCODE_ANDROID_RUNTIME_ROOT") {
            let rt_path = PathBuf::from(rt_root);
            if let Some(files_dir) = rt_path.parent() {
                let android_v2 = files_dir.join("data").join(".lcode").join("v2");
                candidates.push(android_v2.join("provider_config.upstream.json"));
                candidates.push(android_v2.join("provider_config.json"));
            }
        }
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join(".lemoncode-pro")
                    .join(".lcode")
                    .join("v2")
                    .join("provider_config.upstream.json"),
            );
            candidates.push(
                home.join(".lemoncode-pro")
                    .join(".lcode")
                    .join("v2")
                    .join("provider_config.json"),
            );
            candidates.push(home.join(".lcode").join("v2").join("provider_config.json"));
        }

        for path in candidates {
            if !path.is_file() {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let Ok(doc) = serde_json::from_str::<Value>(&raw) else {
                continue;
            };
            if let Some(parsed) = Self::parse_provider_doc(&doc) {
                if !parsed.is_empty() {
                    let count = parsed.len();
                    let mut next_map = HashMap::with_capacity(count);
                    let mut next_order = Vec::with_capacity(count);
                    for ch in parsed {
                        let pid = ch.provider_id.clone();
                        for k in &ch.keys {
                            let hkey = format!("{}:{}", pid, k.id);
                            self.health
                                .entry(hkey)
                                .or_insert_with(|| Arc::new(EndpointHealth::new()));
                        }
                        next_order.push(pid.clone());
                        next_map.insert(pid, ch);
                    }
                    *self.channels.write() = next_map;
                    *self.channel_order.write() = next_order;
                    return count;
                }
            }
        }
        0
    }

    fn parse_provider_doc(doc: &Value) -> Option<Vec<UpstreamChannel>> {
        let rules = doc
            .get("config")?
            .get("providerConfigRules")?
            .get("providerRules")?
            .as_array()?;
        let mut out = Vec::new();
        for rule in rules {
            let Some(pid) = rule.get("providerId").and_then(|v| v.as_str()) else {
                continue;
            };
            let pname = rule
                .get("providerName")
                .and_then(|v| v.as_str())
                .unwrap_or(pid);
            let Some(cfg) = rule.get("config") else {
                continue;
            };
            let Some(base_url) = cfg
                .get("api")
                .and_then(|a| a.get("baseUrl"))
                .and_then(|b| b.as_str())
            else {
                continue;
            };
            if base_url.contains("/turbo/v1/") {
                continue;
            }
            let mut keys = Vec::new();
            if let Some(acc) = cfg.get("access") {
                if let Some(arr) = acc.get("apiKeys").and_then(|v| v.as_array()) {
                    for (idx, item) in arr.iter().enumerate() {
                        let enabled = item
                            .get("enabled")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(true);
                        if !enabled {
                            continue;
                        }
                        if let Some(sec) = item.get("apiKey").and_then(|v| v.as_str()) {
                            if !sec.trim().is_empty() {
                                keys.push(KeySlot {
                                    id: item
                                        .get("id")
                                        .and_then(|v| v.as_str())
                                        .map(String::from)
                                        .unwrap_or_else(|| format!("k{}", idx)),
                                    label: item
                                        .get("label")
                                        .and_then(|v| v.as_str())
                                        .map(String::from)
                                        .unwrap_or_else(|| format!("Key {}", idx + 1)),
                                    secret: sec.trim().to_string(),
                                    uid: non_empty_str(item.get("uid")),
                                    domain: non_empty_str(item.get("domain")),
                                    channel_id: non_empty_str(item.get("channelId")),
                                    refresh_token: non_empty_str(item.get("refreshToken")),
                                    enterprise_id: non_empty_str(item.get("enterpriseId")),
                                });
                            }
                        }
                    }
                }
                if keys.is_empty() {
                    if let Some(sec) = acc.get("apiKey").and_then(|v| v.as_str()) {
                        if !sec.trim().is_empty() {
                            keys.push(KeySlot {
                                id: "primary".into(),
                                label: "Primary".into(),
                                secret: sec.trim().to_string(),
                                uid: None,
                                domain: None,
                                channel_id: None,
                                refresh_token: None,
                                enterprise_id: None,
                            });
                        }
                    }
                }
            }
            if keys.is_empty() {
                continue;
            }
            let model_ids: Vec<String> = cfg
                .get("personalModelIds")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default();

            out.push(UpstreamChannel {
                provider_id: pid.to_string(),
                provider_name: pname.to_string(),
                base_url: base_url.trim_end_matches('/').to_string(),
                keys,
                model_ids,
            });
        }
        Some(out)
    }

    /// Pre-warms TCP + TLS 1.3 connection pools to active upstreams in background.
    pub fn spawn_connection_prewarmer(self: Arc<Self>) {
        tokio::spawn(async move {
            let urls: Vec<String> = self
                .channels
                .read()
                .values()
                .map(|c| c.base_url.clone())
                .collect();
            for base in urls {
                let client = self.client.clone();
                tokio::spawn(async move {
                    let _ = tokio::time::timeout(
                        Duration::from_millis(3000),
                        client.head(&base).send(),
                    )
                    .await;
                });
            }
        });
    }

    async fn try_refresh_workbuddy_token(
        &self,
        ch: &UpstreamChannel,
        key_slot: &KeySlot,
    ) -> Option<String> {
        let refresh = key_slot.refresh_token.as_deref()?;
        if refresh.trim().is_empty() {
            return None;
        }
        let origin = origin_from_base_url(&ch.base_url);
        let url = format!("{}/v2/plugin/auth/token/refresh", origin);
        let domain = key_slot.domain.as_deref().unwrap_or_else(|| {
            if is_workbuddy_ai_channel(ch, key_slot) {
                "www.workbuddy.ai"
            } else {
                "www.workbuddy.cn"
            }
        });
        let mut req = self
            .client
            .post(&url)
            .header("content-type", "application/json")
            .header("X-Refresh-Token", refresh)
            .header("X-Auth-Refresh-Source", "plugin")
            .header("X-Domain", domain);
        if let Some(ref eid) = key_slot.enterprise_id {
            req = req.header("X-Enterprise-Id", eid).header("X-Tenant-Id", eid);
        }
        let resp = tokio::time::timeout(Duration::from_secs(6), req.body("{}").send())
            .await
            .ok()?
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json_val: Value = resp.json().await.ok()?;
        let new_access = json_val
            .get("accessToken")
            .or_else(|| json_val.get("data").and_then(|d| d.get("accessToken")))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())?;
        let new_refresh = json_val
            .get("refreshToken")
            .or_else(|| json_val.get("data").and_then(|d| d.get("refreshToken")))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        // Update cached in-memory KeySlot so future requests use the refreshed token right away
        if let Some(mut_ch) = self.channels.write().get_mut(&ch.provider_id) {
            if let Some(k) = mut_ch.keys.iter_mut().find(|k| k.id == key_slot.id) {
                k.secret = new_access.clone();
                if let Some(nr) = new_refresh {
                    k.refresh_token = Some(nr);
                }
            }
        }
        Some(new_access)
    }

    /// Ranks `(UpstreamChannel, KeySlot, Arc<EndpointHealth>)` candidates for `primary_provider_id`:
    /// 1) Healthy keys of `primary_provider_id` ordered by lowest EWMA TTFT
    /// 2) Cooldown keys of `primary_provider_id` (half-open fallback so single-key providers never lock out)
    /// 3) Cross-provider fallback ONLY if another healthy provider explicitly supports the EXACT same model ID
    ///    (NEVER silently rewrites models into unrelated/incompatible providers!)
    fn build_route_plan(
        &self,
        primary_provider_id: &str,
        requested_model: Option<&str>,
    ) -> Vec<(UpstreamChannel, KeySlot, Arc<EndpointHealth>)> {
        let now = now_ms();
        let channels = self.channels.read();
        let order = self.channel_order.read();
        let cursor = self.rr_cursor.fetch_add(1, Ordering::Relaxed) as usize;

        let mut tier_primary = Vec::new();
        let mut tier_half_open = Vec::new();
        let mut tier_exact_fallback = Vec::new();

        if let Some(ch) = channels.get(primary_provider_id) {
            let n = ch.keys.len().max(1);
            for offset in 0..ch.keys.len() {
                let k = &ch.keys[(cursor + offset) % n];
                let hkey = format!("{}:{}", ch.provider_id, k.id);
                let h = self
                    .health
                    .entry(hkey)
                    .or_insert_with(|| Arc::new(EndpointHealth::new()))
                    .clone();
                let score = h.ewma_ttft_ms.load(Ordering::Relaxed);
                if h.is_healthy(now) {
                    tier_primary.push((score, ch.clone(), k.clone(), h));
                } else {
                    tier_half_open.push((score, ch.clone(), k.clone(), h));
                }
            }
        }
        tier_primary.sort_by_key(|x| x.0);

        if let Some(rm) = requested_model {
            for pid in order.iter() {
                if pid == primary_provider_id {
                    continue;
                }
                let Some(ch) = channels.get(pid) else {
                    continue;
                };
                if !ch.model_ids.iter().any(|m| m.eq_ignore_ascii_case(rm)) {
                    continue;
                }
                if let Some(k) = ch.keys.iter().find(|k| {
                    let hkey = format!("{}:{}", ch.provider_id, k.id);
                    self.health
                        .get(&hkey)
                        .map(|h| h.is_healthy(now))
                        .unwrap_or(true)
                }) {
                    let hkey = format!("{}:{}", ch.provider_id, k.id);
                    let h = self
                        .health
                        .entry(hkey)
                        .or_insert_with(|| Arc::new(EndpointHealth::new()))
                        .clone();
                    let score = h.ewma_ttft_ms.load(Ordering::Relaxed);
                    tier_exact_fallback.push((score, ch.clone(), k.clone(), h));
                }
            }
        }
        tier_exact_fallback.sort_by_key(|x| x.0);

        // Order: healthy primary keys -> exact-model healthy fallback -> primary half-open probe
        tier_primary
            .into_iter()
            .chain(tier_exact_fallback)
            .chain(tier_half_open)
            .map(|(_, c, k, h)| (c, k, h))
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    fn build_upstream_request(
        &self,
        method: &Method,
        target_url: &str,
        ch: &UpstreamChannel,
        key_slot: &KeySlot,
        secret_override: Option<&str>,
        req_headers: &HeaderMap,
        body: &Bytes,
    ) -> reqwest::RequestBuilder {
        let req_method =
            reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::POST);
        let effective_secret = secret_override.unwrap_or(&key_slot.secret);
        let is_wb = is_workbuddy_channel(ch, key_slot);

        let mut req = self
            .client
            .request(req_method, target_url)
            .header("authorization", format!("Bearer {}", effective_secret));

        if !body.is_empty() {
            req = req.header("content-type", "application/json");
        }

        for (hk, hv) in req_headers {
            let name = hk.as_str();
            // Strip hop-by-hop, framing, encoding, and auth headers so upstream never sees stale proxy framing
            if name.eq_ignore_ascii_case("host")
                || name.eq_ignore_ascii_case("authorization")
                || name.eq_ignore_ascii_case("x-api-key")
                || name.eq_ignore_ascii_case("content-length")
                || name.eq_ignore_ascii_case("content-type")
                || name.eq_ignore_ascii_case("connection")
                || name.eq_ignore_ascii_case("keep-alive")
                || name.eq_ignore_ascii_case("transfer-encoding")
                || name.eq_ignore_ascii_case("te")
                || name.eq_ignore_ascii_case("upgrade")
                || name.eq_ignore_ascii_case("expect")
                || name.eq_ignore_ascii_case("accept-encoding")
            {
                continue;
            }
            if is_wb
                && (name.eq_ignore_ascii_case("user-agent")
                    || name.to_ascii_lowercase().starts_with("x-stainless-"))
            {
                continue;
            }
            if let Ok(vs) = hv.to_str() {
                req = req.header(name, vs);
            }
        }

        if is_wb {
            let is_ai = is_workbuddy_ai_channel(ch, key_slot);
            let domain = key_slot.domain.as_deref().unwrap_or(if is_ai {
                "www.workbuddy.ai"
            } else {
                "www.workbuddy.cn"
            });
            let ua = if is_ai {
                "WorkBuddy/5.9.3 workbuddy-ai/5.9.3 CLI/2.165.0"
            } else {
                "WorkBuddy/5.9.3 WorkBuddy/5.9.3 CLI/2.165.0"
            };
            let req_id = rand_hex_32();
            let turn_id = rand_hex_32();
            let conv_id = rand_hex_32();

            req = req
                .header("Accept", "application/json")
                .header("X-User-Id", key_slot.uid.as_deref().unwrap_or(""))
                .header("X-Domain", domain)
                .header("X-Product", "SaaS")
                .header("X-IDE-Type", "WorkBuddy")
                .header("X-IDE-Name", "WorkBuddy")
                .header("X-IDE-Version", "5.9.3")
                .header("User-Agent", ua)
                .header("X-Requested-With", "XMLHttpRequest")
                .header("X-Agent-Intent", "craft")
                .header("X-Agent-Purpose", "conversation")
                .header("X-Agent-Type", "main")
                .header("X-Agent-Runtime", "local-agent")
                .header("X-Conversation-Message-ID", &req_id)
                .header("X-Request-ID", &req_id)
                .header("X-Conversation-Request-ID", &turn_id)
                .header("X-Conversation-ID", &conv_id)
                .header("X-Stainless-Retry-Count", "0")
                .header("X-Stainless-Timeout", "1200")
                .header("X-Stainless-Lang", "js")
                .header("X-Stainless-Package-Version", "6.25.0")
                .header("X-Stainless-OS", "MacOS")
                .header("X-Stainless-Arch", "arm64")
                .header("X-Stainless-Runtime", "node")
                .header("X-Stainless-Runtime-Version", "v22.21.1");

            if let Some(ref eid) = key_slot.enterprise_id {
                req = req.header("X-Enterprise-Id", eid).header("X-Tenant-Id", eid);
            }
        }

        if !body.is_empty() {
            req = req.body(body.to_vec());
        }
        req
    }

    pub async fn proxy_request(
        &self,
        method: Method,
        provider_id: &str,
        subpath: &str,
        query: Option<&str>,
        req_headers: &HeaderMap,
        body_bytes: Bytes,
    ) -> Response {
        self.total_routed.fetch_add(1, Ordering::Relaxed);

        // If user just added a new provider in Settings, hot-reload from disk automatically
        if !self.channels.read().contains_key(provider_id) {
            self.reload_from_disk();
        }

        let parsed_body: Option<Value> = if !body_bytes.is_empty() {
            serde_json::from_slice(&body_bytes).ok()
        } else {
            None
        };
        let is_stream = parsed_body
            .as_ref()
            .and_then(|v| v.get("stream"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let requested_model = parsed_body
            .as_ref()
            .and_then(|v| v.get("model"))
            .and_then(|v| v.as_str())
            .map(String::from);
        let is_cacheable = method == Method::POST
            && !is_stream
            && parsed_body
                .as_ref()
                .and_then(|v| v.get("temperature"))
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0)
                <= 0.01;

        let cache_key = if is_cacheable && !body_bytes.is_empty() {
            let mut hasher = Sha256::new();
            hasher.update(provider_id.as_bytes());
            hasher.update(b":");
            hasher.update(subpath.as_bytes());
            hasher.update(b":");
            hasher.update(&body_bytes);
            Some(hex::encode(hasher.finalize()))
        } else {
            None
        };

        if let Some(ref ck) = cache_key {
            if let Some(hit) = self.cache.get(ck) {
                if now_ms().saturating_sub(hit.created_ms) <= CACHE_TTL_MS {
                    self.cache_hits.fetch_add(1, Ordering::Relaxed);
                    return Response::builder()
                        .status(StatusCode::from_u16(hit.status).unwrap_or(StatusCode::OK))
                        .header("content-type", &hit.content_type)
                        .header("x-lemon-turbo-cache", "HIT")
                        .body(Body::from(hit.body.clone()))
                        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
                }
            }
        }

        let plan = self.build_route_plan(provider_id, requested_model.as_deref());
        if plan.is_empty() {
            return (
                StatusCode::BAD_GATEWAY,
                Json_err(&format!(
                    "Provider '{}' is not registered in LlmTurboRouter (no upstream baseUrl or API key found)",
                    provider_id
                )),
            )
                .into_response();
        }

        let candidate_total = plan.len().min(8);
        let per_attempt_timeout = if candidate_total > 1 {
            Duration::from_secs(30)
        } else {
            Duration::from_secs(120)
        };

        let clean_sub = subpath.trim_start_matches('/');
        let mut failovers = 0u32;
        let mut last_err = String::new();
        let mut last_http_error: Option<(u16, String, Bytes, String, String)> = None;

        for (idx, (ch, key_slot, health)) in plan.into_iter().take(8).enumerate() {
            if idx > 0 {
                failovers += 1;
                self.total_auto_switches.fetch_add(1, Ordering::Relaxed);
                health.total_failovers.fetch_add(1, Ordering::Relaxed);
            }
            health.total_requests.fetch_add(1, Ordering::Relaxed);

            let target_url = match query {
                Some(q) if !q.is_empty() => format!("{}/{}?{}", ch.base_url, clean_sub, q),
                _ => format!("{}/{}", ch.base_url, clean_sub),
            };

            let is_wb = is_workbuddy_channel(&ch, &key_slot);
            let mut effective_body = if is_wb {
                if let Some(ref orig) = parsed_body {
                    sanitize_workbuddy_body(orig, false)
                } else {
                    body_bytes.clone()
                }
            } else {
                body_bytes.clone()
            };

            let mut secret_override: Option<String> = None;
            let mut wb_folded_retried = false;
            let mut wb_refreshed_retried = false;
            let mut transport_retried = false;

            loop {
                let req = self.build_upstream_request(
                    &method,
                    &target_url,
                    &ch,
                    &key_slot,
                    secret_override.as_deref(),
                    req_headers,
                    &effective_body,
                );

                let t0 = Instant::now();
                let send_res = tokio::time::timeout(per_attempt_timeout, req.send()).await;
                match send_res {
                    Ok(Ok(up_resp)) => {
                        let code = up_resp.status().as_u16();
                        let ttft_us = t0.elapsed().as_micros() as u64;
                        let content_type = up_resp
                            .headers()
                            .get("content-type")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or("application/json")
                            .to_string();

                        // WorkBuddy 401 -> attempt automatic OAuth token refresh once before failing over!
                        if code == 401 && is_wb && !wb_refreshed_retried {
                            wb_refreshed_retried = true;
                            if let Some(fresh_token) =
                                self.try_refresh_workbuddy_token(&ch, &key_slot).await
                            {
                                secret_override = Some(fresh_token);
                                continue;
                            }
                        }

                        // WorkBuddy 400 WAF `11128` -> fold system prompt into `<instructions>` and retry once!
                        if code == 400 && is_wb && !wb_folded_retried {
                            let err_bytes = up_resp.bytes().await.unwrap_or_default();
                            let err_text = String::from_utf8_lossy(&err_bytes);
                            if (err_text.contains("11128") || err_text.contains("request illegal"))
                                && parsed_body.is_some()
                            {
                                wb_folded_retried = true;
                                effective_body =
                                    sanitize_workbuddy_body(parsed_body.as_ref().unwrap(), true);
                                continue;
                            }
                            // If a cross-provider fallback returned 400 (e.g. `11158` free-tier restriction),
                            // do not mask the primary provider's real error; try remaining candidates or return primary error.
                            if idx > 0 && last_http_error.is_some() {
                                break;
                            }
                            // Real 400 on primary provider -> return cleanly!
                            return Response::builder()
                                .status(StatusCode::BAD_REQUEST)
                                .header("content-type", &content_type)
                                .header("x-lemon-routed-provider", &ch.provider_id)
                                .header("x-lemon-routed-key", &key_slot.id)
                                .header("x-lemon-failovers", failovers.to_string())
                                .header("x-lemon-ttft-us", ttft_us.to_string())
                                .body(Body::from(err_bytes))
                                .unwrap_or_else(|_| StatusCode::BAD_REQUEST.into_response());
                        }

                        // Retryable upstream failures: 401/402/403 (bad key or empty quota on this key), 408, 429, 5xx
                        if code == 429
                            || code == 408
                            || code >= 500
                            || code == 401
                            || code == 402
                            || code == 403
                        {
                            let err_bytes = up_resp.bytes().await.unwrap_or_default();
                            health.record_failure(code == 429, code == 401);
                            last_err = format!("{}:{} HTTP {}", ch.provider_id, key_slot.id, code);
                            last_http_error = Some((
                                code,
                                content_type,
                                err_bytes,
                                ch.provider_id.clone(),
                                key_slot.id.clone(),
                            ));
                            break;
                        }

                        health.record_success(ttft_us);

                        if (is_stream || content_type.contains("text/event-stream"))
                            && code >= 200
                            && code < 300
                        {
                            let byte_stream = up_resp.bytes_stream();
                            return Response::builder()
                                .status(StatusCode::from_u16(code).unwrap_or(StatusCode::OK))
                                .header("content-type", &content_type)
                                .header("cache-control", "no-cache")
                                .header("x-lemon-routed-provider", &ch.provider_id)
                                .header("x-lemon-routed-key", &key_slot.id)
                                .header("x-lemon-failovers", failovers.to_string())
                                .header("x-lemon-ttft-us", ttft_us.to_string())
                                .body(Body::from_stream(byte_stream))
                                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
                        } else {
                            let resp_bytes = up_resp.bytes().await.unwrap_or_default();
                            if let Some(ref ck) = cache_key {
                                if code == 200 && self.cache.len() < MAX_CACHE_ENTRIES {
                                    self.cache.insert(
                                        ck.clone(),
                                        CachedCompletion {
                                            status: code,
                                            content_type: content_type.clone(),
                                            body: resp_bytes.clone(),
                                            created_ms: now_ms(),
                                        },
                                    );
                                }
                            }
                            return Response::builder()
                                .status(StatusCode::from_u16(code).unwrap_or(StatusCode::OK))
                                .header("content-type", &content_type)
                                .header("x-lemon-turbo-cache", "MISS")
                                .header("x-lemon-routed-provider", &ch.provider_id)
                                .header("x-lemon-routed-key", &key_slot.id)
                                .header("x-lemon-failovers", failovers.to_string())
                                .header("x-lemon-ttft-us", ttft_us.to_string())
                                .body(Body::from(resp_bytes))
                                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
                        }
                    }
                    Ok(Err(e)) => {
                        // Retry once on stale pooled connection / reset before counting as a failure
                        if !transport_retried && (e.is_connect() || e.is_request() || e.is_body()) {
                            transport_retried = true;
                            continue;
                        }
                        health.record_failure(false, false);
                        last_err =
                            format!("{}:{} network error: {}", ch.provider_id, key_slot.id, e);
                        break;
                    }
                    Err(_) => {
                        health.record_failure(false, false);
                        last_err = format!("{}:{} TTFT timeout", ch.provider_id, key_slot.id);
                        break;
                    }
                }
            }
        }

        // Preserve the real upstream HTTP error (e.g., 403 insufficient quota / 402 insufficient credits)
        // instead of hiding it behind a generic 502!
        if let Some((code, content_type, body, routed_pid, routed_kid)) = last_http_error {
            return Response::builder()
                .status(StatusCode::from_u16(code).unwrap_or(StatusCode::BAD_GATEWAY))
                .header("content-type", &content_type)
                .header("x-lemon-routed-provider", &routed_pid)
                .header("x-lemon-routed-key", &routed_kid)
                .header("x-lemon-failovers", failovers.to_string())
                .body(Body::from(body))
                .unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response());
        }

        (
            StatusCode::BAD_GATEWAY,
            Json_err(&format!(
                "All candidate model channels failed after {} auto-switches (last: {})",
                failovers, last_err
            )),
        )
            .into_response()
    }

    pub fn stats_snapshot(&self) -> Value {
        let now = now_ms();
        let channels = self.channels.read();
        let mut items = Vec::new();
        for ch in channels.values() {
            let mut key_stats = Vec::new();
            for k in &ch.keys {
                let hkey = format!("{}:{}", ch.provider_id, k.id);
                if let Some(h) = self.health.get(&hkey) {
                    key_stats.push(json!({
                        "keyId": k.id,
                        "label": k.label,
                        "healthy": h.is_healthy(now),
                        "ewmaTtftMs": (h.ewma_ttft_ms.load(Ordering::Relaxed) as f64) / 1000.0,
                        "requests": h.total_requests.load(Ordering::Relaxed),
                        "failovers": h.total_failovers.load(Ordering::Relaxed),
                    }));
                }
            }
            items.push(json!({
                "providerId": ch.provider_id,
                "providerName": ch.provider_name,
                "upstreamBaseUrl": ch.base_url,
                "keyCount": ch.keys.len(),
                "modelCount": ch.model_ids.len(),
                "keys": key_stats,
            }));
        }
        json!({
            "channelCount": channels.len(),
            "totalRouted": self.total_routed.load(Ordering::Relaxed),
            "totalAutoSwitches": self.total_auto_switches.load(Ordering::Relaxed),
            "cacheHits": self.cache_hits.load(Ordering::Relaxed),
            "channels": items,
        })
    }
}

fn Json_err(msg: &str) -> axum::Json<Value> {
    axum::Json(json!({
        "error": {
            "message": msg,
            "type": "turbo_router_error",
        }
    }))
}
