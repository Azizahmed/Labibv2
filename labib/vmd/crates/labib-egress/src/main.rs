// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! `labib-egress`: the network hold's gate inside a Labib cloud computer
//! (`docs/design/network-hold.md`, phase 2: level 1).
//!
//! ```text
//! labib-egress serve [options]      run the gate (as the user labib-net, no capabilities)
//! labib-egress probe --want <gid>|none [--timeout-ms N]
//!                                   the start's self-test, run as a session's group (or as
//!                                   the person, `none`): does this group's traffic reach the
//!                                   gate, and only its own port?
//! ```
//!
//! `labib-computer start` writes the iptables rules (`labib-net-rules`),
//! starts this, runs `probe` for every session group, and only then writes
//! `/run/labib/net-ready`, which turns the hold on in the core.

mod ca;
mod conn;
mod core;
mod level2;
mod log;
mod resolver;
mod sys;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_l2;

use conn::{Egress, Settings};
use labib_netrules::dns;
use labib_netrules::rules::Rules;
use resolver::{Names, Resolver};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpSocket};

const HELP: &str = "labib-egress: the network hold's gate inside a Labib cloud computer.

  labib-egress serve [--first-port 3200] [--sessions 64] [--listen 127.0.0.1] [--listen6 ::1|none]
                     [--dns 127.0.0.1:5353] [--dns-upstream <ip:port>]... [--core /run/labib/egress.sock]
                     [--rules <net-rules.json>] [--health 127.0.0.1:3199] [--answer-timeout-ms 45000]
                     [--first-bytes-ms 300] [--max-open 4096]
                     [--ca-dir /run/labib-net|none] [--ca-days 7] [--system-roots /etc/ssl/certs/ca-certificates.crt]
                     [--upstream-roots <pem>]
  labib-egress probe --want <labib-nNN>|none [--timeout-ms 1500] [--tries 3]
  labib-egress rules                print the rules' version and counts, and exit
";

/// The most connections carried at once; past it, new ones are reset.
const MAX_OPEN: usize = 4096;

struct Opts {
    args: Vec<String>,
}

