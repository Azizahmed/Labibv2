// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The agents' computer: one machine per data folder, its life (set up on
//! the person's yes, start on demand, pause after idle, stop, remove), its
//! screens, and its files (`docs/contracts/computer.md` §2, §7).

use crate::door::{Door, DoorGate, RefuseAll, Resolver, system_resolver};
use crate::hypervisor::{Duplex, Hypervisor, MachineSpec, Vm};
use crate::image::{self, ImageSource, ImageSpec};
use crate::screen::{DEFAULT_HEIGHT, DEFAULT_WIDTH, Driver, Screen};
use crate::tools::Unavailable;
use crate::{COMPUTER_DIR, Error, Settings as ComputerSettings, clean, disk, seed};
use labib_vm_guest::proto::{self, Entry, Open, Purpose, Reply, Request, Response};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

/// The packages the set-up installs: a light desktop, a VNC server able to
/// run a display per screen, a terminal, a browser, fonts (Arabic among
/// them).
pub const DESKTOP_PACKAGES: &[&str] = &[
    "xfce4",
    "xfce4-terminal",
    "tigervnc-standalone-server",
    "dbus-x11",
    "firefox-esr",
    "fonts-noto-core",
];

/// The hosts the set-up reaches through the door (Debian's package
/// mirror), named on the set-up page so the person can allow them.
pub const SETUP_HOSTS: &[&str] = &["deb.debian.org"];

/// What a set-up downloads and reaches, for the set-up page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SetupPlan {
    pub image: &'static str,
    pub image_bytes: u64,
    pub packages: Vec<&'static str>,
    pub hosts: Vec<&'static str>,
}

/// One step of the set-up.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SetupStep {
    /// Downloading the image (`done`, `total` in bytes).
    Download,
    /// Making the machine's disk.
    Disk,
    /// The machine's first start (cloud-init sets it up).
    FirstBoot,
    /// Installing the desktop through the door.
    Desktop,
}

/// What the computer is doing.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Status {
    NotSetUp,
    NotAvailable {
        reason: String,
    },
    SettingUp {
        step: SetupStep,
        done: u64,
        total: u64,
    },
    Off,
    Starting,
    Running,
    Asleep,
    Failed {
        message: String,
    },
}

/// A folder of the machine, as listed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Listing {
    pub entries: Vec<Entry>,
    /// More entries than [`proto::MAX_ENTRIES`] were there.
    pub cut: bool,
}

/// The result of a command run in the machine; every text passed
/// [`clean`], each at most 64 KiB.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Ran {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub cut: bool,
}

/// How a [`Computer`] is made.
#[derive(Clone)]
pub struct ComputerConfig {
    /// `<data>/computer/`.
    pub dir: PathBuf,
    /// What runs the machine.
    pub hypervisor: Arc<dyn Hypervisor>,
    /// The helper copied into the machine (a static musl binary), or why it
    /// is not there.
    pub guest: Result<PathBuf, Unavailable>,
    pub image: ImageSpec,
    pub image_source: ImageSource,
    /// Labib's resolver for the door.
    pub resolver: Resolver,
    pub desktop: Vec<String>,
    /// How long a first start may take before the helper answers.
    pub first_boot: Duration,
    /// How long a later start may take.
    pub boot: Duration,
}

impl ComputerConfig {
    /// The computer of the data folder `data`, run by `hypervisor`, with the
    /// pinned image.
    pub fn new(
        data: &Path,
        hypervisor: Arc<dyn Hypervisor>,
        guest: Result<PathBuf, Unavailable>,
    ) -> Self {
        Self {
            dir: data.join(COMPUTER_DIR),
            hypervisor,
            guest,
            image: image::for_host(),
            image_source: ImageSource::from_env(),
            resolver: system_resolver(),
            desktop: DESKTOP_PACKAGES.iter().map(|p| p.to_string()).collect(),
            first_boot: Duration::from_secs(15 * 60),
            boot: Duration::from_secs(5 * 60),
        }
    }
}

/// A connection to the helper for `purpose`, after its [`Reply::Ready`]
/// (or the head of a file for [`Purpose::ReadFile`]).
fn open_helper(
    vm: &dyn Vm,
    purpose: Purpose,
    timeout: Duration,
) -> Result<(Box<dyn Duplex>, Reply), Error> {
    let mut s = vm
        .connect(proto::HELPER_PORT, timeout)
        .map_err(Error::Link)?;
    // A machine that does not answer must not hold the caller forever.
    s.set_read_timeout(Some(timeout)).map_err(Error::Link)?;
    s.set_write_timeout(Some(timeout)).map_err(Error::Link)?;
    proto::write_json(
        &mut s,
        &Open {
            v: proto::VERSION,
            purpose,
        },
    )
    .map_err(Error::Link)?;
    match proto::read_json::<Reply>(&mut s).map_err(Error::Link)? {
        Reply::Refused { message } => Err(Error::Machine(clean(&message, 500))),
        reply => Ok((s, reply)),
    }
}

