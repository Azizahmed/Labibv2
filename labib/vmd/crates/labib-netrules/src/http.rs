// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! An HTTP/1.x request head, read strictly and bounded: the request line and
//! the headers the egress needs (`Host`, how the body is framed, an
//! upgrade). Used for plain HTTP, for the explicit proxy's `CONNECT` and
//! absolute-form requests, and (phase 3) for requests inside Labib's TLS.
//!
//! A head that is ambiguous about where its body ends (`Content-Length` and
//! `Transfer-Encoding` both, two different lengths, a folded header) is
//! [`Parse::Bad`]: the egress refuses it rather than guess, since a guess is
//! how a second request hides inside the first.

use crate::Parse;

/// The largest head read; a longer one is refused (431).
pub const MAX_HEAD: usize = 16 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    None,
    Length(u64),
    Chunked,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Head {
    pub method: String,
    /// as sent: `/path?q`, `http://host/path`, `host:443` (CONNECT) or `*`
    pub target: String,
    /// 0 for HTTP/1.0, 1 for HTTP/1.1
    pub minor: u8,
    pub headers: Vec<(String, String)>,
    /// bytes of the head, the blank line included
    pub len: usize,
    pub body: Body,
}

impl Head {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    /// The `Host` header, or the absolute-form target's host.
    pub fn host(&self) -> Option<&str> {
        if let Some(rest) = self.target.strip_prefix("http://") {
            let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
            return Some(&rest[..end]);
        }
        self.header("host")
    }

    /// The path and query, origin-form (`/` for an absolute-form target
    /// with none).
    pub fn path(&self) -> &str {
        if let Some(rest) = self.target.strip_prefix("http://") {
            return match rest.find(['/', '?']) {
                Some(i) if rest.as_bytes()[i] == b'/' => &rest[i..],
                _ => "/",
            };
        }
        &self.target
    }

    pub fn is_connect(&self) -> bool {
        self.method == "CONNECT"
    }

    /// An `Upgrade` (a WebSocket): after it, the connection is not HTTP.
    pub fn upgrade(&self) -> bool {
        self.header("upgrade").is_some()
    }

    /// The head to send upstream: origin-form, the proxy's own headers left
    /// out, and, when `close`, `Connection: close` so the connection carries
    /// this one request and no other.
    pub fn forward(&self, close: bool) -> Vec<u8> {
        let mut s = format!("{} {} HTTP/1.{}\r\n", self.method, self.path(), self.minor);
        let absolute_host = self
            .target
            .starts_with("http://")
            .then(|| self.host())
            .flatten();
        let mut has_host = false;
        for (k, v) in &self.headers {
            let lk = k.to_ascii_lowercase();
            if lk.starts_with("proxy-") || (close && (lk == "connection" || lk == "keep-alive")) {
                continue;
            }
            if lk == "host" {
                has_host = true;
            }
            s.push_str(&format!("{k}: {v}\r\n"));
        }
        if !has_host {
            if let Some(h) = absolute_host {
                s.push_str(&format!("Host: {h}\r\n"));
            }
        }
        if close {
            s.push_str("Connection: close\r\n");
        }
        s.push_str("\r\n");
        s.into_bytes()
    }
}

fn tchar(c: u8) -> bool {
    c.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&c)
}

/// Whether the first bytes can start an HTTP request line (an upper-case
/// method of at most 12 letters, then a space).
pub fn looks_like_http(b: &[u8]) -> bool {
    for (i, &c) in b.iter().enumerate() {
        if c == b' ' {
            return i >= 1;
        }
        if !c.is_ascii_uppercase() || i >= 12 {
            return false;
        }
    }
    true
}

fn find_end(b: &[u8]) -> Option<usize> {
    // the blank line, with CRLF or (as lenient servers accept) a bare LF
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'\n' {
            if b.get(i + 1) == Some(&b'\n') {
                return Some(i + 2);
            }
            if b.get(i + 1) == Some(&b'\r') && b.get(i + 2) == Some(&b'\n') {
                return Some(i + 3);
            }
        }
        i += 1;
    }
    None
}

