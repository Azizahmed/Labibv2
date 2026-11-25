// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The protocol between Labib (the host) and its helper inside the agents'
//! computer, over vsock (`docs/contracts/computer.md` §3).
//!
//! **Frames.** Every message is a frame: a 4-byte big-endian length of what
//! follows, one byte of kind ([`KIND_JSON`], [`KIND_DATA`], [`KIND_END`]),
//! then the payload. A JSON frame holds one JSON value of at most
//! [`MAX_JSON`] bytes; a data frame at most [`MAX_DATA`] bytes; an end
//! frame nothing. A reader refuses anything longer, a kind it does not know,
//! or JSON that is not one of the expected messages: the connection is then
//! dropped.
//!
//! **Connections.** One per purpose. The host connects to the helper on
//! [`HELPER_PORT`] and sends [`Open`]; the helper answers with [`Reply`]:
//!
//! - [`Purpose::Control`]: then requests ([`Request`]) and answers
//!   ([`Response`]), one at a time, as JSON frames.
//! - [`Purpose::Screen`]: after [`Reply::Ready`], the bytes of that
//!   screen's VNC (RFB) stream both ways, unframed.
//! - [`Purpose::ReadFile`]: [`Reply::FileHead`], then data frames, then an
//!   end frame.
//! - [`Purpose::WriteFile`]: [`Reply::Ready`], the host's data frames and
//!   an end frame, then [`Reply::Written`].
//!
//! The helper connects to the host on [`DOOR_PORT`] for each connection a
//! program in the machine makes through the door: [`DoorOpen`], then the
//! host's [`Reply::Ready`] (it decided and connected) or
//! [`Reply::Refused`], then the connection's bytes both ways, unframed.
//!
//! Everything the host reads here comes from a machine the agent controls:
//! it is data, checked for size and shape, never an instruction.

use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};

/// The protocol's version. A peer of another version is refused.
pub const VERSION: u16 = 1;
/// The vsock port the helper listens on.
pub const HELPER_PORT: u32 = 5100;
/// The vsock port the host listens on for the door (Cloud Hypervisor maps
/// it to the Unix socket `<vsock socket>_5200`).
pub const DOOR_PORT: u32 = 5200;
/// The largest JSON frame.
pub const MAX_JSON: usize = 1024 * 1024;
/// The largest data frame.
pub const MAX_DATA: usize = 64 * 1024;
/// The first display number of agents' screens; VNC port `5900 + n`.
pub const FIRST_DISPLAY: u16 = 10;
/// The most screens at once.
pub const MAX_SCREENS: u16 = 32;
/// The user agents work as in the machine, its home and the shared folder.
pub const USER: &str = "labib";
pub const HOME: &str = "/home/labib";
pub const WORKSPACE: &str = "/workspace";
/// Where the helper's door listens inside the machine (HTTP proxy).
pub const PROXY_ADDR: &str = "127.0.0.1:3128";

pub const KIND_JSON: u8 = 1;
pub const KIND_DATA: u8 = 2;
pub const KIND_END: u8 = 3;

/// The first message of every connection to the helper.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Open {
    pub v: u16,
    pub purpose: Purpose,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "purpose", rename_all = "snake_case")]
pub enum Purpose {
    Control,
    /// The VNC stream of display `display` (started with
    /// [`Request::ScreenStart`]).
    Screen {
        display: u16,
    },
    /// A file under `/workspace`, at most `max` bytes of it.
    ReadFile {
        path: String,
        max: u64,
    },
    /// A file under `/workspace`, created or replaced, of `size` bytes.
    WriteFile {
        path: String,
        size: u64,
    },
}

/// The first message of a door connection from the helper.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct DoorOpen {
    pub v: u16,
    pub host: String,
    pub port: u16,
}

/// The answer to [`Open`] or [`DoorOpen`], and the end of a file write.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "reply", rename_all = "snake_case")]
pub enum Reply {
    Ready,
    Refused {
        message: String,
    },
    /// A file to read: its whole size (what follows may be less: `max`).
    FileHead {
        size: u64,
    },
    Written {
        size: u64,
    },
}

/// A request on a control connection.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "snake_case")]
pub enum Request {
    /// Who is there.
    Hello,
    /// Start display `display` (a virtual screen with a desktop session)
    /// of `width` × `height`, or say it is already running.
    ScreenStart {
        display: u16,
        width: u16,
        height: u16,
    },
    ScreenStop {
        display: u16,
    },
    /// Run `command` with bash as the machine's user, in `/workspace`,
    /// with `DISPLAY` set to `display` when given; stopped after
    /// `timeout_s`; each output kept to `max_output` bytes.
    Run {
        command: String,
        timeout_s: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        display: Option<u16>,
        max_output: u32,
    },
    /// The entries of a folder under `/workspace`.
    List {
        path: String,
    },
    /// Install these packages (Debian names) with apt, through the door.
    Install {
        packages: Vec<String>,
    },
    /// Shut the machine down.
    PowerOff,
}

