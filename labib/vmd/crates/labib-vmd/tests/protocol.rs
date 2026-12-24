// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The JSON-RPC server against the fake hypervisor, in process: framing,
//! errors, the whole life of the computer, screens and their frames, input
//! and who drives, files, and the door's approval round trip.

#![cfg(unix)]

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use labib_vmd::rpc::Out;
use labib_vmd::server::Server;
use labib_vmd::{Config, build, serve};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

struct Client {
    to_server: UnixStream,
    lines: Receiver<Value>,
    /// Notifications and answers read while waiting for something else.
    backlog: Mutex<Vec<Value>>,
    next: Mutex<u64>,
    shut: Arc<AtomicBool>,
    _tmp: Option<tempfile::TempDir>,
}

fn start(config: Config, tmp: Option<tempfile::TempDir>) -> Client {
    let (computer, info, settings_path) = build(&config).unwrap();
    let (client_w, server_r) = UnixStream::pair().unwrap();
    let (server_w, client_r) = UnixStream::pair().unwrap();
    let out = Out::new(Box::new(server_w));
    let server = Server::new(computer, out.clone(), Some(settings_path), info, config.door_wait);
    let shut = Arc::new(AtomicBool::new(false));
    {
        let shut = shut.clone();
        std::thread::spawn(move || {
            let _ = serve(
                BufReader::new(server_r),
                out,
                server,
                Arc::new(move || shut.store(true, Ordering::SeqCst)),
            );
        });
    }
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        for line in BufReader::new(client_r).lines() {
            let Ok(line) = line else { return };
            if tx.send(serde_json::from_str::<Value>(&line).expect("stdout is JSON")).is_err() {
                return;
            }
        }
    });
    Client {
        to_server: client_w,
        lines: rx,
        backlog: Mutex::new(Vec::new()),
        next: Mutex::new(1),
        shut,
        _tmp: tmp,
    }
}

fn fake_config(data: &Path) -> Config {
    let mut c = Config::new(data.to_path_buf());
    c.fake = true;
    c.fake_boot = Duration::from_millis(50);
    c
}

fn fake_client() -> Client {
    let tmp = tempfile::tempdir().unwrap();
    let data = std::fs::canonicalize(tmp.path()).unwrap();
    start(fake_config(&data), Some(tmp))
}

impl Client {
    fn send_raw(&self, text: &str) {
        (&self.to_server).write_all(text.as_bytes()).unwrap();
        (&self.to_server).write_all(b"\n").unwrap();
    }

    fn send(&self, method: &str, params: Value) -> u64 {
        let id = {
            let mut n = self.next.lock().unwrap();
            *n += 1;
            *n
        };
        self.send_raw(&json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}).to_string());
        id
    }

    /// The next message matching `want`, keeping the others.
    fn wait_for(&self, want: impl Fn(&Value) -> bool) -> Value {
        {
            let mut b = self.backlog.lock().unwrap();
            if let Some(i) = b.iter().position(|v| want(v)) {
                return b.remove(i);
            }
        }
        loop {
            let v = self
                .lines
                .recv_timeout(Duration::from_secs(20))
                .expect("a message in time");
            if want(&v) {
                return v;
            }
            self.backlog.lock().unwrap().push(v);
        }
    }

    fn call_raw(&self, method: &str, params: Value) -> Value {
        let id = self.send(method, params);
        self.wait_for(|v| v["id"] == json!(id))
    }

    fn call(&self, method: &str, params: Value) -> Value {
        let r = self.call_raw(method, params);
        assert!(r.get("error").is_none(), "{method}: {r}");
        r["result"].clone()
    }

    fn error(&self, method: &str, params: Value) -> Value {
        let r = self.call_raw(method, params);
        assert!(r.get("result").is_none(), "{method} should fail: {r}");
        r["error"].clone()
    }

    fn notification(&self, method: &str) -> Value {
        self.wait_for(|v| v["method"] == json!(method) && v.get("id").is_none())["params"].clone()
    }

    fn notifications_seen(&self, method: &str) -> Vec<Value> {
        self.backlog
            .lock()
            .unwrap()
            .iter()
            .filter(|v| v["method"] == json!(method))
            .map(|v| v["params"].clone())
            .collect()
    }
}

fn echo_server() -> u16 {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        use std::io::Read;
        for c in server.incoming() {
            let Ok(mut c) = c else { continue };
            let mut b = [0u8; 4];
            if c.read_exact(&mut b).is_ok() {
                let _ = c.write_all(b"pong");
            }
        }
    });
    port
}

