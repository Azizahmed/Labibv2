// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! One agent session's connection, from its arrival to its end (§2.1, §3.1,
//! §4.2).
//!
//! It arrives on the session's own port (`3200 + n` for `labib-nNN`), either
//! redirected by iptables (`SO_ORIGINAL_DST` says where it was going) or made
//! to the port directly (the explicit proxy: `CONNECT host:port`, or a plain
//! request with an absolute address). The egress reads what names the
//! destination without decrypting anything: the TLS ClientHello's server
//! name, a plain HTTP request's `Host` (and its method and path), the
//! `CONNECT` line, or, for a connection that names nothing, the name the
//! session's own DNS lookup gave that address. The rules then say:
//!
//! - **never** (Labib's own services, the model providers, registries) and
//!   **pass**: connect and splice, at once;
//! - **hold**: ask the core, which counts down with the person's Undo. Nothing
//!   is connected upstream until it says go. Undo is a `403` with
//!   `Labib-Outward: undone` where the program speaks plain HTTP (or through
//!   the proxy), a `554` on SMTP, and a TCP reset on TLS. The same session,
//!   host and rule are refused at once for a minute after (`REFUSAL_KEPT`).
//!
//! Wherever the egress connects by a name, it connects to addresses resolved
//! for that name (the program's own dialled address only when it is one of
//! them), never to whatever the program dialled.
//!
//! Level 2 (`level2.rs`, phase 3): TLS to a listed service's host is ended
//! here with Labib's certificate and decided request by request; a `CONNECT`
//! to one is opened first, and what comes through it is decided the same
//! way. A program that refused the certificate has that host held whole,
//! as level 1, for its session (`Request::whole`).

use crate::core::{Answer, Core, HoldMsg};
use crate::level2::{self, Level2};
use crate::log;
use crate::resolver::{Names, Resolver};
use crate::sys;
use labib_netrules::host::{host_address, host_port, plain_host};
use labib_netrules::http::{self, Body, Chunked, Head};
use labib_netrules::rules::{Hold, Refusal, Request, Rules, Verdict, net_host, session_gid};
use labib_netrules::{Parse, dns, tls};
use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::net::{IpAddr, Ipv6Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// After an Undo (or a stop), the same session, host and rule are refused at
/// once for this long, without a new card (§4.2).
pub const REFUSAL_KEPT: Duration = Duration::from_secs(60);
/// What a held program may send while it waits (its request body, read into
/// memory, never written anywhere); past this it is simply not read.
const HOLD_BUFFER: usize = 256 * 1024;
/// How long a program that has started a ClientHello or a request head may
/// take to finish it.
const HEAD_TIMEOUT: Duration = Duration::from_secs(10);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// Each direction's copy buffer. Under gVisor every read and write is a trap
/// into the sandbox's kernel: 32 KB held downloads to 84% of the person's
/// direct speed on one CPU (host1 measured 53%), 256 KB to 94 to 107%, and
/// 1 MB did no better. A slow connection touches only the pages it fills.
const SPLICE_BUFFER: usize = 256 * 1024;
/// The canary the start's self-test dials (TEST-NET-1, the discard port):
/// only the egress answers it, so an answer proves the redirect.
pub const CANARY_V4: SocketAddr = SocketAddr::new(IpAddr::V4(dns::CANARY_ADDRESS), 9);
pub const CANARY_V6: SocketAddr = SocketAddr::new(
    IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1)),
    9,
);

#[derive(Default)]
pub struct Stats {
    pub open: AtomicUsize,
    pub holding: AtomicUsize,
    pub passed: AtomicU64,
    pub never: AtomicU64,
    /// level 2's requests that passed (reads)
    pub requests: AtomicU64,
}

pub struct Settings {
    pub first_port: u16,
    pub sessions: u16,
    /// the egress's other ports on loopback (its resolver, its health): never
    /// a destination
    pub own_ports: Vec<u16>,
    pub answer_timeout: Duration,
    pub first_bytes: Duration,
}

pub struct Egress {
    pub rules: Rules,
    pub core: Arc<Core>,
    pub names: Arc<Names>,
    pub resolver: Arc<Resolver>,
    pub settings: Settings,
    pub stats: Stats,
    /// Labib's certificate and the egress's own TLS, when level 2 is on
    pub level2: Option<Level2>,
    refused: Mutex<HashMap<RefusalKey, (Instant, Refusal)>>,
}

