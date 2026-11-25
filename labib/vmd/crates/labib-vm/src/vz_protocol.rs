// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The line protocol between `labib-vmd` and `labib-vz`, the Swift helper
//! that drives Apple's Virtualization.framework (docs/PLAN.md, 8.1;
//! `labib/vmd/macos/labib-vz`). Pure text, so it is built and tested on
//! every platform; the Swift side has the mirror image
//! (`Sources/LabibVZCore/Protocol.swift`) and both are tested against the
//! same vectors (`labib/vmd/macos/labib-vz/protocol-vectors.txt`).
//!
//! `labib-vz run ...` reads **commands** on stdin and writes **replies and
//! events** on stdout; stderr is its log. One line each way per message,
//! UTF-8, ending in `\n`, at most [`MAX_LINE`] bytes, single spaces between
//! fields, and free text only as the last field (it never holds a new
//! line).
//!
//! ```text
//! labib-vmd -> labib-vz      <id> <verb>             verb: pause resume state power-button stop quit
//! labib-vz -> labib-vmd      <id> ok [text]          answers command <id>
//!                            <id> err <text>
//!                            * ready                 the machine runs and the vsock sockets are listening
//!                            * state <name>          starting running pausing paused resuming stopping stopped
//!                            * stopped               the machine stopped; the helper exits next
//!                            * error <text>          the machine failed or could not start; the helper exits next
//! ```
//!
//! `<id>` is a decimal number the sender picks. `state` answers `ok <name>`.
//! `power-button` asks the guest to shut itself down, `stop` stops the
//! machine at once, `quit` stops it and ends the helper. Closing stdin does
//! what `quit` does.
//!
//! `labib-vz check` is a separate one-shot: it prints one line and exits,
//! `ok` or `unavailable <kind> [text]` ([`parse_check`]).

use crate::tools::Unavailable;

/// The version of this protocol (`labib-vz version` prints it).
pub const VERSION: u32 = 1;

/// The longest line, newline included.
pub const MAX_LINE: usize = 4096;

/// What the host asks of the machine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verb {
    Pause,
    Resume,
    State,
    PowerButton,
    Stop,
    Quit,
}

impl Verb {
    pub fn word(self) -> &'static str {
        match self {
            Self::Pause => "pause",
            Self::Resume => "resume",
            Self::State => "state",
            Self::PowerButton => "power-button",
            Self::Stop => "stop",
            Self::Quit => "quit",
        }
    }

    fn from_word(word: &str) -> Option<Self> {
        Some(match word {
            "pause" => Self::Pause,
            "resume" => Self::Resume,
            "state" => Self::State,
            "power-button" => Self::PowerButton,
            "stop" => Self::Stop,
            "quit" => Self::Quit,
            _ => return None,
        })
    }
}

/// A line the host sends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Command {
    pub id: u32,
    pub verb: Verb,
}

/// Something the helper says on its own.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    Ready,
    State(String),
    Stopped,
    Error(String),
}

/// A line the helper sends.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Message {
    Reply {
        id: u32,
        result: Result<String, String>,
    },
    Event(Event),
}

/// A line that is not part of the protocol.
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
#[error("not a labib-vz line: {0}")]
pub struct ProtocolError(pub String);

fn err(why: &str) -> ProtocolError {
    ProtocolError(why.to_string())
}

/// Free text made fit for a line: control characters (new lines among
/// them) become spaces, runs of spaces shrink, at most 1000 characters.
pub fn clean_text(text: &str) -> String {
    let mut out = String::new();
    let mut space = true;
    for c in text.chars() {
        let c = if c.is_control() { ' ' } else { c };
        if c == ' ' {
            if space {
                continue;
            }
            space = true;
        } else {
            space = false;
        }
        out.push(c);
        if out.chars().count() >= 1000 {
            break;
        }
    }
    out.trim_end().to_string()
}

fn trim_line(line: &str) -> Result<&str, ProtocolError> {
    if line.len() > MAX_LINE {
        return Err(err("a line too long"));
    }
    let line = line.strip_suffix('\n').unwrap_or(line);
    let line = line.strip_suffix('\r').unwrap_or(line);
    if line.is_empty() {
        return Err(err("an empty line"));
    }
    if line.contains('\n') || line.contains('\r') {
        return Err(err("more than one line"));
    }
    Ok(line)
}

fn parse_id(word: &str) -> Result<u32, ProtocolError> {
    if word.is_empty() || !word.bytes().all(|b| b.is_ascii_digit()) {
        return Err(err("a message needs a number or * first"));
    }
    word.parse().map_err(|_| err("a number too big"))
}