fn decode_shot(shot: &Value) -> image::RgbImage {
    let bytes = B64.decode(shot["data"].as_str().unwrap()).unwrap();
    image::load_from_memory(&bytes).unwrap().to_rgb8()
}

#[test]
fn framing_and_errors_follow_the_plugin_contract() {
    let c = fake_client();
    let hello = c.call("hello", Value::Null);
    assert_eq!(hello["name"], "labib-vmd");
    assert_eq!(hello["protocol_version"], "1");
    assert_eq!(hello["hypervisor"], "fake");
    assert!(hello["methods"].as_array().unwrap().iter().any(|m| m == "screen.frames"));
    // Unknown method, bad params, bad JSON, not JSON-RPC.
    assert_eq!(c.error("nope", json!({}))["code"], -32601);
    assert_eq!(c.error("screen.shot", json!({"quality": "high"}))["code"], -32602);
    c.send_raw("{not json");
    let parse = c.wait_for(|v| v["error"]["code"] == json!(-32700));
    assert_eq!(parse["id"], Value::Null);
    c.send_raw(&json!({"id": 99, "method": "hello"}).to_string());
    let bad = c.wait_for(|v| v["id"] == json!(99));
    assert_eq!(bad["error"]["code"], -32600);
    // A line over 1 MiB is refused, and the next one still works.
    c.send_raw(&"x".repeat(1_100_000));
    c.wait_for(|v| v["error"]["code"] == json!(-32600));
    assert_eq!(c.call("hello", json!({}))["name"], "labib-vmd");
    // Before the set-up.
    let status = c.call("status", json!({}));
    assert_eq!(status["status"], "not_set_up");
    assert_eq!(status["set_up"], false);
    assert_eq!(status["hypervisor"], "fake");
    assert_eq!(status["plan"]["hosts"][0], "deb.debian.org");
    let e = c.error("start", json!({}));
    assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32001), json!("not_set_up")));
    let e = c.error("screen.open", json!({"screen": "a"}));
    assert_eq!(e["data"]["kind"], "not_set_up");
    // A screen that was never opened.
    let e = c.error("screen.shot", json!({"screen": "a"}));
    assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32003), json!("screen_not_open")));
}

#[test]
fn the_computer_lives_from_set_up_to_removal() {
    let c = fake_client();
    c.call("setup", json!({}));
    // Progress came as notifications, and every change of status.
    c.wait_for(|v| v["method"] == json!("status.changed") && v["params"]["status"] == json!("running"));
    let steps: Vec<String> = c
        .notifications_seen("setup.progress")
        .iter()
        .map(|p| p["step"].as_str().unwrap().to_string())
        .collect();
    for step in ["download", "disk", "first_boot", "desktop"] {
        assert!(steps.iter().any(|s| s == step), "{step} in {steps:?}");
    }
    let changes = c.notifications_seen("status.changed");
    assert!(changes.iter().any(|s| s["status"] == "setting_up"));
    let status = c.call("status", json!({}));
    assert_eq!((status["status"].clone(), status["set_up"].clone()), (json!("running"), json!(true)));
    // Sleep and wake.
    c.call("sleep", json!({}));
    assert_eq!(c.call("status", json!({}))["status"], "asleep");
    c.call("files.list", json!({"path": "/workspace"}));
    assert_eq!(c.call("status", json!({}))["status"], "running");
    c.call("stop", json!({}));
    assert_eq!(c.call("status", json!({}))["status"], "off");
    c.call("start", json!({}));
    assert_eq!(c.call("status", json!({}))["status"], "running");
    // Settings: merged, kept in range, saved.
    let s = c.call("settings.set", json!({"cpus": 99, "sleep_after_min": null}));
    assert_eq!(s["cpus"], 16);
    assert_eq!(s["sleep_after_min"], Value::Null);
    assert_eq!(c.call("settings.get", json!({}))["memory_mib"], 4096);
    // Turned off: stops, and refuses to start.
    c.call("settings.set", json!({"on": false}));
    let e = c.error("run", json!({"command": "true"}));
    assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32002), json!("turned_off")));
    c.call("remove", json!({}));
    assert_eq!(c.call("status", json!({}))["status"], "not_set_up");
}

