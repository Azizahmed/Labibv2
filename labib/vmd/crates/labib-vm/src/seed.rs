// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's NoCloud seed: a small ISO 9660 disk labelled `cidata`,
//! built by Labib, holding `user-data`, `meta-data` and the helper
//! (`docs/contracts/computer.md` §2). cloud-init reads it on the first
//! boot; the helper's service copies itself from it on every boot, so a new
//! Labib brings a new helper.

use std::io;
use std::path::Path;

const SECTOR: usize = 2048;
/// The label cloud-init looks for.
pub const LABEL: &str = "cidata";

/// One file of the seed.
pub struct SeedFile<'a> {
    /// A plain name: lower-case letters, digits, `-`, `_`, `.`.
    pub name: &'a str,
    pub bytes: &'a [u8],
}

fn both16(v: u16) -> [u8; 4] {
    let mut out = [0u8; 4];
    out[..2].copy_from_slice(&v.to_le_bytes());
    out[2..].copy_from_slice(&v.to_be_bytes());
    out
}

fn both32(v: u32) -> [u8; 8] {
    let mut out = [0u8; 8];
    out[..4].copy_from_slice(&v.to_le_bytes());
    out[4..].copy_from_slice(&v.to_be_bytes());
    out
}

fn dir_record(name: &[u8], extent: u32, size: u32, dir: bool) -> Vec<u8> {
    let len = 33 + name.len() + usize::from(name.len().is_multiple_of(2));
    let mut r = vec![0u8; len];
    r[0] = len as u8;
    r[2..10].copy_from_slice(&both32(extent));
    r[10..18].copy_from_slice(&both32(size));
    // 1970-01-01, offset 0 (a fixed date: the same seed is the same bytes).
    r[18] = 70;
    r[19] = 1;
    r[20] = 1;
    r[25] = if dir { 2 } else { 0 };
    r[28..32].copy_from_slice(&both16(1));
    r[32] = name.len() as u8;
    r[33..33 + name.len()].copy_from_slice(name);
    r
}

fn padded(text: &str, len: usize) -> Vec<u8> {
    let mut out = text.as_bytes().to_vec();
    out.resize(len, b' ');
    out
}