struct Machine {
    vm: Arc<dyn Vm>,
    door: Arc<Door>,
    stopping: Arc<AtomicBool>,
    asleep: AtomicBool,
    screens: Mutex<HashMap<String, Arc<Screen>>>,
    displays: Mutex<HashMap<String, u16>>,
}

impl Machine {
    fn alive(&self) -> bool {
        self.vm.alive()
    }

    fn wait_exit(&self, timeout: Duration) -> bool {
        self.vm.wait_exit(timeout)
    }

    fn call(&self, request: &Request, timeout: Duration) -> Result<Response, Error> {
        let (mut s, _) = open_helper(&*self.vm, Purpose::Control, Duration::from_secs(10))?;
        s.set_read_timeout(Some(timeout)).map_err(Error::Link)?;
        proto::write_json(&mut s, request).map_err(Error::Link)?;
        match proto::read_json::<Response>(&mut s).map_err(Error::Link)? {
            Response::Error { message } => Err(Error::Machine(clean(&message, 2000))),
            r => Ok(r),
        }
    }
}

struct Inner {
    config: ComputerConfig,
    settings: Mutex<ComputerSettings>,
    status: Mutex<Status>,
    watchers: Mutex<Vec<Sender<Status>>>,
    gate: Arc<Mutex<Arc<dyn DoorGate>>>,
    setup: Arc<AtomicBool>,
    life: Mutex<()>,
    machine: Mutex<Option<Arc<Machine>>>,
    used: Arc<Mutex<Instant>>,
    cancel: AtomicBool,
}

/// The agents' computer of one data folder. Dropping it stops the machine.
pub struct Computer {
    inner: Arc<Inner>,
}

impl Drop for Computer {
    fn drop(&mut self) {
        let _ = self.inner.stop_machine(Duration::from_secs(15));
    }
}

const READY: &str = "ready";
const INSTANCE: &str = "instance";

impl Computer {
    /// The computer described by `config`, with the person's `settings`.
    /// Nothing starts.
    pub fn open(config: ComputerConfig, settings: ComputerSettings) -> Computer {
        let inner = Arc::new(Inner {
            config,
            settings: Mutex::new(settings.bounded()),
            status: Mutex::new(Status::NotSetUp),
            watchers: Mutex::new(Vec::new()),
            gate: Arc::new(Mutex::new(Arc::new(RefuseAll))),
            setup: Arc::new(AtomicBool::new(false)),
            life: Mutex::new(()),
            machine: Mutex::new(None),
            used: Arc::new(Mutex::new(Instant::now())),
            cancel: AtomicBool::new(false),
        });
        let first = inner.resting_status();
        inner.set_status(first);
        let weak = Arc::downgrade(&inner);
        let _ = std::thread::Builder::new()
            .name("labib-vm-idle".into())
            .spawn(move || idle(weak));
        Computer { inner }
    }

    /// What the computer is doing now.
    pub fn status(&self) -> Status {
        self.inner.status()
    }

    /// Told every change of [`Computer::status`].
    pub fn watch(&self) -> Receiver<Status> {
        let (tx, rx) = channel();
        if let Ok(mut w) = self.inner.watchers.lock() {
            w.push(tx);
        }
        rx
    }

    /// The host's gate for the door (until set, everything is refused).
    pub fn set_gate(&self, gate: Arc<dyn DoorGate>) {
        if let Ok(mut g) = self.inner.gate.lock() {
            *g = gate;
        }
    }

