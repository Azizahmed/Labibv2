// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The egress's line to Labib's core (`/run/labib/egress.sock`, served by
//! `apps/headless/src/netHold.ts`): one JSON object per line.
//!
//! ```text
//! egress → core  {"op":"hold","id":…,"gid":"labib-n07","kind":"send","action":{…},"rule":"smtp","level":1,"host":…}
//! core → egress  {"op":"go","id":…} | {"op":"refuse","id":…,"outcome":"undone"|"stopped"|"unattributed"|"invalid"}
//! egress → core  {"op":"result","id":…,"ok":true}   {"op":"gone","id":…}   {"op":"fallback","gid":…,"host":…}
//! ```
//!
//! While the core is away (not started yet, restarting, stopped), every hold
//! is refused at once: nothing outward goes unseen. The link tries again
//! every second. When it drops, every hold still waiting is refused.

use crate::log;
use labib_netrules::rules::{Action, Refusal};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixStream;
use tokio::sync::{mpsc, oneshot};

/// The core's answer to a hold.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    Go,
    Refuse(Refusal),
}

#[derive(Serialize)]
pub struct HoldMsg<'a> {
    pub op: &'static str,
    pub id: &'a str,
    pub gid: &'a str,
    pub kind: &'a str,
    pub action: &'a Action,
    pub rule: &'a str,
    pub level: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<&'a str>,
}

struct Inner {
    tx: Option<mpsc::UnboundedSender<String>>,
    pending: HashMap<String, oneshot::Sender<Answer>>,
}

pub struct Core {
    inner: Mutex<Inner>,
    up: AtomicBool,
    next: AtomicU64,
    stamp: u64,
}

/// The longest line the core may send.
const MAX_LINE: usize = 8192;

impl Core {
    pub fn new() -> Arc<Core> {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
            & 0x00ff_ffff;
        Arc::new(Core {
            inner: Mutex::new(Inner {
                tx: None,
                pending: HashMap::new(),
            }),
            up: AtomicBool::new(false),
            next: AtomicU64::new(1),
            stamp,
        })
    }

    pub fn up(&self) -> bool {
        self.up.load(Ordering::SeqCst)
    }

    /// A new hold id (letters and digits, as the core reads them).
    pub fn new_id(&self) -> String {
        format!(
            "e{:x}x{:x}",
            self.stamp,
            self.next.fetch_add(1, Ordering::SeqCst)
        )
    }

    /// Asks the core; Err when it isn't there to ask.
    pub fn hold(&self, msg: &HoldMsg) -> Result<oneshot::Receiver<Answer>, ()> {
        let line = serde_json::to_string(msg).map_err(|_| ())?;
        let mut inner = self.inner.lock().map_err(|_| ())?;
        let Some(tx) = inner.tx.clone() else {
            return Err(());
        };
        let (done, rx) = oneshot::channel();
        inner.pending.insert(msg.id.to_string(), done);
        if tx.send(line + "\n").is_err() {
            inner.pending.remove(msg.id);
            return Err(());
        }
        Ok(rx)
    }

