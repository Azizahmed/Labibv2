// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! A fake hypervisor for tests and for `labib-vmd --fake`: no machine boots
//! and nothing leaves this computer. Ported from the Rust Labib's
//! `labib-testkit` (`fake_vm.rs`), but in-process: the link into the
//! "machine" is a socket pair per connection instead of a fake Cloud
//! Hypervisor process, so unit tests need no second binary.
//!
//! - [`FakeGuest`] speaks the helper's protocol (`labib_vm_guest::proto`)
//!   on any stream: hello, screens, commands (never really run), files in a
//!   folder standing in for `/workspace`, installs (nothing installed;
//!   through the door first when a mirror is set), and one command that uses
//!   the door: `door <host> <port>` opens a door connection as the real
//!   helper's proxy would and says what the host answered.
//! - [`FakeScreen`] is a small in-memory VNC (RFB 3.8) screen: a test
//!   pattern; a press of the pointer paints a square where it is; keys are
//!   recorded.
//! - [`FakeHypervisor`] starts [`FakeVm`]s that honour the same life as
//!   Cloud Hypervisor's: boot delay, pause (the link times out while
//!   paused), power button, kill.

use crate::hypervisor::{Duplex, Hypervisor, Listener, MachineSpec, Vm};
use crate::tools::Unavailable;
use labib_vm_guest::proto::{
    self, DoorOpen, Entry, Open, Purpose, Reply, Request, Response,
};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Opens a connection to the host's door.
pub type DoorDial = Arc<dyn Fn() -> io::Result<UnixStream> + Send + Sync>;

/// What the fake screen recorded.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ScreenEvent {
    Pointer { x: u16, y: u16, buttons: u8 },
    Key { keysym: u32, down: bool },
}

/// An in-memory screen: `width` × `height`, 32-bit pixels.
pub struct FakeScreen {
    pub width: u16,
    pub height: u16,
    pixels: Mutex<Vec<u8>>,
    dirty: AtomicBool,
    events: Mutex<Vec<ScreenEvent>>,
}

impl FakeScreen {
    pub fn new(width: u16, height: u16) -> Arc<FakeScreen> {
        let mut pixels = vec![0u8; usize::from(width) * usize::from(height) * 4];
        // A test pattern: four bands of colour (blue, green, red, x).
        for (i, px) in pixels.chunks_exact_mut(4).enumerate() {
            let x = i % usize::from(width);
            let band = x * 4 / usize::from(width);
            let [b, g, r] = match band {
                0 => [200, 60, 30],
                1 => [40, 180, 60],
                2 => [30, 60, 200],
                _ => [230, 230, 230],
            };
            px.copy_from_slice(&[b, g, r, 0]);
        }
        Arc::new(FakeScreen {
            width,
            height,
            pixels: Mutex::new(pixels),
            dirty: AtomicBool::new(true),
            events: Mutex::new(Vec::new()),
        })
    }

    pub fn events(&self) -> Vec<ScreenEvent> {
        self.events.lock().unwrap().clone()
    }

    /// The pixel at (`x`, `y`) as red, green, blue.
    pub fn pixel(&self, x: u16, y: u16) -> [u8; 3] {
        let p = self.pixels.lock().unwrap();
        let at = (usize::from(y) * usize::from(self.width) + usize::from(x)) * 4;
        [p[at + 2], p[at + 1], p[at]]
    }

    fn paint(&self, x: u16, y: u16) {
        let mut p = self.pixels.lock().unwrap();
        for dy in 0..8u16 {
            for dx in 0..8u16 {
                let (px, py) = (x.saturating_add(dx), y.saturating_add(dy));
                if px < self.width && py < self.height {
                    let at = (usize::from(py) * usize::from(self.width) + usize::from(px)) * 4;
                    p[at..at + 4].copy_from_slice(&[0, 0, 255, 0]);
                }
            }
        }
        self.dirty.store(true, Ordering::SeqCst);
    }

