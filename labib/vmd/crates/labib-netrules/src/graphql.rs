// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Which GraphQL operation a request body is (`graphqlOperation` in
//! `@labib/outward`'s `net.ts`), from at most its first [`PEEK`] bytes
//! (§3.2, open question 3, accepted by the owner).
//!
//! Only the keyword is taken: the caller holds the bytes in memory to send
//! them on (or not), and nothing here keeps, prints or returns any of them.
//! `mutation` when any document read says so, `query` (or `subscription`)
//! when every document read whole says that, else `unknown`, which holds.

use crate::rules::Graphql;

/// How much of a body is read to tell (`GRAPHQL_PEEK_BYTES` in `net.ts`).
pub const PEEK: usize = 4096;

fn word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// Whether `doc` has `kw` as a whole word anywhere (`/(^|\W)kw(\W|$)/`).
fn has_word(doc: &[char], kw: &str) -> bool {
    let k: Vec<char> = kw.chars().collect();
    if doc.len() < k.len() {
        return false;
    }
    (0..=doc.len() - k.len()).any(|i| {
        doc[i..i + k.len()] == k[..]
            && (i == 0 || !word(doc[i - 1]))
            && doc.get(i + k.len()).is_none_or(|c| !word(*c))
    })
}

/// Whether `doc` starts with `kw` as a whole word (`/^kw(\W|$)/`).
fn starts_word(doc: &[char], kw: &str) -> bool {
    let k: Vec<char> = kw.chars().collect();
    doc.len() >= k.len() && doc[..k.len()] == k[..] && doc.get(k.len()).is_none_or(|c| !word(*c))
}

/// The position just after the next `"query"\s*:\s*"` at or after `from`.
fn next_query_key(t: &[char], from: usize) -> Option<usize> {
    const KEY: [char; 7] = ['"', 'q', 'u', 'e', 'r', 'y', '"'];
    let mut i = from;
    while i + KEY.len() <= t.len() {
        if t[i..i + KEY.len()] == KEY {
            let mut j = i + KEY.len();
            while j < t.len() && t[j].is_whitespace() {
                j += 1;
            }
            if t.get(j) == Some(&':') {
                j += 1;
                while j < t.len() && t[j].is_whitespace() {
                    j += 1;
                }
                if t.get(j) == Some(&'"') {
                    return Some(j + 1);
                }
            }
        }
        i += 1;
    }
    None
}

/// A document with its `#` comments taken out and trimmed.
fn clean(doc: &[char]) -> Vec<char> {
    let mut out = Vec::with_capacity(doc.len());
    let mut comment = false;
    for &c in doc {
        if c == '#' {
            comment = true;
        }
        if c == '\n' {
            comment = false;
        }
        if !comment {
            out.push(c);
        }
    }
    let start = out
        .iter()
        .position(|c| !c.is_whitespace())
        .unwrap_or(out.len());
    let end = out
        .iter()
        .rposition(|c| !c.is_whitespace())
        .map_or(start, |e| e + 1);
    out[start..end].to_vec()
}

/// The operation of a body, read from at most its first [`PEEK`] bytes.
pub fn operation(body_start: &[u8]) -> Graphql {
    let bytes = &body_start[..body_start.len().min(PEEK)];
    let text: Vec<char> = String::from_utf8_lossy(bytes).chars().collect();
    let mut docs: Vec<Vec<char>> = Vec::new();
    let mut from = 0;
    while let Some(start) = next_query_key(&text, from) {
        let mut doc: Vec<char> = Vec::new();
        let mut i = start;
        let mut closed = false;
        while i < text.len() {
            let c = text[i];
            if c == '\\' {
                i += 1;
                match text.get(i) {
                    Some('n' | 't' | 'r') => doc.push(' '),
                    Some(n) => doc.push(*n),
                    None => {}
                }
                i += 1;
                continue;
            }
            if c == '"' {
                closed = true;
                break;
            }
            doc.push(c);
            i += 1;
        }
        if has_word(&doc, "mutation") {
            return Graphql::Mutation;
        }
        if !closed {
            return Graphql::Unknown;
        }
        docs.push(clean(&doc));
        from = i + 1;
    }
    if docs.is_empty() {
        return Graphql::Unknown;
    }
    if docs
        .iter()
        .all(|d| d.first() == Some(&'{') || starts_word(d, "query"))
    {
        return Graphql::Query;
    }
    if docs.iter().all(|d| starts_word(d, "subscription")) {
        return Graphql::Subscription;
    }
    Graphql::Unknown
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn as_net_ts_reads_them() {
        let op = |s: &str| operation(s.as_bytes());
        assert_eq!(
            op(r##"{"query":"query { viewer { login } }"}"##),
            Graphql::Query
        );
        assert_eq!(
            op(r##"{"query":"{ viewer { login } }","variables":{}}"##),
            Graphql::Query
        );
        assert_eq!(
            op(
                r##"{"query":"mutation($i: CreateIssueInput!) { createIssue(input: $i) { issue { id } } }"}"##
            ),
            Graphql::Mutation
        );
        assert_eq!(
            op(r##"{"query":"\n  mutation AddComment { addComment }"}"##),
            Graphql::Mutation
        );
        assert_eq!(
            op(r##"{"query":"query A { a } mutation B { b }","operationName":"B"}"##),
            Graphql::Mutation
        );
        assert_eq!(
            op(r##"[{"query":"query { a }"},{"query":"mutation { b }"}]"##),
            Graphql::Mutation
        );
        assert_eq!(
            op(r##"{"query":"subscription { x }"}"##),
            Graphql::Subscription
        );
        assert_eq!(op(r##"{"id":"persisted-123"}"##), Graphql::Unknown);
        assert_eq!(
            op(&format!(
                r##"{{"query":"query {{ {} }}"}}"##,
                "a ".repeat(3000)
            )),
            Graphql::Unknown
        );
        // a word that only contains the keyword is not it; an escaped quote doesn't end the document
        assert_eq!(op(r##"{"query":"query { mutations }"}"##), Graphql::Query);
        assert_eq!(
            op(r##"{"query":"query { a(x: \"mutation\") }"}"##),
            Graphql::Mutation
        );
        assert_eq!(
            op(r##"{"query" : "# mutation\nquery { a }"}"##),
            Graphql::Mutation
        );
        // an escaped line end reads as a space, so a comment runs on to the end: unknown, which holds
        assert_eq!(op(r##"{"query":"#c\n{ a }"}"##), Graphql::Unknown);
        assert_eq!(op(""), Graphql::Unknown);
        assert_eq!(op("\u{0}\u{ff}"), Graphql::Unknown);
    }

    /// The same bodies, the same answers, as `net.ts` (its test writes them).
    #[test]
    fn the_cases_net_ts_writes_match() {
        let cases: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../packages/outward/test/net-cases.json"
        ))
        .unwrap();
        let mut n = 0;
        for c in cases["graphql"].as_array().unwrap() {
            let body = c["body"].as_str().unwrap();
            let want = match c["op"].as_str().unwrap() {
                "query" => Graphql::Query,
                "mutation" => Graphql::Mutation,
                "subscription" => Graphql::Subscription,
                _ => Graphql::Unknown,
            };
            assert_eq!(operation(body.as_bytes()), want, "{body}");
            n += 1;
        }
        assert!(n >= 8, "only {n} cases");
    }
}
