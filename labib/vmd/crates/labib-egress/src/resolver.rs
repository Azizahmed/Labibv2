// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The agent sessions' resolver (§3.1): their DNS (UDP port 53, redirected to
//! here; TCP port 53 through the egress's ports) is answered by this, which
//! asks the computer's own resolver and:
//! - answers `HTTPS` and `SVCB` questions with nothing, so clients get no
//!   Encrypted Client Hello configuration and send the real name;
//! - refuses an answer that carries those records anyway;
//! - notes which name gave which address ([`Names`]), so a connection that
//!   names nothing (SSH, SMTP) still has a name for its card, and the egress
//!   connects only to addresses a resolver it trusts gave for a name.
//!
//! The canary name is answered here and nowhere else: the start's self-test
//! asks for it to prove a session's DNS reaches this resolver.
//!
//! On a computer with no IPv6 route (host1's containers), `AAAA` questions
//! get an empty answer and the egress never dials IPv6: otherwise a program
//! picks an IPv6 address it can't reach, or the egress does on its behalf,
//! and the connection resets (host1's check, 2026-12-04).

use labib_netrules::dns::{self, Question};
use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};

/// How long a name is remembered at the least, and at the most.
const KEEP_MIN: Duration = Duration::from_secs(60);
const KEEP_MAX: Duration = Duration::from_secs(3600);
const MAX_NAMES: usize = 20_000;
const ASK_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Default)]
struct Book {
    /// each address with how long it is good for: an `A` answer and an
    /// `AAAA` answer for one name each replace only their own family
    by_name: HashMap<String, Vec<(IpAddr, Instant)>>,
    by_addr: HashMap<IpAddr, (String, Instant)>,
}

/// Which name gave which address, from the sessions' lookups and the
/// egress's own; and whether this computer can reach IPv6 at all.
pub struct Names {
    book: Mutex<Book>,
    v6: AtomicBool,
}

impl Default for Names {
    fn default() -> Self {
        Names {
            book: Mutex::default(),
            v6: AtomicBool::new(true),
        }
    }
}

impl Names {
    pub fn record(&self, name: &str, addrs: &[IpAddr], ttl: u32) {
        if addrs.is_empty() {
            return;
        }
        let keep = Duration::from_secs(ttl as u64).clamp(KEEP_MIN, KEEP_MAX);
        let now = Instant::now();
        let until = now + keep;
        let Ok(mut b) = self.book.lock() else { return };
        if b.by_name.len() >= MAX_NAMES || b.by_addr.len() >= MAX_NAMES * 4 {
            b.by_name.retain(|_, l| {
                l.retain(|(_, t)| *t > now);
                !l.is_empty()
            });
            b.by_addr.retain(|_, (_, t)| *t > now);
            if b.by_name.len() >= MAX_NAMES || b.by_addr.len() >= MAX_NAMES * 4 {
                *b = Book::default();
            }
        }
        let v4 = addrs.iter().any(IpAddr::is_ipv4);
        let v6 = addrs.iter().any(IpAddr::is_ipv6);
        let list = b.by_name.entry(name.to_string()).or_default();
        // the other family's addresses stay; this family's are replaced
        list.retain(|(a, t)| *t > now && !((a.is_ipv4() && v4) || (a.is_ipv6() && v6)));
        list.extend(addrs.iter().map(|a| (*a, until)));
        for a in addrs {
            b.by_addr.insert(*a, (name.to_string(), until));
        }
    }

    /// A name's remembered addresses, IPv4 first; none of IPv6 where this
    /// computer has no IPv6 route.
    pub fn addresses(&self, name: &str) -> Option<Vec<IpAddr>> {
        let b = self.book.lock().ok()?;
        let now = Instant::now();
        let v6 = self.v6();
        let mut out: Vec<IpAddr> = b
            .by_name
            .get(name)?
            .iter()
            .filter(|(a, t)| *t > now && (v6 || a.is_ipv4()))
            .map(|(a, _)| *a)
            .collect();
        out.sort_by_key(|a| a.is_ipv6());
        (!out.is_empty()).then_some(out)
    }

