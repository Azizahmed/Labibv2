// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Cloud Hypervisor: its command line, its process, its API socket, and
//! connections into the machine over its vsock socket, behind the
//! [`Hypervisor`] trait. Flags as v54.1's `--help` says them
//! (`docs/contracts/computer.md` of the Rust Labib, 2.1).

use crate::hypervisor::{Duplex, Hypervisor, Listener, MachineSpec, UnixListenerPoll, Vm};
use crate::tools::{self, Tools, Unavailable};
use std::io::{self, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// The machine's vsock address (any number above 2 does; one machine).
pub const GUEST_CID: u32 = 3;

/// Everything one start needs.
#[derive(Clone, Debug)]
pub struct Launch {
    pub tools: Tools,
    pub disk: PathBuf,
    pub seed: PathBuf,
    /// The base image the disk is a layer over (Landlock must allow it).
    pub base: PathBuf,
    /// The folder of the sockets.
    pub run: PathBuf,
    /// The folder of the serial log and Cloud Hypervisor's own log.
    pub logs: PathBuf,
    pub cpus: u8,
    pub memory_mib: u32,
}

impl Launch {
    pub fn api_socket(&self) -> PathBuf {
        self.run.join("api.sock")
    }

    pub fn vsock_socket(&self) -> PathBuf {
        self.run.join("vsock.sock")
    }

    /// Where the host listens for the machine's connections to `port`.
    pub fn listen_socket(&self, port: u32) -> PathBuf {
        self.run.join(format!("vsock.sock_{port}"))
    }

    /// The arguments: no network card at all (no `--net`), a vsock device,
    /// the serial console to a file, seccomp as built (on) and Landlock on.
    pub fn args(&self) -> Vec<String> {
        let p = |path: &Path| path.to_string_lossy().into_owned();
        vec![
            "--firmware".into(),
            p(&self.tools.firmware),
            "--cpus".into(),
            format!("boot={}", self.cpus),
            "--memory".into(),
            format!("size={}M", self.memory_mib),
            "--disk".into(),
            format!("path={},image_type=qcow2,backing_files=on", p(&self.disk)),
            format!("path={},readonly=on,image_type=raw", p(&self.seed)),
            "--vsock".into(),
            format!("cid={GUEST_CID},socket={}", p(&self.vsock_socket())),
            "--serial".into(),
            format!("file={}", p(&self.logs.join("serial.log"))),
            "--console".into(),
            "off".into(),
            "--rng".into(),
            "src=/dev/urandom".into(),
            "--api-socket".into(),
            format!("path={}", p(&self.api_socket())),
            "--log-file".into(),
            p(&self.logs.join("cloud-hypervisor.log")),
            "--landlock".into(),
            "--landlock-rules".into(),
            format!("path={},access=r", p(&self.base)),
            format!("path={},access=rw", p(&self.run)),
        ]
    }

    /// The command: in a process group of its own, killed when the thread
    /// that starts it ends (so it dies with Labib: start it from the thread
    /// that waits for it).
    pub fn command(&self) -> Command {
        let mut cmd = Command::new(&self.tools.cloud_hypervisor);
        cmd.args(self.args())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .process_group(0);
        // SAFETY: prctl and getppid are async-signal-safe.
        unsafe {
            cmd.pre_exec(|| {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL, 0, 0, 0) != 0 {
                    return Err(io::Error::last_os_error());
                }
                if libc::getppid() == 1 {
                    return Err(io::Error::other("Labib ended"));
                }
                Ok(())
            });
        }
        cmd
    }
}

/// One call of Cloud Hypervisor's HTTP API on its socket: the status and
/// the body (at most 1 MiB).
pub fn api(socket: &Path, method: &str, endpoint: &str) -> io::Result<(u16, String)> {
    let mut s = UnixStream::connect(socket)?;
    s.set_read_timeout(Some(Duration::from_secs(30)))?;
    s.set_write_timeout(Some(Duration::from_secs(30)))?;
    write!(
        s,
        "{method} /api/v1/{endpoint} HTTP/1.1\r\nHost: localhost\r\nAccept: application/json\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    )?;
    // Cloud Hypervisor keeps the connection open after its answer: read
    // the head, then exactly the body it announces.
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if s.read(&mut byte)? == 0 {
            break;
        }
        head.push(byte[0]);
        if head.len() > 16 * 1024 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "a long HTTP head",
            ));
        }
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let status = head
        .split_whitespace()
        .nth(1)
        .and_then(|c| c.parse::<u16>().ok())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "no HTTP status"))?;
    let header = |name: &str| {
        head.lines().find_map(|l| {
            let (n, v) = l.split_once(':')?;
            n.trim()
                .eq_ignore_ascii_case(name)
                .then(|| v.trim().to_ascii_lowercase())
        })
    };
    let body = if let Some(len) = header("content-length").and_then(|v| v.parse::<u64>().ok()) {
        if len > 1 << 20 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "a long HTTP body",
            ));
        }
        let mut body = vec![0u8; len as usize];
        s.read_exact(&mut body)?;
        String::from_utf8_lossy(&body).into_owned()
    } else if header("transfer-encoding").is_some_and(|v| v.contains("chunked")) {
        let mut raw = Vec::new();
        let mut buf = [0u8; 4096];
        while !raw.ends_with(b"0\r\n\r\n") && raw.len() < 1 << 20 {
            let n = s.read(&mut buf)?;
            if n == 0 {
                break;
            }
            raw.extend_from_slice(&buf[..n]);
        }
        unchunk(&String::from_utf8_lossy(&raw))
    } else {
        String::new()
    };
    Ok((status, body))
}

