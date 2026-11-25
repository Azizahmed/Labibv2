// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The Mac's hypervisor (docs/PLAN.md, 8.1): Apple's Virtualization.framework,
//! driven by `labib-vz`, a small signed Swift program
//! (`labib/vmd/macos/labib-vz`). Virtualization.framework has no command line
//! and no Rust binding worth trusting, so the helper owns the
//! `VZVirtualMachine` and this file owns the helper:
//!
//! * the helper is started once per machine (`labib-vz run ...`) in a
//!   process group of its own, and exits when its stdin closes (so it dies
//!   with Labib);
//! * pause, resume, power button and stop are commands on its stdin, answered
//!   on its stdout ([`crate::vz_protocol`]);
//! * the link into the machine is the same one Cloud Hypervisor offers on
//!   Linux: `<run>/vsock.sock` takes `CONNECT <port>`, and the machine's
//!   connections to the host's door arrive at `<run>/vsock.sock_<port>`
//!   ([`crate::vsock_unix`]). The helper bridges those Unix sockets to
//!   `VZVirtioSocketDevice`.
//!
//! The machine has no network device at all (the helper adds none), and its
//! disk is a raw image ([`DiskKind::Raw`]): Virtualization.framework does not
//! read qcow2.
//!
//! This file is plain Unix, so its tests (with a fake `labib-vz` written in
//! `sh`) run on Linux; **only the helper itself needs a Mac**.

use crate::disk::DiskKind;
use crate::hypervisor::{Duplex, Hypervisor, Listener, MachineSpec, Vm};
use crate::tools::Unavailable;
use crate::vsock_unix;
use crate::vz_protocol::{self, Command, Event, Message, Verb};
use labib_vm_guest::proto::DOOR_PORT;
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command as Process, ExitStatus, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

/// How long a command waits for the helper's answer.
const ANSWER: Duration = Duration::from_secs(30);
/// How long `labib-vz check` may take.
const CHECK: Duration = Duration::from_secs(15);

/// The arguments of `labib-vz run`: the disk and the seed, the folder of the
/// sockets, where the serial console goes, the size, and the host ports the
/// machine may connect to. Nothing about a network: there is no flag for
/// one.
pub fn run_args(spec: &MachineSpec) -> Vec<String> {
    let p = |path: &Path| path.to_string_lossy().into_owned();
    let efi_vars = spec
        .disk
        .parent()
        .unwrap_or(Path::new("."))
        .join("efi-vars.fd");
    vec![
        "run".into(),
        "--disk".into(),
        p(&spec.disk),
        "--seed".into(),
        p(&spec.seed),
        "--efi-vars".into(),
        p(&efi_vars),
        "--run".into(),
        p(&spec.run),
        "--serial".into(),
        p(&spec.logs.join("serial.log")),
        "--cpus".into(),
        spec.cpus.to_string(),
        "--memory-mib".into(),
        spec.memory_mib.to_string(),
        "--host-port".into(),
        DOOR_PORT.to_string(),
    ]
}

/// Virtualization.framework through `labib-vz`.
pub struct VirtualizationFramework {
    helper: Result<PathBuf, Unavailable>,
    /// The last answer of `labib-vz check` and when it came (the app asks
    /// for the status often; the helper is a process).
    checked: Mutex<Option<(Instant, Result<(), Unavailable>)>>,
}

/// How long a good answer of `check` is kept, and a bad one.
const KEEP_OK: Duration = Duration::from_secs(60);
const KEEP_BAD: Duration = Duration::from_secs(5);

impl VirtualizationFramework {
    /// With the helper [`crate::Tools::locate_vz`] found (or why not).
    pub fn new(helper: Result<PathBuf, Unavailable>) -> Self {
        Self {
            helper,
            checked: Mutex::new(None),
        }
    }
}

