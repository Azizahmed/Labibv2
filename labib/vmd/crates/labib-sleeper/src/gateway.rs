//! Labib's own port while it rests: the first device that asks for Labib there (a phone on the Wi-Fi or Tailscale,
//! another of the person's computers) wakes it. The connection is closed at once; the device's client reconnects by
//! itself (packages/client `GatewayClient`: backoff up to 15 s) and finds Labib there. Only an address the gateway
//! itself would let in counts (`settings.gateway.bind` and `allowLan`), and only a request for one of the gateway's own
//! paths (`wakes_for`: its WebSocket, the end-to-end channel, the API, files and pages): a bare connect or a `GET /`
//! (a port scan, a local tool looking at what listens; seen in the real run) doesn't start Labib.

use std::io::{ErrorKind, Read};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, TcpListener};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::{Duration, Instant};

use crate::plan::Gateway;
use crate::{log, Event};

/// Whether a connection from `ip` would reach Labib's gateway (an approximation of its peer policy, gateway.ts).
pub fn admitted(ip: IpAddr, allow: &str, allow_lan: bool) -> bool {
    let ip = canonical(ip);
    if ip.is_loopback() {
        return true;
    }
    match allow {
        "all" => true,
        "loopback" => false,
        // tailscale (the default): the tailnet, and with allowLan the local network
        _ => tailnet(ip) || (allow_lan && local(ip)),
    }
}

/// An IPv4 address that came in on the IPv6 socket (`::ffff:a.b.c.d`) as itself.
pub fn canonical(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(IpAddr::V6(v6)),
        v4 => v4,
    }
}

/// Whether an HTTP request line is for Labib's gateway: its WebSocket (`/ws`), the end-to-end channel (`/secure`),
/// the API (`/api/...`: pairing, health, uploads), files and pages. The query (a token) is never logged.
pub fn wakes_for(request_line: &str) -> bool {
    let mut parts = request_line.split(' ');
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else { return false };
    if !matches!(method, "GET" | "POST" | "PUT" | "HEAD" | "OPTIONS") || !parts.next().is_some_and(|v| v.starts_with("HTTP/")) { return false }
    let path = target.split('?').next().unwrap_or("");
    path == "/ws" || path == "/secure" || ["/api/", "/files/", "/pages/", "/cloud-pages/"].iter().any(|p| path.starts_with(p))
}

fn tailnet(ip: IpAddr) -> bool {
    match ip {
        // 100.64.0.0/10
        IpAddr::V4(v4) => {
            let o = v4.octets();
            o[0] == 100 && (o[1] & 0xC0) == 64
        }
        // fd7a:115c:a1e0::/48
        IpAddr::V6(v6) => {
            let s = v6.segments();
            s[0] == 0xfd7a && s[1] == 0x115c && s[2] == 0xa1e0
        }
    }
}

fn local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            let s0 = v6.segments()[0];
            // fc00::/7 (unique local), fe80::/10 (link local)
            (s0 & 0xfe00) == 0xfc00 || (s0 & 0xffc0) == 0xfe80
        }
    }
}

/// Binds the port on every address (`[::]`, which takes IPv4 too on Linux; else `0.0.0.0`), trying again while Labib
/// lets go of it.
pub fn bind(port: u16, wait: Duration) -> std::io::Result<TcpListener> {
    let start = Instant::now();
    loop {
        let r = TcpListener::bind((Ipv6Addr::UNSPECIFIED, port)).or_else(|e| {
            if e.kind() == ErrorKind::AddrInUse { Err(e) } else { TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)) }
        });
        match r {
            Ok(l) => return Ok(l),
            Err(e) if e.kind() == ErrorKind::AddrInUse && start.elapsed() < wait => thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(e),
        }
    }
}

