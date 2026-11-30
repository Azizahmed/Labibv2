//! labib-sleeper: what stays of Labib while it rests (labib/packages/hibernate). After two hours with nothing going on,
//! Labib writes a wake plan, starts this program and quits; this holds the few doors that must stay open, at a few MB,
//! and starts Labib again (`<command> --hidden`) the moment one of them is used, then ends:
//!
//!   - a routine is due (the plan's `wakeAt`: the next run minus a minute; or the relay pass running out)
//!   - a device connects to Labib's port (`gateway`)
//!   - a Telegram message arrives (`telegram`: getUpdates without taking the update)
//!   - a phone joins through Labib Connect (`relay`: the room claimed with the computer's key)
//!   - the tray icon is clicked (`tray`)
//!
//! Labib started by the person finds it by its lock file (`<stateDir>/sleeper.json`) and control socket, and asks it to
//! exit before it takes its port. Killed or crashed, it leaves the lock file and socket behind, which the next Labib
//! sees are dead and removes. No root, no files of its own beyond those two and the wake note (`woke.json`).

pub mod control;
pub mod gateway;
pub mod plan;
pub mod relay;
pub mod telegram;
pub mod tray;

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub use plan::Plan;

/// What the threads tell the main loop.
#[derive(Debug)]
pub enum Event {
    /// start Labib and end (why)
    Wake(String),
    /// end without starting Labib (why)
    Exit(String),
}

/// How the rest ended.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Labib was started (pid), for this reason
    Woke(String, Option<u32>),
    /// ended without starting it
    Exited(String),
}

static LOG: OnceLock<Option<PathBuf>> = OnceLock::new();

/// One line in the log file (Labib's logs folder), else on stderr.
pub fn log(msg: &str) {
    let line = format!("{} labib-sleeper[{}]: {msg}\n", now_ms(), std::process::id());
    match LOG.get().and_then(|p| p.as_ref()) {
        Some(path) => {
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) { let _ = f.write_all(line.as_bytes()); }
        }
        None => eprint!("{line}"),
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// This process's resident memory (VmRSS, kB); 0 where it can't be read.
pub fn rss_kb() -> u64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| s.lines().find(|l| l.starts_with("VmRSS:")).and_then(|l| l.split_whitespace().nth(1)?.parse().ok()))
        .unwrap_or(0)
}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    let tmp = path.with_extension("tmp");
    let mut f = std::fs::OpenOptions::new().create(true).write(true).truncate(true).mode(0o600).open(&tmp)?;
    f.write_all(text.as_bytes())?;
    drop(f);
    std::fs::rename(&tmp, path)
}

/// SIGTERM, SIGINT and SIGHUP are taken by one thread (sigwait); TERM and INT end the rest, HUP is ignored.
fn watch_signals(tx: mpsc::Sender<Event>) {
    unsafe {
        let mut set: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut set);
        for s in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] { libc::sigaddset(&mut set, s); }
        libc::pthread_sigmask(libc::SIG_BLOCK, &set, std::ptr::null_mut());
        let set = Box::new(set);
        let _ = std::thread::Builder::new().name("signals".into()).stack_size(64 * 1024).spawn(move || loop {
            let mut sig = 0;
            if libc::sigwait(&*set, &mut sig) != 0 { continue }
            if sig == libc::SIGHUP { continue }
            let _ = tx.send(Event::Exit(format!("signal {sig}")));
        });
    }
}

/// Starts Labib in a session of its own, with the signals this process blocked unblocked again.
pub fn launch(l: &plan::Launch) -> std::io::Result<u32> {
    use std::os::unix::process::CommandExt;
    let mut cmd = Command::new(&l.command);
    cmd.args(&l.args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    if let Some(cwd) = l.cwd.as_ref().filter(|c| c.is_dir()) { cmd.current_dir(cwd); }
    unsafe {
        cmd.pre_exec(|| {
            libc::setsid();
            let mut none: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&mut none);
            libc::pthread_sigmask(libc::SIG_SETMASK, &none, std::ptr::null_mut());
            Ok(())
        });
    }
    Ok(cmd.spawn()?.id())
}

