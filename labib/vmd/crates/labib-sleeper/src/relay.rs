//! Labib Connect while Labib rests: the sleeper claims the computer's room on the relay as Labib does
//! (apps/desktop/src/main/core/services/connect.ts: `WS <relay>/host` with `x-connect-pubkey`, the challenge signed with
//! the Ed25519 key, the relay pass) and holds it with a PING frame every 10 s. It never runs the end-to-end channel: the
//! first phone that joins (an OPEN frame) wakes Labib, and the sleeper's exit drops the room. The phone's client tries
//! again (packages/client `relaySession`: a cooldown of 5 s growing to a minute) and finds Labib, which claims the same
//! room with the same key.

use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use ed25519_dalek::{Signer, SigningKey};
use tungstenite::client::IntoClientRequest;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Error as WsError, Message, WebSocket};

use crate::plan::Relay;
use crate::{log, Event};

/// protocol connect.ts `HOST_CHALLENGE_CONTEXT`
pub const HOST_CHALLENGE_CONTEXT: &[u8] = b"appubot-connect-host-v1\n";
/// protocol connect.ts `RelayFrame`
pub const FRAME_OPEN: u8 = 1;
pub const FRAME_PING: u8 = 4;
const PING_EVERY: Duration = Duration::from_secs(10);
const SILENT_MAX: Duration = Duration::from_secs(45);

/// What the relay's close (or refusal) means for the sleeper.
#[derive(Debug, PartialEq, Eq)]
pub enum Drop {
    /// dial again after this long
    Retry(Duration),
    /// another socket proved this key and took the room (4009): leave it
    Replaced,
    /// the relay wants a pass this sleeper doesn't have (4011): Labib gets a fresh one
    NeedsPass,
}

/// The relay's close codes (relay.ts), as connect.ts reads them.
pub fn judge_close(code: u16, reason: &str, attempt: u32) -> Drop {
    match code {
        4009 => Drop::Replaced,
        4011 => Drop::NeedsPass,
        4008 => Drop::Retry(Duration::from_secs(300)),
        4004 | 4029 => Drop::Retry(Duration::from_secs(30)),
        1012 => {
            let secs = reason.strip_prefix("restart ").and_then(|s| s.parse::<u64>().ok()).unwrap_or(5).min(120);
            Drop::Retry(Duration::from_secs(secs.max(1)))
        }
        _ => Drop::Retry(backoff(attempt)),
    }
}

/// The relay's `{t:'error', reason}` before it closes (relay.ts `reject`); None: an ordinary failure.
pub fn judge_refusal(reason: &str) -> Option<Drop> {
    match reason {
        "ticket_required" => Some(Drop::NeedsPass),
        "too_many_hosts" => Some(Drop::Retry(Duration::from_secs(300))),
        "rate_limited" | "relay_full" => Some(Drop::Retry(Duration::from_secs(30))),
        _ => None,
    }
}

fn backoff(attempt: u32) -> Duration { Duration::from_secs((1u64 << attempt.min(6)).min(60)) }

/// The bytes signed for a challenge: the context, then the nonce.
pub fn challenge_message(nonce: &[u8]) -> Vec<u8> {
    let mut m = HOST_CHALLENGE_CONTEXT.to_vec();
    m.extend_from_slice(nonce);
    m
}

pub fn signing_key(seed_b64url: &str) -> Result<SigningKey, String> {
    let bytes = URL_SAFE_NO_PAD.decode(seed_b64url.trim_end_matches('=')).map_err(|e| format!("the relay key doesn't read: {e}"))?;
    let seed: [u8; 32] = bytes.try_into().map_err(|_| "the relay key isn't 32 bytes".to_string())?;
    Ok(SigningKey::from_bytes(&seed))
}

/// A relay PING frame: the header (type, stream 0) and the time, which the relay echoes.
pub fn ping_frame() -> Vec<u8> {
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let mut f = vec![FRAME_PING, 0, 0, 0, 0];
    f.extend_from_slice(&ms.to_be_bytes());
    f
}

pub fn spawn(r: Relay, tx: Sender<Event>) {
    let _ = thread::Builder::new().name("relay".into()).stack_size(512 * 1024).spawn(move || hold(r, tx));
}

