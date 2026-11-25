// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! `labib-vmd`: Labib's sidecar for the agents' computer. It speaks JSON-RPC
//! 2.0 over stdio (newline-delimited, the plugin contract's framing and
//! error codes) in front of [`labib_vm::Computer`]; the protocol is
//! documented in `labib/vmd/README.md`.

pub mod encode;
pub mod rpc;
pub mod server;

use labib_vm::{Computer, ComputerConfig, Hypervisor, Settings, Unavailable};
use rpc::{Line, MAX_LINE_BYTES, Out, RpcError, codes, read_bounded_line};
use serde_json::{Value, json};
use server::{DOOR_WAIT, Info, Server};
use std::io::{self, BufRead};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// How `labib-vmd` is started.
#[derive(Clone, Debug)]
pub struct Config {
    /// Labib's data folder: the machine lives in `<data>/computer/`.
    pub data: PathBuf,
    /// The fake hypervisor: no machine boots (tests).
    pub fake: bool,
    pub fake_boot: Duration,
    /// The fake set-up's install first reaches this host and port through
    /// the door.
    pub fake_mirror: Option<(String, u16)>,
    /// How long a door request waits for the app's answer.
    pub door_wait: Duration,
}

impl Config {
    pub fn new(data: PathBuf) -> Self {
        Self {
            data,
            fake: false,
            fake_boot: Duration::from_millis(100),
            fake_mirror: None,
            door_wait: DOOR_WAIT,
        }
    }
}

const SETTINGS_FILE: &str = "computer-settings.json";

/// The real hypervisor of this platform, and the helper to copy into the
/// machine.
fn platform_hypervisor() -> (Arc<dyn Hypervisor>, Result<PathBuf, Unavailable>) {
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        let tools = labib_vm::Tools::locate();
        let guest = tools
            .as_ref()
            .map(|t| t.guest.clone())
            .map_err(Clone::clone);
        (
            Arc::new(labib_vm::cloud_hypervisor::CloudHypervisor::new(tools)),
            guest,
        )
    }
    // macOS (docs/PLAN.md, 8.1): Virtualization.framework through `labib-vz`.
    #[cfg(target_os = "macos")]
    {
        (
            Arc::new(labib_vm::macos::VirtualizationFramework::new(
                labib_vm::Tools::locate_vz(),
            )),
            labib_vm::Tools::locate_guest(),
        )
    }
    // Windows (8.2, 8.3): Hyper-V through HCS; Windows Home reports
    // `Unavailable::WindowsHome` from its `available()`.
    #[cfg(windows)]
    {
        (
            Arc::new(labib_vm::hyperv::HyperV::new()),
            labib_vm::Tools::locate_guest(),
        )
    }
    #[cfg(not(any(
        all(target_os = "linux", target_arch = "x86_64"),
        target_os = "macos",
        windows
    )))]
    {
        (
            Arc::new(labib_vm::Unsupported(Unavailable::NotThisPlatform)),
            Err(Unavailable::NotThisPlatform),
        )
    }
}

/// The fake machine (tests and `--fake`): no hypervisor, a helper in
/// process. It talks over Unix socket pairs, so it exists on Unix only.
#[cfg(unix)]
fn fake_computer(config: &Config) -> io::Result<(ComputerConfig, Info)> {
    use labib_vm::fake::FakeHypervisor;
    use labib_vm::image::{ImageSource, ImageSpec};
    use sha2::Digest;
    let mut hypervisor = FakeHypervisor::new().with_boot(config.fake_boot);
    if let Some((host, port)) = &config.fake_mirror {
        hypervisor = hypervisor.with_setup_mirror(host, *port);
    }
    let bytes = b"labib-vmd fake disk image".to_vec();
    let source = config.data.join("fake-image.src");
    std::fs::write(&source, &bytes)?;
    let guest = config.data.join("fake-guest");
    std::fs::write(&guest, b"fake helper")?;
    let sha: String = sha2::Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let mut c = ComputerConfig::new(&config.data, Arc::new(hypervisor), Ok(guest));
    c.image = ImageSpec {
        name: "fake image",
        url: "https://example.invalid/never",
        sha256: Box::leak(sha.into_boxed_str()),
        sha512: "",
        size: bytes.len() as u64,
        file: "fake-image.qcow2",
    };
    c.image_source = ImageSource::File(source);
    c.boot = Duration::from_secs(20);
    c.first_boot = Duration::from_secs(20);
    Ok((
        c,
        Info {
            hypervisor: "fake",
            fake: true,
        },
    ))
}