/// The answer to a [`Request`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "answer", rename_all = "snake_case")]
pub enum Response {
    Ok,
    Hello {
        helper: String,
        v: u16,
    },
    Ran {
        stdout: String,
        stderr: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exit_code: Option<i32>,
        timed_out: bool,
        /// Some output was left out (over `max_output`).
        cut: bool,
    },
    Listing {
        entries: Vec<Entry>,
        cut: bool,
    },
    Error {
        message: String,
    },
}

/// One entry of a folder in the machine.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    pub size: u64,
    /// Seconds since 1970, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<i64>,
    /// A symbolic link (not followed).
    #[serde(default)]
    pub link: bool,
}

/// The most entries a listing carries.
pub const MAX_ENTRIES: usize = 5000;

/// One frame read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Frame {
    Json(Vec<u8>),
    Data(Vec<u8>),
    End,
}

fn bad(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

/// Writes one frame.
pub fn write_frame(w: &mut impl Write, kind: u8, payload: &[u8]) -> io::Result<()> {
    let limit = if kind == KIND_JSON {
        MAX_JSON
    } else {
        MAX_DATA
    };
    if payload.len() > limit {
        return Err(bad("frame too long"));
    }
    let len = u32::try_from(payload.len() + 1).map_err(|_| bad("frame too long"))?;
    let mut head = [0u8; 5];
    head[..4].copy_from_slice(&len.to_be_bytes());
    head[4] = kind;
    w.write_all(&head)?;
    w.write_all(payload)?;
    w.flush()
}

/// Writes one JSON frame.
pub fn write_json(w: &mut impl Write, value: &impl Serialize) -> io::Result<()> {
    let bytes = serde_json::to_vec(value).map_err(|e| bad(e.to_string()))?;
    write_frame(w, KIND_JSON, &bytes)
}

/// Reads one frame, refusing anything over the limits.
pub fn read_frame(r: &mut impl Read) -> io::Result<Frame> {
    let mut head = [0u8; 5];
    r.read_exact(&mut head)?;
    let len = u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize;
    if len == 0 {
        return Err(bad("empty frame"));
    }
    let size = len - 1;
    let limit = match head[4] {
        KIND_JSON => MAX_JSON,
        KIND_DATA => MAX_DATA,
        KIND_END => 0,
        other => return Err(bad(format!("unknown frame kind {other}"))),
    };
    if size > limit {
        return Err(bad("frame too long"));
    }
    let mut payload = vec![0u8; size];
    r.read_exact(&mut payload)?;
    Ok(match head[4] {
        KIND_JSON => Frame::Json(payload),
        KIND_DATA => Frame::Data(payload),
        _ => Frame::End,
    })
}

/// Reads one JSON frame as `T`; any other frame, or other JSON, is an
/// error.
pub fn read_json<T: for<'de> Deserialize<'de>>(r: &mut impl Read) -> io::Result<T> {
    match read_frame(r)? {
        Frame::Json(bytes) => serde_json::from_slice(&bytes).map_err(|e| bad(e.to_string())),
        _ => Err(bad("a message was expected")),
    }
}

/// Copies `r` to `w` as data frames, then an end frame; at most `max`
/// bytes. Returns how many were sent.
pub fn send_data(r: &mut impl Read, w: &mut impl Write, max: u64) -> io::Result<u64> {
    let mut sent = 0u64;
    let mut buf = vec![0u8; MAX_DATA];
    while sent < max {
        let want = (max - sent).min(MAX_DATA as u64) as usize;
        let n = r.read(&mut buf[..want])?;
        if n == 0 {
            break;
        }
        write_frame(w, KIND_DATA, &buf[..n])?;
        sent += n as u64;
    }
    write_frame(w, KIND_END, &[])?;
    Ok(sent)
}

/// Reads data frames up to the end frame into `w`; more than `max` bytes
/// is an error (what was written stays: the caller removes it).
pub fn receive_data(r: &mut impl Read, w: &mut impl Write, max: u64) -> io::Result<u64> {
    let mut got = 0u64;
    loop {
        match read_frame(r)? {
            Frame::Data(bytes) => {
                got += bytes.len() as u64;
                if got > max {
                    return Err(bad("more data than announced"));
                }
                w.write_all(&bytes)?;
            }
            Frame::End => return Ok(got),
            Frame::Json(_) => return Err(bad("data was expected")),
        }
    }
}

/// Whether `name` is a Debian package name (`[a-z0-9][a-z0-9+.-]+`).
pub fn package_name_ok(name: &str) -> bool {
    name.len() >= 2
        && name.len() <= 100
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "+.-".contains(c))
}