impl Hypervisor for VirtualizationFramework {
    fn name(&self) -> &'static str {
        "virtualization-framework"
    }

    /// Asks the helper (`labib-vz check`): macOS 13 or newer, the framework
    /// supported on this Mac, and the helper carrying the
    /// `com.apple.security.virtualization` entitlement. A helper that is
    /// killed by the system for its signature reads as not entitled.
    fn available(&self) -> Result<(), Unavailable> {
        if let Ok(mut checked) = self.checked.lock() {
            if let Some((at, answer)) = &*checked {
                let keep = if answer.is_ok() { KEEP_OK } else { KEEP_BAD };
                if at.elapsed() < keep {
                    return answer.clone();
                }
            }
            let answer = self.check_now();
            *checked = Some((Instant::now(), answer.clone()));
            return answer;
        }
        self.check_now()
    }

    fn disk_kind(&self) -> DiskKind {
        DiskKind::Raw
    }

    fn start(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        self.start_helper(spec)
    }
}

impl VirtualizationFramework {
    fn check_now(&self) -> Result<(), Unavailable> {
        let helper = self.helper.as_ref().map_err(Clone::clone)?;
        let mut child = Process::new(helper)
            .arg("check")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .spawn()
            .map_err(|e| Unavailable::Missing(format!("labib-vz could not start ({e})")))?;
        let until = Instant::now() + CHECK;
        let status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break s,
                Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(Unavailable::Missing("labib-vz (it did not answer)".into()));
                }
            }
        };
        if status.code().is_none() {
            // Ended by a signal: the system refused to run it as signed.
            return Err(Unavailable::NotEntitled);
        }
        let mut out = String::new();
        if let Some(mut stdout) = child.stdout.take() {
            let mut bytes = Vec::new();
            let _ = io::Read::read_to_end(&mut io::Read::take(&mut stdout, 4096), &mut bytes);
            out = String::from_utf8_lossy(&bytes).into_owned();
        }
        vz_protocol::parse_check(&out)
    }

    fn start_helper(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        let helper = self
            .helper
            .as_ref()
            .map_err(|e| io::Error::other(e.to_string()))?;
        let _ = std::fs::remove_file(vsock_unix::socket_path(&spec.run));
        let log = std::fs::File::create(spec.logs.join("labib-vz.log"))?;
        let mut cmd = Process::new(helper);
        cmd.args(run_args(spec))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(log)
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .process_group(0);
        let mut child = cmd
            .spawn()
            .map_err(|e| io::Error::other(format!("labib-vz could not start: {e}")))?;
        let pid = child.id();
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let shared = Arc::new(Shared::default());
        // The helper's lines; the channel says when they have all been read.
        let (lines_done, lines_done_rx) = channel::<()>();
        if let Some(stdout) = stdout {
            let shared = shared.clone();
            std::thread::Builder::new()
                .name("labib-vz-lines".into())
                .spawn(move || {
                    shared.read_lines(BufReader::new(stdout));
                    let _ = lines_done.send(());
                })?;
        } else {
            let _ = lines_done.send(());
        }
        // Its end: noticed only after its last words were read (an `error`
        // event just before it exits is what the log tail reports).
        {
            let shared = shared.clone();
            std::thread::Builder::new()
                .name("labib-vz-wait".into())
                .spawn(move || {
                    let status = child.wait().ok();
                    let _ = lines_done_rx.recv_timeout(Duration::from_secs(2));
                    shared.ended(status);
                })?;
        }
        Ok(Arc::new(VzVm {
            run: spec.run.clone(),
            logs: spec.logs.clone(),
            pid,
            stdin: Mutex::new(stdin),
            shared,
            next_id: AtomicU32::new(1),
        }))
    }
}

type Reply = Result<String, String>;

/// What the two reader threads and the machine's methods share.
#[derive(Default)]
struct Shared {
    state: Mutex<Facts>,
    changed: Condvar,
    pending: Mutex<HashMap<u32, Sender<Reply>>>,
}

#[derive(Default)]
struct Facts {
    ready: bool,
    /// The helper's last word on the machine's state.
    machine: String,
    /// The helper's last `error`, for the log tail.
    error: Option<String>,
    /// The helper ended.
    exit: Option<Option<ExitStatus>>,
}

