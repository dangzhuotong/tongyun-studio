use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};
use studio_core::api_transport::{self as api, ApiRequest};
fn fixture(reply: Vec<u8>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    thread::spawn(move || {
        let (mut s, _) = listener.accept().unwrap();
        s.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut b = [0; 4096];
        let _ = s.read(&mut b);
        let _ = s.write_all(&reply);
    });
    url
}
fn wait(id: &str) -> Vec<api::StreamEvent> {
    let start = Instant::now();
    loop {
        let v = api::poll(id, 0).unwrap();
        if v.done {
            return v.events;
        }
        assert!(start.elapsed() < Duration::from_secs(5));
        thread::sleep(Duration::from_millis(10));
    }
}
#[test]
fn complete_http_handles_interim_duplicate_headers_and_latency_contract() {
    let url=fixture(b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 201 Created\r\nX-Value: a\r\nX-Value: b\r\nContent-Length: 2\r\n\r\n{}".to_vec());
    let res = api::http(ApiRequest {
        url,
        ..Default::default()
    })
    .unwrap();
    assert_eq!(res.status, 201);
    assert_eq!(res.body, "{}");
    assert_eq!(
        res.headers.iter().filter(|(k, _)| k == "x-value").count(),
        2
    );
    let json = serde_json::to_value(res).unwrap();
    assert!(json.get("latencyMs").is_some());
    assert!(json.get("elapsedMs").is_none());
}
#[test]
fn rejects_transport_failure_truncation_and_non_http() {
    assert!(api::http(ApiRequest {
        url: "file:///etc/hosts".into(),
        ..Default::default()
    })
    .is_err());
    assert!(api::http(ApiRequest {
        url: fixture(b"HTTP/1.1 200 OK\r\nContent-Length: 20\r\n\r\nshort".to_vec()),
        ..Default::default()
    })
    .is_err());
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    drop(listener);
    assert!(api::http(ApiRequest {
        url,
        ..Default::default()
    })
    .is_err());
    let body = vec![b'x'; api::MAX_BODY + 1];
    let mut reply =
        format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", body.len()).into_bytes();
    reply.extend(body);
    assert!(api::http(ApiRequest {
        url: fixture(reply),
        ..Default::default()
    })
    .unwrap_err()
    .contains("4 MiB"));
}
#[test]
fn sse_supports_post_multiline_unicode_event_id_and_incomplete_tail() {
    let body =
        "event: update\r\nid: 7\r\ndata: 你\r\ndata: 好\r\n\r\ndata: second\n\ndata: incomplete";
    let url=fixture(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nContent-Length: {}\r\n\r\n{body}",body.len()).into_bytes());
    let id = api::start(ApiRequest {
        url,
        method: "POST".into(),
        body: Some("{}".into()),
        protocol: "sse".into(),
        ..Default::default()
    })
    .unwrap();
    let events = wait(&id);
    let messages: Vec<_> = events.iter().filter(|e| e.kind == "message").collect();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].data, "你\n好");
    assert_eq!(messages[0].event, "update");
    assert_eq!(messages[1].id, "7");
    // Starting another request must not delete an earlier client's unread terminal events.
    let second = api::start(ApiRequest {
        url: fixture(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n".to_vec()),
        ..Default::default()
    })
    .unwrap();
    wait(&second);
    assert!(api::poll(&id, 0).unwrap().done);
}
#[test]
fn websocket_handshake_headers_text_binary_and_close() {
    use tokio_tungstenite::tungstenite::{
        accept_hdr,
        handshake::server::{Request, Response},
        Message,
    };
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (s, _) = listener.accept().unwrap();
        s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let mut ws = accept_hdr(s, |r: &Request, response: Response| {
            assert_eq!(r.headers()["x-test"], "yes");
            Ok(response)
        })
        .unwrap();
        let text = ws.read().unwrap();
        assert_eq!(text, Message::Text("hello".into()));
        ws.send(text).unwrap();
        ws.send(Message::Binary(vec![0, 255].into())).unwrap();
        let _ = ws.close(None);
    });
    let id = api::start(ApiRequest {
        url,
        protocol: "websocket".into(),
        headers: vec![("X-Test".into(), "yes".into())],
        ..Default::default()
    })
    .unwrap();
    api::send(&id, "hello".into()).unwrap();
    let events = wait(&id);
    server.join().unwrap();
    assert!(events
        .iter()
        .any(|e| e.kind == "message" && e.data == "hello"));
    assert!(events
        .iter()
        .any(|e| e.kind == "binary" && e.data == "AP8="));
    assert!(!events.iter().any(|e| e.kind == "error"));
}
#[test]
fn cancellation_interrupts_http_and_websocket_handshake() {
    for protocol in ["http", "websocket"] {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "{}://{}",
            if protocol == "http" { "http" } else { "ws" },
            listener.local_addr().unwrap()
        );
        let _server = thread::spawn(move || {
            let (_s, _) = listener.accept().unwrap();
            thread::sleep(Duration::from_secs(2));
        });
        let id = api::start(ApiRequest {
            url,
            protocol: protocol.into(),
            ..Default::default()
        })
        .unwrap();
        thread::sleep(Duration::from_millis(40));
        api::stop(&id).unwrap();
        let start = Instant::now();
        let events = wait(&id);
        assert!(start.elapsed() < Duration::from_millis(500));
        assert!(events.iter().any(|e| e.kind == "cancelled"));
    }
}
#[test]
fn bounded_ring_reports_dropped_events() {
    let body = (0..400)
        .map(|i| format!("data: {i}\n\n"))
        .collect::<String>();
    let id=api::start(ApiRequest{url:fixture(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\n\r\n{body}",body.len()).into_bytes()),protocol:"sse".into(),..Default::default()}).unwrap();
    wait(&id);
    let result = api::poll(&id, 0).unwrap();
    assert!(result.dropped);
    assert_eq!(result.events.len(), 256);
}

#[test]
fn stopping_is_independent_of_a_full_message_queue() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    thread::spawn(move || {
        let (_socket, _) = listener.accept().unwrap();
        thread::sleep(Duration::from_secs(2));
    });
    let id = api::start(ApiRequest {
        url,
        protocol: "websocket".into(),
        ..Default::default()
    })
    .unwrap();
    for _ in 0..100 {
        let _ = api::send(&id, "pending".into());
    }
    assert!(api::stop(&id).is_ok());
    let events = wait(&id);
    assert!(events
        .iter()
        .any(|e| e.kind == "cancelled" || e.kind == "error"));
}