/// The rest: everything the plan asks for is watched until the first wake (or exit). The lock file, the socket and
/// the plan are gone when this returns.
pub fn run(plan: Plan, plan_path: Option<&Path>) -> Outcome {
    let _ = LOG.set(plan.log_file.clone());
    // the plan holds the Telegram tokens and the relay key: read, it goes
    if let Some(p) = plan_path { let _ = std::fs::remove_file(p); }
    let _ = std::fs::create_dir_all(&plan.state_dir);
    let (tx, rx) = mpsc::channel::<Event>();
    watch_signals(tx.clone());

    let listener = match control::bind(&plan.control_socket) {
        Ok(l) => l,
        Err(e) => {
            log(&format!("can't open the control socket {}: {e}; not resting", plan.control_socket.display()));
            return wake(&plan, "the sleeper could not start".into());
        }
    };
    let watching = serde_json::json!({
        "state": "resting",
        "since": now_ms(),
        "wakeAt": plan.wake_at,
        "port": plan.gateway.as_ref().map(|g| g.port),
        "telegram": plan.telegram.as_ref().map(|t| t.bots.len()).unwrap_or(0),
        "relay": plan.relay.is_some(),
        "tray": plan.tray.is_some(),
    });
    control::spawn(listener, Arc::new(watching.to_string()), tx.clone());
    let lock = serde_json::json!({
        "pid": std::process::id(),
        "socket": plan.control_socket,
        "port": plan.gateway.as_ref().map(|g| g.port),
        "startedAt": now_ms(),
    });
    if let Err(e) = write_private(&plan.lock_file(), &lock.to_string()) { log(&format!("can't write the lock file: {e}")); }

    if let Some(g) = plan.gateway.clone() { gateway::spawn(g, tx.clone()); }
    if let Some(t) = plan.telegram.clone().filter(|t| !t.bots.is_empty()) { telegram::spawn(t, tx.clone()); }
    if let Some(r) = plan.relay.clone() { relay::spawn(r, tx.clone()); }
    let _tray = plan.tray.clone().and_then(|t| tray::spawn(t, tx.clone()));
    log(&format!("resting ({watching}); {} kB", rss_kb()));

    let outcome = loop {
        // the wall clock decides the timer (a laptop asleep stops the monotonic one), looked at at least every 30 s
        let wait = match plan.wake_at {
            Some(at) => Duration::from_millis(at.saturating_sub(now_ms()).min(30_000)),
            None => Duration::from_secs(30),
        };
        match rx.recv_timeout(wait) {
            Ok(Event::Wake(why)) => break wake(&plan, why),
            Ok(Event::Exit(why)) => { log(&format!("ending: {why}")); break Outcome::Exited(why) }
            Err(RecvTimeoutError::Timeout) => {
                if plan.wake_at.is_some_and(|at| now_ms() >= at) {
                    break wake(&plan, plan.wake_at_reason.clone().unwrap_or_else(|| "it was time".into()));
                }
            }
            Err(RecvTimeoutError::Disconnected) => break Outcome::Exited("no one left to wake it".into()),
        }
    };
    let _ = std::fs::remove_file(plan.lock_file());
    let _ = std::fs::remove_file(&plan.control_socket);
    if let Some(icon) = plan.tray.as_ref().and_then(|t| t.icon.as_ref()) { let _ = std::fs::remove_file(&icon.path); }
    outcome
}

/// Leaves the wake note for Labib (its "Labib was resting" notice), then starts it.
fn wake(plan: &Plan, why: String) -> Outcome {
    log(&format!("waking Labib: {why}"));
    let note = serde_json::json!({ "reason": why, "at": now_ms() });
    let _ = write_private(&plan.woke_file(), &note.to_string());
    match launch(&plan.launch) {
        Ok(pid) => { log(&format!("started {} (pid {pid})", plan.launch.command)); Outcome::Woke(why, Some(pid)) }
        Err(e) => { log(&format!("couldn't start {}: {e}", plan.launch.command)); Outcome::Woke(why, None) }
    }
}