impl Shared {
    fn read_lines(&self, lines: impl BufRead) {
        for line in lines.lines() {
            let Ok(line) = line else { break };
            match Message::parse(&line) {
                Ok(Message::Reply { id, result }) => {
                    let tx = self.pending.lock().ok().and_then(|mut p| p.remove(&id));
                    if let Some(tx) = tx {
                        let _ = tx.send(result);
                    }
                }
                Ok(Message::Event(event)) => {
                    if let Ok(mut f) = self.state.lock() {
                        match event {
                            Event::Ready => f.ready = true,
                            Event::State(s) => f.machine = s,
                            Event::Stopped => f.machine = "stopped".into(),
                            Event::Error(e) => {
                                f.machine = "stopped".into();
                                f.error = Some(e);
                            }
                        }
                    }
                    self.changed.notify_all();
                }
                // A line that is not the protocol is the helper's own noise:
                // ignored (it must not stop the machine).
                Err(_) => {}
            }
        }
    }

    fn ended(&self, status: Option<ExitStatus>) {
        if let Ok(mut f) = self.state.lock() {
            f.exit = Some(status);
        }
        // Nobody will answer what still waits.
        if let Ok(mut p) = self.pending.lock() {
            p.clear();
        }
        self.changed.notify_all();
    }
}

/// A running `labib-vz`.
pub struct VzVm {
    run: PathBuf,
    logs: PathBuf,
    pid: u32,
    stdin: Mutex<Option<ChildStdin>>,
    shared: Arc<Shared>,
    next_id: AtomicU32,
}

impl VzVm {
    /// One command and its answer.
    fn call(&self, verb: Verb) -> io::Result<String> {
        if !self.alive() {
            return Err(io::Error::other("the machine's helper has ended"));
        }
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = channel();
        self.shared
            .pending
            .lock()
            .map_err(|_| io::Error::other("a lock broke"))?
            .insert(id, tx);
        let line = Command { id, verb }.to_line();
        let written = (|| {
            let mut stdin = self
                .stdin
                .lock()
                .map_err(|_| io::Error::other("a lock broke"))?;
            let w = stdin
                .as_mut()
                .ok_or_else(|| io::Error::other("the helper's input is closed"))?;
            w.write_all(line.as_bytes())?;
            w.flush()
        })();
        if let Err(e) = written {
            if let Ok(mut p) = self.shared.pending.lock() {
                p.remove(&id);
            }
            return Err(e);
        }
        match rx.recv_timeout(ANSWER) {
            Ok(Ok(text)) => Ok(text),
            Ok(Err(why)) => Err(io::Error::other(format!("{}: {why}", verb.word()))),
            Err(_) => {
                if let Ok(mut p) = self.shared.pending.lock() {
                    p.remove(&id);
                }
                Err(io::Error::other(format!(
                    "the helper did not answer {}",
                    verb.word()
                )))
            }
        }
    }

    fn close_input(&self) {
        if let Ok(mut stdin) = self.stdin.lock() {
            stdin.take();
        }
    }
}

impl Vm for VzVm {
    fn alive(&self) -> bool {
        self.shared
            .state
            .lock()
            .map(|f| f.exit.is_none())
            .unwrap_or(false)
    }

    fn wait_exit(&self, timeout: Duration) -> bool {
        let until = Instant::now() + timeout;
        let Ok(mut f) = self.shared.state.lock() else {
            return false;
        };
        while f.exit.is_none() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            f = match self.shared.changed.wait_timeout(f, left) {
                Ok((f, _)) => f,
                Err(_) => return false,
            };
        }
        true
    }

    fn pause(&self) -> io::Result<()> {
        self.call(Verb::Pause).map(|_| ())
    }

    fn resume(&self) -> io::Result<()> {
        self.call(Verb::Resume).map(|_| ())
    }

    fn paused(&self) -> io::Result<bool> {
        Ok(self.call(Verb::State)? == "paused")
    }

    fn power_button(&self) -> io::Result<()> {
        self.call(Verb::PowerButton).map(|_| ())
    }

    fn kill(&self, grace: Duration) {
        // Stop the machine at once, then let the helper end; after `grace`
        // the helper's whole process group is killed.
        let _ = self.call(Verb::Stop);
        self.close_input();
        if !self.wait_exit(grace) {
            // SAFETY: signalling the helper's own process group.
            unsafe { libc::kill(-(self.pid as i32), libc::SIGKILL) };
            self.wait_exit(Duration::from_secs(5));
        }
    }

    fn link_ready(&self) -> bool {
        let ready = self.shared.state.lock().map(|f| f.ready).unwrap_or(false);
        ready && vsock_unix::socket_path(&self.run).exists()
    }

    fn connect(&self, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>> {
        vsock_unix::connect_boxed(&vsock_unix::socket_path(&self.run), port, timeout)
    }

    fn listen(&self, port: u32) -> io::Result<Box<dyn Listener>> {
        vsock_unix::listen(&self.run, port)
    }

    fn log_tail(&self) -> String {
        if let Some(e) = self
            .shared
            .state
            .lock()
            .ok()
            .and_then(|f| f.error.clone())
        {
            return e;
        }
        let log = std::fs::read_to_string(self.logs.join("labib-vz.log")).unwrap_or_default();
        let tail: Vec<&str> = log.lines().rev().take(3).collect();
        tail.into_iter().rev().collect::<Vec<_>>().join(" ")
    }
}