fn hold(r: Relay, tx: Sender<Event>) {
    let key = match signing_key(&r.seed) {
        Ok(k) => k,
        Err(e) => { log(&format!("relay: {e}; phones on Labib Connect won't wake Labib")); return; }
    };
    let mut attempt = 0u32;
    loop {
        match session(&r, &key) {
            Ok(why) => { let _ = tx.send(Event::Wake(why)); return; }
            Err(Ended::Drop(Drop::Replaced)) => { log("relay: another socket took this room; leaving it"); return; }
            Err(Ended::Drop(Drop::NeedsPass)) => { let _ = tx.send(Event::Wake("the relay asked for a new pass".into())); return; }
            Err(Ended::Drop(Drop::Retry(wait))) => {
                attempt += 1;
                log(&format!("relay: dropped; again in {} s", wait.as_secs()));
                thread::sleep(wait);
            }
            Err(Ended::Failed(e, up)) => {
                attempt = if up { 0 } else { attempt + 1 };
                let wait = backoff(attempt);
                if attempt <= 3 || attempt % 20 == 0 { log(&format!("relay: {e}; again in {} s", wait.as_secs())); }
                thread::sleep(wait);
            }
        }
    }
}

enum Ended {
    Drop(Drop),
    /// what went wrong, and whether the room had been claimed
    Failed(String, bool),
}

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

fn tcp_of(ws: &Ws) -> &TcpStream {
    match ws.get_ref() {
        MaybeTlsStream::Plain(s) => s,
        #[cfg(feature = "tls")]
        MaybeTlsStream::Rustls(s) => s.get_ref(),
        _ => unreachable!("only plain and rustls streams are made"),
    }
}

#[cfg(feature = "tls")]
fn connector() -> Option<tungstenite::Connector> {
    use std::sync::Arc;
    let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .ok()?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Some(tungstenite::Connector::Rustls(Arc::new(config)))
}
#[cfg(not(feature = "tls"))]
fn connector() -> Option<tungstenite::Connector> { None }

/// One host socket: claimed, then held until a phone joins (Ok, with why) or it ends.
fn session(r: &Relay, key: &SigningKey) -> Result<String, Ended> {
    let fail = |e: String| Ended::Failed(e, false);
    let url = format!("{}/host", r.url.trim_end_matches('/'));
    let mut req = url.as_str().into_client_request().map_err(|e| fail(format!("bad relay address: {e}")))?;
    let public = STANDARD.encode(key.verifying_key().to_bytes());
    let h = req.headers_mut();
    h.insert("x-connect-pubkey", public.parse().map_err(|_| fail("bad key header".into()))?);
    if let Ok(ua) = r.user_agent.as_deref().unwrap_or("labib-sleeper").parse() { h.insert("user-agent", ua); }
    let uri = req.uri().clone();
    let host = uri.host().ok_or_else(|| fail("the relay address has no host".into()))?.trim_matches(|c| c == '[' || c == ']').to_string();
    let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("wss") { 443 } else { 80 });
    let addr = (host.as_str(), port).to_socket_addrs().map_err(|e| fail(format!("can't find {host}: {e}")))?.next().ok_or_else(|| fail(format!("no address for {host}")))?;
    let tcp = TcpStream::connect_timeout(&addr, Duration::from_secs(15)).map_err(|e| fail(format!("can't reach {host}: {e}")))?;
    let _ = tcp.set_nodelay(true);
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(15)));
    let (mut ws, _) = match tungstenite::client_tls_with_config(req, tcp, None, connector()) {
        Ok(x) => x,
        Err(tungstenite::HandshakeError::Failure(WsError::Http(res))) => {
            return Err(if res.status().as_u16() == 429 { Ended::Drop(Drop::Retry(Duration::from_secs(30))) } else { fail(format!("the relay answered {}", res.status())) });
        }
        Err(e) => return Err(fail(format!("the relay handshake failed: {e}"))),
    };

    // the challenge, our answer, then `ready`
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if Instant::now() > deadline { return Err(fail("the relay never said ready".into())); }
        let msg = ws.read().map_err(|e| ended(&e, false))?;
        let Message::Text(text) = msg else { continue };
        let j: serde_json::Value = serde_json::from_str(text.as_str()).unwrap_or(serde_json::Value::Null);
        match j.get("t").and_then(|t| t.as_str()) {
            Some("challenge") => {
                let nonce = j.get("nonce").and_then(|n| n.as_str()).and_then(|n| STANDARD.decode(n).ok()).ok_or_else(|| fail("a challenge without a nonce".into()))?;
                let sig = key.sign(&challenge_message(&nonce));
                let mut auth = serde_json::json!({ "t": "auth", "sig": STANDARD.encode(sig.to_bytes()) });
                if let Some(t) = r.ticket.as_deref().filter(|t| !t.is_empty()) { auth["ticket"] = t.into(); }
                ws.send(Message::text(auth.to_string())).map_err(|e| ended(&e, false))?;
            }
            Some("ready") => break,
            Some("error") => {
                let reason = j.get("reason").and_then(|r| r.as_str()).unwrap_or("?");
                return Err(match judge_refusal(reason) { Some(d) => Ended::Drop(d), None => fail(format!("the relay refused: {reason}")) });
            }
            _ => {}
        }
    }
    log("relay: holding the room");
    let _ = tcp_of(&ws).set_read_timeout(Some(Duration::from_secs(1)));
    let mut last_rx = Instant::now();
    let mut last_ping = Instant::now() - PING_EVERY;
    loop {
        if last_ping.elapsed() >= PING_EVERY {
            ws.send(Message::binary(ping_frame())).map_err(|e| ended(&e, true))?;
            last_ping = Instant::now();
        }
        match ws.read() {
            Ok(Message::Binary(b)) => {
                last_rx = Instant::now();
                if b.first() == Some(&FRAME_OPEN) {
                    let from = String::from_utf8_lossy(&b[5.min(b.len())..]).to_string();
                    return Ok(format!("a phone joined through Labib Connect{}", if from.is_empty() { String::new() } else { format!(" from {from}") }));
                }
            }
            Ok(Message::Close(frame)) => {
                let (code, reason) = frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((1005, String::new()));
                return Err(Ended::Drop(judge_close(code, &reason, 0)));
            }
            Ok(_) => last_rx = Instant::now(),
            Err(WsError::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(e) => return Err(ended(&e, true)),
        }
        if last_rx.elapsed() >= SILENT_MAX { return Err(Ended::Failed("the relay went silent".into(), true)); }
    }
}

