# labib-vmd

The sidecar that runs Labib's **computer**: a private virtual machine the agents use (never the person's real desktop;
docs/PLAN.md, phase 7). The Electron main process starts `labib-vmd` as a child process and speaks JSON-RPC 2.0 to it over
stdio. The TypeScript side is `labib/packages/vm-client` (`@labib/vm-client`).

It is the user's own Rust Labib (`labib-vm`, `labib-vm-guest`, MIT, Aziz Ahmed) brought over and put behind a
`Hypervisor` trait, with the Rust app's GPUI, approval system and data store left behind.

## Layout

```
labib/vmd/
  Cargo.toml            workspace (edition 2024, builds with Rust 1.85 or newer; tested with 1.87)
  crates/
    labib-vm-guest/     the helper inside the machine (static musl service) + the wire protocol the host speaks to it
    labib-vm/           the computer: Hypervisor trait, Cloud Hypervisor, fake, set-up, screens (VNC client), door, files
    labib-vmd/          the sidecar: JSON-RPC server (library) and the `labib-vmd` program
  licenses/             third-party licence texts shipped with the programs
  build.sh              builds and stages `dist/lib/labib/` (see Packaging layout)
  fetch-vm-tools.sh     fetches cloud-hypervisor and CLOUDHV.fd into a cache, pinned and SHA-256 checked
```

What was copied from the Rust Labib (`crates/`) and what was left out:

| Rust Labib | Here | Changes |
|---|---|---|
| `labib-vm-guest` (whole crate) | `crates/labib-vm-guest` | none but two `if let ... && let` rewritten (no let-chains before Rust 1.88) |
| `labib-vm/src/{image,keys,qcow2,rfb,seed,tools}.rs` | same files | `Tools` keeps its lookup; `kvm_at` made public; let-chains rewritten |
| `labib-vm/src/vmm.rs` | `cloud_hypervisor.rs` | split into the Cloud Hypervisor command line/API/vsock code plus `impl Hypervisor` |
| `labib-vm/src/computer.rs` | `computer.rs` | talks to `dyn Hypervisor`/`dyn Vm`; no `labib-core`/`labib-store`; screens named by strings; `write`, `close_screen`, `run` public |
| `labib-vm/src/screen.rs` | `screen.rs` | streams are `Box<dyn Duplex>`; one `Screen::act(who, Input)` replaces the agent/person method pairs |
| `labib-vm/src/door.rs` | `door.rs` | `DoorGate`/`DoorRequest` replace the Rust app's safety types; listener is a trait |
| `labib-testkit/src/fake_vm.rs` | `fake.rs` | in-process (socket pairs) instead of a fake `cloud-hypervisor` process |
| `labib-vm/tests/fake_machine.rs` | `crates/labib-vm/tests/fake_machine.rs` | ported to the new API |
| `scripts/fetch-vm-tools.sh`, `packaging/vm/*` licences | same | unchanged |
| **left out** | | `labib-vm/src/agent.rs` (the `labib-agent computer` command line), `labib-vm/src/safety.rs` (gate on `labib-core::Action`), `labib-store` (data folder, keyring, SQLite; only `write_atomic` and the settings struct were needed, both rewritten in ~40 lines), `labib-core`, `labib-testkit`, `real_boot.rs`, every GPUI crate |

The agent-action approval ("ask by default inside the machine") is not in the sidecar: the app that drives `labib-vmd`
approves what its agents do before it sends `input` or `run`. The sidecar asks only for what leaves the machine
(the door).

## Build and test

```sh
cd labib/vmd
cargo build            # debug: target/debug/labib-vmd
cargo test             # 46 tests, none needs KVM or network
./build.sh             # release + static helper + dist/lib/labib/ (after ./fetch-vm-tools.sh)
```

Toolchain: the Rust Labib pins 1.97 in `rust-toolchain.toml`; this tree has none and builds with whatever stable is
installed (1.87 here, Alpine, no rustup). The guest helper must be a **static musl** binary because it runs inside
Debian: `build.sh` does it with `cargo rustc ... -- -C target-feature=+crt-static` on a musl host (Alpine's default
musl target is dynamic) or `--target x86_64-unknown-linux-musl` on glibc.

```sh
labib-vmd --data <folder> [--fake] [--fake-boot-ms N] [--fake-mirror host:port] [--door-wait-s N]
```

