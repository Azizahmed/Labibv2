// Level 2's decision for one request (a method and a path from an agent's program, read after Labib's TLS): the path
// grammar and the rules must never panic, and a held request's card never carries a path part that isn't a plain name
// (a Telegram token, a query, an encoded slash).
#![no_main]
use labib_netrules::rules::{Request, Rules, Verdict};
use libfuzzer_sys::fuzz_target;
use std::sync::OnceLock;

static RULES: OnceLock<Rules> = OnceLock::new();
const HOSTS: [&str; 6] = ["api.github.com", "github.com", "gmail.googleapis.com", "slack.com", "api.telegram.org", "graph.microsoft.com"];
const METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

fuzz_target!(|data: &[u8]| {
    let rules = RULES.get_or_init(Rules::embedded);
    let Some((&pick, rest)) = data.split_first() else { return };
    let Ok(path) = std::str::from_utf8(rest) else { return };
    let host = HOSTS[pick as usize % HOSTS.len()];
    let method = METHODS[(pick as usize / HOSTS.len()) % METHODS.len()];
    let q = Request { host, port: Some(443), method: Some(method), path: Some(path), gid: Some("labib-n01"), ..Default::default() };
    if let Verdict::Hold(h) = rules.matches(&q, &[]) {
        assert_eq!(h.level, 2);
        if let Some(to) = &h.action.to {
            assert!(
                to.split('/').all(|p| !p.is_empty() && p.len() <= 100 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))),
                "an unsafe part on a card: {to:?}"
            );
        }
        let label = rules.label(&h.action);
        assert!(!label.contains('?') && !label.contains('%'), "{label}");
    }
});