impl Opts {
    fn value(&self, name: &str) -> Option<String> {
        let i = self.args.iter().position(|a| a == name)?;
        self.args.get(i + 1).cloned()
    }
    fn values(&self, name: &str) -> Vec<String> {
        self.args
            .iter()
            .enumerate()
            .filter(|(_, a)| *a == name)
            .filter_map(|(i, _)| self.args.get(i + 1).cloned())
            .collect()
    }
    fn parse<T: std::str::FromStr>(&self, name: &str, default: T) -> Result<T, String> {
        match self.value(name) {
            None => Ok(default),
            Some(v) => v
                .parse()
                .map_err(|_| format!("{name}: {v:?} is not a valid value")),
        }
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let o = Opts { args: args.clone() };
    let result = match args.first().map(String::as_str) {
        Some("serve") => serve(&o),
        Some("probe") => probe(&o),
        Some("rules") => load_rules(&o).map(|r| {
            println!(
                "net-rules version {}: {} services, {} destinations, {} never-touch hosts",
                r.version,
                r.services.len(),
                r.destinations.len(),
                r.never.hosts.len()
            );
        }),
        _ => {
            eprint!("{HELP}");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            log::line(&format!("labib-egress: {e}"));
            ExitCode::FAILURE
        }
    }
}

fn load_rules(o: &Opts) -> Result<Rules, String> {
    match o.value("--rules") {
        Some(path) => {
            Rules::from_json(&std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?)
        }
        None => Ok(Rules::embedded()),
    }
}

fn serve(o: &Opts) -> Result<(), String> {
    let rules = load_rules(o)?;
    let first_port: u16 = o.parse("--first-port", 3200)?;
    let sessions: u16 = o.parse("--sessions", rules.gid_pool.size as u16)?;
    if sessions == 0 || sessions > 64 || first_port.checked_add(sessions).is_none() {
        return Err("--sessions must be 1 to 64, with every port under 65536".into());
    }
    let listen: Ipv4Addr = o.parse("--listen", Ipv4Addr::LOCALHOST)?;
    let listen6: Option<Ipv6Addr> = match o.value("--listen6").as_deref() {
        Some("none") => None,
        Some(v) => Some(
            v.parse()
                .map_err(|_| format!("--listen6: {v:?} is not an address"))?,
        ),
        None => Some(Ipv6Addr::LOCALHOST),
    };
    let dns_at: SocketAddr = o.parse("--dns", SocketAddr::from(([127, 0, 0, 1], 5353)))?;
    let health_at: SocketAddr = o.parse("--health", SocketAddr::from(([127, 0, 0, 1], 3199)))?;
    let core_path = PathBuf::from(
        o.value("--core")
            .unwrap_or_else(|| "/run/labib/egress.sock".into()),
    );
    let mut upstreams: Vec<SocketAddr> = Vec::new();
    for u in o.values("--dns-upstream") {
        upstreams.push(
            u.parse()
                .map_err(|_| format!("--dns-upstream: {u:?} is not ip:port"))?,
        );
    }
    if upstreams.is_empty() {
        upstreams = resolver::system_upstreams(
            &std::fs::read_to_string("/etc/resolv.conf").unwrap_or_default(),
        );
    }
    upstreams.retain(|u| *u != dns_at);
    let settings = Settings {
        first_port,
        sessions,
        own_ports: vec![dns_at.port(), health_at.port()],
        answer_timeout: Duration::from_millis(o.parse("--answer-timeout-ms", 45_000u64)?),
        first_bytes: Duration::from_millis(o.parse("--first-bytes-ms", 300u64)?),
    };
    let max_open: usize = o.parse("--max-open", MAX_OPEN)?;
    let level2 = start_level2(o, &rules);
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(8)
        .thread_stack_size(256 * 1024)
        .enable_all()
        .build()
        .map_err(|e| format!("runtime: {e}"))?;
    runtime.block_on(async move {
        let names = Arc::new(Names::default());
        // IPv6 only where this computer can reach it (resolver.rs); looked at again each minute
        names.set_v6(resolver::has_v6_route());
        if !names.v6() {
            log::line("no IPv6 route: sessions get no AAAA answers and nothing is dialled over IPv6");
        }
        let n6 = names.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                n6.set_v6(resolver::has_v6_route());
            }
        });
        let resolver = Arc::new(Resolver { names, upstreams });
        let core = core::Core::new();
        let expires = level2.as_ref().map(|l| l.ca.expires);
        let egress = Egress::new(rules, core.clone(), resolver.clone(), settings, level2);
        if let Some(at) = expires {
            // an hour before Labib's certificate ends, the egress ends; its start loop brings it back with a new one
            let left = at
                .duration_since(std::time::SystemTime::now())
                .unwrap_or_default()
                .saturating_sub(Duration::from_secs(3600));
            tokio::spawn(async move {
                tokio::time::sleep(left).await;
                log::line("labib-egress: Labib's certificate for level 2 ends within the hour; starting again with a new one");
                std::process::exit(0);
            });
        }
        let mut listeners = Vec::new();
        for n in 0..sessions {
            let port = first_port + n;
            listeners.push((bind(SocketAddr::new(IpAddr::V4(listen), port)).map_err(|e| format!("127.0.0.1:{port}: {e}"))?, port));
            if let Some(v6) = listen6 {
                match bind(SocketAddr::new(IpAddr::V6(v6), port)) {
                    Ok(l) => listeners.push((l, port)),
                    Err(e) if n == 0 => log::line(&format!("no IPv6 listener ({e}); sessions' IPv6 is refused by the rules instead")),
                    Err(_) => {}
                }
            }
        }
        let dns_sock = tokio::net::UdpSocket::bind(dns_at).await.map_err(|e| format!("{dns_at}: {e}"))?;
        let health = TcpListener::bind(health_at).await.map_err(|e| format!("{health_at}: {e}"))?;
        tokio::spawn(core.clone().run(core_path));
        tokio::spawn(resolver.clone().serve_udp(dns_sock));
        // a session's DNS over IPv6 is redirected to the same port on ::1
        if let Some(v6) = listen6 {
            if let Ok(s6) = tokio::net::UdpSocket::bind(SocketAddr::new(IpAddr::V6(v6), dns_at.port())).await {
                tokio::spawn(resolver.clone().serve_udp(s6));
            }
        }
        tokio::spawn(serve_health(health, egress.clone()));
        let e = egress.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                if let Some(s) = e.summary() {
                    log::line(&s);
                }
            }
        });
        log::line(&format!(
            "labib-egress: {} session ports from {first_port}, resolver on {dns_at}, health on {health_at}; rules v{} ({} services, {} destinations); level 2 {}",
            sessions, egress.rules.version, egress.rules.services.len(), egress.rules.destinations.len(),
            if egress.level2.is_some() { "on" } else { "off" }
        ));
        let mut tasks = Vec::new();
        for (l, port) in listeners {
            let e = egress.clone();
            tasks.push(tokio::spawn(async move {
                loop {
                    let Ok((c, _)) = l.accept().await else {
                        tokio::time::sleep(Duration::from_millis(50)).await;
                        continue;
                    };
                    if e.stats.open.load(Ordering::SeqCst) >= max_open {
                        sys::reset_on_close(&c);
                        continue;
                    }
                    e.stats.open.fetch_add(1, Ordering::SeqCst);
                    let e2 = e.clone();
                    tokio::spawn(async move {
                        e2.clone().handle(c, port).await;
                        e2.stats.open.fetch_sub(1, Ordering::SeqCst);
                    });
                }
            }));
        }
        for t in tasks {
            let _ = t.await;
        }
        Ok::<(), String>(())
    })
}

