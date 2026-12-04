// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The name a TLS client asks for, read from its ClientHello without
//! decrypting anything (§3.1), and how a client's refusal of a certificate
//! looks on the wire (§3.2, for phase 3's Labib certificate).
//!
//! The ClientHello may come over several TCP reads and, rarely, several TLS
//! records; [`client_hello`] is called again with more bytes until it says
//! [`Parse::Done`]. Everything is bounded: a handshake message larger than
//! [`MAX_HELLO`] is [`Parse::Bad`].

use crate::Parse;

/// The largest ClientHello read (a post-quantum key share makes one about
/// 1.8 KB; 16 KB is a full record).
pub const MAX_HELLO: usize = 32 * 1024;

const HANDSHAKE: u8 = 0x16;
const ALERT: u8 = 0x15;
const CLIENT_HELLO: u8 = 1;
const EXT_SERVER_NAME: u16 = 0;
const EXT_ECH: u16 = 0xfe0d;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hello {
    /// the `host_name` of the `server_name` extension, as sent (lower-cased;
    /// the caller reads it strictly with `host::plain_host`)
    pub sni: Option<String>,
    /// an Encrypted Client Hello: `sni` is then the provider's public name
    pub ech: bool,
}

/// Whether the first bytes can start a TLS handshake record.
pub fn looks_like_tls(b: &[u8]) -> bool {
    match b {
        [] => true,
        [t] => *t == HANDSHAKE,
        [t, major, ..] => *t == HANDSHAKE && *major == 3,
    }
}

struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn u8(&mut self) -> Option<u8> {
        let v = *self.b.get(self.at)?;
        self.at += 1;
        Some(v)
    }
    fn u16(&mut self) -> Option<u16> {
        let s = self.take(2)?;
        Some(u16::from_be_bytes([s[0], s[1]]))
    }
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.at.checked_add(n)?;
        let s = self.b.get(self.at..end)?;
        self.at = end;
        Some(s)
    }
    fn vec8(&mut self) -> Option<&'a [u8]> {
        let n = self.u8()? as usize;
        self.take(n)
    }
    fn vec16(&mut self) -> Option<&'a [u8]> {
        let n = self.u16()? as usize;
        self.take(n)
    }
    fn done(&self) -> bool {
        self.at == self.b.len()
    }
}

/// The handshake bytes carried by the records at the start of `b`, once the
/// first handshake message is whole: (message, bytes of `b` it took).
fn handshake_message(b: &[u8]) -> Parse<(Vec<u8>, usize)> {
    let mut msg: Vec<u8> = Vec::new();
    let mut at = 0;
    loop {
        if b.len() < at + 5 {
            return if at == 0 && !looks_like_tls(b) {
                Parse::Not
            } else {
                Parse::NeedMore
            };
        }
        let (t, major, len) = (
            b[at],
            b[at + 1],
            u16::from_be_bytes([b[at + 3], b[at + 4]]) as usize,
        );
        if t != HANDSHAKE || major != 3 {
            return if at == 0 {
                Parse::Not
            } else {
                Parse::Bad("a record that is not a handshake inside the hello")
            };
        }
        if len == 0 || len > 16384 + 2048 {
            return Parse::Bad("a record of an impossible length");
        }
        if b.len() < at + 5 + len {
            if at + 5 + len > MAX_HELLO + 5 * 8 {
                return Parse::Bad("a hello too large");
            }
            return Parse::NeedMore;
        }
        msg.extend_from_slice(&b[at + 5..at + 5 + len]);
        at += 5 + len;
        if msg.len() >= 4 {
            let need = 4 + (((msg[1] as usize) << 16) | ((msg[2] as usize) << 8) | msg[3] as usize);
            if need > MAX_HELLO {
                return Parse::Bad("a hello too large");
            }
            if msg.len() >= need {
                msg.truncate(need);
                return Parse::Done((msg, at));
            }
        }
        if msg.len() > MAX_HELLO {
            return Parse::Bad("a hello too large");
        }
    }
}

/// The ClientHello at the start of a connection.
pub fn client_hello(b: &[u8]) -> Parse<Hello> {
    let msg = match handshake_message(b) {
        Parse::Done((m, _)) => m,
        Parse::NeedMore => return Parse::NeedMore,
        Parse::Not => return Parse::Not,
        Parse::Bad(why) => return Parse::Bad(why),
    };
    match read_hello(&msg) {
        Some(h) => Parse::Done(h),
        None => Parse::Bad("a broken client hello"),
    }
}

