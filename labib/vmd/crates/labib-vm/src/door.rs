// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The network door (`docs/contracts/computer.md` §4): the machine has no
//! network card; its helper carries each connection a program makes over
//! vsock to here. Labib reads the host and port the machine named (strictly:
//! one plain host name or address), finds the addresses by its own
//! resolver, decides `ComputerNetwork` through the gate, then connects to
//! exactly the addresses it decided on.
//!
//! An allowed host and port stays allowed while the machine runs (as the
//! browser keeps the hosts it was allowed to open); a refusal is kept for
//! [`REFUSAL_KEPT`], so a program trying again does not ask again at once.

use crate::hypervisor::{Duplex, Listener};
use labib_vm_guest::proto::{self, DoorOpen, Reply};
use std::collections::{HashMap, HashSet};
use std::io::{self, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// What the door asks before the machine reaches `host:port`. The person
/// (or their rules) decides; in `labib-vmd` it travels to the app as a
/// `door.request` notification and comes back as `door.decide`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct DoorRequest {
    pub host: String,
    pub port: u16,
    /// Labib resolved the name and found it reaches this computer or its
    /// network (a private, loopback or link-local address).
    pub local: bool,
    /// The request comes from the set-up (Debian's package mirror).
    pub setup: bool,
}

/// The answer to a [`DoorRequest`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    Deny { reason: String },
}

/// Decides the door's requests. Blocking: the connection waits for it.
pub trait DoorGate: Send + Sync {
    fn decide(&self, request: &DoorRequest) -> Verdict;
}

/// The gate until the host sets one: nothing is allowed.
pub struct RefuseAll;

impl DoorGate for RefuseAll {
    fn decide(&self, _request: &DoorRequest) -> Verdict {
        Verdict::Deny {
            reason: "Labib has no one to ask".into(),
        }
    }
}

/// Whether an address is this computer or its network: loopback, private,
/// link-local, carrier-grade NAT, unique-local, documentation, benchmarking,
/// reserved. IPv4 inside IPv6 is read as IPv4.
pub fn is_local_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_multicast()
                || v4.is_broadcast()
                || v4.is_documentation()
                || a == 0
                || (a == 100 && (64..128).contains(&b))
                || (a == 192 && b == 0 && c == 0)
                || (a == 198 && (b == 18 || b == 19))
                || a >= 240
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_local_address(IpAddr::V4(v4));
            }
            let first = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (first & 0xfe00) == 0xfc00
                || (first & 0xffc0) == 0xfe80
                || (first & 0xffc0) == 0xfec0
                || (first == 0x2001 && v6.segments()[1] == 0x0db8)
                || (first == 0x0064 && v6.segments()[1] == 0xff9b)
                || (v6.segments()[..6] == [0, 0, 0, 0, 0, 0])
        }
    }
}

pub const REFUSAL_KEPT: Duration = Duration::from_secs(30);
/// The most connections through the door at once.
pub const MAX_OPEN: usize = 128;

/// Finds the addresses of a host (Labib's own resolver, by name).
pub type Resolver = Arc<dyn Fn(&str, u16) -> io::Result<Vec<SocketAddr>> + Send + Sync>;

pub fn system_resolver() -> Resolver {
    Arc::new(|host: &str, port: u16| {
        let host = host.trim_start_matches('[').trim_end_matches(']');
        Ok((host, port).to_socket_addrs()?.collect())
    })
}

/// The host as the machine named it, lower case, if it is one plain host:
/// a name of letters, digits and hyphens in dot-separated labels, an IPv4
/// address, or an IPv6 address in brackets.
pub fn plain_host(host: &str) -> Option<String> {
    let h = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
    if h.is_empty() || h.len() > 253 {
        return None;
    }
    if let Some(inner) = h.strip_prefix('[').and_then(|r| r.strip_suffix(']')) {
        return inner.parse::<std::net::Ipv6Addr>().ok().map(|_| h.clone());
    }
    if h.parse::<std::net::Ipv4Addr>().is_ok() {
        return Some(h);
    }
    let ok = h.split('.').all(|l| {
        !l.is_empty()
            && l.len() <= 63
            && !l.starts_with('-')
            && !l.ends_with('-')
            && l.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    });
    ok.then_some(h)
}

pub(crate) struct Door {
    pub gate: Arc<Mutex<Arc<dyn DoorGate>>>,
    pub setup: Arc<AtomicBool>,
    pub resolver: Resolver,
    allowed: Mutex<HashSet<(String, u16)>>,
    refused: Mutex<HashMap<(String, u16), (Instant, String)>>,
    open: AtomicUsize,
    stop: AtomicBool,
}

