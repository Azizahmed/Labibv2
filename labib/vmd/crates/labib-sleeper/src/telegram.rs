//! Telegram while Labib rests: each bot that listens on this computer is long-polled with `getUpdates`, never with an
//! `offset` (that would confirm, and so drop, what Labib has not read) and never with `allowed_updates` (Telegram keeps
//! that for the bot). The first update there wakes Labib, whose own polling (grammY, from the first unconfirmed update)
//! then gets the same message. A token Telegram refuses (401, 404) is left alone; a conflict (409: a webhook, or someone
//! else polling) is tried again slowly, so this never fights another poller.

use std::sync::mpsc::Sender;
use std::thread;
use std::time::Duration;

use crate::plan::{Telegram, TelegramBot};
use crate::{log, Event};

/// What one getUpdates answer means.
#[derive(Debug, PartialEq, Eq)]
pub enum Poll {
    /// an update is waiting: wake
    Update,
    /// nothing came within the timeout: poll again
    Empty,
    /// the token is no good here (401, 404): stop polling it
    Refused(String),
    /// try again after this long
    Later(Duration, String),
}

/// Reads one getUpdates answer (`status`, `body`); `conflicts` is how many conflicts came in a row before this one.
pub fn judge(status: u16, body: &str, conflicts: u32) -> Poll {
    let j: serde_json::Value = serde_json::from_str(body).unwrap_or(serde_json::Value::Null);
    let desc = j.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string();
    match status {
        200 => match j.get("result").and_then(|r| r.as_array()) {
            Some(list) if !list.is_empty() => Poll::Update,
            Some(_) => Poll::Empty,
            None => Poll::Later(Duration::from_secs(5), "an answer without updates".into()),
        },
        401 | 404 => Poll::Refused(format!("{status} {desc}")),
        409 => Poll::Later(Duration::from_secs((5u64 << conflicts.min(6)).min(300)), format!("409 {desc}")),
        429 => {
            let after = j.pointer("/parameters/retry_after").and_then(|v| v.as_u64()).unwrap_or(5);
            Poll::Later(Duration::from_secs(after.clamp(1, 300)), "429".into())
        }
        _ => Poll::Later(Duration::from_secs(10), format!("{status} {desc}")),
    }
}

/// getUpdates' address: no `offset`, no `allowed_updates`.
pub fn updates_url(api_base: &str, token: &str, poll_secs: u64) -> String {
    format!("{}/bot{}/getUpdates?timeout={}&limit=1", api_base.trim_end_matches('/'), token, poll_secs)
}

pub fn spawn(t: Telegram, tx: Sender<Event>) {
    for bot in t.bots.clone() {
        let api = t.api_base.clone();
        let tx = tx.clone();
        let poll = t.poll_secs;
        let _ = thread::Builder::new().name(format!("telegram {}", bot.id)).stack_size(256 * 1024).spawn(move || watch(&api, poll, bot, tx));
    }
}

fn agent(poll_secs: u64) -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(poll_secs + 20)))
        .http_status_as_error(false)
        .user_agent("labib-sleeper")
        .build();
    config.into()
}

fn watch(api: &str, poll_secs: u64, bot: TelegramBot, tx: Sender<Event>) {
    let agent = agent(poll_secs);
    let url = updates_url(api, &bot.token, poll_secs);
    let mut conflicts = 0u32;
    let mut failures = 0u32;
    log(&format!("telegram {}: watching", bot.id));
    loop {
        let asked = std::time::Instant::now();
        let answer = agent.get(&url).call().and_then(|mut r| {
            let status = r.status().as_u16();
            r.body_mut().read_to_string().map(|b| (status, b))
        });
        match answer {
            Ok((status, body)) => {
                failures = 0;
                match judge(status, &body, conflicts) {
                    Poll::Update => {
                        let _ = tx.send(Event::Wake(format!("a Telegram message for {}", bot.id)));
                        return;
                    }
                    Poll::Empty => {
                        conflicts = 0;
                        // Telegram holds an empty poll for its timeout; one that comes straight back mustn't spin
                        if asked.elapsed() < Duration::from_secs(1) { thread::sleep(Duration::from_secs(1)); }
                    }
                    Poll::Refused(why) => {
                        log(&format!("telegram {}: Telegram refused the token ({why}); not watching it", bot.id));
                        return;
                    }
                    Poll::Later(wait, why) => {
                        if status == 409 { conflicts += 1 } else { conflicts = 0 }
                        log(&format!("telegram {}: {why}; again in {} s", bot.id, wait.as_secs()));
                        thread::sleep(wait);
                    }
                }
            }
            Err(e) => {
                failures += 1;
                let wait = Duration::from_secs((2u64 << failures.min(5)).min(60));
                if failures <= 3 || failures % 20 == 0 {
                    log(&format!("telegram {}: {}; again in {} s", bot.id, scrub(&e.to_string(), &bot.token), wait.as_secs()));
                }
                thread::sleep(wait);
            }
        }
    }
}

/// An error's text without the token in it (it can carry the URL).
fn scrub(text: &str, token: &str) -> String {
    if token.is_empty() { text.into() } else { text.replace(token, "<token>") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_asks_with_an_offset_or_allowed_updates() {
        let u = updates_url("https://api.telegram.org/", "1:abc", 50);
        assert_eq!(u, "https://api.telegram.org/bot1:abc/getUpdates?timeout=50&limit=1");
        assert!(!u.contains("offset") && !u.contains("allowed_updates"));
    }

    #[test]
    fn judges_answers() {
        assert_eq!(judge(200, r#"{"ok":true,"result":[{"update_id":5}]}"#, 0), Poll::Update);
        assert_eq!(judge(200, r#"{"ok":true,"result":[]}"#, 0), Poll::Empty);
        assert!(matches!(judge(401, r#"{"ok":false,"description":"Unauthorized"}"#, 0), Poll::Refused(_)));
        assert_eq!(judge(409, r#"{"ok":false}"#, 0), Poll::Later(Duration::from_secs(5), "409 ".into()));
        assert!(matches!(judge(409, "{}", 10), Poll::Later(d, _) if d == Duration::from_secs(300)));
        assert!(matches!(judge(429, r#"{"parameters":{"retry_after":7}}"#, 0), Poll::Later(d, _) if d == Duration::from_secs(7)));
        assert!(matches!(judge(502, "bad gateway", 0), Poll::Later(_, _)));
    }

    #[test]
    fn keeps_the_token_out_of_the_log() {
        assert_eq!(scrub("GET https://x/bot1:abc/getUpdates failed", "1:abc"), "GET https://x/bot<token>/getUpdates failed");
    }
}