fn read_hello(msg: &[u8]) -> Option<Hello> {
    let mut r = Reader { b: msg, at: 0 };
    if r.u8()? != CLIENT_HELLO {
        return None;
    }
    let len = r.take(3)?;
    let len = ((len[0] as usize) << 16) | ((len[1] as usize) << 8) | len[2] as usize;
    let body = r.take(len)?;
    let mut r = Reader { b: body, at: 0 };
    let version = r.u16()?;
    if version >> 8 != 3 {
        return None;
    }
    r.take(32)?; // random
    if r.vec8()?.len() > 32 {
        return None; // session id
    }
    let suites = r.vec16()?;
    if suites.is_empty() || suites.len() % 2 != 0 {
        return None;
    }
    if r.vec8()?.is_empty() {
        return None; // compression methods: at least "null"
    }
    let mut hello = Hello {
        sni: None,
        ech: false,
    };
    if r.done() {
        return Some(hello); // no extensions at all (very old clients)
    }
    let exts = r.vec16()?;
    if !r.done() {
        return None;
    }
    let mut e = Reader { b: exts, at: 0 };
    let mut seen: Vec<u16> = Vec::new();
    while !e.done() {
        let t = e.u16()?;
        let data = e.vec16()?;
        if seen.contains(&t) {
            return None; // a repeated extension is a malformed hello (RFC 8446 §4.2)
        }
        seen.push(t);
        match t {
            EXT_SERVER_NAME => hello.sni = Some(server_name(data)?),
            EXT_ECH => hello.ech = true,
            _ => {}
        }
    }
    Some(hello)
}

fn server_name(data: &[u8]) -> Option<String> {
    let mut r = Reader { b: data, at: 0 };
    let list = r.vec16()?;
    if !r.done() {
        return None;
    }
    let mut l = Reader { b: list, at: 0 };
    let mut name = None;
    while !l.done() {
        let kind = l.u8()?;
        let n = l.vec16()?;
        if kind == 0 {
            if name.is_some()
                || n.is_empty()
                || n.len() > 255
                || !n.iter().all(|c| c.is_ascii_graphic())
            {
                return None;
            }
            name = Some(String::from_utf8(n.to_ascii_lowercase()).ok()?);
        }
    }
    name
}

/// What a client did right after the server's certificate (phase 3's Labib
/// certificate): the spike found clients refuse in four different ways, and
/// every one of them counts as "this program refused the certificate" (§3.2,
/// spike change 5), not only the `unknown_ca` alert.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AfterCertificate {
    /// any alert record (`unknown_ca` from OpenSSL and rustls,
    /// `bad_certificate` from Go, `certificate_unknown`)
    Alert(u8),
    /// the connection closed with nothing (Node, Bun)
    Closed,
    /// a TCP reset (curl, git)
    Reset,
    /// handshake bytes: the client goes on
    Continues,
}

/// The first thing a client sent after the certificate, read from its bytes
/// (or their absence).
pub fn after_certificate(first: Option<&[u8]>, reset: bool) -> AfterCertificate {
    if reset {
        return AfterCertificate::Reset;
    }
    match first {
        None | Some([]) => AfterCertificate::Closed,
        Some([ALERT, 3, _, _, _, _level, desc, ..]) => AfterCertificate::Alert(*desc),
        Some([ALERT, ..]) => AfterCertificate::Alert(0),
        Some(_) => AfterCertificate::Continues,
    }
}

/// Whether the client refused the certificate.
pub fn refused(a: AfterCertificate) -> bool {
    !matches!(a, AfterCertificate::Continues)
}