    /// Serves this screen as a VNC server on `stream` until it closes.
    pub fn serve(self: &Arc<Self>, stream: UnixStream) -> io::Result<()> {
        let mut r = stream.try_clone()?;
        let mut w = stream;
        w.write_all(b"RFB 003.008\n")?;
        let mut version = [0u8; 12];
        r.read_exact(&mut version)?;
        w.write_all(&[1, 1])?;
        let mut choice = [0u8; 1];
        r.read_exact(&mut choice)?;
        w.write_all(&0u32.to_be_bytes())?;
        let mut shared = [0u8; 1];
        r.read_exact(&mut shared)?;
        let mut init = Vec::new();
        init.extend_from_slice(&self.width.to_be_bytes());
        init.extend_from_slice(&self.height.to_be_bytes());
        init.extend_from_slice(&[32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]);
        let name = b"labib-fake";
        init.extend_from_slice(&(name.len() as u32).to_be_bytes());
        init.extend_from_slice(name);
        w.write_all(&init)?;
        // Requests are answered from a thread of their own, so a frame can
        // follow a change.
        let pending = Arc::new(AtomicBool::new(false));
        let full = Arc::new(AtomicBool::new(false));
        let done = Arc::new(AtomicBool::new(false));
        let sender = {
            let me = self.clone();
            let pending = pending.clone();
            let full = full.clone();
            let done = done.clone();
            let mut w = w.try_clone()?;
            std::thread::spawn(move || {
                while !done.load(Ordering::SeqCst) {
                    // A full picture carries every change so far, so it
                    // clears `dirty` too; else an identical picture would
                    // follow it, as no real server sends one.
                    let send = pending.load(Ordering::SeqCst) && {
                        let full = full.swap(false, Ordering::SeqCst);
                        let dirty = me.dirty.swap(false, Ordering::SeqCst);
                        full || dirty
                    };
                    if send {
                        pending.store(false, Ordering::SeqCst);
                        if me.send_frame(&mut w).is_err() {
                            return;
                        }
                    } else {
                        std::thread::sleep(Duration::from_millis(10));
                    }
                }
            })
        };
        let result = (|| -> io::Result<()> {
            loop {
                let mut kind = [0u8; 1];
                if r.read(&mut kind)? == 0 {
                    return Ok(());
                }
                match kind[0] {
                    0 => skip(&mut r, 19)?,
                    2 => {
                        let mut head = [0u8; 3];
                        r.read_exact(&mut head)?;
                        let n = u16::from_be_bytes([head[1], head[2]]);
                        skip(&mut r, u64::from(n) * 4)?;
                    }
                    3 => {
                        let mut req = [0u8; 9];
                        r.read_exact(&mut req)?;
                        if req[0] == 0 {
                            full.store(true, Ordering::SeqCst);
                        }
                        pending.store(true, Ordering::SeqCst);
                    }
                    4 => {
                        let mut k = [0u8; 7];
                        r.read_exact(&mut k)?;
                        let keysym = u32::from_be_bytes([k[3], k[4], k[5], k[6]]);
                        self.events.lock().unwrap().push(ScreenEvent::Key {
                            keysym,
                            down: k[0] != 0,
                        });
                    }
                    5 => {
                        let mut p = [0u8; 5];
                        r.read_exact(&mut p)?;
                        let x = u16::from_be_bytes([p[1], p[2]]);
                        let y = u16::from_be_bytes([p[3], p[4]]);
                        self.events.lock().unwrap().push(ScreenEvent::Pointer {
                            x,
                            y,
                            buttons: p[0],
                        });
                        if p[0] & 1 != 0 {
                            self.paint(x, y);
                        }
                    }
                    6 => {
                        let mut head = [0u8; 7];
                        r.read_exact(&mut head)?;
                        let n = u32::from_be_bytes([head[3], head[4], head[5], head[6]]);
                        skip(&mut r, u64::from(n))?;
                    }
                    other => return Err(io::Error::other(format!("unknown message {other}"))),
                }
            }
        })();
        done.store(true, Ordering::SeqCst);
        let _ = sender.join();
        result
    }

