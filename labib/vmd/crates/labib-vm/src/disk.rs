// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's own disk, in the format its hypervisor reads
//! (docs/PLAN.md, 8.0 to 8.2). The pinned cloud image is a qcow2; each
//! hypervisor says what it needs through [`crate::Hypervisor::disk_kind`]:
//!
//! | Kind | Hypervisor | The machine's disk |
//! |---|---|---|
//! | [`DiskKind::Qcow2Overlay`] | Cloud Hypervisor (Linux) | a qcow2 layer over the image ([`crate::qcow2`]) |
//! | [`DiskKind::Raw`] | Virtualization.framework (macOS) | `base.raw`, the image unpacked once ([`crate::qcow2_read`]), then a copy-on-write clone of it (`clonefile` on APFS) |
//! | [`DiskKind::Vhdx`] | Hyper-V (Windows) | `base.vhdx`, the image converted once ([`crate::vhdx`]), then a copy of it |
//!
//! All three are made and grown by Labib; nothing here runs `qemu-img`.

use crate::{qcow2, qcow2_read, vhdx};
use std::io;
use std::path::{Path, PathBuf};

/// What a hypervisor reads its disk as.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DiskKind {
    Qcow2Overlay,
    Raw,
    Vhdx,
}

impl DiskKind {
    /// The machine's disk file in `<data>/computer/`.
    pub const fn file_name(self) -> &'static str {
        match self {
            Self::Qcow2Overlay => "disk.qcow2",
            Self::Raw => "disk.raw",
            Self::Vhdx => "disk.vhdx",
        }
    }

    /// The converted image the disk was cloned from (`None`: the disk is a
    /// layer over the downloaded image itself).
    pub const fn base_name(self) -> Option<&'static str> {
        match self {
            Self::Qcow2Overlay => None,
            Self::Raw => Some("base.raw"),
            Self::Vhdx => Some("base.vhdx"),
        }
    }
}

fn too_small() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        "the disk would be smaller than the image",
    )
}

/// Makes `<dir>/<kind's disk file>`, `size` bytes, from the checked image
/// at `image` (the qcow2 as downloaded). The converted base is made once
/// and kept; `progress(done, total)` counts bytes of the conversion
/// (returning `false` stops it with `ErrorKind::Interrupted`). Refuses to
/// replace a disk.
pub fn create(
    kind: DiskKind,
    dir: &Path,
    image: &Path,
    size: u64,
    progress: &mut dyn FnMut(u64, u64) -> bool,
) -> io::Result<PathBuf> {
    let disk = dir.join(kind.file_name());
    match kind {
        DiskKind::Qcow2Overlay => {
            qcow2::create_overlay(&disk, &std::fs::canonicalize(image)?, size)?;
        }
        DiskKind::Raw => {
            let base = convert_once(dir, kind, image, progress, qcow2_read::convert_to_raw)?;
            let virtual_size = std::fs::metadata(&base)?.len();
            if size < virtual_size {
                return Err(too_small());
            }
            clone_file(&base, &disk)?;
            if let Err(e) = std::fs::OpenOptions::new()
                .write(true)
                .open(&disk)
                .and_then(|f| f.set_len(size))
            {
                let _ = std::fs::remove_file(&disk);
                return Err(e);
            }
        }
        DiskKind::Vhdx => {
            let base = convert_once(dir, kind, image, progress, vhdx::convert_qcow2)?;
            if size < vhdx::read_size(&base)? {
                return Err(too_small());
            }
            copy_new(&base, &disk)?;
            if let Err(e) = vhdx::grow(&disk, size) {
                let _ = std::fs::remove_file(&disk);
                return Err(e);
            }
        }
    }
    Ok(disk)
}

type Convert = fn(&Path, &Path, &mut dyn FnMut(u64, u64) -> bool) -> io::Result<()>;

/// The converted base of `kind` in `dir`: made through a part file when it
/// is not there.
fn convert_once(
    dir: &Path,
    kind: DiskKind,
    image: &Path,
    progress: &mut dyn FnMut(u64, u64) -> bool,
    convert: Convert,
) -> io::Result<PathBuf> {
    let base = dir.join(kind.base_name().unwrap_or_default());
    if base.is_file() {
        return Ok(base);
    }
    let part = base.with_extension("part");
    let _ = std::fs::remove_file(&part);
    convert(image, &part, progress)?;
    std::fs::rename(&part, &base)?;
    Ok(base)
}

/// A copy-on-write clone where the file system has them (APFS), else a
/// copy.
fn clone_file(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::ffi::OsStrExt;
        let c = |p: &Path| {
            std::ffi::CString::new(p.as_os_str().as_bytes())
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a path with a NUL"))
        };
        let (src, dst) = (c(from)?, c(to)?);
        // SAFETY: both are valid NUL-terminated paths for the call.
        if unsafe { libc::clonefile(src.as_ptr(), dst.as_ptr(), 0) } == 0 {
            return Ok(());
        }
        // Not APFS (or another volume): copy it.
    }
    copy_new(from, to)
}

