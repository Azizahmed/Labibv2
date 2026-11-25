// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Where the programs the machine runs on are, and whether this computer
//! can run it at all (`docs/contracts/computer.md` §2; docs/PLAN.md, 8.0).
//!
//! What "can run it" means is each platform's own question, answered by its
//! [`crate::Hypervisor::available`]:
//!
//! | Platform | Hypervisor | Needs |
//! |---|---|---|
//! | Linux x86_64 | Cloud Hypervisor | `/dev/kvm` the person may open ([`kvm`]), `cloud-hypervisor`, firmware, the helper |
//! | macOS 13 or newer | Virtualization.framework through `labib-vz` | the signed helper `labib-vz` ([`Tools::locate_vz`]) saying the framework works here, the helper for the machine |
//! | Windows 10 or 11 Pro, Enterprise, Education | Hyper-V through HCS | not Windows Home, Hyper-V on, the person allowed to manage it, the helper for the machine |
//! | anything else, Windows Home | none | nothing: [`Unavailable::cloud_instead`] says the app should offer the cloud computer |

use crate::image;
use std::path::{Path, PathBuf};

/// Names a package carries next to `labib` (scripts/package.sh).
pub const CLOUD_HYPERVISOR: &str = "cloud-hypervisor";
pub const FIRMWARE: &str = "CLOUDHV.fd";
pub const GUEST: &str = "labib-vm-guest";
/// The macOS helper that drives Virtualization.framework
/// (`labib/vmd/macos/labib-vz`).
pub const LABIB_VZ: &str = "labib-vz";

/// The development cache's names (scripts/fetch-vm-tools.sh).
pub const CACHE_CLOUD_HYPERVISOR: &str = "cloud-hypervisor-v54.1";
pub const CACHE_FIRMWARE: &str = "CLOUDHV-ch-97eeb7b09.fd";

/// The environment a development build reads.
pub const ENV_CLOUD_HYPERVISOR: &str = "LABIB_CLOUD_HYPERVISOR";
pub const ENV_FIRMWARE: &str = "LABIB_VM_FIRMWARE";
pub const ENV_GUEST: &str = "LABIB_VM_GUEST";
pub const ENV_CACHE: &str = "LABIB_VM_CACHE";
pub const ENV_VZ: &str = "LABIB_VZ";

/// The three files the machine needs on the host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tools {
    pub cloud_hypervisor: PathBuf,
    pub firmware: PathBuf,
    /// The helper copied into the machine (a static musl binary).
    pub guest: PathBuf,
}

/// Why the machine cannot run here, in English for the person (the app
/// words it in their language from [`Unavailable::kind`]).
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
    #[error("the agents' computer does not run on this kind of computer")]
    NotThisPlatform,
    #[error("the agents' computer needs macOS 13 (Ventura) or newer")]
    MacTooOld,
    #[error(
        "this computer cannot run virtual machines (Apple's Virtualization framework says it is not supported here)"
    )]
    VirtualizationUnsupported,
    #[error(
        "Labib's helper for the machine is not signed to run virtual machines (a damaged or unofficial copy of Labib)"
    )]
    NotEntitled,
    #[error(
        "the agents' computer needs Windows 10 or 11 Pro, Enterprise or Education: Windows Home has no Hyper-V. Use the cloud computer instead"
    )]
    WindowsHome,
    #[error(
        "Hyper-V is not turned on (Windows Features, Hyper-V, then restart) or virtualisation is off in this computer's firmware"
    )]
    HyperVOff,
    #[error(
        "Labib may not manage virtual machines here (add this user to the \"Hyper-V Administrators\" group, then sign in again)"
    )]
    HyperVDenied,
}

impl Unavailable {
    /// The stable word programs read (`status.unavailable`, an error's
    /// `data.kind`).
    pub fn kind(&self) -> &'static str {
        match self {
            Self::NoKvm => "no_kvm",
            Self::KvmDenied => "kvm_denied",
            Self::Missing(_) => "missing_tool",
            Self::NotThisPlatform => "not_this_platform",
            Self::MacTooOld => "macos_too_old",
            Self::VirtualizationUnsupported => "virtualization_unsupported",
            Self::NotEntitled => "not_entitled",
            Self::WindowsHome => "windows_home",
            Self::HyperVOff => "hyperv_off",
            Self::HyperVDenied => "hyperv_denied",
        }
    }

    /// Whether nothing the person can do here will make the local computer
    /// run, so the app should offer the cloud computer instead (a Windows
    /// Home computer, a Mac too old, a kind of computer with no hypervisor
    /// of ours). The other reasons have a fix (turn Hyper-V on, join a
    /// group, install the missing file).
    pub fn cloud_instead(&self) -> bool {
        matches!(
            self,
            Self::WindowsHome
                | Self::MacTooOld
                | Self::VirtualizationUnsupported
                | Self::NotThisPlatform
        )
    }
}

/// Finds the files of a package or a development tree.
struct Finder {
    exe_dir: Option<PathBuf>,
    cache: Option<PathBuf>,
}

impl Finder {
    fn new() -> Self {
        Self {
            exe_dir: std::env::current_exe()
                .ok()
                .and_then(|e| e.parent().map(Path::to_path_buf)),
            cache: std::env::var_os(ENV_CACHE).map(PathBuf::from).or_else(|| {
                std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache/labib-vm-dev"))
            }),
        }
    }

