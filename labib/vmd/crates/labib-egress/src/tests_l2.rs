// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Level 2 against a fake core and a fake service (§7 step 2): a program
//! that trusts Labib's certificate reaches "GitHub" through the explicit
//! proxy (no iptables needed), over HTTP/1.1 and HTTP/2. Reads pass with no
//! card; writes wait; Undo is a 403 in the person's words and nothing
//! reaches the service; go delivers once; GraphQL is told by its keyword;
//! other requests on an HTTP/2 connection carry on while one waits; a
//! program that refuses the certificate makes the egress fall back to
//! holding the whole connection; a service that can't prove its name gets
//! nothing.

use crate::ca::Ca;
use crate::level2::Level2;
use crate::tests::{Fake, fake_with};
use bytes::Bytes;
use http::{Request, Response, StatusCode, Version};
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::{TokioExecutor, TokioIo};
use labib_netrules::rules::Rules;
use rcgen::{BasicConstraints, CertificateParams, IsCa, Issuer, KeyPair};
use rustls::RootCertStore;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName};
use serde_json::{Value, json};
use std::convert::Infallible;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_rustls::client::TlsStream;
use tokio_rustls::{TlsAcceptor, TlsConnector};

const CANARY: &str = "LABIB-TEST-CANARY-not-a-real-token";

#[derive(Debug)]
struct Seen {
    method: String,
    path: String,
    body: Vec<u8>,
    h2: bool,
}

/// A stand-in for GitHub and Gmail over TLS, with a certificate from a test
/// authority of its own: what the egress must verify before it sends.
struct Service {
    port: u16,
    ca_pem: String,
    requests: Arc<AtomicUsize>,
    got: mpsc::UnboundedReceiver<Seen>,
}

async fn service() -> Service {
    let ca_key = KeyPair::generate().unwrap();
    let mut p = CertificateParams::default();
    p.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let ca = p.self_signed(&ca_key).unwrap();
    let issuer = Issuer::new(p, ca_key);
    let key = KeyPair::generate().unwrap();
    let leaf = CertificateParams::new(vec![
        "api.github.com".to_string(),
        "github.com".to_string(),
        "gmail.googleapis.com".to_string(),
    ])
    .unwrap()
    .signed_by(&key, &issuer)
    .unwrap();
    let mut cfg = rustls::ServerConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .unwrap()
    .with_no_client_auth()
    .with_single_cert(
        vec![leaf.der().clone()],
        PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(key.serialize_der())),
    )
    .unwrap();
    cfg.alpn_protocols = vec![b"h2".to_vec(), b"http/1.1".to_vec()];
    let acceptor = TlsAcceptor::from(Arc::new(cfg));
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    let (tx, got) = mpsc::unbounded_channel();
    let requests = Arc::new(AtomicUsize::new(0));
    let n = requests.clone();
    tokio::spawn(async move {
        loop {
            let (c, _) = l.accept().await.unwrap();
            let acceptor = acceptor.clone();
            let tx = tx.clone();
            let n = n.clone();
            tokio::spawn(async move {
                let Ok(tls) = acceptor.accept(c).await else {
                    return;
                };
                let h2 = tls.get_ref().1.alpn_protocol() == Some(b"h2");
                let svc = service_fn(move |req: Request<Incoming>| {
                    let tx = tx.clone();
                    let n = n.clone();
                    async move {
                        let method = req.method().to_string();
                        let path = req.uri().path().to_string();
                        let h2 = req.version() == Version::HTTP_2;
                        let body = req.into_body().collect().await.unwrap().to_bytes().to_vec();
                        n.fetch_add(1, Ordering::SeqCst);
                        let _ = tx.send(Seen {
                            method: method.clone(),
                            path,
                            body,
                            h2,
                        });
                        let (status, text) = if method == "GET" {
                            (200, "[]")
                        } else {
                            (201, "{\"ok\":true}")
                        };
                        Ok::<_, Infallible>(
                            Response::builder()
                                .status(status)
                                .header("content-type", "application/json")
                                .body(Full::new(Bytes::from(text)))
                                .unwrap(),
                        )
                    }
                });
                let io = TokioIo::new(tls);
                if h2 {
                    let _ = hyper::server::conn::http2::Builder::new(TokioExecutor::new())
                        .serve_connection(io, svc)
                        .await;
                } else {
                    let _ = hyper::server::conn::http1::Builder::new()
                        .serve_connection(io, svc)
                        .await;
                }
            });
        }
    });
    Service {
        port,
        ca_pem: ca.pem(),
        requests,
        got,
    }
}