    /// The name of the hypervisor that runs the machine.
    pub fn hypervisor(&self) -> &'static str {
        self.inner.config.hypervisor.name()
    }

    pub fn settings(&self) -> ComputerSettings {
        self.inner.settings()
    }

    /// New settings (kept in range). Processors, memory and a bigger disk
    /// apply at the next start; turning it off stops it.
    pub fn set_settings(&self, settings: ComputerSettings) -> Result<(), Error> {
        let settings = settings.bounded();
        let off = !settings.on;
        if let Ok(mut s) = self.inner.settings.lock() {
            *s = settings;
        }
        if off {
            self.stop()?;
        }
        Ok(())
    }

    /// What a set-up downloads and reaches.
    pub fn setup_plan(&self) -> SetupPlan {
        SetupPlan {
            image: self.inner.config.image.name,
            image_bytes: self.inner.config.image.size,
            packages: DESKTOP_PACKAGES.to_vec(),
            hosts: SETUP_HOSTS.to_vec(),
        }
    }

    /// Sets the machine up, after the person's yes: downloads and checks the
    /// image, makes the disk, starts the machine for the first time and
    /// installs the desktop through the door (the person, or a rule,
    /// allows its hosts). Blocking; status says each step. Ends running.
    pub fn set_up(&self) -> Result<(), Error> {
        let inner = &self.inner;
        let _life = inner.life.lock().map_err(|_| Error::SettingUp)?;
        inner.available()?;
        inner.cancel.store(false, Ordering::SeqCst);
        let result = inner.set_up_locked();
        inner.setup.store(false, Ordering::SeqCst);
        if let Err(e) = &result {
            // A machine a failed set-up started is not left running unseen.
            let _ = inner.stop_machine(Duration::from_secs(30));
            inner.set_status(Status::Failed {
                message: e.to_string(),
            });
        }
        result
    }

    /// Stops a set-up's download.
    pub fn cancel_set_up(&self) {
        self.inner.cancel.store(true, Ordering::SeqCst);
    }

    /// Starts the machine (or wakes it), waiting until its helper answers.
    pub fn start(&self) -> Result<(), Error> {
        self.inner.ensure_running()
    }

    /// Pauses the machine now (it wakes on the next use).
    pub fn sleep(&self) -> Result<(), Error> {
        self.inner.sleep()
    }

    /// Stops the machine (it shuts down; after 30 s it is ended).
    pub fn stop(&self) -> Result<(), Error> {
        let _life = self.inner.life.lock().map_err(|_| Error::SettingUp)?;
        self.inner.stop_machine(Duration::from_secs(30))
    }

    /// Removes the machine: stops it and deletes its disk, seed, sockets
    /// and logs (the person confirmed). The downloaded image is kept (a
    /// plain file, checked again against its pin by the next set-up), so
    /// setting it up again downloads nothing. The computer is then not set
    /// up.
    pub fn remove(&self) -> Result<(), Error> {
        let _life = self.inner.life.lock().map_err(|_| Error::SettingUp)?;
        self.inner.stop_machine(Duration::from_secs(30))?;
        let dir = &self.inner.config.dir;
        if let Some(run) = short_run_dir(dir) {
            if run != dir.join("run") {
                let _ = std::fs::remove_dir_all(run);
            }
        }
        let image = std::ffi::OsStr::new(self.inner.config.image.file);
        let entries = match std::fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let s = self.inner.resting_status();
                self.inner.set_status(s);
                return Ok(());
            }
            Err(e) => return Err(Error::Io(e)),
        };
        for entry in entries {
            let entry = entry?;
            let kind = entry.file_type()?;
            // The image is kept only as the plain file set-up made.
            if entry.file_name() == image && kind.is_file() {
                continue;
            }
            let path = entry.path();
            let gone = if kind.is_dir() {
                std::fs::remove_dir_all(&path)
            } else {
                std::fs::remove_file(&path)
            };
            match gone {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(Error::Io(e)),
            }
        }
        let s = self.inner.resting_status();
        self.inner.set_status(s);
        Ok(())
    }

    /// Why the machine cannot run here, when it cannot (the kind behind
    /// [`Status::NotAvailable`], for the app's own words).
    pub fn unavailable(&self) -> Option<Unavailable> {
        match self.inner.available() {
            Err(Error::NotAvailable(u)) => Some(u),
            _ => None,
        }
    }

    /// The folder the machine lives in (`<data>/computer`).
    pub fn dir(&self) -> &Path {
        &self.inner.config.dir
    }

    /// Whether a set-up finished (the machine exists and has its desktop).
    pub fn is_set_up(&self) -> bool {
        self.inner.is_set_up()
    }

    /// The screen called `id`, started (and the machine with it) when
    /// needed.
    pub fn screen(&self, id: &str) -> Result<Arc<Screen>, Error> {
        let machine = self.inner.ensure_running_machine()?;
        if let Ok(screens) = machine.screens.lock() {
            if let Some(s) = screens.get(id) {
                if !s.ended() {
                    return Ok(s.clone());
                }
            }
        }
        let display = {
            let mut displays = machine.displays.lock().map_err(|_| Error::SettingUp)?;
            match displays.get(id) {
                Some(d) => *d,
                None => {
                    let used: Vec<u16> = displays.values().copied().collect();
                    let free = (proto::FIRST_DISPLAY..proto::FIRST_DISPLAY + proto::MAX_SCREENS)
                        .find(|d| !used.contains(d))
                        .ok_or_else(|| Error::Machine("every screen is in use".into()))?;
                    displays.insert(id.to_string(), free);
                    free
                }
            }
        };
        machine.call(
            &Request::ScreenStart {
                display,
                width: DEFAULT_WIDTH,
                height: DEFAULT_HEIGHT,
            },
            Duration::from_secs(60),
        )?;
        let (stream, _) = open_helper(
            &*machine.vm,
            Purpose::Screen { display },
            Duration::from_secs(10),
        )?;
        // The handshake that follows has no deadline of its own.
        stream.set_read_timeout(None).map_err(Error::Link)?;
        let screen = Arc::new(Screen::new(
            id.to_string(),
            display,
            stream,
            self.inner.used.clone(),
        )?);
        if let Ok(mut screens) = machine.screens.lock() {
            screens.insert(id.to_string(), screen.clone());
        }
        self.inner.touch();
        Ok(screen)
    }

    /// The screen called `id` if it is open now (nothing starts).
    pub fn open_screen(&self, id: &str) -> Option<Arc<Screen>> {
        let machine = self.inner.machine.lock().ok()?.clone()?;
        let screens = machine.screens.lock().ok()?;
        screens.get(id).filter(|s| !s.ended()).cloned()
    }

    /// Closes the screen called `id` and its display in the machine.
    pub fn close_screen(&self, id: &str) -> Result<(), Error> {
        let Some(machine) = self.inner.running_machine() else {
            return Ok(());
        };
        let screen = machine.screens.lock().ok().and_then(|mut s| s.remove(id));
        let display = machine.displays.lock().ok().and_then(|mut d| d.remove(id));
        drop(screen);
        if let Some(display) = display {
            machine.call(&Request::ScreenStop { display }, Duration::from_secs(30))?;
        }
        Ok(())
    }

    /// The names of the screens open now.
    pub fn screens(&self) -> Vec<String> {
        let Some(machine) = self.inner.machine.lock().ok().and_then(|m| m.clone()) else {
            return Vec::new();
        };
        let Ok(screens) = machine.screens.lock() else {
            return Vec::new();
        };
        let mut names: Vec<String> = screens
            .iter()
            .filter(|(_, s)| !s.ended())
            .map(|(n, _)| n.clone())
            .collect();
        names.sort();
        names
    }

    /// Lists a folder under `/workspace`.
    pub fn list(&self, path: &str) -> Result<Listing, Error> {
        let machine = self.inner.ensure_running_machine()?;
        match machine.call(
            &Request::List {
                path: path.to_string(),
            },
            Duration::from_secs(30),
        )? {
            Response::Listing { entries, cut } => Ok(Listing {
                entries: entries
                    .into_iter()
                    .take(proto::MAX_ENTRIES)
                    .map(|mut e| {
                        e.name = clean(&e.name, 255).replace(['\n', '\t', '/'], " ");
                        e
                    })
                    .collect(),
                cut,
            }),
            _ => Err(Error::Machine("the machine answered something else".into())),
        }
    }

    /// At most `max` bytes of a file under `/workspace` (for a preview),
    /// and its whole size.
    pub fn read(&self, path: &str, max: u64) -> Result<(Vec<u8>, u64), Error> {
        let mut out = Vec::new();
        let size = self.read_into(path, max, &mut out)?;
        Ok((out, size))
    }

    fn read_into(&self, path: &str, max: u64, out: &mut dyn Write) -> Result<u64, Error> {
        let machine = self.inner.ensure_running_machine()?;
        let (mut s, reply) = open_helper(
            &*machine.vm,
            Purpose::ReadFile {
                path: path.to_string(),
                max,
            },
            Duration::from_secs(30),
        )?;
        let Reply::FileHead { size } = reply else {
            return Err(Error::Machine("the machine answered something else".into()));
        };
        let mut sink = out;
        proto::receive_data(&mut s, &mut sink, max.min(size)).map_err(Error::Link)?;
        self.inner.touch();
        Ok(size)
    }

    /// Copies the person's file `from` into the machine as `to` (a full
    /// path under `/workspace`). The person's own action, or an agent's
    /// after the gate allowed it.
    pub fn copy_in(&self, from: &Path, to: &str) -> Result<u64, Error> {
        let meta = std::fs::symlink_metadata(from)?;
        if !meta.is_file() {
            return Err(Error::Io(std::io::Error::other(format!(
                "{} is not a plain file",
                from.display()
            ))));
        }
        let size = meta.len();
        let mut file = std::fs::File::open(from)?;
        let machine = self.inner.ensure_running_machine()?;
        let (mut s, _) = open_helper(
            &*machine.vm,
            Purpose::WriteFile {
                path: to.to_string(),
                size,
            },
            Duration::from_secs(60),
        )?;
        let sent = proto::send_data(&mut file, &mut s, size).map_err(Error::Link)?;
        match proto::read_json::<Reply>(&mut s).map_err(Error::Link)? {
            Reply::Written { size: n } if n == sent => {
                self.inner.touch();
                Ok(n)
            }
            Reply::Refused { message } => Err(Error::Machine(clean(&message, 500))),
            _ => Err(Error::Machine(
                "the machine did not keep the whole file".into(),
            )),
        }
    }

    /// Copies the machine's file `from` (under `/workspace`) to `to` on the
    /// person's computer: written beside it under another name, then moved
    /// into place (never through a link at `to`). At most `max` bytes.
    pub fn copy_out(&self, from: &str, to: &Path, max: u64) -> Result<u64, Error> {
        if std::fs::symlink_metadata(to).is_ok_and(|m| m.file_type().is_symlink() || m.is_dir()) {
            return Err(Error::Io(std::io::Error::other(format!(
                "{} is a link or a folder",
                to.display()
            ))));
        }
        let dir = to
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        let name = to
            .file_name()
            .ok_or_else(|| Error::Io(std::io::Error::other("that names no file")))?;
        let part = dir.join(format!(".{}.labib-part", name.to_string_lossy()));
        let _ = std::fs::remove_file(&part);
        let result = (|| {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&part)?;
            let size = self.read_into(from, max, &mut file)?;
            if size > max {
                return Err(Error::Machine(format!(
                    "the file is {size} bytes, more than the {max} allowed"
                )));
            }
            file.sync_all()?;
            std::fs::rename(&part, to)?;
            Ok(size)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&part);
        }
        result
    }

    /// Writes `bytes` as the file `to` (a full path under `/workspace`).
    pub fn write(&self, to: &str, bytes: &[u8]) -> Result<u64, Error> {
        let machine = self.inner.ensure_running_machine()?;
        let (mut s, _) = open_helper(
            &*machine.vm,
            Purpose::WriteFile {
                path: to.to_string(),
                size: bytes.len() as u64,
            },
            Duration::from_secs(60),
        )?;
        let mut cursor = std::io::Cursor::new(bytes);
        let sent = proto::send_data(&mut cursor, &mut s, bytes.len() as u64).map_err(Error::Link)?;
        match proto::read_json::<Reply>(&mut s).map_err(Error::Link)? {
            Reply::Written { size: n } if n == sent => {
                self.inner.touch();
                Ok(n)
            }
            Reply::Refused { message } => Err(Error::Machine(clean(&message, 500))),
            _ => Err(Error::Machine(
                "the machine did not keep the whole file".into(),
            )),
        }
    }

    /// The display number of the screen called `id`, when it is open.
    pub fn display_of(&self, id: &str) -> Option<u16> {
        self.open_screen(id).map(|s| s.display())
    }

    /// Runs `command` in the machine as its user (in `/workspace`, with
    /// `display` as `DISPLAY` when given). At most `timeout_s` seconds.
    pub fn run(&self, command: &str, timeout_s: u32, display: Option<u16>) -> Result<Ran, Error> {
        let response = self.run_raw(command, timeout_s.clamp(1, 600), display)?;
        match response {
            Response::Ran {
                stdout,
                stderr,
                exit_code,
                timed_out,
                cut,
            } => Ok(Ran {
                stdout: clean(&stdout, 64 * 1024),
                stderr: clean(&stderr, 64 * 1024),
                exit_code,
                timed_out,
                cut,
            }),
            _ => Err(Error::Machine("the machine answered something else".into())),
        }
    }

    fn run_raw(
        &self,
        command: &str,
        timeout_s: u32,
        display: Option<u16>,
    ) -> Result<Response, Error> {
        let machine = self.inner.ensure_running_machine()?;
        let r = machine.call(
            &Request::Run {
                command: command.to_string(),
                timeout_s,
                display,
                max_output: 64 * 1024,
            },
            Duration::from_secs(u64::from(timeout_s) + 30),
        );
        self.inner.touch();
        r
    }
}