fn ended(e: &WsError, up: bool) -> Ended {
    if let WsError::Protocol(_) | WsError::ConnectionClosed | WsError::AlreadyClosed = e {
        return Ended::Failed(format!("the relay closed the socket ({e})"), up);
    }
    Ended::Failed(e.to_string(), up)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Verifier, VerifyingKey};

    #[test]
    fn reads_close_codes_as_connect_ts_does() {
        assert_eq!(judge_close(4009, "replaced", 0), Drop::Replaced);
        assert_eq!(judge_close(4011, "ticket_required", 0), Drop::NeedsPass);
        assert_eq!(judge_close(4008, "", 0), Drop::Retry(Duration::from_secs(300)));
        assert_eq!(judge_close(4029, "", 0), Drop::Retry(Duration::from_secs(30)));
        assert_eq!(judge_close(1012, "restart 40", 0), Drop::Retry(Duration::from_secs(40)));
        assert_eq!(judge_close(1006, "", 3), Drop::Retry(Duration::from_secs(8)));
        assert_eq!(judge_refusal("ticket_required"), Some(Drop::NeedsPass));
        assert_eq!(judge_refusal("bad_signature"), None);
    }

    #[test]
    fn signs_the_challenge_with_the_context() {
        let seed = [7u8; 32];
        let key = signing_key(&URL_SAFE_NO_PAD.encode(seed)).unwrap();
        let nonce = [1u8, 2, 3];
        let sig = key.sign(&challenge_message(&nonce));
        let public = VerifyingKey::from_bytes(&key.verifying_key().to_bytes()).unwrap();
        let mut expected = b"appubot-connect-host-v1\n".to_vec();
        expected.extend_from_slice(&nonce);
        assert!(public.verify(&expected, &sig).is_ok());
        assert!(signing_key("short").is_err());
    }

    #[test]
    fn ping_frames_are_type_4_on_stream_0() {
        let f = ping_frame();
        assert_eq!(&f[..5], &[4, 0, 0, 0, 0]);
        assert_eq!(f.len(), 13);
    }
}
