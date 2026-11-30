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
    labib-vm/           the computer: Hypervisor trait; Cloud Hypervisor (Linux), Virtualization.framework through
                        labib-vz (macOS), Hyper-V through HCS (Windows), fake; disks per hypervisor (qcow2, raw, VHDX);
                        set-up, screens (VNC client), door, files
    labib-vmd/          the sidecar: JSON-RPC server (library) and the `labib-vmd` program
    labib-sleeper/      what stays of Labib while it rests (labib/packages/hibernate): holds the gateway port,
                        Telegram (getUpdates, never confirming), the Labib Connect room and a tray icon, and starts
                        Labib again; a static musl binary (`./build.sh --sleeper-only`), ~3 MB RSS, ~6 MB with the tray
  macos/labib-vz/       the Swift package of the Mac's helper (Virtualization.framework), its entitlements and signing script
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
cargo test             # none needs KVM, a Mac, Windows or the network
./build.sh             # release + static helper + dist/lib/labib/ (Linux: after ./fetch-vm-tools.sh; Mac: builds labib-vz too)
```

On a Mac or on Windows the same `cargo build -p labib-vmd` and `cargo test -p labib-vm -p labib-vmd` apply (build the
two programs, not the whole workspace: `labib-vm-guest`'s binary is a Linux program, only its protocol library builds
elsewhere). The tests that need the Unix-socket fake (`--fake`, `tests/fake_machine.rs`, `tests/protocol.rs`) are
Unix-only and are skipped on Windows.

Toolchain: the Rust Labib pins 1.97 in `rust-toolchain.toml`; this tree has none and builds with whatever stable is
installed (1.87 here, Alpine, no rustup). The guest helper must be a **static musl** binary because it runs inside
Debian, **of the machine's architecture, which is the host's own** (an Intel or AMD computer runs an amd64 machine; an
Apple Silicon Mac or a Windows on Arm computer an arm64 one: nothing is emulated). `build.sh` does it with
`cargo rustc ... -- -C target-feature=+crt-static` on a musl host of the same architecture (Alpine's default musl target
is dynamic) and `--target <arch>-unknown-linux-musl` anywhere else. For the arm64 helper from an Intel machine, or any
helper from a Mac or Windows computer, the notes at the top of `build.sh` ("The helper for another architecture") say
which linker to install (a musl cross toolchain, `cargo-zigbuild` or `cross`); the helper is pure Rust and libc, so any
of them links it statically. **Those cross builds were not run** (the computer that wrote them has one target).

### The image, per architecture

`labib-vm/src/image.rs` pins Debian 13 genericcloud, build 20261111-2659, for each architecture and picks by the host's
(`image::for_host()`):

| Architecture | File | Size | Checks |
|---|---|---|---|
| `x86_64` | `debian-13-genericcloud-amd64-20261111-2659.qcow2` | 341,901,312 | SHA-256 (taken from the file) and Debian's SHA-512 |
| `aarch64` | `debian-13-genericcloud-arm64-20261111-2659.qcow2` | 338,231,296 | Debian's SHA-512 from the signed `SHA512SUMS`; **SHA-256 empty, to fill in** |

The arm64 SHA-256 could not be taken without downloading the 338 MB file. It is the constant
`DEBIAN_13_ARM64.sha256` (empty): an image is kept only when **every digest given matches and at least one is given**, so
the SHA-512 alone decides until someone runs `sha256sum` on a file whose SHA-512 matched and fills it in (see the
checklist). A spec with no digest at all is refused before anything is downloaded (`ImageError::NoChecksum`).

### The disk, per hypervisor

Cloud Hypervisor reads a qcow2 layer over the downloaded image. The other two hypervisors cannot, and no computer is
asked to have `qemu-img`: Labib reads the qcow2 itself (`qcow2_read.rs`: version 2 or 3, deflate-compressed clusters
as Debian's images have them; zstd, encryption, backing files and extended L2 are refused) and writes what the
hypervisor reads (`disk.rs`):

| Hypervisor | Disk | How |
|---|---|---|
| Cloud Hypervisor (Linux) | `disk.qcow2`, a layer over the image | `qcow2.rs`, as before |
| Virtualization.framework (macOS) | `disk.raw` | the image is unpacked once into a sparse `base.raw`; each machine is a copy-on-write `clonefile` of it on APFS (a plain copy elsewhere), grown with `ftruncate` |
| Hyper-V (Windows) | `disk.vhdx` | the image is converted once into a dynamic `base.vhdx` (`vhdx.rs`, 32 MiB blocks, empty blocks not stored); each machine is a copy of it; growing is one field of the metadata (the BAT region already holds a 1 TiB disk) |

`remove` deletes the converted base with the rest (the downloaded image stays). If `vhdx.rs` is ever suspect, a VHDX
from `qemu-img convert -O vhdx -o subformat=dynamic debian.qcow2 base.vhdx` put in the computer's folder as `base.vhdx`
takes its place.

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
| `-32003` | resource unavailable | `no_kvm`, `kvm_denied`, `not_this_platform`, `macos_too_old`, `virtualization_unsupported`, `not_entitled`, `windows_home`, `hyperv_off`, `hyperv_denied`, `setting_up`, `stopped`, `machine`, `link`, `image`, `screen_not_open`, `screen_ended`, `no_picture` |

`status` of a computer that cannot run here is `not_available` with `unavailable` (one of the kinds above that name a
reason: `no_kvm`, `kvm_denied`, `missing_tool`, `not_this_platform`, `macos_too_old`, `virtualization_unsupported`,
`not_entitled`, `windows_home`, `hyperv_off`, `hyperv_denied`), `reason` (English), and `cloud_instead: true` when nothing
the person can do on this computer makes it run (`windows_home`, `macos_too_old`, `virtualization_unsupported`,
`not_this_platform`): the app then offers the cloud computer. `@labib/vm-client` turns the kind into the app's
Arabic and English text (`unavailable.ts`, keys `computer.unavailable.<kind>`).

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
trait Hypervisor { fn name(); fn available() -> Result<(), Unavailable>; fn disk_kind() -> DiskKind; fn start(&MachineSpec) -> io::Result<Arc<dyn Vm>>; }
trait Vm { fn alive(); fn wait_exit(); fn pause(); fn resume(); fn paused(); fn power_button();
           fn kill(grace); fn link_ready(); fn connect(port) -> Box<dyn Duplex>; fn listen(port) -> Box<dyn Listener>; fn log_tail(); }
trait Duplex: Read + Write + Send + Sync { fn try_clone_duplex(); fn shutdown(); fn set_read_timeout(); fn set_write_timeout(); }
```