    /// `<workspace>/target`, when the program runs from a development
    /// build.
    fn target_dir(&self) -> Option<PathBuf> {
        self.exe_dir.as_ref().and_then(|d| {
            d.ancestors()
                .find(|a| a.file_name().is_some_and(|n| n == "target"))
                .map(Path::to_path_buf)
        })
    }

    /// The file from its environment variable when set; else next to the
    /// running program (a package); else, in a development build, `dev`.
    fn find(
        &self,
        env: &str,
        packaged: &str,
        dev: Option<PathBuf>,
        what: &str,
    ) -> Result<PathBuf, Unavailable> {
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
        if let Some(dir) = &self.exe_dir {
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
    }

    fn guest(&self) -> Result<PathBuf, Unavailable> {
        // target/<guest triple>/release/ (the machine's own architecture).
        let dev = self.target_dir().and_then(|t| {
            image::guest_target(std::env::consts::ARCH)
                .map(|triple| t.join(triple).join("release").join(GUEST))
        });
        self.find(
            ENV_GUEST,
            GUEST,
            dev,
            "Labib's helper for the machine",
        )
    }
}

impl Tools {
    /// Finds the tools: each from its environment variable when set; else
    /// next to the running program (a package); else, in a development
    /// build, in the cache filled by `scripts/fetch-vm-tools.sh` and the
    /// workspace's musl build of the helper.
    pub fn locate() -> Result<Tools, Unavailable> {
        let f = Finder::new();
        Ok(Tools {
            cloud_hypervisor: f.find(
                ENV_CLOUD_HYPERVISOR,
                CLOUD_HYPERVISOR,
                f.cache.as_ref().map(|c| c.join(CACHE_CLOUD_HYPERVISOR)),
                "Cloud Hypervisor",
            )?,
            firmware: f.find(
                ENV_FIRMWARE,
                FIRMWARE,
                f.cache.as_ref().map(|c| c.join(CACHE_FIRMWARE)),
                "the machine's firmware",
            )?,
            guest: f.guest()?,
        })
    }

    /// The helper copied into the machine, alone: what Hyper-V needs from
    /// the host besides Windows itself.
    pub fn locate_guest() -> Result<PathBuf, Unavailable> {
        Finder::new().guest()
    }

    /// The macOS helper `labib-vz` (`LABIB_VZ`, else beside the program, else
    /// in a development build of `labib/vmd/macos/labib-vz`).
    pub fn locate_vz() -> Result<PathBuf, Unavailable> {
        let f = Finder::new();
        // <vmd>/target/<profile>/labib-vmd → <vmd>/macos/labib-vz/.build/release/labib-vz
        let dev = f.target_dir().and_then(|t| {
            t.parent().map(|vmd| {
                vmd.join("macos")
                    .join("labib-vz")
                    .join(".build")
                    .join("release")
                    .join(LABIB_VZ)
            })
        });
        f.find(ENV_VZ, LABIB_VZ, dev, "Labib's helper for macOS (labib-vz)")
    }
}

/// Whether this computer can run a machine with Cloud Hypervisor: x86_64
/// Linux with a KVM the person may open for reading and writing.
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

    fn every_reason() -> Vec<Unavailable> {
        vec![
            Unavailable::NoKvm,
            Unavailable::KvmDenied,
            Unavailable::Missing("x".into()),
            Unavailable::NotThisPlatform,
            Unavailable::MacTooOld,
            Unavailable::VirtualizationUnsupported,
            Unavailable::NotEntitled,
            Unavailable::WindowsHome,
            Unavailable::HyperVOff,
            Unavailable::HyperVDenied,
        ]
    }

    #[test]
    fn every_reason_has_its_own_stable_word_and_a_sentence() {
        let kinds: Vec<&str> = every_reason().iter().map(Unavailable::kind).collect();
        let mut sorted = kinds.clone();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted.len(), kinds.len(), "{kinds:?}");
        assert!(kinds.iter().all(|k| k.chars().all(|c| c.is_ascii_lowercase() || c == '_')));
        assert!(every_reason().iter().all(|u| u.to_string().len() > 20));
        assert_eq!(Unavailable::WindowsHome.kind(), "windows_home");
        assert_eq!(Unavailable::NoKvm.kind(), "no_kvm");
    }

    #[test]
    fn only_a_reason_with_no_fix_suggests_the_cloud_computer() {
        let cloud: Vec<&str> = every_reason()
            .iter()
            .filter(|u| u.cloud_instead())
            .map(Unavailable::kind)
            .collect();
        assert_eq!(
            cloud,
            [
                "not_this_platform",
                "macos_too_old",
                "virtualization_unsupported",
                "windows_home"
            ]
        );
        // The fixable ones keep the person on the local computer's page.
        assert!(!Unavailable::HyperVOff.cloud_instead());
        assert!(!Unavailable::HyperVDenied.cloud_instead());
        assert!(!Unavailable::Missing("x".into()).cloud_instead());
        assert!(Unavailable::WindowsHome.to_string().contains("cloud computer"));
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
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