/// The request head at the start of `b`.
pub fn request_head(b: &[u8]) -> Parse<Head> {
    if !looks_like_http(&b[..b.len().min(13)]) {
        return Parse::Not;
    }
    let Some(len) = find_end(&b[..b.len().min(MAX_HEAD)]) else {
        return if b.len() >= MAX_HEAD {
            Parse::Bad("a request head too large")
        } else {
            Parse::NeedMore
        };
    };
    let Ok(text) = std::str::from_utf8(&b[..len]) else {
        return Parse::Bad("a request head that is not text");
    };
    let mut lines = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l));
    let Some(first) = lines.next() else {
        return Parse::Bad("no request line");
    };
    let mut parts = first.split(' ');
    let (Some(method), Some(target), Some(version), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Parse::Bad("a request line that is not three parts");
    };
    if method.is_empty() || !method.bytes().all(tchar) {
        return Parse::Bad("a method that is not a token");
    }
    let minor = match version {
        "HTTP/1.1" => 1,
        "HTTP/1.0" => 0,
        _ => return Parse::Bad("not HTTP/1.0 or 1.1"),
    };
    if target.is_empty() || !target.bytes().all(|c| c.is_ascii_graphic()) {
        return Parse::Bad("a target that is not plain");
    }
    let mut headers: Vec<(String, String)> = Vec::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if line.starts_with([' ', '\t']) {
            return Parse::Bad("a folded header");
        }
        let Some((k, v)) = line.split_once(':') else {
            return Parse::Bad("a header without a colon");
        };
        if k.is_empty() || !k.bytes().all(tchar) {
            return Parse::Bad("a header name that is not a token");
        }
        let v = v.trim_matches([' ', '\t']);
        if v.bytes().any(|c| c < 0x20 && c != b'\t' || c == 0x7f) {
            return Parse::Bad("a header value with a control character");
        }
        headers.push((k.to_string(), v.to_string()));
    }
    let count = |n: &str| {
        headers
            .iter()
            .filter(|(k, _)| k.eq_ignore_ascii_case(n))
            .count()
    };
    if count("host") > 1 {
        return Parse::Bad("two Host headers");
    }
    let lengths: Vec<&str> = headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("content-length"))
        .flat_map(|(_, v)| v.split(','))
        .map(str::trim)
        .collect();
    let te: Vec<String> = headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("transfer-encoding"))
        .flat_map(|(_, v)| v.split(','))
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let body = if !te.is_empty() {
        if !lengths.is_empty() {
            return Parse::Bad("both a length and a transfer encoding");
        }
        if te.last().map(String::as_str) != Some("chunked") || minor == 0 {
            return Parse::Bad("a transfer encoding that does not end in chunked");
        }
        Body::Chunked
    } else if let Some(first) = lengths.first() {
        if lengths.iter().any(|l| l != first)
            || !first.bytes().all(|c| c.is_ascii_digit())
            || first.is_empty()
            || first.len() > 15
        {
            return Parse::Bad("a length that is not one number");
        }
        match first.parse::<u64>() {
            Ok(0) => Body::None,
            Ok(n) => Body::Length(n),
            Err(_) => return Parse::Bad("a length that is not one number"),
        }
    } else {
        Body::None
    };
    if method == "CONNECT" && crate::host::host_port(target).is_none() {
        return Parse::Bad("a CONNECT target that is not one host and port");
    }
    Parse::Done(Head {
        method: method.to_string(),
        target: target.to_string(),
        minor,
        headers,
        len,
        body,
    })
}