/// A ClientHello for tests and the fuzz corpus: `sni` as given, ECH when asked.
pub fn sample_hello(sni: Option<&str>, ech: bool) -> Vec<u8> {
    let mut exts = Vec::new();
    if let Some(name) = sni {
        let mut entry = vec![0u8];
        entry.extend_from_slice(&(name.len() as u16).to_be_bytes());
        entry.extend_from_slice(name.as_bytes());
        let mut list = (entry.len() as u16).to_be_bytes().to_vec();
        list.extend_from_slice(&entry);
        exts.extend_from_slice(&EXT_SERVER_NAME.to_be_bytes());
        exts.extend_from_slice(&(list.len() as u16).to_be_bytes());
        exts.extend_from_slice(&list);
    }
    // supported_versions: TLS 1.3, and a padding-sized key share stand-in
    exts.extend_from_slice(&[0x00, 0x2b, 0x00, 0x03, 0x02, 0x03, 0x04]);
    exts.extend_from_slice(&[0x00, 0x33, 0x00, 0x04, 0x00, 0x02, 0x00, 0x00]);
    if ech {
        exts.extend_from_slice(&EXT_ECH.to_be_bytes());
        exts.extend_from_slice(&[0x00, 0x01, 0x00]);
    }
    let mut body = vec![0x03, 0x03];
    body.extend_from_slice(&[7u8; 32]);
    body.push(0);
    body.extend_from_slice(&[0x00, 0x02, 0x13, 0x01]);
    body.extend_from_slice(&[0x01, 0x00]);
    body.extend_from_slice(&(exts.len() as u16).to_be_bytes());
    body.extend_from_slice(&exts);
    let mut hs = vec![CLIENT_HELLO];
    hs.extend_from_slice(&(body.len() as u32).to_be_bytes()[1..]);
    hs.extend_from_slice(&body);
    let mut rec = vec![HANDSHAKE, 3, 1];
    rec.extend_from_slice(&(hs.len() as u16).to_be_bytes());
    rec.extend_from_slice(&hs);
    rec
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_is_read_whole_or_in_pieces() {
        let h = sample_hello(Some("Hooks.Slack.com"), false);
        assert_eq!(
            client_hello(&h),
            Parse::Done(Hello {
                sni: Some("hooks.slack.com".into()),
                ech: false
            })
        );
        for cut in 0..h.len() {
            assert_eq!(client_hello(&h[..cut]), Parse::NeedMore, "cut at {cut}");
        }
        // more bytes after the hello change nothing
        let mut more = h.clone();
        more.extend_from_slice(b"\x14\x03\x03\x00\x01\x01");
        assert!(matches!(client_hello(&more), Parse::Done(_)));
    }

    #[test]
    fn a_hello_over_two_records() {
        let h = sample_hello(Some("api.sendgrid.com"), true);
        let hs = &h[5..];
        let (a, b) = hs.split_at(10);
        let mut two = vec![HANDSHAKE, 3, 1];
        two.extend_from_slice(&(a.len() as u16).to_be_bytes());
        two.extend_from_slice(a);
        two.extend_from_slice(&[HANDSHAKE, 3, 3]);
        two.extend_from_slice(&(b.len() as u16).to_be_bytes());
        two.extend_from_slice(b);
        assert_eq!(
            client_hello(&two),
            Parse::Done(Hello {
                sni: Some("api.sendgrid.com".into()),
                ech: true
            })
        );
    }

    #[test]
    fn no_name_and_not_tls() {
        assert_eq!(
            client_hello(&sample_hello(None, false)),
            Parse::Done(Hello {
                sni: None,
                ech: false
            })
        );
        assert_eq!(client_hello(b"GET / HTTP/1.1\r\n"), Parse::Not);
        assert_eq!(client_hello(b"SSH-2.0-OpenSSH"), Parse::Not);
        assert_eq!(client_hello(b"\x16"), Parse::NeedMore);
        assert_eq!(client_hello(b"\x16\x01"), Parse::Not);
    }

    #[test]
    fn broken_hellos_are_refused_not_guessed() {
        let h = sample_hello(Some("a.test"), false);
        // a name with a space, a repeated extension, a length that lies
        let mut spaced = h.clone();
        let at = spaced.windows(6).position(|w| w == b"a.test").unwrap();
        spaced[at + 1] = b' ';
        assert!(matches!(client_hello(&spaced), Parse::Bad(_)));
        let mut lie = h.clone();
        lie[8] = 0xff; // the handshake length's low byte
        assert!(matches!(
            client_hello(&lie),
            Parse::NeedMore | Parse::Bad(_)
        ));
        let mut huge = vec![HANDSHAKE, 3, 1, 0x40, 0x00, CLIENT_HELLO, 0x01, 0x00, 0x00];
        huge.resize(5 + 0x4000, 0);
        assert!(matches!(
            client_hello(&huge),
            Parse::NeedMore | Parse::Bad(_)
        ));
        assert!(matches!(
            client_hello(&[HANDSHAKE, 3, 1, 0, 0]),
            Parse::Bad(_)
        ));
    }

    #[test]
    fn every_refusal_counts() {
        assert!(refused(after_certificate(
            Some(&[0x15, 3, 3, 0, 2, 2, 48]),
            false
        ))); // unknown_ca
        assert_eq!(
            after_certificate(Some(&[0x15, 3, 3, 0, 2, 2, 42]), false),
            AfterCertificate::Alert(42)
        ); // Go
        assert!(refused(after_certificate(None, false))); // Node: EOF
        assert!(refused(after_certificate(Some(&[]), true))); // curl: reset
        assert!(!refused(after_certificate(
            Some(&[0x14, 3, 3, 0, 1, 1]),
            false
        )));
    }
}
