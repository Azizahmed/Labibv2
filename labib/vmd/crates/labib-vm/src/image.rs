// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's base image: a pinned, checksummed official cloud image,
//! downloaded once after the person's yes (`docs/contracts/computer.md`
//! §2).

use sha2::{Digest, Sha256};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// A pinned image.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImageSpec {
    /// What it is, for the set-up page.
    pub name: &'static str,
    pub url: &'static str,
    pub sha256: &'static str,
    /// Its size in bytes (shown before the person says yes).
    pub size: u64,
    /// The file name in `<data>/computer/`.
    pub file: &'static str,
}

/// Debian 13 (trixie) genericcloud for amd64, the 2026-11-11 build. Its
/// SHA-512 is Debian's own (`SHA512SUMS` next to it); this SHA-256 was
/// taken from the file that matched it (`docs/contracts/computer.md` §2.1).
pub const DEBIAN_13: ImageSpec = ImageSpec {
    name: "Debian 13 (trixie), genericcloud, amd64, 20261111-2659",
    url: "https://cloud.debian.org/images/cloud/trixie/20261111-2659/debian-13-genericcloud-amd64-20261111-2659.qcow2",
    sha256: "e2d95cfb631bf38e30017c32653c2536b8d95447d4083040faffd147942ab9e9",
    size: 341_901_312,
    file: "debian-13-genericcloud-amd64-20261111-2659.qcow2",
};

/// A development build may take the image from a file instead
/// (`scripts/fetch-vm-tools.sh --image` puts it in the cache); it is still
/// checked against the pinned SHA-256.
pub const ENV_IMAGE: &str = "LABIB_VM_IMAGE";

/// Where the image comes from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ImageSource {
    /// Downloaded from its address.
    Download,
    /// Copied from a file already on this computer.
    File(PathBuf),
}

impl ImageSource {
    /// [`ENV_IMAGE`] in a development build, else the download.
    pub fn from_env() -> Self {
        if cfg!(debug_assertions) {
            if let Some(p) = std::env::var_os(ENV_IMAGE) {
                return Self::File(p.into());
            }
        }
        Self::Download
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ImageError {
    #[error("the image could not be downloaded: {0}")]
    Download(String),
    #[error(
        "the image downloaded is not the one expected (its checksum differs); nothing was kept"
    )]
    Checksum,
    #[error("the image is {got} bytes, not the {want} expected; nothing was kept")]
    Size { got: u64, want: u64 },
    #[error("stopped")]
    Stopped,
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// The SHA-256 of a file, in lower-case hex.
pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(hex(&hash.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Puts the image at `dest` (unless a file whose checksum matches is
/// already there): downloaded (or copied) into a part file, checked for size
/// and SHA-256 while it arrives, then moved into place. `progress(done,
/// total)` is told as bytes arrive; returning `false` stops it.
pub fn fetch(
    spec: &ImageSpec,
    source: &ImageSource,
    dest: &Path,
    progress: &mut dyn FnMut(u64, u64) -> bool,
) -> Result<(), ImageError> {
    if dest.is_file() && sha256_file(dest)? == spec.sha256 {
        progress(spec.size, spec.size);
        return Ok(());
    }
    let part = dest.with_extension("part");
    let _ = std::fs::remove_file(&part);
    let result = (|| -> Result<(), ImageError> {
        let mut reader: Box<dyn Read> = match source {
            ImageSource::File(p) => Box::new(std::fs::File::open(p)?),
            ImageSource::Download => {
                let client = reqwest::blocking::Client::builder()
                    .https_only(true)
                    .connect_timeout(std::time::Duration::from_secs(30))
                    .timeout(None)
                    .build()
                    .map_err(|e| ImageError::Download(e.to_string()))?;
                let response = client
                    .get(spec.url)
                    .send()
                    .and_then(reqwest::blocking::Response::error_for_status)
                    .map_err(|e| ImageError::Download(e.to_string()))?;
                Box::new(response)
            }
        };
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&part)?;
        let mut hash = Sha256::new();
        let mut done = 0u64;
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = reader.read(&mut buf).map_err(|e| match source {
                ImageSource::Download => ImageError::Download(e.to_string()),
                ImageSource::File(_) => ImageError::Io(e),
            })?;
            if n == 0 {
                break;
            }
            done += n as u64;
            if done > spec.size {
                return Err(ImageError::Size {
                    got: done,
                    want: spec.size,
                });
            }
            hash.update(&buf[..n]);
            out.write_all(&buf[..n])?;
            if !progress(done, spec.size) {
                return Err(ImageError::Stopped);
            }
        }
        if done != spec.size {
            return Err(ImageError::Size {
                got: done,
                want: spec.size,
            });
        }
        if hex(&hash.finalize()) != spec.sha256 {
            return Err(ImageError::Checksum);
        }
        out.sync_all()?;
        std::fs::rename(&part, dest)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec_for(bytes: &[u8]) -> ImageSpec {
        let sha = hex(&Sha256::digest(bytes));
        ImageSpec {
            name: "test",
            url: "https://example.invalid/never",
            sha256: Box::leak(sha.into_boxed_str()),
            size: bytes.len() as u64,
            file: "test.qcow2",
        }
    }

    #[test]
    fn an_image_is_kept_only_when_it_matches() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("source");
        std::fs::write(&source, b"the image bytes").unwrap();
        let spec = spec_for(b"the image bytes");
        let dest = tmp.path().join("image.qcow2");
        let mut seen = Vec::new();
        fetch(
            &spec,
            &ImageSource::File(source.clone()),
            &dest,
            &mut |d, t| {
                seen.push((d, t));
                true
            },
        )
        .unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"the image bytes");
        assert_eq!(seen.last(), Some(&(15, 15)));
        // Already there: nothing is read.
        fetch(
            &spec,
            &ImageSource::File("/nowhere".into()),
            &dest,
            &mut |_, _| true,
        )
        .unwrap();
        // Another file of the same size, a longer one, a shorter one.
        let other = tmp.path().join("other");
        for (bytes, what) in [
            (&b"the image bytez"[..], "checksum"),
            (&b"the image bytes and more"[..], "size"),
            (&b"short"[..], "size"),
        ] {
            std::fs::write(&other, bytes).unwrap();
            let dest = tmp.path().join(format!("{what}.qcow2"));
            let err = fetch(
                &spec,
                &ImageSource::File(other.clone()),
                &dest,
                &mut |_, _| true,
            )
            .unwrap_err();
            match what {
                "checksum" => assert!(matches!(err, ImageError::Checksum), "{err}"),
                _ => assert!(matches!(err, ImageError::Size { .. }), "{err}"),
            }
            assert!(!dest.exists());
            assert!(!dest.with_extension("part").exists());
        }
        // Stopped by the person.
        let dest = tmp.path().join("stopped.qcow2");
        let err = fetch(&spec, &ImageSource::File(source), &dest, &mut |_, _| false).unwrap_err();
        assert!(matches!(err, ImageError::Stopped));
        assert!(!dest.exists());
    }

    #[test]
    fn the_pinned_image_is_an_official_https_address() {
        assert!(
            DEBIAN_13
                .url
                .starts_with("https://cloud.debian.org/images/cloud/")
        );
        assert_eq!(DEBIAN_13.sha256.len(), 64);
        assert!(DEBIAN_13.url.ends_with(DEBIAN_13.file));
    }
}
