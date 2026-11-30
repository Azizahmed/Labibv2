//! The sleeper as Labib uses it: started on a wake plan, it wakes "Labib" (here a shell that leaves a file) on its timer,
//! on a connection to the port, on a Telegram update and on a phone joining the relay room, and steps aside without
//! waking it when the control socket says `exit` or it gets SIGTERM. Every way out leaves no lock file, socket or plan.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde_json::{json, Value};

struct Rest {
    dir: tempfile::TempDir,
    child: Child,
}

impl Rest {
    fn path(&self, name: &str) -> PathBuf { self.dir.path().join(name) }
    fn launched(&self) -> PathBuf { self.path("launched") }
    fn socket(&self) -> PathBuf { self.path("state/sleeper.sock") }
    fn lock(&self) -> PathBuf { self.path("state/sleeper.json") }

    /// waits for the process to end; its exit code
    fn wait_exit(&mut self, within: Duration) -> i32 {
        let end = Instant::now() + within;
        loop {
            if let Some(s) = self.child.try_wait().unwrap() { return s.code().unwrap_or(-1); }
            if Instant::now() > end { let _ = self.child.kill(); panic!("the sleeper didn't end within {within:?}"); }
            thread::sleep(Duration::from_millis(20));
        }
    }

    fn assert_clean(&self) {
        assert!(!self.lock().exists(), "lock file left behind");
        assert!(!self.socket().exists(), "control socket left behind");
        assert!(!self.path("plan.json").exists(), "wake plan left behind");
    }

    fn woke_reason(&self) -> String {
        let note: Value = serde_json::from_str(&std::fs::read_to_string(self.path("state/woke.json")).unwrap()).unwrap();
        note["reason"].as_str().unwrap().to_string()
    }
}

/// Starts the sleeper on a plan made of `extra` and what every plan has.
fn rest(extra: Value) -> Rest {
    let dir = tempfile::tempdir().unwrap();
    let launched = dir.path().join("launched");
    let mut plan = json!({
        "version": 1,
        "stateDir": dir.path().join("state"),
        "controlSocket": dir.path().join("state/sleeper.sock"),
        "logFile": dir.path().join("sleeper.log"),
        "launch": { "command": "/bin/sh", "args": ["-c", format!("echo \"$0\" > '{}'", launched.display()), "--hidden"] },
    });
    for (k, v) in extra.as_object().unwrap() { plan[k] = v.clone(); }
    let plan_path = dir.path().join("plan.json");
    std::fs::write(&plan_path, plan.to_string()).unwrap();
    let child = Command::new(env!("CARGO_BIN_EXE_labib-sleeper")).arg("--plan").arg(&plan_path).spawn().unwrap();
    let r = Rest { dir, child };
    wait_for(&r.lock(), Duration::from_secs(5));
    r
}

fn wait_for(p: &Path, within: Duration) {
    let end = Instant::now() + within;
    while !p.exists() {
        assert!(Instant::now() < end, "{} never came", p.display());
        thread::sleep(Duration::from_millis(20));
    }
}

fn ask(socket: &Path, line: &str) -> String {
    let mut s = UnixStream::connect(socket).unwrap();
    writeln!(s, "{line}").unwrap();
    let mut answer = String::new();
    BufReader::new(&s).read_line(&mut answer).unwrap();
    answer.trim().to_string()
}

fn free_port() -> u16 { TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port() }

fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64 }

#[test]
fn the_timer_wakes_labib_hidden_and_nothing_is_left() {
    let mut r = rest(json!({ "wakeAt": now_ms() + 400, "wakeAtReason": "a routine is due" }));
    assert_eq!(r.wait_exit(Duration::from_secs(5)), 0);
    wait_for(&r.launched(), Duration::from_secs(5));
    assert_eq!(std::fs::read_to_string(r.launched()).unwrap().trim(), "--hidden");
    assert_eq!(r.woke_reason(), "a routine is due");
    r.assert_clean();
}