    fn send_frame(&self, w: &mut UnixStream) -> io::Result<()> {
        let pixels = self.pixels.lock().unwrap().clone();
        let mut m = vec![0u8, 0];
        m.extend_from_slice(&1u16.to_be_bytes());
        m.extend_from_slice(&0u16.to_be_bytes());
        m.extend_from_slice(&0u16.to_be_bytes());
        m.extend_from_slice(&self.width.to_be_bytes());
        m.extend_from_slice(&self.height.to_be_bytes());
        m.extend_from_slice(&0i32.to_be_bytes());
        w.write_all(&m)?;
        w.write_all(&pixels)?;
        w.flush()
    }
}

fn skip(r: &mut impl Read, n: u64) -> io::Result<()> {
    io::copy(&mut r.take(n), &mut io::sink()).map(|_| ())
}

/// The fake helper.
pub struct FakeGuest {
    /// The folder standing in for `/workspace`.
    pub workspace: PathBuf,
    /// Opens a stream to the host's door (as the helper's proxy does), when
    /// the host listens.
    pub door: Mutex<Option<DoorDial>>,
    /// A host and port the set-up's install reaches through the door first,
    /// as apt reaches Debian's mirror: a refusal fails the install.
    pub mirror: Mutex<Option<(String, u16)>>,
    pub screens: Mutex<HashMap<u16, Arc<FakeScreen>>>,
    /// Every request on a control connection, in order.
    pub requests: Mutex<Vec<Request>>,
    /// Set by `PowerOff`.
    pub powered_off: AtomicBool,
    /// The screens' connections, ended when the machine ends.
    screen_conns: Mutex<Vec<UnixStream>>,
}

impl FakeGuest {
    pub fn new(workspace: PathBuf) -> Arc<FakeGuest> {
        let _ = std::fs::create_dir_all(&workspace);
        Arc::new(FakeGuest {
            workspace,
            door: Mutex::new(None),
            mirror: Mutex::new(None),
            screens: Mutex::new(HashMap::new()),
            requests: Mutex::new(Vec::new()),
            powered_off: AtomicBool::new(false),
            screen_conns: Mutex::new(Vec::new()),
        })
    }

    /// Ends every screen's connection, as a machine that ends does.
    pub fn end_screens(&self) {
        for c in self.screen_conns.lock().unwrap().drain(..) {
            let _ = c.shutdown(std::net::Shutdown::Both);
        }
    }

    fn local(&self, path: &str) -> Option<PathBuf> {
        if !proto::workspace_path_ok(path) {
            return None;
        }
        let rest = path.strip_prefix(proto::WORKSPACE)?.trim_start_matches('/');
        Some(self.workspace.join(rest))
    }

    /// Serves one connection to the helper's port.
    pub fn serve(self: &Arc<Self>, mut s: UnixStream) -> io::Result<()> {
        let open: Open = proto::read_json(&mut s)?;
        let refuse = |s: &mut UnixStream, m: &str| {
            proto::write_json(s, &Reply::Refused { message: m.into() })
        };
        if open.v != proto::VERSION {
            return refuse(&mut s, "another version");
        }
        match open.purpose {
            Purpose::Control => {
                proto::write_json(&mut s, &Reply::Ready)?;
                loop {
                    let request: Request = match proto::read_json(&mut s) {
                        Ok(r) => r,
                        Err(_) => return Ok(()),
                    };
                    self.requests.lock().unwrap().push(request.clone());
                    let response = self.answer(request);
                    proto::write_json(&mut s, &response)?;
                }
            }
            Purpose::Screen { display } => {
                let screen = self.screens.lock().unwrap().get(&display).cloned();
                match screen {
                    Some(screen) => {
                        proto::write_json(&mut s, &Reply::Ready)?;
                        if let Ok(c) = s.try_clone() {
                            self.screen_conns.lock().unwrap().push(c);
                        }
                        screen.serve(s)
                    }
                    None => refuse(&mut s, "that screen is not running"),
                }
            }
            Purpose::ReadFile { path, max } => {
                let Some(local) = self.local(&path) else {
                    return refuse(&mut s, "only files under /workspace");
                };
                match std::fs::File::open(&local) {
                    Ok(mut f) => {
                        let size = f.metadata()?.len();
                        proto::write_json(&mut s, &Reply::FileHead { size })?;
                        proto::send_data(&mut f, &mut s, max.min(size)).map(|_| ())
                    }
                    Err(e) => refuse(&mut s, &format!("{path}: {e}")),
                }
            }
            Purpose::WriteFile { path, size } => {
                let Some(local) = self.local(&path) else {
                    return refuse(&mut s, "only files under /workspace");
                };
                proto::write_json(&mut s, &Reply::Ready)?;
                let mut f = std::fs::File::create(&local)?;
                let n = proto::receive_data(&mut s, &mut f, size)?;
                proto::write_json(&mut s, &Reply::Written { size: n })
            }
        }
    }

