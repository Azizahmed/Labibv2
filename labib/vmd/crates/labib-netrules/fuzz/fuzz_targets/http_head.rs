// The HTTP request head reader and the chunked-body framer: they decide where one request ends in one-request mode, so
// they must never panic, and the framer must count the same body whether the bytes come at once or one by one.
#![no_main]
use labib_netrules::{Parse, http};
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let _ = http::looks_like_http(data);
    let _ = http::response_status(data);
    if let Parse::Done(h) = http::request_head(data) {
        assert!(h.len <= data.len(), "the head is within the bytes read");
        let _ = (h.host(), h.path(), h.is_connect(), h.upgrade());
        let _ = h.forward(true);
        let _ = h.forward(false);
    }
    let mut whole = http::Chunked::default();
    let at_once = whole.feed(data);
    let mut each = http::Chunked::default();
    let mut used = 0usize;
    let mut err = false;
    for b in data {
        if each.done() {
            break;
        }
        match each.feed(std::slice::from_ref(b)) {
            Ok(n) => used += n,
            Err(_) => {
                err = true;
                break;
            }
        }
    }
    match at_once {
        Ok(n) if !err => {
            assert_eq!(n, used, "the same body at once and byte by byte");
            assert_eq!(whole.done(), each.done());
        }
        Ok(_) => panic!("byte by byte refused what came at once"),
        Err(_) => assert!(err, "at once refused what came byte by byte"),
    }
});
