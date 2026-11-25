// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Reads the pinned cloud image (a qcow2, usually with compressed clusters)
//! as the plain disk it holds, with no `qemu-img` on the person's computer
//! (docs/PLAN.md, 8.1 and 8.2: Virtualization.framework wants a raw disk,
//! Hyper-V a VHDX).
//!
//! Only what the Debian cloud images use is read, and everything else is
//! refused: qcow2 version 2 or 3, no backing file, no encryption, no
//! external data file, no extended L2 entries, deflate-compressed clusters
//! only (not zstd). Cluster by cluster, in disk order, the clusters that
//! are not all zeros go to a [`RawSink`]; the sink decides what a disk is
//! (a sparse raw file, a VHDX).

use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

const MAGIC: u32 = 0x5146_49fb;
/// An L1 or L2 entry's host offset (bits 9 to 55).
const OFFSET_MASK: u64 = 0x00ff_ffff_ffff_fe00;
const L2_COMPRESSED: u64 = 1 << 62;
/// Version 3: the cluster reads as zeros (even when it has an offset).
const L2_ZERO: u64 = 1;
/// Incompatible-feature bit 0 (dirty) is harmless to a reader.
const INCOMPAT_DIRTY: u64 = 1;
/// A disk this big is not one of ours (and keeps a hostile header from
/// asking for the moon).
const MAX_DISK: u64 = 1 << 41;

/// Where the clusters go.
pub trait RawSink {
    /// `data` belongs at byte `offset` of the disk. Called in increasing
    /// offset order, never for a cluster of zeros.
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()>;
    /// All clusters were given; the disk is `size` bytes.
    fn finish(&mut self, size: u64) -> io::Result<()>;
}

/// A sparse raw disk image in a file: only the clusters with data are
/// written, the rest is a hole.
pub struct RawFileSink {
    file: std::fs::File,
}

impl RawFileSink {
    /// Creates `path` (refuses to replace a file).
    pub fn create(path: &Path) -> io::Result<Self> {
        Ok(Self {
            file: std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(path)?,
        })
    }
}

impl RawSink for RawFileSink {
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
        self.file.seek(SeekFrom::Start(offset))?;
        self.file.write_all(data)
    }

    fn finish(&mut self, size: u64) -> io::Result<()> {
        self.file.set_len(size)?;
        self.file.sync_all()
    }
}

