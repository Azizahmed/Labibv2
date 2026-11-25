// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's disk on Windows: a dynamic VHDX (Hyper-V's disk format,
//! [MS-VHDX]), written by Labib so a Windows computer needs no `qemu-img`
//! and no PowerShell (docs/PLAN.md, 8.2).
//!
//! What is written is the plainest valid file: 32 MiB blocks, 512-byte
//! logical and 4096-byte physical sectors, no parent, an empty log
//! (`LogGuid` zero). Blocks that are all zeros are not allocated. The BAT
//! region is a whole 1 MiB, enough for a 1 TiB disk, so growing a disk is
//! one field: the virtual disk size in the metadata ([`grow`]); blocks past
//! the old end are "not present" and read as zeros.
//!
//! Layout (all offsets from the file's start): 0 file type identifier,
//! 64 KiB and 128 KiB the two headers, 192 KiB and 256 KiB the two region
//! tables, 1 MiB the log (unused, 1 MiB), 2 MiB the BAT, 3 MiB the
//! metadata, 4 MiB the first payload block.
//!
//! **Not checked against Hyper-V** (it was written from the specification
//! on a computer without it); the tests read the file back with a second,
//! independent parser in this file and check every checksum. A VHDX made by
//! `qemu-img convert -O vhdx` is the fallback the README documents.

use crate::qcow2_read::{Qcow2, RawSink};
use sha2::{Digest, Sha256};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

const KIB: u64 = 1 << 10;
const MIB: u64 = 1 << 20;
/// Bytes of one payload block.
pub const BLOCK: u64 = 32 * MIB;
const LOGICAL_SECTOR: u32 = 512;
const PHYSICAL_SECTOR: u32 = 4096;
/// Payload blocks between two sector-bitmap entries of the BAT:
/// `2^23 * logical sector / block`.
const CHUNK_RATIO: u64 = (1 << 23) * LOGICAL_SECTOR as u64 / BLOCK;

const HEADER_1: u64 = 64 * KIB;
const HEADER_2: u64 = 128 * KIB;
const REGION_1: u64 = 192 * KIB;
const REGION_2: u64 = 256 * KIB;
const LOG_AT: u64 = MIB;
const LOG_LEN: u64 = MIB;
const BAT_AT: u64 = 2 * MIB;
const BAT_LEN: u64 = MIB;
const META_AT: u64 = 3 * MIB;
const META_LEN: u64 = MIB;
const DATA_AT: u64 = 4 * MIB;

/// The largest disk (the BAT region holds its entries).
pub const MAX_SIZE: u64 = 1 << 40;

const BAT_PRESENT: u64 = 6;

const GUID_BAT: &str = "2DC27766-F623-4200-9D64-115E9BFD4A08";
const GUID_METADATA: &str = "8B7CA206-4790-4B9A-B8FE-575F050F886E";
const GUID_FILE_PARAMETERS: &str = "CAA16737-FA36-4D43-B3B6-33F0AA44E76B";
const GUID_VIRTUAL_DISK_SIZE: &str = "2FA54224-CD1B-4876-B211-5DBED83BF4B8";
const GUID_VIRTUAL_DISK_ID: &str = "BECA12AB-B2E6-4523-93EF-C309E000C746";
const GUID_LOGICAL_SECTOR: &str = "8141BF1D-A96F-4709-BA47-F233A8FAAB5F";
const GUID_PHYSICAL_SECTOR: &str = "CDA348C7-445D-4471-9CC9-E9885251C556";

/// Metadata items: (guid, offset in the metadata region, length, flags).
/// Flags: 2 is virtual-disk, 4 is required.
const ITEM_FILE_PARAMETERS: (&str, u32, u32, u32) = (GUID_FILE_PARAMETERS, 0x10000, 8, 4);
const ITEM_VIRTUAL_DISK_SIZE: (&str, u32, u32, u32) = (GUID_VIRTUAL_DISK_SIZE, 0x10008, 8, 6);
const ITEM_VIRTUAL_DISK_ID: (&str, u32, u32, u32) = (GUID_VIRTUAL_DISK_ID, 0x10010, 16, 6);
const ITEM_LOGICAL_SECTOR: (&str, u32, u32, u32) = (GUID_LOGICAL_SECTOR, 0x10020, 4, 6);
const ITEM_PHYSICAL_SECTOR: (&str, u32, u32, u32) = (GUID_PHYSICAL_SECTOR, 0x10024, 4, 6);

