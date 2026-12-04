// Network hold spike tool (phase 0). std only, built with plain rustc, no crates:
//   rustc -O --edition 2021 -o nhs nhs.rs
//
//   nhs egress   <ports> <report|splice>   transparent egress stub: reads SO_ORIGINAL_DST
//                                          (IPv4 and IPv6), reports or splices to it
//   nhs upstream <addr>...                 test upstream: PING, SRC <n>, SINK
//   nhs ping     <addr> <count>            sequential connections, PING/PONG each
//   nhs src      <addr> <bytes>            download <bytes> from upstream, print MB/s
//   nhs sink     <addr> <bytes>            upload <bytes> to upstream, print MB/s
//   nhs whoami   <addr>                    connect, print the first line the peer sends
//   nhs open     <addr> <n> <secs>         hold <n> idle connections open for <secs>
//
// <ports> is "3200" or "3200-3203". Nothing here reads or logs payload bytes.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::os::fd::AsRawFd;
use std::time::Instant;

extern "C" {
    fn getsockopt(fd: i32, level: i32, name: i32, val: *mut u8, len: *mut u32) -> i32;
}

const SOL_IP: i32 = 0;
const SOL_IPV6: i32 = 41;
const SO_ORIGINAL_DST: i32 = 80; // also IP6T_SO_ORIGINAL_DST

fn original_dst(s: &TcpStream) -> Result<SocketAddr, String> {
    let fd = s.as_raw_fd();
    let mut buf = [0u8; 128];
    let mut len: u32 = buf.len() as u32;
    let local_v6 = matches!(s.local_addr(), Ok(SocketAddr::V6(_)));
    let (level, what) = if local_v6 { (SOL_IPV6, "IP6T_SO_ORIGINAL_DST") } else { (SOL_IP, "SO_ORIGINAL_DST") };
    let rc = unsafe { getsockopt(fd, level, SO_ORIGINAL_DST, buf.as_mut_ptr(), &mut len) };
    if rc != 0 {
        return Err(format!("{} failed: {}", what, std::io::Error::last_os_error()));
    }
    let family = u16::from_ne_bytes([buf[0], buf[1]]);
    let port = u16::from_be_bytes([buf[2], buf[3]]);
    match family {
        2 => Ok(SocketAddr::new(IpAddr::V4(Ipv4Addr::new(buf[4], buf[5], buf[6], buf[7])), port)),
        10 => {
            let mut a = [0u8; 16];
            a.copy_from_slice(&buf[8..24]);
            Ok(SocketAddr::new(IpAddr::V6(Ipv6Addr::from(a)), port))
        }
        f => Err(format!("unknown family {}", f)),
    }
}

fn parse_ports(s: &str) -> Vec<u16> {
    match s.split_once('-') {
        Some((a, b)) => (a.parse().unwrap()..=b.parse().unwrap()).collect(),
        None => vec![s.parse().unwrap()],
    }
}

// The egress stub's copy buffer and thread stack. Small on purpose: memory at many open
// connections is one of the §6.1 budgets. The real egress would be async, not a thread pair.
const PIPE_BUF: usize = 64 * 1024;
const STACK: usize = 128 * 1024;

fn spawn_small<F: FnOnce() + Send + 'static>(f: F) -> std::thread::JoinHandle<()> {
    std::thread::Builder::new().stack_size(STACK).spawn(f).expect("spawn")
}

fn pipe(mut from: TcpStream, mut to: TcpStream) {
    let mut buf = vec![0u8; PIPE_BUF];
    loop {
        match from.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if to.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
        }
    }
    let _ = to.shutdown(Shutdown::Write);
}

fn egress(ports: &str, mode: &str) {
    let mut handles = vec![];
    for port in parse_ports(ports) {
        for bind in ["127.0.0.1", "::1"] {
            let mode = mode.to_string();
            let addr: SocketAddr = SocketAddr::new(bind.parse().unwrap(), port);
            let l = match TcpListener::bind(addr) {
                Ok(l) => l,
                Err(e) => {
                    eprintln!("egress: bind {} failed: {}", addr, e);
                    continue;
                }
            };
            handles.push(std::thread::spawn(move || {
                for c in l.incoming() {
                    let Ok(c) = c else { continue };
                    let mode = mode.clone();
                    spawn_small(move || handle(c, port, &mode));
                }
            }));
        }
    }
    eprintln!("egress: listening on {} ({})", ports, mode);
    for h in handles {
        let _ = h.join();
    }
}

fn handle(mut c: TcpStream, port: u16, mode: &str) {
    let _ = c.set_nodelay(true);
    let orig = original_dst(&c);
    if mode == "report" {
        let line = match &orig {
            Ok(a) => format!("EGRESS port={} orig={}\n", port, a),
            Err(e) => format!("EGRESS port={} orig=ERR {}\n", port, e),
        };
        let _ = c.write_all(line.as_bytes());
        return;
    }
    let Ok(dst) = orig else {
        return;
    };
    let Ok(up) = TcpStream::connect(dst) else {
        return;
    };
    let _ = up.set_nodelay(true);
    let (c2, up2) = (c.try_clone().unwrap(), up.try_clone().unwrap());
    let t = spawn_small(move || pipe(c2, up2));
    pipe(up, c);
    let _ = t.join();
}

