//! The control socket: how Labib, started again by the person, finds the sleeper and has it step aside. One line in,
//! one line out:
//!
//!   exit    -> `ok <pid>`, then the sleeper lets go of everything and ends (without starting Labib)
//!   wake    -> `ok <pid>`, then the sleeper starts Labib and ends, as on any other wake
//!   status  -> one line of JSON: pid, what it watches, its memory (VmRSS, kB)

use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixListener;
use std::path::Path;
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use crate::{log, rss_kb, Event};

pub fn bind(path: &Path) -> std::io::Result<UnixListener> {
    // a socket file left by a sleeper that was killed: nobody listens on it (Labib checked before starting this one)
    let _ = std::fs::remove_file(path);
    let l = UnixListener::bind(path)?;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    Ok(l)
}

pub fn spawn(listener: UnixListener, status: Arc<String>, tx: Sender<Event>) {
    let _ = thread::Builder::new().name("control".into()).stack_size(128 * 1024).spawn(move || {
        for conn in listener.incoming() {
            let Ok(mut stream) = conn else { continue };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let mut line = String::new();
            if BufReader::new(&stream).read_line(&mut line).is_err() { continue }
            let pid = std::process::id();
            match line.trim() {
                "exit" => {
                    let _ = writeln!(stream, "ok {pid}");
                    let _ = tx.send(Event::Exit("Labib was started again".into()));
                }
                "wake" => {
                    let _ = writeln!(stream, "ok {pid}");
                    let _ = tx.send(Event::Wake("asked on the control socket".into()));
                }
                "status" => {
                    let mut j: serde_json::Value = serde_json::from_str(&status).unwrap_or_default();
                    j["pid"] = pid.into();
                    j["rssKb"] = rss_kb().into();
                    let _ = writeln!(stream, "{j}");
                }
                other => {
                    log(&format!("control: unknown request {other:?}"));
                    let _ = writeln!(stream, "error unknown request");
                }
            }
        }
    });
}
