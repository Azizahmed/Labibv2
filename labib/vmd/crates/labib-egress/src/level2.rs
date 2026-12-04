// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Level 2 (§3.2, phase 3): for the listed services only (`services` in
//! `net-rules.json`: GitHub with `git-receive-pack`, Gmail, Outlook, Slack,
//! Discord, Telegram, Stripe, X), the egress ends the agent's TLS with a
//! certificate from Labib's own authority (`ca.rs`), reads each request's
//! method and path (HTTP/1.1 or HTTP/2, whichever the program speaks), and
//! decides it by the rules:
//!
//! - a read passes at once, with no card;
//! - a write waits for the person's countdown in the core. Nothing of it
//!   leaves before `go`: its body is not read (TCP and HTTP/2 flow control
//!   hold the program back), and other requests on the same HTTP/2
//!   connection carry on meanwhile;
//! - Undo (or a stopped turn, or a core that isn't there) is a real HTTP
//!   answer: `403`, `Labib-Outward: undone`, and the same words the agent
//!   hears at the tool level (§9.8). The same session, host and rule are
//!   refused at once for a minute after.
//!
//! Upstream, the egress opens its own TLS, verified against the system's
//! roots (never Labib's), to addresses it resolved for that name, with no
//! downgrade: a service that can't prove its name gets a `502` and nothing.
//!
//! GitHub's GraphQL is the one rule that reads a body: at most its first
//! 4 KB, in memory, for the operation's keyword (§9.3); and a `git push`
//! larger than git's post buffer is preceded by a probe whose whole body is
//! a flush packet (`0000`), which sends nothing and passes.
//!
//! A program that won't take Labib's certificate (a pinned or compiled-in
//! root store) aborts the handshake one way or another (an alert, a close,
//! a reset: spike finding 5). Any abort counts: for that session and host
//! the egress falls back to level 1, holding the whole connection, and
//! tells the core (`fallback`). The program's next try is held whole.
//!
//! What is never written anywhere: a header, a body, a query string or a
//! path. The log has the hold's id, the group, the rule, the level, how it
//! ended and how long it took; a fallback names the service's id.

use crate::ca::Ca;
use crate::conn::{Decision, Egress};
use crate::log;
use crate::sys;
use bytes::Bytes;
use http::header::{CONNECTION, CONTENT_LENGTH, HOST, HeaderMap, HeaderName, UPGRADE};
use http::{Method, Request, Response, Version};
use http_body_util::combinators::UnsyncBoxBody;
use http_body_util::{BodyExt, Full};
use hyper::body::{Body, Frame, Incoming, SizeHint};
use hyper::service::service_fn;
use hyper_util::rt::{TokioExecutor, TokioIo, TokioTimer};
use labib_netrules::graphql;
use labib_netrules::rules::{Hold, Refusal, Request as RuleRequest, Verdict, net_host};
use labib_netrules::tls::{AfterCertificate, after_certificate};
use rustls::RootCertStore;
use rustls::pki_types::ServerName;
use rustls::pki_types::pem::PemObject;
use std::collections::HashMap;
use std::convert::Infallible;
use std::io;
use std::net::SocketAddr;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::path::Path;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::TcpStream;
use tokio_rustls::{TlsAcceptor, TlsConnector};

/// How long a fallback to level 1 lasts after its last use.
pub const FALLBACK_KEPT: Duration = Duration::from_secs(3600);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
/// A program that finishes the handshake, then hangs up within this long
/// without a single request, refused the certificate: curl, git and other
/// OpenSSL programs check it only after the handshake.
const REFUSED_AFTER_HANDSHAKE: Duration = Duration::from_secs(5);
const BODY_PEEK_TIMEOUT: Duration = Duration::from_secs(10);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// The most HTTP/1.1 upstream connections a session's connection keeps idle.
const IDLE_UPSTREAMS: usize = 4;

pub type OutBody = UnsyncBoxBody<Bytes, hyper::Error>;