`--fake` (or `LABIB_VMD_FAKE=1`) swaps Cloud Hypervisor for the in-process fake: nothing boots, a "machine" with the
real helper protocol, a 1280x800 test-pattern screen, `/workspace` in a folder, and a `door <host> <port>` command that
opens a door connection as the real proxy would. Tools are found as the Rust Labib does: `LABIB_CLOUD_HYPERVISOR`,
`LABIB_VM_FIRMWARE`, `LABIB_VM_GUEST`, else beside the program or in `../lib/labib/`; `LABIB_VM_IMAGE` (debug builds)
takes the Debian image from a file, still checked against its pinned SHA-256.

## Protocol

Newline-delimited JSON-RPC 2.0 on stdin/stdout, UTF-8, **at most 1 MiB a line** (the plugin contract's framing,
`docs/contracts/plugins.md` §6 of the Rust Labib). Stdout carries nothing else; diagnostics go to stderr. Requests run
concurrently (a `setup` in progress does not hold back a `door.decide`). Closing stdin or `shutdown` stops the machine.

Error codes: the standard `-32700/-32600/-32601/-32602/-32603`, plus

| Code | Meaning | `error.data.kind` |
|---|---|---|
| `-32001` | a dependency is missing | `not_set_up`, `missing_tool` |
| `-32002` | refused by state or by who has the controls | `person_drives`, `agent_drives`, `turned_off` |
| `-32003` | resource unavailable | `no_kvm`, `kvm_denied`, `not_this_platform`, `setting_up`, `stopped`, `machine`, `link`, `image`, `screen_not_open`, `screen_ended`, `no_picture` |

Other kinds: `outside` and `unknown_key` (`-32602`), `too_big`, `too_long`, `unknown_request`, `busy`.

### Methods

| Method | Params | Result |
|---|---|---|
| `hello` | | `{name, version, protocol_version: "1", hypervisor, fake, methods}` |
| `status` | | `{status, set_up, hypervisor, settings, plan, screens, ...}`; `status` is `not_set_up`, `not_available` (`reason`, `unavailable`), `setting_up` (`step`, `done`, `total`), `off`, `starting`, `running`, `asleep`, `failed` (`message`) |
| `setup` | | `{ok}` when done (blocks: download and check the image, make the disk, first boot, install the desktop); progress as notifications |
| `setup.cancel` | | stops the download |
| `start` / `sleep` / `stop` / `remove` | | `{ok}`; `remove` deletes the machine's disk and keeps the checked image |
| `settings.get` / `settings.set` | partial `{on, cpus, memory_mib, disk_gib, sleep_after_min}` | the settings, kept in range and saved in `<data>/computer-settings.json` |
| `screen.open` | `{screen}` | `{screen, display, width, height, driver}`; starts or wakes the machine; the name is the caller's (an agent id, or `main`) |
| `screen.close` | `{screen}` | `{ok}` |
| `screen.shot` | `{screen, max_width?, quality?, format?, after?}` | a frame (below), or `{unchanged: true, seq}` when `after` is the newest `seq` |
| `screen.frames` | `{screen, enable?, fps?, max_width?, quality?, format?}` | `{subscribed}`; one subscription per screen; frames arrive as `screen.frame` notifications |
| `screen.control` | `{screen, driver: "agent"\|"person"}` | `{driver}`: take control / hand back |
| `input` | `{screen, who?, kind, ..., settle_ms?}` | `{ok, seq}` |
| `run` | `{command, timeout_s?, screen?}` | `{stdout, stderr, exit_code, timed_out, cut}`: bash as user `labib` in `/workspace`, `DISPLAY` set when `screen` is given; 60 s by default, 600 at most |
| `files.list` | `{path}` | `{entries: [{name, dir, size, modified, link}], cut}` |
| `files.read` | `{path, max?}` | `{size, data (base64), truncated}`; at most 700 KiB inline |
| `files.write` | `{path, data (base64)}` | `{size}`; at most 700 KiB inline |
| `files.copy_in` / `files.copy_out` | `{from, to, max?}` | `{size}`: a file of the person's computer to `/workspace` and back, any size (paths, not bytes, cross the pipe); `copy_out` writes beside and renames, never through a link |
| `door.decide` | `{id, allow, reason?}` | `{ok}`; answers a `door.request` |
| `shutdown` | | `{ok}` after the machine stopped; the program then exits |

All paths in the machine are under `/workspace` (anything else is refused by the helper, which re-checks it as an
unprivileged user).