impl Command {
    /// The line, without its new line.
    pub fn encode(&self) -> String {
        format!("{} {}", self.id, self.verb.word())
    }

    /// The line with its new line, ready to write.
    pub fn to_line(&self) -> String {
        format!("{}\n", self.encode())
    }

    pub fn parse(line: &str) -> Result<Self, ProtocolError> {
        let line = trim_line(line)?;
        let (id, verb) = line
            .split_once(' ')
            .ok_or_else(|| err("a command is <id> <verb>"))?;
        let verb = Verb::from_word(verb).ok_or_else(|| err("an unknown verb"))?;
        Ok(Self {
            id: parse_id(id)?,
            verb,
        })
    }
}

impl Message {
    /// The line, without its new line (free text cleaned).
    pub fn encode(&self) -> String {
        match self {
            Self::Reply { id, result: Ok(t) } => {
                let t = clean_text(t);
                if t.is_empty() {
                    format!("{id} ok")
                } else {
                    format!("{id} ok {t}")
                }
            }
            Self::Reply {
                id,
                result: Err(t),
            } => {
                let t = clean_text(t);
                format!("{id} err {}", if t.is_empty() { "failed" } else { &t })
            }
            Self::Event(Event::Ready) => "* ready".into(),
            Self::Event(Event::State(s)) => {
                let s = clean_text(s).replace(' ', "-");
                format!("* state {}", if s.is_empty() { "unknown" } else { &s })
            }
            Self::Event(Event::Stopped) => "* stopped".into(),
            Self::Event(Event::Error(t)) => {
                let t = clean_text(t);
                format!("* error {}", if t.is_empty() { "unknown" } else { &t })
            }
        }
    }

    pub fn to_line(&self) -> String {
        format!("{}\n", self.encode())
    }

    pub fn parse(line: &str) -> Result<Self, ProtocolError> {
        let line = trim_line(line)?;
        let (first, rest) = match line.split_once(' ') {
            Some((a, b)) => (a, Some(b)),
            None => (line, None),
        };
        if first == "*" {
            let rest = rest.ok_or_else(|| err("an event needs a word"))?;
            let (word, text) = match rest.split_once(' ') {
                Some((w, t)) => (w, Some(t)),
                None => (rest, None),
            };
            return Ok(Self::Event(match (word, text) {
                ("ready", None) => Event::Ready,
                ("stopped", None) => Event::Stopped,
                ("state", Some(s)) if !s.is_empty() && !s.contains(' ') => {
                    Event::State(s.to_string())
                }
                ("error", Some(t)) if !t.is_empty() => Event::Error(t.to_string()),
                _ => return Err(err("an unknown event")),
            }));
        }
        let id = parse_id(first)?;
        let rest = rest.ok_or_else(|| err("a reply is <id> ok|err"))?;
        let (word, text) = match rest.split_once(' ') {
            Some((w, t)) => (w, Some(t)),
            None => (rest, None),
        };
        match (word, text) {
            ("ok", t) => Ok(Self::Reply {
                id,
                result: Ok(t.unwrap_or("").to_string()),
            }),
            ("err", Some(t)) if !t.is_empty() => Ok(Self::Reply {
                id,
                result: Err(t.to_string()),
            }),
            _ => Err(err("a reply is <id> ok [text] or <id> err <text>")),
        }
    }
}