    /// Whether this computer has an IPv6 route (checked at start and every
    /// minute: `has_v6_route`).
    pub fn v6(&self) -> bool {
        self.v6.load(Ordering::Relaxed)
    }

    pub fn set_v6(&self, on: bool) {
        self.v6.store(on, Ordering::Relaxed);
    }

    pub fn name_of(&self, ip: IpAddr) -> Option<String> {
        let b = self.book.lock().ok()?;
        b.by_addr
            .get(&ip)
            .filter(|(_, t)| *t > Instant::now())
            .map(|(n, _)| n.clone())
    }

    /// A name's addresses: remembered, or asked for now (the computer's own
    /// resolver, as the egress's user).
    pub async fn resolve(&self, name: &str, port: u16) -> io::Result<Vec<IpAddr>> {
        if let Some(a) = self.addresses(name) {
            return Ok(a);
        }
        let found: Vec<IpAddr> = tokio::net::lookup_host((name, port))
            .await?
            .map(|a| a.ip())
            .collect();
        self.record(name, &found, 60);
        self.addresses(name)
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no address"))
    }
}

/// Whether a packet to a public IPv6 address has a route: a UDP socket's
/// connect does the route lookup and sends nothing.
pub fn has_v6_route() -> bool {
    std::net::UdpSocket::bind("[::]:0")
        .and_then(|s| s.connect("[2001:4860:4860::8888]:53"))
        .is_ok()
}

/// The computer's own resolvers, from `/etc/resolv.conf`.
pub fn system_upstreams(conf: &str) -> Vec<SocketAddr> {
    conf.lines()
        .filter_map(|l| l.trim().strip_prefix("nameserver"))
        .filter_map(|ip| ip.trim().split('%').next()?.parse::<IpAddr>().ok())
        .map(|ip| SocketAddr::new(ip, 53))
        .collect()
}

pub struct Resolver {
    pub names: Arc<Names>,
    pub upstreams: Vec<SocketAddr>,
}

impl Resolver {
    /// The reply to a session's query, or None to drop it (not a query).
    pub async fn reply(&self, q: &[u8], tcp: bool) -> Option<Vec<u8>> {
        let question = dns::question(q)?;
        if question.name == dns::CANARY_NAME {
            return Some(dns::answer_a(q, &question, dns::CANARY_ADDRESS));
        }
        if question.qtype == dns::TYPE_HTTPS || question.qtype == dns::TYPE_SVCB {
            return Some(dns::no_data(q, &question));
        }
        // no IPv6 route: an IPv6 address would only make the program's connection fail
        if question.qtype == dns::TYPE_AAAA && !self.names.v6() {
            return Some(dns::no_data(q, &question));
        }
        Some(
            self.ask(q, &question, tcp)
                .await
                .unwrap_or_else(|| dns::server_failure(q, &question)),
        )
    }

    async fn ask(&self, q: &[u8], question: &Question, tcp: bool) -> Option<Vec<u8>> {
        for up in &self.upstreams {
            let got = if tcp {
                ask_tcp(*up, q).await
            } else {
                ask_udp(*up, q, question.id).await
            };
            let Some(r) = got else { continue };
            let a = dns::answer(&r)?;
            if a.id != question.id || a.service_binding {
                return None;
            }
            if question.qtype == dns::TYPE_A || question.qtype == dns::TYPE_AAAA {
                self.names.record(&question.name, &a.addresses, a.ttl);
            }
            return Some(r);
        }
        None
    }

    /// Serves UDP queries on `sock` until the egress stops.
    pub async fn serve_udp(self: Arc<Self>, sock: UdpSocket) {
        let sock = Arc::new(sock);
        let mut buf = vec![0u8; 4096];
        loop {
            let Ok((n, from)) = sock.recv_from(&mut buf).await else {
                continue;
            };
            let q = buf[..n].to_vec();
            let me = self.clone();
            let sock = sock.clone();
            tokio::spawn(async move {
                if let Some(r) = me.reply(&q, false).await {
                    let _ = sock.send_to(&r, from).await;
                }
            });
        }
    }