impl Inner {
    fn status(&self) -> Status {
        self.status
            .lock()
            .map(|s| s.clone())
            .unwrap_or(Status::Failed {
                message: "busy".into(),
            })
    }

    fn set_status(&self, status: Status) {
        if let Ok(mut s) = self.status.lock() {
            if *s == status {
                return;
            }
            *s = status.clone();
        }
        if let Ok(mut w) = self.watchers.lock() {
            w.retain(|tx| tx.send(status.clone()).is_ok());
        }
    }

    fn settings(&self) -> ComputerSettings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    fn touch(&self) {
        if let Ok(mut u) = self.used.lock() {
            *u = Instant::now();
        }
    }

    fn available(&self) -> Result<(), Error> {
        self.config
            .hypervisor
            .available()
            .map_err(Error::NotAvailable)?;
        self.config
            .guest
            .as_ref()
            .map(|_| ())
            .map_err(|e| Error::NotAvailable(e.clone()))
    }

    fn is_set_up(&self) -> bool {
        self.config.dir.join(READY).is_file()
    }

    /// The status when nothing runs.
    fn resting_status(&self) -> Status {
        match self.available() {
            Err(Error::NotAvailable(u)) => Status::NotAvailable {
                reason: u.to_string(),
            },
            _ if self.is_set_up() => Status::Off,
            _ => Status::NotSetUp,
        }
    }