`input` kinds: `click`, `double_click`, `right_click`, `middle_click` (`x`, `y`, `button?`), `move` (`x`, `y`),
`pointer` (`x`, `y`, `buttons`: a person's own pointer, bit 0 left, 1 middle, 2 right), `drag` (`x`, `y`, `to_x`,
`to_y`), `scroll` (`x`, `y`, `direction: up|down`, `steps`, default 3), `key` (`combo`: `ctrl+l`, `Return`,
`ctrl+alt+t`), `keysym` (`keysym`, `down`), `type` (`text`, at most 10,000 characters). Coordinates are the screen's own
pixels. `who` is `agent` (default) or `person`; input is refused (`-32002`) while the other one has the controls.
An agent's input waits up to `settle_ms` (400 by default) for the picture to change before it answers, so the next look
shows its effect.

### Notifications (labib-vmd to the app)

| Method | Params |
|---|---|
| `status.changed` | the tagged status: `{status, ...}` |
| `setup.progress` | `{step: download\|disk\|first_boot\|desktop, done, total}` (bytes during the download) |
| `door.request` | `{id, host, port, local, setup}`: the machine wants to reach `host:port`. `local`: Labib resolved it to this computer or its network (always ask). `setup`: it is the set-up (Debian's mirror). **No answer in 120 s is a refusal**, as is a closed pipe. |
| `screen.frame` | a frame, while subscribed |
| `screen.driver` | `{screen, driver}` |
| `screen.ended` | `{screen, reason}`: a subscribed screen's connection ended (the machine stopped) |

### Frames

`screen.shot` and `screen.frame` carry the picture as base64 inside the JSON line:

```json
{"screen":"main","seq":42,"width":1280,"height":800,"screen_width":1280,"screen_height":800,
 "format":"jpeg","mime":"image/jpeg","data":"/9j/4AAQ..."}
```

JPEG (quality 70) is the default and PNG is available: a 1280x800 desktop is roughly 40 to 120 KB as JPEG and 1 MB or
more as PNG, and the stream is for eyes and a model. `max_width` shrinks the picture (it keeps its shape; `width` and
`height` are the picture's, `screen_width` and `screen_height` the screen's, which input uses). A line may not pass 1 MiB,
so an encoded frame is made to fit 900 KiB of base64: the quality drops, then the picture shrinks. Frames are sent only
when the screen changed, at most `fps` a second (default 8, at most 30), always the newest picture, never a backlog.
At 8 fps and 80 KB that is under 1 MB/s through the pipe. A binary side channel or dirty rectangles would be cheaper
and are not needed yet; `seq` and the `after` parameter leave room for them.

### The door

The machine has **no network card**. Every connection a program inside it makes goes through the helper's HTTP proxy
(`127.0.0.1:3128`, set system-wide) over vsock to the host, which reads the host strictly, resolves it itself,
sends `door.request`, waits for `door.decide`, and connects to exactly the addresses it resolved. An allowed host and
port stays allowed until the machine stops; a refusal is remembered for 30 s so a retrying program does not raise card
after card. A program that ignores the proxy has no network at all.

## The Hypervisor trait (docs/PLAN.md, 8.0)

`crates/labib-vm/src/hypervisor.rs`:

```rust
trait Hypervisor { fn name(); fn available() -> Result<(), Unavailable>; fn start(&MachineSpec) -> io::Result<Arc<dyn Vm>>; }
trait Vm { fn alive(); fn wait_exit(); fn pause(); fn resume(); fn paused(); fn power_button();
           fn kill(grace); fn link_ready(); fn connect(port) -> Box<dyn Duplex>; fn listen(port) -> Box<dyn Listener>; fn log_tail(); }
trait Duplex: Read + Write + Send + Sync { fn try_clone_duplex(); fn shutdown(); fn set_read_timeout(); fn set_write_timeout(); }
```

Everything above it (set-up, idle sleep, screens, door, files) is platform-independent. Implementations: `CloudHypervisor`
(Linux x86_64, KVM; `available()` is the old `kvm()` check, now per hypervisor and reporting `NoKvm`, `KvmDenied`,
`Missing(tool)` or `NotThisPlatform` cleanly), `FakeHypervisor` (tests and `--fake`), `Unsupported(reason)` (platforms
with nothing yet).

### Mac and Windows (phase 8, not built)

- **macOS** (8.1): a `VirtualizationFramework` hypervisor. Virtualization.framework is Objective-C/Swift, so either a
  small signed Swift helper (`labib-helper`) or `vfkit` runs the VM and `labib-vmd` talks to it over a Unix socket;
  `Vm::connect` maps to `VZVirtioSocketDevice` connections relayed by the helper, `listen` to its socket listeners.
  Needs the `com.apple.security.virtualization` entitlement, an arm64 Debian image, and `labib-vm-guest` for
  `aarch64-unknown-linux-musl`. Pause/resume map to `VZVirtualMachine.pause()/resume()`. The qcow2 overlay is Cloud
  Hypervisor specific; Virtualization.framework wants a raw disk (clone-on-write with `clonefile` on APFS), so the
  disk step moves behind the trait (`MachineSpec` already carries only paths).
- **Windows Pro and Enterprise** (8.2): a `HyperV` hypervisor on the Host Compute Service (HCS), with hvsocket
  (`AF_HYPERV`) instead of vsock: `Vm::connect` opens an hvsocket to the VM id and the service GUID that encodes the
  port (`5100`, `5200` become registered GUIDs; the guest helper listens with `AF_VSOCK`, which Linux guests on Hyper-V map to
  hvsocket). `Duplex` needs a Windows implementation (named pipe or socket handle). `std::os::unix` use in `labib-vm`
  (Unix sockets for the Cloud Hypervisor link, the permission bits) moves into the Linux implementation.
- **Windows Home** (8.3): no Hyper-V; `available()` returns `NotThisPlatform`-like and the app suggests the cloud computer.

## Packaging layout

`./build.sh` stages what a package puts in `lib/labib/` (the portable folder's `lib/labib/`, the .deb's
`/usr/lib/labib/`, the AppImage's `usr/lib/labib/`; in Electron, `process.resourcesPath/lib/labib/` works too, and
`locateVmd` in `@labib/vm-client` looks in all of these):

```
lib/labib/
  labib-vmd              the sidecar (MIT)
  labib-vm-guest         the helper copied into the machine on every boot (MIT, static musl)
  cloud-hypervisor       Cloud Hypervisor v54.1, the project's static x86_64 release
  CLOUDHV.fd             Cloud Hypervisor's own OVMF build, release ch-97eeb7b09
  licenses/              the texts below
```

Debian 13's cloud image is not in any package: Labib downloads it (342 MB, HTTPS, pinned size and SHA-256) from
cloud.debian.org on the set-up page, after the person's yes.

## Licences of what ships

| Program | Licence | Text |
|---|---|---|
| `labib-vmd`, `labib-vm-guest` | MIT, Aziz Ahmed 2026 | `LICENSE` |
| `cloud-hypervisor` (v54.1, github.com/cloud-hypervisor/cloud-hypervisor) | Apache-2.0, and BSD-3-Clause for some files | `licenses/cloud-hypervisor-LICENSE-APACHE`, `licenses/cloud-hypervisor-LICENSE-BSD-3-Clause` |
| `CLOUDHV.fd` (OVMF, github.com/cloud-hypervisor/edk2, `ch-97eeb7b09`) | BSD-2-Clause-Patent (EDK II) | `licenses/edk2-License.txt` |
| musl libc inside the static `labib-vm-guest` | MIT | `licenses/musl-COPYRIGHT` |
| Rust crates linked into `labib-vmd` (serde, serde_json, image, base64, sha2, reqwest + rustls/ring, libc, ...) | MIT and/or Apache-2.0 mostly (ring: ISC-style; webpki-roots: MPL-2.0 data); list them with `cargo metadata` when packaging | |
| Debian 13 image and its packages (downloaded, not shipped) | each package's own | inside the machine |

None of the shipped third-party programs is GPL or AGPL; Cloud Hypervisor and OVMF run as separate processes.

## What cannot be checked without KVM

Everything above the Hypervisor trait is tested against the fake, and the Cloud Hypervisor command line is checked as
text (no network card, seccomp left on, Landlock rules, vsock, `image_type` on both disks). **Not verified on a machine
without `/dev/kvm`**: that Cloud Hypervisor v54.1 and CLOUDHV.fd still boot Debian 13 as the Rust Labib's spike found,
the real vsock handshake (`CONNECT 5100` / `OK`), pause and resume through the API socket, the guest helper's Xvnc and
Xfce screens and its proxy, the desktop install through the door, the Landlock rules against the real binary, and the
download of the 342 MB image. The Rust Labib's `crates/labib-vm/tests/real_boot.rs` (the smoke test that sets up a real
machine) was not brought over; port it once a KVM machine is at hand. The pins in `fetch-vm-tools.sh` were not re-checked
here.