impl Drop for VzVm {
    fn drop(&mut self) {
        // The helper stops the machine when its input closes.
        self.close_input();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// Tests that write a script and run it take turns: another test's
    /// fork must not hold the script's file open when this one runs it
    /// ("text file busy").
    fn serial() -> std::sync::MutexGuard<'static, ()> {
        static LOCK: Mutex<()> = Mutex::new(());
        LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn spec(dir: &Path) -> MachineSpec {
        let logs = dir.join("logs");
        let run = dir.join("run");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::create_dir_all(&run).unwrap();
        MachineSpec {
            disk: dir.join("disk.raw"),
            seed: dir.join("seed.iso"),
            base: dir.join("disk.raw"),
            run,
            logs,
            cpus: 2,
            memory_mib: 4096,
        }
    }

    /// A stand-in for `labib-vz` in `sh`: it answers `check` and runs the
    /// protocol (no machine, no bridging).
    fn fake_helper(dir: &Path, check: &str) -> PathBuf {
        let path = dir.join("labib-vz");
        let script = format!(
            r#"#!/bin/sh
if [ "$1" = check ]; then echo "{check}"; exit 0; fi
if [ "$1" != run ]; then exit 2; fi
shift
# keep the arguments for the test to read
printf '%s\n' "$@" > "$(dirname "$0")/args.txt"
state=running
echo "* state starting"
echo "* ready"
echo "* state running"
while read id verb; do
  case "$verb" in
    pause) state=paused; echo "$id ok" ;;
    resume) state=running; echo "$id ok" ;;
    state) echo "$id ok $state" ;;
    power-button) echo "$id ok"; echo "* stopped"; exit 0 ;;
    stop|quit) echo "$id ok"; echo "* stopped"; exit 0 ;;
    *) echo "$id err unknown $verb" ;;
  esac