/// Reads a chunked body as it passes, to tell where it ends: feed it the
/// bytes in order; it says how many of them belong to the body.
#[derive(Debug, Default)]
pub struct Chunked {
    state: ChunkState,
    left: u64,
    line: usize,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum ChunkState {
    #[default]
    Size,
    SizeExt,
    SizeLf,
    Data,
    DataCr,
    DataLf,
    Trailer,
    TrailerLine,
    EndLf,
    Done,
}

impl Chunked {
    /// How many of `b` are still the body; `Err` when it isn't chunked
    /// framing. Once `done()`, the rest of `b` is not the body's.
    pub fn feed(&mut self, b: &[u8]) -> Result<usize, &'static str> {
        use ChunkState::*;
        let mut i = 0;
        while i < b.len() && self.state != Done {
            let c = b[i];
            match self.state {
                Size => match c {
                    b'0'..=b'9' | b'a'..=b'f' | b'A'..=b'F' => {
                        self.line += 1;
                        if self.line > 15 {
                            return Err("a chunk size too long");
                        }
                        self.left = self.left * 16 + (c as char).to_digit(16).unwrap() as u64;
                    }
                    b';' | b' ' | b'\t' if self.line > 0 => self.state = SizeExt,
                    b'\r' if self.line > 0 => self.state = SizeLf,
                    b'\n' if self.line > 0 => self.size_done(),
                    _ => return Err("not a chunk size"),
                },
                SizeExt => match c {
                    b'\r' => self.state = SizeLf,
                    b'\n' => self.size_done(),
                    _ => {
                        self.line += 1;
                        if self.line > 4096 {
                            return Err("a chunk extension too long");
                        }
                    }
                },
                SizeLf => {
                    if c != b'\n' {
                        return Err("a chunk size without its line end");
                    }
                    self.size_done();
                }
                Data => {
                    let n = (self.left.min((b.len() - i) as u64)) as usize;
                    self.left -= n as u64;
                    i += n;
                    if self.left == 0 {
                        self.state = DataCr;
                    }
                    continue;
                }
                DataCr => match c {
                    b'\r' => self.state = DataLf,
                    b'\n' => self.next_chunk(),
                    _ => return Err("a chunk without its line end"),
                },
                DataLf => {
                    if c != b'\n' {
                        return Err("a chunk without its line end");
                    }
                    self.next_chunk();
                }
                Trailer => match c {
                    b'\r' => self.state = EndLf,
                    b'\n' => self.state = Done,
                    _ => {
                        self.line = 1;
                        self.state = TrailerLine;
                    }
                },
                TrailerLine => {
                    if c == b'\n' {
                        self.state = Trailer;
                    } else {
                        self.line += 1;
                        if self.line > MAX_HEAD {
                            return Err("a trailer too long");
                        }
                    }
                }
                EndLf => {
                    if c != b'\n' {
                        return Err("a body without its last line end");
                    }
                    self.state = Done;
                }
                Done => unreachable!(),
            }
            i += 1;
        }
        Ok(i)
    }

    fn size_done(&mut self) {
        self.line = 0;
        self.state = if self.left == 0 {
            ChunkState::Trailer
        } else {
            ChunkState::Data
        };
    }

    fn next_chunk(&mut self) {
        self.left = 0;
        self.line = 0;
        self.state = ChunkState::Size;
    }

    pub fn done(&self) -> bool {
        self.state == ChunkState::Done
    }
}

