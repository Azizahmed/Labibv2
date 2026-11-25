// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! JSON-RPC 2.0 over stdio, newline-delimited, as the plugin contract
//! frames it (`docs/contracts/plugins.md` §6 of the Rust Labib): UTF-8, one
//! JSON object per line, at most 1 MiB a line, stdout only for JSON-RPC.

use serde_json::{Value, json};
use std::io::{self, BufRead, Write};
use std::sync::{Arc, Mutex};

/// The longest line either side may send.
pub const MAX_LINE_BYTES: usize = 1_048_576;

/// The standard error codes (plugin contract §6.2).
pub mod codes {
    pub const PARSE_ERROR: i64 = -32700;
    pub const INVALID_REQUEST: i64 = -32600;
    pub const METHOD_NOT_FOUND: i64 = -32601;
    pub const INVALID_PARAMS: i64 = -32602;
    pub const INTERNAL_ERROR: i64 = -32603;
    /// A dependency is not installed: the computer is not set up, or a
    /// program it needs is missing.
    pub const NEEDS_INSTALL: i64 = -32001;
    /// Refused by state or by who has the controls (`person_drives`,
    /// `agent_drives`, `turned_off`).
    pub const REFUSED: i64 = -32002;
    /// The resource is unavailable (no KVM, the machine stopped, the link
    /// failed, the screen is not open).
    pub const UNAVAILABLE: i64 = -32003;
}

/// A JSON-RPC error to send back. `kind` is a stable word for programs
/// (`data.kind`); the message is for people.
#[derive(Clone, Debug, PartialEq)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    pub kind: Option<&'static str>,
    pub data: Option<Value>,
}

impl RpcError {
    pub fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            kind: None,
            data: None,
        }
    }

    pub fn kind(mut self, kind: &'static str) -> Self {
        self.kind = Some(kind);
        self
    }

    pub fn data(mut self, data: Value) -> Self {
        self.data = Some(data);
        self
    }

    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(codes::INVALID_PARAMS, message)
    }

    pub fn to_value(&self, id: &Value) -> Value {
        let mut error = json!({ "code": self.code, "message": self.message });
        let mut data = match &self.data {
            Some(Value::Object(m)) => m.clone(),
            Some(other) => {
                let mut m = serde_json::Map::new();
                m.insert("detail".into(), other.clone());
                m
            }
            None => serde_json::Map::new(),
        };
        if let Some(kind) = self.kind {
            data.insert("kind".into(), json!(kind));
        }
        if !data.is_empty() {
            error["data"] = Value::Object(data);
        }
        json!({ "jsonrpc": "2.0", "id": id, "error": error })
    }
}

/// The one writer of stdout, shared by every thread: a line at a time.
#[derive(Clone)]
pub struct Out {
    inner: Arc<Mutex<Box<dyn Write + Send>>>,
}

impl Out {
    pub fn new(w: Box<dyn Write + Send>) -> Self {
        Self {
            inner: Arc::new(Mutex::new(w)),
        }
    }

    /// Writes one JSON value as one line.
    pub fn send(&self, value: &Value) -> io::Result<()> {
        let mut line = serde_json::to_vec(value).map_err(io::Error::other)?;
        line.push(b'\n');
        let mut w = self
            .inner
            .lock()
            .map_err(|_| io::Error::other("the output is poisoned"))?;
        w.write_all(&line)?;
        w.flush()
    }

    /// A notification (no id, no answer).
    pub fn notify(&self, method: &str, params: Value) -> io::Result<()> {
        self.send(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
    }

    pub fn result(&self, id: &Value, result: Value) -> io::Result<()> {
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "result": result }))
    }

    pub fn error(&self, id: &Value, error: &RpcError) -> io::Result<()> {
        self.send(&error.to_value(id))
    }
}

pub enum Line {
    Eof,
    /// A line over [`MAX_LINE_BYTES`] (its rest was skipped).
    TooLong,
    Line,
}

/// Reads one line into `buf` (without the newline), refusing one over
/// `max` bytes.
pub fn read_bounded_line<R: BufRead>(r: &mut R, buf: &mut Vec<u8>, max: usize) -> io::Result<Line> {
    buf.clear();
    let mut too_long = false;
    loop {
        let (done, used) = {
            let available = match r.fill_buf() {
                Ok(a) => a,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(e),
            };
            if available.is_empty() {
                return Ok(if too_long {
                    Line::TooLong
                } else if buf.is_empty() {
                    Line::Eof
                } else {
                    Line::Line
                });
            }
            match available.iter().position(|b| *b == b'\n') {
                Some(i) => {
                    if !too_long {
                        buf.extend_from_slice(&available[..i]);
                    }
                    (true, i + 1)
                }
                None => {
                    if !too_long {
                        buf.extend_from_slice(available);
                    }
                    (false, available.len())
                }
            }
        };
        r.consume(used);
        if buf.len() > max {
            too_long = true;
            buf.clear();
        }
        if done {
            return Ok(if too_long { Line::TooLong } else { Line::Line });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn lines_are_read_and_long_ones_skipped() {
        let mut data = b"one\ntwo\n".to_vec();
        data.extend(std::iter::repeat_n(b'x', 50));
        data.extend_from_slice(b"\nlast");
        let mut r = Cursor::new(data);
        let mut buf = Vec::new();
        assert!(matches!(read_bounded_line(&mut r, &mut buf, 10).unwrap(), Line::Line));
        assert_eq!(buf, b"one");
        assert!(matches!(read_bounded_line(&mut r, &mut buf, 10).unwrap(), Line::Line));
        assert_eq!(buf, b"two");
        assert!(matches!(read_bounded_line(&mut r, &mut buf, 10).unwrap(), Line::TooLong));
        assert!(matches!(read_bounded_line(&mut r, &mut buf, 10).unwrap(), Line::Line));
        assert_eq!(buf, b"last");
        assert!(matches!(read_bounded_line(&mut r, &mut buf, 10).unwrap(), Line::Eof));
    }

    #[test]
    fn errors_carry_a_kind() {
        let e = RpcError::new(codes::REFUSED, "no").kind("person_drives");
        let v = e.to_value(&json!(7));
        assert_eq!(v["error"]["code"], -32002);
        assert_eq!(v["error"]["data"]["kind"], "person_drives");
        assert_eq!(v["id"], 7);
    }
}