/// A session's group, the host and the rule a refusal is kept for.
type RefusalKey = (String, String, String);

/// What the program speaks, as far as the egress needs to know.
enum Proto {
    Tls,
    /// plain HTTP; `explicit`: through the proxy (absolute-form)
    Http {
        head: Head,
        explicit: bool,
    },
    /// the proxy's `CONNECT`, not answered yet
    Connect,
    /// a server that speaks first (SMTP), or nothing the egress reads
    Raw {
        server_first: bool,
    },
}

struct Conn {
    gid: String,
    /// where a redirected connection was going
    orig: Option<SocketAddr>,
    /// the name to connect by (server name, `Host`, `CONNECT`), if any
    name: Option<String>,
    port: u16,
    /// the host the rules read: the name, else the name DNS gave the
    /// address, else the address
    host: String,
    proto: Proto,
    /// what the program sent that hasn't gone upstream yet
    buf: Vec<u8>,
}

pub enum Decision {
    Go,
    /// refused; true when at once, by an earlier Undo kept for a minute
    Refused(Refusal, bool),
    Gone,
}

fn ip_label(ip: IpAddr) -> String {
    ip.to_string()
}

/// A host the core accepts in a hold (`readHold`: `^[a-z0-9.-]+$`).
fn hold_host(h: &str) -> Option<&str> {
    (h.len() <= 253
        && !h.is_empty()
        && h.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-'))
    .then_some(h)
}

/// A name to connect by: a plain host that is not an address literal.
fn dns_name(h: &str) -> Option<String> {
    plain_host(h).filter(|p| host_address(p).is_none())
}

impl Egress {
    pub fn new(
        rules: Rules,
        core: Arc<Core>,
        resolver: Arc<Resolver>,
        settings: Settings,
        level2: Option<Level2>,
    ) -> Arc<Egress> {
        Arc::new(Egress {
            rules,
            core,
            names: resolver.names.clone(),
            resolver,
            settings,
            stats: Stats::default(),
            level2,
            refused: Mutex::new(HashMap::new()),
        })
    }

    pub fn gid_of(&self, port: u16) -> String {
        session_gid(u32::from(port - self.settings.first_port))
    }

    pub async fn handle(self: Arc<Self>, mut c: TcpStream, port: u16) {
        let _ = c.set_nodelay(true);
        let gid = self.gid_of(port);
        let Ok(local) = c.local_addr() else { return };
        let orig = sys::original_dst(&c, local).ok().filter(|o| *o != local);
        match orig {
            None => self.explicit(c, gid).await,
            Some(o) if o == CANARY_V4 || o == CANARY_V6 => {
                let _ = c
                    .write_all(format!("labib-egress canary {gid}\n").as_bytes())
                    .await;
                let _ = c.shutdown().await;
            }
            Some(o) if o.port() == 53 => self.resolver.serve_tcp(c).await,
            Some(o) => self.transparent(c, gid, o).await,
        }
    }

    async fn transparent(self: &Arc<Self>, mut c: TcpStream, gid: String, orig: SocketAddr) {
        let known = self.names.name_of(orig.ip());
        let by_address = known.clone().unwrap_or_else(|| ip_label(orig.ip()));
        // a destination held by its port alone (SMTP): its server speaks first, so nothing is read
        let first = Request {
            host: &by_address,
            port: Some(orig.port()),
            gid: Some(&gid),
            ..Default::default()
        };
        if let Verdict::Hold(h) = self.rules.matches(&first, &[]) {
            if self.rules.port_only(&h.rule) {
                let conn = Conn {
                    gid,
                    orig: Some(orig),
                    name: None,
                    port: orig.port(),
                    host: by_address,
                    proto: Proto::Raw { server_first: true },
                    buf: Vec::new(),
                };
                return self.held(c, conn, h).await;
            }
        }
        let mut buf = Vec::new();
        let (name, proto) = match read_first(&mut c, &mut buf, self.settings.first_bytes).await {
            First::Closed => return,
            First::Tls(sni) => (sni.as_deref().and_then(dns_name), Proto::Tls),
            First::Http(head) => {
                let name = head
                    .host()
                    .and_then(|h| host_port(h).map(|(h, _)| h).or_else(|| plain_host(h)))
                    .as_deref()
                    .and_then(dns_name);
                (
                    name,
                    Proto::Http {
                        head,
                        explicit: false,
                    },
                )
            }
            First::BadHttp(why) => {
                let _ = c.write_all(plain_answer(400, &format!("Labib's network gate couldn't read this request ({why}), so it was not sent.")).as_slice()).await;
                return;
            }
            First::Other => (
                None,
                Proto::Raw {
                    server_first: false,
                },
            ),
            First::Silent => (None, Proto::Raw { server_first: true }),
        };
        let host = name.clone().unwrap_or(by_address);
        let conn = Conn {
            gid,
            orig: Some(orig),
            name,
            port: orig.port(),
            host,
            proto,
            buf,
        };
        self.decide(c, conn).await;
    }

    async fn explicit(self: &Arc<Self>, mut c: TcpStream, gid: String) {
        let mut buf = Vec::new();
        let head = loop {
            match http::request_head(&buf) {
                Parse::Done(h) => break h,
                Parse::NeedMore => {}
                Parse::Not | Parse::Bad(_) => {
                    let _ = c.write_all(&plain_answer(400, "This is Labib's network gate for agent sessions: it takes CONNECT and plain HTTP requests with a full address.")).await;
                    return;
                }
            }
            let mut chunk = [0u8; 8192];
            match tokio::time::timeout(HEAD_TIMEOUT, c.read(&mut chunk)).await {
                Ok(Ok(n)) if n > 0 => buf.extend_from_slice(&chunk[..n]),
                _ => return,
            }
        };
        let (host, port, proto) = if head.is_connect() {
            let Some((h, p)) = host_port(&head.target) else {
                return;
            };
            buf.drain(..head.len);
            (h, p, Proto::Connect)
        } else if head.target.starts_with("http://") {
            let Some(target) = head.host() else { return };
            let Some((h, p)) = host_port(target).or_else(|| plain_host(target).map(|h| (h, 80)))
            else {
                let _ = c
                    .write_all(&plain_answer(400, "That address is not one plain host."))
                    .await;
                return;
            };
            (
                h,
                p,
                Proto::Http {
                    head,
                    explicit: true,
                },
            )
        } else {
            let _ = c.write_all(&plain_answer(400, "This is Labib's network gate for agent sessions: it takes CONNECT and plain HTTP requests with a full address.")).await;
            return;
        };
        let conn = Conn {
            gid,
            orig: None,
            name: Some(host.clone()),
            port,
            host: net_host(&host),
            proto,
            buf,
        };
        self.decide(c, conn).await;
    }

    async fn decide(self: &Arc<Self>, c: TcpStream, conn: Conn) {
        if self.terminates(&conn.gid, &conn.host) {
            match conn.proto {
                Proto::Tls => {
                    let Conn {
                        gid,
                        orig,
                        name,
                        port,
                        host,
                        buf,
                        ..
                    } = conn;
                    let d = level2::Dest {
                        gid,
                        host,
                        port,
                        name,
                        orig,
                    };
                    return level2::serve(self.clone(), c, d, buf).await;
                }
                Proto::Connect => return Box::pin(self.tunnel(c, conn)).await,
                _ => {}
            }
        }
        let (method, path) = match &conn.proto {
            Proto::Http { head, .. } => (Some(head.method.as_str()), Some(head.path())),
            _ => (None, None),
        };
        // a program that refused Labib's certificate for this service: the whole connection waits (§3.2)
        let whole = matches!(conn.proto, Proto::Tls | Proto::Connect)
            && self
                .level2
                .as_ref()
                .is_some_and(|l| l.fallen_back(&conn.gid, &conn.host));
        let req = Request {
            host: &conn.host,
            port: Some(conn.port),
            method,
            path,
            gid: Some(&conn.gid),
            whole,
            ..Default::default()
        };
        match self.rules.matches(&req, &[]) {
            Verdict::Never => {
                self.stats.never.fetch_add(1, Ordering::Relaxed);
                self.forward(c, conn, None).await;
            }
            Verdict::Pass => {
                self.stats.passed.fetch_add(1, Ordering::Relaxed);
                self.forward(c, conn, None).await;
            }
            Verdict::Hold(h) => self.held(c, conn, h).await,
        }
    }

    /// A `CONNECT` to a listed service: the tunnel is opened at once, and
    /// what comes through it is decided as if it had been redirected: TLS
    /// for that host is ended here (level 2), plain HTTP is read, anything
    /// else is carried by the destination's rules. TLS naming another host
    /// than the tunnel's is refused: the service would be asked for a name
    /// the rules never saw.
    async fn tunnel(self: &Arc<Self>, mut c: TcpStream, mut conn: Conn) {
        if c.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            .await
            .is_err()
        {
            return;
        }
        let mut buf = std::mem::take(&mut conn.buf);
        conn.proto = match read_first(&mut c, &mut buf, self.settings.first_bytes).await {
            First::Closed => return,
            First::Tls(sni) => {
                if sni
                    .as_deref()
                    .is_some_and(|n| dns_name(n).as_deref() != Some(conn.host.as_str()))
                {
                    log::line(&format!(
                        "refused {}: a TLS name other than the tunnel's",
                        conn.gid
                    ));
                    sys::reset_on_close(&c);
                    return;
                }
                Proto::Tls
            }
            First::Http(head) => Proto::Http {
                head,
                explicit: false,
            },
            First::BadHttp(why) => {
                let _ = c.write_all(plain_answer(400, &format!("Labib's network gate couldn't read this request ({why}), so it was not sent.")).as_slice()).await;
                return;
            }
            First::Other => Proto::Raw {
                server_first: false,
            },
            First::Silent => Proto::Raw { server_first: true },
        };
        conn.buf = buf;
        self.decide(c, conn).await;
    }

    async fn held(&self, mut c: TcpStream, mut conn: Conn, h: Hold) {
        let started = Instant::now();
        let gid = conn.gid.clone();
        let (id, decision) = self.wait(&mut c, &mut conn, &h).await;
        let outcome = match decision {
            Decision::Go => {
                self.forward(c, conn, Some(id.clone())).await;
                "went".to_string()
            }
            Decision::Refused(r, again) => {
                self.refuse(c, &conn, &h, r).await;
                if again {
                    format!("{} again", r.as_str())
                } else {
                    r.as_str().to_string()
                }
            }
            Decision::Gone => "given up by the program".into(),
        };
        log::line(&format!(
            "hold {id} {gid} {} level={} {outcome} {}ms",
            h.rule,
            h.level,
            started.elapsed().as_millis()
        ));
    }

    /// Waits for the core's answer while watching the program hang up; the
    /// hold's id (`-` when the core was never asked).
    async fn wait(&self, c: &mut TcpStream, conn: &mut Conn, h: &Hold) -> (String, Decision) {
        let host = conn.name.as_deref().map(net_host);
        self.ask(
            &conn.gid,
            host.as_deref(),
            &conn.host,
            h,
            watch_gone(c, &mut conn.buf),
        )
        .await
    }

    /// Asks the core about a held connection or request and waits for its
    /// answer, for `gone` (the program hung up), or for the answer timeout.
    /// `name`: the host the core is told, for its tickets; `host`: the one a
    /// refusal is kept for. If the caller stops waiting (an HTTP/2 stream
    /// reset, a connection ended), the core is told the program is gone.
    pub(crate) async fn ask(
        &self,
        gid: &str,
        name: Option<&str>,
        host: &str,
        h: &Hold,
        gone: impl Future<Output = ()>,
    ) -> (String, Decision) {
        let key = (gid.to_string(), host.to_string(), h.rule.clone());
        if let Ok(mut r) = self.refused.lock() {
            r.retain(|_, (at, _)| at.elapsed() < REFUSAL_KEPT);
            if let Some((_, o)) = r.get(&key) {
                return ("-".into(), Decision::Refused(*o, true));
            }
        }
        let id = self.core.new_id();
        // the host goes to the core for its tickets (a command that already waited), never to a log
        let msg = HoldMsg {
            op: "hold",
            id: &id,
            gid,
            kind: &h.kind,
            action: &h.action,
            rule: &h.rule,
            level: h.level,
            host: name.and_then(hold_host),
        };
        let Ok(rx) = self.core.hold(&msg) else {
            return ("-".into(), Decision::Refused(Refusal::Unanswered, false));
        };
        let mut waiting = Waiting::new(self, &id);
        let d = tokio::select! {
            a = rx => match a {
                Ok(Answer::Go) => Decision::Go,
                Ok(Answer::Refuse(r)) => Decision::Refused(r, false),
                Err(_) => Decision::Refused(Refusal::Unanswered, false),
            },
            () = gone => {
                waiting.gone();
                Decision::Gone
            }
            () = tokio::time::sleep(self.settings.answer_timeout) => {
                waiting.gone();
                Decision::Refused(Refusal::Unanswered, false)
            }
        };
        waiting.answered();
        drop(waiting);
        if let Decision::Refused(r @ (Refusal::Undone | Refusal::Stopped), _) = d {
            if let Ok(mut m) = self.refused.lock() {
                m.insert(key, (Instant::now(), r));
            }
        }
        (id, d)
    }

    async fn refuse(&self, mut c: TcpStream, conn: &Conn, h: &Hold, r: Refusal) {
        let labels = vec![self.rules.label(&h.action)];
        match &conn.proto {
            Proto::Http { .. } | Proto::Connect => {
                let _ = c
                    .write_all(&self.rules.answer(&h.kind, r, &labels).http())
                    .await;
                let _ = c.shutdown().await;
            }
            Proto::Raw { server_first: true } if conn.port != 465 => {
                // SMTP's own refusal, which mail libraries show as it is
                let text = self.rules.refusal_message(&h.kind, r, &labels);
                let _ = c
                    .write_all(format!("554 5.7.1 {text}\r\n").as_bytes())
                    .await;
                let _ = c.shutdown().await;
            }
            _ => sys::reset_on_close(&c),
        }
    }

    pub(crate) fn report(&self, id: &Option<String>, ok: bool) {
        if let Some(id) = id {
            self.core
                .tell(serde_json::json!({ "op": "result", "id": id, "ok": ok }));
        }
    }

    /// Connects where the connection was going (by its name's resolved
    /// addresses) and carries it. `report`: a held one's id, whose result
    /// the core is told.
    async fn forward(&self, mut c: TcpStream, conn: Conn, report: Option<String>) {
        let mut up = match self.connect(&conn).await {
            Ok(u) => u,
            Err(_) => {
                self.report(&report, false);
                match conn.proto {
                    Proto::Http { .. } | Proto::Connect => {
                        let _ = c
                            .write_all(&plain_answer(
                                502,
                                "Labib's network gate couldn't reach that address.",
                            ))
                            .await;
                    }
                    _ => sys::reset_on_close(&c),
                }
                return;
            }
        };
        let _ = up.set_nodelay(true);
        match conn.proto {
            Proto::Connect => {
                if c.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                    .await
                    .is_err()
                {
                    return;
                }
                self.report(&report, true);
                if up.write_all(&conn.buf).await.is_ok() {
                    splice(c, up).await;
                }
            }
            Proto::Http { head, explicit } => {
                let one = explicit || (self.rules.is_service_host(&conn.host) && !head.upgrade());
                if one {
                    let leftover = conn.buf[head.len.min(conn.buf.len())..].to_vec();
                    let ok = one_request(c, up, &head, leftover).await;
                    self.report(&report, ok);
                } else {
                    self.report(&report, true);
                    if up.write_all(&conn.buf).await.is_ok() {
                        splice(c, up).await;
                    }
                }
            }
            Proto::Tls | Proto::Raw { .. } => {
                self.report(&report, true);
                if up.write_all(&conn.buf).await.is_ok() {
                    splice(c, up).await;
                }
            }
        }
    }

    async fn connect(&self, conn: &Conn) -> io::Result<TcpStream> {
        self.connect_by(conn.name.as_deref(), conn.orig, conn.port)
            .await
    }

    /// Connects by `name`'s resolved addresses (the dialled `orig` first when
    /// it is one of them), or to `orig` when there is no name.
    pub(crate) async fn connect_by(
        &self,
        name: Option<&str>,
        orig: Option<SocketAddr>,
        port: u16,
    ) -> io::Result<TcpStream> {
        let targets: Vec<SocketAddr> = match name {
            Some(n) if host_address(n).is_some() => {
                vec![SocketAddr::new(host_address(n).unwrap(), port)]
            }
            Some(n) => {
                let addrs = self.names.resolve(&net_host(n), port).await?;
                // the address the program dialled first when the name gave it, then the name's others (IPv4
                // first): one that can't be reached falls back instead of resetting the program's connection
                let mut t: Vec<SocketAddr> =
                    orig.filter(|o| addrs.contains(&o.ip())).into_iter().collect();
                t.extend(
                    addrs
                        .into_iter()
                        .map(|a| SocketAddr::new(a, port))
                        .filter(|a| Some(*a) != orig),
                );
                t
            }
            None => orig.into_iter().collect(),
        };
        let mut last = io::Error::new(io::ErrorKind::NotFound, "no address");
        for t in targets {
            if self.is_own(t) {
                last = io::Error::new(io::ErrorKind::PermissionDenied, "the egress itself");
                continue;
            }
            match tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect(t)).await {
                Ok(Ok(s)) => return Ok(s),
                Ok(Err(e)) => last = e,
                Err(_) => last = io::Error::new(io::ErrorKind::TimedOut, "timed out"),
            }
        }
        Err(last)
    }

    /// One of the egress's own ports on this computer: connecting there
    /// would loop.
    fn is_own(&self, t: SocketAddr) -> bool {
        let s = &self.settings;
        let local = t.ip().is_loopback() || t.ip().is_unspecified();
        local
            && ((s.first_port..s.first_port + s.sessions).contains(&t.port())
                || s.own_ports.contains(&t.port()))
    }

    /// A minute's count of what passed, without hosts.
    pub fn summary(&self) -> Option<String> {
        let passed = self.stats.passed.swap(0, Ordering::Relaxed);
        let never = self.stats.never.swap(0, Ordering::Relaxed);
        let requests = self.stats.requests.swap(0, Ordering::Relaxed);
        (passed + never + requests > 0).then(|| format!("passed {passed} connection(s), {never} to Labib's own services, model providers or registries, and {requests} request(s) to listed services that only read, in the last minute"))
    }
}

