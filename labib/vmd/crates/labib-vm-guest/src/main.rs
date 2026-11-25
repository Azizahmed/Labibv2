// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! `labib-vm-guest`: Labib's helper inside the agents' computer
//! (`docs/contracts/computer.md` §3).
//!
//! `labib-vm-guest serve` is the service (as root, started by systemd): it
//! listens on vsock for the host, starts a virtual screen (TigerVNC's
//! `Xvnc` and an Xfce session) per agent and relays its VNC stream, runs
//! commands as the machine's user with a time limit and capped output,
//! lists, reads and writes files under `/workspace`, installs packages, and
//! is the machine's only way out: an HTTP proxy on 127.0.0.1:3128 whose
//! every connection goes to the host's door over vsock, where Labib decides
//! it.
//!
//! `list`, `read`, `write` are the same program run as the machine's user
//! by the service, so files are only ever touched with that user's rights.

use labib_vm_guest::proto::{
    self, DoorOpen, Entry, HELPER_PORT, MAX_ENTRIES, Open, Purpose, Reply, Request, Response,
};
use labib_vm_guest::vsock::{HOST_CID, VsockListener, VsockStream};
use std::collections::HashMap;
use std::io::{self, BufRead, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitCode, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const PATH: &str = "/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/usr/sbin:/sbin";
const PROXY_URL: &str = "http://127.0.0.1:3128";
const MAX_HEAD: usize = 16 * 1024;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match words.as_slice() {
        [] | ["serve"] => serve(),
        ["version"] => {
            println!("labib-vm-guest {VERSION} protocol {}", proto::VERSION);
            Ok(())
        }
        ["list", path] => user_list(path),
        ["read", path, max] => match max.parse::<u64>() {
            Ok(max) => user_read(path, max),
            Err(_) => Err("the size is not a number".into()),
        },
        ["write", path, size] => match size.parse::<u64>() {
            Ok(size) => user_write(path, size),
            Err(_) => Err("the size is not a number".into()),
        },
        _ => Err("usage: labib-vm-guest [serve|version|list|read|write]".into()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(2)
        }
    }
}

// ---------------------------------------------------------------------
// The machine's user.

#[derive(Clone, Debug)]
struct User {
    uid: u32,
    gid: u32,
    home: PathBuf,
}

fn user() -> Result<User, String> {
    let passwd = std::fs::read_to_string("/etc/passwd").map_err(|e| e.to_string())?;
    for line in passwd.lines() {
        let f: Vec<&str> = line.split(':').collect();
        if f.len() >= 7 && f[0] == proto::USER {
            return Ok(User {
                uid: f[2].parse().map_err(|_| "bad uid")?,
                gid: f[3].parse().map_err(|_| "bad gid")?,
                home: PathBuf::from(f[5]),
            });
        }
    }
    Err(format!("the machine has no user {}", proto::USER))
}