Everything above it (set-up, idle sleep, screens, door, files) is platform-independent. Implementations:

| Hypervisor | Platform | Source | `available()` |
|---|---|---|---|
| `CloudHypervisor` | Linux x86_64 | `cloud_hypervisor.rs` | `/dev/kvm` and the three tools: `NoKvm`, `KvmDenied`, `Missing(tool)`, `NotThisPlatform` |
| `VirtualizationFramework` | macOS | `macos.rs` + `macos/labib-vz` | `labib-vz check`: `MacTooOld`, `VirtualizationUnsupported`, `NotEntitled`, `Missing` |
| `HyperV` | Windows | `hyperv.rs`, `hcs.rs` | `WindowsHome` (edition), `HyperVOff` (HCS does not answer), `HyperVDenied` (not an administrator or a "Hyper-V Administrators" member) |
| `FakeHypervisor` | tests, `--fake` (Unix) | `fake.rs` | always |
| `Unsupported(reason)` | any other platform | `hypervisor.rs` | `NotThisPlatform` |

Every refusal is a typed `Unavailable` with a stable `kind()` and a `cloud_instead()` flag (see the Protocol section).

### macOS: Virtualization.framework through `labib-vz` (8.1)

`labib/vmd/macos/labib-vz` is a Swift package (Swift 5.9, macOS 12 floor, macOS 13 to run a machine). It owns the
`VZVirtualMachine`; `labib-vmd` (`macos.rs`) owns the helper:

- **Machine**: EFI boot (`VZEFIBootLoader` with a persistent `VZEFIVariableStore` in `efi-vars.fd`), the raw disk and the
  seed ISO as two virtio block devices, an entropy device, a vsock device, a serial log. **No network device, no
  graphics, no keyboard, no shared folder, no clipboard**; the screen and keys go through the VNC server in the machine
  over vsock, as on Linux. There is no flag for a network, and `Machine.swift` asserts the configuration has none.
- **Link**: `labib-vz` serves the same two Unix-socket conventions Cloud Hypervisor does, so `labib-vmd` shares the code
  (`vsock_unix.rs`): `<run>/vsock.sock` takes `CONNECT <port>` and answers `OK <n>`, then relays to
  `VZVirtioSocketDevice.connect(toPort:)`; for each `--host-port` (the door, 5200) a `VZVirtioSocketListener` relays the
  machine's connections to `<run>/vsock.sock_<port>`, where `labib-vmd` listens. The helper's sockets are mode 0600.
- **Control**: a line protocol on stdio (`vz_protocol.rs` and `Sources/LabibVZCore/Protocol.swift`, the same vectors in
  `protocol-vectors.txt` test both): `pause`, `resume`, `state`, `power-button` (`requestStop`), `stop`, `quit`; events
  `ready`, `state`, `stopped`, `error`. Closing the helper's stdin stops the machine and ends it, so it dies with
  `labib-vmd`. `labib-vz check` prints `ok` or `unavailable <kind>` and is what `available()` asks (kept 60 s).
- **Disk**: raw (see above). **Image and helper**: arm64 Debian and `aarch64-unknown-linux-musl` `labib-vm-guest` on
  Apple Silicon; amd64 and `x86_64-unknown-linux-musl` on an Intel Mac (Virtualization.framework runs same-architecture
  Linux guests on both).
- **Serial console**: a virtio console (`hvc0`) written to `logs/serial.log`; Debian's kernel command line may not log
  to it, so the log can stay empty. `logs/labib-vz.log` has the helper's own words.

### Windows Pro, Enterprise, Education: Hyper-V through HCS (8.2)

`hcs.rs` makes the JSON document (a generation 2 machine: UEFI, Secure Boot off, one SCSI controller with the VHDX and the
seed as an `Iso`, memory and processors, **no network adapter, no other device**) and reads HCS's answers;
`hyperv.rs` calls `computecore.dll` through the `windows` crate (`HcsCreateComputeSystem`, `HcsStartComputeSystem`,
`HcsPause/Resume/ShutDown/TerminateComputeSystem`, `HcsGetComputeSystemProperties`, `HcsGrantVmAccess` for the disk and
the seed). `ShouldTerminateOnLastHandleClosed` ends the machine when Labib ends. The machine's id is stable per
computer folder; a machine of the same name left by a crash is ended first.

**The link is hvsocket, and the helper in the machine needs no change.** Linux presents Hyper-V sockets as `AF_VSOCK`
(`hv_sock`), and `labib-vm-guest/src/vsock.rs` uses exactly `socket(AF_VSOCK)`, `connect(CID 2, port)` for the door and
`bind(CID_ANY, port)` for its own service. The mapping is:

| What | Guest (Linux, `AF_VSOCK`) | Host (Windows, `AF_HYPERV`) |
|---|---|---|
| the helper's service, port 5100 | `bind(VMADDR_CID_ANY, 5100)` | connect to (the machine's runtime id, service `000013ec-facb-11e6-bd58-64006a7986d3`) |
| the door, port 5200 | `connect(VMADDR_CID_HOST = 2, 5200)` | listen on (the machine's runtime id, service `00001450-facb-11e6-bd58-64006a7986d3`) |

A service id is the port as eight hex digits plus Microsoft's template tail `-facb-11e6-bd58-64006a7986d3`
(`hcs::service_guid`). Both ids are listed in the document's `HvSocket.ServiceTable`, so **nothing is written to the
registry**; their security descriptors allow SYSTEM, Administrators and the one user running Labib (not Everyone, which
HCS's usual default would be), and an unlisted service is for SYSTEM alone. The host listens for the one machine (its
runtime id from the properties), never with a wildcard. **Guest kernel**: Debian's cloud kernel needs `hv_vmbus`,
`hv_storvsc` (the SCSI disk), `hv_sock` and, for the power button, `hv_utils`; it should have them (it is the kernel
Azure images use) and the checklist checks it.

Windows needs the person to be an administrator or a member of **Hyper-V Administrators**: HCS refuses everyone else
(`HyperVDenied`). The serial port is not attached (HCS gives a named pipe the host would have to serve), so
`log_tail` has only HCS's own error text.

### Windows Home (8.3)

Windows Home has no Hyper-V. `HyperV::available()` reads `EditionID` from the registry (`Core`, `CoreN`,
`CoreSingleLanguage`, `CoreCountrySpecific`) and returns `Unavailable::WindowsHome`, whose `cloud_instead()` is true: the
status carries `unavailable: "windows_home"` and `cloud_instead: true`, `VmUnavailableError` carries
`textKey: "computer.unavailable.windows_home"` and `cloudInstead: true`, and the app shows the Arabic or English text
from `@labib/vm-client`'s `unavailable.ts` with a button to the cloud computer.

## Signing and notarization

**macOS.** `labib-vz` must carry the entitlement `com.apple.security.virtualization` (`labib-vz.entitlements`, the only
one; it needs no provisioning profile) or `VZVirtualMachine.start` fails. `macos/labib-vz/build.sh`:

- `./build.sh` signs ad hoc (`codesign --sign -`): runs on the Mac that built it, for development.
- `SIGN_ID="Developer ID Application: Name (TEAMID)" ./build.sh` signs for distribution with the hardened runtime
  (`--options runtime`) and a secure timestamp; add `NOTARY_PROFILE=<name>` (made once with
  `xcrun notarytool store-credentials`) to submit the helper to Apple's notary service and wait.
- `--universal` builds arm64 and x86_64 in one binary.

What the owner needs: an **Apple Developer Program** membership (USD 99 a year), a **Developer ID Application**
certificate in the keychain, an app-specific password or API key for `notarytool`. Every program in the app bundle
(`labib-vmd`, `labib-vz`, `labib-vm-guest` as a plain resource, the Electron binaries) is signed with the same identity
and the hardened runtime, the **app** is notarized and stapled (a bare binary cannot be stapled), and `labib-vz` keeps
its own entitlement when the bundle is signed (sign it first, the bundle after, and never `codesign --deep` over it:
that would drop the entitlement). Nothing here asks for the `com.apple.vm.networking` entitlement: the machine has no
network. Docs/PLAN.md phase 10 owns the release signing; this is its macOS half.

**Windows.** Hyper-V needs no special signature, but an unsigned `labib-vmd.exe` meets SmartScreen: sign it (and the
installer) with an Authenticode certificate (`signtool sign /fd SHA256 /tr <timestamp-url> /td SHA256 ...`), an OV or EV
code-signing certificate. The program needs no manifest elevation: it works for an administrator or a member of
"Hyper-V Administrators" as they are.

## Owner's checklist (what only a real Mac and a real Windows 11 Pro machine can test)

Everything below was written without a Mac or a Windows computer; **none of it has run**. Do the Mac part first
(it is the shorter), then Windows. Stop at the first failure and keep the files named in each step.

### A. Mac (Apple Silicon, macOS 13 or newer; repeat on an Intel Mac if you ship for it)

1. Tools: Xcode or the Command Line Tools (Swift 5.9+), Rust (`rustup`). `git clone`, then `cd labib/vmd`.
2. `cd macos/labib-vz && swift test` : the protocol and argument tests pass (they run no machine).
3. `./build.sh` : builds, signs ad hoc, prints `labib-vz 0.1.0 protocol 1`, then `check` prints **`ok`**.
   If it prints `unavailable not_entitled`, the ad hoc signature did not carry the entitlement: sign with the Developer
   ID (`SIGN_ID=...`), and if that is still refused, say so (the entitlement needs a certificate on some macOS versions).
   Check `codesign -d --entitlements - .build/labib-vz` lists `com.apple.security.virtualization`.
4. The helper for the machine: `rustup target add aarch64-unknown-linux-musl`, install a musl cross toolchain
   (`brew install FiloSottile/musl-cross/musl-cross`), then from `labib/vmd`:
   `CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=aarch64-linux-musl-gcc ./build.sh` (or `LABIB_GUEST_BUILDER=zigbuild`).
   Result: `dist/lib/labib/{labib-vmd,labib-vm-guest,labib-vz}`; `file dist/lib/labib/labib-vm-guest` says
   `ELF 64-bit ... ARM aarch64 ... statically linked`.
5. `cargo test -p labib-vm -p labib-vmd` : passes on the Mac too.
6. **The arm64 image's SHA-256** (once): in a scratch folder (not the repository), download
   `https://cloud.debian.org/images/cloud/trixie/20261111-2659/debian-13-genericcloud-arm64-20261111-2659.qcow2`, check
   `shasum -a 512` equals the `sha512` in `image.rs`'s `DEBIAN_13_ARM64` (and Debian's `SHA512SUMS`, verified with its
   `SHA512SUMS.sign`), then put `shasum -a 256` into `sha256` there and commit.