fn unchunk(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    while let Some((size, after)) = rest.split_once("\r\n") {
        let Ok(n) = usize::from_str_radix(size.trim(), 16) else {
            break;
        };
        if n == 0 || after.len() < n {
            break;
        }
        out.push_str(&after[..n]);
        rest = after[n..].trim_start_matches("\r\n");
    }
    out
}

/// The machine's state as the API says it (`Created`, `Running`,
/// `Paused`, `Shutdown`).
pub fn state(socket: &Path) -> io::Result<String> {
    let (status, body) = api(socket, "GET", "vm.info")?;
    if status != 200 {
        return Err(io::Error::other(format!("vm.info answered {status}")));
    }
    let info: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    info.get("state")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "vm.info has no state"))
}

/// `PUT` an action (`vm.pause`, `vm.resume`, `vm.power-button`,
/// `vm.shutdown`, `vmm.shutdown`); any 2xx is done.
pub fn act(socket: &Path, action: &str) -> io::Result<()> {
    let (status, body) = api(socket, "PUT", action)?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "{action} answered {status}: {}",
            body.chars().take(300).collect::<String>()
        )))
    }
}

/// A stream to `port` in the machine, through Cloud Hypervisor's vsock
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

impl Launch {
    fn from_spec(tools: Tools, spec: &MachineSpec) -> Launch {
        Launch {
            tools,
            disk: spec.disk.clone(),
            seed: spec.seed.clone(),
            base: spec.base.clone(),
            run: spec.run.clone(),
            logs: spec.logs.clone(),
            cpus: spec.cpus,
            memory_mib: spec.memory_mib,
        }
    }
}

/// Cloud Hypervisor on KVM.
pub struct CloudHypervisor {
    tools: Result<Tools, Unavailable>,
    kvm: PathBuf,
}

impl CloudHypervisor {
    /// With the tools [`Tools::locate`] found (or why not).
    pub fn new(tools: Result<Tools, Unavailable>) -> Self {
        Self {
            tools,
            kvm: PathBuf::from("/dev/kvm"),
        }
    }

    /// As [`CloudHypervisor::new`] but checking another path for KVM (tests).
    pub fn with_kvm_path(mut self, path: PathBuf) -> Self {
        self.kvm = path;
        self
    }
}

impl Hypervisor for CloudHypervisor {
    fn name(&self) -> &'static str {
        "cloud-hypervisor"
    }

    fn available(&self) -> Result<(), Unavailable> {
        tools::kvm_at(&self.kvm)?;
        self.tools.as_ref().map(|_| ()).map_err(Clone::clone)
    }

    fn start(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        let tools = self
            .tools
            .as_ref()
            .map_err(|e| io::Error::other(e.to_string()))?
            .clone();
        let launch = Launch::from_spec(tools, spec);
        for stale in [launch.api_socket(), launch.vsock_socket()] {
            let _ = std::fs::remove_file(stale);
        }
        // The thread that starts Cloud Hypervisor waits for it: the process
        // is killed when that thread ends (so with Labib).
        let exit = Arc::new((Mutex::new(None::<ExitStatus>), Condvar::new()));
        let (pid_tx, pid_rx) = std::sync::mpsc::channel();
        {
            let cmd_launch = launch.clone();
            let exit = exit.clone();
            std::thread::Builder::new()
                .name("labib-vm-machine".into())
                .spawn(move || {
                    let mut child = match cmd_launch.command().spawn() {
                        Ok(c) => c,
                        Err(e) => {
                            let _ = pid_tx.send(Err(e));
                            return;
                        }
                    };
                    let _ = pid_tx.send(Ok(child.id()));
                    let status = child.wait();
                    let (lock, cond) = &*exit;
                    if let Ok(mut e) = lock.lock() {
                        *e = Some(status.unwrap_or_else(|_| {
                            std::os::unix::process::ExitStatusExt::from_raw(1 << 8)
                        }));
                    }
                    cond.notify_all();
                })?;
        }
        let pid = pid_rx
            .recv()
            .map_err(|_| io::Error::other("Cloud Hypervisor could not start"))?
            .map_err(|e| io::Error::other(format!("Cloud Hypervisor could not start: {e}")))?;
        Ok(Arc::new(CloudVm { launch, pid, exit }))
    }
}

