// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Just enough of a DNS message (RFC 1035) for the egress's resolver: read a
//! query's question, answer `HTTPS` and `SVCB` questions with nothing (so a
//! client gets no Encrypted Client Hello configuration and sends the real
//! name, §3.1), and read an upstream answer's addresses (which name gave
//! which address, for labels and for connecting only to resolved addresses)
//! and whether it carries `HTTPS` or `SVCB` records anywhere.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

pub const TYPE_A: u16 = 1;
pub const TYPE_CNAME: u16 = 5;
pub const TYPE_AAAA: u16 = 28;
pub const TYPE_SVCB: u16 = 64;
pub const TYPE_HTTPS: u16 = 65;

/// The name a self-test asks for: answered by the egress itself with
/// [`CANARY_ADDRESS`], which proves the query reached it.
pub const CANARY_NAME: &str = "canary.labib-egress.invalid";
pub const CANARY_ADDRESS: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Question {
    pub id: u16,
    /// lower case, dotted, no trailing dot
    pub name: String,
    pub qtype: u16,
    pub qclass: u16,
    /// bytes of the message up to the end of the question
    pub end: usize,
}

/// A name at `at`, following compression pointers (at most 16), and where the
/// name ends in the message (after its first pointer, if any).
fn name(m: &[u8], mut at: usize) -> Option<(String, usize)> {
    let mut out = String::new();
    let mut end = None;
    let mut jumps = 0;
    loop {
        let len = *m.get(at)? as usize;
        if len & 0xc0 == 0xc0 {
            let ptr = ((len & 0x3f) << 8) | *m.get(at + 1)? as usize;
            if end.is_none() {
                end = Some(at + 2);
            }
            jumps += 1;
            if jumps > 16 || ptr >= m.len() {
                return None;
            }
            at = ptr;
            continue;
        }
        if len & 0xc0 != 0 {
            return None;
        }
        if len == 0 {
            return Some((out, end.unwrap_or(at + 1)));
        }
        let label = m.get(at + 1..at + 1 + len)?;
        if !out.is_empty() {
            out.push('.');
        }
        for &c in label {
            if !(c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
                return None;
            }
            out.push(c.to_ascii_lowercase() as char);
        }
        if out.len() > 253 {
            return None;
        }
        at += 1 + len;
    }
}

fn u16_at(m: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*m.get(at)?, *m.get(at + 1)?]))
}

/// The one question of a query.
pub fn question(m: &[u8]) -> Option<Question> {
    if m.len() < 12 || m.len() > 4096 {
        return None;
    }
    let flags = u16_at(m, 2)?;
    if flags & 0x8000 != 0 || (flags >> 11) & 0xf != 0 || u16_at(m, 4)? != 1 {
        return None; // a response, not a standard query, or not one question
    }
    // a query's name is written out in full: the only thing before it is the
    // header, and a pointer into the header would change under our reply's
    // own flags and counts (found by the fuzzer)
    let mut at = 12;
    loop {
        let len = *m.get(at)?;
        if len & 0xc0 != 0 {
            return None;
        }
        if len == 0 {
            break;
        }
        at += 1 + len as usize;
    }
    let (name, at) = name(m, 12)?;
    Some(Question {
        id: u16_at(m, 0)?,
        name,
        qtype: u16_at(m, at)?,
        qclass: u16_at(m, at + 2)?,
        end: at + 4,
    })
}

fn reply_head(q: &[u8], question: &Question, rcode: u16, answers: u16) -> Vec<u8> {
    let mut r = q[..question.end].to_vec();
    let rd = u16_at(q, 2).unwrap_or(0) & 0x0100;
    r[2..4].copy_from_slice(&(0x8000 | rd | 0x0080 | rcode).to_be_bytes());
    r[6..8].copy_from_slice(&answers.to_be_bytes());
    r[8..12].copy_from_slice(&[0, 0, 0, 0]);
    r
}

/// "This name has no records of that type": the answer to `HTTPS` and `SVCB`.
pub fn no_data(q: &[u8], question: &Question) -> Vec<u8> {
    reply_head(q, question, 0, 0)
}

/// "The resolver failed": what a client gets when the upstream didn't answer
/// or answered with records the egress strips.
pub fn server_failure(q: &[u8], question: &Question) -> Vec<u8> {
    reply_head(q, question, 2, 0)
}

/// One `A` record for the question's name, time to live 0.
pub fn answer_a(q: &[u8], question: &Question, ip: Ipv4Addr) -> Vec<u8> {
    let mut r = reply_head(q, question, 0, 1);
    r.extend_from_slice(&[0xc0, 0x0c]);
    r.extend_from_slice(&TYPE_A.to_be_bytes());
    r.extend_from_slice(&1u16.to_be_bytes());
    r.extend_from_slice(&0u32.to_be_bytes());
    r.extend_from_slice(&4u16.to_be_bytes());
    r.extend_from_slice(&ip.octets());
    r
}

/// What an upstream answer says.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Answer {
    pub id: u16,
    pub truncated: bool,
    /// the addresses in the answer section (`A` and `AAAA`, after any CNAME)
    pub addresses: Vec<IpAddr>,
    /// the smallest time to live among them, in seconds
    pub ttl: u32,
    /// an `HTTPS` or `SVCB` record anywhere in the message
    pub service_binding: bool,
}

