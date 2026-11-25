// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The agents' computer against the fake hypervisor and the fake helper:
//! set-up, start, screens for two agents with who drives, input, the door,
//! files, sleep, stop and remove. No machine boots and nothing leaves this
//! computer. (Ported from the Rust Labib's `tests/fake_machine.rs`.)

#![cfg(unix)]

use labib_vm::fake::FakeHypervisor;
use labib_vm::image::{ImageSource, ImageSpec};
use labib_vm::{
    Button, Computer, ComputerConfig, DoorGate, DoorRequest, Driver, Input, InputError, RefuseAll,
    Settings, SetupStep, Status, Unavailable, Verdict,
};
use sha2::Digest;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

struct Gate {
    allow: Vec<String>,
    asked: Mutex<Vec<DoorRequest>>,
}

impl DoorGate for Gate {
    fn decide(&self, r: &DoorRequest) -> Verdict {
        self.asked.lock().unwrap().push(r.clone());
        if self.allow.contains(&r.host) {
            Verdict::Allow
        } else {
            Verdict::Deny {
                reason: "the person said no".into(),
            }
        }
    }
}

struct Rig {
    _tmp: tempfile::TempDir,
    data: std::path::PathBuf,
    computer: Computer,
    hypervisor: Arc<FakeHypervisor>,
    gate: Arc<Gate>,
    folder: std::path::PathBuf,
}

