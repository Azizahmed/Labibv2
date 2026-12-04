// The resolver's DNS reader (`dns::question`, `dns::answer`) and the replies built from a question: what a session
// sends to port 53 is read before anything, so none of it may panic or follow compression pointers forever.
#![no_main]
use labib_netrules::dns;
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Some(q) = dns::question(data) {
        assert!(q.end <= data.len());
        for r in [
            dns::no_data(data, &q),
            dns::server_failure(data, &q),
            dns::answer_a(data, &q, dns::CANARY_ADDRESS),
        ] {
            let a = dns::answer(&r).expect("a reply of ours reads back");
            assert_eq!(a.id, q.id);
        }
    }
    let _ = dns::answer(data);
});
