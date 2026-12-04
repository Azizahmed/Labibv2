// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The strict host reader shared by the local computer's door and the egress.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// The host as a program named it, lower case, if it is one plain host: a
/// name of letters, digits and hyphens in dot-separated labels, an IPv4
/// address, or an IPv6 address in brackets.
pub fn plain_host(host: &str) -> Option<String> {
    let h = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
    if h.is_empty() || h.len() > 253 {
        return None;
    }
    if let Some(inner) = h.strip_prefix('[').and_then(|r| r.strip_suffix(']')) {
        return inner.parse::<Ipv6Addr>().ok().map(|_| h.clone());
    }
    if h.parse::<Ipv4Addr>().is_ok() {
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

/// A plain host's address when it is an address literal (`10.0.0.1`, `[::1]`).
pub fn host_address(plain: &str) -> Option<IpAddr> {
    let inner = plain
        .strip_prefix('[')
        .and_then(|r| r.strip_suffix(']'))
        .unwrap_or(plain);
    inner.parse().ok()
}

/// `host:port` (`[v6]:port` for IPv6) split, the host read by [`plain_host`].
pub fn host_port(s: &str) -> Option<(String, u16)> {
    let (h, p) = if s.starts_with('[') {
        let end = s.find(']')?;
        (&s[..=end], s[end + 1..].strip_prefix(':')?)
    } else {
        s.rsplit_once(':')?
    };
    let port: u16 = p.parse().ok().filter(|p| *p != 0)?;
    if !p.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some((plain_host(h)?, port))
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

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn host_and_port() {
        assert_eq!(
            host_port("Api.GitHub.com:443"),
            Some(("api.github.com".into(), 443))
        );
        assert_eq!(host_port("[::1]:8080"), Some(("[::1]".into(), 8080)));
        assert_eq!(host_address("[::1]"), Some("::1".parse().unwrap()));
        assert_eq!(host_address("10.0.0.1"), Some("10.0.0.1".parse().unwrap()));
        assert_eq!(host_address("a.com"), None);
        for bad in [
            "a.com",
            "a.com:",
            "a.com:0",
            "a.com:+1",
            "a.com:99999",
            "::1:80",
            "a b:80",
            "[::1]80",
        ] {
            assert_eq!(host_port(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn local_addresses_are_told_from_public_ones() {
        for local in [
            "127.0.0.1",
            "10.1.2.3",
            "192.168.0.9",
            "169.254.1.1",
            "100.64.0.1",
            "::1",
            "fd00::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(is_local_address(local.parse().unwrap()), "{local}");
        }
        for public in ["8.8.8.8", "151.101.1.1", "2606:4700::1111"] {
            assert!(!is_local_address(public.parse().unwrap()), "{public}");
        }
    }
}