fn bad(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

/// CRC-32C (Castagnoli), what VHDX checksums are.
pub fn crc32c(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in bytes {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0x82F6_3B78
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

/// A GUID as the file stores it (Microsoft's mixed order: the first three
/// fields little-endian).
pub fn guid_bytes(text: &str) -> [u8; 16] {
    let hex: Vec<u8> = text
        .bytes()
        .filter(|b| *b != b'-')
        .map(|b| (b as char).to_digit(16).unwrap_or(0) as u8)
        .collect();
    assert_eq!(hex.len(), 32, "{text} is not a GUID");
    let b: Vec<u8> = hex.chunks(2).map(|p| p[0] << 4 | p[1]).collect();
    let mut out = [0u8; 16];
    out[0..4].copy_from_slice(&[b[3], b[2], b[1], b[0]]);
    out[4..6].copy_from_slice(&[b[5], b[4]]);
    out[6..8].copy_from_slice(&[b[7], b[6]]);
    out[8..16].copy_from_slice(&b[8..16]);
    out
}

/// A new random-looking GUID (version 4 bits set): from the clock, the
/// process and a counter through SHA-256. They only need to differ.
fn new_guid() -> [u8; 16] {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let mut h = Sha256::new();
    h.update(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
            .to_le_bytes(),
    );
    h.update(std::process::id().to_le_bytes());
    h.update(COUNTER.fetch_add(1, Ordering::SeqCst).to_le_bytes());
    let digest = h.finalize();
    let mut g = [0u8; 16];
    g.copy_from_slice(&digest[..16]);
    g[7] = g[7] & 0x0f | 0x40;
    g[8] = g[8] & 0x3f | 0x80;
    g
}

/// The number of payload blocks of a disk of `size` bytes.
fn blocks_of(size: u64) -> u64 {
    size.div_ceil(BLOCK)
}

/// Where payload block `block` is in the BAT (a sector-bitmap entry follows
/// every [`CHUNK_RATIO`] payload entries).
fn bat_index(block: u64) -> u64 {
    block + block / CHUNK_RATIO
}

fn put32(buf: &mut [u8], at: usize, v: u32) {
    buf[at..at + 4].copy_from_slice(&v.to_le_bytes());
}
fn put64(buf: &mut [u8], at: usize, v: u64) {
    buf[at..at + 8].copy_from_slice(&v.to_le_bytes());
}

fn header(sequence: u64, file_guid: [u8; 16], data_guid: [u8; 16]) -> Vec<u8> {
    let mut h = vec![0u8; 4096];
    h[0..4].copy_from_slice(b"head");
    put64(&mut h, 8, sequence);
    h[16..32].copy_from_slice(&file_guid);
    h[32..48].copy_from_slice(&data_guid);
    // LogGuid (48..64) zero: the log is empty.
    h[64..66].copy_from_slice(&0u16.to_le_bytes());
    h[66..68].copy_from_slice(&1u16.to_le_bytes());
    put32(&mut h, 68, LOG_LEN as u32);
    put64(&mut h, 72, LOG_AT);
    let crc = crc32c(&h);
    put32(&mut h, 4, crc);
    h
}

fn region_table() -> Vec<u8> {
    let mut t = vec![0u8; (64 * KIB) as usize];
    t[0..4].copy_from_slice(b"regi");
    put32(&mut t, 8, 2);
    for (i, (guid, at, len)) in [(GUID_BAT, BAT_AT, BAT_LEN), (GUID_METADATA, META_AT, META_LEN)]
        .into_iter()
        .enumerate()
    {
        let e = 16 + i * 32;
        t[e..e + 16].copy_from_slice(&guid_bytes(guid));
        put64(&mut t, e + 16, at);
        put32(&mut t, e + 24, len as u32);
        put32(&mut t, e + 28, 1);
    }
    let crc = crc32c(&t);
    put32(&mut t, 4, crc);
    t
}

fn metadata(size: u64, disk_id: [u8; 16]) -> Vec<u8> {
    let mut m = vec![0u8; META_LEN as usize];
    m[0..8].copy_from_slice(b"metadata");
    let items = [
        ITEM_FILE_PARAMETERS,
        ITEM_VIRTUAL_DISK_SIZE,
        ITEM_VIRTUAL_DISK_ID,
        ITEM_LOGICAL_SECTOR,
        ITEM_PHYSICAL_SECTOR,
    ];
    m[10..12].copy_from_slice(&(items.len() as u16).to_le_bytes());
    for (i, (guid, at, len, flags)) in items.iter().enumerate() {
        let e = 32 + i * 32;
        m[e..e + 16].copy_from_slice(&guid_bytes(guid));
        put32(&mut m, e + 16, *at);
        put32(&mut m, e + 20, *len);
        put32(&mut m, e + 24, *flags);
    }
    let at = |item: (&str, u32, u32, u32)| item.1 as usize;
    put32(&mut m, at(ITEM_FILE_PARAMETERS), BLOCK as u32);
    put32(&mut m, at(ITEM_FILE_PARAMETERS) + 4, 0);
    put64(&mut m, at(ITEM_VIRTUAL_DISK_SIZE), size);
    m[at(ITEM_VIRTUAL_DISK_ID)..at(ITEM_VIRTUAL_DISK_ID) + 16].copy_from_slice(&disk_id);
    put32(&mut m, at(ITEM_LOGICAL_SECTOR), LOGICAL_SECTOR);
    put32(&mut m, at(ITEM_PHYSICAL_SECTOR), PHYSICAL_SECTOR);
    m
}

/// A dynamic VHDX being written, block by block, from a disk's clusters.
pub struct VhdxSink {
    file: std::fs::File,
    size: u64,
    /// The BAT entry of each payload block (0: not present).
    bat: Vec<u64>,
    current: Option<(u64, Vec<u8>)>,
    next_at: u64,
}

impl VhdxSink {
    /// Creates `path` (refuses to replace a file) for a disk of `size`
    /// bytes, a multiple of 512, at most [`MAX_SIZE`].
    pub fn create(path: &Path, size: u64) -> io::Result<Self> {
        if size == 0 || size > MAX_SIZE || size % u64::from(LOGICAL_SECTOR) != 0 {
            return Err(bad("that disk size is not possible"));
        }
        Ok(Self {
            file: std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(path)?,
            size,
            bat: vec![0; blocks_of(size) as usize],
            current: None,
            next_at: DATA_AT,
        })
    }

    fn flush_block(&mut self) -> io::Result<()> {
        let Some((block, data)) = self.current.take() else {
            return Ok(());
        };
        self.file.seek(SeekFrom::Start(self.next_at))?;
        self.file.write_all(&data)?;
        self.bat[block as usize] = BAT_PRESENT | ((self.next_at / MIB) << 20);
        self.next_at += BLOCK;
        Ok(())
    }
}

impl RawSink for VhdxSink {
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
        let end = offset + data.len() as u64;
        let block = offset / BLOCK;
        if end > self.size || (end - 1) / BLOCK != block {
            return Err(bad("data outside the disk, or across two blocks"));
        }
        match &self.current {
            Some((b, _)) if *b == block => {}
            Some((b, _)) if *b > block => return Err(bad("data out of order")),
            _ => {
                self.flush_block()?;
                self.current = Some((block, vec![0u8; BLOCK as usize]));
            }
        }
        if let Some((_, buf)) = &mut self.current {
            let at = (offset % BLOCK) as usize;
            buf[at..at + data.len()].copy_from_slice(data);
        }
        Ok(())
    }

    fn finish(&mut self, size: u64) -> io::Result<()> {
        if size.next_multiple_of(u64::from(LOGICAL_SECTOR)) != self.size {
            return Err(bad("the disk is not the size it was made for"));
        }
        self.flush_block()?;
        // The BAT.
        let mut bat = vec![0u8; BAT_LEN as usize];
        for (block, entry) in self.bat.iter().enumerate() {
            put64(&mut bat, bat_index(block as u64) as usize * 8, *entry);
        }
        self.file.seek(SeekFrom::Start(BAT_AT))?;
        self.file.write_all(&bat)?;
        // The metadata.
        self.file.seek(SeekFrom::Start(META_AT))?;
        self.file.write_all(&metadata(self.size, new_guid()))?;
        // The file type identifier.
        let mut id = vec![0u8; (64 * KIB) as usize];
        id[0..8].copy_from_slice(b"vhdxfile");
        for (i, unit) in "Labib".encode_utf16().enumerate() {
            id[8 + i * 2..10 + i * 2].copy_from_slice(&unit.to_le_bytes());
        }
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(&id)?;
        // Headers (the later sequence number is the current one) and the
        // two copies of the region table.
        let (file_guid, data_guid) = (new_guid(), new_guid());
        self.file.seek(SeekFrom::Start(HEADER_1))?;
        self.file.write_all(&header(1, file_guid, data_guid))?;
        self.file.seek(SeekFrom::Start(HEADER_2))?;
        self.file.write_all(&header(2, file_guid, data_guid))?;
        let regions = region_table();
        for at in [REGION_1, REGION_2] {
            self.file.seek(SeekFrom::Start(at))?;
            self.file.write_all(&regions)?;
        }
        // The log region is reserved and empty: the file reaches past it.
        self.file.set_len(self.next_at.max(DATA_AT))?;
        self.file.sync_all()
    }
}

/// Converts the qcow2 at `src` to a dynamic VHDX at `dst` (refuses to
/// replace a file; a failed conversion leaves nothing).
pub fn convert_qcow2(
    src: &Path,
    dst: &Path,
    progress: &mut dyn FnMut(u64, u64) -> bool,
) -> io::Result<()> {
    let mut image = Qcow2::open(src)?;
    let size = image.size().next_multiple_of(u64::from(LOGICAL_SECTOR));
    let mut sink = VhdxSink::create(dst, size)?;
    let result = (|| {
        image.copy_to(&mut sink, progress)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(dst);
    }
    result
}

/// Where the virtual disk size field is in a VHDX written by [`VhdxSink`]
/// (or any VHDX whose first region table is intact).
fn size_field(file: &mut std::fs::File) -> io::Result<u64> {
    let mut id = [0u8; 8];
    file.seek(SeekFrom::Start(0))?;
    file.read_exact(&mut id)?;
    if &id != b"vhdxfile" {
        return Err(bad("this is not a VHDX"));
    }
    let mut table = vec![0u8; (64 * KIB) as usize];
    file.seek(SeekFrom::Start(REGION_1))?;
    file.read_exact(&mut table)?;
    let stored = u32::from_le_bytes(table[4..8].try_into().unwrap_or_default());
    table[4..8].fill(0);
    if &table[0..4] != b"regi" || crc32c(&table) != stored {
        return Err(bad("the VHDX's region table is damaged"));
    }
    let count = u32::from_le_bytes(table[8..12].try_into().unwrap_or_default()) as usize;
    let meta_guid = guid_bytes(GUID_METADATA);
    let mut meta_at = None;
    for i in 0..count.min(2047) {
        let e = 16 + i * 32;
        if e + 32 > table.len() {
            break;
        }
        if table[e..e + 16] == meta_guid {
            meta_at = Some(u64::from_le_bytes(
                table[e + 16..e + 24].try_into().unwrap_or_default(),
            ));
        }
    }
    let meta_at = meta_at.ok_or_else(|| bad("the VHDX has no metadata region"))?;
    let mut head = vec![0u8; 32 + 32 * 64];
    file.seek(SeekFrom::Start(meta_at))?;
    file.read_exact(&mut head)?;
    if &head[0..8] != b"metadata" {
        return Err(bad("the VHDX's metadata is damaged"));
    }
    let items = u16::from_le_bytes([head[10], head[11]]) as usize;
    let want = guid_bytes(GUID_VIRTUAL_DISK_SIZE);
    for i in 0..items.min(64) {
        let e = 32 + i * 32;
        if head[e..e + 16] == want {
            let at = u32::from_le_bytes(head[e + 16..e + 20].try_into().unwrap_or_default());
            return Ok(meta_at + u64::from(at));
        }
    }
    Err(bad("the VHDX has no virtual disk size"))
}

/// A VHDX's virtual size in bytes.
pub fn read_size(path: &Path) -> io::Result<u64> {
    let mut file = std::fs::File::open(path)?;
    let at = size_field(&mut file)?;
    let mut raw = [0u8; 8];
    file.seek(SeekFrom::Start(at))?;
    file.read_exact(&mut raw)?;
    Ok(u64::from_le_bytes(raw))
}

/// Grows a VHDX to `size` bytes (never shrinks it): blocks past the old end
/// are not present and read as zeros; the machine grows its partition on
/// its next start.
pub fn grow(path: &Path, size: u64) -> io::Result<()> {
    if size > MAX_SIZE || size % u64::from(LOGICAL_SECTOR) != 0 {
        return Err(bad("that disk size is not possible"));
    }
    let mut file = std::fs::OpenOptions::new().read(true).write(true).open(path)?;
    let at = size_field(&mut file)?;
    let mut raw = [0u8; 8];
    file.seek(SeekFrom::Start(at))?;
    file.read_exact(&mut raw)?;
    if size < u64::from_le_bytes(raw) {
        return Err(bad("a disk only grows"));
    }
    file.seek(SeekFrom::Start(at))?;
    file.write_all(&size.to_le_bytes())?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::qcow2_read::tests::sample;

    #[test]
    fn crc32c_is_castagnoli() {
        assert_eq!(crc32c(b"123456789"), 0xE306_9283);
        assert_eq!(crc32c(b""), 0);
    }

    #[test]
    fn guids_are_written_in_microsofts_order() {
        assert_eq!(
            guid_bytes(GUID_BAT),
            [
                0x66, 0x77, 0xc2, 0x2d, 0x23, 0xf6, 0x00, 0x42, 0x9d, 0x64, 0x11, 0x5e, 0x9b, 0xfd,
                0x4a, 0x08
            ]
        );
        assert_eq!(
            guid_bytes(GUID_METADATA),
            [
                0x06, 0xa2, 0x7c, 0x8b, 0x90, 0x47, 0x9a, 0x4b, 0xb8, 0xfe, 0x57, 0x5f, 0x05, 0x0f,
                0x88, 0x6e
            ]
        );
        assert_ne!(new_guid(), new_guid());
    }

    #[test]
    fn the_chunk_ratio_and_bat_slots_follow_the_specification() {
        assert_eq!(CHUNK_RATIO, 128);
        assert_eq!(bat_index(0), 0);
        assert_eq!(bat_index(127), 127);
        // Block 128 comes after the first sector-bitmap entry.
        assert_eq!(bat_index(128), 129);
        assert_eq!(bat_index(256), 258);
        // A 1 TiB disk's BAT fits its region.
        let last = bat_index(blocks_of(MAX_SIZE) - 1);
        assert!((last + 1) * 8 <= BAT_LEN, "{last}");
    }

    /// An independent reader of what [`VhdxSink`] writes: checks every
    /// structure and checksum the specification names, then rebuilds the
    /// disk.
    fn read_back(path: &Path) -> (u64, Vec<u8>) {
        let bytes = std::fs::read(path).unwrap();
        assert_eq!(&bytes[0..8], b"vhdxfile");
        // Headers: both valid, equal but for the sequence number.
        let mut seqs = Vec::new();
        for at in [HEADER_1, HEADER_2] {
            let mut h = bytes[at as usize..at as usize + 4096].to_vec();
            assert_eq!(&h[0..4], b"head");
            let stored = u32::from_le_bytes(h[4..8].try_into().unwrap());
            h[4..8].fill(0);
            assert_eq!(crc32c(&h), stored, "header checksum");
            assert_eq!(&h[48..64], &[0u8; 16], "no log in use");
            assert_eq!(u16::from_le_bytes([h[66], h[67]]), 1, "version");
            assert_eq!(u64::from_le_bytes(h[72..80].try_into().unwrap()), LOG_AT);
            seqs.push(u64::from_le_bytes(h[8..16].try_into().unwrap()));
        }
        assert_ne!(seqs[0], seqs[1]);
        // Region tables: both valid and the same.
        let table = |at: u64| {
            let mut t = bytes[at as usize..(at + 64 * KIB) as usize].to_vec();
            let stored = u32::from_le_bytes(t[4..8].try_into().unwrap());
            t[4..8].fill(0);
            assert_eq!(crc32c(&t), stored, "region table checksum");
            t
        };
        assert_eq!(table(REGION_1), table(REGION_2));
        let t = table(REGION_1);
        assert_eq!(&t[0..4], b"regi");
        let region = |guid: &str| -> (u64, u64) {
            let g = guid_bytes(guid);
            let n = u32::from_le_bytes(t[8..12].try_into().unwrap()) as usize;
            (0..n)
                .find_map(|i| {
                    let e = 16 + i * 32;
                    (t[e..e + 16] == g).then(|| {
                        assert_eq!(u32::from_le_bytes(t[e + 28..e + 32].try_into().unwrap()), 1);
                        (
                            u64::from_le_bytes(t[e + 16..e + 24].try_into().unwrap()),
                            u64::from(u32::from_le_bytes(t[e + 24..e + 28].try_into().unwrap())),
                        )
                    })
                })
                .expect("region")
        };
        let (bat_at, bat_len) = region(GUID_BAT);
        let (meta_at, meta_len) = region(GUID_METADATA);
        for (at, len) in [(bat_at, bat_len), (meta_at, meta_len)] {
            assert_eq!(at % MIB, 0);
            assert_eq!(len % MIB, 0);
        }
        // Metadata.
        let m = &bytes[meta_at as usize..(meta_at + meta_len) as usize];
        assert_eq!(&m[0..8], b"metadata");
        let item = |guid: &str| -> Vec<u8> {
            let g = guid_bytes(guid);
            let n = u16::from_le_bytes([m[10], m[11]]) as usize;
            (0..n)
                .find_map(|i| {
                    let e = 32 + i * 32;
                    (m[e..e + 16] == g).then(|| {
                        let at = u32::from_le_bytes(m[e + 16..e + 20].try_into().unwrap()) as usize;
                        let len = u32::from_le_bytes(m[e + 20..e + 24].try_into().unwrap()) as usize;
                        assert!(at >= 64 * 1024, "items start at 64 KiB or later");
                        m[at..at + len].to_vec()
                    })
                })
                .expect("metadata item")
        };
        let params = item(GUID_FILE_PARAMETERS);
        assert_eq!(u32::from_le_bytes(params[0..4].try_into().unwrap()) as u64, BLOCK);
        assert_eq!(&params[4..8], &[0u8; 4], "no parent, blocks not left allocated");
        let size = u64::from_le_bytes(item(GUID_VIRTUAL_DISK_SIZE).try_into().unwrap());
        assert_eq!(u32::from_le_bytes(item(GUID_LOGICAL_SECTOR).try_into().unwrap()), 512);
        assert_eq!(u32::from_le_bytes(item(GUID_PHYSICAL_SECTOR).try_into().unwrap()), 4096);
        assert_eq!(item(GUID_VIRTUAL_DISK_ID).len(), 16);
        // The BAT and the payload.
        let bat = &bytes[bat_at as usize..(bat_at + bat_len) as usize];
        let mut disk = vec![0u8; size as usize];
        for block in 0..blocks_of(size) {
            let i = bat_index(block) as usize;
            let entry = u64::from_le_bytes(bat[i * 8..i * 8 + 8].try_into().unwrap());
            if entry & 7 == 0 {
                continue;
            }
            assert_eq!(entry & 7, BAT_PRESENT);
            assert_eq!(entry >> 3 & 0x1ffff, 0, "reserved bits");
            let at = (entry >> 20) * MIB;
            assert!(at >= DATA_AT && at + BLOCK <= bytes.len() as u64, "{at}");
            let from = (block * BLOCK) as usize;
            let len = (BLOCK as usize).min(disk.len() - from);
            disk[from..from + len].copy_from_slice(&bytes[at as usize..at as usize + len]);
        }
        // Every sector-bitmap entry stays "not present".
        for chunk in 0..blocks_of(size) / CHUNK_RATIO {
            let i = ((chunk + 1) * CHUNK_RATIO + chunk) as usize;
            assert_eq!(&bat[i * 8..i * 8 + 8], &[0u8; 8], "bitmap entry {i}");
        }
        (size, disk)
    }

    #[test]
    fn a_qcow2_becomes_a_vhdx_that_reads_back() {
        let tmp = tempfile::tempdir().unwrap();
        let (file, want, guest) = sample();
        let src = tmp.path().join("in.qcow2");
        std::fs::write(&src, file).unwrap();
        let dst = tmp.path().join("out.vhdx");
        convert_qcow2(&src, &dst, &mut |_, _| true).unwrap();
        let (size, disk) = read_back(&dst);
        assert_eq!(size, guest.next_multiple_of(512));
        assert_eq!(&disk[..want.len()], &want[..]);
        // One block holds everything: the file is the headers and one block.
        assert_eq!(std::fs::metadata(&dst).unwrap().len(), DATA_AT + BLOCK);
        assert_eq!(read_size(&dst).unwrap(), size);
        // Never over a file; a stopped conversion leaves nothing.
        assert!(convert_qcow2(&src, &dst, &mut |_, _| true).is_err());
        let other = tmp.path().join("other.vhdx");
        assert!(convert_qcow2(&src, &other, &mut |_, _| false).is_err());
        assert!(!other.exists());
    }

    #[test]
    fn blocks_land_where_the_bat_says_even_past_a_bitmap_entry() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("big.vhdx");
        // 5 GiB: block 128 (at 4 GiB) comes after the first bitmap entry.
        let size = 5u64 << 30;
        let mut sink = VhdxSink::create(&path, size).unwrap();
        sink.write_at(0, &[1; 512]).unwrap();
        sink.write_at(40 << 20, &[2; 4096]).unwrap();
        sink.write_at((4 << 30) + (3 << 20), &[3; 512]).unwrap();
        // Out of order, outside the disk, across two blocks: refused.
        assert!(sink.write_at(0, &[9; 512]).is_err());
        assert!(sink.write_at(size, &[9; 512]).is_err());
        assert!(sink.write_at((32 << 20) * 129 - 100, &[9; 512]).is_err());
        sink.finish(size).unwrap();
        // Three blocks, so three blocks of file; the 5 GiB are not stored.
        assert_eq!(std::fs::metadata(&path).unwrap().len(), DATA_AT + 3 * BLOCK);
        let bytes = std::fs::read(&path).unwrap();
        let bat = &bytes[BAT_AT as usize..(BAT_AT + BAT_LEN) as usize];
        let entry = |i: usize| u64::from_le_bytes(bat[i * 8..i * 8 + 8].try_into().unwrap());
        assert_eq!(entry(0), BAT_PRESENT | (4 << 20));
        assert_eq!(entry(1), BAT_PRESENT | (36 << 20));
        assert_eq!(entry(128), 0, "the bitmap entry");
        assert_eq!(entry(129), BAT_PRESENT | (68 << 20));
        assert_eq!(entry(2), 0);
        assert_eq!(read_size(&path).unwrap(), size);
        assert_eq!(bytes[(DATA_AT + BLOCK + (40 << 20) - (32 << 20)) as usize], 2);
        assert_eq!(bytes[(DATA_AT + 2 * BLOCK + (3 << 20)) as usize], 3);
    }

    #[test]
    fn a_vhdx_grows_by_its_size_field_and_never_shrinks() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("g.vhdx");
        let mut sink = VhdxSink::create(&path, 3 << 30).unwrap();
        sink.write_at(0, &[7; 512]).unwrap();
        sink.finish(3 << 30).unwrap();
        let before = std::fs::read(&path).unwrap();
        grow(&path, 32 << 30).unwrap();
        assert_eq!(read_size(&path).unwrap(), 32 << 30);
        let after = std::fs::read(&path).unwrap();
        assert_eq!(before.len(), after.len());
        let diff: Vec<usize> = (0..before.len()).filter(|&i| before[i] != after[i]).collect();
        assert!(
            !diff.is_empty() && diff.iter().all(|&i| (META_AT..META_AT + META_LEN).contains(&(i as u64))),
            "only the metadata changed: {diff:?}"
        );
        assert!(grow(&path, 8 << 30).is_err());
        assert!(grow(&path, MAX_SIZE + 512).is_err());
        assert!(grow(&path, (32 << 30) + 1).is_err());
        // The data block is where it was.
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(bytes[DATA_AT as usize], 7);
    }

    #[test]
    fn what_is_not_a_vhdx_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let junk = tmp.path().join("junk");
        std::fs::write(&junk, vec![0u8; 300 * 1024]).unwrap();
        assert!(read_size(&junk).is_err());
        assert!(grow(&junk, 1 << 30).is_err());
        assert!(VhdxSink::create(&tmp.path().join("a"), 0).is_err());
        assert!(VhdxSink::create(&tmp.path().join("b"), 1000).is_err());
        assert!(VhdxSink::create(&tmp.path().join("c"), MAX_SIZE + 512).is_err());
    }
}