/// What level 2 needs: the CA, and the egress's own TLS towards services.
pub struct Level2 {
    pub ca: Ca,
    /// towards a service, for a program that speaks HTTP/2 (both offered)
    client_h2: Arc<rustls::ClientConfig>,
    /// for a program that speaks HTTP/1.1 (that only)
    client_h1: Arc<rustls::ClientConfig>,
    /// (group, host) whose program refused Labib's certificate
    fallen: Mutex<HashMap<(String, String), Instant>>,
}

impl Level2 {
    /// `roots`: who a service must prove itself to (the system's roots).
    pub fn new(ca: Ca, roots: RootCertStore) -> Level2 {
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let roots = Arc::new(roots);
        let config = |alpn: Vec<Vec<u8>>| {
            let mut c = rustls::ClientConfig::builder_with_provider(provider.clone())
                .with_safe_default_protocol_versions()
                .expect("the default protocol versions")
                .with_root_certificates(roots.clone())
                .with_no_client_auth();
            c.alpn_protocols = alpn;
            Arc::new(c)
        };
        Level2 {
            ca,
            client_h2: config(vec![b"h2".to_vec(), b"http/1.1".to_vec()]),
            client_h1: config(vec![b"http/1.1".to_vec()]),
            fallen: Mutex::new(HashMap::new()),
        }
    }

    /// The system's roots (as OpenSSL finds them), and `extra` (a file of
    /// PEM certificates: the integration test's stand-in services).
    pub fn roots(extra: Option<&Path>) -> Result<RootCertStore, String> {
        let mut roots = RootCertStore::empty();
        let found = rustls_native_certs::load_native_certs();
        let (added, _) = roots.add_parsable_certificates(found.certs);
        if let Some(path) = extra {
            let certs: Vec<_> = rustls::pki_types::CertificateDer::pem_file_iter(path)
                .map_err(|e| format!("{}: {e}", path.display()))?
                .filter_map(Result::ok)
                .collect();
            if certs.is_empty() {
                return Err(format!("{}: no certificates", path.display()));
            }
            roots.add_parsable_certificates(certs);
        }
        if roots.is_empty() {
            return Err(format!(
                "no roots to verify services against ({added} system roots)"
            ));
        }
        Ok(roots)
    }

    pub fn fallen_back(&self, gid: &str, host: &str) -> bool {
        let Ok(mut m) = self.fallen.lock() else {
            return true;
        };
        m.retain(|_, at| at.elapsed() < FALLBACK_KEPT);
        match m.get_mut(&(gid.to_string(), host.to_string())) {
            Some(at) => {
                *at = Instant::now();
                true
            }
            None => false,
        }
    }

    fn fall_back(&self, gid: &str, host: &str) {
        if let Ok(mut m) = self.fallen.lock() {
            m.insert((gid.to_string(), host.to_string()), Instant::now());
        }
    }
}

impl Egress {
    /// Whether this connection is ended here with Labib's certificate.
    pub fn terminates(&self, gid: &str, host: &str) -> bool {
        let Some(l2) = &self.level2 else {
            return false;
        };
        labib_netrules::rules::is_session_gid(gid)
            && !self.rules.never_touched(host)
            && self.rules.is_service_host(host)
            && l2.ca.covers(host)
            && !l2.fallen_back(gid, host)
    }

    /// A program refused the certificate: level 1 for this session and
    /// host from now on, and the core is told.
    fn fell_back(&self, gid: &str, host: &str, how: AfterCertificate) {
        let Some(l2) = &self.level2 else { return };
        l2.fall_back(gid, host);
        let service = self
            .rules
            .services
            .iter()
            .find(|s| s.hosts.iter().any(|h| h == host))
            .map_or("-", |s| s.id.as_str());
        let how = match how {
            AfterCertificate::Alert(d) => format!("alert {d}"),
            AfterCertificate::Closed => "closed".into(),
            AfterCertificate::Reset => "reset".into(),
            AfterCertificate::Continues => "stalled".into(),
        };
        log::line(&format!(
            "fallback {gid} {service}: the program refused Labib's certificate ({how}); held whole from now on"
        ));
        self.core
            .tell(serde_json::json!({ "op": "fallback", "gid": gid, "host": host }));
    }
}