7. Set-up: `LABIB_VZ=$PWD/dist/lib/labib/labib-vz target/release/labib-vmd --data /tmp/labib-data`, then send, one
   line each (pipe them with `printf`, or use `@labib/vm-client`): `{"jsonrpc":"2.0","id":1,"method":"status"}` shows
   `off`/`not_set_up` and `hypervisor: "virtualization-framework"`; `setup` (the person's yes, 342 MB) must pass its steps
   `download` (SHA-512 checked), `disk` (the unpacking to `computer/base.raw`: a few minutes, the file is about
   3 GB apparent and far less on disk), `first_boot`, `desktop` (apt through the door: a `door.request` for
   `deb.debian.org` arrives and needs `door.decide` allow). Record how long each takes.
8. `start`, then `screen.open {"screen":"main"}` returns a size, `screen.shot` a JPEG: the Xfce desktop is on the screen.
   `run {"command":"uname -m"}` answers `aarch64`; `files.write` then `files.read` of `/workspace/a.txt` round-trips.
9. `sleep` then `screen.shot` still fails sensibly, `start` wakes it and the shot works: pause and resume.
10. **No network**: `run {"command":"ip -brief link; curl -m 5 https://example.com || echo none"}` shows only `lo` and
    `none` (the curl goes through the door proxy and is refused without a `door.decide`; with `allow` it works for that
    host).
11. `stop` ends `labib-vz` (`pgrep labib-vz` is empty); kill `labib-vmd` with `kill -9` while a machine runs: `labib-vz`
    ends within seconds (stdin closed).
12. In the app: with the signed bundle, Settings > Computer shows the machine and the Computer tab shows the screen.
    On macOS 12 or below (a VM or an old Mac), the page shows the macOS 13 text and a cloud-computer button.

### B. Windows 11 Pro (or Enterprise, Education) with virtualization on in the firmware; then Windows Home

1. Turn Hyper-V on: `Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V -All` (administrator
   PowerShell), restart. Run the rest as an administrator, or as a user added to **Hyper-V Administrators** (then sign out
   and in).
2. Tools: Rust (MSVC), Git for Windows (Git Bash). From `labib/vmd`: `cargo build -p labib-vmd --release`,
   `cargo test -p labib-vm -p labib-vmd` (the Unix-only tests skip).
3. The helper for the machine (x86_64 PC): `rustup target add x86_64-unknown-linux-musl`, a musl linker
   (`cargo install cargo-zigbuild` and zig, or `cross` with Docker), then `LABIB_GUEST_BUILDER=zigbuild ./build.sh` in Git
   Bash. (A Windows on Arm PC uses `aarch64`, and needs the arm64 SHA-256 step of the Mac list.)
4. `labib-vmd.exe --data %TEMP%\labib-data`, then `status`: `hypervisor: "hyper-v"`, not `not_available`.
   If `windows_home`: this is Home (expected there, see part C). `hyperv_off`: Hyper-V is not on or not restarted.
   `hyperv_denied`: not an administrator / not in the group.
5. `setup`: `download`, then `disk` (**the VHDX conversion**: `computer/base.vhdx` appears; open it once with
   `Get-VHD computer\base.vhdx` (administrator): it must say `VhdFormat: VHDX`, `VhdType: Dynamic`, `Size` about 3 GB. If
   Windows calls the file corrupt, `vhdx.rs` has a mistake: report the `Get-VHD` error; the fallback is a `qemu-img
   convert -O vhdx -o subformat=dynamic` copy put in as `base.vhdx`), `first_boot`, `desktop`.
6. During `first_boot`, `Get-VM` does **not** list it (HCS machines are not Hyper-V Manager VMs); `hcsdiag list` (in an
   administrator prompt) shows `labib-computer-<12 hex>`. If the boot fails at once, look at `computer\logs` and the
   error text of `status` (`failed.message`): HCS's own message is in it.
   Things that may need a change in `hcs.rs` if the machine does not boot: add `Uefi.BootThis` for the disk; the SCSI
   controller key; `SchemaVersion` 2.1 vs 2.5.
7. `screen.open`, `screen.shot`, `run {"command":"uname -m; ls /sys/bus/vmbus/devices | head"}`, `files.*` as in the Mac
   list (steps 8 and 9); `pause`/`resume` map to `HcsPause/ResumeComputeSystem`.
8. **The link**: the first thing to prove is that the helper answers over hvsocket (`first_boot` ends and `status` says
   `running`). If the machine starts (`hcsdiag list` shows it) but `labib-vmd` never reaches the helper ("the machine did
   not answer in time"), the guest may lack `hv_sock`, or the service ids are not accepted. The machine has no login
   password, so look at the kernel instead: in any Debian 13 cloud VM (or the `linux-image-cloud-*` package's config)
   `grep -E 'CONFIG_(HYPERV|HYPERV_VSOCKETS|HYPERV_STORAGE|HYPERV_UTILS)=' /boot/config-*` must show `y` or `m` for all
   four. If they do, the service ids or the HCS document are what to change (`hcs.rs`; report the exact error).
9. **No network**: `Get-VM`-less check: `run {"command":"ip -brief link"}` shows only `lo`; the door works as on the Mac.
10. `stop` ends the machine (`hcsdiag list` empty); kill `labib-vmd.exe` with `Stop-Process -Force` while it runs: the
    machine ends (`ShouldTerminateOnLastHandleClosed`).
11. Optional: a second user account on the same PC cannot reach the machine's sockets (the service security descriptors
    name SYSTEM, Administrators and the first user only).

### C. Windows Home (8.3)

On a Windows Home PC: `labib-vmd.exe --data %TEMP%\labib-data`, `status` must be `not_available` with
`unavailable: "windows_home"` and `cloud_instead: true`; in the app, Settings > Computer shows the Windows Home text in
Arabic and English and offers the cloud computer. (Windows Home with only the "Virtual Machine Platform" feature on is
still `windows_home`: the edition decides, as the plan says.)

### What to send back

For each step that failed: the step number, `labib-vmd`'s stderr, `computer/logs/*` (`labib-vz.log`,
`serial.log`), and on Windows the `Get-VHD` output and `hcsdiag list`. Say whether the Mac was Apple Silicon or
Intel, the macOS version, the Windows edition and build.

## Packaging layout

`./build.sh` stages what a package puts in `lib/labib/` (the portable folder's `lib/labib/`, the .deb's
`/usr/lib/labib/`, the AppImage's `usr/lib/labib/`; in Electron, `process.resourcesPath/lib/labib/` works too, and
`locateVmd` in `@labib/vm-client` looks in all of these):

```
lib/labib/
  labib-vmd              the sidecar (MIT); labib-vmd.exe on Windows
  labib-vm-guest         the helper copied into the machine on every boot (MIT, static musl, the machine's architecture)
  cloud-hypervisor       Linux only: Cloud Hypervisor v54.1, the project's static x86_64 release
  CLOUDHV.fd             Linux only: Cloud Hypervisor's own OVMF build, release ch-97eeb7b09
  labib-vz               macOS only: the Swift helper (MIT), signed with the virtualization entitlement
  licenses/              the texts below
```

Windows needs nothing besides `labib-vmd.exe` and `labib-vm-guest` (Hyper-V is part of Windows).
`locateVmd` and `locateVz` in `@labib/vm-client` look in all of these places; `locateVz` only on a Mac.

Debian 13's cloud image is not in any package: Labib downloads it (342 MB amd64, 338 MB arm64, HTTPS, pinned size and
checksums) from cloud.debian.org on the set-up page, after the person's yes.