/// A command run as the machine's user, in a session of its own (so a time
/// limit stops everything it started), with a clean environment.
fn as_user(program: &str, u: &User, display: Option<u16>) -> Command {
    let mut cmd = Command::new(program);
    cmd.env_clear()
        .env("HOME", &u.home)
        .env("USER", proto::USER)
        .env("LOGNAME", proto::USER)
        .env("SHELL", "/bin/bash")
        .env("PATH", PATH)
        .env("LANG", "C.UTF-8")
        .env("XDG_RUNTIME_DIR", format!("/run/user/{}", u.uid))
        .env("http_proxy", PROXY_URL)
        .env("https_proxy", PROXY_URL)
        .env("HTTP_PROXY", PROXY_URL)
        .env("HTTPS_PROXY", PROXY_URL)
        .env("no_proxy", "localhost,127.0.0.1,::1")
        .current_dir(if Path::new(proto::WORKSPACE).is_dir() {
            Path::new(proto::WORKSPACE)
        } else {
            u.home.as_path()
        })
        // std drops every supplementary group when root changes the user.
        .uid(u.uid)
        .gid(u.gid);
    if let Some(d) = display {
        cmd.env("DISPLAY", format!(":{d}"));
    }
    // SAFETY: setsid is async-signal-safe.
    unsafe {
        cmd.pre_exec(|| {
            if libc::setsid() < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    cmd
}

fn kill_group(child: &Child) {
    // SAFETY: signalling the child's own session group (setsid made it
    // the leader).
    unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
}

// ---------------------------------------------------------------------
// The service.

struct Screen {
    server: Child,
    session: Child,
}

#[derive(Default)]
struct State {
    screens: Mutex<HashMap<u16, Screen>>,
}

fn serve() -> Result<(), String> {
    // SAFETY: a plain query.
    if unsafe { libc::geteuid() } != 0 {
        return Err("labib-vm-guest serve runs as root (it is a system service)".into());
    }
    let u = user()?;
    prepare(&u);
    thread::spawn(|| {
        if let Err(e) = proxy() {
            eprintln!("labib-vm-guest: the door's proxy stopped: {e}");
        }
    });
    let listener = VsockListener::bind(HELPER_PORT).map_err(|e| format!("vsock: {e}"))?;
    eprintln!("labib-vm-guest {VERSION}: listening on vsock port {HELPER_PORT}");
    let state = Arc::new(State::default());
    loop {
        let (conn, cid) = match listener.accept() {
            Ok(c) => c,
            Err(e) => {
                eprintln!("labib-vm-guest: accept: {e}");
                thread::sleep(Duration::from_millis(200));
                continue;
            }
        };
        // Only the host may talk to the helper (not a program in the
        // machine through vsock's loopback).
        if cid != HOST_CID {
            eprintln!("labib-vm-guest: refused a connection from cid {cid}");
            continue;
        }
        let state = state.clone();
        let u = u.clone();
        thread::spawn(move || {
            if let Err(e) = connection(conn, &state, &u) {
                eprintln!("labib-vm-guest: {e}");
            }
        });
    }
}

/// Makes the door the machine's way out, and the folders agents use.
fn prepare(u: &User) {
    let files = [
        (
            "/etc/apt/apt.conf.d/90labib-door",
            format!(
                "Acquire::http::Proxy \"{PROXY_URL}/\";\nAcquire::https::Proxy \"{PROXY_URL}/\";\n"
            ),
        ),
        (
            "/etc/profile.d/labib-door.sh",
            format!(
                "export http_proxy={PROXY_URL} https_proxy={PROXY_URL} HTTP_PROXY={PROXY_URL} HTTPS_PROXY={PROXY_URL} no_proxy=localhost,127.0.0.1,::1\n"
            ),
        ),
    ];
    for (path, text) in files {
        if let Err(e) = std::fs::write(path, text) {
            eprintln!("labib-vm-guest: {path}: {e}");
        }
    }
    let env = Path::new("/etc/environment");
    let current = std::fs::read_to_string(env).unwrap_or_default();
    if !current.contains("labib-door") {
        let mut text = current;
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&format!(
            "# labib-door\nhttp_proxy={PROXY_URL}\nhttps_proxy={PROXY_URL}\nHTTP_PROXY={PROXY_URL}\nHTTPS_PROXY={PROXY_URL}\nno_proxy=localhost,127.0.0.1,::1\n"
        ));
        let _ = std::fs::write(env, text);
    }
    for dir in [
        PathBuf::from(proto::WORKSPACE),
        PathBuf::from(format!("/run/user/{}", u.uid)),
    ] {
        let _ = std::fs::create_dir_all(&dir);
        let c = std::ffi::CString::new(dir.as_os_str().as_encoded_bytes()).unwrap_or_default();
        // SAFETY: a valid C string; the result is not needed.
        unsafe { libc::chown(c.as_ptr(), u.uid, u.gid) };
    }
    let run = format!("/run/user/{}", u.uid);
    let _ = std::fs::set_permissions(&run, std::os::unix::fs::PermissionsExt::from_mode(0o700));
}

fn connection(mut conn: VsockStream, state: &State, u: &User) -> Result<(), String> {
    let open: Open = proto::read_json(&mut conn).map_err(|e| e.to_string())?;
    if open.v != proto::VERSION {
        let _ = proto::write_json(
            &mut conn,
            &Reply::Refused {
                message: format!("this helper speaks version {}", proto::VERSION),
            },
        );
        return Ok(());
    }
    match open.purpose {
        Purpose::Control => {
            proto::write_json(&mut conn, &Reply::Ready).map_err(|e| e.to_string())?;
            loop {
                let request: Request = match proto::read_json(&mut conn) {
                    Ok(r) => r,
                    Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
                    Err(e) => return Err(e.to_string()),
                };
                let response = answer(request, state, u);
                proto::write_json(&mut conn, &response).map_err(|e| e.to_string())?;
            }
        }
        Purpose::Screen { display } => {
            let running = state
                .screens
                .lock()
                .map(|s| s.contains_key(&display))
                .unwrap_or(false);
            if !running {
                return refuse(&mut conn, "that screen is not running");
            }
            let tcp = match TcpStream::connect(("127.0.0.1", 5900 + display)) {
                Ok(t) => t,
                Err(e) => return refuse(&mut conn, &format!("the screen did not answer: {e}")),
            };
            proto::write_json(&mut conn, &Reply::Ready).map_err(|e| e.to_string())?;
            splice(conn, tcp);
            Ok(())
        }
        Purpose::ReadFile { path, max } => {
            if !proto::workspace_path_ok(&path) {
                return refuse(&mut conn, "only files under /workspace");
            }
            let mut child = match as_user(&self_path(), u, None)
                .args(["read", &path, &max.to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
            {
                Ok(c) => c,
                Err(e) => return refuse(&mut conn, &e.to_string()),
            };
            let mut out = child.stdout.take().ok_or("no output")?;
            let mut size = [0u8; 8];
            if out.read_exact(&mut size).is_err() {
                let message = child_error(&mut child);
                return refuse(&mut conn, &message);
            }
            let size = u64::from_be_bytes(size);
            proto::write_json(&mut conn, &Reply::FileHead { size }).map_err(|e| e.to_string())?;
            proto::send_data(&mut out, &mut conn, max.min(size)).map_err(|e| e.to_string())?;
            let _ = child.wait();
            Ok(())
        }
        Purpose::WriteFile { path, size } => {
            if !proto::workspace_path_ok(&path) {
                return refuse(&mut conn, "only files under /workspace");
            }
            let mut child = match as_user(&self_path(), u, None)
                .args(["write", &path, &size.to_string()])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
            {
                Ok(c) => c,
                Err(e) => return refuse(&mut conn, &e.to_string()),
            };
            proto::write_json(&mut conn, &Reply::Ready).map_err(|e| e.to_string())?;
            let mut stdin = child.stdin.take().ok_or("no input")?;
            let got = proto::receive_data(&mut conn, &mut stdin, size);
            drop(stdin);
            let status = child.wait().map_err(|e| e.to_string())?;
            match got {
                Ok(n) if status.success() && n == size => {
                    proto::write_json(&mut conn, &Reply::Written { size: n })
                        .map_err(|e| e.to_string())?;
                }
                Ok(n) if status.success() => {
                    refuse(
                        &mut conn,
                        &format!("{n} bytes arrived of the {size} announced"),
                    )?;
                }
                _ => {
                    let message = child_error(&mut child);
                    refuse(&mut conn, &message)?;
                }
            }
            Ok(())
        }
    }
}

fn refuse(conn: &mut VsockStream, message: &str) -> Result<(), String> {
    proto::write_json(
        conn,
        &Reply::Refused {
            message: message.chars().take(500).collect(),
        },
    )
    .map_err(|e| e.to_string())
}

fn child_error(child: &mut Child) -> String {
    let mut text = String::new();
    if let Some(mut err) = child.stderr.take() {
        let _ = (&mut err).take(2000).read_to_string(&mut text);
    }
    let _ = child.wait();
    let text = text.trim().to_string();
    if text.is_empty() {
        "the file could not be used".into()
    } else {
        text
    }
}

fn self_path() -> String {
    std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "/usr/local/bin/labib-vm-guest".into())
}

fn answer(request: Request, state: &State, u: &User) -> Response {
    let error = |message: String| Response::Error { message };
    match request {
        Request::Hello => Response::Hello {
            helper: VERSION.into(),
            v: proto::VERSION,
        },
        Request::ScreenStart {
            display,
            width,
            height,
        } => match screen_start(state, u, display, width, height) {
            Ok(()) => Response::Ok,
            Err(e) => error(e),
        },
        Request::ScreenStop { display } => {
            if let Ok(mut screens) = state.screens.lock() {
                if let Some(mut s) = screens.remove(&display) {
                    kill_group(&s.session);
                    kill_group(&s.server);
                    let _ = s.session.wait();
                    let _ = s.server.wait();
                }
            }
            Response::Ok
        }
        Request::Run {
            command,
            timeout_s,
            display,
            max_output,
        } => {
            let mut cmd = as_user("/bin/bash", u, display);
            cmd.arg("-c").arg(command);
            run(
                cmd,
                Duration::from_secs(u64::from(timeout_s.clamp(1, 3600))),
                max_output.min(1024 * 1024) as usize,
            )
        }
        Request::List { path } => {
            if !proto::workspace_path_ok(&path) {
                return error("only folders under /workspace".into());
            }
            let out = as_user(&self_path(), u, None)
                .args(["list", &path])
                .stdin(Stdio::null())
                .output();
            match out {
                Ok(o) if o.status.success() => serde_json::from_slice(&o.stdout)
                    .unwrap_or_else(|e| error(format!("the listing could not be read: {e}"))),
                Ok(o) => error(String::from_utf8_lossy(&o.stderr).trim().to_string()),
                Err(e) => error(e.to_string()),
            }
        }
        Request::Install { packages } => {
            if packages.is_empty() || !packages.iter().all(|p| proto::package_name_ok(p)) {
                return error("those are not package names".into());
            }
            let script = format!(
                "apt-get update && apt-get install -y --no-install-recommends {}",
                packages.join(" ")
            );
            let mut cmd = Command::new("/bin/sh");
            cmd.arg("-c")
                .arg(script)
                .env_clear()
                .env("PATH", PATH)
                .env("DEBIAN_FRONTEND", "noninteractive")
                .env("LANG", "C.UTF-8")
                .env("http_proxy", PROXY_URL)
                .env("https_proxy", PROXY_URL);
            // SAFETY: setsid is async-signal-safe.
            unsafe {
                cmd.pre_exec(|| {
                    libc::setsid();
                    Ok(())
                });
            }
            run(cmd, Duration::from_secs(3600), 64 * 1024)
        }
        Request::PowerOff => {
            let _ = Command::new("/usr/bin/systemctl")
                .arg("poweroff")
                .stdin(Stdio::null())
                .spawn();
            Response::Ok
        }
    }
}

fn screen_start(
    state: &State,
    u: &User,
    display: u16,
    width: u16,
    height: u16,
) -> Result<(), String> {
    if !(proto::FIRST_DISPLAY..proto::FIRST_DISPLAY + proto::MAX_SCREENS).contains(&display) {
        return Err("no such screen".into());
    }
    if !(320..=3840).contains(&width) || !(200..=2160).contains(&height) {
        return Err("that size is not offered".into());
    }
    let mut screens = state.screens.lock().map_err(|_| "busy")?;
    if let Some(s) = screens.get_mut(&display) {
        let alive =
            matches!(s.server.try_wait(), Ok(None)) && matches!(s.session.try_wait(), Ok(None));
        if alive {
            return Ok(());
        }
        let mut old = screens.remove(&display).ok_or("gone")?;
        kill_group(&old.session);
        kill_group(&old.server);
        let _ = old.session.wait();
        let _ = old.server.wait();
    }
    for program in [
        "/usr/bin/Xvnc",
        "/usr/bin/xfce4-session",
        "/usr/bin/dbus-run-session",
    ] {
        if !Path::new(program).exists() {
            return Err(format!(
                "the desktop is not installed in the machine ({program} is missing)"
            ));
        }
    }
    let port = 5900 + display;
    let geometry = format!("{width}x{height}");
    let mut server = as_user("/usr/bin/Xvnc", u, None)
        .args([
            &format!(":{display}"),
            "-geometry",
            &geometry,
            "-depth",
            "24",
            "-rfbport",
            &port.to_string(),
            "-localhost",
            "-SecurityTypes",
            "None",
            "-AlwaysShared",
            "-nolisten",
            "tcp",
            "-desktop",
            &format!("labib-{display}"),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Xvnc: {e}"))?;
    let started = Instant::now();
    loop {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            break;
        }
        if let Ok(Some(status)) = server.try_wait() {
            return Err(format!("Xvnc stopped at once ({status})"));
        }
        if started.elapsed() > Duration::from_secs(20) {
            kill_group(&server);
            let _ = server.wait();
            return Err("Xvnc did not start".into());
        }
        thread::sleep(Duration::from_millis(100));
    }
    let session = as_user("/usr/bin/dbus-run-session", u, Some(display))
        .args(["--", "/usr/bin/xfce4-session"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    let session = match session {
        Ok(s) => s,
        Err(e) => {
            kill_group(&server);
            let _ = server.wait();
            return Err(format!("the desktop session: {e}"));
        }
    };
    screens.insert(display, Screen { server, session });
    Ok(())
}

/// Runs `cmd` with a time limit, each output kept to `max` bytes. Programs
/// the command leaves running (a window it opened) keep running; a command
/// past its time is stopped with everything it started.
fn run(mut cmd: Command, timeout: Duration, max: usize) -> Response {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return Response::Error {
                message: format!("the command could not start: {e}"),
            };
        }
    };
    let reader = |pipe: Option<Box<dyn Read + Send>>| {
        let (tx, rx) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let mut kept = Vec::new();
            let mut cut = false;
            if let Some(mut pipe) = pipe {
                let mut buf = [0u8; 8192];
                loop {
                    match pipe.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let room = max.saturating_sub(kept.len());
                            kept.extend_from_slice(&buf[..n.min(room)]);
                            cut |= n > room;
                            // Each piece as it comes, so a program left
                            // running does not hold the answer.
                            if n.min(room) > 0 || (cut && n > 0) {
                                let _ = tx.send((kept.clone(), cut, false));
                            }
                        }
                    }
                }
            }
            let _ = tx.send((kept, cut, true));
        });
        rx
    };
    let out = reader(
        child
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let err = reader(
        child
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(_) => break None,
        }
        if started.elapsed() > timeout {
            timed_out = true;
            kill_group(&child);
            break child.wait().ok();
        }
        thread::sleep(Duration::from_millis(20));
    };
    // What arrived by now, or by a moment after the command ended.
    let collect = |rx: std::sync::mpsc::Receiver<(Vec<u8>, bool, bool)>| {
        let until = Instant::now() + Duration::from_millis(300);
        let mut last = (Vec::new(), false);
        loop {
            let left = until.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok((bytes, cut, done)) => {
                    last = (bytes, cut);
                    if done {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        last
    };
    let (stdout, cut_out) = collect(out);
    let (stderr, cut_err) = collect(err);
    Response::Ran {
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
        exit_code: status.and_then(|s| s.code()),
        timed_out,
        cut: cut_out || cut_err,
    }
}

/// Copies both ways until either side ends.
fn splice(vsock: VsockStream, tcp: TcpStream) {
    let (Ok(mut v_read), Ok(mut t_read)) = (vsock.try_clone(), tcp.try_clone()) else {
        return;
    };
    let mut v_write = vsock;
    let mut t_write = tcp;
    let up = thread::spawn(move || {
        let _ = io::copy(&mut t_read, &mut v_write);
        v_write.shutdown_write();
    });
    let _ = io::copy(&mut v_read, &mut t_write);
    let _ = t_write.shutdown(std::net::Shutdown::Write);
    let _ = up.join();
}

// ---------------------------------------------------------------------
// The door: an HTTP proxy whose every connection is decided by the host.

fn proxy() -> io::Result<()> {
    let listener = TcpListener::bind(proto::PROXY_ADDR)?;
    for conn in listener.incoming() {
        let Ok(conn) = conn else { continue };
        thread::spawn(move || {
            let _ = proxy_one(conn);
        });
    }
    Ok(())
}

fn proxy_one(mut client: TcpStream) -> io::Result<()> {
    client.set_read_timeout(Some(Duration::from_secs(30)))?;
    let mut head = Vec::new();
    let mut buf = [0u8; 4096];
    let end = loop {
        let n = client.read(&mut buf)?;
        if n == 0 {
            return Ok(());
        }
        head.extend_from_slice(&buf[..n]);
        if let Some(i) = find(&head, b"\r\n\r\n") {
            break i + 4;
        }
        if head.len() > MAX_HEAD {
            return answer_client(&mut client, 431, "The request's head is too long.");
        }
    };
    client.set_read_timeout(None)?;
    let rest = head.split_off(end);
    let text = String::from_utf8_lossy(&head).into_owned();
    let mut lines = text.split("\r\n");
    let first = lines.next().unwrap_or_default();
    let parts: Vec<&str> = first.split(' ').collect();
    if parts.len() != 3 {
        return answer_client(&mut client, 400, "That is not an HTTP request.");
    }
    let (method, target, version) = (parts[0], parts[1], parts[2]);
    if method == "CONNECT" {
        let Some((host, port)) = split_host_port(target, None) else {
            return answer_client(&mut client, 400, "CONNECT names a host and a port.");
        };
        let door = match open_door(&host, port) {
            Ok(d) => d,
            Err(message) => return answer_client(&mut client, 403, &message),
        };
        client.write_all(b"HTTP/1.1 200 Connection established\r\n\r\n")?;
        let mut door = door;
        if !rest.is_empty() {
            door.write_all(&rest)?;
        }
        splice(door, client);
        return Ok(());
    }
    let Some(after) = target.strip_prefix("http://") else {
        return answer_client(
            &mut client,
            400,
            "Only http:// addresses and CONNECT go through this door.",
        );
    };
    let (authority, path) = match after.find('/') {
        Some(i) => (&after[..i], &after[i..]),
        None => (after, "/"),
    };
    let Some((host, port)) = split_host_port(authority, Some(80)) else {
        return answer_client(&mut client, 400, "The address names no host.");
    };
    let mut door = match open_door(&host, port) {
        Ok(d) => d,
        Err(message) => return answer_client(&mut client, 403, &message),
    };
    let mut out = format!("{method} {path} {version}\r\n");
    for line in lines {
        if line.is_empty() {
            continue;
        }
        let name = line
            .split(':')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if matches!(
            name.as_str(),
            "proxy-connection" | "connection" | "keep-alive" | "proxy-authorization"
        ) {
            continue;
        }
        out.push_str(line);
        out.push_str("\r\n");
    }
    out.push_str("Connection: close\r\n\r\n");
    door.write_all(out.as_bytes())?;
    door.write_all(&rest)?;
    splice(door, client);
    Ok(())
}

fn answer_client(client: &mut TcpStream, code: u16, message: &str) -> io::Result<()> {
    let reason = match code {
        400 => "Bad Request",
        403 => "Forbidden",
        _ => "Request Header Fields Too Large",
    };
    let body = format!("{message}\n");
    let text = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    client.write_all(text.as_bytes())
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// `host:port` (or `[v6]:port`); the port may be left out when `default`
/// is given.
fn split_host_port(text: &str, default: Option<u16>) -> Option<(String, u16)> {
    let (host, port) = if let Some(rest) = text.strip_prefix('[') {
        let close = rest.find(']')?;
        let host = &text[..close + 2];
        match &rest[close + 1..] {
            "" => (host, default?),
            p => (host, p.strip_prefix(':')?.parse().ok()?),
        }
    } else {
        match text.rsplit_once(':') {
            Some((h, p)) => (h, p.parse().ok()?),
            None => (text, default?),
        }
    };
    if host.is_empty() || host.contains('@') || host.len() > 253 {
        return None;
    }
    Some((host.to_string(), port))
}

/// A connection through the host's door, or the host's reason for
/// refusing it.
fn open_door(host: &str, port: u16) -> Result<VsockStream, String> {
    let mut door = VsockStream::connect(HOST_CID, proto::DOOR_PORT)
        .map_err(|e| format!("Labib's door is not open: {e}"))?;
    proto::write_json(
        &mut door,
        &DoorOpen {
            v: proto::VERSION,
            host: host.to_string(),
            port,
        },
    )
    .map_err(|e| e.to_string())?;
    match proto::read_json::<Reply>(&mut door) {
        Ok(Reply::Ready) => Ok(door),
        Ok(Reply::Refused { message }) => Err(format!("Labib refused {host}: {message}")),
        Ok(_) => Err("Labib's door answered something else".into()),
        Err(e) => Err(format!("Labib's door: {e}")),
    }
}

// ---------------------------------------------------------------------
// As the machine's user: files under /workspace only.

fn workspace() -> Result<PathBuf, String> {
    std::fs::canonicalize(proto::WORKSPACE).map_err(|e| format!("{}: {e}", proto::WORKSPACE))
}

/// The path with links resolved, if it is under `/workspace`.
fn inside(path: &str) -> Result<PathBuf, String> {
    if !proto::workspace_path_ok(path) {
        return Err("only paths under /workspace".into());
    }
    let real = std::fs::canonicalize(path).map_err(|e| format!("{path}: {e}"))?;
    if !real.starts_with(workspace()?) {
        return Err(format!("{path} leads outside /workspace"));
    }
    Ok(real)
}

fn user_list(path: &str) -> Result<(), String> {
    let dir = inside(path)?;
    let mut entries = Vec::new();
    let mut cut = false;
    for item in std::fs::read_dir(&dir).map_err(|e| format!("{path}: {e}"))? {
        let Ok(item) = item else { continue };
        if entries.len() >= MAX_ENTRIES {
            cut = true;
            break;
        }
        let Ok(meta) = item.path().symlink_metadata() else {
            continue;
        };
        let link = meta.file_type().is_symlink();
        let target = if link {
            std::fs::metadata(item.path()).ok()
        } else {
            Some(meta.clone())
        };
        entries.push(Entry {
            name: item.file_name().to_string_lossy().into_owned(),
            dir: target.as_ref().is_some_and(|m| m.is_dir()),
            size: target.as_ref().map_or(0, |m| m.len()),
            modified: Some(meta.mtime()),
            link,
        });
    }
    entries.sort_by(|a, b| (!a.dir, &a.name).cmp(&(!b.dir, &b.name)));
    let listing = Response::Listing { entries, cut };
    let mut out = io::stdout().lock();
    serde_json::to_writer(&mut out, &listing).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

fn user_read(path: &str, max: u64) -> Result<(), String> {
    let real = inside(path)?;
    let file = std::fs::File::open(&real).map_err(|e| format!("{path}: {e}"))?;
    let meta = file.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err(format!("{path} is not a file"));
    }
    let mut out = io::stdout().lock();
    out.write_all(&meta.len().to_be_bytes())
        .map_err(|e| e.to_string())?;
    io::copy(&mut file.take(max), &mut out).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

fn user_write(path: &str, size: u64) -> Result<(), String> {
    if !proto::workspace_path_ok(path) || path.trim_end_matches('/') == proto::WORKSPACE {
        return Err("only files under /workspace".into());
    }
    let path = Path::new(path);
    let name = path.file_name().ok_or("the path names no file")?;
    let parent = inside(&path.parent().ok_or("no folder")?.to_string_lossy())?;
    let real = parent.join(name);
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .custom_flags(libc::O_NOFOLLOW)
        .mode(0o644)
        .open(&real)
        .map_err(|e| format!("{}: {e}", real.display()))?;
    let mut input = io::stdin().lock();
    let n = io::copy(&mut (&mut input).take(size), &mut file).map_err(|e| e.to_string())?;
    // Anything past the size announced is not kept.
    if input.fill_buf().is_ok_and(|b| !b.is_empty()) {
        drop(file);
        let _ = std::fs::remove_file(&real);
        return Err("more data than announced".into());
    }
    // On the disk before it is said to be written: a machine stopped hard
    // right after keeps the whole file.
    file.sync_all().map_err(|e| e.to_string())?;
    println!("{n}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_and_port_are_read_strictly() {
        assert_eq!(
            split_host_port("deb.debian.org:443", None),
            Some(("deb.debian.org".into(), 443))
        );
        assert_eq!(
            split_host_port("deb.debian.org", Some(80)),
            Some(("deb.debian.org".into(), 80))
        );
        assert_eq!(
            split_host_port("[::1]:8080", None),
            Some(("[::1]".into(), 8080))
        );
        assert_eq!(
            split_host_port("[::1]", Some(80)),
            Some(("[::1]".into(), 80))
        );
        for bad in [
            "deb.debian.org",
            ":443",
            "a@b:443",
            "host:99999",
            "[::1",
            "host:x",
        ] {
            assert_eq!(split_host_port(bad, None), None, "{bad}");
        }
    }

    #[test]
    fn a_command_is_timed_and_its_output_capped() {
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "printf 0123456789; echo oops >&2; exit 3"]);
        let Response::Ran {
            stdout,
            stderr,
            exit_code,
            timed_out,
            cut,
        } = run(cmd, Duration::from_secs(5), 4)
        else {
            panic!("no answer");
        };
        assert_eq!(stdout, "0123");
        assert_eq!(stderr, "oops");
        assert_eq!(exit_code, Some(3));
        assert!(!timed_out);
        assert!(cut);
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "sleep 30"]);
        // SAFETY: setsid is async-signal-safe.
        unsafe {
            cmd.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        let started = Instant::now();
        let Response::Ran { timed_out, .. } = run(cmd, Duration::from_millis(300), 100) else {
            panic!("no answer");
        };
        assert!(timed_out);
        assert!(started.elapsed() < Duration::from_secs(5));
        // A program left running does not hold the answer.
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "echo started; sleep 30 &"]);
        let started = Instant::now();
        let Response::Ran {
            stdout, timed_out, ..
        } = run(cmd, Duration::from_secs(20), 100)
        else {
            panic!("no answer");
        };
        assert_eq!(stdout, "started\n");
        assert!(!timed_out);
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