#[test]
fn a_device_asking_for_the_gateway_wakes_labib_and_a_port_scan_does_not() {
    let port = free_port();
    let mut r = rest(json!({ "gateway": { "port": port, "allow": "loopback" } }));
    // the listener is up a moment after the lock file
    let end = Instant::now() + Duration::from_secs(5);
    let conn = loop {
        if let Ok(c) = TcpStream::connect(("127.0.0.1", port)) { break c; }
        assert!(Instant::now() < end, "never listened on {port}");
        thread::sleep(Duration::from_millis(20));
    };
    // a bare connect and a look at `/` (a scan, a tool listing ports) leave it resting
    drop(conn);
    let mut probe = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(probe, "GET / HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
    let _ = probe.read(&mut [0u8; 16]);
    thread::sleep(Duration::from_millis(300));
    assert!(r.child.try_wait().unwrap().is_none(), "woke for a port scan");
    // the phone's WebSocket
    let mut phone = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(phone, "GET /ws?token=secret HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\n\r\n").unwrap();
    assert_eq!(r.wait_exit(Duration::from_secs(5)), 0);
    wait_for(&r.launched(), Duration::from_secs(5));
    assert_eq!(r.woke_reason(), "a device asked for /ws from 127.0.0.1");
    assert!(!std::fs::read_to_string(r.path("sleeper.log")).unwrap().contains("secret"), "the token reached the log");
    r.assert_clean();
    // the port is free again for Labib
    TcpListener::bind(("::", port)).or_else(|_| TcpListener::bind(("0.0.0.0", port))).expect("the port was let go");
}

#[test]
fn exit_on_the_control_socket_steps_aside_without_waking() {
    let port = free_port();
    let mut r = rest(json!({ "gateway": { "port": port }, "wakeAt": now_ms() + 60_000 }));
    let status: Value = serde_json::from_str(&ask(&r.socket(), "status")).unwrap();
    assert_eq!(status["state"], "resting");
    assert_eq!(status["port"], port);
    assert!(status["rssKb"].as_u64().unwrap() > 0);
    let lock: Value = serde_json::from_str(&std::fs::read_to_string(r.lock()).unwrap()).unwrap();
    assert_eq!(lock["pid"].as_u64().unwrap(), r.child.id() as u64);
    assert_eq!(ask(&r.socket(), "exit"), format!("ok {}", r.child.id()));
    assert_eq!(r.wait_exit(Duration::from_secs(5)), 0);
    thread::sleep(Duration::from_millis(200));
    assert!(!r.launched().exists(), "exit must not start Labib");
    r.assert_clean();
}

#[test]
fn sigterm_ends_it_cleanly() {
    let mut r = rest(json!({ "wakeAt": now_ms() + 60_000 }));
    unsafe { libc::kill(r.child.id() as i32, libc::SIGTERM) };
    assert_eq!(r.wait_exit(Duration::from_secs(5)), 0);
    assert!(!r.launched().exists());
    r.assert_clean();
}

/// A fake Telegram: the first getUpdates is empty, the second has an update. Records every request line.
fn fake_telegram() -> (u16, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    thread::spawn(move || {
        for (n, conn) in l.incoming().enumerate() {
            let mut s = conn.unwrap();
            let mut buf = [0u8; 4096];
            let k = s.read(&mut buf).unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..k]).lines().next().unwrap_or("").to_string();
            log.lock().unwrap().push(req);
            // the first answer after a moment, as a long poll that timed out would come
            if n == 0 { thread::sleep(Duration::from_millis(500)); }
            let body = if n == 0 { r#"{"ok":true,"result":[]}"# } else { r#"{"ok":true,"result":[{"update_id":42,"message":{"text":"hi"}}]}"# };
            let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        }
    });
    (port, seen)
}