## Licences of what ships

| Program | Licence | Text |
|---|---|---|
| `labib-vmd`, `labib-vm-guest`, `labib-vz` | MIT, Aziz Ahmed 2026 | `LICENSE` |
| `cloud-hypervisor` (v54.1, github.com/cloud-hypervisor/cloud-hypervisor) | Apache-2.0, and BSD-3-Clause for some files | `licenses/cloud-hypervisor-LICENSE-APACHE`, `licenses/cloud-hypervisor-LICENSE-BSD-3-Clause` |
| `CLOUDHV.fd` (OVMF, github.com/cloud-hypervisor/edk2, `ch-97eeb7b09`) | BSD-2-Clause-Patent (EDK II) | `licenses/edk2-License.txt` |
| musl libc inside the static `labib-vm-guest` | MIT | `licenses/musl-COPYRIGHT` |
| Rust crates linked into `labib-vmd` (serde, serde_json, image, base64, sha2, miniz_oxide, reqwest + rustls/ring, libc; on Windows the `windows` crates) | MIT and/or Apache-2.0 mostly (ring: ISC-style; webpki-roots: MPL-2.0 data); list them with `cargo metadata` when packaging | |
| Apple's Virtualization and Security frameworks (linked by `labib-vz`, part of macOS) | Apple's | not redistributed |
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

