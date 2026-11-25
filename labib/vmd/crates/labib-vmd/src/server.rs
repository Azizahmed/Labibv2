// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The methods of `labib-vmd` (see `labib/vmd/README.md` for the protocol)
//! and the notifications it sends, over a [`Computer`].

use crate::encode::{self, Format, Options};
use crate::rpc::{Out, RpcError, codes};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use labib_vm::{
    Button, Computer, DoorGate, DoorRequest, Driver, Error, Input, InputError, Screen, Settings,
    Status, Unavailable, Verdict,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const PROTOCOL_VERSION: &str = "1";

/// The most bytes a file travels inline in one message (base64 of it plus
/// the framing stays under the 1 MiB line).
pub const MAX_INLINE: usize = 700 * 1024;

/// How long a door request waits for the app's answer before it is refused.
pub const DOOR_WAIT: Duration = Duration::from_secs(120);

/// What the server says about itself in `hello`.
#[derive(Clone, Debug)]
pub struct Info {
    pub hypervisor: &'static str,
    pub fake: bool,
}

/// Asks the app, through `door.request` notifications and `door.decide`
/// requests, whether the machine may reach a host.
pub struct RpcGate {
    out: Out,
    next: AtomicU64,
    pending: Mutex<HashMap<u64, Sender<Verdict>>>,
    wait: Duration,
}

impl RpcGate {
    fn new(out: Out, wait: Duration) -> Self {
        Self {
            out,
            next: AtomicU64::new(1),
            pending: Mutex::new(HashMap::new()),
            wait,
        }
    }

    fn decide_pending(&self, id: u64, verdict: Verdict) -> bool {
        let tx = self.pending.lock().ok().and_then(|mut p| p.remove(&id));
        match tx {
            Some(tx) => tx.send(verdict).is_ok(),
            None => false,
        }
    }
}

impl DoorGate for RpcGate {
    fn decide(&self, request: &DoorRequest) -> Verdict {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = channel();
        if let Ok(mut p) = self.pending.lock() {
            p.insert(id, tx);
        }
        let sent = self.out.notify(
            "door.request",
            json!({
                "id": id,
                "host": request.host,
                "port": request.port,
                "local": request.local,
                "setup": request.setup,
            }),
        );
        let verdict = match sent {
            Err(_) => Verdict::Deny {
                reason: "Labib could not ask".into(),
            },
            Ok(()) => rx.recv_timeout(self.wait).unwrap_or(Verdict::Deny {
                reason: "no answer came in time".into(),
            }),
        };
        if let Ok(mut p) = self.pending.lock() {
            p.remove(&id);
        }
        verdict
    }
}

pub struct Server {
    computer: Arc<Computer>,
    out: Out,
    gate: Arc<RpcGate>,
    subs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    settings_path: Option<PathBuf>,
    info: Info,
}

fn unavailable_kind(u: &Unavailable) -> &'static str {
    u.kind()
}

/// An error of the computer as a JSON-RPC error.
pub fn rpc_error(e: Error) -> RpcError {
    let message = e.to_string();
    match e {
        Error::NotSetUp => RpcError::new(codes::NEEDS_INSTALL, message).kind("not_set_up"),
        Error::NotAvailable(u) => {
            let code = match u {
                Unavailable::Missing(_) => codes::NEEDS_INSTALL,
                _ => codes::UNAVAILABLE,
            };
            RpcError::new(code, message).kind(unavailable_kind(&u))
        }
        Error::TurnedOff => RpcError::new(codes::REFUSED, message).kind("turned_off"),
        Error::SettingUp => RpcError::new(codes::UNAVAILABLE, message).kind("setting_up"),
        Error::Stopped(_) => RpcError::new(codes::UNAVAILABLE, message).kind("stopped"),
        Error::Machine(_) => RpcError::new(codes::UNAVAILABLE, message).kind("machine"),
        Error::Link(_) => RpcError::new(codes::UNAVAILABLE, message).kind("link"),
        Error::Image(_) => RpcError::new(codes::UNAVAILABLE, message).kind("image"),
        Error::Input(i) => input_error(i),
        Error::Io(_) => RpcError::new(codes::INTERNAL_ERROR, message).kind("io"),
    }
}