    fn running_machine(&self) -> Option<Arc<Machine>> {
        let m = self.machine.lock().ok()?.clone()?;
        m.alive().then_some(m)
    }

    fn ensure_running(&self) -> Result<(), Error> {
        self.ensure_running_machine().map(|_| ())
    }

    fn ensure_running_machine(&self) -> Result<Arc<Machine>, Error> {
        if let Some(m) = self.running_machine() {
            if m.asleep.load(Ordering::SeqCst) {
                m.vm.resume().map_err(Error::Link)?;
                m.asleep.store(false, Ordering::SeqCst);
                self.set_status(Status::Running);
            }
            self.touch();
            return Ok(m);
        }
        // A set-up holds the machine for minutes: say so rather than wait.
        // Another start (a second agent's call) is waited for.
        if matches!(self.status(), Status::SettingUp { .. }) {
            return Err(Error::SettingUp);
        }
        let _life = self.life.lock().map_err(|_| Error::SettingUp)?;
        if let Some(m) = self.running_machine() {
            return Ok(m);
        }
        if !self.settings().on {
            return Err(Error::TurnedOff);
        }
        self.available()?;
        if !self.is_set_up() {
            return Err(Error::NotSetUp);
        }
        self.boot(self.config.boot, false)
    }

    fn set_up_locked(&self) -> Result<(), Error> {
        self.available()?;
        let dir = &self.config.dir;
        std::fs::create_dir_all(dir)?;
        let image_path = dir.join(self.config.image.file);
        let total = self.config.image.size;
        self.set_status(Status::SettingUp {
            step: SetupStep::Download,
            done: 0,
            total,
        });
        let mut last = Instant::now();
        image::fetch(
            &self.config.image,
            &self.config.image_source,
            &image_path,
            &mut |done, total| {
                if last.elapsed() > Duration::from_millis(250) || done == total {
                    last = Instant::now();
                    self.set_status(Status::SettingUp {
                        step: SetupStep::Download,
                        done,
                        total,
                    });
                }
                !self.cancel.load(Ordering::SeqCst)
            },
        )?;
        self.set_status(Status::SettingUp {
            step: SetupStep::Disk,
            done: 0,
            total: 0,
        });
        let kind = self.config.hypervisor.disk_kind();
        let disk_path = dir.join(kind.file_name());
        if !disk_path.exists() {
            let size = u64::from(self.settings().disk_gib) << 30;
            let mut last = Instant::now();
            disk::create(kind, dir, &image_path, size, &mut |done, total| {
                if last.elapsed() > Duration::from_millis(250) || done == total {
                    last = Instant::now();
                    self.set_status(Status::SettingUp {
                        step: SetupStep::Disk,
                        done,
                        total,
                    });
                }
                !self.cancel.load(Ordering::SeqCst)
            })
            .map_err(|e| {
                if disk::stopped(&e) {
                    Error::Image(image::ImageError::Stopped)
                } else {
                    Error::Io(e)
                }
            })?;
            let instance = format!("labib-{}", now_ms());
            crate::write_atomic(&dir.join(INSTANCE), instance.as_bytes())
                .map_err(|e| Error::Io(std::io::Error::other(e.to_string())))?;
        }
        self.set_status(Status::SettingUp {
            step: SetupStep::FirstBoot,
            done: 0,
            total: 0,
        });
        let machine = match self.running_machine() {
            Some(m) => m,
            None => self.boot(self.config.first_boot, true)?,
        };
        self.set_status(Status::SettingUp {
            step: SetupStep::Desktop,
            done: 0,
            total: 0,
        });
        self.setup.store(true, Ordering::SeqCst);
        let ran = machine.call(
            &Request::Install {
                packages: self.config.desktop.clone(),
            },
            Duration::from_secs(3700),
        );
        self.setup.store(false, Ordering::SeqCst);
        match ran? {
            Response::Ran {
                exit_code: Some(0), ..
            } => {}
            Response::Ran {
                stdout,
                stderr,
                exit_code,
                timed_out,
                ..
            } => {
                let tail = |t: &str| -> String {
                    let lines: Vec<&str> = t.lines().collect();
                    lines[lines.len().saturating_sub(8)..].join("\n")
                };
                let why = if timed_out {
                    "it took too long".to_string()
                } else {
                    format!("apt ended with {exit_code:?}")
                };
                return Err(Error::Machine(clean(
                    &format!(
                        "installing the desktop failed ({why}):\n{}\n{}",
                        tail(&stdout),
                        tail(&stderr)
                    ),
                    3000,
                )));
            }
            _ => return Err(Error::Machine("the machine answered something else".into())),
        }
        crate::write_atomic(&dir.join(READY), b"1\n")
            .map_err(|e| Error::Io(std::io::Error::other(e.to_string())))?;
        self.set_status(Status::Running);
        Ok(())
    }