/// The status of an HTTP response from its first line (`HTTP/1.1 201 ...`).
pub fn response_status(b: &[u8]) -> Option<u16> {
    let rest = b.strip_prefix(b"HTTP/1.")?;
    let code = rest.get(2..5)?;
    if rest.get(1) != Some(&b' ') || !code.iter().all(u8::is_ascii_digit) {
        return None;
    }
    std::str::from_utf8(code).ok()?.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn done(b: &[u8]) -> Head {
        match request_head(b) {
            Parse::Done(h) => h,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_plain_request() {
        let raw = b"POST /repos/o/r/issues?x=1 HTTP/1.1\r\nHost: api.github.com\r\nContent-Length: 12\r\nAuthorization: token x\r\n\r\n{\"title\":1}";
        let h = done(raw);
        assert_eq!(
            (h.method.as_str(), h.target.as_str(), h.minor),
            ("POST", "/repos/o/r/issues?x=1", 1)
        );
        assert_eq!(h.host(), Some("api.github.com"));
        assert_eq!(h.body, Body::Length(12));
        assert_eq!(&raw[h.len..], b"{\"title\":1}");
        for cut in 0..h.len {
            assert!(
                matches!(request_head(&raw[..cut]), Parse::NeedMore),
                "cut {cut}"
            );
        }
    }

    #[test]
    fn proxy_forms() {
        let h = done(b"CONNECT hooks.slack.com:443 HTTP/1.1\r\nHost: hooks.slack.com:443\r\n\r\n");
        assert!(h.is_connect());
        let h = done(b"GET http://api.github.com/repos/o/r HTTP/1.1\r\nProxy-Connection: keep-alive\r\nAccept: */*\r\n\r\n");
        assert_eq!((h.host(), h.path()), (Some("api.github.com"), "/repos/o/r"));
        let f = String::from_utf8(h.forward(true)).unwrap();
        assert_eq!(
            f,
            "GET /repos/o/r HTTP/1.1\r\nAccept: */*\r\nHost: api.github.com\r\nConnection: close\r\n\r\n"
        );
        assert_eq!(done(b"GET http://a.test HTTP/1.1\r\n\r\n").path(), "/");
        assert!(matches!(
            request_head(b"CONNECT nope HTTP/1.1\r\n\r\n"),
            Parse::Bad(_)
        ));
    }

    #[test]
    fn ambiguous_framing_is_refused() {
        for bad in [
            &b"POST / HTTP/1.1\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n"[..],
            b"POST / HTTP/1.1\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\n",
            b"POST / HTTP/1.1\r\nContent-Length: -1\r\n\r\n",
            b"POST / HTTP/1.1\r\nTransfer-Encoding: chunked, gzip\r\n\r\n",
            b"POST / HTTP/1.1\r\nHost: a\r\nHost: b\r\n\r\n",
            b"POST / HTTP/1.1\r\nX: a\r\n b\r\n\r\n",
            b"POST / HTTP/2.0\r\n\r\n",
            b"POST  / HTTP/1.1\r\n\r\n",
        ] {
            assert!(
                matches!(request_head(bad), Parse::Bad(_)),
                "{}",
                String::from_utf8_lossy(bad)
            );
        }
        assert_eq!(
            done(b"POST / HTTP/1.1\r\nContent-Length: 5, 5\r\n\r\n").body,
            Body::Length(5)
        );
        assert_eq!(
            done(b"POST / HTTP/1.1\nTransfer-Encoding: chunked\n\n").body,
            Body::Chunked
        );
    }

    #[test]
    fn what_is_not_http() {
        assert_eq!(request_head(b"\x16\x03\x01"), Parse::Not);
        assert_eq!(request_head(b"SSH-2.0-x"), Parse::Not);
        assert_eq!(request_head(b"get / HTTP/1.1\r\n\r\n"), Parse::Not);
        assert_eq!(request_head(b"GE"), Parse::NeedMore);
        let mut long = b"GET /".to_vec();
        long.resize(MAX_HEAD + 10, b'a');
        assert!(matches!(request_head(&long), Parse::Bad(_)));
    }

    #[test]
    fn chunked_bodies_end_where_they_end() {
        let body = b"5\r\nhello\r\n6;x=y\r\n world\r\n0\r\nX-T: 1\r\n\r\nGET /next";
        for split in 0..body.len() {
            let mut c = Chunked::default();
            let (a, b) = body.split_at(split);
            let n = c.feed(a).unwrap();
            let m = if c.done() { 0 } else { c.feed(b).unwrap() };
            assert_eq!(n + m, body.len() - b"GET /next".len(), "split {split}");
            assert!(c.done());
        }
        assert!(Chunked::default().feed(b"zz\r\n").is_err());
        assert!(Chunked::default().feed(b"2\r\nabX").is_err());
    }

    #[test]
    fn response_statuses() {
        assert_eq!(response_status(b"HTTP/1.1 201 Created\r\n"), Some(201));
        assert_eq!(response_status(b"HTTP/1.0 403 x"), Some(403));
        assert_eq!(response_status(b"SSH-2.0"), None);
    }
}
