// The ClientHello reader (`tls::client_hello`): the SNI decides a Level 1 hold, so the reader must never panic, must
// keep within MAX_HELLO, and must not change its mind as more bytes arrive (a prefix says "need more" or the same thing).
#![no_main]
use labib_netrules::{Parse, host, tls};
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let whole = tls::client_hello(data);
    let _ = tls::looks_like_tls(data);
    if let Parse::Done(h) = &whole {
        if let Some(sni) = &h.sni {
            assert_eq!(sni, &sni.to_ascii_lowercase(), "the name is lower-cased");
            let _ = host::plain_host(sni);
        }
    }
    // a prefix that already decided must have decided the same
    if data.len() <= 2048 {
        for n in 0..data.len() {
            match tls::client_hello(&data[..n]) {
                Parse::NeedMore => {}
                early => assert_eq!(early, whole, "decided at {n} bytes, then changed"),
            }
        }
    }
    // the refusal classifier takes any first bytes
    let _ = tls::refused(tls::after_certificate(Some(data), false));
});