    /// Starts the machine and waits for the helper (life is held).
    fn boot(&self, timeout: Duration, setting_up: bool) -> Result<Arc<Machine>, Error> {
        self.available()?;
        let guest = self
            .config
            .guest
            .as_ref()
            .map_err(|e| Error::NotAvailable(e.clone()))?
            .clone();
        let dir = &self.config.dir;
        let settings = self.settings();
        if !setting_up {
            self.set_status(Status::Starting);
        }
        let fail = |e: Error| {
            self.set_status(Status::Failed {
                message: e.to_string(),
            });
            e
        };
        let kind = self.config.hypervisor.disk_kind();
        let disk_path = dir.join(kind.file_name());
        let (size, base) = disk::open(kind, &disk_path).map_err(|e| fail(e.into()))?;
        let want = u64::from(settings.disk_gib) << 30;
        if want > size {
            disk::grow(kind, &disk_path, want).map_err(|e| fail(e.into()))?;
        }
        let instance =
            std::fs::read_to_string(dir.join(INSTANCE)).unwrap_or_else(|_| "labib-computer".into());
        let seed_path = dir.join("seed.iso");
        seed::write(&seed_path, instance.trim(), &guest).map_err(|e| fail(e.into()))?;
        let run = short_run_dir(dir).ok_or_else(|| {
            fail(Error::Io(std::io::Error::other(
                "no folder for the machine's sockets",
            )))
        })?;
        std::fs::create_dir_all(&run).map_err(|e| fail(e.into()))?;
        #[cfg(unix)]
        let _ = std::fs::set_permissions(&run, std::os::unix::fs::PermissionsExt::from_mode(0o700));
        let logs = dir.join("logs");
        std::fs::create_dir_all(&logs).map_err(|e| fail(e.into()))?;
        let spec = MachineSpec {
            disk: disk_path,
            seed: seed_path,
            base,
            run,
            logs,
            cpus: settings.cpus,
            memory_mib: settings.memory_mib,
        };
        let vm = self.config.hypervisor.start(&spec).map_err(|e| {
            fail(Error::Stopped(format!(
                "the hypervisor could not start the machine: {e}"
            )))
        })?;
        let listener = match vm.listen(proto::DOOR_PORT) {
            Ok(l) => l,
            Err(e) => {
                vm.kill(Duration::from_secs(5));
                return Err(fail(e.into()));
            }
        };
        let door = Door::new(
            self.gate.clone(),
            self.setup.clone(),
            self.config.resolver.clone(),
        );
        door.serve(listener);
        let machine = Arc::new(Machine {
            vm,
            door,
            stopping: Arc::new(AtomicBool::new(false)),
            asleep: AtomicBool::new(false),
            screens: Mutex::new(HashMap::new()),
            displays: Mutex::new(HashMap::new()),
        });
        if let Ok(mut m) = self.machine.lock() {
            *m = Some(machine.clone());
        }
        // Wait for the helper.
        let started = Instant::now();
        loop {
            if !machine.alive() {
                machine.door.close();
                return Err(fail(Error::Stopped(clean(
                    &format!(
                        "the machine ended while starting. {}",
                        machine.vm.log_tail()
                    ),
                    1000,
                ))));
            }
            if machine.vm.link_ready() {
                if let Ok(Response::Hello { v, .. }) =
                    machine.call(&Request::Hello, Duration::from_secs(5))
                {
                    if v != proto::VERSION {
                        let _ = self.kill(&machine, Duration::from_secs(5));
                        return Err(fail(Error::Machine(
                            "the machine's helper speaks another version".into(),
                        )));
                    }
                    break;
                }
            }
            if started.elapsed() > timeout {
                let _ = self.kill(&machine, Duration::from_secs(5));
                return Err(fail(Error::Stopped(
                    "the machine did not answer in time (logs in the computer folder)".into(),
                )));
            }
            std::thread::sleep(Duration::from_millis(500));
        }
        self.touch();
        if !setting_up {
            self.set_status(Status::Running);
        }
        Ok(machine)
    }