fn bad(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

/// A qcow2 image opened for reading.
pub struct Qcow2<R> {
    file: R,
    cluster_bits: u32,
    size: u64,
    l1: Vec<u64>,
}

impl Qcow2<std::fs::File> {
    pub fn open(path: &Path) -> io::Result<Self> {
        Self::new(std::fs::File::open(path)?)
    }
}

impl<R: Read + Seek> Qcow2<R> {
    /// Reads the header and the L1 table; refuses what it cannot read.
    pub fn new(mut file: R) -> io::Result<Self> {
        let mut head = [0u8; 112];
        file.seek(SeekFrom::Start(0))?;
        let got = read_fully(&mut file, &mut head)?;
        let get32 = |at: usize| u32::from_be_bytes(head[at..at + 4].try_into().unwrap_or_default());
        let get64 = |at: usize| u64::from_be_bytes(head[at..at + 8].try_into().unwrap_or_default());
        if got < 72 || get32(0) != MAGIC {
            return Err(bad("this is not a qcow2 image"));
        }
        let version = get32(4);
        if version != 2 && version != 3 {
            return Err(bad(format!("qcow2 version {version} is not supported")));
        }
        if get32(16) != 0 || get64(8) != 0 {
            return Err(bad("this image has a backing file (only whole images are read)"));
        }
        let cluster_bits = get32(20);
        if !(9..=21).contains(&cluster_bits) {
            return Err(bad("an odd qcow2 cluster size"));
        }
        if get32(32) != 0 {
            return Err(bad("this image is encrypted"));
        }
        if version == 3 {
            if got < 104 {
                return Err(bad("a short qcow2 header"));
            }
            let incompatible = get64(72) & !INCOMPAT_DIRTY;
            if incompatible != 0 {
                return Err(bad(format!(
                    "this image uses a qcow2 feature that is not supported (incompatible bits {incompatible:#x}: a corrupt flag, an external data file, zstd compression or extended L2 entries)"
                )));
            }
        }
        let size = get64(24);
        if size == 0 || size > MAX_DISK {
            return Err(bad("an odd qcow2 disk size"));
        }
        let l1_size = u64::from(get32(36));
        let cluster = 1u64 << cluster_bits;
        let per_l1 = cluster * (cluster / 8);
        if l1_size > 1 << 22 || l1_size < size.div_ceil(per_l1) {
            return Err(bad("an odd qcow2 L1 table"));
        }
        let l1_offset = get64(40);
        file.seek(SeekFrom::Start(l1_offset))?;
        let mut raw = vec![0u8; l1_size as usize * 8];
        file.read_exact(&mut raw)?;
        let l1 = raw
            .chunks_exact(8)
            .map(|c| u64::from_be_bytes(c.try_into().unwrap_or_default()))
            .collect();
        Ok(Self {
            file,
            cluster_bits,
            size,
            l1,
        })
    }

    /// The disk's size in bytes.
    pub fn size(&self) -> u64 {
        self.size
    }

    /// Hands every cluster that is not all zeros to `sink`, in disk order,
    /// then tells it the size. `progress(done, total)` counts bytes of the
    /// disk passed (not the file); returning `false` stops with
    /// `ErrorKind::Interrupted`.
    pub fn copy_to(
        &mut self,
        sink: &mut dyn RawSink,
        progress: &mut dyn FnMut(u64, u64) -> bool,
    ) -> io::Result<()> {
        let cluster = 1usize << self.cluster_bits;
        let per_l2 = cluster / 8;
        let mut l2 = vec![0u8; cluster];
        let mut data = vec![0u8; cluster];
        let mut packed = vec![0u8; cluster + 4096];
        let total = self.size;
        let mut next_report = 0u64;
        for (i1, &l1_entry) in self.l1.clone().iter().enumerate() {
            let l2_at = l1_entry & OFFSET_MASK;
            if l2_at == 0 {
                continue;
            }
            self.file.seek(SeekFrom::Start(l2_at))?;
            self.file.read_exact(&mut l2)?;
            for i2 in 0..per_l2 {
                let guest = ((i1 * per_l2 + i2) as u64) << self.cluster_bits;
                if guest >= total {
                    break;
                }
                let entry = u64::from_be_bytes(l2[i2 * 8..i2 * 8 + 8].try_into().unwrap_or_default());
                let len = cluster.min((total - guest) as usize);
                if entry & L2_COMPRESSED != 0 {
                    self.read_compressed(entry, &mut data, &mut packed)?;
                } else {
                    let at = entry & OFFSET_MASK;
                    if at == 0 || entry & L2_ZERO != 0 {
                        continue;
                    }
                    self.file.seek(SeekFrom::Start(at))?;
                    self.file.read_exact(&mut data)?;
                }
                if data[..len].iter().any(|&b| b != 0) {
                    sink.write_at(guest, &data[..len])?;
                }
                if guest >= next_report {
                    next_report = guest + (16 << 20);
                    if !progress(guest, total) {
                        return Err(io::Error::new(io::ErrorKind::Interrupted, "stopped"));
                    }
                }
            }
        }
        progress(total, total);
        sink.finish(total)
    }

    /// A compressed cluster: deflate (no zlib header), at most one
    /// cluster of data, padded with zeros when it is shorter.
    fn read_compressed(
        &mut self,
        entry: u64,
        out: &mut [u8],
        packed: &mut Vec<u8>,
    ) -> io::Result<()> {
        let cluster = 1u64 << self.cluster_bits;
        let shift = 62 - (self.cluster_bits - 8);
        let sectors = ((entry >> shift) & ((1 << (self.cluster_bits - 8)) - 1)) + 1;
        let at = entry & ((1u64 << shift) - 1);
        let len = (sectors * 512 - (at & 511)).min(cluster + 4096) as usize;
        packed.resize(len, 0);
        self.file.seek(SeekFrom::Start(at))?;
        // The last cluster may be short of a whole sector in the file.
        let got = read_fully(&mut self.file, &mut packed[..len])?;
        let plain = miniz_oxide::inflate::decompress_to_vec_with_limit(&packed[..got], out.len())
            .map_err(|e| bad(format!("a compressed cluster did not unpack ({:?})", e.status)))?;
        out[..plain.len()].copy_from_slice(&plain);
        out[plain.len()..].fill(0);
        Ok(())
    }
}

/// Reads until `buf` is full or the stream ends; how many bytes came.
fn read_fully(r: &mut impl Read, buf: &mut [u8]) -> io::Result<usize> {
    let mut done = 0;
    while done < buf.len() {
        let n = r.read(&mut buf[done..])?;
        if n == 0 {
            break;
        }
        done += n;
    }
    Ok(done)
}

/// Converts the qcow2 at `src` to a sparse raw image at `dst` (refuses to
/// replace a file; a failed conversion leaves nothing).
pub fn convert_to_raw(
    src: &Path,
    dst: &Path,
    progress: &mut dyn FnMut(u64, u64) -> bool,
) -> io::Result<()> {
    let mut image = Qcow2::open(src)?;
    let mut sink = RawFileSink::create(dst)?;
    let result = image.copy_to(&mut sink, progress);
    if result.is_err() {
        let _ = std::fs::remove_file(dst);
    }
    result
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::Cursor;

    /// A qcow2 written by hand: 4 KiB clusters, `guest` bytes big, every
    /// cluster described by `kinds`.
    pub enum Kind {
        /// Not allocated.
        Hole,
        /// Allocated, with these bytes (a cluster's worth).
        Plain(Vec<u8>),
        /// Allocated and compressed.
        Packed(Vec<u8>),
        /// Allocated but flagged as zeros.
        Zero,
    }

    pub const CB: u32 = 12;
    pub const CLUSTER: usize = 1 << CB;

    pub fn build(guest: u64, kinds: &[Kind], version: u32, incompatible: u64) -> Vec<u8> {
        let per_l2 = CLUSTER / 8;
        let clusters = (guest as usize).div_ceil(CLUSTER);
        assert_eq!(kinds.len(), clusters);
        let l2_count = clusters.div_ceil(per_l2);
        // Layout: 0 header; 1 L1; then the L2 tables; then data.
        let mut file = vec![0u8; CLUSTER * (2 + l2_count)];
        let put32 = |f: &mut Vec<u8>, at: usize, v: u32| f[at..at + 4].copy_from_slice(&v.to_be_bytes());
        let put64 = |f: &mut Vec<u8>, at: usize, v: u64| f[at..at + 8].copy_from_slice(&v.to_be_bytes());
        put32(&mut file, 0, MAGIC);
        put32(&mut file, 4, version);
        put32(&mut file, 20, CB);
        put64(&mut file, 24, guest);
        put32(&mut file, 36, l2_count as u32);
        put64(&mut file, 40, CLUSTER as u64);
        if version == 3 {
            put64(&mut file, 72, incompatible);
            put32(&mut file, 100, 112);
        }
        for t in 0..l2_count {
            put64(&mut file, CLUSTER + t * 8, ((2 + t) * CLUSTER) as u64 | (1 << 63));
        }
        for (i, kind) in kinds.iter().enumerate() {
            let slot = (2 + i / per_l2) * CLUSTER + (i % per_l2) * 8;
            match kind {
                Kind::Hole => {}
                Kind::Zero => put64(&mut file, slot, L2_ZERO),
                Kind::Plain(bytes) => {
                    assert_eq!(bytes.len(), CLUSTER);
                    let at = file.len() as u64;
                    put64(&mut file, slot, at | (1 << 63));
                    file.extend_from_slice(bytes);
                }
                Kind::Packed(bytes) => {
                    let packed = miniz_oxide::deflate::compress_to_vec(bytes, 6);
                    // Unaligned, as qemu packs them: start anywhere.
                    let at = file.len() as u64 + 5;
                    file.resize(file.len() + 5, 0xee);
                    let sectors = (at & 511) as usize + packed.len();
                    let nb = sectors.div_ceil(512) as u64 - 1;
                    let shift = 62 - (CB - 8);
                    put64(&mut file, slot, L2_COMPRESSED | (nb << shift) | at);
                    file.extend_from_slice(&packed);
                    // Room to read whole sectors.
                    let pad = (512 - file.len() % 512) % 512;
                    file.resize(file.len() + pad, 0);
                }
            }
        }
        file
    }

    #[derive(Default)]
    pub struct Memory {
        pub bytes: Vec<u8>,
        pub writes: Vec<(u64, usize)>,
        pub finished: Option<u64>,
    }

    impl RawSink for Memory {
        fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
            if let Some((last, len)) = self.writes.last() {
                assert!(offset >= last + *len as u64, "sink writes go in order");
            }
            self.writes.push((offset, data.len()));
            let end = offset as usize + data.len();
            if self.bytes.len() < end {
                self.bytes.resize(end, 0);
            }
            self.bytes[offset as usize..end].copy_from_slice(data);
            Ok(())
        }
        fn finish(&mut self, size: u64) -> io::Result<()> {
            self.bytes.resize(size as usize, 0);
            self.finished = Some(size);
            Ok(())
        }
    }

    pub fn pattern(seed: u8) -> Vec<u8> {
        (0..CLUSTER).map(|i| (i as u8).wrapping_mul(7).wrapping_add(seed) | 1).collect()
    }

    /// A sample disk: data, a hole, packed data, zeros, a flagged zero
    /// cluster, a cluster of real zeros stored as data, more data after a
    /// whole L2 table's worth of holes, and a short last cluster.
    pub fn sample() -> (Vec<u8>, Vec<u8>, u64) {
        let per_l2 = CLUSTER / 8;
        let clusters = per_l2 + 4;
        let guest = (clusters * CLUSTER - 1000) as u64;
        let mut kinds: Vec<Kind> = (0..clusters).map(|_| Kind::Hole).collect();
        kinds[0] = Kind::Plain(pattern(1));
        kinds[2] = Kind::Packed(pattern(2));
        kinds[3] = Kind::Zero;
        kinds[4] = Kind::Plain(vec![0; CLUSTER]);
        kinds[5] = Kind::Packed(vec![0; CLUSTER]);
        kinds[per_l2 + 1] = Kind::Packed(pattern(3));
        kinds[clusters - 1] = Kind::Plain(pattern(4));
        let mut want = vec![0u8; guest as usize];
        for (i, seed) in [(0, 1), (2, 2), (per_l2 + 1, 3), (clusters - 1, 4)] {
            let at = i * CLUSTER;
            let end = (at + CLUSTER).min(want.len());
            want[at..end].copy_from_slice(&pattern(seed)[..end - at]);
        }
        (build(guest, &kinds, 3, 0), want, guest)
    }

    #[test]
    fn plain_packed_zero_and_missing_clusters_read_back() {
        let (file, want, guest) = sample();
        let mut image = Qcow2::new(Cursor::new(file)).unwrap();
        assert_eq!(image.size(), guest);
        let mut sink = Memory::default();
        let mut last = (0, 0);
        image
            .copy_to(&mut sink, &mut |d, t| {
                last = (d, t);
                true
            })
            .unwrap();
        assert_eq!(sink.finished, Some(guest));
        assert_eq!(sink.bytes, want);
        // Only the four clusters with data were handed over (zeros are not).
        assert_eq!(sink.writes.len(), 4, "{:?}", sink.writes);
        assert_eq!(sink.writes[0], (0, CLUSTER));
        assert_eq!(sink.writes[3].1, CLUSTER - 1000, "the last cluster is cut to the disk");
        assert_eq!(last, (guest, guest));
    }

    #[test]
    fn version_two_images_read_too() {
        let kinds = vec![Kind::Plain(pattern(9)), Kind::Hole];
        let file = build((2 * CLUSTER) as u64, &kinds, 2, 0);
        let mut sink = Memory::default();
        Qcow2::new(Cursor::new(file))
            .unwrap()
            .copy_to(&mut sink, &mut |_, _| true)
            .unwrap();
        assert_eq!(&sink.bytes[..CLUSTER], &pattern(9)[..]);
        assert_eq!(sink.bytes.len(), 2 * CLUSTER);
    }

    #[test]
    fn what_cannot_be_read_is_refused() {
        let kinds = vec![Kind::Hole];
        let ok = build(CLUSTER as u64, &kinds, 3, 0);
        assert!(Qcow2::new(Cursor::new(ok.clone())).is_ok());
        // Dirty is harmless.
        assert!(Qcow2::new(Cursor::new(build(CLUSTER as u64, &kinds, 3, 1))).is_ok());
        // zstd (bit 3), an external data file (bit 2), corrupt (bit 1), extended L2 (bit 4).
        for bit in [1u64 << 3, 1 << 2, 1 << 1, 1 << 4] {
            let e = Qcow2::new(Cursor::new(build(CLUSTER as u64, &kinds, 3, bit)))
                .err()
                .unwrap();
            assert!(e.to_string().contains("not supported"), "{e}");
        }
        let with = |edit: &dyn Fn(&mut Vec<u8>)| {
            let mut f = ok.clone();
            edit(&mut f);
            Qcow2::new(Cursor::new(f)).err().unwrap().to_string()
        };
        assert!(with(&|f| f[0] = 0).contains("not a qcow2"));
        assert!(with(&|f| f[7] = 5).contains("version 5"));
        assert!(with(&|f| f[11] = 1).contains("backing file"));
        assert!(with(&|f| f[35] = 1).contains("encrypted"));
        assert!(with(&|f| f[23] = 40).contains("cluster size"));
        assert!(with(&|f| f[24..32].fill(0)).contains("disk size"));
        assert!(Qcow2::new(Cursor::new(vec![0u8; 10])).is_err());
    }

    #[test]
    fn a_broken_compressed_cluster_is_an_error_not_garbage() {
        let (mut file, _, _) = sample();
        // Damage the packed cluster 2: find its bytes by the entry.
        let per_l2_slot = 2 * CLUSTER + 2 * 8;
        let entry = u64::from_be_bytes(file[per_l2_slot..per_l2_slot + 8].try_into().unwrap());
        let at = (entry & ((1u64 << (62 - (CB - 8))) - 1)) as usize;
        for b in &mut file[at..at + 8] {
            *b = 0xff;
        }
        let mut sink = Memory::default();
        let err = Qcow2::new(Cursor::new(file))
            .unwrap()
            .copy_to(&mut sink, &mut |_, _| true)
            .unwrap_err();
        assert!(err.to_string().contains("did not unpack"), "{err}");
    }

    #[test]
    fn a_stopped_conversion_leaves_no_file() {
        let tmp = tempfile::tempdir().unwrap();
        let (file, want, _) = sample();
        let src = tmp.path().join("in.qcow2");
        std::fs::write(&src, &file).unwrap();
        let dst = tmp.path().join("out.raw");
        convert_to_raw(&src, &dst, &mut |_, _| true).unwrap();
        assert_eq!(std::fs::read(&dst).unwrap(), want);
        // Never over a file.
        assert!(convert_to_raw(&src, &dst, &mut |_, _| true).is_err());
        let dst2 = tmp.path().join("out2.raw");
        let err = convert_to_raw(&src, &dst2, &mut |_, _| false).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::Interrupted);
        assert!(!dst2.exists());
    }

    /// When `qemu-img` is installed (a development computer), what it
    /// writes, compressed or not, reads back as it was.
    #[test]
    fn a_qcow2_made_by_qemu_img_reads_back() {
        let Ok(out) = std::process::Command::new("qemu-img").arg("--version").output() else {
            return;
        };
        if !out.status.success() {
            return;
        }
        let tmp = tempfile::tempdir().unwrap();
        let raw = tmp.path().join("in.raw");
        let mut bytes = vec![0u8; 5 << 20];
        for (i, b) in bytes.iter_mut().enumerate().take(3 << 20) {
            *b = ((i * 31) >> 3) as u8;
        }
        std::fs::write(&raw, &bytes).unwrap();
        for compress in [false, true] {
            let q = tmp.path().join(format!("a{compress}.qcow2"));
            let mut cmd = std::process::Command::new("qemu-img");
            cmd.args(["convert", "-O", "qcow2"]);
            if compress {
                cmd.arg("-c");
            }
            assert!(cmd.arg(&raw).arg(&q).status().unwrap().success());
            let dst = tmp.path().join(format!("o{compress}.raw"));
            convert_to_raw(&q, &dst, &mut |_, _| true).unwrap();
            assert_eq!(std::fs::read(&dst).unwrap(), bytes, "compress={compress}");
        }
    }
}