#[test]
fn settings_are_kept_between_runs() {
    let tmp = tempfile::tempdir().unwrap();
    let data = std::fs::canonicalize(tmp.path()).unwrap();
    let c = start(fake_config(&data), None);
    c.call("settings.set", json!({"memory_mib": 8192}));
    drop(c);
    let c = start(fake_config(&data), None);
    assert_eq!(c.call("settings.get", json!({}))["memory_mib"], 8192);
}

#[test]
fn screens_give_shots_frames_and_take_input_until_the_person_drives() {
    let c = fake_client();
    c.call("setup", json!({}));
    let open = c.call("screen.open", json!({"screen": "agent-1"}));
    assert_eq!((open["width"].clone(), open["height"].clone()), (json!(1280), json!(800)));
    assert_eq!(open["driver"], "agent");
    let b = c.call("screen.open", json!({"screen": "agent-2"}));
    assert_ne!(open["display"], b["display"]);
    assert_eq!(c.call("status", json!({}))["screens"], json!(["agent-1", "agent-2"]));
    // A shot: JPEG, shrunk when asked; the pattern's colours survive.
    let shot = c.call("screen.shot", json!({"screen": "agent-1"}));
    assert_eq!((shot["format"].clone(), shot["mime"].clone()), (json!("jpeg"), json!("image/jpeg")));
    assert_eq!(shot["screen_width"], 1280);
    let img = decode_shot(&shot);
    assert_eq!(img.dimensions(), (1280, 800));
    let near = |p: &image::Rgb<u8>, want: [u8; 3]| p.0.iter().zip(want).all(|(a, b)| (i32::from(*a) - i32::from(b)).abs() < 24);
    assert!(near(img.get_pixel(10, 10), [30, 60, 200]), "{:?}", img.get_pixel(10, 10));
    let small = c.call("screen.shot", json!({"screen": "agent-1", "max_width": 640, "format": "png"}));
    assert_eq!((small["width"].clone(), small["height"].clone()), (json!(640), json!(400)));
    assert_eq!(&B64.decode(small["data"].as_str().unwrap()).unwrap()[..4], b"\x89PNG");
    // `after` the picture's own number: nothing new, even after a few of
    // the client's asks (one every 33 ms) on a screen that did not change.
    let seq = shot["seq"].as_u64().unwrap();
    std::thread::sleep(Duration::from_millis(200));
    let same = c.call("screen.shot", json!({"screen": "agent-1", "after": seq}));
    assert_eq!(same["unchanged"], true, "after {seq}: seq {}", same["seq"]);
    // A subscription: pictures come as notifications, again after a change.
    let sub = c.call("screen.frames", json!({"screen": "agent-1", "fps": 30, "quality": 50}));
    assert_eq!(sub["subscribed"], true);
    let first = c.notification("screen.frame");
    assert_eq!((first["screen"].clone(), first["width"].clone()), (json!("agent-1"), json!(1280)));
    c.call("input", json!({"screen": "agent-1", "kind": "click", "x": 100, "y": 120}));
    let mut painted = false;
    for _ in 0..40 {
        let frame = c.notification("screen.frame");
        let img = image::load_from_memory(&B64.decode(frame["data"].as_str().unwrap()).unwrap())
            .unwrap()
            .to_rgb8();
        if near(img.get_pixel(103, 123), [255, 0, 0]) {
            painted = true;
            break;
        }
    }
    assert!(painted, "the click shows in a later frame");
    c.call("screen.frames", json!({"screen": "agent-1", "enable": false}));
    // Input of every kind.
    for input in [
        json!({"kind": "double_click", "x": 5, "y": 5}),
        json!({"kind": "right_click", "x": 5, "y": 5}),
        json!({"kind": "move", "x": 5, "y": 5}),
        json!({"kind": "drag", "x": 5, "y": 5, "to_x": 50, "to_y": 50}),
        json!({"kind": "scroll", "x": 5, "y": 5, "direction": "up", "steps": 2}),
        json!({"kind": "key", "combo": "ctrl+alt+t"}),
        json!({"kind": "type", "text": "مرحبا hello"}),
    ] {
        let mut p = input.clone();
        p["screen"] = json!("agent-1");
        p["settle_ms"] = json!(0);
        c.call("input", p);
    }
    let e = c.error("input", json!({"screen": "agent-1", "kind": "click", "x": 9999, "y": 1}));
    assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32602), json!("outside")));
    assert_eq!(c.error("input", json!({"screen": "agent-1", "kind": "key", "combo": "hyper+q"}))["data"]["kind"], "unknown_key");
    assert_eq!(c.error("input", json!({"screen": "agent-1", "kind": "click", "x": 1}))["code"], -32602);
    assert_eq!(c.error("input", json!({"screen": "agent-1", "kind": "wiggle"}))["code"], -32602);
    // The person takes the controls of agent-1 only.
    assert_eq!(c.call("screen.control", json!({"screen": "agent-1", "driver": "person"}))["driver"], "person");
    assert_eq!(c.notification("screen.driver")["driver"], "person");
    let e = c.error("input", json!({"screen": "agent-1", "kind": "move", "x": 1, "y": 1}));
    assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32002), json!("person_drives")));
    c.call("input", json!({"screen": "agent-2", "kind": "move", "x": 1, "y": 1}));
    c.call("input", json!({"screen": "agent-1", "who": "person", "kind": "pointer", "x": 300, "y": 300, "buttons": 1}));
    c.call("input", json!({"screen": "agent-1", "who": "person", "kind": "keysym", "keysym": 65, "down": true}));
    let e = c.error("input", json!({"screen": "agent-2", "who": "person", "kind": "move", "x": 1, "y": 1}));
    assert_eq!(e["data"]["kind"], "agent_drives");
    // A shot asks nothing, whoever drives.
    c.call("screen.shot", json!({"screen": "agent-1"}));
    c.call("screen.control", json!({"screen": "agent-1", "driver": "agent"}));
    c.call("input", json!({"screen": "agent-1", "kind": "move", "x": 1, "y": 1}));
    // Close one.
    c.call("screen.close", json!({"screen": "agent-2"}));
    assert_eq!(c.call("status", json!({}))["screens"], json!(["agent-1"]));
    // Stopping the machine ends the screens, with a notification for a
    // subscribed one.
    c.call("screen.frames", json!({"screen": "agent-1", "fps": 5}));
    c.call("stop", json!({}));
    let ended = c.notification("screen.ended");
    assert_eq!(ended["screen"], "agent-1");
}