/// Level 2's certificate authority, made now, and its public half written
/// where agent sessions read it (`--ca-dir`). Off (None) when there is no
/// folder to write it in, no system roots to verify services with, or the
/// files couldn't be written: a session that couldn't trust the certificate
/// would have every listed service held whole.
fn start_level2(o: &Opts, rules: &Rules) -> Option<level2::Level2> {
    let dir = o
        .value("--ca-dir")
        .unwrap_or_else(|| "/run/labib-net".into());
    if dir == "none" {
        log::line("level 2: off (--ca-dir none)");
        return None;
    }
    let days: u64 = o.parse("--ca-days", ca::MAX_DAYS).unwrap_or(ca::MAX_DAYS);
    let system_path = o
        .value("--system-roots")
        .unwrap_or_else(|| "/etc/ssl/certs/ca-certificates.crt".into());
    let extra = o.value("--upstream-roots").map(PathBuf::from);
    let made = (|| {
        let system =
            std::fs::read_to_string(&system_path).map_err(|e| format!("{system_path}: {e}"))?;
        let roots = level2::Level2::roots(extra.as_deref())?;
        let ca = ca::Ca::new(&rules.service_hosts(), days)?;
        ca.write(std::path::Path::new(&dir), &system)
            .map_err(|e| format!("{dir}: {e}"))?;
        Ok::<_, String>(level2::Level2::new(ca, roots))
    })();
    match made {
        Ok(l) => {
            log::line(&format!(
                "level 2: on for {} service hosts; Labib's certificate is new, kept in memory, valid {days} day(s) at most",
                rules.service_hosts().len()
            ));
            Some(l)
        }
        Err(e) => {
            log::line(&format!(
                "level 2: off ({e}); listed services pass at level 1"
            ));
            None
        }
    }
}

fn bind(at: SocketAddr) -> std::io::Result<TcpListener> {
    let s = if at.is_ipv4() {
        TcpSocket::new_v4()?
    } else {
        TcpSocket::new_v6()?
    };
    s.set_reuseaddr(true)?;
    s.bind(at)?;
    s.listen(1024)
}

/// `GET /health` (any request): whether the gate runs and whether the core is
/// there to ask. Counts only, no hosts.
async fn serve_health(l: TcpListener, e: Arc<Egress>) {
    loop {
        let Ok((mut c, _)) = l.accept().await else {
            continue;
        };
        let e = e.clone();
        tokio::spawn(async move {
            let mut b = [0u8; 2048];
            let _ = tokio::time::timeout(Duration::from_secs(2), c.read(&mut b)).await;
            let body = serde_json::json!({
                "ok": true,
                "core": e.core.up(),
                "open": e.stats.open.load(Ordering::SeqCst),
                "holding": e.stats.holding.load(Ordering::SeqCst),
                "sessions": e.settings.sessions,
                "rules": e.rules.version,
                "level2": e.level2.is_some(),
            })
            .to_string();
            let r = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = c.write_all(r.as_bytes()).await;
            let _ = c.shutdown().await;
        });
    }
}

