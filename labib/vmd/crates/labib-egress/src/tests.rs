// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The hold's state machine against a fake core (§7 step 2): hold and go,
//! Undo, a stopped turn, the program hanging up, a silent core, a core that
//! isn't there, and a refusal kept for a minute. Through the explicit proxy,
//! which needs no iptables; the redirected path is the integration test's
//! (`labib/vmd/crates/labib-egress/tests/integration.sh`).

use crate::conn::{Egress, Settings};
use crate::core::Core;
use crate::resolver::{Names, Resolver};
use labib_netrules::rules::Rules;
use serde_json::Value;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::unix::OwnedWriteHalf;
use tokio::net::{TcpListener, TcpStream, UnixListener};
use tokio::sync::mpsc;

/// An upstream that counts connections and keeps what each sent.
struct Upstream {
    addr: SocketAddr,
    conns: Arc<AtomicUsize>,
    got: mpsc::UnboundedReceiver<Vec<u8>>,
}

async fn upstream(answer: &'static [u8]) -> Upstream {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    let conns = Arc::new(AtomicUsize::new(0));
    let (tx, got) = mpsc::unbounded_channel();
    let n = conns.clone();
    tokio::spawn(async move {
        loop {
            let (mut c, _) = l.accept().await.unwrap();
            n.fetch_add(1, Ordering::SeqCst);
            let tx = tx.clone();
            tokio::spawn(async move {
                // what arrives until a quiet moment
                let mut all = Vec::new();
                let mut b = vec![0u8; 4096];
                while let Ok(Ok(k)) =
                    tokio::time::timeout(Duration::from_millis(200), c.read(&mut b)).await
                {
                    if k == 0 {
                        break;
                    }
                    all.extend_from_slice(&b[..k]);
                }
                let _ = tx.send(all);
                let _ = c.write_all(answer).await;
                let _ = c.shutdown().await;
            });
        }
    });
    Upstream { addr, conns, got }
}

pub(super) struct Fake {
    pub(super) egress: Arc<Egress>,
    pub(super) port: u16,
    from_egress: mpsc::UnboundedReceiver<Value>,
    to_egress: Arc<tokio::sync::Mutex<Option<OwnedWriteHalf>>>,
    _dir: PathBuf,
}

/// An egress with one session port, and a fake core on its socket (absent
/// when `with_core` is false).
async fn fake(with_core: bool, answer_timeout: Duration) -> Fake {
    fake_with(with_core, answer_timeout, None).await
}

/// As `fake`, with level 2 (`l2`) when given.
pub(super) async fn fake_with(
    with_core: bool,
    answer_timeout: Duration,
    l2: Option<crate::level2::Level2>,
) -> Fake {
    let dir = std::env::temp_dir().join(format!(
        "labib-egress-sm-{}-{}",
        std::process::id(),
        rand_suffix()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("egress.sock");
    let (tx, from_egress) = mpsc::unbounded_channel();
    let to_egress = Arc::new(tokio::sync::Mutex::new(None));
    if with_core {
        let l = UnixListener::bind(&path).unwrap();
        let w = to_egress.clone();
        tokio::spawn(async move {
            let (s, _) = l.accept().await.unwrap();
            let (r, wr) = s.into_split();
            *w.lock().await = Some(wr);
            let mut lines = BufReader::new(r).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = tx.send(serde_json::from_str::<Value>(&line).unwrap());
            }
        });
    }
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    let names = Arc::new(Names::default());
    for host in [
        "hooks.slack.com",
        "api.github.com",
        "github.com",
        "gmail.googleapis.com",
        "api.anthropic.com",
    ] {
        names.record(host, &["127.0.0.1".parse().unwrap()], 600);
    }
    let resolver = Arc::new(Resolver {
        names,
        upstreams: vec![],
    });
    let core = Core::new();
    let settings = Settings {
        first_port: port,
        sessions: 1,
        own_ports: vec![],
        answer_timeout,
        first_bytes: Duration::from_millis(100),
    };
    let egress = Egress::new(Rules::embedded(), core.clone(), resolver, settings, l2);
    tokio::spawn(core.clone().run(path));
    let e = egress.clone();
    tokio::spawn(async move {
        loop {
            let (c, _) = l.accept().await.unwrap();
            tokio::spawn(e.clone().handle(c, port));
        }
    });
    if with_core {
        while !egress.core.up() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }
    Fake {
        egress,
        port,
        from_egress,
        to_egress,
        _dir: dir,
    }
}

fn rand_suffix() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u8(0);
    h.finish()
}