/// Reads a response; None when it is not one this resolver can vouch for.
pub fn answer(m: &[u8]) -> Option<Answer> {
    if m.len() < 12 {
        return None;
    }
    let flags = u16_at(m, 2)?;
    if flags & 0x8000 == 0 {
        return None;
    }
    let counts = [u16_at(m, 4)?, u16_at(m, 6)?, u16_at(m, 8)?, u16_at(m, 10)?];
    let mut at = 12;
    for _ in 0..counts[0] {
        let (_, end) = name(m, at)?;
        at = end + 4;
    }
    let mut a = Answer {
        id: u16_at(m, 0)?,
        truncated: flags & 0x0200 != 0,
        ttl: u32::MAX,
        ..Default::default()
    };
    for section in 0..3 {
        for _ in 0..counts[section + 1] {
            let (_, end) = name(m, at)?;
            let t = u16_at(m, end)?;
            let ttl = u32::from_be_bytes(m.get(end + 4..end + 8)?.try_into().ok()?);
            let len = u16_at(m, end + 8)? as usize;
            let data = m.get(end + 10..end + 10 + len)?;
            at = end + 10 + len;
            if t == TYPE_SVCB || t == TYPE_HTTPS {
                a.service_binding = true;
            }
            if section == 0 {
                let ip = match (t, len) {
                    (TYPE_A, 4) => Some(IpAddr::V4(Ipv4Addr::new(
                        data[0], data[1], data[2], data[3],
                    ))),
                    (TYPE_AAAA, 16) => {
                        Some(IpAddr::V6(Ipv6Addr::from(<[u8; 16]>::try_from(data).ok()?)))
                    }
                    _ => None,
                };
                if let Some(ip) = ip {
                    a.addresses.push(ip);
                    a.ttl = a.ttl.min(ttl);
                }
            }
        }
    }
    if a.ttl == u32::MAX {
        a.ttl = 0;
    }
    Some(a)
}

/// A query for tests and the self-test.
pub fn query(id: u16, qname: &str, qtype: u16) -> Vec<u8> {
    let mut m = id.to_be_bytes().to_vec();
    m.extend_from_slice(&[0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
    for label in qname.split('.').filter(|l| !l.is_empty()) {
        m.push(label.len() as u8);
        m.extend_from_slice(label.as_bytes());
    }
    m.push(0);
    m.extend_from_slice(&qtype.to_be_bytes());
    m.extend_from_slice(&1u16.to_be_bytes());
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rr(m: &mut Vec<u8>, t: u16, ttl: u32, data: &[u8]) {
        m.extend_from_slice(&[0xc0, 0x0c]);
        m.extend_from_slice(&t.to_be_bytes());
        m.extend_from_slice(&1u16.to_be_bytes());
        m.extend_from_slice(&ttl.to_be_bytes());
        m.extend_from_slice(&(data.len() as u16).to_be_bytes());
        m.extend_from_slice(data);
    }

    #[test]
    fn questions_and_local_answers() {
        let q = query(0x1234, "Api.GitHub.com", TYPE_HTTPS);
        let question = question(&q).unwrap();
        assert_eq!(
            (question.id, question.name.as_str(), question.qtype),
            (0x1234, "api.github.com", TYPE_HTTPS)
        );
        let r = no_data(&q, &question);
        let a = answer(&r).unwrap();
        assert_eq!(
            (a.id, a.addresses.len(), a.service_binding),
            (0x1234, 0, false)
        );
        assert_eq!(r[3] & 0x0f, 0);
        let c = query(7, CANARY_NAME, TYPE_A);
        let a = answer(&answer_a(&c, &question_of(&c), CANARY_ADDRESS)).unwrap();
        assert_eq!(a.addresses, vec![IpAddr::V4(CANARY_ADDRESS)]);
        assert_eq!(server_failure(&c, &question_of(&c))[3] & 0x0f, 2);
    }

    fn question_of(q: &[u8]) -> Question {
        question(q).unwrap()
    }

    #[test]
    fn upstream_answers_are_read_and_bindings_found() {
        let q = query(9, "hooks.slack.com", TYPE_A);
        let qq = question(&q).unwrap();
        let mut m = q[..qq.end].to_vec();
        m[2] = 0x81;
        m[3] = 0x80;
        m[6..8].copy_from_slice(&3u16.to_be_bytes());
        rr(&mut m, TYPE_CNAME, 300, &[0xc0, 0x0c]);
        rr(&mut m, TYPE_A, 60, &[10, 99, 0, 1]);
        rr(
            &mut m,
            TYPE_AAAA,
            30,
            &[0xfd, 0x99, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
        );
        let a = answer(&m).unwrap();
        assert_eq!(
            a.addresses,
            vec![
                "10.99.0.1".parse::<IpAddr>().unwrap(),
                "fd99::1".parse().unwrap()
            ]
        );
        assert_eq!((a.ttl, a.service_binding), (30, false));
        m[10..12].copy_from_slice(&1u16.to_be_bytes());
        rr(&mut m, TYPE_HTTPS, 60, &[0, 1, 0]);
        assert!(answer(&m).unwrap().service_binding);
    }

    #[test]
    fn broken_messages() {
        assert!(question(&[0; 5]).is_none());
        let mut loop_ = query(1, "a", TYPE_A);
        loop_[12] = 0xc0;
        loop_[13] = 12; // a pointer to itself
        assert!(question(&loop_).is_none());
        let mut resp = query(1, "a", TYPE_A);
        resp[2] |= 0x80;
        assert!(question(&resp).is_none());
        // a question name that points into the header (the fuzzer's find)
        let mut into_header = query(1, "com", TYPE_A);
        into_header.splice(16..17, [0xc0, 0x03]);
        assert!(question(&into_header).is_none());
        assert!(answer(&query(1, "a", TYPE_A)).is_none());
    }
}