done
echo "* stopped"
"#
        );
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn the_arguments_name_the_disk_the_seed_and_no_network() {
        let tmp = tempfile::tempdir().unwrap();
        let args = run_args(&spec(tmp.path()));
        let line = args.join(" ");
        assert_eq!(args[0], "run");
        let d = tmp.path().display();
        assert!(line.contains(&format!("--disk {d}/disk.raw")), "{line}");
        assert!(line.contains(&format!("--seed {d}/seed.iso")), "{line}");
        assert!(line.contains(&format!("--efi-vars {d}/efi-vars.fd")), "{line}");
        assert!(line.contains(&format!("--run {d}/run")), "{line}");
        assert!(line.contains(&format!("--serial {d}/logs/serial.log")), "{line}");
        assert!(line.contains("--cpus 2 --memory-mib 4096"), "{line}");
        assert!(line.contains(&format!("--host-port {DOOR_PORT}")), "{line}");
        for word in ["net", "nat", "bridge", "network"] {
            assert!(!line.contains(word), "no network flag ({word}): {line}");
        }
    }

    #[test]
    fn this_hypervisor_boots_a_raw_disk() {
        let h = VirtualizationFramework::new(Err(Unavailable::NotThisPlatform));
        assert_eq!(h.disk_kind(), DiskKind::Raw);
        assert_eq!(h.name(), "virtualization-framework");
        assert_eq!(h.available(), Err(Unavailable::NotThisPlatform));
        assert!(h.start(&spec(tempfile::tempdir().unwrap().path())).is_err());
    }

    #[test]
    fn availability_is_what_the_helper_says() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let ok = VirtualizationFramework::new(Ok(fake_helper(tmp.path(), "ok")));
        assert_eq!(ok.available(), Ok(()));
        for (said, want) in [
            ("unavailable macos_too_old needs 13", Unavailable::MacTooOld),
            ("unavailable not_entitled", Unavailable::NotEntitled),
            (
                "unavailable virtualization_unsupported",
                Unavailable::VirtualizationUnsupported,
            ),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let h = VirtualizationFramework::new(Ok(fake_helper(dir.path(), said)));
            assert_eq!(h.available(), Err(want), "{said}");
        }
        // A helper that is not there, or not a program.
        let gone = VirtualizationFramework::new(Ok(tmp.path().join("nope")));
        assert!(matches!(gone.available(), Err(Unavailable::Missing(_))));
    }

    #[test]
    fn a_helper_killed_by_the_system_reads_as_not_signed() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("labib-vz");
        std::fs::write(&path, "#!/bin/sh\nkill -9 $$\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        let h = VirtualizationFramework::new(Ok(path));
        assert_eq!(h.available(), Err(Unavailable::NotEntitled));
    }

    #[test]
    fn the_machine_pauses_resumes_and_stops_through_the_helper() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let spec = spec(tmp.path());
        let h = VirtualizationFramework::new(Ok(fake_helper(tmp.path(), "ok")));
        let vm = h.start(&spec).unwrap();
        assert!(vm.alive());
        // The helper said ready (the socket file is the real helper's job).
        let until = Instant::now() + Duration::from_secs(10);
        while !vm.alive() || !vm.paused().is_ok() {
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!vm.link_ready(), "ready needs the helper's socket too");
        std::fs::write(vsock_unix::socket_path(&spec.run), "").unwrap();
        assert!(vm.link_ready());
        assert!(!vm.paused().unwrap());
        vm.pause().unwrap();
        assert!(vm.paused().unwrap());
        vm.resume().unwrap();
        assert!(!vm.paused().unwrap());
        // The arguments reached the helper.
        let args = std::fs::read_to_string(tmp.path().join("args.txt")).unwrap();
        assert!(args.contains("--disk"), "{args}");
        vm.kill(Duration::from_secs(10));
        assert!(!vm.alive());
        assert!(vm.pause().is_err(), "a stopped machine takes no commands");
    }

    #[test]
    fn the_power_button_ends_the_machine_and_a_dead_helper_is_noticed() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let spec = spec(tmp.path());
        let h = VirtualizationFramework::new(Ok(fake_helper(tmp.path(), "ok")));
        let vm = h.start(&spec).unwrap();
        vm.power_button().unwrap();
        assert!(vm.wait_exit(Duration::from_secs(10)));
        assert!(!vm.alive());
        // Closing the input also ends a helper (the fake's loop ends).
        let vm = h.start(&spec).unwrap();
        drop(vm);
    }

    #[test]
    fn an_error_event_is_what_the_log_tail_says() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let spec = spec(tmp.path());
        let path = tmp.path().join("labib-vz");
        std::fs::write(
            &path,
            "#!/bin/sh\necho '* error the disk could not be opened'\nexit 1\n",
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        let vm = VirtualizationFramework::new(Ok(path)).start(&spec).unwrap();
        assert!(vm.wait_exit(Duration::from_secs(10)));
        assert_eq!(vm.log_tail(), "the disk could not be opened");
    }

    #[test]
    fn connect_and_listen_use_the_run_folders_sockets() {
        let _g = serial();
        let tmp = tempfile::tempdir().unwrap();
        let spec = spec(tmp.path());
        let h = VirtualizationFramework::new(Ok(fake_helper(tmp.path(), "ok")));
        let vm = h.start(&spec).unwrap();
        // No socket yet: refused, not hung.
        assert!(vm.connect(5100, Duration::from_secs(2)).is_err());
        let listener = vm.listen(DOOR_PORT).unwrap();
        assert!(listener.try_accept().unwrap().is_none());
        assert!(vsock_unix::listen_path(&spec.run, DOOR_PORT).exists());
        vm.kill(Duration::from_secs(10));
    }
}