#[cfg(not(unix))]
fn fake_computer(_config: &Config) -> io::Result<(ComputerConfig, Info)> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "the fake machine runs on Unix only",
    ))
}

/// The computer of `config` and what it needs to be served.
pub fn build(config: &Config) -> io::Result<(Arc<Computer>, Info, PathBuf)> {
    std::fs::create_dir_all(&config.data)?;
    let settings_path = config.data.join(SETTINGS_FILE);
    let settings: Settings = std::fs::read(&settings_path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let (computer_config, info) = if config.fake {
        fake_computer(config)?
    } else {
        let (hypervisor, guest) = platform_hypervisor();
        let name = hypervisor.name();
        (
            ComputerConfig::new(&config.data, hypervisor, guest),
            Info {
                hypervisor: name,
                fake: false,
            },
        )
    };
    Ok((
        Arc::new(Computer::open(computer_config, settings)),
        info,
        settings_path,
    ))
}

const MAX_IN_FLIGHT: usize = 256;

/// Serves requests read from `input` until it ends or `shutdown` is asked,
/// writing answers and notifications to `out`. Each request runs on a
/// thread of its own, so a set-up in progress does not hold a `door.decide`
/// back. `on_shutdown` runs after `shutdown`'s answer (the program exits
/// there).
pub fn serve<R: BufRead>(
    mut input: R,
    out: Out,
    server: Arc<Server>,
    on_shutdown: Arc<dyn Fn() + Send + Sync>,
) -> io::Result<()> {
    let in_flight = Arc::new(AtomicUsize::new(0));
    let mut buf = Vec::with_capacity(4096);
    loop {
        match read_bounded_line(&mut input, &mut buf, MAX_LINE_BYTES)? {
            Line::Eof => break,
            Line::TooLong => {
                let e = RpcError::new(codes::INVALID_REQUEST, "a line over 1 MiB");
                let _ = out.error(&Value::Null, &e);
                continue;
            }
            Line::Line => {}
        }
        let text = match std::str::from_utf8(&buf) {
            Ok(t) => t.trim(),
            Err(_) => {
                let e = RpcError::new(codes::PARSE_ERROR, "the line is not UTF-8");
                let _ = out.error(&Value::Null, &e);
                continue;
            }
        };
        if text.is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(text) {
            Ok(v) => v,
            Err(e) => {
                let e = RpcError::new(codes::PARSE_ERROR, format!("invalid JSON: {e}"));
                let _ = out.error(&Value::Null, &e);
                continue;
            }
        };
        let id = request.get("id").cloned();
        let method = request.get("method").and_then(Value::as_str).map(str::to_string);
        let valid = request.get("jsonrpc") == Some(&json!("2.0"));
        let (Some(method), true) = (method, valid) else {
            if let Some(id) = id {
                let e = RpcError::new(codes::INVALID_REQUEST, "not a JSON-RPC 2.0 request");
                let _ = out.error(&id, &e);
            }
            continue;
        };
        let params = request.get("params").cloned().unwrap_or(Value::Null);
        if in_flight.fetch_add(1, Ordering::SeqCst) >= MAX_IN_FLIGHT {
            in_flight.fetch_sub(1, Ordering::SeqCst);
            if let Some(id) = id {
                let e = RpcError::new(codes::INTERNAL_ERROR, "too many requests at once").kind("busy");
                let _ = out.error(&id, &e);
            }
            continue;
        }
        let (server, out, flight, on_shutdown) =
            (server.clone(), out.clone(), in_flight.clone(), on_shutdown.clone());
        let spawned = std::thread::Builder::new()
            .name(format!("labib-vmd-{method}"))
            .spawn(move || {
                let shutting = method == "shutdown";
                let outcome = if shutting {
                    server.close();
                    Ok(json!({ "ok": true }))
                } else {
                    server.handle(&method, params)
                };
                if let Some(id) = &id {
                    let _ = match &outcome {
                        Ok(v) => out.result(id, v.clone()),
                        Err(e) => out.error(id, e),
                    };
                }
                flight.fetch_sub(1, Ordering::SeqCst);
                if shutting {
                    on_shutdown();
                }
            });
        if spawned.is_err() {
            in_flight.fetch_sub(1, Ordering::SeqCst);
        }
    }
    // The app is gone: the machine goes with it.
    server.close();
    Ok(())
}

/// A writer into a shared buffer (tests read what the server wrote).
#[derive(Clone, Default)]
pub struct SharedBuf(pub Arc<Mutex<Vec<u8>>>);

impl io::Write for SharedBuf {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(data);
        Ok(data.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
