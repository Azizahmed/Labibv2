// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The outward rules, as `@labib/outward` writes them
//! (`labib/packages/outward/net-rules.json`, made from `netRulesData()` in
//! `src/net.ts`), matched exactly as `netMatch` matches them. The test at the
//! end reads the cases `net.ts`'s own test writes (`test/net-cases.json`), so
//! the two engines can't drift apart.
//!
//! Three lists, in this order: the never-touch list (Labib's own services,
//! the model providers, package registries: never held, never looked inside,
//! and nothing overrides it), the services (level 2: a method and path), the
//! destinations (level 1: a whole connection to a host or port).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// `net-rules.json` as `@labib/outward` writes it; compiled into the egress,
/// and read again from a file when one is given.
pub const EMBEDDED: &str = include_str!("../../../../packages/outward/net-rules.json");

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rules {
    pub version: u32,
    pub answer_header: String,
    pub never: Never,
    pub gid_pool: GidPool,
    pub services: Vec<Service>,
    pub destinations: Vec<Destination>,
    pub words: Words,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Never {
    pub hosts: Vec<String>,
    pub groups: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GidPool {
    pub prefix: String,
    pub size: u32,
}

/// The English words for a card's label (`actionLabel` in `action.ts`); the
/// core shows the Arabic ones, the program is told in English.
#[derive(Clone, Debug, Deserialize)]
pub struct Words {
    pub verbs: HashMap<String, String>,
    pub objects: HashMap<String, String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Service {
    pub id: String,
    pub app: String,
    pub hosts: Vec<String>,
    pub rules: Vec<Rule>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Rule {
    pub id: String,
    pub methods: Vec<String>,
    pub paths: Vec<String>,
    pub hold: Option<bool>,
    pub kind: Option<String>,
    pub verb: Option<String>,
    pub object: Option<String>,
    pub to: Option<String>,
    pub body: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Destination {
    pub id: String,
    pub app: String,
    pub hosts: Option<Vec<String>>,
    pub ports: Option<Vec<u16>>,
    pub kind: String,
    pub verb: String,
    pub object: Option<String>,
    pub to: Option<String>,
}

/// What an outward action does, as `OutwardAction` in `action.ts`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Action {
    pub app: String,
    pub verb: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub object: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
}

/// A GraphQL body's operation (`graphqlOperation` in `net.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Graphql {
    Query,
    Mutation,
    Subscription,
    Unknown,
}

/// What the egress saw: the destination always; the method and path only
/// where it can read them (plain HTTP now, level 2 from phase 3).
#[derive(Clone, Debug, Default)]
pub struct Request<'a> {
    pub host: &'a str,
    pub port: Option<u16>,
    pub method: Option<&'a str>,
    pub path: Option<&'a str>,
    pub gid: Option<&'a str>,
    pub graphql: Option<Graphql>,
    /// the program refused Labib's certificate for this host: hold the whole
    /// connection (§3.2)
    pub whole: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Verdict {
    /// on the never-touch list (or not an agent session's group)
    Never,
    Pass,
    Hold(Hold),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hold {
    pub level: u8,
    pub rule: String,
    pub kind: String,
    pub action: Action,
}

/// How a held request ended without going (`NetRefusal` in `net.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Refusal {
    Undone,
    Stopped,
    Unattributed,
    Unanswered,
}

impl Refusal {
    pub fn as_str(self) -> &'static str {
        match self {
            Refusal::Undone => "undone",
            Refusal::Stopped => "stopped",
            Refusal::Unattributed => "unattributed",
            Refusal::Unanswered => "unanswered",
        }
    }
    pub fn parse(s: &str) -> Option<Refusal> {
        Some(match s {
            "undone" => Refusal::Undone,
            "stopped" => Refusal::Stopped,
            "unattributed" => Refusal::Unattributed,
            // a message the core couldn't read: nothing went, and nobody decided
            "unanswered" | "invalid" => Refusal::Unanswered,
            _ => return None,
        })
    }
}

/// The answer a program gets in place of a held request that didn't go
/// (`netAnswer` in `net.ts`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Answer {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: String,
}

impl Answer {
    /// As an HTTP/1.1 response that closes the connection.
    pub fn http(&self) -> Vec<u8> {
        let mut s = format!("HTTP/1.1 {} Forbidden\r\n", self.status);
        for (k, v) in &self.headers {
            s.push_str(&format!("{k}: {v}\r\n"));
        }
        s.push_str(&format!(
            "content-length: {}\r\nconnection: close\r\n\r\n",
            self.body.len()
        ));
        s.push_str(&self.body);
        s.into_bytes()
    }
}

/// The never-touch list's hosts as `net.ts` reads them: `*.x` is x's subdomains.
fn host_in(host: &str, list: &[String]) -> bool {
    list.iter().any(|p| match p.strip_prefix('*') {
        Some(suffix) if p.starts_with("*.") => host.ends_with(suffix) && host.len() > suffix.len(),
        _ => host == p,
    })
}

/// A host name as rules compare it: lower case, no port, no trailing dot.
pub fn net_host(host: &str) -> String {
    let h = host.trim().to_lowercase();
    if let Some(rest) = h.strip_prefix('[') {
        return match rest.find(']') {
            Some(end) => rest[..end].to_string(),
            None => rest.to_string(),
        };
    }
    let mut h = h.as_str();
    if let Some(colon) = h.rfind(':') {
        if h.find(':') == Some(colon) {
            h = &h[..colon];
        }
    }
    h.trim_end_matches('.').to_string()
}

/// An agent session's group: `labib-n00` to `labib-n63`.
pub fn is_session_gid(g: &str) -> bool {
    let Some(n) = g.strip_prefix("labib-n") else {
        return false;
    };
    n.len() == 2
        && n.bytes().all(|b| b.is_ascii_digit())
        && n.parse::<u8>().map(|n| n < 64).unwrap_or(false)
}

/// `labib-n07` for 7.
pub fn session_gid(n: u32) -> String {
    format!("labib-n{n:02}")
}

/// `decodeURIComponent`, or None where it would throw.
fn decode_component(raw: &str) -> Option<String> {
    if !raw.contains('%') {
        return Some(raw.to_string());
    }
    let b = raw.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = b.get(i + 1..i + 3)?;
            let s = std::str::from_utf8(hex).ok()?;
            if !s.bytes().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            out.push(u8::from_str_radix(s, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// A request path as rules read it (`NET_PATH_GRAMMAR` in `net.ts`).
pub fn path_parts(path: &str) -> Vec<String> {
    let bare = match path.find(['?', '#']) {
        Some(i) => &path[..i],
        None => path,
    };
    let mut out: Vec<String> = Vec::new();
    for raw in bare.split('/') {
        let p = decode_component(raw).unwrap_or_else(|| raw.to_string());
        if p.is_empty() || p == "." {
            continue;
        }
        if p == ".." {
            out.pop();
            continue;
        }
        out.push(p);
    }
    out
}

#[derive(Debug)]
enum Tok {
    Lit(Vec<char>),
    Star,
    Named(String),
}

#[derive(Debug)]
enum Part {
    Any,
    Glob(Vec<Tok>),
}

fn compile(pattern: &str) -> Vec<Part> {
    pattern
        .split('/')
        .filter(|p| !p.is_empty())
        .map(|part| {
            if part == "**" {
                return Part::Any;
            }
            let mut toks = Vec::new();
            let mut lit: Vec<char> = Vec::new();
            let chars: Vec<char> = part.chars().collect();
            let mut i = 0;
            while i < chars.len() {
                let c = chars[i];
                if c == '*' {
                    if !lit.is_empty() {
                        toks.push(Tok::Lit(std::mem::take(&mut lit)));
                    }
                    toks.push(Tok::Star);
                    i += 1;
                    continue;
                }
                if c == '{' {
                    if let Some(end) = chars[i + 1..].iter().position(|&x| x == '}') {
                        let name: String = chars[i + 1..i + 1 + end].iter().collect();
                        if !name.is_empty() && name.chars().all(|x| x.is_ascii_alphabetic()) {
                            if !lit.is_empty() {
                                toks.push(Tok::Lit(std::mem::take(&mut lit)));
                            }
                            toks.push(Tok::Named(name));
                            i += end + 2;
                            continue;
                        }
                    }
                }
                lit.extend(c.to_lowercase());
                i += 1;
            }
            if !lit.is_empty() {
                toks.push(Tok::Lit(lit));
            }
            Part::Glob(toks)
        })
        .collect()
}

/// One part against its tokens, greedy as the regular expression `net.ts`
/// builds (`*` is `.*`, `{name}` is `(.+)`, case ignored).
fn glob(toks: &[Tok], s: &[char], got: &mut Vec<(String, String)>) -> bool {
    let Some(first) = toks.first() else {
        return s.is_empty();
    };
    match first {
        Tok::Lit(l) => {
            if s.len() < l.len() {
                return false;
            }
            let head: Vec<char> = s[..l.len()].iter().flat_map(|c| c.to_lowercase()).collect();
            head == *l && glob(&toks[1..], &s[l.len()..], got)
        }
        Tok::Star | Tok::Named(_) => {
            let min = if matches!(first, Tok::Star) { 0 } else { 1 };
            for take in (min..=s.len()).rev() {
                let mark = got.len();
                if let Tok::Named(n) = first {
                    got.push((n.clone(), s[..take].iter().collect()));
                }
                if glob(&toks[1..], &s[take..], got) {
                    return true;
                }
                got.truncate(mark);
            }
            false
        }
    }
}

/// The named parts when `parts` match `pattern`, else None (`matchPath`).
pub fn match_path(pattern: &str, parts: &[String]) -> Option<HashMap<String, String>> {
    let pat = compile(pattern);
    let chars: Vec<Vec<char>> = parts.iter().map(|p| p.chars().collect()).collect();
    fn go(pat: &[Part], parts: &[Vec<char>], got: &mut Vec<(String, String)>) -> bool {
        let Some(p) = pat.first() else {
            return parts.is_empty();
        };
        match p {
            Part::Any => (0..=parts.len()).any(|k| {
                let mark = got.len();
                let ok = go(&pat[1..], &parts[k..], got);
                if !ok {
                    got.truncate(mark);
                }
                ok
            }),
            Part::Glob(toks) => {
                let Some(first) = parts.first() else {
                    return false;
                };
                let mark = got.len();
                if glob(toks, first, got) && go(&pat[1..], &parts[1..], got) {
                    return true;
                }
                got.truncate(mark);
                false
            }
        }
    }
    let mut got = Vec::new();
    go(&pat, &chars, &mut got).then(|| got.into_iter().collect())
}

fn safe_part(v: &str) -> bool {
    let b = v.as_bytes();
    !b.is_empty()
        && b.len() <= 100
        && b[0].is_ascii_alphanumeric()
        && b.iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
}

/// A rule's `to` with its named parts, or None when one is missing or isn't a
/// plain name (nothing unsafe is shown).
fn fill(template: Option<&str>, named: &HashMap<String, String>) -> Option<String> {
    let t = template?;
    let mut out = String::new();
    let mut rest = t;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let end = rest[start..].find('}')? + start;
        let v = named.get(&rest[start + 1..end])?;
        if !safe_part(v) {
            return None;
        }
        out.push_str(v);
        rest = &rest[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

fn action(app: &str, verb: &str, object: Option<&str>, to: Option<String>) -> Action {
    Action {
        app: app.to_string(),
        verb: verb.to_string(),
        object: object.filter(|o| !o.is_empty()).map(str::to_string),
        to: to.filter(|t| !t.is_empty()),
    }
}

fn label_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && host
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

impl Rules {
    /// The rules compiled into this build.
    pub fn embedded() -> Rules {
        Rules::from_json(EMBEDDED).expect("the embedded net-rules.json reads")
    }

    pub fn from_json(text: &str) -> Result<Rules, String> {
        let r: Rules = serde_json::from_str(text).map_err(|e| format!("net-rules.json: {e}"))?;
        if r.version != 1 {
            return Err(format!("net-rules.json: version {} is not 1", r.version));
        }
        Ok(r)
    }

    /// Whether a host is on the never-touch list.
    pub fn never_touched(&self, host: &str) -> bool {
        host_in(&net_host(host), &self.never.hosts)
    }

    /// Whether a host is one of the services', whose requests are told apart
    /// by method and path.
    pub fn is_service_host(&self, host: &str) -> bool {
        let h = net_host(host);
        self.services.iter().any(|s| s.hosts.contains(&h))
    }

    /// Every service's hosts: what Labib's certificate authority may sign
    /// for, and nothing else (§3.2).
    pub fn service_hosts(&self) -> Vec<String> {
        let mut h: Vec<String> = self
            .services
            .iter()
            .flat_map(|s| s.hosts.iter().cloned())
            .filter(|h| !host_in(h, &self.never.hosts))
            .collect();
        h.sort();
        h.dedup();
        h
    }

    /// Whether a held rule's request is decided by its GraphQL body.
    pub fn reads_graphql(&self, rule: &str) -> bool {
        self.services
            .iter()
            .flat_map(|s| &s.rules)
            .any(|r| r.id == rule && r.body.as_deref() == Some("graphql"))
    }

    fn destination(&self, host: &str, port: Option<u16>, list: &[Destination]) -> Option<Verdict> {
        for d in list {
            if let Some(hosts) = &d.hosts {
                if !host_in(host, hosts) {
                    continue;
                }
            }
            if let Some(ports) = &d.ports {
                if !port.is_some_and(|p| ports.contains(&p)) {
                    continue;
                }
            }
            if d.hosts.is_none() && d.ports.is_none() {
                continue;
            }
            let to =
                (d.to.as_deref() == Some("{host}") && label_host(host)).then(|| host.to_string());
            return Some(Verdict::Hold(Hold {
                level: 1,
                rule: d.id.clone(),
                kind: d.kind.clone(),
                action: action(&d.app, &d.verb, d.object.as_deref(), to),
            }));
        }
        None
    }

    /// Whether a connection or request is held, and as what (`netMatch`).
    /// `extra` are destinations a person asked to wait on (level 3); the
    /// never-touch list still wins over them.
    pub fn matches(&self, req: &Request, extra: &[Destination]) -> Verdict {
        let host = net_host(req.host);
        if req.gid.is_some_and(|g| !is_session_gid(g)) {
            return Verdict::Never;
        }
        if host_in(&host, &self.never.hosts) {
            return Verdict::Never;
        }
        let service = self.services.iter().find(|s| s.hosts.contains(&host));
        if let (Some(service), Some(method), Some(path), false) =
            (service, req.method, req.path, req.whole)
        {
            let method = method.to_uppercase();
            let parts = path_parts(path);
            for r in &service.rules {
                if !r.methods.iter().any(|m| m == "*" || *m == method) {
                    continue;
                }
                let Some(named) = r.paths.iter().find_map(|p| match_path(p, &parts)) else {
                    continue;
                };
                if r.hold == Some(false) {
                    break;
                }
                if r.body.as_deref() == Some("graphql")
                    && matches!(req.graphql, Some(Graphql::Query | Graphql::Subscription))
                {
                    break;
                }
                return Verdict::Hold(Hold {
                    level: 2,
                    rule: r.id.clone(),
                    kind: r.kind.clone().unwrap_or_else(|| "send".into()),
                    action: action(
                        &service.app,
                        r.verb.as_deref().unwrap_or("send"),
                        r.object.as_deref(),
                        fill(r.to.as_deref(), &named),
                    ),
                });
            }
        } else if let (Some(service), true) = (service, req.whole) {
            return Verdict::Hold(Hold {
                level: 1,
                rule: format!("{}.connection", service.id),
                kind: "send".into(),
                action: action(&service.app, "send", Some("request"), None),
            });
        }
        self.destination(&host, req.port, &self.destinations)
            .or_else(|| self.destination(&host, req.port, extra))
            .unwrap_or(Verdict::Pass)
    }

    /// An action as a person reads it in English (`actionLabel(a, 'en')`).
    pub fn label(&self, a: &Action) -> String {
        let verb = self
            .words
            .verbs
            .get(&a.verb)
            .cloned()
            .unwrap_or_else(|| a.verb.clone());
        let object = a.object.as_ref().and_then(|o| self.words.objects.get(o));
        let what = match object {
            Some(o) if !verb.is_empty() => format!("{verb} {o}"),
            Some(o) => o.clone(),
            None => verb,
        };
        let mut s = a.app.clone();
        if !what.is_empty() {
            s.push_str(" · ");
            s.push_str(&what);
        }
        if let Some(to) = &a.to {
            s.push_str(&format!(" ({to})"));
        }
        s
    }

    /// Whether a destination rule is held by its port alone (SMTP: its
    /// server speaks first, so the egress holds before reading anything).
    pub fn port_only(&self, rule: &str) -> bool {
        self.destinations
            .iter()
            .any(|d| d.id == rule && d.hosts.is_none() && d.ports.is_some())
    }

    /// The words of the answer in place of a held request (`netAnswer`'s
    /// message): what the agent reads.
    pub fn refusal_message(&self, kind: &str, outcome: Refusal, labels: &[String]) -> String {
        let what = labels.join(", ");
        match outcome {
            Refusal::Undone => format!(
                "Not done: the person pressed Undo during the countdown, so {what} did not run ({kind}). Don't try it again unless they ask you to."
            ),
            Refusal::Stopped => format!(
                "Not done: the turn was stopped during the countdown, so {what} did not run ({kind})."
            ),
            Refusal::Unattributed => format!(
                "Not done: Labib couldn't tell which chat this came from, so {what} was not sent ({kind})."
            ),
            Refusal::Unanswered => format!(
                "Not done: Labib isn't answering, so {what} was not sent ({kind}). Try again in a moment."
            ),
        }
    }

    /// The answer in place of a held request that didn't go (`netAnswer`).
    pub fn answer(&self, kind: &str, outcome: Refusal, labels: &[String]) -> Answer {
        let message = self.refusal_message(kind, outcome, labels);
        let code = match outcome {
            Refusal::Undone => "labib_undo",
            Refusal::Stopped => "labib_stopped",
            Refusal::Unattributed => "labib_unattributed",
            Refusal::Unanswered => "labib_unanswered",
        };
        let body = serde_json::json!({ "error": { "code": code, "message": message } }).to_string();
        Answer {
            status: 403,
            headers: vec![
                ("content-type".into(), "application/json".into()),
                (self.answer_header.clone(), outcome.as_str().into()),
                ("cache-control".into(), "no-store".into()),
            ],
            body,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn req<'a>(
        host: &'a str,
        port: Option<u16>,
        method: Option<&'a str>,
        path: Option<&'a str>,
    ) -> Request<'a> {
        Request {
            host,
            port,
            method,
            path,
            gid: Some("labib-n07"),
            ..Default::default()
        }
    }

    #[test]
    fn the_embedded_rules_read() {
        let r = Rules::embedded();
        assert_eq!(r.gid_pool.size, 64);
        assert!(r.services.iter().any(|s| s.id == "github"));
        assert!(r.words.verbs.contains_key("send"));
    }

    #[test]
    fn the_never_touch_list_wins() {
        let r = Rules::embedded();
        // SMTP's port rule holds any host on 25, but not a never-touched one
        assert_eq!(
            r.matches(&req("api.anthropic.com", Some(25), None, None), &[]),
            Verdict::Never
        );
        let extra = vec![Destination {
            id: "person.extra".into(),
            app: "Anthropic".into(),
            hosts: Some(vec!["api.anthropic.com".into()]),
            ports: None,
            kind: "send".into(),
            verb: "send".into(),
            object: None,
            to: None,
        }];
        assert_eq!(
            r.matches(
                &req(
                    "API.Anthropic.com.",
                    Some(443),
                    Some("POST"),
                    Some("/v1/messages")
                ),
                &extra
            ),
            Verdict::Never
        );
        assert_eq!(
            r.matches(&req("sub.labib.bot", Some(443), None, None), &[]),
            Verdict::Never
        );
        // `*.labib.bot` is subdomains only, and never a look-alike
        assert_eq!(
            r.matches(&req("evil-labib.bot", Some(25), None, None), &[]),
            r.matches(&req("evil.test", Some(25), None, None), &[])
                .with_to("evil-labib.bot")
        );
        // not a session's group: never held
        let person = Request {
            gid: Some("labib"),
            ..req("hooks.slack.com", Some(443), None, None)
        };
        assert_eq!(r.matches(&person, &[]), Verdict::Never);
    }

    impl Verdict {
        fn with_to(self, to: &str) -> Verdict {
            match self {
                Verdict::Hold(mut h) => {
                    h.action.to = Some(to.into());
                    Verdict::Hold(h)
                }
                v => v,
            }
        }
    }

    #[test]
    fn paths_match_as_net_ts_reads_them() {
        let p = path_parts("/repos/a%2Fb/../o/r/issues?x=/y#z");
        assert_eq!(p, vec!["repos", "o", "r", "issues"]);
        assert_eq!(path_parts("/a/%zz/%E2%82%AC"), vec!["a", "%zz", "€"]);
        let named = match_path("/repos/{owner}/{repo}/issues", &p).unwrap();
        assert_eq!(named.get("owner").map(String::as_str), Some("o"));
        assert!(
            match_path(
                "/{owner}/{repo}.git/git-receive-pack",
                &path_parts("/o/r.git.git/git-receive-pack")
            )
            .is_some_and(|n| n["repo"] == "r.git")
        );
        assert!(match_path("/bot*/send*", &path_parts("/BOT123:abc/SendMessage")).is_some());
        assert!(
            match_path(
                "/api/v*/channels/*/messages",
                &path_parts("/api/v10/channels/1/messages")
            )
            .is_some()
        );
        assert!(match_path("/**", &[]).is_some());
        assert!(match_path("/repos/{owner}/{repo}/**", &path_parts("/repos/o/r")).is_some());
        assert!(match_path("/repos/{owner}/{repo}", &path_parts("/repos/o")).is_none());
    }

    #[test]
    fn unsafe_path_parts_never_reach_a_label() {
        let r = Rules::embedded();
        let Verdict::Hold(h) = r.matches(
            &req(
                "api.github.com",
                Some(443),
                Some("POST"),
                Some("/repos/o%20x/r/issues"),
            ),
            &[],
        ) else {
            panic!()
        };
        assert_eq!(h.action.to, None);
        let Verdict::Hold(h) = r.matches(
            &req(
                "api.telegram.org",
                Some(443),
                Some("GET"),
                Some("/bot123:SECRET/sendMessage?chat_id=1"),
            ),
            &[],
        ) else {
            panic!()
        };
        assert_eq!(h.rule, "telegram.send");
        assert!(!format!("{h:?}").contains("SECRET"));
        assert_eq!(
            r.matches(
                &req(
                    "api.telegram.org",
                    Some(443),
                    Some("POST"),
                    Some("/bot1:x/sendChatAction")
                ),
                &[]
            ),
            Verdict::Pass
        );
    }

    /// The same cases, the same answers, as `net.ts` (its test writes them).
    #[test]
    fn the_cases_net_ts_writes_match() {
        let r = Rules::embedded();
        let cases: Value = serde_json::from_str(include_str!(
            "../../../../packages/outward/test/net-cases.json"
        ))
        .unwrap();
        let mut n = 0;
        for c in cases["match"].as_array().unwrap() {
            let i = &c["in"];
            let graphql = i["graphql"].as_str().map(|g| match g {
                "query" => Graphql::Query,
                "mutation" => Graphql::Mutation,
                "subscription" => Graphql::Subscription,
                _ => Graphql::Unknown,
            });
            let q = Request {
                host: i["host"].as_str().unwrap(),
                port: i["port"].as_u64().map(|p| p as u16),
                method: i["method"].as_str(),
                path: i["path"].as_str(),
                gid: i["gid"].as_str(),
                graphql,
                whole: i["whole"].as_bool().unwrap_or(false),
            };
            let got = r.matches(&q, &[]);
            let want = &c["out"];
            match got {
                Verdict::Never => assert_eq!(want["why"], "never", "{i}"),
                Verdict::Pass => assert_eq!(want["why"], "pass", "{i}"),
                Verdict::Hold(h) => {
                    assert_eq!(want["hold"], true, "{i}");
                    assert_eq!(want["level"].as_u64(), Some(h.level as u64), "{i}");
                    assert_eq!(want["rule"].as_str(), Some(h.rule.as_str()), "{i}");
                    assert_eq!(want["kind"].as_str(), Some(h.kind.as_str()), "{i}");
                    let a: Action = serde_json::from_value(want["action"].clone()).unwrap();
                    assert_eq!(a, h.action, "{i}");
                    assert_eq!(
                        c["label"].as_str(),
                        Some(r.label(&h.action).as_str()),
                        "{i}"
                    );
                }
            }
            n += 1;
        }
        assert!(n >= 20, "only {n} cases");
        for c in cases["answers"].as_array().unwrap() {
            let outcome = Refusal::parse(c["outcome"].as_str().unwrap()).unwrap();
            let labels: Vec<String> = c["labels"]
                .as_array()
                .unwrap()
                .iter()
                .map(|l| l.as_str().unwrap().to_string())
                .collect();
            let a = r.answer(c["kind"].as_str().unwrap(), outcome, &labels);
            assert_eq!(a.status as u64, c["status"].as_u64().unwrap());
            assert_eq!(a.body, c["body"].as_str().unwrap());
            for (k, v) in c["headers"].as_object().unwrap() {
                assert!(
                    a.headers
                        .iter()
                        .any(|(hk, hv)| hk == k && hv == v.as_str().unwrap()),
                    "{k}"
                );
            }
        }
    }

    #[test]
    fn the_answer_is_a_closing_403() {
        let r = Rules::embedded();
        let a = r.answer("send", Refusal::Undone, &["SMTP · send email".into()]);
        let text = String::from_utf8(a.http()).unwrap();
        assert!(text.starts_with("HTTP/1.1 403 Forbidden\r\n"));
        assert!(text.contains("Labib-Outward: undone\r\n"));
        assert!(text.contains("connection: close\r\n"));
        assert!(text.ends_with(&a.body));
        assert!(a.body.contains("labib_undo"));
    }

    #[test]
    fn session_groups() {
        assert!(is_session_gid("labib-n00") && is_session_gid("labib-n63"));
        for bad in [
            "labib-n64",
            "labib-n7",
            "labib",
            "labib-n-1",
            "labib-n007",
            "xlabib-n01",
        ] {
            assert!(!is_session_gid(bad), "{bad}");
        }
        assert_eq!(session_gid(7), "labib-n07");
    }
}