    /// One TCP connection of queries (a session's TCP port 53, redirected
    /// to the egress).
    pub async fn serve_tcp(&self, mut s: TcpStream) {
        loop {
            let mut len = [0u8; 2];
            let read = tokio::time::timeout(Duration::from_secs(10), s.read_exact(&mut len)).await;
            if !matches!(read, Ok(Ok(_))) {
                return;
            }
            let n = u16::from_be_bytes(len) as usize;
            let mut q = vec![0u8; n];
            if !matches!(
                tokio::time::timeout(Duration::from_secs(10), s.read_exact(&mut q)).await,
                Ok(Ok(_))
            ) {
                return;
            }
            let Some(r) = self.reply(&q, true).await else {
                return;
            };
            let mut out = (r.len() as u16).to_be_bytes().to_vec();
            out.extend_from_slice(&r);
            if s.write_all(&out).await.is_err() {
                return;
            }
        }
    }
}

async fn ask_udp(up: SocketAddr, q: &[u8], id: u16) -> Option<Vec<u8>> {
    let bind: SocketAddr = if up.is_ipv4() {
        "0.0.0.0:0".parse().ok()?
    } else {
        "[::]:0".parse().ok()?
    };
    let s = UdpSocket::bind(bind).await.ok()?;
    s.connect(up).await.ok()?;
    s.send(q).await.ok()?;
    let mut buf = vec![0u8; 4096];
    let deadline = Instant::now() + ASK_TIMEOUT;
    loop {
        let left = deadline.checked_duration_since(Instant::now())?;
        let n = tokio::time::timeout(left, s.recv(&mut buf))
            .await
            .ok()?
            .ok()?;
        if n >= 2 && u16::from_be_bytes([buf[0], buf[1]]) == id {
            buf.truncate(n);
            return Some(buf);
        }
    }
}