fn input_error(e: InputError) -> RpcError {
    let message = e.to_string();
    match e {
        InputError::PersonDrives => RpcError::new(codes::REFUSED, message).kind("person_drives"),
        InputError::AgentDrives => RpcError::new(codes::REFUSED, message).kind("agent_drives"),
        InputError::Outside { width, height } => RpcError::invalid_params(message)
            .kind("outside")
            .data(json!({ "width": width, "height": height })),
        InputError::UnknownKey => RpcError::invalid_params(message).kind("unknown_key"),
        InputError::Ended(_) => RpcError::new(codes::UNAVAILABLE, message).kind("screen_ended"),
    }
}

fn params<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T, RpcError> {
    let value = if value.is_null() { json!({}) } else { value };
    serde_json::from_value(value).map_err(|e| RpcError::invalid_params(e.to_string()))
}

#[derive(Deserialize)]
struct ScreenParam {
    screen: String,
}

#[derive(Deserialize)]
struct ShotParams {
    screen: String,
    max_width: Option<u32>,
    quality: Option<u8>,
    format: Option<String>,
    /// Only a picture newer than this sequence number; else `unchanged`.
    after: Option<u64>,
}

#[derive(Deserialize)]
struct FramesParams {
    screen: String,
    enable: Option<bool>,
    fps: Option<u32>,
    max_width: Option<u32>,
    quality: Option<u8>,
    format: Option<String>,
}

#[derive(Deserialize)]
struct ControlParams {
    screen: String,
    driver: String,
}

#[derive(Deserialize)]
struct InputParams {
    screen: String,
    who: Option<String>,
    kind: String,
    x: Option<u32>,
    y: Option<u32>,
    to_x: Option<u32>,
    to_y: Option<u32>,
    button: Option<String>,
    buttons: Option<u8>,
    direction: Option<String>,
    steps: Option<u32>,
    combo: Option<String>,
    text: Option<String>,
    keysym: Option<u32>,
    down: Option<bool>,
    /// Wait up to this long for the picture to change before answering
    /// (default 400 ms for an agent's input, none for a person's).
    settle_ms: Option<u64>,
}

#[derive(Deserialize)]
struct RunParams {
    command: String,
    timeout_s: Option<u32>,
    screen: Option<String>,
}

#[derive(Deserialize)]
struct PathParam {
    path: String,
}

#[derive(Deserialize)]
struct ReadParams {
    path: String,
    max: Option<usize>,
}

#[derive(Deserialize)]
struct WriteParams {
    path: String,
    /// Base64.
    data: String,
}

#[derive(Deserialize)]
struct CopyInParams {
    from: PathBuf,
    to: String,
}

#[derive(Deserialize)]
struct CopyOutParams {
    from: String,
    to: PathBuf,
    max: Option<u64>,
}

#[derive(Deserialize)]
struct DecideParams {
    id: u64,
    allow: bool,
    reason: Option<String>,
}

const MAX_TYPED: usize = 10_000;

impl Server {
    /// A server over `computer`, writing its notifications to `out`.
    /// Settings changes are kept in `settings_path` when given.
    pub fn new(
        computer: Arc<Computer>,
        out: Out,
        settings_path: Option<PathBuf>,
        info: Info,
        door_wait: Duration,
    ) -> Arc<Server> {
        let gate = Arc::new(RpcGate::new(out.clone(), door_wait));
        computer.set_gate(gate.clone());
        let server = Arc::new(Server {
            computer,
            out,
            gate,
            subs: Mutex::new(HashMap::new()),
            settings_path,
            info,
        });
        // Every change of status goes to the app.
        let rx = server.computer.watch();
        let out = server.out.clone();
        let _ = std::thread::Builder::new()
            .name("labib-vmd-status".into())
            .spawn(move || {
                for status in rx {
                    let value = serde_json::to_value(&status).unwrap_or(Value::Null);
                    if out.notify("status.changed", value).is_err() {
                        return;
                    }
                    if let Status::SettingUp { step, done, total } = status {
                        let progress = json!({ "step": step, "done": done, "total": total });
                        if out.notify("setup.progress", progress).is_err() {
                            return;
                        }
                    }
                }
            });
        server
    }

    /// Stops the machine and every frame subscription (the app is gone or
    /// said `shutdown`).
    pub fn close(&self) {
        if let Ok(mut subs) = self.subs.lock() {
            for (_, stop) in subs.drain() {
                stop.store(true, Ordering::SeqCst);
            }
        }
        let _ = self.computer.stop();
    }

