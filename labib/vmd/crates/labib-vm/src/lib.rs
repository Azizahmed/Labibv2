// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The agents' computer: one private virtual machine per Labib data folder,
//! run by a [`Hypervisor`] (Cloud Hypervisor on Linux with KVM; a fake in
//! tests; Virtualization.framework on macOS and Hyper-V on Windows, see the README), with
//! a screen for each agent read by Labib's own VNC client, a network door
//! decided per host, files under `/workspace`, and commands.
//!
//! Taken from the Rust Labib's `labib-vm` (MIT). Pruned: the agent's
//! command line (`agent.rs`) and its safety gate (`safety.rs`), which belong
//! to the Rust app's own approval system; here every agent action is
//! approved by the app that drives `labib-vmd`, and only the door asks
//! through this crate ([`door::DoorGate`]).
//!
//! Everything the machine sends is untrusted: the agent controls it.

mod computer;
pub mod disk;
pub mod door;
#[cfg(unix)]
pub mod fake;
pub mod hcs;
pub mod hypervisor;
pub mod image;
pub mod keys;
pub mod qcow2;
pub mod qcow2_read;
pub mod rfb;
mod screen;
pub mod seed;
pub mod tools;
pub mod vhdx;
pub mod vz_protocol;

/// Cloud Hypervisor on Linux (KVM).
#[cfg(target_os = "linux")]
pub mod cloud_hypervisor;
/// The Unix-socket vsock link that Cloud Hypervisor and `labib-vz` share.
#[cfg(unix)]
pub mod vsock_unix;
/// Virtualization.framework through the `labib-vz` helper (macOS). The
/// process driving is plain Unix, so its tests run on Linux too.
#[cfg(unix)]
pub mod macos;
/// Hyper-V through the Host Compute Service (Windows only).
#[cfg(windows)]
pub mod hyperv;

use std::io::Write;
use std::path::Path;

pub use computer::{
    Computer, ComputerConfig, DESKTOP_PACKAGES, Listing, Ran, SETUP_HOSTS, SetupPlan, SetupStep,
    Status,
};
pub use door::{DoorGate, DoorRequest, RefuseAll, Verdict};
pub use hypervisor::{Duplex, Hypervisor, Listener, MachineSpec, Unsupported, Vm};
pub use labib_vm_guest::proto::{Entry, WORKSPACE, workspace_path_ok};
pub use rfb::Frame;
pub use screen::{Button, DEFAULT_HEIGHT, DEFAULT_WIDTH, Driver, Input, InputError, Screen};
pub use tools::{Tools, Unavailable};

/// The folder of the machine inside the data folder.
pub const COMPUTER_DIR: &str = "computer";

/// The person's settings for the machine.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Settings {
    /// The computer is on; turned off, nothing starts it.
    pub on: bool,
    /// Processors (1 to 16).
    pub cpus: u8,
    /// Memory in MiB (1024 to 32768).
    pub memory_mib: u32,
    /// Disk in GiB (8 to 1024); a disk only grows.
    pub disk_gib: u32,
    /// Minutes without use before the machine pauses (1 to 1440); `None` is
    /// never.
    pub sleep_after_min: Option<u32>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            on: true,
            cpus: 2,
            memory_mib: 4096,
            disk_gib: 32,
            sleep_after_min: Some(20),
        }
    }
}

impl Settings {
    /// The same settings with every number kept in range.
    pub fn bounded(mut self) -> Self {
        self.cpus = self.cpus.clamp(1, 16);
        self.memory_mib = self.memory_mib.clamp(1024, 32768);
        self.disk_gib = self.disk_gib.clamp(8, 1024);
        self.sleep_after_min = self.sleep_after_min.map(|m| m.clamp(1, 1440));
        self
    }
}

/// Why something the computer was asked did not happen.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("the agents' computer is not set up yet (Settings › Computer)")]
    NotSetUp,
    #[error("the agents' computer cannot run here: {0}")]
    NotAvailable(Unavailable),
    #[error("the agents' computer is turned off in Settings")]
    TurnedOff,
    #[error("the agents' computer is being set up")]
    SettingUp,
    #[error("the agents' computer stopped: {0}")]
    Stopped(String),
    #[error("the machine said: {0}")]
    Machine(String),
    #[error("the link into the machine failed: {0}")]
    Link(std::io::Error),
    #[error(transparent)]
    Image(#[from] image::ImageError),
    #[error(transparent)]
    Input(#[from] InputError),
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

/// Text from the machine made safe to show: control and bidirectional
/// formatting characters taken out (new lines and tabs kept when
/// `max_chars` allows text), at most `max_chars` characters.
pub fn clean(text: &str, max_chars: usize) -> String {
    text.chars()
        .filter(|c| {
            !(c.is_control() && *c != '\n' && *c != '\t')
                && !matches!(*c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{061c}')
        })
        .take(max_chars)
        .collect()
}

/// Writes `bytes` to `path` all or nothing: into a file beside it, then
/// renamed into place (mode 0600).
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    let name = path
        .file_name()
        .ok_or_else(|| std::io::Error::other("that names no file"))?;
    let part = dir.join(format!(".{}.part", name.to_string_lossy()));
    let _ = std::fs::remove_file(&part);
    let result = (|| {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut f = options.open(&part)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        std::fs::rename(&part, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result
}

#[cfg(test)]
mod tests {
    #[test]
    fn text_from_the_machine_is_cleaned() {
        assert_eq!(
            super::clean("a\u{202e}b\u{0}c\nd\u{1b}[0m", 100),
            "abc\nd[0m"
        );
        assert_eq!(super::clean("abcdef", 3), "abc");
    }

    #[test]
    fn settings_are_kept_in_range() {
        let s = super::Settings {
            cpus: 0,
            memory_mib: 1,
            disk_gib: 5000,
            sleep_after_min: Some(0),
            ..Default::default()
        }
        .bounded();
        assert_eq!((s.cpus, s.memory_mib, s.disk_gib), (1, 1024, 1024));
        assert_eq!(s.sleep_after_min, Some(1));
    }

    #[test]
    fn atomic_writes_replace_whole_files() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("ready");
        super::write_atomic(&p, b"1\n").unwrap();
        super::write_atomic(&p, b"2\n").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"2\n");
        assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);
    }
}