impl Door {
    pub fn new(
        gate: Arc<Mutex<Arc<dyn DoorGate>>>,
        setup: Arc<AtomicBool>,
        resolver: Resolver,
    ) -> Arc<Door> {
        Arc::new(Door {
            gate,
            setup,
            resolver,
            allowed: Mutex::new(HashSet::new()),
            refused: Mutex::new(HashMap::new()),
            open: AtomicUsize::new(0),
            stop: AtomicBool::new(false),
        })
    }

    /// Stops taking connections (those open go on until they end).
    pub fn close(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    /// Takes the machine's connections on `listener` until closed.
    pub fn serve(self: &Arc<Self>, listener: Box<dyn Listener>) {
        let door = self.clone();
        let _ = std::thread::Builder::new()
            .name("labib-vm-door".into())
            .spawn(move || {
                while !door.stop.load(Ordering::SeqCst) {
                    match listener.try_accept() {
                        Ok(Some(conn)) => {
                            if door.open.load(Ordering::SeqCst) >= MAX_OPEN {
                                let mut conn = conn;
                                let _ = refuse(&mut conn, "too many connections at once");
                                continue;
                            }
                            door.open.fetch_add(1, Ordering::SeqCst);
                            let d = door.clone();
                            let _ = std::thread::Builder::new()
                                .name("labib-vm-door-conn".into())
                                .spawn(move || {
                                    let _ = d.one(conn);
                                    d.open.fetch_sub(1, Ordering::SeqCst);
                                });
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(50)),
                        Err(_) => std::thread::sleep(Duration::from_millis(200)),
                    }
                }
            });
    }

    fn one(&self, mut conn: Box<dyn Duplex>) -> io::Result<()> {
        conn.set_read_timeout(Some(Duration::from_secs(30)))?;
        let open: DoorOpen = proto::read_json(&mut conn)?;
        conn.set_read_timeout(None)?;
        if open.v != proto::VERSION {
            return refuse(&mut conn, "another protocol version");
        }
        let Some(host) = plain_host(&open.host) else {
            return refuse(&mut conn, "that is not one plain host name");
        };
        if open.port == 0 {
            return refuse(&mut conn, "port 0");
        }
        let key = (host.clone(), open.port);
        if let Ok(mut refused) = self.refused.lock() {
            refused.retain(|_, (at, _)| at.elapsed() < REFUSAL_KEPT);
            if let Some((_, why)) = refused.get(&key) {
                let why = why.clone();
                return refuse(&mut conn, &why);
            }
        }
        let addrs = match (self.resolver)(&host, open.port) {
            Ok(a) if !a.is_empty() => a,
            _ => return refuse(&mut conn, &format!("{host} could not be found")),
        };
        let local = addrs.iter().any(|a| is_local_address(a.ip()));
        let known = self
            .allowed
            .lock()
            .map(|a| a.contains(&key))
            .unwrap_or(false);
        if !known {
            let request = DoorRequest {
                host: host.clone(),
                port: open.port,
                local,
                setup: self.setup.load(Ordering::SeqCst),
            };
            let gate = self.gate.lock().map(|g| g.clone());
            let verdict = match gate {
                Ok(g) => g.decide(&request),
                Err(_) => Verdict::Deny {
                    reason: "Labib could not ask".into(),
                },
            };
            match verdict {
                Verdict::Allow => {
                    if let Ok(mut a) = self.allowed.lock() {
                        a.insert(key.clone());
                    }
                }
                Verdict::Deny { reason } => {
                    if let Ok(mut r) = self.refused.lock() {
                        r.insert(key, (Instant::now(), reason.clone()));
                    }
                    return refuse(&mut conn, &reason);
                }
            }
        }
        let mut last = None;
        let mut tcp = None;
        for addr in &addrs {
            match TcpStream::connect_timeout(addr, Duration::from_secs(10)) {
                Ok(s) => {
                    tcp = Some(s);
                    break;
                }
                Err(e) => last = Some(e),
            }
        }
        let Some(tcp) = tcp else {
            let why = last.map(|e| e.to_string()).unwrap_or_default();
            return refuse(
                &mut conn,
                &format!("{host}:{} did not answer: {why}", open.port),
            );
        };
        proto::write_json(&mut conn, &Reply::Ready)?;
        splice(conn, tcp);
        Ok(())
    }
}

fn refuse(conn: &mut impl Write, message: &str) -> io::Result<()> {
    proto::write_json(
        conn,
        &Reply::Refused {
            message: message.chars().take(500).collect(),
        },
    )
}

/// Copies both ways until either side ends.
pub(crate) fn splice(a: Box<dyn Duplex>, b: TcpStream) {
    let (Ok(mut a_read), Ok(mut b_read)) = (a.try_clone_duplex(), b.try_clone()) else {
        return;
    };
    let mut a_write = a;
    let mut b_write = b;
    let up = std::thread::spawn(move || {
        let _ = io::copy(&mut b_read, &mut a_write);
        let _ = a_write.shutdown();
    });
    let _ = io::copy(&mut a_read, &mut b_write);
    let _ = b_write.shutdown(std::net::Shutdown::Write);
    let _ = up.join();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::hypervisor::UnixListenerPoll;
    use std::io::Read;
    use std::os::unix::net::{UnixListener, UnixStream};

    #[test]
    fn hosts_are_read_strictly() {
        assert_eq!(plain_host("Deb.Debian.org."), Some("deb.debian.org".into()));
        assert_eq!(plain_host("10.0.0.1"), Some("10.0.0.1".into()));
        assert_eq!(plain_host("[::1]"), Some("[::1]".into()));
        for bad in [
            "",
            "a b",
            "a/b",
            "user@host",
            "host:80",
            "*.example.com",
            "ex\u{0430}mple.com",
            "-a.com",
            "a..b",
            "[nope]",
            "a\nb",
        ] {
            assert_eq!(plain_host(bad), None, "{bad:?}");
        }
    }

    struct Gate {
        allow: Vec<String>,
        asked: Mutex<Vec<DoorRequest>>,
    }

    impl DoorGate for Gate {
        fn decide(&self, r: &DoorRequest) -> Verdict {
            self.asked.lock().unwrap().push(r.clone());
            if self.allow.contains(&r.host) {
                Verdict::Allow
            } else {
                Verdict::Deny {
                    reason: "not that one".into(),
                }
            }
        }
    }

    fn ask(path: &std::path::Path, host: &str, port: u16) -> (Reply, UnixStream) {
        let mut s = UnixStream::connect(path).unwrap();
        proto::write_json(
            &mut s,
            &DoorOpen {
                v: proto::VERSION,
                host: host.into(),
                port,
            },
        )
        .unwrap();
        (proto::read_json::<Reply>(&mut s).unwrap(), s)
    }

    #[test]
    fn each_host_is_decided_then_connected_and_refusals_are_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for c in server.incoming() {
                let mut c = c.unwrap();
                let mut b = [0u8; 4];
                c.read_exact(&mut b).unwrap();
                c.write_all(b"pong").unwrap();
            }
        });
        let gate = Arc::new(Gate {
            allow: vec!["mirror.test".into()],
            asked: Mutex::new(Vec::new()),
        });
        let gate_dyn: Arc<dyn DoorGate> = gate.clone();
        let resolver: Resolver = Arc::new(move |host: &str, p: u16| match host {
            "mirror.test" | "other.test" => Ok(vec![SocketAddr::from(([127, 0, 0, 1], p))]),
            _ => Err(io::Error::other("unknown")),
        });
        let door = Door::new(
            Arc::new(Mutex::new(gate_dyn)),
            Arc::new(AtomicBool::new(true)),
            resolver,
        );
        let path = tmp.path().join("door.sock");
        door.serve(Box::new(UnixListenerPoll(UnixListener::bind(&path).unwrap())));
        // Allowed: connected to exactly the address decided on.
        for _ in 0..2 {
            let (reply, mut s) = ask(&path, "Mirror.Test", port);
            assert_eq!(reply, Reply::Ready);
            s.write_all(b"ping").unwrap();
            let mut b = [0u8; 4];
            s.read_exact(&mut b).unwrap();
            assert_eq!(&b, b"pong");
        }
        // Asked once: the allow is kept while the machine runs.
        {
            let asked = gate.asked.lock().unwrap();
            assert_eq!(asked.len(), 1);
            assert!(asked[0].setup);
            assert_eq!(
                asked[0],
                DoorRequest {
                    host: "mirror.test".into(),
                    port,
                    local: true,
                    setup: true,
                }
            );
        }
        // Refused, and not asked again at once.
        for _ in 0..2 {
            let (reply, _) = ask(&path, "other.test", port);
            assert_eq!(
                reply,
                Reply::Refused {
                    message: "not that one".into()
                }
            );
        }
        assert_eq!(gate.asked.lock().unwrap().len(), 2);
        // Not a plain host, or unknown: refused without asking.
        for host in ["a b", "x@y", "nowhere.test"] {
            let (reply, _) = ask(&path, host, port);
            assert!(matches!(reply, Reply::Refused { .. }), "{host}");
        }
        assert_eq!(gate.asked.lock().unwrap().len(), 2);
        door.close();
    }

    #[test]
    fn local_addresses_are_told_from_public_ones() {
        for local in ["127.0.0.1", "10.1.2.3", "192.168.0.9", "169.254.1.1", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"] {
            assert!(is_local_address(local.parse().unwrap()), "{local}");
        }
        for public in ["8.8.8.8", "151.101.1.1", "2606:4700::1111"] {
            assert!(!is_local_address(public.parse().unwrap()), "{public}");
        }
    }
}