fn upstream(addrs: &[String]) {
    let mut hs = vec![];
    for a in addrs {
        let l = TcpListener::bind(a.as_str()).unwrap_or_else(|e| panic!("bind {}: {}", a, e));
        let me = a.clone();
        hs.push(std::thread::spawn(move || {
            for c in l.incoming() {
                let Ok(c) = c else { continue };
                let me = me.clone();
                std::thread::spawn(move || serve(c, &me));
            }
        }));
    }
    eprintln!("upstream: listening on {:?}", addrs);
    for h in hs {
        let _ = h.join();
    }
}

fn serve(c: TcpStream, me: &str) {
    let _ = c.set_nodelay(true);
    let peer = c.peer_addr().map(|p| p.to_string()).unwrap_or_default();
    let mut r = BufReader::new(c.try_clone().unwrap());
    let mut w = c;
    let mut line = String::new();
    if r.read_line(&mut line).is_err() {
        return;
    }
    let line = line.trim();
    if line == "PING" {
        let _ = w.write_all(format!("PONG from={} at={}\n", peer, me).as_bytes());
    } else if let Some(n) = line.strip_prefix("SRC ") {
        let mut left: u64 = n.parse().unwrap_or(0);
        let buf = vec![0x5au8; 256 * 1024];
        while left > 0 {
            let k = left.min(buf.len() as u64) as usize;
            if w.write_all(&buf[..k]).is_err() {
                break;
            }
            left -= k as u64;
        }
    } else if line == "SINK" {
        let mut total: u64 = 0;
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            match r.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => total += n as u64,
            }
        }
        let _ = w.write_all(format!("GOT {}\n", total).as_bytes());
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(|s| s.as_str()) {
        Some("egress") => egress(&args[2], &args[3]),
        Some("upstream") => upstream(&args[2..]),
        Some("whoami") => {
            match TcpStream::connect(args[2].as_str()) {
                Ok(c) => {
                    let mut c = c;
                    let _ = c.write_all(b"PING\n");
                    let mut s = String::new();
                    let _ = BufReader::new(c).read_line(&mut s);
                    print!("{}", if s.is_empty() { "EMPTY\n".to_string() } else { s });
                }
                Err(e) => println!("CONNECT-ERR {}", e),
            }
        }
        Some("open") => {
            let n: usize = args[3].parse().unwrap();
            let secs: u64 = args[4].parse().unwrap();
            let mut keep = Vec::with_capacity(n);
            for _ in 0..n {
                match TcpStream::connect(args[2].as_str()) {
                    Ok(c) => keep.push(c),
                    Err(e) => {
                        println!("open: failed after {}: {}", keep.len(), e);
                        break;
                    }
                }
            }
            println!("open: {} connections held", keep.len());
            std::thread::sleep(std::time::Duration::from_secs(secs));
        }
        Some("ping") => {
            let n: u32 = args[3].parse().unwrap();
            let t = Instant::now();
            let mut ok = 0;
            for _ in 0..n {
                if let Ok(mut c) = TcpStream::connect(args[2].as_str()) {
                    let _ = c.set_nodelay(true);
                    let _ = c.write_all(b"PING\n");
                    let mut s = String::new();
                    let _ = BufReader::new(c).read_line(&mut s);
                    if s.starts_with("PONG") || s.starts_with("EGRESS") {
                        ok += 1;
                    }
                }
            }
            let us = t.elapsed().as_secs_f64() * 1e6 / n as f64;
            println!("ping ok={}/{} per_conn_us={:.0}", ok, n, us);
        }
        Some("src") => {
            let n: u64 = args[3].parse().unwrap();
            let t = Instant::now();
            let mut c = TcpStream::connect(args[2].as_str()).expect("connect");
            c.write_all(format!("SRC {}\n", n).as_bytes()).unwrap();
            let mut buf = vec![0u8; 256 * 1024];
            let mut got: u64 = 0;
            loop {
                match c.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(k) => got += k as u64,
                }
            }
            let s = t.elapsed().as_secs_f64();
            println!("src bytes={} secs={:.3} MBps={:.1}", got, s, got as f64 / s / 1e6);
        }
        Some("sink") => {
            let n: u64 = args[3].parse().unwrap();
            let t = Instant::now();
            let mut c = TcpStream::connect(args[2].as_str()).expect("connect");
            c.write_all(b"SINK\n").unwrap();
            let buf = vec![0xa5u8; 256 * 1024];
            let mut left = n;
            while left > 0 {
                let k = left.min(buf.len() as u64) as usize;
                c.write_all(&buf[..k]).unwrap();
                left -= k as u64;
            }
            c.shutdown(Shutdown::Write).unwrap();
            let mut s = String::new();
            let _ = BufReader::new(c).read_line(&mut s);
            let secs = t.elapsed().as_secs_f64();
            println!("sink bytes={} secs={:.3} MBps={:.1} reply={}", n, secs, n as f64 / secs / 1e6, s.trim());
        }
        _ => eprintln!("usage: see the header of nhs.rs"),
    }
}