#[test]
fn commands_and_files() {
    let c = fake_client();
    c.call("setup", json!({}));
    let ran = c.call("run", json!({"command": "ls /workspace"}));
    assert_eq!(ran["exit_code"], 0);
    assert!(ran["stdout"].as_str().unwrap().contains("fake ran: ls /workspace"));
    // A command on a screen carries its display.
    let open = c.call("screen.open", json!({"screen": "s"}));
    let ran = c.call("run", json!({"command": "xclock", "screen": "s"}));
    assert!(ran["stdout"].as_str().unwrap().contains(&format!("display Some({})", open["display"])));
    assert_eq!(c.error("run", json!({"command": "x", "screen": "nope"}))["data"]["kind"], "screen_not_open");
    // Files inline.
    let data = B64.encode("שלום hello");
    assert_eq!(c.call("files.write", json!({"path": "/workspace/a.txt", "data": data}))["size"], 14);
    let read = c.call("files.read", json!({"path": "/workspace/a.txt"}));
    assert_eq!(B64.decode(read["data"].as_str().unwrap()).unwrap(), "שלום hello".as_bytes());
    assert_eq!(read["truncated"], false);
    let part = c.call("files.read", json!({"path": "/workspace/a.txt", "max": 4}));
    assert_eq!((part["size"].clone(), part["truncated"].clone()), (json!(14), json!(true)));
    let list = c.call("files.list", json!({"path": "/workspace"}));
    assert_eq!(list["entries"][0]["name"], "a.txt");
    assert_eq!(list["entries"][0]["size"], 14);
    assert_eq!(c.error("files.read", json!({"path": "/etc/passwd"}))["data"]["kind"], "machine");
    assert_eq!(c.error("files.write", json!({"path": "/workspace/b", "data": "***"}))["code"], -32602);
    // Files by path on the person's computer.
    let tmp = tempfile::tempdir().unwrap();
    let from = tmp.path().join("in.bin");
    std::fs::write(&from, vec![7u8; 3 * 1024 * 1024]).unwrap();
    assert_eq!(
        c.call("files.copy_in", json!({"from": from, "to": "/workspace/big.bin"}))["size"],
        3 * 1024 * 1024
    );
    let to = tmp.path().join("out.bin");
    c.call("files.copy_out", json!({"from": "/workspace/big.bin", "to": to}));
    assert_eq!(std::fs::read(&to).unwrap().len(), 3 * 1024 * 1024);
    assert!(c.error("files.copy_out", json!({"from": "/workspace/big.bin", "to": tmp.path().join("small"), "max": 10}))["message"].as_str().unwrap().contains("more than"));
    // Inline reads are capped to fit a line: a 3 MiB file comes in pieces.
    let big = c.call("files.read", json!({"path": "/workspace/big.bin", "max": 100_000_000}));
    assert_eq!(big["truncated"], true);
    assert!(big["data"].as_str().unwrap().len() < 1_000_000);
}