    /// No answer is wanted any more (the program hung up, or waited too long).
    pub fn forget(&self, id: &str) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.pending.remove(id);
        }
    }

    /// A line the core may get or miss (`gone`, `result`, `fallback`).
    pub fn tell(&self, value: serde_json::Value) {
        if let Ok(inner) = self.inner.lock() {
            if let Some(tx) = &inner.tx {
                let _ = tx.send(value.to_string() + "\n");
            }
        }
    }

    fn answer(&self, line: &str) {
        let Ok(m) = serde_json::from_str::<serde_json::Value>(line) else {
            log::line("core: sent a line that is not JSON");
            return;
        };
        let Some(id) = m.get("id").and_then(|v| v.as_str()) else {
            return;
        };
        let answer = match m.get("op").and_then(|v| v.as_str()) {
            Some("go") => Answer::Go,
            Some("refuse") => Answer::Refuse(
                m.get("outcome")
                    .and_then(|v| v.as_str())
                    .and_then(Refusal::parse)
                    .unwrap_or(Refusal::Unanswered),
            ),
            _ => return,
        };
        let waiting = self
            .inner
            .lock()
            .ok()
            .and_then(|mut i| i.pending.remove(id));
        if let Some(w) = waiting {
            let _ = w.send(answer);
        }
    }

    fn connected(&self, tx: mpsc::UnboundedSender<String>) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.tx = Some(tx);
        }
        self.up.store(true, Ordering::SeqCst);
    }

    /// The core went away: every hold still waiting is refused.
    fn lost(&self) {
        self.up.store(false, Ordering::SeqCst);
        let waiting: Vec<_> = match self.inner.lock() {
            Ok(mut inner) => {
                inner.tx = None;
                inner.pending.drain().map(|(_, w)| w).collect()
            }
            Err(_) => Vec::new(),
        };
        for w in waiting {
            let _ = w.send(Answer::Refuse(Refusal::Unanswered));
        }
    }

    /// Keeps the link up for as long as the egress runs.
    pub async fn run(self: Arc<Self>, path: PathBuf) {
        let mut said_away = false;
        loop {
            match UnixStream::connect(&path).await {
                Ok(s) => {
                    log::line("core: connected; outward requests wait for the person's countdown");
                    said_away = false;
                    self.clone().serve(s).await;
                    log::line("core: gone; outward requests are refused until it is back");
                }
                Err(_) if !said_away => {
                    log::line("core: not reachable yet; outward requests are refused until it is");
                    said_away = true;
                }
                Err(_) => {}
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }

    async fn serve(self: Arc<Self>, s: UnixStream) {
        let (mut r, mut w) = s.into_split();
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        self.connected(tx);
        let writer = tokio::spawn(async move {
            while let Some(line) = rx.recv().await {
                if w.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
            }
        });
        let mut buf: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let n = match r.read(&mut chunk).await {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            buf.extend_from_slice(&chunk[..n]);
            while let Some(nl) = buf.iter().position(|&c| c == b'\n') {
                let line: Vec<u8> = buf.drain(..=nl).collect();
                if let Ok(text) = std::str::from_utf8(&line[..line.len() - 1]) {
                    if !text.trim().is_empty() {
                        self.answer(text);
                    }
                }
            }
            if buf.len() > MAX_LINE {
                log::line("core: sent a line too long to read; reconnecting");
                break;
            }
        }
        writer.abort();
        self.lost();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncBufReadExt, BufReader};
    use tokio::net::UnixListener;

    fn action() -> Action {
        Action {
            app: "SMTP".into(),
            verb: "send".into(),
            object: Some("email".into()),
            to: None,
        }
    }

    #[tokio::test]
    async fn holds_are_answered_and_refused_while_the_core_is_away() {
        let dir = std::env::temp_dir().join(format!("labib-egress-core-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("egress.sock");
        let _ = std::fs::remove_file(&path);
        let core = Core::new();
        let a = action();
        let msg = |id: &'static str| HoldMsg {
            op: "hold",
            id,
            gid: "labib-n01",
            kind: "send",
            action: &a,
            rule: "smtp",
            level: 1,
            host: None,
        };
        // not started: refused at once
        assert!(core.hold(&msg("h0")).is_err());
        let listener = UnixListener::bind(&path).unwrap();
        tokio::spawn(core.clone().run(path.clone()));
        let (s, _) = listener.accept().await.unwrap();
        let (r, mut w) = s.into_split();
        let mut lines = BufReader::new(r).lines();
        while !core.up() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        let go = core.hold(&msg("h1")).unwrap();
        let undo = core.hold(&msg("h2")).unwrap();
        let first: serde_json::Value =
            serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
        assert_eq!(first["op"], "hold");
        assert_eq!(first["action"]["object"], "email");
        assert!(first.get("host").is_none());
        w.write_all(b"{\"op\":\"go\",\"id\":\"h1\"}\n{\"op\":\"refuse\",\"id\":\"h2\",\"outcome\":\"undone\"}\n").await.unwrap();
        assert_eq!(go.await.unwrap(), Answer::Go);
        assert_eq!(undo.await.unwrap(), Answer::Refuse(Refusal::Undone));
        // the core goes away with a hold still waiting: refused
        let waiting = core.hold(&msg("h3")).unwrap();
        drop(w);
        drop(lines);
        assert_eq!(waiting.await.unwrap(), Answer::Refuse(Refusal::Unanswered));
        assert!(!core.up());
        assert!(core.hold(&msg("h4")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
