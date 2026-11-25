// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The seam between the agents' computer and whatever runs the machine
//! (docs/PLAN.md, 8.0). Everything above this file (the set-up, the screens,
//! the door, the files, the idle watcher) talks to a [`Hypervisor`] and the
//! [`Vm`] it started, never to Cloud Hypervisor:
//!
//! | Hypervisor | Where | Link into the machine |
//! |---|---|---|
//! | [`crate::cloud_hypervisor::CloudHypervisor`] | Linux x86_64 (KVM) | Cloud Hypervisor's vsock Unix socket |
//! | [`crate::fake::FakeHypervisor`] | tests and `labib-vmd --fake` | in-process socket pairs, no machine |
//! | [`crate::macos::VirtualizationFramework`] | macOS (Apple Silicon and Intel) | `VZVirtioSocketDevice`, relayed by the `labib-vz` helper to Unix sockets |
//! | `hyperv::HyperV` (Windows only) | Windows Pro and Enterprise, through HCS | hvsocket (`AF_HYPERV`) |
//!
//! The link is a plain byte stream per purpose ([`Duplex`]); the helper's
//! protocol (`labib_vm_guest::proto`) rides on it unchanged on every
//! platform.

use crate::disk::DiskKind;
use crate::tools::Unavailable;
use std::io::{self, Read, Write};
#[cfg(unix)]
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

/// Everything one start needs, in terms every hypervisor understands.
#[derive(Clone, Debug)]
pub struct MachineSpec {
    /// The machine's disk, in the format [`Hypervisor::disk_kind`] says.
    pub disk: PathBuf,
    /// The cloud-init seed, an ISO 9660 image labelled `cidata`.
    pub seed: PathBuf,
    /// The base image the disk is a layer over (a sandbox may need to allow
    /// reading it).
    pub base: PathBuf,
    /// A private folder for the hypervisor's sockets.
    pub run: PathBuf,
    /// A folder for the serial log and the hypervisor's own log.
    pub logs: PathBuf,
    pub cpus: u8,
    pub memory_mib: u32,
}

/// A byte stream into or out of the machine, whatever carries it (a Unix
/// socket on Linux, `VZVirtioSocketConnection` on macOS, an hvsocket on
/// Windows).
pub trait Duplex: Read + Write + Send + Sync {
    /// A second handle on the same stream (one thread reads, one writes).
    fn try_clone_duplex(&self) -> io::Result<Box<dyn Duplex>>;
    /// Ends the stream both ways (a blocked reader returns).
    fn shutdown(&self) -> io::Result<()>;
    fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()>;
    fn set_write_timeout(&self, timeout: Option<Duration>) -> io::Result<()>;
}

#[cfg(unix)]
impl Duplex for UnixStream {
    fn try_clone_duplex(&self) -> io::Result<Box<dyn Duplex>> {
        Ok(Box::new(self.try_clone()?))
    }
    fn shutdown(&self) -> io::Result<()> {
        UnixStream::shutdown(self, std::net::Shutdown::Both)
    }
    fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        UnixStream::set_read_timeout(self, timeout)
    }
    fn set_write_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        UnixStream::set_write_timeout(self, timeout)
    }
}

/// The host's side of connections the machine makes to a host port (the
/// door).
pub trait Listener: Send + Sync {
    /// A connection waiting now, or `None` (never blocks for long).
    fn try_accept(&self) -> io::Result<Option<Box<dyn Duplex>>>;
}

/// A Unix socket listener, polled without blocking.
#[cfg(unix)]
pub struct UnixListenerPoll(pub UnixListener);

#[cfg(unix)]
impl Listener for UnixListenerPoll {
    fn try_accept(&self) -> io::Result<Option<Box<dyn Duplex>>> {
        self.0.set_nonblocking(true)?;
        match self.0.accept() {
            Ok((conn, _)) => {
                conn.set_nonblocking(false)?;
                Ok(Some(Box::new(conn)))
            }
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => Ok(None),
            Err(e) => Err(e),
        }
    }
}

/// A started machine.
pub trait Vm: Send + Sync {
    /// Whether the machine's process (or partition) still runs.
    fn alive(&self) -> bool;
    /// Waits for the machine to end; `true` when it did within `timeout`.
    fn wait_exit(&self, timeout: Duration) -> bool;
    /// Stops the machine's processors, keeping its memory (it wakes on
    /// [`Vm::resume`]).
    fn pause(&self) -> io::Result<()>;
    fn resume(&self) -> io::Result<()>;
    /// Whether the machine is paused now.
    fn paused(&self) -> io::Result<bool>;
    /// The virtual power button: the guest shuts itself down.
    fn power_button(&self) -> io::Result<()>;
    /// Ends the machine: asks the hypervisor to shut down, and after `grace`
    /// kills it.
    fn kill(&self, grace: Duration);
    /// Whether [`Vm::connect`] may work yet (the link exists).
    fn link_ready(&self) -> bool;
    /// A stream to `port` in the machine, within `timeout`.
    fn connect(&self, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>>;
    /// Listens for the machine's connections to host `port`.
    fn listen(&self, port: u32) -> io::Result<Box<dyn Listener>>;
    /// A few words from the hypervisor's own log, for an error when the
    /// machine ended while starting.
    fn log_tail(&self) -> String {
        String::new()
    }
}

/// What runs machines on this computer.
pub trait Hypervisor: Send + Sync {
    /// A short name for status and logs (`cloud-hypervisor`, `fake`).
    fn name(&self) -> &'static str;
    /// Whether this computer can run a machine at all (KVM for Cloud
    /// Hypervisor, the virtualization entitlement on a Mac, Hyper-V on
    /// Windows) and everything the hypervisor needs is here.
    fn available(&self) -> Result<(), Unavailable>;
    /// The format of the disk this hypervisor boots (see [`crate::disk`]):
    /// the set-up makes the machine's disk in it.
    fn disk_kind(&self) -> DiskKind {
        DiskKind::Qcow2Overlay
    }
    /// Starts a machine. The caller waits for its helper to answer.
    fn start(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>>;
}

/// The hypervisor of a platform with none: always unavailable, with the
/// reason.
pub struct Unsupported(pub Unavailable);

impl Hypervisor for Unsupported {
    fn name(&self) -> &'static str {
        "none"
    }
    fn available(&self) -> Result<(), Unavailable> {
        Err(self.0.clone())
    }
    fn start(&self, _spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        Err(io::Error::other(self.0.to_string()))
    }
}