    /// Answers one request.
    pub fn handle(self: &Arc<Self>, method: &str, value: Value) -> Result<Value, RpcError> {
        match method {
            "hello" => Ok(json!({
                "name": "labib-vmd",
                "version": env!("CARGO_PKG_VERSION"),
                "protocol_version": PROTOCOL_VERSION,
                "hypervisor": self.info.hypervisor,
                "fake": self.info.fake,
                "methods": METHODS,
            })),
            "status" => Ok(self.status()),
            "setup" => {
                self.computer.set_up().map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "setup.cancel" => {
                self.computer.cancel_set_up();
                Ok(json!({ "ok": true }))
            }
            "start" => {
                self.computer.start().map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "sleep" => {
                self.computer.sleep().map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "stop" => {
                // The screens end with the machine; a subscribed one says so
                // with `screen.ended`.
                self.computer.stop().map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "remove" => {
                self.computer.stop().map_err(rpc_error)?;
                self.computer.remove().map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "settings.get" => Ok(serde_json::to_value(self.computer.settings()).unwrap_or_default()),
            "settings.set" => self.set_settings(value),
            "screen.open" => self.screen_open(params(value)?),
            "screen.close" => {
                let p: ScreenParam = params(value)?;
                self.stop_subscription(&p.screen);
                self.computer.close_screen(&p.screen).map_err(rpc_error)?;
                Ok(json!({ "ok": true }))
            }
            "screen.shot" => self.screen_shot(params(value)?),
            "screen.frames" => self.screen_frames(params(value)?),
            "screen.control" => self.screen_control(params(value)?),
            "input" => self.input(params(value)?),
            "run" => {
                let p: RunParams = params(value)?;
                let display = match &p.screen {
                    Some(id) => Some(
                        self.computer
                            .display_of(id)
                            .ok_or_else(|| not_open(id))?,
                    ),
                    None => None,
                };
                let ran = self
                    .computer
                    .run(&p.command, p.timeout_s.unwrap_or(60), display)
                    .map_err(rpc_error)?;
                Ok(serde_json::to_value(ran).unwrap_or_default())
            }
            "files.list" => {
                let p: PathParam = params(value)?;
                let listing = self.computer.list(&p.path).map_err(rpc_error)?;
                let entries: Vec<Value> = listing
                    .entries
                    .iter()
                    .map(|e| {
                        json!({
                            "name": e.name, "dir": e.dir, "size": e.size,
                            "modified": e.modified, "link": e.link,
                        })
                    })
                    .collect();
                Ok(json!({ "entries": entries, "cut": listing.cut }))
            }
            "files.read" => {
                let p: ReadParams = params(value)?;
                let max = p.max.unwrap_or(MAX_INLINE).min(MAX_INLINE);
                let (bytes, size) = self.computer.read(&p.path, max as u64).map_err(rpc_error)?;
                Ok(json!({
                    "size": size,
                    "data": B64.encode(&bytes),
                    "truncated": (bytes.len() as u64) < size,
                }))
            }
            "files.write" => {
                let p: WriteParams = params(value)?;
                let bytes = B64
                    .decode(p.data.as_bytes())
                    .map_err(|e| RpcError::invalid_params(format!("data is not base64: {e}")))?;
                if bytes.len() > MAX_INLINE {
                    return Err(RpcError::invalid_params(
                        "too big for one message: use files.copy_in",
                    )
                    .kind("too_big"));
                }
                let size = self.computer.write(&p.path, &bytes).map_err(rpc_error)?;
                Ok(json!({ "size": size }))
            }
            "files.copy_in" => {
                let p: CopyInParams = params(value)?;
                let size = self.computer.copy_in(&p.from, &p.to).map_err(rpc_error)?;
                Ok(json!({ "size": size }))
            }
            "files.copy_out" => {
                let p: CopyOutParams = params(value)?;
                let size = self
                    .computer
                    .copy_out(&p.from, &p.to, p.max.unwrap_or(2 << 30))
                    .map_err(rpc_error)?;
                Ok(json!({ "size": size }))
            }
            "door.decide" => {
                let p: DecideParams = params(value)?;
                let verdict = if p.allow {
                    Verdict::Allow
                } else {
                    Verdict::Deny {
                        reason: p
                            .reason
                            .map(|r| labib_vm::clean(&r, 200))
                            .filter(|r| !r.is_empty())
                            .unwrap_or_else(|| "the person said no".into()),
                    }
                };
                if self.gate.decide_pending(p.id, verdict) {
                    Ok(json!({ "ok": true }))
                } else {
                    Err(RpcError::invalid_params("no such request is waiting").kind("unknown_request"))
                }
            }
            _ => Err(RpcError::new(
                codes::METHOD_NOT_FOUND,
                format!("method not found: {method}"),
            )),
        }
    }

    fn status(&self) -> Value {
        let status = self.computer.status();
        let mut value = serde_json::to_value(&status).unwrap_or_else(|_| json!({}));
        let plan = self.computer.setup_plan();
        if let Value::Object(map) = &mut value {
            map.insert("set_up".into(), json!(self.computer.is_set_up()));
            map.insert("hypervisor".into(), json!(self.computer.hypervisor()));
            map.insert(
                "settings".into(),
                serde_json::to_value(self.computer.settings()).unwrap_or_default(),
            );
            map.insert(
                "plan".into(),
                json!({
                    "image": plan.image, "image_bytes": plan.image_bytes,
                    "packages": plan.packages, "hosts": plan.hosts,
                }),
            );
            map.insert("screens".into(), json!(self.computer.screens()));
            if let Some(u) = self.computer.unavailable() {
                map.insert("unavailable".into(), json!(unavailable_kind(&u)));
                // Nothing the person can do here makes it run: the app
                // offers the cloud computer instead (a Windows Home
                // computer, a Mac too old).
                map.insert("cloud_instead".into(), json!(u.cloud_instead()));
            }
        }
        value
    }

    fn set_settings(&self, value: Value) -> Result<Value, RpcError> {
        let mut current = serde_json::to_value(self.computer.settings()).unwrap_or_default();
        let (Value::Object(base), Value::Object(change)) = (&mut current, value) else {
            return Err(RpcError::invalid_params("settings are an object"));
        };
        for (k, v) in change {
            base.insert(k, v);
        }
        let settings: Settings =
            serde_json::from_value(current).map_err(|e| RpcError::invalid_params(e.to_string()))?;
        self.computer.set_settings(settings).map_err(rpc_error)?;
        let kept = self.computer.settings();
        if let Some(path) = &self.settings_path {
            let bytes = serde_json::to_vec_pretty(&kept).unwrap_or_default();
            labib_vm::write_atomic(path, &bytes).map_err(|e| {
                RpcError::new(codes::INTERNAL_ERROR, format!("settings were not kept: {e}"))
            })?;
        }
        Ok(serde_json::to_value(kept).unwrap_or_default())
    }

    fn open(&self, id: &str) -> Result<Arc<Screen>, RpcError> {
        self.computer.open_screen(id).ok_or_else(|| not_open(id))
    }

    fn screen_open(&self, p: ScreenParam) -> Result<Value, RpcError> {
        if p.screen.is_empty() || p.screen.len() > 128 {
            return Err(RpcError::invalid_params("a screen has a name of 1 to 128 characters"));
        }
        let screen = self.computer.screen(&p.screen).map_err(rpc_error)?;
        // The first picture says how big the screen is.
        let frame = screen.wait_frame(0, Duration::from_secs(10));
        Ok(json!({
            "screen": p.screen,
            "display": screen.display(),
            "width": frame.width,
            "height": frame.height,
            "driver": driver_name(screen.driver()),
        }))
    }

    fn screen_shot(&self, p: ShotParams) -> Result<Value, RpcError> {
        let screen = self.open(&p.screen)?;
        let options = options(p.format.as_deref(), p.quality, p.max_width)?;
        let frame = screen.frame();
        if let Some(after) = p.after {
            if frame.seq <= after && frame.seq > 0 {
                return Ok(json!({ "unchanged": true, "seq": frame.seq }));
            }
        }
        let encoded = encode::encode(&frame, &options)
            .map_err(|e| RpcError::new(codes::UNAVAILABLE, e).kind("no_picture"))?;
        Ok(frame_value(&p.screen, &frame, &encoded))
    }

    fn screen_frames(self: &Arc<Self>, p: FramesParams) -> Result<Value, RpcError> {
        if p.enable == Some(false) {
            self.stop_subscription(&p.screen);
            return Ok(json!({ "subscribed": false }));
        }
        let screen = self.open(&p.screen)?;
        let options = options(p.format.as_deref(), p.quality, p.max_width)?;
        let fps = p.fps.unwrap_or(8).clamp(1, 30);
        let stop = Arc::new(AtomicBool::new(false));
        if let Ok(mut subs) = self.subs.lock() {
            if let Some(old) = subs.insert(p.screen.clone(), stop.clone()) {
                old.store(true, Ordering::SeqCst);
            }
        }
        let server = self.clone();
        let id = p.screen.clone();
        std::thread::Builder::new()
            .name("labib-vmd-frames".into())
            .spawn(move || server.pump_frames(id, screen, options, fps, stop))
            .map_err(|e| RpcError::new(codes::INTERNAL_ERROR, e.to_string()))?;
        Ok(json!({ "subscribed": true, "fps": fps, "format": options.format.name() }))
    }

    fn stop_subscription(&self, id: &str) {
        if let Ok(mut subs) = self.subs.lock() {
            if let Some(stop) = subs.remove(id) {
                stop.store(true, Ordering::SeqCst);
            }
        }
    }

    /// Sends the screen's pictures as they change, at most `fps` a second.
    fn pump_frames(
        &self,
        id: String,
        screen: Arc<Screen>,
        options: Options,
        fps: u32,
        stop: Arc<AtomicBool>,
    ) {
        let gap = Duration::from_millis(1000 / u64::from(fps));
        let mut last_seq = 0u64;
        let mut last_sent: Option<Instant> = None;
        let mut reason = "stopped";
        while !stop.load(Ordering::SeqCst) {
            let frame = screen.wait_frame(last_seq, Duration::from_millis(250));
            if screen.ended() {
                reason = "ended";
                break;
            }
            if frame.seq <= last_seq || frame.width == 0 {
                continue;
            }
            if let Some(at) = last_sent {
                let wait = gap.saturating_sub(at.elapsed());
                if !wait.is_zero() {
                    std::thread::sleep(wait);
                }
            }
            // Whatever is newest now.
            let frame = screen.frame();
            last_seq = frame.seq;
            last_sent = Some(Instant::now());
            let Ok(encoded) = encode::encode(&frame, &options) else {
                continue;
            };
            if self
                .out
                .notify("screen.frame", frame_value(&id, &frame, &encoded))
                .is_err()
            {
                return;
            }
        }
        if let Ok(mut subs) = self.subs.lock() {
            if subs.get(&id).is_some_and(|s| Arc::ptr_eq(s, &stop)) {
                subs.remove(&id);
            }
        }
        if reason == "ended" {
            let _ = self
                .out
                .notify("screen.ended", json!({ "screen": id, "reason": "the screen's connection ended" }));
        }
    }

    fn screen_control(&self, p: ControlParams) -> Result<Value, RpcError> {
        let screen = self.open(&p.screen)?;
        match p.driver.as_str() {
            "person" => screen.take_control(),
            "agent" => screen.hand_back(),
            other => {
                return Err(RpcError::invalid_params(format!(
                    "driver is \"agent\" or \"person\", not \"{other}\""
                )));
            }
        }
        let driver = driver_name(screen.driver());
        let _ = self
            .out
            .notify("screen.driver", json!({ "screen": p.screen, "driver": driver }));
        Ok(json!({ "driver": driver }))
    }

    fn input(&self, p: InputParams) -> Result<Value, RpcError> {
        let screen = self.open(&p.screen)?;
        let who = match p.who.as_deref() {
            None | Some("agent") => Driver::Agent,
            Some("person") => Driver::Person,
            Some(other) => {
                return Err(RpcError::invalid_params(format!(
                    "who is \"agent\" or \"person\", not \"{other}\""
                )));
            }
        };
        let need = |v: Option<u32>, name: &str| {
            v.ok_or_else(|| RpcError::invalid_params(format!("{} needs {name}", p.kind)))
        };
        let button = |name: Option<&str>, default: Button| match name {
            None => Ok(default),
            Some("left") => Ok(Button::Left),
            Some("middle") => Ok(Button::Middle),
            Some("right") => Ok(Button::Right),
            Some(other) => Err(RpcError::invalid_params(format!("no button \"{other}\""))),
        };
        let input = match p.kind.as_str() {
            "click" | "double_click" | "right_click" | "middle_click" => {
                let default = match p.kind.as_str() {
                    "right_click" => Button::Right,
                    "middle_click" => Button::Middle,
                    _ => Button::Left,
                };
                Input::Click {
                    x: need(p.x, "x")?,
                    y: need(p.y, "y")?,
                    button: button(p.button.as_deref(), default)?,
                    times: if p.kind == "double_click" { 2 } else { 1 },
                }
            }
            "move" => Input::Move {
                x: need(p.x, "x")?,
                y: need(p.y, "y")?,
            },
            "pointer" => Input::Pointer {
                x: need(p.x, "x")?,
                y: need(p.y, "y")?,
                buttons: p.buttons.unwrap_or(0),
            },
            "drag" => Input::Drag {
                from: (need(p.x, "x")?, need(p.y, "y")?),
                to: (need(p.to_x, "to_x")?, need(p.to_y, "to_y")?),
            },
            "scroll" => Input::Scroll {
                x: need(p.x, "x")?,
                y: need(p.y, "y")?,
                up: match p.direction.as_deref() {
                    Some("up") => true,
                    None | Some("down") => false,
                    Some(other) => {
                        return Err(RpcError::invalid_params(format!(
                            "direction is \"up\" or \"down\", not \"{other}\""
                        )));
                    }
                },
                steps: p.steps.unwrap_or(3),
            },
            "key" => Input::Key {
                combo: p
                    .combo
                    .clone()
                    .ok_or_else(|| RpcError::invalid_params("key needs combo"))?,
            },
            "keysym" => Input::KeySym {
                keysym: need(p.keysym, "keysym")?,
                down: p.down.unwrap_or(true),
            },
            "type" => {
                let text = p
                    .text
                    .clone()
                    .ok_or_else(|| RpcError::invalid_params("type needs text"))?;
                if text.chars().count() > MAX_TYPED {
                    return Err(RpcError::invalid_params(format!(
                        "at most {MAX_TYPED} characters are typed at once"
                    ))
                    .kind("too_long"));
                }
                Input::Type { text }
            }
            other => {
                return Err(RpcError::invalid_params(format!("no input kind \"{other}\"")));
            }
        };
        let seq = screen.frame().seq;
        screen.act(who, &input).map_err(input_error)?;
        // An agent's next look should show what its input did.
        let settle = p
            .settle_ms
            .unwrap_or(if who == Driver::Agent { 400 } else { 0 })
            .min(5000);
        let frame = if settle > 0 {
            screen.wait_frame(seq, Duration::from_millis(settle))
        } else {
            screen.frame()
        };
        Ok(json!({ "ok": true, "seq": frame.seq }))
    }
}

fn not_open(id: &str) -> RpcError {
    RpcError::new(codes::UNAVAILABLE, format!("the screen \"{id}\" is not open")).kind("screen_not_open")
}

fn driver_name(d: Driver) -> &'static str {
    match d {
        Driver::Agent => "agent",
        Driver::Person => "person",
    }
}

fn options(format: Option<&str>, quality: Option<u8>, max_width: Option<u32>) -> Result<Options, RpcError> {
    let mut o = Options::default();
    if let Some(f) = format {
        o.format = Format::parse(f).ok_or_else(|| {
            RpcError::invalid_params(format!("format is \"jpeg\" or \"png\", not \"{f}\""))
        })?;
    }
    if let Some(q) = quality {
        o.quality = q.clamp(1, 100);
    }
    if let Some(w) = max_width {
        o.max_width = w;
    }
    Ok(o)
}

fn frame_value(screen: &str, frame: &labib_vm::Frame, e: &encode::Encoded) -> Value {
    json!({
        "screen": screen,
        "seq": frame.seq,
        "width": e.width,
        "height": e.height,
        "screen_width": frame.width,
        "screen_height": frame.height,
        "format": e.format.name(),
        "mime": e.format.mime(),
        "data": e.data,
    })
}

/// The methods this server answers, for `hello`.
pub const METHODS: &[&str] = &[
    "hello",
    "status",
    "setup",
    "setup.cancel",
    "start",
    "sleep",
    "stop",
    "remove",
    "settings.get",
    "settings.set",
    "screen.open",
    "screen.close",
    "screen.shot",
    "screen.frames",
    "screen.control",
    "input",
    "run",
    "files.list",
    "files.read",
    "files.write",
    "files.copy_in",
    "files.copy_out",
    "door.decide",
    "shutdown",
];
