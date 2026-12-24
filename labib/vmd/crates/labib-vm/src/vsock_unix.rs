// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The vsock link as Cloud Hypervisor presents it, shared by every
//! hypervisor whose process offers it as Unix sockets in a folder: Cloud
//! Hypervisor itself (Linux) and the `labib-vz` helper (macOS) speak the
//! same two conventions.
//!
//! * **Host to machine**: connect to `<run>/vsock.sock`, send
//!   `CONNECT <port>\n`, read `OK <n>\n`; the stream is then the
//!   connection to that port in the machine.
//! * **Machine to host**: the hypervisor connects to
//!   `<run>/vsock.sock_<port>` when the machine connects to host port
//!   `<port>`; the host listens there.

use crate::hypervisor::{Duplex, Listener, UnixListenerPoll};
use std::io::{self, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The folder's socket the host connects to.
pub fn socket_path(run: &Path) -> PathBuf {
    run.join("vsock.sock")
}

/// The socket the host listens on for the machine's connections to `port`.
pub fn listen_path(run: &Path, port: u32) -> PathBuf {
    run.join(format!("vsock.sock_{port}"))
}

/// A stream to `port` in the machine, through the hypervisor's vsock
/// socket (`CONNECT <port>` / `OK <n>`).
pub fn connect(vsock: &Path, port: u32, timeout: Duration) -> io::Result<UnixStream> {
    let mut s = UnixStream::connect(vsock)?;
    s.set_read_timeout(Some(timeout))?;
    s.set_write_timeout(Some(timeout))?;
    s.write_all(format!("CONNECT {port}\n").as_bytes())?;
    let mut line = Vec::new();
    let mut byte = [0u8; 1];
    loop {
        if s.read(&mut byte)? == 0 {
            return Err(io::Error::new(
                io::ErrorKind::ConnectionRefused,
                "the machine did not answer on that port",
            ));
        }
        if byte[0] == b'\n' {
            break;
        }
        line.push(byte[0]);
        if line.len() > 64 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "a long vsock answer",
            ));
        }
    }
    if !line.starts_with(b"OK ") {
        return Err(io::Error::new(
            io::ErrorKind::ConnectionRefused,
            "the machine refused the connection",
        ));
    }
    Ok(s)
}

/// Listens for the machine's connections to host `port`.
pub fn listen(run: &Path, port: u32) -> io::Result<Box<dyn Listener>> {
    let path = listen_path(run, port);
    let _ = std::fs::remove_file(&path);
    Ok(Box::new(UnixListenerPoll(UnixListener::bind(path)?)))
}

/// The same, boxed as the trait wants it.
pub fn connect_boxed(vsock: &Path, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>> {
    Ok(Box::new(connect(vsock, port, timeout)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufRead;

    #[test]
    fn connect_speaks_the_connect_line_and_reads_ok() {
        let tmp = tempfile::tempdir().unwrap();
        let sock = socket_path(tmp.path());
        let server = UnixListener::bind(&sock).unwrap();
        let t = std::thread::spawn(move || {
            // each answer in one write: the client hangs up at a refusal, and a second write could come after that
            for answer in ["OK 1073741824\nafter", "ERR no\nafter"] {
                let (mut conn, _) = server.accept().unwrap();
                let mut line = String::new();
                std::io::BufReader::new(conn.try_clone().unwrap())
                    .read_line(&mut line)
                    .unwrap();
                assert_eq!(line, "CONNECT 5100\n");
                conn.write_all(answer.as_bytes()).unwrap();
            }
        });
        let mut s = connect(&sock, 5100, Duration::from_secs(5)).unwrap();
        let mut rest = [0u8; 5];
        s.read_exact(&mut rest).unwrap();
        assert_eq!(&rest, b"after");
        let err = connect(&sock, 5100, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::ConnectionRefused);
        t.join().unwrap();
    }

    #[test]
    fn listening_sockets_are_named_after_the_port() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(
            listen_path(tmp.path(), 5200),
            tmp.path().join("vsock.sock_5200")
        );
        let listener = listen(tmp.path(), 5200).unwrap();
        assert!(listener.try_accept().unwrap().is_none());
        let mut c = UnixStream::connect(listen_path(tmp.path(), 5200)).unwrap();
        c.write_all(b"x").unwrap();
        let mut got = None;
        for _ in 0..100 {
            got = listener.try_accept().unwrap();
            if got.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(got.is_some());
    }
}