impl Fake {
    pub(super) async fn say(&self, m: Value) {
        let mut w = self.to_egress.lock().await;
        w.as_mut()
            .unwrap()
            .write_all(format!("{m}\n").as_bytes())
            .await
            .unwrap();
    }
    pub(super) async fn next(&mut self) -> Value {
        tokio::time::timeout(Duration::from_secs(5), self.from_egress.recv())
            .await
            .expect("the egress said something")
            .unwrap()
    }
    pub(super) async fn quiet(&mut self) -> bool {
        tokio::time::timeout(Duration::from_millis(300), self.from_egress.recv())
            .await
            .is_err()
    }
    pub(super) async fn client(&self, first: &[u8]) -> TcpStream {
        let mut c = TcpStream::connect(("127.0.0.1", self.port)).await.unwrap();
        c.write_all(first).await.unwrap();
        c
    }
}

async fn read_all(c: &mut TcpStream) -> String {
    let mut out = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(5), c.read_to_end(&mut out)).await;
    String::from_utf8_lossy(&out).into_owned()
}

#[tokio::test]
async fn a_held_connection_goes_after_go_and_says_how_it_went() {
    let mut up = upstream(b"ok").await;
    let mut f = fake(true, Duration::from_secs(10)).await;
    let mut c = f
        .client(
            format!(
                "CONNECT hooks.slack.com:{} HTTP/1.1\r\nHost: x\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    let hold = f.next().await;
    assert_eq!(
        (
            hold["op"].as_str(),
            hold["rule"].as_str(),
            hold["level"].as_u64()
        ),
        (Some("hold"), Some("slack.webhook"), Some(1))
    );
    assert_eq!(
        (
            hold["gid"].as_str(),
            hold["kind"].as_str(),
            hold["host"].as_str()
        ),
        (Some("labib-n00"), Some("post"), Some("hooks.slack.com"))
    );
    assert_eq!(hold["action"]["app"], "Slack");
    // nothing reached the upstream during the countdown
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert_eq!(up.conns.load(Ordering::SeqCst), 0);
    f.say(serde_json::json!({ "op": "go", "id": hold["id"] }))
        .await;
    let mut b = [0u8; 39];
    c.read_exact(&mut b).await.unwrap();
    assert_eq!(&b, b"HTTP/1.1 200 Connection Established\r\n\r\n");
    let result = f.next().await;
    assert_eq!(
        (
            result["op"].as_str(),
            result["id"].clone(),
            result["ok"].as_bool()
        ),
        (Some("result"), hold["id"].clone(), Some(true))
    );
    c.write_all(b"payload").await.unwrap();
    assert_eq!(up.got.recv().await.unwrap(), b"payload");
    assert_eq!(read_all(&mut c).await, "ok");
    assert_eq!(up.conns.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn undo_answers_403_sends_nothing_and_is_kept_a_minute() {
    let up = upstream(b"HTTP/1.1 201 Created\r\ncontent-length: 0\r\n\r\n").await;
    let mut f = fake(true, Duration::from_secs(10)).await;
    let req = format!(
        "POST http://api.github.com:{}/repos/acme/site/issues HTTP/1.1\r\nAuthorization: token FAKE-CANARY\r\nContent-Length: 2\r\n\r\n{{}}",
        up.addr.port()
    );
    let mut c = f.client(req.as_bytes()).await;
    let hold = f.next().await;
    assert_eq!(
        (hold["rule"].as_str(), hold["level"].as_u64()),
        (Some("github.issue.create"), Some(2))
    );
    assert_eq!(hold["action"]["to"], "acme/site");
    assert!(!hold.to_string().contains("FAKE-CANARY"));
    f.say(serde_json::json!({ "op": "refuse", "id": hold["id"], "outcome": "undone" }))
        .await;
    let answer = read_all(&mut c).await;
    assert!(answer.starts_with("HTTP/1.1 403 Forbidden\r\n"), "{answer}");
    assert!(answer.contains("Labib-Outward: undone"));
    assert!(answer.contains("\"code\":\"labib_undo\""));
    assert!(answer.contains("GitHub · create issue (acme/site) did not run"));
    // tried again at once: refused without a new card, and still nothing sent
    let mut again = f.client(req.as_bytes()).await;
    assert!(read_all(&mut again).await.contains("Labib-Outward: undone"));
    assert!(f.quiet().await);
    assert_eq!(up.conns.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_go_on_a_plain_request_carries_it_once_and_reads_its_status() {
    let mut up = upstream(b"HTTP/1.1 201 Created\r\ncontent-length: 2\r\n\r\nhi").await;
    let mut f = fake(true, Duration::from_secs(10)).await;
    let req = format!(
        "POST http://api.github.com:{}/repos/acme/site/issues HTTP/1.1\r\nContent-Length: 4\r\n\r\nbodyGET /second HTTP/1.1\r\n\r\n",
        up.addr.port()
    );
    let mut c = f.client(req.as_bytes()).await;
    let hold = f.next().await;
    f.say(serde_json::json!({ "op": "go", "id": hold["id"] }))
        .await;
    assert!(read_all(&mut c).await.ends_with("hi"));
    let sent = String::from_utf8(up.got.recv().await.unwrap()).unwrap();
    assert!(
        sent.starts_with("POST /repos/acme/site/issues HTTP/1.1\r\n"),
        "{sent}"
    );
    assert!(sent.contains("Connection: close\r\n"));
    assert!(
        sent.ends_with("\r\n\r\nbody"),
        "the pipelined request never goes: {sent:?}"
    );
    let result = f.next().await;
    assert_eq!(result["ok"], true);
    assert_eq!(up.conns.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn reads_pass_without_a_card() {
    let mut up = upstream(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\n[]").await;
    let mut f = fake(true, Duration::from_secs(10)).await;
    for path in [
        "/repos/acme/site/issues",
        "/acme/site.git/info/refs?service=git-upload-pack",
    ] {
        let mut c = f
            .client(
                format!(
                    "GET http://api.github.com:{}{path} HTTP/1.1\r\n\r\n",
                    up.addr.port()
                )
                .as_bytes(),
            )
            .await;
        assert!(read_all(&mut c).await.ends_with("[]"));
        let sent = String::from_utf8(up.got.recv().await.unwrap()).unwrap();
        assert!(sent.starts_with(&format!("GET {path} HTTP/1.1\r\n")));
    }
    assert!(f.quiet().await);
}

#[tokio::test]
async fn a_stopped_turn_and_a_program_that_hangs_up() {
    let up = upstream(b"").await;
    let mut f = fake(true, Duration::from_secs(10)).await;
    let mut c = f
        .client(
            format!(
                "CONNECT hooks.slack.com:{} HTTP/1.1\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    let hold = f.next().await;
    f.say(serde_json::json!({ "op": "refuse", "id": hold["id"], "outcome": "stopped" }))
        .await;
    let a = read_all(&mut c).await;
    assert!(
        a.contains("Labib-Outward: stopped") && a.contains("labib_stopped"),
        "{a}"
    );
    // a different program on another host: hangs up during the countdown
    let gone = f
        .client(
            format!(
                "POST http://api.github.com:{}/repos/a/b/pulls HTTP/1.1\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    let hold = f.next().await;
    drop(gone);
    let m = f.next().await;
    assert_eq!(
        (m["op"].as_str(), m["id"].clone()),
        (Some("gone"), hold["id"].clone())
    );
    assert_eq!(up.conns.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_silent_core_and_an_absent_one_refuse_what_is_held_and_pass_the_rest() {
    let up = upstream(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n").await;
    let mut f = fake(true, Duration::from_millis(300)).await;
    let mut c = f
        .client(
            format!(
                "CONNECT hooks.slack.com:{} HTTP/1.1\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    let hold = f.next().await;
    let a = read_all(&mut c).await;
    assert!(
        a.contains("Labib-Outward: unanswered") && a.contains("isn't answering"),
        "{a}"
    );
    let m = f.next().await;
    assert_eq!(
        (m["op"].as_str(), m["id"].clone()),
        (Some("gone"), hold["id"].clone())
    );
    // no core at all
    let f2 = fake(false, Duration::from_secs(10)).await;
    assert!(!f2.egress.core.up());
    let mut c = f2
        .client(
            format!(
                "POST http://api.github.com:{}/repos/a/b/issues HTTP/1.1\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    let started = std::time::Instant::now();
    assert!(read_all(&mut c).await.contains("labib_unanswered"));
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "refused at once"
    );
    let mut c = f2
        .client(
            format!(
                "GET http://api.github.com:{}/repos/a/b HTTP/1.1\r\n\r\n",
                up.addr.port()
            )
            .as_bytes(),
        )
        .await;
    assert!(read_all(&mut c).await.starts_with("HTTP/1.1 200 OK"));
    assert_eq!(up.conns.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn never_a_loop_through_the_gate_itself_and_never_a_stray_request() {
    let mut f = fake(true, Duration::from_secs(10)).await;
    let port = f.port;
    let mut c = f
        .client(format!("CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\n").as_bytes())
        .await;
    assert!(read_all(&mut c).await.starts_with("HTTP/1.1 502"));
    let mut c = f.client(b"GET /health HTTP/1.1\r\n\r\n").await;
    assert!(read_all(&mut c).await.starts_with("HTTP/1.1 400"));
    let mut c = f.client(b"\x16\x03\x01\x00\x05hello").await;
    assert!(read_all(&mut c).await.starts_with("HTTP/1.1 400"));
    assert!(f.quiet().await);
}