/// The self-test, from inside a session's group (or the person's, `none`).
fn probe(o: &Opts) -> Result<(), String> {
    let want = o
        .value("--want")
        .ok_or("--want <labib-nNN>|none is required")?;
    let timeout = Duration::from_millis(o.parse("--timeout-ms", 1500u64)?);
    // gVisor loses about 1 to 4% of REDIRECTed connects made at the same moment (host1, 2026-12-04): the SYN never
    // reaches the egress, waiting longer doesn't help, a fresh socket does. A lost or empty answer is tried again; a
    // wrong one never is.
    let tries: u32 = o.parse("--tries", 3u32)?.max(1);
    let expect = (want != "none").then(|| format!("labib-egress canary {want}"));
    let mut used = 1;
    // TCP: the canary answers only from the gate, with the group the port says
    for (canary, v6) in [(conn::CANARY_V4, false), (conn::CANARY_V6, true)] {
        let mut attempt = 0;
        let mut no_route = false;
        let got = loop {
            attempt += 1;
            let got = match TcpStream::connect_timeout(&canary, timeout) {
                Ok(mut s) => {
                    let _ = s.set_read_timeout(Some(timeout));
                    let mut line = String::new();
                    let _ = s.read_to_string(&mut line);
                    Some(line.trim().to_string())
                }
                // no IPv6 route here: nothing of the session's goes out over IPv6 either
                Err(e) if v6 && e.raw_os_error() == Some(libc::ENETUNREACH) => {
                    no_route = true;
                    break None;
                }
                Err(_) => None,
            };
            let lost = got.as_deref().is_none_or(str::is_empty);
            if !(lost && expect.is_some() && attempt < tries) {
                break got.filter(|g| !g.is_empty());
            }
        };
        used = used.max(attempt);
        match (&expect, got) {
            (Some(w), Some(g)) if *w == g => {}
            (Some(_), None) if no_route => {}
            (Some(w), g) => {
                return Err(format!(
                    "{} canary: wanted \"{w}\", got {g:?} ({attempt} tries)",
                    if v6 { "IPv6" } else { "IPv4" }
                ));
            }
            (None, Some(g)) if g.starts_with("labib-egress canary") => {
                return Err(format!("the person's traffic reached the gate ({g})"));
            }
            (None, _) => {}
        }
    }
    if expect.is_some() {
        // DNS: the canary name is answered only by the gate's resolver
        let mut b = [0u8; 512];
        let mut answer = None;
        for attempt in 1..=tries {
            let s = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
            s.set_read_timeout(Some(timeout))
                .map_err(|e| e.to_string())?;
            s.send_to(
                &dns::query(0x4c42, dns::CANARY_NAME, dns::TYPE_A),
                (dns::CANARY_ADDRESS, 53),
            )
            .map_err(|e| format!("DNS canary: {e}"))?;
            if let Ok(n) = s.recv(&mut b) {
                answer = Some(n);
                used = used.max(attempt);
                break;
            }
        }
        let n = answer.ok_or(format!("DNS canary: no answer ({tries} tries)"))?;
        let a = dns::answer(&b[..n]).ok_or("DNS canary: not an answer")?;
        if a.addresses != [IpAddr::V4(dns::CANARY_ADDRESS)] {
            return Err("DNS canary: answered by someone other than the gate".into());
        }
        // other UDP (QUIC) is refused
        let u = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
        u.set_read_timeout(Some(Duration::from_millis(300)))
            .map_err(|e| e.to_string())?;
        u.connect((dns::CANARY_ADDRESS, 443))
            .map_err(|e| e.to_string())?;
        let sent = u.send(b"quic?");
        if sent.is_ok() && u.recv(&mut b).is_ok() {
            return Err("UDP other than DNS got an answer".into());
        }
    }
    let mut out = std::io::stdout();
    if used > 1 {
        let _ = writeln!(out, "probe {want}: ok ({used} tries)");
        return Ok(());
    }
    let mut out = std::io::stdout();
    let _ = writeln!(out, "probe {want}: ok");
    Ok(())
}