    fn answer(&self, request: Request) -> Response {
        match request {
            Request::Hello => Response::Hello {
                helper: "fake".into(),
                v: proto::VERSION,
            },
            Request::ScreenStart {
                display,
                width,
                height,
            } => {
                self.screens
                    .lock()
                    .unwrap()
                    .entry(display)
                    .or_insert_with(|| FakeScreen::new(width, height));
                Response::Ok
            }
            Request::ScreenStop { display } => {
                self.screens.lock().unwrap().remove(&display);
                Response::Ok
            }
            Request::Run {
                command, display, ..
            } => {
                let words: Vec<&str> = command.split_whitespace().collect();
                if let ["door", host, port] = words.as_slice() {
                    let port: u16 = port.parse().unwrap_or(0);
                    let stdout = match self.use_door(host, port) {
                        Ok(text) => text,
                        Err(e) => format!("refused: {e}"),
                    };
                    return Response::Ran {
                        stdout,
                        stderr: String::new(),
                        exit_code: Some(0),
                        timed_out: false,
                        cut: false,
                    };
                }
                Response::Ran {
                    stdout: format!("fake ran: {command} (display {display:?})\n"),
                    stderr: String::new(),
                    exit_code: Some(0),
                    timed_out: false,
                    cut: false,
                }
            }
            Request::List { path } => {
                let Some(local) = self.local(&path) else {
                    return Response::Error {
                        message: "only folders under /workspace".into(),
                    };
                };
                match std::fs::read_dir(&local) {
                    Ok(items) => {
                        let mut entries: Vec<Entry> = items
                            .flatten()
                            .map(|e| {
                                let meta = e.metadata().ok();
                                Entry {
                                    name: e.file_name().to_string_lossy().into_owned(),
                                    dir: meta.as_ref().is_some_and(|m| m.is_dir()),
                                    size: meta.as_ref().map_or(0, |m| m.len()),
                                    modified: None,
                                    link: false,
                                }
                            })
                            .collect();
                        entries.sort_by(|a, b| a.name.cmp(&b.name));
                        Response::Listing {
                            entries,
                            cut: false,
                        }
                    }
                    Err(e) => Response::Error {
                        message: format!("{path}: {e}"),
                    },
                }
            }
            // When `<disk folder>/fake-setup-door` names `<host> <port>`,
            // the install first reaches it through the door, as apt reaches
            // the mirror: a refusal fails the install.
            Request::Install { packages } => {
                let mirror = self.mirror.lock().unwrap().clone();
                let reached = mirror.map(|(host, port)| self.use_door(&host, port));
                match reached {
                    Some(Err(why)) => Response::Ran {
                        stdout: String::new(),
                        stderr: format!("fake: the mirror could not be reached: {why}\n"),
                        exit_code: Some(100),
                        timed_out: false,
                        cut: false,
                    },
                    _ => Response::Ran {
                        stdout: format!("fake: would install {}\n", packages.join(" ")),
                        stderr: String::new(),
                        exit_code: Some(0),
                        timed_out: false,
                        cut: false,
                    },
                }
            }
            Request::PowerOff => {
                self.powered_off.store(true, Ordering::SeqCst);
                self.end_screens();
                Response::Ok
            }
        }
    }