#[test]
fn the_door_asks_the_app_and_waits_for_its_answer() {
    let port = echo_server();
    let c = fake_client();
    c.call("setup", json!({}));
    // The app allows: the request comes as a notification, door.decide
    // answers it, and the command goes through.
    let run = c.send("run", json!({"command": format!("door localhost {port}")}));
    let asked = c.notification("door.request");
    assert_eq!((asked["host"].clone(), asked["port"].clone()), (json!("localhost"), json!(port)));
    assert_eq!((asked["local"].clone(), asked["setup"].clone()), (json!(true), json!(false)));
    c.call("door.decide", json!({"id": asked["id"], "allow": true}));
    let done = c.wait_for(|v| v["id"] == json!(run));
    assert_eq!(done["result"]["stdout"], "ready: pong");
    // An answer for nothing is an error.
    assert_eq!(c.error("door.decide", json!({"id": asked["id"], "allow": true}))["data"]["kind"], "unknown_request");
    // The person says no, with a reason.
    let run = c.send("run", json!({"command": "door 127.0.0.1 9"}));
    let asked = c.notification("door.request");
    assert_eq!(asked["host"], "127.0.0.1");
    c.call("door.decide", json!({"id": asked["id"], "allow": false, "reason": "not today"}));
    assert_eq!(c.wait_for(|v| v["id"] == json!(run))["result"]["stdout"], "refused: not today");
}

#[test]
fn a_door_request_nobody_answers_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let data = std::fs::canonicalize(tmp.path()).unwrap();
    let mut config = fake_config(&data);
    config.door_wait = Duration::from_millis(300);
    let c = start(config, Some(tmp));
    c.call("setup", json!({}));
    let ran = c.call("run", json!({"command": "door localhost 9"}));
    assert_eq!(ran["stdout"], "refused: no answer came in time");
}

#[test]
fn set_up_reaches_its_mirror_through_the_door_and_waits_for_the_person() {
    let port = echo_server();
    let tmp = tempfile::tempdir().unwrap();
    let data = std::fs::canonicalize(tmp.path()).unwrap();
    let mut config = fake_config(&data);
    config.fake_mirror = Some(("localhost".into(), port));
    let c = start(config, Some(tmp));
    let setup = c.send("setup", json!({}));
    let asked = c.notification("door.request");
    assert_eq!(asked["setup"], true);
    c.call("door.decide", json!({"id": asked["id"], "allow": true}));
    let done = c.wait_for(|v| v["id"] == json!(setup));
    assert!(done.get("error").is_none(), "{done}");
    assert_eq!(c.call("status", json!({}))["set_up"], true);
}

#[test]
fn shutdown_stops_the_machine_and_asks_the_program_to_end() {
    let c = fake_client();
    c.call("setup", json!({}));
    c.call("shutdown", json!({}));
    for _ in 0..100 {
        if c.shut.load(Ordering::SeqCst) {
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(c.shut.load(Ordering::SeqCst));
    // The machine is off.
    assert_eq!(c.call("status", json!({}))["status"], "off");
}

// (KVM is Linux: a Mac has its own hypervisor, which labib-vm tests)
#[cfg(target_os = "linux")]
#[test]
fn without_kvm_the_computer_says_so_cleanly() {
    if Path::new("/dev/kvm").exists() {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let data = std::fs::canonicalize(tmp.path()).unwrap();
    let c = start(Config::new(data), Some(tmp));
    assert_eq!(c.call("hello", json!({}))["hypervisor"], "cloud-hypervisor");
    let status = c.call("status", json!({}));
    assert_eq!(status["status"], "not_available");
    assert_eq!(status["unavailable"], "no_kvm");
    assert!(status["reason"].as_str().unwrap().contains("KVM"));
    for method in ["setup", "start"] {
        let e = c.error(method, json!({}));
        assert_eq!((e["code"].clone(), e["data"]["kind"].clone()), (json!(-32003), json!("no_kvm")), "{method}");
    }
}
