//! Explicit stdin transport; no GUI, workspace, credentials or background server.
use serde::Deserialize;
use serde_json::json;
use std::io::{self, Read};
use studio_core::api_transport as api;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Input {
    request: api::ApiRequest,
    #[serde(default)]
    messages: Vec<String>,
    #[serde(default)]
    max_events: Option<usize>,
}
fn run() -> Result<(), String> {
    let mut text = String::new();
    io::stdin()
        .take((api::MAX_BODY + 1) as u64)
        .read_to_string(&mut text)
        .map_err(|e| e.to_string())?;
    if text.len() > api::MAX_BODY {
        return Err("Input exceeds 4 MiB".into());
    }
    let input: Input = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    api::validate(&input.request)?;
    if input.messages.len() > 100 || input.messages.iter().any(|m| m.len() > 1024 * 1024) {
        return Err("Messages exceed limit".into());
    }
    if !input.messages.is_empty() && input.request.protocol != "websocket" {
        return Err("messages require WebSocket".into());
    }
    if input.max_events.is_some_and(|n| n == 0 || n > 256) {
        return Err("maxEvents must be 1..256".into());
    }
    if std::env::args().any(|v| v == "--dry-run") {
        println!("{}", json!({"ok":true,"dryRun":true}));
        return Ok(());
    }
    if input.request.protocol == "http" {
        let response = api::http(input.request)?;
        println!("{}", json!({"ok":true,"response":response}));
        return Ok(());
    }
    let id = api::start(input.request)?;
    let mut after = 0;
    let mut count = 0;
    let mut failed = false;
    let mut sent = false;
    loop {
        let snapshot = api::poll(&id, after)?;
        for event in snapshot.events {
            after = event.sequence;
            if event.kind == "open" && !sent {
                for message in &input.messages {
                    api::send(&id, message.clone())?;
                }
                sent = true;
            }
            if event.kind == "error" {
                failed = true;
            }
            if event.kind == "message" || event.kind == "binary" {
                count += 1;
            }
            println!(
                "{}",
                serde_json::to_string(&event).map_err(|e| e.to_string())?
            );
        }
        if snapshot.done {
            break;
        }
        if input.max_events.is_some_and(|n| count >= n) {
            api::stop(&id)?;
        }
        std::thread::sleep(std::time::Duration::from_millis(30));
    }
    if failed {
        Err("Stream failed".into())
    } else {
        Ok(())
    }
}
fn main() {
    if let Err(error) = run() {
        println!("{}", json!({"ok":false,"error":error}));
        std::process::exit(2);
    }
}