/// What a TLS handshake that failed looks like, as the spike sorted them.
fn how_it_ended(e: &io::Error) -> AfterCertificate {
    if let Some(rustls::Error::AlertReceived(a)) =
        e.get_ref().and_then(|i| i.downcast_ref::<rustls::Error>())
    {
        return AfterCertificate::Alert(u8::from(*a));
    }
    match e.kind() {
        io::ErrorKind::ConnectionReset | io::ErrorKind::ConnectionAborted => {
            after_certificate(Some(&[]), true)
        }
        io::ErrorKind::UnexpectedEof => after_certificate(None, false),
        _ => AfterCertificate::Alert(0),
    }
}

/// The bytes already read (the ClientHello), then the connection.
struct Prefixed {
    head: Vec<u8>,
    at: usize,
    inner: TcpStream,
}

impl AsyncRead for Prefixed {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let me = self.get_mut();
        if me.at < me.head.len() {
            let n = (me.head.len() - me.at).min(buf.remaining());
            buf.put_slice(&me.head[me.at..me.at + n]);
            me.at += n;
            if me.at == me.head.len() {
                me.head = Vec::new();
                me.at = 0;
            }
            return Poll::Ready(Ok(()));
        }
        Pin::new(&mut me.inner).poll_read(cx, buf)
    }
}

impl AsyncWrite for Prefixed {
    fn poll_write(self: Pin<&mut Self>, cx: &mut Context<'_>, b: &[u8]) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.get_mut().inner).poll_write(cx, b)
    }
    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.get_mut().inner).poll_flush(cx)
    }
    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.get_mut().inner).poll_shutdown(cx)
    }
}

/// A request's body as it goes upstream: what was read to decide it (the
/// GraphQL peek, git's probe), then the rest as the program sends it.
pub struct InBody {
    head: Vec<u8>,
    rest: Option<Incoming>,
    trailers: Option<HeaderMap>,
    ended: bool,
    broken: bool,
}

impl InBody {
    fn new(b: Incoming) -> InBody {
        let ended = b.is_end_stream();
        InBody {
            head: Vec::new(),
            rest: (!ended).then_some(b),
            trailers: None,
            ended,
            broken: false,
        }
    }

    /// Reads (in memory) until `n` bytes are in or the body ends.
    async fn peek(&mut self, n: usize) {
        while self.head.len() < n && !self.ended {
            let Some(r) = self.rest.as_mut() else {
                self.ended = true;
                break;
            };
            match tokio::time::timeout(BODY_PEEK_TIMEOUT, r.frame()).await {
                Ok(Some(Ok(f))) => match f.into_data() {
                    Ok(d) => self.head.extend_from_slice(&d),
                    Err(f) => {
                        self.trailers = f.into_trailers().ok();
                        self.rest = None;
                        self.ended = true;
                    }
                },
                Ok(None) => {
                    self.rest = None;
                    self.ended = true;
                }
                Ok(Some(Err(_))) => {
                    self.rest = None;
                    self.ended = true;
                    self.broken = true;
                }
                Err(_) => break,
            }
        }
        if self.rest.as_ref().is_some_and(Body::is_end_stream) {
            self.rest = None;
            self.ended = true;
        }
    }
}

impl Body for InBody {
    type Data = Bytes;
    type Error = hyper::Error;

