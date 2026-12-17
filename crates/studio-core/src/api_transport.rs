//! Bounded transports shared by desktop, Agent HTTP and CLI.
use crate::HttpResponse;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, Message};
pub const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_MESSAGE: usize = 1024 * 1024;
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ApiRequest {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub timeout_ms: u64,
    pub protocol: String,
}
impl Default for ApiRequest {
    fn default() -> Self {
        Self {
            method: "GET".into(),
            url: String::new(),
            headers: vec![],
            body: None,
            timeout_ms: 15000,
            protocol: "http".into(),
        }
    }
}
pub fn validate(r: &ApiRequest) -> Result<(), String> {
    if r.url.len() > 65536 {
        return Err("URL too large".into());
    }
    let u = reqwest::Url::parse(&r.url).map_err(|_| "Invalid absolute URL")?;
    let schemes: &[&str] = match r.protocol.as_str() {
        "http" | "sse" => &["http", "https"],
        "websocket" => &["ws", "wss"],
        _ => return Err("Unknown protocol".into()),
    };
    if !schemes.contains(&u.scheme())
        || u.host_str().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return Err("Unsupported URL scheme or embedded credentials".into());
    }
    if !(1..=300000).contains(&r.timeout_ms) {
        return Err("timeoutMs must be 1..300000".into());
    }
    if r.body.as_ref().is_some_and(|b| b.len() > MAX_MESSAGE) || r.headers.len() > 100 {
        return Err("Request exceeds input limit".into());
    }
    reqwest::Method::from_bytes(r.method.as_bytes()).map_err(|_| "Invalid HTTP method")?;
    for (k, v) in &r.headers {
        reqwest::header::HeaderName::from_bytes(k.as_bytes()).map_err(|_| "Invalid header name")?;
        reqwest::header::HeaderValue::from_str(v).map_err(|_| "Invalid header value")?;
        if k.len() + v.len() > 65536 {
            return Err("Header too large".into());
        }
    }
    Ok(())
}
fn runtime() -> &'static tokio::runtime::Runtime {
    static RT: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("API runtime")
    })
}
async fn response(r: &ApiRequest) -> Result<reqwest::Response, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.request(
        reqwest::Method::from_bytes(r.method.as_bytes()).map_err(|e| e.to_string())?,
        &r.url,
    );
    for (k, v) in &r.headers {
        req = req.header(k, v);
    }
    if let Some(b) = &r.body {
        req = req.body(b.clone());
    }
    req.send()
        .await
        .map_err(|e| format!("HTTP transport failed: {e}"))
}
async fn http_inner(r: &ApiRequest) -> Result<HttpResponse, String> {
    let start = Instant::now();
    let res = response(r).await?;
    let status = res.status();
    let headers = res
        .headers()
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
        .collect();
    let mut chunks = res.bytes_stream();
    let mut body = Vec::new();
    while let Some(c) = chunks.next().await {
        let c = c.map_err(|e| format!("Response read failed: {e}"))?;
        if body.len() + c.len() > MAX_BODY {
            return Err("Response exceeds 4 MiB; incomplete response rejected".into());
        }
        body.extend_from_slice(&c);
    }
    Ok(HttpResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").into(),
        headers,
        body: String::from_utf8_lossy(&body).into(),
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}
pub fn http(r: ApiRequest) -> Result<HttpResponse, String> {
    validate(&r)?;
    if r.protocol != "http" {
        return Err("Use stream sessions for SSE/WebSocket".into());
    }
    runtime().block_on(async {
        tokio::time::timeout(Duration::from_millis(r.timeout_ms), http_inner(&r))
            .await
            .map_err(|_| "HTTP request timed out".to_string())?
    })
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamEvent {
    pub sequence: u64,
    pub kind: String,
    pub data: String,
    pub event: String,
    pub id: String,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamSnapshot {
    pub events: Vec<StreamEvent>,
    pub done: bool,
    pub dropped: bool,
}
struct Session {
    events: VecDeque<StreamEvent>,
    next: u64,
    done: bool,
    protocol: String,
    created: Instant,
    bytes: usize,
    tx: mpsc::Sender<Action>,
    cancel: watch::Sender<bool>,
}
enum Action {
    Send(String),
}
type Shared = Arc<Mutex<Session>>;
fn sessions() -> &'static Mutex<HashMap<String, Shared>> {
    static S: OnceLock<Mutex<HashMap<String, Shared>>> = OnceLock::new();
    S.get_or_init(Mutex::default)
}
fn push(s: &Shared, kind: &str, data: String, event: String, id: String) {
    if data.len() + event.len() + id.len() > MAX_BODY {
        return emit(
            s,
            "error",
            "Event exceeds capture limit; incomplete response rejected".into(),
        );
    }
    let mut s = s.lock().unwrap();
    let size = data.len() + event.len() + id.len();
    while s.events.len() >= 256 || s.bytes + size > MAX_BODY {
        if let Some(e) = s.events.pop_front() {
            s.bytes -= e.data.len() + e.event.len() + e.id.len();
        } else {
            break;
        }
    }
    s.next += 1;
    let sequence = s.next;
    s.bytes += size;
    s.events.push_back(StreamEvent {
        sequence,
        kind: kind.into(),
        data,
        event,
        id,
    });
}
fn emit(s: &Shared, kind: &str, data: String) {
    push(s, kind, data, String::new(), String::new());
}
pub fn start(r: ApiRequest) -> Result<String, String> {
    validate(&r)?;
    let mut all = sessions().lock().unwrap();
    all.retain(|_, s| {
        let s = s.lock().unwrap();
        !s.done || s.created.elapsed() < Duration::from_secs(300)
    });
    if all.values().filter(|s| !s.lock().unwrap().done).count() >= 32 {
        return Err("Too many active sessions".into());
    }
    if all.len() >= 64 {
        let oldest = all
            .iter()
            .filter_map(|(id, s)| {
                let s = s.lock().unwrap();
                s.done.then_some((id.clone(), s.created))
            })
            .min_by_key(|(_, t)| *t);
        if let Some((id, _)) = oldest {
            all.remove(&id);
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::channel(32);
    let (cancel, mut cancelled) = watch::channel(false);
    let state = Arc::new(Mutex::new(Session {
        events: VecDeque::new(),
        next: 0,
        done: false,
        protocol: r.protocol.clone(),
        created: Instant::now(),
        bytes: 0,
        tx,
        cancel,
    }));
    all.insert(id.clone(), state.clone());
    runtime().spawn(async move {
        let work = async {
            match r.protocol.as_str() {
                "http" => http_inner(&r).await.map(|response| emit(&state, "response", serde_json::to_string(&response).unwrap())),
                "sse" => sse(&r, &state).await,
                _ => websocket(&r, &state, &mut rx).await,
            }
        };
        let result = tokio::select! {
            result = work => result,
            _ = tokio::time::sleep(Duration::from_millis(r.timeout_ms)) => Err("Request timed out".into()),
            _ = cancelled.changed() => { emit(&state, "cancelled", String::new()); Ok(()) },
        };
        if let Err(error) = result { emit(&state, "error", error); }
        emit(&state, "closed", String::new());
        state.lock().unwrap().done = true;
    });
    Ok(id)
}
fn session(id: &str) -> Result<Shared, String> {
    sessions()
        .lock()
        .unwrap()
        .get(id)
        .cloned()
        .ok_or("Unknown or expired stream session".into())
}
pub fn poll(id: &str, after: u64) -> Result<StreamSnapshot, String> {
    let s = session(id)?;
    let s = s.lock().unwrap();
    Ok(StreamSnapshot {
        dropped: s
            .events
            .front()
            .is_some_and(|e| e.sequence > after.saturating_add(1)),
        events: s
            .events
            .iter()
            .filter(|e| e.sequence > after)
            .cloned()
            .collect(),
        done: s.done,
    })
}
pub fn stop(id: &str) -> Result<(), String> {
    let shared = session(id)?;
    let state = shared.lock().unwrap();
    if state.done {
        return Ok(());
    }
    // Independent of the bounded message queue, so cancellation cannot be starved.
    state
        .cancel
        .send(true)
        .map_err(|_| "Session already ended".into())
}
pub fn send(id: &str, text: String) -> Result<(), String> {
    if text.len() > MAX_MESSAGE {
        return Err("Message exceeds 1 MiB".into());
    }
    let s = session(id)?;
    let s = s.lock().unwrap();
    if s.done {
        return Err("Stream is closed".into());
    }
    if s.protocol != "websocket" {
        return Err("Only WebSocket supports sending messages".into());
    }
    s.tx.try_send(Action::Send(text))
        .map_err(|_| "Stream command queue unavailable".into())
}
#[derive(Default)]
struct SseParser {
    buffer: Vec<u8>,
    data: Vec<String>,
    name: String,
    id: String,
    size: usize,
    started: bool,
}
impl SseParser {
    fn feed(&mut self, bytes: &[u8], s: &Shared) -> Result<(), String> {
        self.buffer.extend_from_slice(bytes);
        while let Some(i) = self.buffer.iter().position(|b| *b == b'\n' || *b == b'\r') {
            if self.buffer[i] == b'\r' && i + 1 == self.buffer.len() {
                break;
            }
            let n = if self.buffer[i] == b'\r' && self.buffer.get(i + 1) == Some(&b'\n') {
                i + 2
            } else {
                i + 1
            };
            let mut line =
                String::from_utf8(self.buffer[..i].to_vec()).map_err(|_| "Invalid SSE UTF-8")?;
            self.buffer.drain(..n);
            if !self.started {
                line = line.trim_start_matches('\u{feff}').into();
                self.started = true;
            }
            if line.is_empty() {
                if !self.data.is_empty() {
                    push(
                        s,
                        "message",
                        self.data.join("\n"),
                        self.name.clone(),
                        self.id.clone(),
                    );
                }
                self.data.clear();
                self.name.clear();
                self.size = 0;
            } else if !line.starts_with(':') {
                self.size += line.len();
                if self.size > MAX_MESSAGE {
                    return Err("SSE event exceeds 1 MiB".into());
                }
                let (k, v) = line.split_once(':').unwrap_or((&line, ""));
                let v = v.strip_prefix(' ').unwrap_or(v);
                match k {
                    "data" => self.data.push(v.into()),
                    "event" => self.name = v.into(),
                    "id" if !v.contains('\0') => self.id = v.into(),
                    _ => {}
                }
            }
        }
        if self.buffer.len() > MAX_MESSAGE {
            return Err("SSE line exceeds 1 MiB".into());
        }
        Ok(())
    }
}
async fn sse(r: &ApiRequest, s: &Shared) -> Result<(), String> {
    let res = response(r).await?;
    if !res.status().is_success() {
        return Err(format!("SSE HTTP {}", res.status()));
    }
    if !res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.split(';')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("text/event-stream")
        })
    {
        return Err("Expected text/event-stream".into());
    }
    emit(s, "open", res.status().as_u16().to_string());
    let mut p = SseParser::default();
    let mut chunks = res.bytes_stream();
    while let Some(c) = chunks.next().await {
        p.feed(&c.map_err(|e| e.to_string())?, s)?;
    }
    if p.buffer.last() == Some(&b'\r') {
        p.feed(b"\n", s)?;
    }
    Ok(())
}
async fn websocket(
    r: &ApiRequest,
    s: &Shared,
    rx: &mut mpsc::Receiver<Action>,
) -> Result<(), String> {
    let mut request = r
        .url
        .clone()
        .into_client_request()
        .map_err(|e| e.to_string())?;
    for (k, v) in &r.headers {
        if [
            "host",
            "connection",
            "upgrade",
            "sec-websocket-key",
            "sec-websocket-version",
            "sec-websocket-extensions",
        ]
        .contains(&k.to_ascii_lowercase().as_str())
        {
            return Err("Reserved WebSocket handshake header".into());
        }
        request.headers_mut().append(
            k.parse::<tokio_tungstenite::tungstenite::http::HeaderName>()
                .map_err(|e| e.to_string())?,
            v.parse().map_err(
                |e: tokio_tungstenite::tungstenite::http::header::InvalidHeaderValue| e.to_string(),
            )?,
        );
    }
    let mut config = tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default();
    config.max_message_size = Some(MAX_MESSAGE);
    config.max_frame_size = Some(MAX_MESSAGE);
    let connect = tokio_tungstenite::connect_async_with_config(request, Some(config), false);
    tokio::pin!(connect);
    let mut pending = Vec::new();
    let connected = loop {
        tokio::select! {
        result=&mut connect=>break result,
        command=rx.recv()=>match command {
        Some(Action::Send(text))=>{if pending.len()>=32{return Err("Too many queued messages".into());}pending.push(text);},
        _=>{emit(s,"cancelled",String::new());return Ok(());},
        }
        }
    };
    let (mut ws, _) = connected.map_err(|e| format!("WebSocket handshake failed: {e}"))?;
    emit(s, "open", String::new());
    for text in pending {
        ws.send(Message::Text(text.clone().into()))
            .await
            .map_err(|e| e.to_string())?;
        emit(s, "sent", text);
    }
    loop {
        tokio::select! {
        command=rx.recv()=>match command{Some(Action::Send(text))=>{ws.send(Message::Text(text.clone().into())).await.map_err(|e|e.to_string())?;emit(s,"sent",text);},_=>{let _=tokio::time::timeout(Duration::from_millis(200),ws.close(None)).await;emit(s,"cancelled",String::new());break;}},
        incoming=ws.next()=>match incoming{Some(Ok(Message::Text(t)))=>emit(s,"message",t.to_string()),Some(Ok(Message::Binary(b)))=>emit(s,"binary",base64::engine::general_purpose::STANDARD.encode(b)),Some(Ok(Message::Close(_)))|None=>break,Some(Err(e))=>return Err(e.to_string()),_=>{}}
        }
    }
    Ok(())
}