async fn ask_tcp(up: SocketAddr, q: &[u8]) -> Option<Vec<u8>> {
    let work = async {
        let mut s = TcpStream::connect(up).await.ok()?;
        let mut out = (q.len() as u16).to_be_bytes().to_vec();
        out.extend_from_slice(q);
        s.write_all(&out).await.ok()?;
        let mut len = [0u8; 2];
        s.read_exact(&mut len).await.ok()?;
        let mut r = vec![0u8; u16::from_be_bytes(len) as usize];
        s.read_exact(&mut r).await.ok()?;
        Some(r)
    };
    tokio::time::timeout(ASK_TIMEOUT, work).await.ok()?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upstreams_from_resolv_conf() {
        let conf =
            "# docker\nnameserver 127.0.0.11\nsearch x\nnameserver fe80::1%eth0\noptions ndots:0\n";
        assert_eq!(
            system_upstreams(conf),
            vec![
                "127.0.0.11:53".parse().unwrap(),
                "[fe80::1]:53".parse().unwrap()
            ]
        );
    }

    #[tokio::test]
    async fn https_and_svcb_are_answered_empty_and_bindings_refused() {
        // an upstream that answers every question with an A record and an HTTPS record
        let up = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let up_addr = up.local_addr().unwrap();
        tokio::spawn(async move {
            let mut b = vec![0u8; 512];
            loop {
                let (n, from) = up.recv_from(&mut b).await.unwrap();
                let q = dns::question(&b[..n]).unwrap();
                let mut r = dns::answer_a(&b[..n], &q, "10.99.0.1".parse().unwrap());
                if q.name == "bound.test" {
                    r[10..12].copy_from_slice(&1u16.to_be_bytes());
                    r.extend_from_slice(&[0xc0, 0x0c, 0, 65, 0, 1, 0, 0, 0, 60, 0, 3, 0, 1, 0]);
                }
                up.send_to(&r, from).await.unwrap();
            }
        });
        let names = Arc::new(Names::default());
        let r = Resolver {
            names: names.clone(),
            upstreams: vec![up_addr],
        };
        let a = dns::answer(
            &r.reply(&dns::query(1, "hooks.slack.com", dns::TYPE_A), false)
                .await
                .unwrap(),
        )
        .unwrap();
        assert_eq!(a.addresses, vec!["10.99.0.1".parse::<IpAddr>().unwrap()]);
        assert_eq!(
            names.name_of("10.99.0.1".parse().unwrap()).as_deref(),
            Some("hooks.slack.com")
        );
        assert_eq!(
            names.addresses("hooks.slack.com"),
            Some(vec!["10.99.0.1".parse().unwrap()])
        );
        let h = r
            .reply(&dns::query(2, "hooks.slack.com", dns::TYPE_HTTPS), false)
            .await
            .unwrap();
        assert_eq!(dns::answer(&h).unwrap().addresses.len(), 0);
        assert_eq!(h[7], 0); // no answers
        let s = r
            .reply(&dns::query(3, "x.test", dns::TYPE_SVCB), false)
            .await
            .unwrap();
        assert_eq!(s[7], 0);
        let bound = r
            .reply(&dns::query(4, "bound.test", dns::TYPE_A), false)
            .await
            .unwrap();
        assert_eq!(
            bound[3] & 0x0f,
            2,
            "an answer with an HTTPS record is refused"
        );
        let c = r
            .reply(&dns::query(5, dns::CANARY_NAME, dns::TYPE_A), false)
            .await
            .unwrap();
        assert_eq!(
            dns::answer(&c).unwrap().addresses,
            vec![IpAddr::V4(dns::CANARY_ADDRESS)]
        );
        assert!(r.reply(b"not dns", false).await.is_none());
    }

    #[test]
    fn a_and_aaaa_answers_for_one_name_keep_each_other() {
        // host1: the session's A answer, then its AAAA answer, left only IPv6 in the book, and the egress dialled it
        let n = Names::default();
        let v4: IpAddr = "93.184.215.14".parse().unwrap();
        let v6: IpAddr = "2606:2800:21f:cb07:6820:80da:af6b:8b2c".parse().unwrap();
        n.record("example.com", &[v4], 60);
        n.record("example.com", &[v6], 60);
        assert_eq!(n.addresses("example.com"), Some(vec![v4, v6]));
        let v4b: IpAddr = "93.184.215.15".parse().unwrap();
        n.record("example.com", &[v4b], 60);
        assert_eq!(n.addresses("example.com"), Some(vec![v4b, v6]), "a new A answer replaces only the IPv4 ones");
        n.set_v6(false);
        assert_eq!(n.addresses("example.com"), Some(vec![v4b]), "no IPv6 route: never dialled");
        n.record("v6only.test", &[v6], 60);
        assert_eq!(n.addresses("v6only.test"), None);
        assert_eq!(n.name_of(v6).as_deref(), Some("v6only.test"));
    }

    #[tokio::test]
    async fn aaaa_is_answered_empty_without_an_ipv6_route() {
        let up = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let up_addr = up.local_addr().unwrap();
        tokio::spawn(async move {
            let mut b = vec![0u8; 512];
            loop {
                let (n, from) = up.recv_from(&mut b).await.unwrap();
                let q = dns::question(&b[..n]).unwrap();
                // an upstream that would answer AAAA with an (IPv4-looking) record: it must not be asked
                up.send_to(&dns::answer_a(&b[..n], &q, "10.99.0.2".parse().unwrap()), from).await.unwrap();
            }
        });
        let names = Arc::new(Names::default());
        let r = Resolver { names: names.clone(), upstreams: vec![up_addr] };
        let aaaa = |id| dns::query(id, "dual.test", dns::TYPE_AAAA);
        assert_eq!(dns::answer(&r.reply(&aaaa(1), false).await.unwrap()).unwrap().addresses.len(), 1, "with IPv6, AAAA goes upstream");
        names.set_v6(false);
        let a = r.reply(&aaaa(2), false).await.unwrap();
        assert_eq!((a[3] & 0x0f, a[7]), (0, 0), "without, an empty answer");
        let a4 = r.reply(&dns::query(3, "dual.test", dns::TYPE_A), false).await.unwrap();
        assert_eq!(a4[7], 1, "A still goes upstream");
    }
}