    fn sleep(&self) -> Result<(), Error> {
        let Some(m) = self.running_machine() else {
            return Ok(());
        };
        if m.asleep.load(Ordering::SeqCst) || self.setup.load(Ordering::SeqCst) {
            return Ok(());
        }
        m.vm.pause().map_err(Error::Link)?;
        m.asleep.store(true, Ordering::SeqCst);
        self.set_status(Status::Asleep);
        Ok(())
    }

    fn kill(&self, m: &Machine, wait: Duration) -> Result<(), Error> {
        m.stopping.store(true, Ordering::SeqCst);
        m.door.close();
        m.vm.kill(wait);
        Ok(())
    }

    /// Shuts the machine down: the helper powers it off; after `wait` it is
    /// ended.
    fn stop_machine(&self, wait: Duration) -> Result<(), Error> {
        let machine = self.machine.lock().ok().and_then(|mut m| m.take());
        if let Some(m) = machine {
            m.stopping.store(true, Ordering::SeqCst);
            if m.alive() {
                if m.asleep.load(Ordering::SeqCst) || m.vm.paused().unwrap_or(false) {
                    let _ = m.vm.resume();
                }
                let asked = m.call(&Request::PowerOff, Duration::from_secs(5)).is_ok()
                    || m.vm.power_button().is_ok();
                if !(asked && m.wait_exit(wait)) {
                    self.kill(&m, Duration::from_secs(5))?;
                }
            }
            m.door.close();
            if let Ok(mut screens) = m.screens.lock() {
                screens.clear();
            }
        }
        let s = self.resting_status();
        self.set_status(s);
        Ok(())
    }
}