fn roots(pem: &str) -> RootCertStore {
    let mut r = RootCertStore::empty();
    for c in CertificateDer::pem_slice_iter(pem.as_bytes()) {
        r.add(c.unwrap()).unwrap();
    }
    r
}

/// An egress with level 2, whose own TLS trusts `upstream_ca` (the fake
/// service's authority) as the system's roots.
async fn egress(upstream_ca: &str) -> Fake {
    let ca = Ca::new(&Rules::embedded().service_hosts(), 7).unwrap();
    fake_with(
        true,
        Duration::from_secs(10),
        Some(Level2::new(ca, roots(upstream_ca))),
    )
    .await
}

fn labib_ca(f: &Fake) -> String {
    f.egress.level2.as_ref().unwrap().ca.pem.clone()
}

/// A program's TLS to `host`, through the explicit proxy, trusting `trust`.
async fn open(
    f: &Fake,
    host: &str,
    port: u16,
    trust: &str,
    h2: bool,
) -> std::io::Result<TlsStream<TcpStream>> {
    let mut c = f
        .client(format!("CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n").as_bytes())
        .await;
    let mut b = [0u8; 39];
    c.read_exact(&mut b).await?;
    assert_eq!(&b, b"HTTP/1.1 200 Connection Established\r\n\r\n");
    let mut cfg = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .unwrap()
    .with_root_certificates(roots(trust))
    .with_no_client_auth();
    cfg.alpn_protocols = if h2 {
        vec![b"h2".to_vec()]
    } else {
        vec![b"http/1.1".to_vec()]
    };
    TlsConnector::from(Arc::new(cfg))
        .connect(ServerName::try_from(host.to_string()).unwrap(), c)
        .await
}

enum Client {
    H1(hyper::client::conn::http1::SendRequest<Full<Bytes>>),
    H2(hyper::client::conn::http2::SendRequest<Full<Bytes>>),
}

async fn client(tls: TlsStream<TcpStream>) -> Client {
    let io = TokioIo::new(tls);
    if io.inner().get_ref().1.alpn_protocol() == Some(b"h2") {
        let (s, c) = hyper::client::conn::http2::handshake(TokioExecutor::new(), io)
            .await
            .unwrap();
        tokio::spawn(c);
        Client::H2(s)
    } else {
        let (s, c) = hyper::client::conn::http1::handshake(io).await.unwrap();
        tokio::spawn(c);
        Client::H1(s)
    }
}

impl Client {
    async fn send(
        &mut self,
        method: &str,
        authority: &str,
        path: &str,
        body: &str,
    ) -> (StatusCode, Vec<(String, String)>, String) {
        let b = Request::builder()
            .method(method)
            .header("authorization", format!("token {CANARY}"));
        let req = match self {
            Client::H1(_) => b.uri(path).header("host", authority),
            Client::H2(_) => b.uri(format!("https://{authority}{path}")),
        }
        .body(Full::new(Bytes::from(body.to_string())))
        .unwrap();
        let r = match self {
            Client::H1(s) => s.send_request(req).await.unwrap(),
            Client::H2(s) => s.send_request(req).await.unwrap(),
        };
        let status = r.status();
        let headers = r
            .headers()
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
            .collect();
        let text = r.into_body().collect().await.unwrap().to_bytes();
        (status, headers, String::from_utf8_lossy(&text).into_owned())
    }
}

fn header<'a>(h: &'a [(String, String)], name: &str) -> Option<&'a str> {
    h.iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_str())
}