/// A plain copy that refuses to replace a file.
fn copy_new(from: &Path, to: &Path) -> io::Result<()> {
    let mut src = std::fs::File::open(from)?;
    let mut dst = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(to)?;
    if let Err(e) = io::copy(&mut src, &mut dst).and_then(|_| dst.sync_all()) {
        let _ = std::fs::remove_file(to);
        return Err(e);
    }
    Ok(())
}

/// The disk's size, and the file a layer over it needs readable (for the
/// qcow2 layer, the image it names; for the other kinds, the disk itself).
pub fn open(kind: DiskKind, disk: &Path) -> io::Result<(u64, PathBuf)> {
    match kind {
        DiskKind::Qcow2Overlay => qcow2::read_overlay(disk),
        DiskKind::Raw => Ok((std::fs::metadata(disk)?.len(), disk.to_path_buf())),
        DiskKind::Vhdx => Ok((vhdx::read_size(disk)?, disk.to_path_buf())),
    }
}

/// Grows the disk to `size` bytes (it never shrinks). The machine grows its
/// partition on its next start.
pub fn grow(kind: DiskKind, disk: &Path, size: u64) -> io::Result<()> {
    match kind {
        DiskKind::Qcow2Overlay => qcow2::grow(disk, size),
        DiskKind::Raw => {
            if size < std::fs::metadata(disk)?.len() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "a disk only grows",
                ));
            }
            std::fs::OpenOptions::new()
                .write(true)
                .open(disk)?
                .set_len(size)
        }
        DiskKind::Vhdx => vhdx::grow(disk, size),
    }
}

/// Whether the person stopped the disk step (its progress answered
/// `false`).
pub fn stopped(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::Interrupted
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::qcow2_read::tests::sample;

    fn image_in(dir: &Path) -> (PathBuf, Vec<u8>) {
        let (file, want, _) = sample();
        let path = dir.join("image.qcow2");
        std::fs::write(&path, file).unwrap();
        (path, want)
    }

    #[test]
    fn each_kind_makes_opens_and_grows_its_disk() {
        for kind in [DiskKind::Qcow2Overlay, DiskKind::Raw, DiskKind::Vhdx] {
            let tmp = tempfile::tempdir().unwrap();
            let (image, want) = image_in(tmp.path());
            let size = 64u64 << 20;
            let disk = create(kind, tmp.path(), &image, size, &mut |_, _| true).unwrap();
            assert_eq!(disk, tmp.path().join(kind.file_name()), "{kind:?}");
            let (got, base) = open(kind, &disk).unwrap();
            assert_eq!(got, size, "{kind:?}");
            match kind {
                DiskKind::Qcow2Overlay => assert_eq!(base, std::fs::canonicalize(&image).unwrap()),
                _ => assert_eq!(base, disk),
            }
            // Never over a disk.
            assert!(create(kind, tmp.path(), &image, size, &mut |_, _| true).is_err());
            // Grows, never shrinks.
            grow(kind, &disk, 96 << 20).unwrap();
            assert_eq!(open(kind, &disk).unwrap().0, 96 << 20, "{kind:?}");
            assert!(grow(kind, &disk, 64 << 20).is_err(), "{kind:?}");
            if kind == DiskKind::Raw {
                // The unpacked image is the disk's beginning, the rest holes.
                let raw = std::fs::read(&disk).unwrap();
                assert_eq!(&raw[..want.len()], &want[..]);
                assert!(raw[want.len()..].iter().all(|&b| b == 0));
                assert!(tmp.path().join("base.raw").is_file());
            }
            if kind == DiskKind::Vhdx {
                assert!(tmp.path().join("base.vhdx").is_file());
            }
        }
    }

    #[test]
    fn the_converted_base_is_made_once_and_a_stopped_conversion_leaves_nothing() {
        for kind in [DiskKind::Raw, DiskKind::Vhdx] {
            let tmp = tempfile::tempdir().unwrap();
            let (image, _) = image_in(tmp.path());
            let err = create(kind, tmp.path(), &image, 64 << 20, &mut |_, _| false).unwrap_err();
            assert!(stopped(&err), "{kind:?}: {err}");
            let names: Vec<_> = std::fs::read_dir(tmp.path())
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            assert_eq!(names, ["image.qcow2"], "{kind:?}");
            // A second machine reuses the base: the image may go.
            create(kind, tmp.path(), &image, 64 << 20, &mut |_, _| true).unwrap();
            std::fs::remove_file(&image).unwrap();
            std::fs::remove_file(tmp.path().join(kind.file_name())).unwrap();
            create(kind, tmp.path(), &image, 64 << 20, &mut |_, _| true).unwrap();
        }
    }

    #[test]
    fn a_disk_smaller_than_the_image_is_refused() {
        for kind in [DiskKind::Raw, DiskKind::Vhdx] {
            let tmp = tempfile::tempdir().unwrap();
            let (image, _) = image_in(tmp.path());
            let err = create(kind, tmp.path(), &image, 1 << 20, &mut |_, _| true).unwrap_err();
            assert_eq!(err.kind(), io::ErrorKind::InvalidInput, "{kind:?}");
            assert!(!tmp.path().join(kind.file_name()).exists());
        }
    }
}