## What cannot be checked without a Mac and Windows (phase 8)

Checked on Linux: the unit tests of everything platform-independent (the image pick per architecture, the qcow2 reader
with compressed clusters, the raw and VHDX disks with an independent VHDX parser and every checksum, the HCS JSON
document, hvsocket service ids and SDDL, the `labib-vz` line protocol against shared vectors, the macOS process driving
against a fake `labib-vz` written in `sh`, the typed `Unavailable` reasons and their TypeScript texts, `locateVz`); and the
Mac and Windows Rust code was **type-checked** (not run) for `aarch64-apple-darwin` and `x86_64-pc-windows-msvc` with
`cargo check -Zbuild-std` (`RUSTC_BOOTSTRAP=1 cargo check -p labib-vm -p labib-vmd --tests --no-default-features
-Zbuild-std=std,panic_abort --target <triple>`; `--no-default-features` leaves out the download, whose TLS library
needs a C cross-compiler).

**Never run, anywhere:** the Swift package (not even compiled: no Swift here; the `Package.swift`, `Sources` and `Tests`
were written against Apple's documented API from memory), `labib-vz` against a real `VZVirtualMachine`, `codesign` and
notarization, the macOS `clonefile` path, every HCS call and the JSON against a real HCS (field names and the
`Iso` attachment type are from Microsoft's schema as hcsshim uses it; whether `Uefi.BootThis` is needed, the SCSI
controller key and the schema version are guesses to confirm), AF_HYPERV (the `SOCKADDR_HV` layout, the connect-timeout
option, binding to the runtime id), the HRESULT values mapped to `HyperVOff`/`HyperVDenied`, the registry read of the
edition, the VHDX file against Hyper-V (it matches the specification and my own parser, nothing more), booting Debian's
arm64 image under Virtualization.framework or its kernel under Hyper-V (`hv_sock`, `hv_storvsc`, `hv_utils`), the arm64
guest helper cross-build, and the arm64 image's SHA-256 (empty on purpose). The checklist above is how each one is
proved.