/// A hold the core was asked about: counted while it waits; if whoever
/// waits stops before an answer came, the core is told the program is gone.
struct Waiting<'a> {
    e: &'a Egress,
    id: &'a str,
    armed: bool,
}

impl<'a> Waiting<'a> {
    fn new(e: &'a Egress, id: &'a str) -> Waiting<'a> {
        e.stats.holding.fetch_add(1, Ordering::SeqCst);
        Waiting { e, id, armed: true }
    }
    fn answered(&mut self) {
        self.armed = false;
    }
    fn gone(&mut self) {
        if self.armed {
            self.armed = false;
            self.e.core.forget(self.id);
            self.e
                .core
                .tell(serde_json::json!({ "op": "gone", "id": self.id }));
        }
    }
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        self.gone();
        self.e.stats.holding.fetch_sub(1, Ordering::SeqCst);
    }
}

enum First {
    Tls(Option<String>),
    Http(Head),
    BadHttp(&'static str),
    /// bytes that are neither
    Other,
    /// nothing within the first moment: a server that speaks first
    Silent,
    Closed,
}

async fn read_first(c: &mut TcpStream, buf: &mut Vec<u8>, first: Duration) -> First {
    let deadline = Instant::now() + HEAD_TIMEOUT;
    let mut chunk = [0u8; 8192];
    loop {
        let wait = if buf.is_empty() {
            first
        } else {
            deadline.saturating_duration_since(Instant::now())
        };
        match tokio::time::timeout(wait, c.read(&mut chunk)).await {
            Err(_) => {
                return if buf.is_empty() {
                    First::Silent
                } else {
                    First::Other
                };
            }
            Ok(Ok(0)) | Ok(Err(_)) if buf.is_empty() => return First::Closed,
            Ok(Ok(0)) | Ok(Err(_)) => return First::Other,
            Ok(Ok(n)) => buf.extend_from_slice(&chunk[..n]),
        }
        match tls::client_hello(buf) {
            Parse::Done(h) => return First::Tls(h.sni),
            Parse::Bad(_) => return First::Tls(None),
            Parse::NeedMore => continue,
            Parse::Not => {}
        }
        match http::request_head(buf) {
            Parse::Done(h) => return First::Http(h),
            Parse::Bad(why) => return First::BadHttp(why),
            Parse::NeedMore => {}
            Parse::Not => return First::Other,
        }
        if buf.len() > http::MAX_HEAD + 1024 {
            return First::Other;
        }
    }
}

/// Resolves when the program hangs up; what it sends meanwhile is kept (up
/// to `HOLD_BUFFER`, in memory) for when it goes.
async fn watch_gone(c: &TcpStream, buf: &mut Vec<u8>) {
    let mut chunk = [0u8; 8192];
    loop {
        if buf.len() >= HOLD_BUFFER {
            return std::future::pending().await;
        }
        if c.readable().await.is_err() {
            return;
        }
        match c.try_read(&mut chunk) {
            Ok(0) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => continue,
            Err(_) => return,
        }
    }
}

async fn splice(mut a: TcpStream, mut b: TcpStream) {
    let _ = tokio::io::copy_bidirectional_with_sizes(&mut a, &mut b, SPLICE_BUFFER, SPLICE_BUFFER)
        .await;
}

/// One plain HTTP request on a connection that carries no other: the head
/// (with `Connection: close`), exactly its body, then the answer back. Bytes
/// the program sends after its body (a second, pipelined request) never go.
/// True when the answer's status is under 400.
async fn one_request(c: TcpStream, up: TcpStream, head: &Head, leftover: Vec<u8>) -> bool {
    let (mut cr, mut cw) = c.into_split();
    let (mut ur, mut uw) = up.into_split();
    if uw.write_all(&head.forward(true)).await.is_err() {
        return false;
    }
    let send = async move {
        let mut chunk = vec![0u8; SPLICE_BUFFER];
        match head.body {
            Body::None => {}
            Body::Length(n) => {
                let take = (n as usize).min(leftover.len());
                uw.write_all(&leftover[..take]).await.ok()?;
                let mut left = n - take as u64;
                while left > 0 {
                    let want = (left as usize).min(chunk.len());
                    let got = cr.read(&mut chunk[..want]).await.ok()?;
                    if got == 0 {
                        return None;
                    }
                    uw.write_all(&chunk[..got]).await.ok()?;
                    left -= got as u64;
                }
            }
            Body::Chunked => {
                let mut ch = Chunked::default();
                let k = ch.feed(&leftover).ok()?;
                uw.write_all(&leftover[..k]).await.ok()?;
                while !ch.done() {
                    let got = cr.read(&mut chunk).await.ok()?;
                    if got == 0 {
                        return None;
                    }
                    let k = ch.feed(&chunk[..got]).ok()?;
                    uw.write_all(&chunk[..k]).await.ok()?;
                }
            }
        }
        uw.flush().await.ok()?;
        // keep the upstream's writing half open: some servers end a connection whose client half-closes
        Some(uw)
    };
    let recv = async move {
        let mut chunk = vec![0u8; SPLICE_BUFFER];
        let mut status = None;
        loop {
            let got =
                match tokio::time::timeout(Duration::from_secs(300), ur.read(&mut chunk)).await {
                    Ok(Ok(n)) if n > 0 => n,
                    _ => break,
                };
            if status.is_none() {
                status = http::response_status(&chunk[..got]);
            }
            if cw.write_all(&chunk[..got]).await.is_err() {
                break;
            }
        }
        let _ = cw.shutdown().await;
        status
    };
    let (_uw, status) = tokio::join!(send, recv);
    status.is_some_and(|s| s < 400)
}

/// A short plain-text answer from the egress itself, closing the connection.
fn plain_answer(status: u16, text: &str) -> Vec<u8> {
    let reason = match status {
        400 => "Bad Request",
        502 => "Bad Gateway",
        _ => "Error",
    };
    format!("HTTP/1.1 {status} {reason}\r\ncontent-type: text/plain; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}", text.len()).into_bytes()
}