/// What `labib-vz check` printed. `ok`, or `unavailable <kind> [text]` with
/// a kind [`Unavailable::kind`] knows (`macos_too_old`,
/// `virtualization_unsupported`, `not_entitled`); another kind still means
/// "unavailable".
pub fn parse_check(output: &str) -> Result<(), Unavailable> {
    let line = output.lines().next().unwrap_or("").trim();
    if line == "ok" {
        return Ok(());
    }
    let mut words = line.split_whitespace();
    if words.next() == Some("unavailable") {
        return Err(match words.next() {
            Some("macos_too_old") => Unavailable::MacTooOld,
            Some("not_entitled") => Unavailable::NotEntitled,
            _ => Unavailable::VirtualizationUnsupported,
        });
    }
    Err(Unavailable::Missing(
        "a working Labib helper for macOS (labib-vz said something unexpected)".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const VECTORS: &str = include_str!("../../../macos/labib-vz/protocol-vectors.txt");

    #[test]
    fn the_shared_vectors_hold_on_this_side() {
        let mut seen = std::collections::BTreeMap::<&str, usize>::new();
        for (n, line) in VECTORS.lines().enumerate() {
            let line = line.trim_end();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let (kind, wire) = line.split_once(' ').unwrap_or((line, ""));
            *seen.entry(kind).or_default() += 1;
            let at = format!("vectors line {}: {line}", n + 1);
            match kind {
                "command" => {
                    let c = Command::parse(wire).unwrap_or_else(|e| panic!("{at}: {e}"));
                    assert_eq!(c.encode(), wire, "{at}");
                    assert_eq!(c.to_line(), format!("{wire}\n"), "{at}");
                }
                "message" => {
                    let m = Message::parse(wire).unwrap_or_else(|e| panic!("{at}: {e}"));
                    assert_eq!(m.encode(), wire, "{at}");
                }
                "bad-command" => assert!(Command::parse(wire).is_err(), "{at}"),
                "bad-message" => assert!(Message::parse(wire).is_err(), "{at}"),
                "check" => {
                    // check <wire> => <kind or ok>
                    let (wire, want) = wire.rsplit_once(" => ").expect(&at);
                    let got = match parse_check(wire) {
                        Ok(()) => "ok".to_string(),
                        Err(u) => u.kind().to_string(),
                    };
                    assert_eq!(got, want, "{at}");
                }
                other => panic!("{at}: unknown vector kind {other}"),
            }
        }
        for kind in ["command", "message", "bad-command", "bad-message", "check"] {
            assert!(seen.get(kind).copied().unwrap_or(0) >= 3, "{kind}: {seen:?}");
        }
    }

    #[test]
    fn every_verb_round_trips() {
        for verb in [
            Verb::Pause,
            Verb::Resume,
            Verb::State,
            Verb::PowerButton,
            Verb::Stop,
            Verb::Quit,
        ] {
            let c = Command { id: 41, verb };
            assert_eq!(Command::parse(&c.to_line()).unwrap(), c);
        }
        let big = Command {
            id: u32::MAX,
            verb: Verb::Stop,
        };
        assert_eq!(Command::parse(&big.encode()).unwrap(), big);
        assert!(Command::parse("4294967296 stop").is_err());
    }

    #[test]
    fn free_text_never_breaks_a_line() {
        let m = Message::Reply {
            id: 2,
            result: Err("it failed\nbadly\t  at\u{0}the end \r\n".into()),
        };
        assert_eq!(m.encode(), "2 err it failed badly at the end");
        assert_eq!(Message::parse(&m.encode()).unwrap(), Message::Reply {
            id: 2,
            result: Err("it failed badly at the end".into())
        });
        // Empty text still makes a line that parses.
        for m in [
            Message::Reply { id: 1, result: Err(String::new()) },
            Message::Event(Event::Error(String::new())),
            Message::Event(Event::State(String::new())),
            Message::Event(Event::State("two words".into())),
        ] {
            assert!(Message::parse(&m.encode()).is_ok(), "{}", m.encode());
        }
        let long = Message::Event(Event::Error("é".repeat(5000)));
        assert!(long.encode().len() <= MAX_LINE);
        assert!(Message::parse(&long.to_line()).is_ok());
        assert!(Message::parse(&"x".repeat(MAX_LINE + 1)).is_err());
    }

    #[test]
    fn a_reply_is_told_from_an_event_and_a_command() {
        assert_eq!(
            Message::parse("7 ok paused\r\n").unwrap(),
            Message::Reply {
                id: 7,
                result: Ok("paused".into())
            }
        );
        assert_eq!(
            Message::parse("* state pausing").unwrap(),
            Message::Event(Event::State("pausing".into()))
        );
        assert!(Message::parse("7 pause").is_err());
        assert!(Command::parse("7 ok").is_err());
        assert!(Command::parse("* pause").is_err());
    }

    #[test]
    fn what_check_printed_is_read_strictly() {
        assert_eq!(parse_check("ok\n"), Ok(()));
        assert_eq!(parse_check("unavailable macos_too_old needs 13"), Err(Unavailable::MacTooOld));
        assert_eq!(parse_check("unavailable not_entitled"), Err(Unavailable::NotEntitled));
        assert_eq!(
            parse_check("unavailable something_new"),
            Err(Unavailable::VirtualizationUnsupported)
        );
        // Anything else (a crash message, nothing) is not "ok".
        for out in ["", "okay", "Segmentation fault", "ok but"] {
            assert!(matches!(parse_check(out), Err(Unavailable::Missing(_))), "{out}");
        }
    }
}