#[test]
fn a_telegram_message_wakes_labib_and_is_left_for_it() {
    let (port, seen) = fake_telegram();
    let mut r = rest(json!({ "telegram": { "apiBase": format!("http://127.0.0.1:{port}"), "pollSecs": 1, "bots": [{ "id": "tg", "token": "123:abc" }] } }));
    assert_eq!(r.wait_exit(Duration::from_secs(10)), 0);
    wait_for(&r.launched(), Duration::from_secs(5));
    assert_eq!(r.woke_reason(), "a Telegram message for tg");
    let seen = seen.lock().unwrap();
    assert!(seen.len() >= 2);
    for line in seen.iter() {
        assert!(line.starts_with("GET /bot123:abc/getUpdates?"), "{line}");
        // never confirms (offset) and never changes what the bot receives (allowed_updates)
        assert!(!line.contains("offset") && !line.contains("allowed_updates"), "{line}");
    }
    r.assert_clean();
}

/// A fake relay: checks the key header and the challenge's signature, says ready, then a phone joins (OPEN).
fn fake_relay() -> (u16, Arc<Mutex<Option<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let verdict = Arc::new(Mutex::new(None));
    let out = verdict.clone();
    thread::spawn(move || {
        let (s, _) = l.accept().unwrap();
        let key = Arc::new(Mutex::new(String::new()));
        let k2 = key.clone();
        let mut ws = tungstenite::accept_hdr(s, move |req: &tungstenite::handshake::server::Request, res| {
            assert_eq!(req.uri().path(), "/host");
            *k2.lock().unwrap() = req.headers().get("x-connect-pubkey").unwrap().to_str().unwrap().to_string();
            Ok(res)
        }).unwrap();
        let nonce = [9u8; 32];
        ws.send(tungstenite::Message::text(json!({ "t": "challenge", "nonce": STANDARD.encode(nonce) }).to_string())).unwrap();
        let auth = loop {
            if let tungstenite::Message::Text(t) = ws.read().unwrap() { break serde_json::from_str::<Value>(t.as_str()).unwrap(); }
        };
        let public: [u8; 32] = STANDARD.decode(key.lock().unwrap().as_str()).unwrap().try_into().unwrap();
        let sig: [u8; 64] = STANDARD.decode(auth["sig"].as_str().unwrap()).unwrap().try_into().unwrap();
        let mut signed = b"appubot-connect-host-v1\n".to_vec();
        signed.extend_from_slice(&nonce);
        let ok = VerifyingKey::from_bytes(&public).unwrap().verify(&signed, &Signature::from_bytes(&sig)).is_ok();
        *out.lock().unwrap() = Some(format!("sig {ok}, ticket {}", auth["ticket"].as_str().unwrap_or("-")));
        ws.send(tungstenite::Message::text(r#"{"t":"ready","room":"abc"}"#)).unwrap();
        // a ping comes within 10 s; a phone joins: OPEN on stream 1 with its address
        let mut open = vec![1u8, 0, 0, 0, 1];
        open.extend_from_slice(b"203.0.113.7");
        ws.send(tungstenite::Message::binary(open)).unwrap();
        let _ = ws.read();
    });
    (port, verdict)
}

#[test]
fn a_phone_joining_through_the_relay_wakes_labib() {
    let (port, verdict) = fake_relay();
    let seed = URL_SAFE_NO_PAD.encode([5u8; 32]);
    let mut r = rest(json!({ "relay": { "url": format!("ws://127.0.0.1:{port}"), "seed": seed, "ticket": "v1.pass" } }));
    assert_eq!(r.wait_exit(Duration::from_secs(10)), 0);
    wait_for(&r.launched(), Duration::from_secs(5));
    assert_eq!(verdict.lock().unwrap().as_deref(), Some("sig true, ticket v1.pass"));
    assert_eq!(r.woke_reason(), "a phone joined through Labib Connect from 203.0.113.7");
    r.assert_clean();
}
