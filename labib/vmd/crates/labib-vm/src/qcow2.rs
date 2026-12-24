// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's disk: a qcow2 (version 3) copy-on-write layer over the
//! pinned cloud image, written by Labib (no `qemu-img` on the person's
//! computer). Cloud Hypervisor opens it with `backing_files=on`; only what
//! the machine changes is stored in it.
//!
//! Layout, in 64 KiB clusters: 0 the header, its extensions and the
//! backing file's path; 1 the refcount table; 2 its one refcount block
//! (16-bit counts); 3 the L1 table (one cluster: room for 4 TiB, so the
//! disk can grow by rewriting two header fields).

use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

const MAGIC: u32 = 0x5146_49fb;
const CLUSTER_BITS: u32 = 16;
const CLUSTER: u64 = 1 << CLUSTER_BITS;
/// Bytes one L1 entry covers: an L2 table of 8192 entries of 64 KiB.
const PER_L1: u64 = CLUSTER * (CLUSTER / 8);
const HEADER_LEN: u32 = 112;
const EXT_BACKING_FORMAT: u32 = 0xE279_2ACA;
/// The largest disk this layout holds.
pub const MAX_SIZE: u64 = PER_L1 * (CLUSTER / 8);

fn bad(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.to_string())
}

fn l1_entries(size: u64) -> u32 {
    size.div_ceil(PER_L1) as u32
}

/// Writes a new layer at `path` over the qcow2 image `backing` (an
/// absolute path), `size` bytes big. Refuses to replace a file.
pub fn create_overlay(path: &Path, backing: &Path, size: u64) -> io::Result<()> {
    if !backing.is_absolute() {
        return Err(bad("the base image's path must be absolute"));
    }
    let name = backing.as_os_str().as_encoded_bytes();
    if name.is_empty() || name.len() > 1023 {
        return Err(bad("the base image's path is too long"));
    }
    if size == 0 || size > MAX_SIZE || !size.is_multiple_of(512) {
        return Err(bad("that disk size is not possible"));
    }
    let mut header = vec![0u8; CLUSTER as usize];
    let put32 =
        |h: &mut Vec<u8>, at: usize, v: u32| h[at..at + 4].copy_from_slice(&v.to_be_bytes());
    let put64 =
        |h: &mut Vec<u8>, at: usize, v: u64| h[at..at + 8].copy_from_slice(&v.to_be_bytes());
    // Extensions: the backing file's format, then the end.
    let ext = HEADER_LEN as usize;
    put32(&mut header, ext, EXT_BACKING_FORMAT);
    put32(&mut header, ext + 4, 5);
    header[ext + 8..ext + 13].copy_from_slice(b"qcow2");
    // (ext + 16 .. ext + 24 is the end extension: all zero.)
    let backing_at = ext + 24;
    header[backing_at..backing_at + name.len()].copy_from_slice(name);
    put32(&mut header, 0, MAGIC);
    put32(&mut header, 4, 3);
    put64(&mut header, 8, backing_at as u64);
    put32(&mut header, 16, name.len() as u32);
    put32(&mut header, 20, CLUSTER_BITS);
    put64(&mut header, 24, size);
    put32(&mut header, 32, 0);
    put32(&mut header, 36, l1_entries(size));
    put64(&mut header, 40, 3 * CLUSTER);
    put64(&mut header, 48, CLUSTER);
    put32(&mut header, 56, 1);
    // No snapshots, no feature bits; 16-bit refcounts.
    put32(&mut header, 96, 4);
    put32(&mut header, 100, HEADER_LEN);
    let mut refcount_table = vec![0u8; CLUSTER as usize];
    refcount_table[..8].copy_from_slice(&(2 * CLUSTER).to_be_bytes());
    let mut refcount_block = vec![0u8; CLUSTER as usize];
    for cluster in 0..4 {
        refcount_block[cluster * 2..cluster * 2 + 2].copy_from_slice(&1u16.to_be_bytes());
    }
    let l1 = vec![0u8; CLUSTER as usize];
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    for part in [&header, &refcount_table, &refcount_block, &l1] {
        file.write_all(part)?;
    }
    file.sync_all()
}

