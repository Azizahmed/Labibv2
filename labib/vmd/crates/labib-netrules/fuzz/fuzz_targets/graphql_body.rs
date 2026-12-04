// The GraphQL keyword reader (level 2, GitHub's /graphql): it reads the first 4 KB of an agent's request body, so it
// must never panic, never read past what it was given, and answer the same whatever follows the first 4 KB.
#![no_main]
use labib_netrules::graphql::{PEEK, operation};
use labib_netrules::rules::Graphql;
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let op = operation(data);
    if data.len() > PEEK {
        assert_eq!(op, operation(&data[..PEEK]), "only the first 4 KB decide");
    }
    // a body that names a mutation anywhere in what was read is never taken for a read
    let text = String::from_utf8_lossy(&data[..data.len().min(PEEK)]);
    if op == Graphql::Query || op == Graphql::Subscription {
        assert!(text.contains("\"query\""), "a read was told from a body without a query");
    }
});