#[tokio::test]
async fn http1_reads_pass_writes_wait_and_undo_answers_403() {
    let mut up = service().await;
    let mut f = egress(&up.ca_pem).await;
    let a = format!("api.github.com:{}", up.port);
    let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), false)
        .await
        .unwrap();
    let mut c = client(tls).await;
    // a read: no card, the service answers
    let (s, _, text) = c.send("GET", &a, "/repos/acme/site/issues", "").await;
    assert_eq!((s.as_u16(), text.as_str()), (200, "[]"));
    let seen = up.got.recv().await.unwrap();
    assert_eq!(
        (seen.method.as_str(), seen.path.as_str(), seen.h2),
        ("GET", "/repos/acme/site/issues", false)
    );
    assert!(f.quiet().await, "a read raises no card");
    // a write: held; Undo
    let send = tokio::spawn(async move {
        let r = c
            .send(
                "POST",
                &a,
                "/repos/acme/site/issues",
                &format!("{{\"title\":\"{CANARY}\"}}"),
            )
            .await;
        (c, r)
    });
    let hold = f.next().await;
    assert_eq!(
        (
            hold["op"].as_str(),
            hold["rule"].as_str(),
            hold["level"].as_u64(),
            hold["kind"].as_str()
        ),
        (
            Some("hold"),
            Some("github.issue.create"),
            Some(2),
            Some("post")
        )
    );
    assert_eq!(
        (hold["action"]["to"].as_str(), hold["host"].as_str()),
        (Some("acme/site"), Some("api.github.com"))
    );
    assert!(!hold.to_string().contains(CANARY));
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert_eq!(
        up.requests.load(Ordering::SeqCst),
        1,
        "nothing of the write reached the service"
    );
    f.say(json!({ "op": "refuse", "id": hold["id"], "outcome": "undone" }))
        .await;
    let (_, (s, h, text)) = send.await.unwrap();
    assert_eq!(s.as_u16(), 403);
    assert_eq!(header(&h, "labib-outward"), Some("undone"));
    let body: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(body["error"]["code"], "labib_undo");
    assert_eq!(
        body["error"]["message"],
        "Not done: the person pressed Undo during the countdown, so GitHub · create issue (acme/site) did not run (post). Don't try it again unless they ask you to."
    );
    // tried again on a new connection: refused at once, no new card
    let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), false)
        .await
        .unwrap();
    let mut c = client(tls).await;
    let a = format!("api.github.com:{}", up.port);
    let (s, h, _) = c.send("POST", &a, "/repos/acme/site/issues", "{}").await;
    assert_eq!(
        (s.as_u16(), header(&h, "labib-outward")),
        (403, Some("undone"))
    );
    assert!(f.quiet().await);
    assert_eq!(up.requests.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn http2_a_write_waits_while_reads_on_the_same_connection_carry_on_then_goes_once() {
    let mut up = service().await;
    let mut f = egress(&up.ca_pem).await;
    let a = format!("gmail.googleapis.com:{}", up.port);
    let tls = open(&f, "gmail.googleapis.com", up.port, &labib_ca(&f), true)
        .await
        .unwrap();
    assert_eq!(tls.get_ref().1.alpn_protocol(), Some(&b"h2"[..]));
    let c = client(tls).await;
    let Client::H2(sender) = c else {
        panic!("not HTTP/2")
    };
    let mut writer = Client::H2(sender.clone());
    let mut reader = Client::H2(sender);
    let a2 = a.clone();
    let send = tokio::spawn(async move {
        writer
            .send(
                "POST",
                &a2,
                "/gmail/v1/users/me/messages/send",
                &format!("{{\"raw\":\"{CANARY}\"}}"),
            )
            .await
    });
    let hold = f.next().await;
    assert_eq!(
        (hold["rule"].as_str(), hold["action"]["app"].as_str()),
        (Some("gmail.send"), Some("Gmail"))
    );
    // the same connection, another stream: a read goes while the write waits
    let (s, _, text) = reader
        .send("GET", &a, "/gmail/v1/users/me/messages", "")
        .await;
    assert_eq!((s.as_u16(), text.as_str()), (200, "[]"));
    assert_eq!(up.got.recv().await.unwrap().method, "GET");
    f.say(json!({ "op": "go", "id": hold["id"] })).await;
    let (s, _, text) = send.await.unwrap();
    assert_eq!((s.as_u16(), text.as_str()), (201, "{\"ok\":true}"));
    let seen = up.got.recv().await.unwrap();
    assert_eq!(
        (seen.method.as_str(), seen.path.as_str(), seen.h2),
        ("POST", "/gmail/v1/users/me/messages/send", true)
    );
    assert_eq!(
        seen.body,
        format!("{{\"raw\":\"{CANARY}\"}}").into_bytes(),
        "the body arrives whole"
    );
    let result = f.next().await;
    assert_eq!(
        (
            result["op"].as_str(),
            result["id"].clone(),
            result["ok"].as_bool()
        ),
        (Some("result"), hold["id"].clone(), Some(true))
    );
    assert_eq!(up.requests.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn graphql_queries_pass_and_mutations_wait() {
    let mut up = service().await;
    let mut f = egress(&up.ca_pem).await;
    let a = format!("api.github.com:{}", up.port);
    let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), true)
        .await
        .unwrap();
    let mut c = client(tls).await;
    let (s, _, _) = c
        .send(
            "POST",
            &a,
            "/graphql",
            "{\"query\":\"query { viewer { login } }\"}",
        )
        .await;
    assert_eq!(s.as_u16(), 201);
    assert_eq!(
        up.got.recv().await.unwrap().body,
        b"{\"query\":\"query { viewer { login } }\"}"
    );
    assert!(f.quiet().await, "a query raises no card");
    let mutation = format!(
        "{{\"query\":\"mutation {{ addComment(input: {{body: \\\"{CANARY}\\\"}}) {{ id }} }}\",\"pad\":\"{}\"}}",
        "x".repeat(9000)
    );
    let a2 = a.clone();
    let m = mutation.clone();
    let send = tokio::spawn(async move { c.send("POST", &a2, "/graphql", &m).await });
    let hold = f.next().await;
    assert_eq!(hold["rule"], "github.graphql");
    f.say(json!({ "op": "go", "id": hold["id"] })).await;
    assert_eq!(send.await.unwrap().0.as_u16(), 201);
    // the peeked start and the rest arrive as one body, in order
    assert_eq!(up.got.recv().await.unwrap().body, mutation.into_bytes());
}

#[tokio::test]
async fn a_program_that_refuses_the_certificate_is_held_whole_from_then_on() {
    let mut up = service().await;
    let mut f = egress(&up.ca_pem).await;
    // a program with its own roots (the service's only): it refuses Labib's certificate
    let first = open(&f, "api.github.com", up.port, &up.ca_pem, false).await;
    assert!(first.is_err(), "the program refused");
    let m = f.next().await;
    assert_eq!(
        (m["op"].as_str(), m["gid"].as_str(), m["host"].as_str()),
        (Some("fallback"), Some("labib-n00"), Some("api.github.com"))
    );
    // its next try: the whole connection waits, as level 1, and after go reaches the real service
    let eport = f.port;
    let port = up.port;
    let ca = up.ca_pem.clone();
    let tries = async move {
        let mut c = TcpStream::connect(("127.0.0.1", eport)).await.unwrap();
        c.write_all(format!("CONNECT api.github.com:{port} HTTP/1.1\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut b = [0u8; 39];
        c.read_exact(&mut b).await.unwrap();
        let mut cfg = rustls::ClientConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_root_certificates(roots(&ca))
        .with_no_client_auth();
        cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
        let tls = TlsConnector::from(Arc::new(cfg))
            .connect(ServerName::try_from("api.github.com").unwrap(), c)
            .await
            .unwrap();
        let mut c = client(tls).await;
        c.send(
            "GET",
            &format!("api.github.com:{port}"),
            "/repos/acme/site",
            "",
        )
        .await
    };
    let hold = async {
        let hold = f.next().await;
        f.say(json!({ "op": "go", "id": hold["id"] })).await;
        hold
    };
    let ((s, _, text), hold) = tokio::join!(tries, hold);
    assert_eq!(
        (
            hold["rule"].as_str(),
            hold["level"].as_u64(),
            hold["action"]["app"].as_str()
        ),
        (Some("github.connection"), Some(1), Some("GitHub"))
    );
    assert_eq!((s.as_u16(), text.as_str()), (200, "[]"));
    assert_eq!(up.got.recv().await.unwrap().path, "/repos/acme/site");
}

#[tokio::test]
async fn one_connection_one_service_and_a_service_must_prove_its_name() {
    let up = service().await;
    let f = egress(&up.ca_pem).await;
    let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), false)
        .await
        .unwrap();
    let mut c = client(tls).await;
    let (s, _, _) = c
        .send(
            "POST",
            &format!("gmail.googleapis.com:{}", up.port),
            "/gmail/v1/users/me/messages/send",
            "{}",
        )
        .await;
    assert_eq!(s.as_u16(), 421);
    // an egress that doesn't trust the service's authority: 502, and nothing sent
    let other = service().await;
    let f = egress(&other.ca_pem).await;
    let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), false)
        .await
        .unwrap();
    let mut c = client(tls).await;
    let (s, _, text) = c
        .send(
            "GET",
            &format!("api.github.com:{}", up.port),
            "/repos/acme/site",
            "",
        )
        .await;
    assert_eq!(s.as_u16(), 502, "{text}");
    assert!(text.contains("didn't prove its name"), "{text}");
    assert_eq!(up.requests.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_program_that_hangs_up_while_it_waits_sends_nothing() {
    let up = service().await;
    let mut f = egress(&up.ca_pem).await;
    for h2 in [false, true] {
        let tls = open(&f, "api.github.com", up.port, &labib_ca(&f), h2)
            .await
            .unwrap();
        let mut c = client(tls).await;
        let a = format!("api.github.com:{}", up.port);
        let send = tokio::spawn(async move {
            c.send(
                "POST",
                &a,
                "/repos/acme/site/pulls",
                &format!("{{\"title\":\"{CANARY}\"}}"),
            )
            .await
        });
        let hold = f.next().await;
        assert_eq!(hold["rule"], "github.pull.create");
        send.abort();
        let _ = send.await;
        let m = f.next().await;
        assert_eq!(
            (m["op"].as_str(), m["id"].clone()),
            (Some("gone"), hold["id"].clone()),
            "h2: {h2}"
        );
        f.say(json!({ "op": "go", "id": hold["id"] })).await;
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(up.requests.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn git_pushes_wait_and_its_empty_probe_and_fetches_pass() {
    let mut up = service().await;
    let mut f = egress(&up.ca_pem).await;
    let a = format!("github.com:{}", up.port);
    let tls = open(&f, "github.com", up.port, &labib_ca(&f), false)
        .await
        .unwrap();
    let mut c = client(tls).await;
    let (s, _, _) = c
        .send("POST", &a, "/acme/site.git/git-upload-pack", "0000")
        .await;
    assert_eq!(s.as_u16(), 201);
    let (s, _, _) = c
        .send("POST", &a, "/acme/site.git/git-receive-pack", "0000")
        .await;
    assert_eq!(s.as_u16(), 201);
    assert!(
        f.quiet().await,
        "a fetch and the push's empty probe raise no card"
    );
    assert_eq!(
        up.got.recv().await.unwrap().path,
        "/acme/site.git/git-upload-pack"
    );
    assert_eq!(up.got.recv().await.unwrap().body, b"0000");
    let send = tokio::spawn(async move {
        c.send("POST", &a, "/acme/site.git/git-receive-pack", "00a4PACK...")
            .await
    });
    let hold = f.next().await;
    assert_eq!(
        (
            hold["rule"].as_str(),
            hold["action"]["verb"].as_str(),
            hold["action"]["to"].as_str()
        ),
        (Some("github.push"), Some("push"), Some("acme/site"))
    );
    f.say(json!({ "op": "refuse", "id": hold["id"], "outcome": "stopped" }))
        .await;
    let (s, h, _) = send.await.unwrap();
    assert_eq!(
        (s.as_u16(), header(&h, "labib-outward")),
        (403, Some("stopped"))
    );
    assert_eq!(up.requests.load(Ordering::SeqCst), 2);
}

/// curl, git and other OpenSSL programs finish the handshake and only then
/// check the certificate, and hang up: that's a refusal too. A program that
/// makes a request first, or keeps the connection, is not.
#[tokio::test]
async fn a_program_that_hangs_up_right_after_the_handshake_refused_it() {
    let up = service().await;
    let mut f = egress(&up.ca_pem).await;
    let ca = labib_ca(&f);
    let tls = open(&f, "api.github.com", up.port, &ca, false)
        .await
        .unwrap();
    drop(tls);
    let m = f.next().await;
    assert_eq!(
        (m["op"].as_str(), m["gid"].as_str(), m["host"].as_str()),
        (Some("fallback"), Some("labib-n00"), Some("api.github.com"))
    );
    // the same session, another service host: still level 2, and a request then a hang-up is no refusal
    let tls = open(&f, "github.com", up.port, &ca, false).await.unwrap();
    let mut c = client(tls).await;
    let (s, _, _) = c
        .send("GET", &format!("github.com:{}", up.port), "/acme/site", "")
        .await;
    assert_eq!(s.as_u16(), 200);
    drop(c);
    assert!(f.quiet().await, "no fallback after a request");
}