/// The disk's size and its base image, read from a layer this module
/// wrote.
pub fn read_overlay(path: &Path) -> io::Result<(u64, std::path::PathBuf)> {
    let mut file = std::fs::File::open(path)?;
    let mut head = [0u8; 112];
    file.read_exact(&mut head)?;
    let get32 = |at: usize| u32::from_be_bytes(head[at..at + 4].try_into().unwrap_or_default());
    let get64 = |at: usize| u64::from_be_bytes(head[at..at + 8].try_into().unwrap_or_default());
    if get32(0) != MAGIC || get32(4) != 3 || get32(20) != CLUSTER_BITS || get64(40) != 3 * CLUSTER {
        return Err(bad("this is not a disk Labib made"));
    }
    let (at, len) = (get64(8), get32(16));
    if len == 0 || len > 1023 || at + u64::from(len) > CLUSTER {
        return Err(bad("this disk names no base image"));
    }
    let mut name = vec![0u8; len as usize];
    file.seek(SeekFrom::Start(at))?;
    file.read_exact(&mut name)?;
    let name = String::from_utf8(name).map_err(|_| bad("the base image's name"))?;
    Ok((get64(24), name.into()))
}

/// Grows a layer this module wrote to `size` bytes (never shrinks it).
/// The machine grows its partition on its next start.
pub fn grow(path: &Path, size: u64) -> io::Result<()> {
    let (old, _) = read_overlay(path)?;
    if size < old {
        return Err(bad("a disk only grows"));
    }
    if size > MAX_SIZE || !size.is_multiple_of(512) {
        return Err(bad("that disk size is not possible"));
    }
    let mut file = std::fs::OpenOptions::new().write(true).open(path)?;
    file.seek(SeekFrom::Start(24))?;
    file.write_all(&size.to_be_bytes())?;
    file.seek(SeekFrom::Start(36))?;
    file.write_all(&l1_entries(size).to_be_bytes())?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_layer_is_written_read_and_grown() {
        let tmp = tempfile::tempdir().unwrap();
        let disk = tmp.path().join("disk.qcow2");
        // (absolute on Windows too, where "/somewhere" isn't; it needn't be there)
        let base = &tmp.path().join("debian.qcow2");
        create_overlay(&disk, base, 12 << 30).unwrap();
        assert_eq!(std::fs::metadata(&disk).unwrap().len(), 4 * CLUSTER);
        assert_eq!(read_overlay(&disk).unwrap(), (12 << 30, base.to_path_buf()));
        // As qemu-img writes it: 24 L1 entries for 12 GiB.
        let bytes = std::fs::read(&disk).unwrap();
        assert_eq!(&bytes[36..40], &24u32.to_be_bytes());
        assert_eq!(&bytes[112..116], &EXT_BACKING_FORMAT.to_be_bytes());
        grow(&disk, 40 << 30).unwrap();
        assert_eq!(read_overlay(&disk).unwrap().0, 40 << 30);
        assert!(grow(&disk, 20 << 30).is_err());
        // Never over a file; never a relative base; never too big.
        assert!(create_overlay(&disk, base, 1 << 30).is_err());
        assert!(create_overlay(&tmp.path().join("b"), Path::new("x.qcow2"), 1 << 30).is_err());
        assert!(create_overlay(&tmp.path().join("c"), base, MAX_SIZE + 512).is_err());
        assert!(read_overlay(&tmp.path().join("missing")).is_err());
        std::fs::write(tmp.path().join("junk"), vec![0u8; 200]).unwrap();
        assert!(read_overlay(&tmp.path().join("junk")).is_err());
    }

    /// When `qemu-img` is installed (a development computer), it finds the
    /// layer sound.
    #[test]
    fn qemu_img_finds_the_layer_sound() {
        let Ok(out) = std::process::Command::new("qemu-img")
            .arg("--version")
            .output()
        else {
            return;
        };
        if !out.status.success() {
            return;
        }
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("base.qcow2");
        let made = std::process::Command::new("qemu-img")
            .args(["create", "-q", "-f", "qcow2"])
            .arg(&base)
            .arg("1G")
            .status()
            .unwrap();
        assert!(made.success());
        let disk = tmp.path().join("disk.qcow2");
        create_overlay(&disk, &base, 4 << 30).unwrap();
        let check = std::process::Command::new("qemu-img")
            .args(["check", "-f", "qcow2"])
            .arg(&disk)
            .output()
            .unwrap();
        assert!(
            check.status.success(),
            "{}{}",
            String::from_utf8_lossy(&check.stdout),
            String::from_utf8_lossy(&check.stderr)
        );
        let info = std::process::Command::new("qemu-img")
            .args(["info", "--output=json"])
            .arg(&disk)
            .output()
            .unwrap();
        let info: serde_json::Value = serde_json::from_slice(&info.stdout).unwrap();
        assert_eq!(info["virtual-size"], 4u64 << 30);
        assert_eq!(info["backing-filename"], base.to_str().unwrap());
        assert_eq!(info["backing-filename-format"], "qcow2");
    }
}