/// Listens until the process ends; the first admitted connection sends `Event::Wake`.
pub fn spawn(g: Gateway, tx: Sender<Event>) {
    let _ = thread::Builder::new().name("gateway".into()).stack_size(128 * 1024).spawn(move || {
        let listener = match bind(g.port, Duration::from_millis(g.bind_wait_ms)) {
            Ok(l) => l,
            Err(e) => {
                log(&format!("gateway: can't listen on port {}: {e}; devices on this network won't wake Labib", g.port));
                return;
            }
        };
        log(&format!("gateway: listening on port {} ({})", g.port, g.allow));
        for conn in listener.incoming() {
            let Ok(mut stream) = conn else { continue };
            let Ok(peer) = stream.peer_addr() else { continue };
            let ip = canonical(peer.ip());
            if !admitted(ip, &g.allow, g.allow_lan) {
                log(&format!("gateway: ignored a connection from {ip} (not let in by bind {})", g.allow));
                continue;
            }
            // the request line, read on a thread of its own so a silent connection holds nobody up
            let tx = tx.clone();
            let _ = thread::Builder::new().name("gateway conn".into()).stack_size(64 * 1024).spawn(move || {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let mut buf = [0u8; 512];
                let mut n = 0;
                while n < buf.len() {
                    match stream.read(&mut buf[n..]) {
                        Ok(0) | Err(_) => break,
                        Ok(k) => { n += k; if buf[..n].contains(&b'\n') { break } }
                    }
                }
                let line = String::from_utf8_lossy(&buf[..n]).lines().next().unwrap_or("").to_string();
                drop(stream);
                if wakes_for(&line) {
                    let path = line.split(' ').nth(1).unwrap_or("").split('?').next().unwrap_or("");
                    let _ = tx.send(Event::Wake(format!("a device asked for {path} from {ip}")));
                } else {
                    log(&format!("gateway: ignored {:?} from {ip}", line.chars().take(60).collect::<String>()));
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr { s.parse().unwrap() }

    #[test]
    fn loopback_is_always_let_in() {
        for allow in ["all", "tailscale", "loopback"] {
            assert!(admitted(ip("127.0.0.1"), allow, false));
            assert!(admitted(ip("::1"), allow, false));
            assert!(admitted(ip("::ffff:127.0.0.1"), allow, false));
        }
    }

    #[test]
    fn tailscale_lets_in_the_tailnet_and_with_allow_lan_the_local_network() {
        assert!(admitted(ip("100.101.102.103"), "tailscale", false));
        assert!(admitted(ip("fd7a:115c:a1e0::1"), "tailscale", false));
        assert!(!admitted(ip("192.168.1.20"), "tailscale", false));
        assert!(admitted(ip("192.168.1.20"), "tailscale", true));
        assert!(admitted(ip("::ffff:10.0.0.5"), "tailscale", true));
        assert!(admitted(ip("fe80::1"), "tailscale", true));
        assert!(!admitted(ip("8.8.8.8"), "tailscale", true));
        assert!(!admitted(ip("100.200.0.1"), "tailscale", true));
    }

    #[test]
    fn only_the_gateways_own_paths_wake_it() {
        assert!(wakes_for("GET /ws?token=abc HTTP/1.1"));
        assert!(wakes_for("GET /secure HTTP/1.1"));
        assert!(wakes_for("GET /api/health HTTP/1.1"));
        assert!(wakes_for("POST /api/pair HTTP/1.1"));
        assert!(wakes_for("GET /files/f_1 HTTP/1.1"));
        assert!(!wakes_for("GET / HTTP/1.1"));
        assert!(!wakes_for("GET /favicon.ico HTTP/1.1"));
        assert!(!wakes_for(""));
        assert!(!wakes_for("SSH-2.0-OpenSSH_9.6"));
        assert!(!wakes_for("GET /ws"));
    }

    #[test]
    fn loopback_bind_keeps_everyone_else_out_and_all_lets_everyone_in() {
        assert!(!admitted(ip("192.168.1.20"), "loopback", true));
        assert!(admitted(ip("8.8.8.8"), "all", false));
    }
}