/// Pauses the machine after the person's idle time, and notices a machine
/// that ended by itself.
fn idle(inner: Weak<Inner>) {
    loop {
        std::thread::sleep(Duration::from_secs(2));
        let Some(inner) = inner.upgrade() else {
            return;
        };
        let machine = inner.machine.lock().ok().and_then(|m| m.clone());
        let Some(m) = machine else { continue };
        if !m.alive() {
            if !m.stopping.load(Ordering::SeqCst) {
                if let Ok(mut slot) = inner.machine.lock() {
                    *slot = None;
                    m.door.close();
                    inner.set_status(Status::Failed {
                        message: "the machine stopped by itself".into(),
                    });
                }
            }
            continue;
        }
        let Some(minutes) = inner.settings().sleep_after_min else {
            continue;
        };
        let person_drives = m
            .screens
            .lock()
            .map(|s| s.values().any(|s| s.driver() == Driver::Person))
            .unwrap_or(true);
        let quiet = inner
            .used
            .lock()
            .map(|u| u.elapsed() > Duration::from_secs(u64::from(minutes) * 60))
            .unwrap_or(false);
        if quiet
            && !person_drives
            && !inner.setup.load(Ordering::SeqCst)
            && inner.life.try_lock().is_ok()
        {
            let _ = inner.sleep();
        }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// The folder of the machine's sockets: `<dir>/run` when its longest
/// socket path fits a Unix socket address, else a private folder in the
/// runtime folder named after `dir`.
fn short_run_dir(dir: &Path) -> Option<PathBuf> {
    let run = dir.join("run");
    let longest = run.join(format!("vsock.sock_{}", proto::DOOR_PORT));
    if longest.as_os_str().len() < 100 {
        return Some(run);
    }
    use sha2::Digest;
    let hash = sha2::Sha256::digest(dir.as_os_str().as_encoded_bytes());
    let name: String = hash.iter().take(6).map(|b| format!("{b:02x}")).collect();
    let base = std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .unwrap_or_else(std::env::temp_dir);
    Some(base.join(format!("labib-vm-{name}")))
}