/// Whether a path the host sends names something under `/workspace` by
/// its words: absolute, no `..`, no empty or `.` parts, no NUL. (The helper
/// also resolves links before it touches anything.)
pub fn workspace_path_ok(path: &str) -> bool {
    let Some(rest) = path.strip_prefix(WORKSPACE) else {
        return false;
    };
    if path.len() > 4096 || path.contains('\0') {
        return false;
    }
    if rest.is_empty() || rest == "/" {
        return true;
    }
    let Some(rest) = rest.strip_prefix('/') else {
        return false;
    };
    rest.trim_end_matches('/')
        .split('/')
        .all(|part| !part.is_empty() && part != "." && part != "..")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_round_trip_and_bad_ones_are_refused() {
        let mut buf = Vec::new();
        write_json(&mut buf, &Request::Hello).unwrap();
        write_frame(&mut buf, KIND_DATA, b"abc").unwrap();
        write_frame(&mut buf, KIND_END, &[]).unwrap();
        let mut r = &buf[..];
        assert_eq!(read_json::<Request>(&mut r).unwrap(), Request::Hello);
        assert_eq!(read_frame(&mut r).unwrap(), Frame::Data(b"abc".to_vec()));
        assert_eq!(read_frame(&mut r).unwrap(), Frame::End);
        // Too long, unknown kind, empty, cut short, not the message.
        let mut long = ((MAX_JSON + 2) as u32).to_be_bytes().to_vec();
        long.push(KIND_JSON);
        assert!(read_frame(&mut &long[..]).is_err());
        assert!(read_frame(&mut &[0, 0, 0, 2, 9, 0][..]).is_err());
        assert!(read_frame(&mut &[0, 0, 0, 0, 1][..]).is_err());
        assert!(read_frame(&mut &[0, 0, 0, 9, 1, b'{'][..]).is_err());
        let mut other = Vec::new();
        write_json(&mut other, &serde_json::json!({"do": "fly"})).unwrap();
        assert!(read_json::<Request>(&mut &other[..]).is_err());
        let mut data_end = Vec::new();
        write_frame(&mut data_end, KIND_END, b"").unwrap();
        assert!(read_json::<Reply>(&mut &data_end[..]).is_err());
        assert!(write_frame(&mut Vec::new(), KIND_DATA, &vec![0; MAX_DATA + 1]).is_err());
    }

    #[test]
    fn data_is_capped_both_ways() {
        let source = vec![7u8; MAX_DATA * 2 + 5];
        let mut wire = Vec::new();
        assert_eq!(
            send_data(&mut &source[..], &mut wire, 100_000).unwrap(),
            100_000
        );
        let mut out = Vec::new();
        assert_eq!(
            receive_data(&mut &wire[..], &mut out, 100_000).unwrap(),
            100_000
        );
        assert_eq!(out.len(), 100_000);
        assert!(receive_data(&mut &wire[..], &mut Vec::new(), 99_999).is_err());
    }

    #[test]
    fn messages_have_their_wire_names() {
        let open = Open {
            v: VERSION,
            purpose: Purpose::Screen { display: 10 },
        };
        assert_eq!(
            serde_json::to_value(&open).unwrap(),
            serde_json::json!({"v": 1, "purpose": {"purpose": "screen", "display": 10}})
        );
        let run = Request::Run {
            command: "ls".into(),
            timeout_s: 5,
            display: None,
            max_output: 10,
        };
        let text = serde_json::to_string(&run).unwrap();
        assert_eq!(serde_json::from_str::<Request>(&text).unwrap(), run);
        assert_eq!(
            serde_json::to_value(Reply::Refused {
                message: "no".into()
            })
            .unwrap()["reply"],
            "refused"
        );
    }

    #[test]
    fn names_and_paths_are_checked_by_their_words() {
        assert!(package_name_ok("xfce4"));
        assert!(package_name_ok("libc6-dev"));
        assert!(package_name_ok("g++"));
        for bad in ["", "a", "-rf", "Xfce", "a b", "a;b", "a/b", "$(x)"] {
            assert!(!package_name_ok(bad), "{bad}");
        }
        for ok in [
            "/workspace",
            "/workspace/",
            "/workspace/a",
            "/workspace/a b/c.txt",
        ] {
            assert!(workspace_path_ok(ok), "{ok}");
        }
        for bad in [
            "workspace",
            "/workspaces",
            "/workspace/../etc",
            "/workspace/a/../../etc",
            "/workspace//a",
            "/workspace/./a",
            "/etc/passwd",
            "/workspace/a\0b",
        ] {
            assert!(!workspace_path_ok(bad), "{bad}");
        }
    }
}