    /// As the helper's proxy does for one connection: asks the host's
    /// door, and on `Ready` sends `ping` and reads what comes back.
    fn use_door(&self, host: &str, port: u16) -> Result<String, String> {
        let dial = self.door.lock().unwrap().clone().ok_or("no door")?;
        let mut s = dial().map_err(|e| e.to_string())?;
        proto::write_json(
            &mut s,
            &DoorOpen {
                v: proto::VERSION,
                host: host.into(),
                port,
            },
        )
        .map_err(|e| e.to_string())?;
        match proto::read_json::<Reply>(&mut s).map_err(|e| e.to_string())? {
            Reply::Ready => {
                s.write_all(b"ping").map_err(|e| e.to_string())?;
                s.set_read_timeout(Some(Duration::from_secs(5))).ok();
                let mut back = [0u8; 4];
                s.read_exact(&mut back).map_err(|e| e.to_string())?;
                Ok(format!("ready: {}", String::from_utf8_lossy(&back)))
            }
            Reply::Refused { message } => Err(message),
            other => Err(format!("{other:?}")),
        }
    }
}

// ---- The hypervisor.

/// A hypervisor that boots nothing.
pub struct FakeHypervisor {
    /// How long a machine takes before its helper answers.
    pub boot: Duration,
    available: Result<(), Unavailable>,
    mirror: Option<(String, u16)>,
    last: Mutex<Option<Arc<FakeVm>>>,
}

impl FakeHypervisor {
    pub fn new() -> Self {
        Self {
            boot: Duration::from_millis(100),
            available: Ok(()),
            mirror: None,
            last: Mutex::new(None),
        }
    }

    pub fn with_boot(mut self, boot: Duration) -> Self {
        self.boot = boot;
        self
    }

    /// Reports `why` from [`Hypervisor::available`], as a computer without
    /// KVM does.
    pub fn unavailable(mut self, why: Unavailable) -> Self {
        self.available = Err(why);
        self
    }

    /// The set-up's install first reaches `host:port` through the door.
    pub fn with_setup_mirror(mut self, host: &str, port: u16) -> Self {
        self.mirror = Some((host.to_string(), port));
        self
    }

    /// The machine started last (to look at what its helper was asked).
    pub fn last_vm(&self) -> Option<Arc<FakeVm>> {
        self.last.lock().unwrap().clone()
    }
}

impl Default for FakeHypervisor {
    fn default() -> Self {
        Self::new()
    }
}

impl Hypervisor for FakeHypervisor {
    fn name(&self) -> &'static str {
        "fake"
    }

    fn available(&self) -> Result<(), Unavailable> {
        self.available.clone()
    }

    fn start(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        self.available
            .clone()
            .map_err(|e| io::Error::other(e.to_string()))?;
        let workspace = spec
            .disk
            .parent()
            .ok_or_else(|| io::Error::other("the disk has no folder"))?
            .join("fake-workspace");
        std::fs::write(spec.logs.join("serial.log"), "fake serial\n")?;
        let guest = FakeGuest::new(workspace);
        *guest.mirror.lock().unwrap() = self.mirror.clone();
        let door_tx: Arc<Mutex<Option<Sender<UnixStream>>>> = Arc::new(Mutex::new(None));
        {
            let door_tx = door_tx.clone();
            let dial: DoorDial = Arc::new(move || {
                let tx = door_tx
                    .lock()
                    .unwrap()
                    .clone()
                    .ok_or_else(|| io::Error::new(io::ErrorKind::ConnectionRefused, "no door"))?;
                let (guest_side, host_side) = UnixStream::pair()?;
                tx.send(host_side)
                    .map_err(|_| io::Error::new(io::ErrorKind::ConnectionRefused, "door closed"))?;
                Ok(guest_side)
            });
            *guest.door.lock().unwrap() = Some(dial);
        }
        let vm = Arc::new(FakeVm {
            guest,
            started: Instant::now(),
            boot: self.boot,
            paused: AtomicBool::new(false),
            killed: AtomicBool::new(false),
            door_tx,
            pauses: Mutex::new(Vec::new()),
        });
        *self.last.lock().unwrap() = Some(vm.clone());
        Ok(vm)
    }
}