/// The bytes of an ISO 9660 image (level 2 names, no extensions) with the
/// volume label [`LABEL`] and `files` in its root folder. Linux shows the
/// names as written, in lower case.
pub fn iso(files: &[SeedFile<'_>]) -> io::Result<Vec<u8>> {
    let mut files: Vec<&SeedFile<'_>> = files.iter().collect();
    files.sort_by(|a, b| a.name.cmp(b.name));
    for f in &files {
        let ok = !f.name.is_empty()
            && f.name.len() <= 28
            && f.name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_.".contains(c));
        if !ok {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{} is not a seed file name", f.name),
            ));
        }
    }
    // Sectors: 16 PVD, 17 terminator, 18 L path table, 19 M path table,
    // 20 root folder, then the files.
    let root_at = 20u32;
    let mut root = Vec::new();
    let mut extents = Vec::new();
    let mut next = root_at + 1;
    for f in &files {
        extents.push(next);
        next += f.bytes.len().div_ceil(SECTOR).max(1) as u32;
    }
    root.extend(dir_record(&[0], root_at, SECTOR as u32, true));
    root.extend(dir_record(&[1], root_at, SECTOR as u32, true));
    for (f, extent) in files.iter().zip(&extents) {
        let name = format!("{};1", f.name.to_ascii_uppercase());
        let size = u32::try_from(f.bytes.len())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a seed file is too big"))?;
        root.extend(dir_record(name.as_bytes(), *extent, size, false));
    }
    if root.len() > SECTOR {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "too many seed files",
        ));
    }
    let total = next as usize;
    let mut image = vec![0u8; total * SECTOR];
    // The primary volume descriptor.
    let pvd = &mut image[16 * SECTOR..17 * SECTOR];
    pvd[0] = 1;
    pvd[1..6].copy_from_slice(b"CD001");
    pvd[6] = 1;
    pvd[8..40].copy_from_slice(&padded("LINUX", 32));
    pvd[40..72].copy_from_slice(&padded(LABEL, 32));
    pvd[80..88].copy_from_slice(&both32(total as u32));
    pvd[120..124].copy_from_slice(&both16(1));
    pvd[124..128].copy_from_slice(&both16(1));
    pvd[128..132].copy_from_slice(&both16(SECTOR as u16));
    pvd[132..140].copy_from_slice(&both32(10));
    pvd[140..144].copy_from_slice(&18u32.to_le_bytes());
    pvd[148..152].copy_from_slice(&19u32.to_be_bytes());
    let root_record = dir_record(&[0], root_at, SECTOR as u32, true);
    pvd[156..190].copy_from_slice(&root_record);
    for (at, len) in [
        (190, 128),
        (318, 128),
        (446, 128),
        (574, 128),
        (702, 37),
        (739, 37),
        (776, 37),
    ] {
        pvd[at..at + len].copy_from_slice(&padded("", len));
    }
    for at in [813, 830, 847, 864] {
        pvd[at..at + 16].copy_from_slice(b"0000000000000000");
    }
    pvd[881] = 1;
    // The terminator.
    let end = &mut image[17 * SECTOR..18 * SECTOR];
    end[0] = 255;
    end[1..6].copy_from_slice(b"CD001");
    end[6] = 1;
    // The path tables: one entry, the root.
    let mut l = [0u8; 10];
    l[0] = 1;
    l[2..6].copy_from_slice(&root_at.to_le_bytes());
    l[6..8].copy_from_slice(&1u16.to_le_bytes());
    image[18 * SECTOR..18 * SECTOR + 10].copy_from_slice(&l);
    let mut m = [0u8; 10];
    m[0] = 1;
    m[2..6].copy_from_slice(&root_at.to_be_bytes());
    m[6..8].copy_from_slice(&1u16.to_be_bytes());
    image[19 * SECTOR..19 * SECTOR + 10].copy_from_slice(&m);
    let at = root_at as usize * SECTOR;
    image[at..at + root.len()].copy_from_slice(&root);
    for (f, extent) in files.iter().zip(&extents) {
        let at = *extent as usize * SECTOR;
        image[at..at + f.bytes.len()].copy_from_slice(f.bytes);
    }
    Ok(image)
}

/// `meta-data`: the instance (one per disk: a new one runs first-boot
/// set-up again) and the machine's name.
pub fn meta_data(instance: &str) -> String {
    format!("instance-id: {instance}\nlocal-hostname: labib-computer\n")
}

/// `user-data`: the machine's user (`labib`, no password, allowed to
/// administer the machine it lives in), the helper as a service copied from
/// the seed on each boot, `/workspace`, and no waiting for a network that
/// is not there. Apt's timers are off: the machine reaches the internet
/// only when an agent or the person asks, through the door.
pub fn user_data() -> String {
    let user = labib_vm_guest::proto::USER;
    format!(
        r#"#cloud-config
hostname: labib-computer
ssh_pwauth: false
users:
  - name: {user}
    gecos: Labib's agents
    shell: /bin/bash
    lock_passwd: true
    sudo: "ALL=(ALL) NOPASSWD:ALL"
write_files:
  - path: /etc/systemd/system/labib-vm-guest.service
    permissions: "0644"
    content: |
      [Unit]
      Description=Labib's helper (vsock)
      After=local-fs.target
      [Service]
      ExecStartPre=/bin/sh -c 'mkdir -p /run/labib-seed && mount -o ro /dev/disk/by-label/{LABEL} /run/labib-seed && install -m 0755 /run/labib-seed/labib-vm-guest /usr/local/bin/labib-vm-guest; umount /run/labib-seed 2>/dev/null; true'
      ExecStart=/usr/local/bin/labib-vm-guest serve
      Restart=always
      RestartSec=1
      [Install]
      WantedBy=multi-user.target
runcmd:
  - [systemctl, mask, systemd-networkd-wait-online.service, apt-daily.timer, apt-daily-upgrade.timer]
  - [mkdir, -p, /workspace]
  - [chown, "{user}:{user}", /workspace]
  - [systemctl, daemon-reload]
  - [systemctl, enable, --now, labib-vm-guest.service]
"#
    )
}

