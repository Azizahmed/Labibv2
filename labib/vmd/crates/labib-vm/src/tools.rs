// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Where the programs the machine runs on are, and whether this computer
//! can run it at all (`docs/contracts/computer.md` §2).

use std::path::{Path, PathBuf};

/// Names a package carries next to `labib` (scripts/package.sh).
pub const CLOUD_HYPERVISOR: &str = "cloud-hypervisor";
pub const FIRMWARE: &str = "CLOUDHV.fd";
pub const GUEST: &str = "labib-vm-guest";

/// The development cache's names (scripts/fetch-vm-tools.sh).
pub const CACHE_CLOUD_HYPERVISOR: &str = "cloud-hypervisor-v54.1";
pub const CACHE_FIRMWARE: &str = "CLOUDHV-ch-97eeb7b09.fd";

/// The environment a development build reads.
pub const ENV_CLOUD_HYPERVISOR: &str = "LABIB_CLOUD_HYPERVISOR";
pub const ENV_FIRMWARE: &str = "LABIB_VM_FIRMWARE";
pub const ENV_GUEST: &str = "LABIB_VM_GUEST";
pub const ENV_CACHE: &str = "LABIB_VM_CACHE";

/// The three files the machine needs on the host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tools {
    pub cloud_hypervisor: PathBuf,
    pub firmware: PathBuf,
    /// The helper copied into the machine (a static musl binary).
    pub guest: PathBuf,
}

/// Why the machine cannot run here, in English for the person (the app
/// may word it in their language from [`Unavailable`]'s kind).
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum Unavailable {
    #[error(
        "this computer has no KVM (/dev/kvm is missing): virtualisation is off in its firmware, or not supported"
    )]
    NoKvm,
    #[error(
        "/dev/kvm is there but you may not use it (add yourself to the kvm group, then sign in again)"
    )]
    KvmDenied,
    #[error("{0} is not with this copy of Labib")]
    Missing(String),
    #[error("the agents' computer runs only on x86_64 Linux")]
    NotThisPlatform,
}

impl Tools {
    /// Finds the tools: each from its environment variable when set; else
    /// next to the running program (a package); else, in a development
    /// build, in the cache filled by `scripts/fetch-vm-tools.sh` and the
    /// workspace's musl build of the helper.
    pub fn locate() -> Result<Tools, Unavailable> {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(Path::to_path_buf));
        let cache = std::env::var_os(ENV_CACHE).map(PathBuf::from).or_else(|| {
            std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache/labib-vm-dev"))
        });
        let find = |env: &str, packaged: &str, dev: Option<PathBuf>, what: &str| {
            if let Some(p) = std::env::var_os(env) {
                let p = PathBuf::from(p);
                return if p.is_file() {
                    Ok(p)
                } else {
                    Err(Unavailable::Missing(format!(
                        "{what} ({env}={})",
                        p.display()
                    )))
                };
            }
            if let Some(dir) = &exe_dir {
                for candidate in [dir.join(packaged), dir.join("../lib/labib").join(packaged)] {
                    if candidate.is_file() {
                        return Ok(candidate);
                    }
                }
            }
            if cfg!(debug_assertions) {
                if let Some(p) = dev {
                    if p.is_file() {
                        return Ok(p);
                    }
                }
            }
            Err(Unavailable::Missing(what.to_string()))
        };
        let guest_dev = exe_dir.as_ref().and_then(|d| {
            // target/<profile>/[deps/] → target/x86_64-unknown-linux-musl/release/
            d.ancestors()
                .find(|a| a.file_name().is_some_and(|n| n == "target"))
                .map(|t| t.join("x86_64-unknown-linux-musl/release").join(GUEST))
        });
        Ok(Tools {
            cloud_hypervisor: find(
                ENV_CLOUD_HYPERVISOR,
                CLOUD_HYPERVISOR,
                cache.as_ref().map(|c| c.join(CACHE_CLOUD_HYPERVISOR)),
                "Cloud Hypervisor",
            )?,
            firmware: find(
                ENV_FIRMWARE,
                FIRMWARE,
                cache.as_ref().map(|c| c.join(CACHE_FIRMWARE)),
                "the machine's firmware",
            )?,
            guest: find(
                ENV_GUEST,
                GUEST,
                guest_dev,
                "Labib's helper for the machine",
            )?,
        })
    }
}

/// Whether this computer can run a machine: x86_64 Linux with a KVM the
/// person may open for reading and writing.
pub fn kvm() -> Result<(), Unavailable> {
    kvm_at(Path::new("/dev/kvm"))
}

pub fn kvm_at(path: &Path) -> Result<(), Unavailable> {
    if !cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        return Err(Unavailable::NotThisPlatform);
    }
    if !path.exists() {
        return Err(Unavailable::NoKvm);
    }
    match std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
    {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => Err(Unavailable::KvmDenied),
        Err(_) => Err(Unavailable::NoKvm),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kvm_is_checked_by_opening_it() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(kvm_at(&tmp.path().join("kvm")), Err(Unavailable::NoKvm));
        let file = tmp.path().join("kvm");
        std::fs::write(&file, "").unwrap();
        assert_eq!(kvm_at(&file), Ok(()));
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o400)).unwrap();
        // (Root may open it anyway; tests do not run as root.)
        if unsafe { libc::geteuid() } != 0 {
            assert_eq!(kvm_at(&file), Err(Unavailable::KvmDenied));
        }
    }
}