/// A running Cloud Hypervisor process.
pub struct CloudVm {
    launch: Launch,
    pid: u32,
    exit: Arc<(Mutex<Option<ExitStatus>>, Condvar)>,
}

impl Vm for CloudVm {
    fn alive(&self) -> bool {
        self.exit.0.lock().map(|e| e.is_none()).unwrap_or(false)
    }

    fn wait_exit(&self, timeout: Duration) -> bool {
        let (lock, cond) = &*self.exit;
        let Ok(mut exit) = lock.lock() else {
            return false;
        };
        let until = Instant::now() + timeout;
        while exit.is_none() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            exit = match cond.wait_timeout(exit, left) {
                Ok((e, _)) => e,
                Err(_) => return false,
            };
        }
        true
    }

    fn pause(&self) -> io::Result<()> {
        act(&self.launch.api_socket(), "vm.pause")
    }

    fn resume(&self) -> io::Result<()> {
        act(&self.launch.api_socket(), "vm.resume")
    }

    fn paused(&self) -> io::Result<bool> {
        Ok(state(&self.launch.api_socket())? == "Paused")
    }

    fn power_button(&self) -> io::Result<()> {
        act(&self.launch.api_socket(), "vm.power-button")
    }

    fn kill(&self, grace: Duration) {
        let _ = act(&self.launch.api_socket(), "vmm.shutdown");
        if !self.wait_exit(grace) {
            // SAFETY: signalling Cloud Hypervisor's own process group.
            unsafe { libc::kill(-(self.pid as i32), libc::SIGKILL) };
            self.wait_exit(Duration::from_secs(5));
        }
    }

    fn link_ready(&self) -> bool {
        self.launch.vsock_socket().exists()
    }

    fn connect(&self, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>> {
        Ok(Box::new(connect(
            &self.launch.vsock_socket(),
            port,
            timeout,
        )?))
    }

    fn listen(&self, port: u32) -> io::Result<Box<dyn Listener>> {
        let path = self.launch.listen_socket(port);
        let _ = std::fs::remove_file(&path);
        Ok(Box::new(UnixListenerPoll(UnixListener::bind(path)?)))
    }

    fn log_tail(&self) -> String {
        let log = std::fs::read_to_string(self.launch.logs.join("cloud-hypervisor.log"))
            .unwrap_or_default();
        let tail: Vec<&str> = log.lines().rev().take(3).collect();
        tail.into_iter().rev().collect::<Vec<_>>().join(" ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_line_has_no_network_card_and_keeps_its_guards() {
        let launch = Launch {
            tools: Tools {
                cloud_hypervisor: "/opt/ch".into(),
                firmware: "/opt/CLOUDHV.fd".into(),
                guest: "/opt/guest".into(),
            },
            disk: "/d/disk.qcow2".into(),
            seed: "/d/seed.iso".into(),
            base: "/d/base.qcow2".into(),
            run: "/r".into(),
            logs: "/d/logs".into(),
            cpus: 2,
            memory_mib: 4096,
        };
        let args = launch.args();
        let line = args.join(" ");
        assert!(!line.contains("--net"), "{line}");
        assert!(!line.contains("tap"), "{line}");
        assert!(
            !line.contains("--seccomp"),
            "seccomp stays as built (on): {line}"
        );
        assert!(args.contains(&"--landlock".to_string()));
        assert!(line.contains("--vsock cid=3,socket=/r/vsock.sock"));
        assert!(line.contains("path=/d/disk.qcow2,image_type=qcow2,backing_files=on"));
        assert!(line.contains("path=/d/seed.iso,readonly=on,image_type=raw"));
        assert!(line.contains("path=/d/base.qcow2,access=r"));
        assert!(line.contains("--memory size=4096M"));
        assert_eq!(launch.listen_socket(5200), Path::new("/r/vsock.sock_5200"));
    }

    #[test]
    fn chunked_bodies_are_joined() {
        assert_eq!(
            unchunk("5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"),
            "hello world"
        );
    }
}