    fn poll_frame(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, hyper::Error>>> {
        let me = self.get_mut();
        if !me.head.is_empty() {
            return Poll::Ready(Some(Ok(Frame::data(Bytes::from(std::mem::take(
                &mut me.head,
            ))))));
        }
        if let Some(t) = me.trailers.take() {
            return Poll::Ready(Some(Ok(Frame::trailers(t))));
        }
        match me.rest.as_mut() {
            Some(r) => Pin::new(r).poll_frame(cx),
            None => Poll::Ready(None),
        }
    }

    fn is_end_stream(&self) -> bool {
        self.head.is_empty()
            && self.trailers.is_none()
            && self.rest.as_ref().is_none_or(Body::is_end_stream)
    }

    fn size_hint(&self) -> SizeHint {
        let more = self
            .rest
            .as_ref()
            .map_or_else(|| SizeHint::with_exact(0), Body::size_hint);
        let n = self.head.len() as u64;
        let mut h = SizeHint::new();
        h.set_lower(more.lower() + n);
        if let Some(u) = more.upper() {
            h.set_upper(u + n);
        }
        h
    }
}

fn full(text: impl Into<Bytes>) -> OutBody {
    Full::new(text.into())
        .map_err(|never: Infallible| match never {})
        .boxed_unsync()
}

/// An answer from the egress itself (plain text, for the program).
fn own(status: u16, text: &str, close: bool) -> Response<OutBody> {
    let mut r = Response::builder()
        .status(status)
        .header("content-type", "text/plain; charset=utf-8")
        .header("cache-control", "no-store");
    if close {
        r = r.header(CONNECTION, "close");
    }
    r.body(full(text.to_string()))
        .unwrap_or_else(|_| Response::new(full("")))
}

/// Headers that belong to one hop, never carried across: the connection's
/// own, and any the `Connection` header names.
fn hop_by_hop(h: &HeaderMap) -> Vec<HeaderName> {
    let mut out: Vec<HeaderName> = [
        "connection",
        "keep-alive",
        "proxy-connection",
        "proxy-authorization",
        "proxy-authenticate",
        "transfer-encoding",
        "upgrade",
        "te",
        "trailer",
    ]
    .iter()
    .map(|n| HeaderName::from_static(n))
    .collect();
    for v in h.get_all(CONNECTION) {
        if let Ok(s) = v.to_str() {
            for name in s.split(',') {
                if let Ok(n) = HeaderName::from_bytes(name.trim().to_ascii_lowercase().as_bytes()) {
                    out.push(n);
                }
            }
        }
    }
    out
}

enum Sender {
    H1(hyper::client::conn::http1::SendRequest<InBody>),
    H2(hyper::client::conn::http2::SendRequest<InBody>),
}

#[derive(Default)]
struct Upstream {
    h2: tokio::sync::Mutex<Option<hyper::client::conn::http2::SendRequest<InBody>>>,
    idle: Mutex<Vec<hyper::client::conn::http1::SendRequest<InBody>>>,
}

/// One program's TLS connection to a listed service, ended here.
struct Session {
    e: Arc<Egress>,
    gid: String,
    /// the service's host (the TLS name), as rules compare it
    host: String,
    port: u16,
    /// the name to connect by, and where a redirected connection was going
    name: Option<String>,
    orig: Option<SocketAddr>,
    /// the program speaks HTTP/2
    h2: bool,
    up: Arc<Upstream>,
    /// a second handle on the program's socket, to see it hang up while a
    /// request of its waits (HTTP/1.1 doesn't read while it waits)
    peer: Option<OwnedFd>,
    /// requests the program has made on this connection
    requests: AtomicU64,
}

/// Where a connection ended here goes on to.
pub struct Dest {
    pub gid: String,
    /// the service's host (the TLS name)
    pub host: String,
    pub port: u16,
    /// the name to connect by, and where a redirected connection was going
    pub name: Option<String>,
    pub orig: Option<SocketAddr>,
}

/// Ends the program's TLS (`hello` is its ClientHello, already read) and
/// serves its requests until it hangs up.
pub async fn serve(e: Arc<Egress>, c: TcpStream, d: Dest, hello: Vec<u8>) {
    let Dest {
        gid,
        host,
        port,
        name,
        orig,
    } = d;
    let Some(l2) = &e.level2 else { return };
    let Some(cfg) = l2.ca.server_config(&host) else {
        sys::reset_on_close(&c);
        return;
    };
    // SAFETY: dup of a socket this function owns; the copy is closed with the session.
    let peer = match unsafe { libc::dup(c.as_raw_fd()) } {
        fd if fd >= 0 => Some(unsafe { OwnedFd::from_raw_fd(fd) }),
        _ => None,
    };
    let io = Prefixed {
        head: hello,
        at: 0,
        inner: c,
    };
    let tls = match tokio::time::timeout(HANDSHAKE_TIMEOUT, TlsAcceptor::from(cfg).accept(io)).await
    {
        Ok(Ok(t)) => t,
        Ok(Err(err)) => {
            e.fell_back(&gid, &host, how_it_ended(&err));
            return;
        }
        Err(_) => {
            e.fell_back(&gid, &host, AfterCertificate::Continues);
            return;
        }
    };
    let h2 = tls.get_ref().1.alpn_protocol() == Some(b"h2");
    let s = Arc::new(Session {
        e: e.clone(),
        gid,
        host,
        port,
        name,
        orig,
        h2,
        up: Arc::new(Upstream::default()),
        peer,
        requests: AtomicU64::new(0),
    });
    let started = Instant::now();
    let session = s.clone();
    let svc = service_fn(move |req: Request<Incoming>| {
        let s = s.clone();
        async move { Ok::<_, Infallible>(s.request(req).await) }
    });
    let io = TokioIo::new(tls);
    let ended = if h2 {
        hyper::server::conn::http2::Builder::new(TokioExecutor::new())
            .timer(TokioTimer::new())
            .max_concurrent_streams(128)
            .serve_connection(io, svc)
            .await
    } else {
        hyper::server::conn::http1::Builder::new()
            .timer(TokioTimer::new())
            .header_read_timeout(Duration::from_secs(300))
            .serve_connection(io, svc)
            .await
    };
    if session.requests.load(Ordering::Relaxed) == 0 && started.elapsed() < REFUSED_AFTER_HANDSHAKE
    {
        let how = match &ended {
            Ok(()) => AfterCertificate::Closed,
            Err(err) => io_cause(err).map_or(AfterCertificate::Closed, how_it_ended),
        };
        e.fell_back(&session.gid, &session.host, how);
    }
}

/// The I/O error under an HTTP one, if it has one (a TLS alert sits there).
fn io_cause<'a>(err: &'a (dyn std::error::Error + 'static)) -> Option<&'a io::Error> {
    let mut at: Option<&(dyn std::error::Error + 'static)> = Some(err);
    while let Some(e) = at {
        if let Some(i) = e.downcast_ref::<io::Error>() {
            return Some(i);
        }
        at = e.source();
    }
    None
}

/// `git push`'s probe before a large pack: `POST …/git-receive-pack` whose
/// whole body is the four bytes `0000` (a flush packet), which sends nothing.
fn git_probe(path: &str, headers: &HeaderMap) -> bool {
    let bare = path.split(['?', '#']).next().unwrap_or("");
    bare.ends_with("/git-receive-pack")
        && headers
            .get(CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.trim() == "4")
}

impl Session {
    async fn request(self: Arc<Self>, req: Request<Incoming>) -> Response<OutBody> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        let (parts, body) = req.into_parts();
        let close = !self.h2;
        let authority = parts
            .uri
            .authority()
            .map(|a| a.as_str().to_string())
            .or_else(|| {
                parts
                    .headers
                    .get(HOST)
                    .and_then(|v| v.to_str().ok())
                    .map(str::to_string)
            });
        // one connection, one service: a request for another host on it is not carried (no fronting)
        let Some(authority) = authority.filter(|a| net_host(a) == self.host) else {
            return own(
                421,
                &format!(
                    "Labib's network gate carries this connection to {} only; open a new connection for another host.",
                    self.host
                ),
                close,
            );
        };
        if parts.method == Method::CONNECT || parts.headers.contains_key(UPGRADE) {
            return own(
                501,
                "Labib's network gate doesn't carry tunnels or WebSockets to this service, so this was not sent.",
                close,
            );
        }
        let path = parts
            .uri
            .path_and_query()
            .map_or_else(|| "/".to_string(), |p| p.as_str().to_string());
        let method = parts.method.as_str().to_string();
        let e = &self.e;
        let mut q = RuleRequest {
            host: &self.host,
            port: Some(self.port),
            method: Some(&method),
            path: Some(&path),
            gid: Some(&self.gid),
            graphql: None,
            whole: false,
        };
        let mut verdict = e.rules.matches(&q, &[]);
        let mut body = InBody::new(body);
        if let Verdict::Hold(h) = &verdict {
            if e.rules.reads_graphql(&h.rule) {
                body.peek(graphql::PEEK).await;
                q.graphql = Some(graphql::operation(&body.head));
                verdict = e.rules.matches(&q, &[]);
            } else if git_probe(&path, &parts.headers) {
                body.peek(4).await;
                if body.ended && body.head == b"0000" {
                    verdict = Verdict::Pass;
                }
            }
            if body.broken {
                return own(
                    400,
                    "The request's body ended badly, so Labib's network gate didn't send it.",
                    close,
                );
            }
        }
        match verdict {
            Verdict::Never | Verdict::Pass => {
                e.stats.requests.fetch_add(1, Ordering::Relaxed);
                self.forward(parts, body, &authority)
                    .await
                    .unwrap_or_else(|why| own(502, &why, close))
            }
            Verdict::Hold(h) => self.held(parts, body, &authority, h).await,
        }
    }

    async fn held(
        &self,
        parts: http::request::Parts,
        body: InBody,
        authority: &str,
        h: Hold,
    ) -> Response<OutBody> {
        let started = Instant::now();
        let e = &self.e;
        let peer = self.peer.as_ref().map(AsRawFd::as_raw_fd);
        let gone = async move {
            loop {
                tokio::time::sleep(Duration::from_millis(250)).await;
                if peer.is_some_and(sys::peer_gone) {
                    return;
                }
            }
        };
        let (id, decision) = e
            .ask(&self.gid, Some(&self.host), &self.host, &h, gone)
            .await;
        let (resp, outcome) = match decision {
            Decision::Go => match self.forward(parts, body, authority).await {
                Ok(r) => {
                    e.report(&Some(id.clone()), r.status().as_u16() < 400);
                    (r, "went".to_string())
                }
                Err(why) => {
                    e.report(&Some(id.clone()), false);
                    (
                        own(502, &why, !self.h2),
                        "went, the service unreachable".into(),
                    )
                }
            },
            Decision::Refused(r, again) => (
                self.refusal(&h, r),
                if again {
                    format!("{} again", r.as_str())
                } else {
                    r.as_str().to_string()
                },
            ),
            Decision::Gone => (own(499, "", true), "given up by the program".into()),
        };
        log::line(&format!(
            "hold {id} {} {} level={} {outcome} {}ms",
            self.gid,
            h.rule,
            h.level,
            started.elapsed().as_millis()
        ));
        resp
    }

    /// The answer in place of a held request that didn't go (§4.2, §9.8).
    fn refusal(&self, h: &Hold, r: Refusal) -> Response<OutBody> {
        let rules = &self.e.rules;
        let a = rules.answer(&h.kind, r, &[rules.label(&h.action)]);
        let mut b = Response::builder().status(a.status);
        for (k, v) in &a.headers {
            b = b.header(k.as_str(), v.as_str());
        }
        if !self.h2 {
            // the held request's body was never read: this connection carries nothing more
            b = b.header(CONNECTION, "close");
        }
        b.body(full(a.body))
            .unwrap_or_else(|_| own(403, "Not done.", true))
    }

    async fn sender(&self) -> Result<Sender, String> {
        let mut h2 = self.up.h2.lock().await;
        if let Some(s) = h2.as_ref() {
            if !s.is_closed() {
                return Ok(Sender::H2(s.clone()));
            }
        }
        *h2 = None;
        loop {
            let s = self.up.idle.lock().ok().and_then(|mut v| v.pop());
            match s {
                Some(s) if s.is_ready() => return Ok(Sender::H1(s)),
                Some(_) => continue,
                None => break,
            }
        }
        let unreachable = || {
            format!(
                "Labib's network gate couldn't reach {}, so nothing was sent.",
                self.host
            )
        };
        let l2 = self.e.level2.as_ref().ok_or_else(unreachable)?;
        let tcp = self
            .e
            .connect_by(self.name.as_deref(), self.orig, self.port)
            .await
            .map_err(|_| unreachable())?;
        let _ = tcp.set_nodelay(true);
        let cfg = if self.h2 {
            l2.client_h2.clone()
        } else {
            l2.client_h1.clone()
        };
        let name = ServerName::try_from(self.host.clone()).map_err(|_| unreachable())?;
        let tls = match tokio::time::timeout(
            CONNECT_TIMEOUT,
            TlsConnector::from(cfg).connect(name, tcp),
        )
        .await
        {
            Ok(Ok(t)) => t,
            _ => {
                return Err(format!(
                    "Labib's network gate couldn't reach {} over a verified connection (it didn't prove its name), so nothing was sent.",
                    self.host
                ));
            }
        };
        let speaks_h2 = tls.get_ref().1.alpn_protocol() == Some(b"h2");
        let io = TokioIo::new(tls);
        if speaks_h2 {
            let (s, c) = hyper::client::conn::http2::Builder::new(TokioExecutor::new())
                .timer(TokioTimer::new())
                .handshake(io)
                .await
                .map_err(|_| unreachable())?;
            tokio::spawn(c);
            *h2 = Some(s.clone());
            Ok(Sender::H2(s))
        } else {
            let (s, c) = hyper::client::conn::http1::handshake(io)
                .await
                .map_err(|_| unreachable())?;
            tokio::spawn(c);
            Ok(Sender::H1(s))
        }
    }

    /// Sends a request upstream and gives back the service's answer.
    async fn forward(
        &self,
        parts: http::request::Parts,
        body: InBody,
        authority: &str,
    ) -> Result<Response<OutBody>, String> {
        let sender = self.sender().await?;
        let up_h2 = matches!(sender, Sender::H2(_));
        let path = parts.uri.path_and_query().map_or("/", |p| p.as_str());
        let uri = if up_h2 {
            format!("https://{authority}{path}")
        } else {
            path.to_string()
        };
        let drop_headers = hop_by_hop(&parts.headers);
        let mut b = Request::builder()
            .method(parts.method.clone())
            .uri(uri)
            .version(if up_h2 {
                Version::HTTP_2
            } else {
                Version::HTTP_11
            });
        for (k, v) in &parts.headers {
            if drop_headers.contains(k) || (up_h2 && k == HOST) {
                continue;
            }
            b = b.header(k, v);
        }
        if !up_h2 && !parts.headers.contains_key(HOST) {
            b = b.header(HOST, authority);
        }
        let req = b
            .body(body)
            .map_err(|_| "Labib's network gate couldn't carry this request.".to_string())?;
        let failed = || {
            format!(
                "{} didn't answer, or the connection to it broke.",
                self.host
            )
        };
        let resp = match sender {
            Sender::H2(mut s) => s.send_request(req).await.map_err(|_| failed())?,
            Sender::H1(mut s) => {
                let r = s.send_request(req).await.map_err(|_| failed())?;
                let idle = self.up.clone();
                tokio::spawn(async move {
                    if s.ready().await.is_ok() {
                        if let Ok(mut v) = idle.idle.lock() {
                            if v.len() < IDLE_UPSTREAMS {
                                v.push(s);
                            }
                        }
                    }
                });
                r
            }
        };
        let (mut rp, rb) = resp.into_parts();
        for n in hop_by_hop(&rp.headers) {
            rp.headers.remove(&n);
        }
        rp.version = if self.h2 {
            Version::HTTP_2
        } else {
            Version::HTTP_11
        };
        Ok(Response::from_parts(rp, rb.boxed_unsync()))
    }
}