fn config(
    root: &std::path::Path,
    hypervisor: Arc<FakeHypervisor>,
    local_port: u16,
) -> (ComputerConfig, std::path::PathBuf) {
    let data = root.join("d");
    let image_bytes = b"not really a disk image".to_vec();
    let image_file = root.join("image.src");
    std::fs::write(&image_file, &image_bytes).unwrap();
    let guest = root.join("labib-vm-guest");
    std::fs::write(&guest, "helper").unwrap();
    let sha: String = sha2::Sha256::digest(&image_bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let mut config = ComputerConfig::new(&data, hypervisor, Ok(guest));
    config.image = ImageSpec {
        name: "fake",
        url: "https://example.invalid/never",
        sha256: Box::leak(sha.into_boxed_str()),
        sha512: "",
        size: image_bytes.len() as u64,
        file: "image.qcow2",
    };
    config.image_source = ImageSource::File(image_file);
    config.boot = Duration::from_secs(20);
    config.first_boot = Duration::from_secs(20);
    config.resolver = Arc::new(move |host: &str, _port: u16| match host {
        "mirror.test" | "blocked.test" => Ok(vec![SocketAddr::from(([127, 0, 0, 1], local_port))]),
        _ => Err(std::io::Error::other("unknown")),
    });
    (config, data)
}

fn rig(local_port: u16) -> Rig {
    let tmp = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(tmp.path()).unwrap();
    let folder = root.join("work");
    std::fs::create_dir_all(&folder).unwrap();
    let hypervisor =
        Arc::new(FakeHypervisor::new().with_setup_mirror("mirror.test", local_port));
    let (config, data) = config(&root, hypervisor.clone(), local_port);
    let computer = Computer::open(config, Settings::default());
    let gate = Arc::new(Gate {
        allow: vec!["mirror.test".into()],
        asked: Mutex::new(Vec::new()),
    });
    computer.set_gate(gate.clone());
    Rig {
        _tmp: tmp,
        data,
        computer,
        hypervisor,
        gate,
        folder,
    }
}

fn echo_server() -> u16 {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    std::thread::spawn(move || {
        use std::io::{Read, Write};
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

#[test]
fn the_computer_lives_from_set_up_to_removal() {
    let r = rig(echo_server());
    let c = &r.computer;
    assert_eq!(c.hypervisor(), "fake");
    assert_eq!(c.status(), Status::NotSetUp);
    // Nothing starts before the set-up.
    assert!(matches!(c.start(), Err(labib_vm::Error::NotSetUp)));
    let watch = c.watch();
    // The install reaches its mirror through the door: the gate allows it.
    c.set_up().unwrap();
    assert_eq!(c.status(), Status::Running);
    let seen: Vec<Status> = watch.try_iter().collect();
    for step in [SetupStep::Download, SetupStep::Disk, SetupStep::FirstBoot, SetupStep::Desktop] {
        assert!(
            seen.iter()
                .any(|s| matches!(s, Status::SettingUp { step: got, .. } if *got == step)),
            "{step:?} in {seen:?}"
        );
    }
    {
        let asked = r.gate.asked.lock().unwrap();
        assert_eq!(asked.len(), 1);
        assert!(asked[0].setup, "set-up requests say so");
        assert_eq!(asked[0].host, "mirror.test");
    }
    assert!(r.data.join("computer/seed.iso").is_file());
    assert!(r.data.join("computer/ready").is_file());
    assert!(r.data.join("computer/disk.qcow2").is_file());
    // Asleep, and awake on the next use.
    c.sleep().unwrap();
    assert_eq!(c.status(), Status::Asleep);
    c.list("/workspace").unwrap();
    assert_eq!(c.status(), Status::Running);
    assert_eq!(*r.hypervisor.last_vm().unwrap().pauses.lock().unwrap(), [true, false]);
    c.stop().unwrap();
    assert_eq!(c.status(), Status::Off);
    // Started again on demand (a screen, a command).
    let ran = c.run("true", 5, None).unwrap();
    assert_eq!(ran.exit_code, Some(0));
    assert_eq!(c.status(), Status::Running);
    // Turned off in Settings: stopped, and nothing starts it.
    c.set_settings(Settings {
        on: false,
        ..Settings::default()
    })
    .unwrap();
    assert_eq!(c.status(), Status::Off);
    assert!(matches!(c.run("true", 5, None), Err(labib_vm::Error::TurnedOff)));
    c.remove().unwrap();
    assert_eq!(c.status(), Status::NotSetUp);
    // Everything but the checked image is gone; a new set-up reuses it.
    let left: Vec<_> = std::fs::read_dir(r.data.join("computer"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(left, vec!["image.qcow2".to_string()]);
}

#[test]
fn a_refused_mirror_fails_the_set_up_and_leaves_nothing_running() {
    let port = echo_server();
    let tmp = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(tmp.path()).unwrap();
    let hypervisor = Arc::new(FakeHypervisor::new().with_setup_mirror("mirror.test", port));
    let (config, _data) = config(&root, hypervisor.clone(), port);
    let computer = Computer::open(config, Settings::default());
    // No gate: the door refuses everything.
    let err = computer.set_up().unwrap_err();
    assert!(err.to_string().contains("installing the desktop failed"), "{err}");
    assert!(matches!(computer.status(), Status::Failed { .. }));
    // A machine a failed set-up started is not left running unseen.
    assert!(!labib_vm::Vm::alive(&*hypervisor.last_vm().unwrap()));
    assert!(!computer.is_set_up());
}

#[test]
fn a_computer_that_cannot_run_here_says_why() {
    let tmp = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(tmp.path()).unwrap();
    let hypervisor = Arc::new(FakeHypervisor::new().unavailable(Unavailable::NoKvm));
    let (config, _) = config(&root, hypervisor, 1);
    let computer = Computer::open(config, Settings::default());
    assert!(matches!(computer.status(), Status::NotAvailable { .. }));
    assert_eq!(computer.unavailable(), Some(Unavailable::NoKvm));
    assert!(matches!(
        computer.set_up(),
        Err(labib_vm::Error::NotAvailable(Unavailable::NoKvm))
    ));
    assert!(matches!(
        computer.screen("a"),
        Err(labib_vm::Error::NotAvailable(_))
    ));
}

#[test]
fn two_agents_have_two_screens_and_the_person_can_take_the_controls() {
    let r = rig(echo_server());
    let c = &r.computer;
    c.set_up().unwrap();
    let sa = c.screen("ag-a").unwrap();
    let sb = c.screen("ag-b").unwrap();
    assert_ne!(sa.display(), sb.display());
    assert_eq!(c.screens(), ["ag-a", "ag-b"]);
    // The frame is the fake's test pattern, in red, green, blue order.
    let f = sa.wait_frame(0, Duration::from_secs(5));
    assert_eq!((f.width, f.height), (1280, 800));
    let px = |x: u32, y: u32| {
        let at = ((y * f.width + x) * 4) as usize;
        [f.rgba[at], f.rgba[at + 1], f.rgba[at + 2]]
    };
    assert_eq!(px(10, 10), [30, 60, 200]);
    assert_eq!(px(1200, 10), [230, 230, 230]);
    // A click is done; the screen shows it.
    let seq = sa.frame().seq;
    sa.act(
        Driver::Agent,
        &Input::Click {
            x: 100,
            y: 120,
            button: Button::Left,
            times: 1,
        },
    )
    .unwrap();
    let mut f = sa.wait_frame(seq, Duration::from_secs(5));
    let at = ((122 * f.width + 102) * 4) as usize;
    for _ in 0..50 {
        if f.rgba[at..at + 3] == [255, 0, 0] {
            break;
        }
        f = sa.wait_frame(f.seq, Duration::from_millis(200));
    }
    assert_eq!(&f.rgba[at..at + 3], &[255, 0, 0]);
    // Keys and text.
    sa.act(Driver::Agent, &Input::Key { combo: "ctrl+l".into() }).unwrap();
    sa.act(Driver::Agent, &Input::Type { text: "hi".into() }).unwrap();
    assert_eq!(
        sa.act(Driver::Agent, &Input::Key { combo: "hyper+q".into() }),
        Err(InputError::UnknownKey)
    );
    // The person takes control of a's screen: a's input is refused; b's
    // screen is not affected.
    let drivers = sa.watch_driver();
    sa.take_control();
    assert_eq!(sa.driver(), Driver::Person);
    assert_eq!(drivers.try_recv().unwrap(), Driver::Person);
    assert_eq!(
        sa.act(Driver::Agent, &Input::Move { x: 1, y: 1 }),
        Err(InputError::PersonDrives)
    );
    sb.act(Driver::Agent, &Input::Move { x: 5, y: 5 }).unwrap();
    // The person's own input goes in only while they drive.
    sa.act(Driver::Person, &Input::Pointer { x: 300, y: 300, buttons: 1 }).unwrap();
    sa.act(Driver::Person, &Input::Pointer { x: 300, y: 300, buttons: 0 }).unwrap();
    sa.act(Driver::Person, &Input::Type { text: "hi".into() }).unwrap();
    assert_eq!(
        sb.act(Driver::Person, &Input::Move { x: 1, y: 1 }),
        Err(InputError::AgentDrives)
    );
    assert!(matches!(
        sa.act(Driver::Person, &Input::Move { x: 5000, y: 1 }),
        Err(InputError::Outside { .. })
    ));
    sa.hand_back();
    assert_eq!(drivers.try_recv().unwrap(), Driver::Agent);
    sa.act(
        Driver::Agent,
        &Input::Scroll {
            x: 10,
            y: 10,
            up: false,
            steps: 2,
        },
    )
    .unwrap();
    // Closing a screen frees its display.
    c.close_screen("ag-b").unwrap();
    assert_eq!(c.screens(), ["ag-a"]);
    c.stop().unwrap();
    assert!(sa.ended() || sa.wait_frame(u64::MAX - 1, Duration::from_secs(2)).seq > 0);
}

#[test]
fn commands_and_files() {
    let r = rig(echo_server());
    let c = &r.computer;
    c.set_up().unwrap();
    let ran = c.run("ls /workspace", 5, None).unwrap();
    assert!(ran.stdout.contains("fake ran: ls /workspace"), "{ran:?}");
    // Copies in and out.
    let host = r.folder.join("notes.txt");
    std::fs::write(&host, "the person's notes").unwrap();
    c.copy_in(&host, "/workspace/notes.txt").unwrap();
    let back = r.folder.join("back.txt");
    c.copy_out("/workspace/notes.txt", &back, 1 << 20).unwrap();
    assert_eq!(std::fs::read_to_string(&back).unwrap(), "the person's notes");
    // A file too big for the limit does not land.
    let big = r.folder.join("big.txt");
    assert!(c.copy_out("/workspace/notes.txt", &big, 4).is_err());
    assert!(!big.exists());
    // Never through a link at the destination.
    let link = r.folder.join("link.txt");
    std::os::unix::fs::symlink(&host, &link).unwrap();
    assert!(c.copy_out("/workspace/notes.txt", &link, 1 << 20).is_err());
    assert_eq!(std::fs::read_to_string(&host).unwrap(), "the person's notes");
    // Bytes in the machine's own file.
    assert_eq!(c.write("/workspace/hello.txt", b"hello").unwrap(), 5);
    assert_eq!(c.read("/workspace/hello.txt", 3).unwrap(), (b"hel".to_vec(), 5));
    // Listing and preview.
    let listing = c.list("/workspace").unwrap();
    assert!(listing.entries.iter().any(|e| e.name == "notes.txt" && e.size == 18));
    assert_eq!(c.read("/workspace/notes.txt", 5).unwrap(), (b"the p".to_vec(), 18));
    assert!(c.list("/etc").is_err());
    assert!(c.write("/etc/passwd", b"x").is_err());
}

#[test]
fn the_door_connects_allowed_hosts_and_refuses_the_rest() {
    let r = rig(echo_server());
    let c = &r.computer;
    c.set_up().unwrap();
    let through = c.run("door mirror.test 80", 5, None).unwrap();
    assert_eq!(through.stdout, "ready: pong");
    let blocked = c.run("door blocked.test 80", 5, None).unwrap();
    assert_eq!(blocked.stdout, "refused: the person said no");
    let asked = r.gate.asked.lock().unwrap();
    // One for the set-up's mirror (another port), then one per host and
    // port the commands reached: an allowed one is asked once.
    let hosts: Vec<(&str, u16)> = asked.iter().map(|q| (q.host.as_str(), q.port)).collect();
    assert_eq!(
        hosts[1..],
        [("mirror.test", 80), ("blocked.test", 80)],
        "{asked:?}"
    );
    assert!(asked[0].setup && !asked[1].setup && !asked[2].setup);
    // The same host and port again: not asked again.
    drop(asked);
    c.run("door mirror.test 80", 5, None).unwrap();
    assert_eq!(r.gate.asked.lock().unwrap().len(), 3);
    let asked = r.gate.asked.lock().unwrap();
    // 127.0.0.1 is this computer: the request says so.
    assert!(asked.iter().all(|q| q.local));
}

#[test]
fn without_a_gate_the_door_refuses_everything() {
    let r = rig(echo_server());
    let c = &r.computer;
    c.set_up().unwrap();
    // A different gate: nobody to ask. (The mirror stays allowed in the
    // door while the machine runs; stop to forget it.)
    c.stop().unwrap();
    c.set_gate(Arc::new(RefuseAll));
    let out = c.run("door mirror.test 80", 5, None).unwrap();
    assert_eq!(out.stdout, "refused: Labib has no one to ask");
    // A screenshot-like read asks nothing.
    assert!(c.screen("a").is_ok());
}