/// A "running" fake machine.
pub struct FakeVm {
    pub guest: Arc<FakeGuest>,
    started: Instant,
    boot: Duration,
    paused: AtomicBool,
    killed: AtomicBool,
    door_tx: Arc<Mutex<Option<Sender<UnixStream>>>>,
    /// `true` for each pause, `false` for each resume, in order.
    pub pauses: Mutex<Vec<bool>>,
}

impl Vm for FakeVm {
    fn alive(&self) -> bool {
        !self.killed.load(Ordering::SeqCst) && !self.guest.powered_off.load(Ordering::SeqCst)
    }

    fn wait_exit(&self, timeout: Duration) -> bool {
        let until = Instant::now() + timeout;
        while self.alive() {
            if Instant::now() >= until {
                return false;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        true
    }

    fn pause(&self) -> io::Result<()> {
        self.paused.store(true, Ordering::SeqCst);
        self.pauses.lock().unwrap().push(true);
        Ok(())
    }

    fn resume(&self) -> io::Result<()> {
        self.paused.store(false, Ordering::SeqCst);
        self.pauses.lock().unwrap().push(false);
        Ok(())
    }

    fn paused(&self) -> io::Result<bool> {
        Ok(self.paused.load(Ordering::SeqCst))
    }

    fn power_button(&self) -> io::Result<()> {
        self.guest.powered_off.store(true, Ordering::SeqCst);
        self.guest.end_screens();
        Ok(())
    }

    fn kill(&self, _grace: Duration) {
        self.killed.store(true, Ordering::SeqCst);
        self.guest.end_screens();
    }

    fn link_ready(&self) -> bool {
        self.started.elapsed() >= self.boot
    }

    fn connect(&self, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>> {
        if !self.alive() {
            return Err(io::Error::new(
                io::ErrorKind::NotConnected,
                "the machine is not running",
            ));
        }
        if self.paused.load(Ordering::SeqCst) {
            std::thread::sleep(timeout.min(Duration::from_millis(200)));
            return Err(io::Error::new(io::ErrorKind::TimedOut, "the machine is paused"));
        }
        if !self.link_ready() {
            return Err(io::Error::new(io::ErrorKind::NotFound, "the machine is booting"));
        }
        if port != proto::HELPER_PORT {
            return Err(io::Error::new(
                io::ErrorKind::ConnectionRefused,
                "the machine did not answer on that port",
            ));
        }
        let (host_side, guest_side) = UnixStream::pair()?;
        let guest = self.guest.clone();
        std::thread::spawn(move || {
            let _ = guest.serve(guest_side);
        });
        Ok(Box::new(host_side))
    }

    fn listen(&self, port: u32) -> io::Result<Box<dyn Listener>> {
        if port != proto::DOOR_PORT {
            return Err(io::Error::other("the fake machine has only the door port"));
        }
        let (tx, rx) = channel();
        *self.door_tx.lock().unwrap() = Some(tx);
        Ok(Box::new(FakeListener(Mutex::new(rx))))
    }

    fn log_tail(&self) -> String {
        "fake hypervisor".into()
    }
}

struct FakeListener(Mutex<Receiver<UnixStream>>);

impl Listener for FakeListener {
    fn try_accept(&self) -> io::Result<Option<Box<dyn Duplex>>> {
        match self.0.lock().unwrap().try_recv() {
            Ok(s) => Ok(Some(Box::new(s))),
            Err(_) => Ok(None),
        }
    }
}
