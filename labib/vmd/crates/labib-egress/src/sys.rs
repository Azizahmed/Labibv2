// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The two socket calls the egress needs that the standard library lacks:
//! where a redirected connection was going, and a close that resets.

use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::os::fd::AsRawFd;

/// `SO_ORIGINAL_DST` (IPv4) and `IP6T_SO_ORIGINAL_DST` (IPv6) share a number.
const SO_ORIGINAL_DST: libc::c_int = 80;

/// Where a connection iptables REDIRECTed here was going. On a connection
/// made straight to the egress's port (the explicit proxy), this is the
/// listener's own address, or an error where no translation was recorded.
pub fn original_dst(s: &impl AsRawFd, local: SocketAddr) -> io::Result<SocketAddr> {
    let fd = s.as_raw_fd();
    if local.is_ipv4() {
        let mut a: libc::sockaddr_in = unsafe { std::mem::zeroed() };
        let mut len = std::mem::size_of::<libc::sockaddr_in>() as libc::socklen_t;
        // SAFETY: `a` is a sockaddr_in and `len` its size; the kernel writes at most that.
        let rc = unsafe {
            libc::getsockopt(
                fd,
                libc::SOL_IP,
                SO_ORIGINAL_DST,
                (&mut a as *mut libc::sockaddr_in).cast(),
                &mut len,
            )
        };
        if rc != 0 {
            return Err(io::Error::last_os_error());
        }
        let ip = Ipv4Addr::from(u32::from_be(a.sin_addr.s_addr));
        Ok(SocketAddr::new(IpAddr::V4(ip), u16::from_be(a.sin_port)))
    } else {
        let mut a: libc::sockaddr_in6 = unsafe { std::mem::zeroed() };
        let mut len = std::mem::size_of::<libc::sockaddr_in6>() as libc::socklen_t;
        // SAFETY: as above, for sockaddr_in6.
        let rc = unsafe {
            libc::getsockopt(
                fd,
                libc::SOL_IPV6,
                SO_ORIGINAL_DST,
                (&mut a as *mut libc::sockaddr_in6).cast(),
                &mut len,
            )
        };
        if rc != 0 {
            return Err(io::Error::last_os_error());
        }
        let ip = Ipv6Addr::from(a.sin6_addr.s6_addr);
        let ip = ip
            .to_ipv4_mapped()
            .map(IpAddr::V4)
            .unwrap_or(IpAddr::V6(ip));
        Ok(SocketAddr::new(ip, u16::from_be(a.sin6_port)))
    }
}

/// Makes the coming close a TCP reset: what a transparent TLS program sees
/// when the person pressed Undo.
pub fn reset_on_close(s: &impl AsRawFd) {
    let l = libc::linger {
        l_onoff: 1,
        l_linger: 0,
    };
    // SAFETY: a valid fd and a linger struct of the right size.
    unsafe {
        libc::setsockopt(
            s.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_LINGER,
            (&l as *const libc::linger).cast(),
            std::mem::size_of::<libc::linger>() as libc::socklen_t,
        );
    }
}

/// Whether the program at the other end of a connection has hung up (sent
/// its FIN, or reset it), from the socket's TCP state: works while unread
/// bytes of its still wait, which a read or a peek would see first.
pub fn peer_gone(fd: std::os::fd::RawFd) -> bool {
    // SAFETY: tcp_info is plain data; the kernel writes at most `len` bytes into it.
    let mut info: libc::tcp_info = unsafe { std::mem::zeroed() };
    let mut len = std::mem::size_of::<libc::tcp_info>() as libc::socklen_t;
    let rc = unsafe {
        libc::getsockopt(
            fd,
            libc::IPPROTO_TCP,
            libc::TCP_INFO,
            (&mut info as *mut libc::tcp_info).cast(),
            &mut len,
        )
    };
    // 1 is TCP_ESTABLISHED; anything else (CLOSE_WAIT after the program's FIN, CLOSE after a reset) is gone
    rc != 0 || info.tcpi_state != 1
}