/// Writes the seed for `instance` with the helper at `guest`.
pub fn write(path: &Path, instance: &str, guest: &Path) -> io::Result<()> {
    let helper = std::fs::read(guest)?;
    let user = user_data();
    let meta = meta_data(instance);
    let bytes = iso(&[
        SeedFile {
            name: "user-data",
            bytes: user.as_bytes(),
        },
        SeedFile {
            name: "meta-data",
            bytes: meta.as_bytes(),
        },
        SeedFile {
            name: "labib-vm-guest",
            bytes: &helper,
        },
    ])?;
    crate::write_atomic(path, &bytes).map_err(|e| io::Error::other(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_seed_is_an_iso_with_its_label_and_files() {
        let big = vec![7u8; 5000];
        let image = iso(&[
            SeedFile {
                name: "user-data",
                bytes: b"#cloud-config\n",
            },
            SeedFile {
                name: "meta-data",
                bytes: b"instance-id: x\n",
            },
            SeedFile {
                name: "labib-vm-guest",
                bytes: &big,
            },
        ])
        .unwrap();
        assert_eq!(&image[16 * SECTOR + 1..16 * SECTOR + 6], b"CD001");
        assert_eq!(&image[16 * SECTOR + 40..16 * SECTOR + 46], b"cidata");
        assert_eq!(image.len() % SECTOR, 0);
        // Read the root folder back as a reader would.
        let root_at = u32::from_le_bytes(
            image[16 * SECTOR + 158..16 * SECTOR + 162]
                .try_into()
                .unwrap(),
        );
        let mut at = root_at as usize * SECTOR;
        let mut names = Vec::new();
        while image[at] != 0 {
            let len = image[at] as usize;
            let extent = u32::from_le_bytes(image[at + 2..at + 6].try_into().unwrap()) as usize;
            let size = u32::from_le_bytes(image[at + 10..at + 14].try_into().unwrap()) as usize;
            let nlen = image[at + 32] as usize;
            let name = image[at + 33..at + 33 + nlen].to_vec();
            if nlen > 1 {
                names.push((
                    String::from_utf8(name).unwrap(),
                    image[extent * SECTOR..extent * SECTOR + size].to_vec(),
                ));
            }
            at += len;
        }
        assert_eq!(
            names.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(),
            ["LABIB-VM-GUEST;1", "META-DATA;1", "USER-DATA;1"]
        );
        assert_eq!(names[0].1, big);
        assert_eq!(names[2].1, b"#cloud-config\n");
        assert!(
            iso(&[SeedFile {
                name: "../x",
                bytes: b""
            }])
            .is_err()
        );
    }

    #[test]
    fn user_data_installs_the_helper_and_waits_for_no_network() {
        let text = user_data();
        assert!(text.starts_with("#cloud-config\n"));
        assert!(text.contains("systemd-networkd-wait-online.service"));
        assert!(text.contains("apt-daily.timer"));
        assert!(text.contains("/dev/disk/by-label/cidata"));
        assert!(text.contains("labib-vm-guest serve"));
        assert!(text.contains("lock_passwd: true"));
        assert_eq!(
            meta_data("labib-1"),
            "instance-id: labib-1\nlocal-hostname: labib-computer\n"
        );
    }

    /// When `xorriso` is installed (a development computer), it reads the
    /// seed back.
    #[test]
    fn xorriso_reads_the_seed() {
        if std::process::Command::new("xorriso")
            .arg("-version")
            .output()
            .is_err()
        {
            return;
        }
        let tmp = tempfile::tempdir().unwrap();
        let guest = tmp.path().join("guest");
        std::fs::write(&guest, vec![1u8; 70_000]).unwrap();
        let seed = tmp.path().join("seed.iso");
        write(&seed, "labib-test", &guest).unwrap();
        let out = std::process::Command::new("xorriso")
            .args(["-indev"])
            .arg(&seed)
            .args(["-pvd_info", "-lsl", "/"])
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&out.stdout).to_string()
            + &String::from_utf8_lossy(&out.stderr);
        assert!(text.contains("cidata"), "{text}");
        assert!(text.to_ascii_lowercase().contains("user-data"), "{text}");
        assert!(text.contains("70000"), "{text}");
    }
}
