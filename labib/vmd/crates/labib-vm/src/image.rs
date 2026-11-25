// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! The machine's base image: a pinned, checksummed official cloud image,
//! downloaded once after the person's yes (`docs/contracts/computer.md`
//! §2).

use sha2::{Digest, Sha256, Sha512};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// A pinned image. An image is kept only when **every** digest given
/// matches and at least one is given (an empty string is "not known
/// yet"): a spec with no digest at all fails closed, before anything is
/// downloaded.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImageSpec {
    /// What it is, for the set-up page.
    pub name: &'static str,
    pub url: &'static str,
    /// Lower-case hex (64 characters), or empty.
    pub sha256: &'static str,
    /// Lower-case hex (128 characters), or empty. Debian publishes this
    /// one in its signed `SHA512SUMS`.
    pub sha512: &'static str,
    /// Its size in bytes (shown before the person says yes).
    pub size: u64,
    /// The file name in `<data>/computer/`.
    pub file: &'static str,
}

/// Debian 13 (trixie) genericcloud for amd64 (Intel and AMD computers), the
/// 2026-11-11 build. Its SHA-512 is Debian's own (`SHA512SUMS` next to it);
/// the SHA-256 was taken from the file that matched it
/// (`docs/contracts/computer.md` §2.1).
pub const DEBIAN_13_AMD64: ImageSpec = ImageSpec {
    name: "Debian 13 (trixie), genericcloud, amd64, 20261111-2659",
    url: "https://cloud.debian.org/images/cloud/trixie/20261111-2659/debian-13-genericcloud-amd64-20261111-2659.qcow2",
    sha256: "e2d95cfb631bf38e30017c32653c2536b8d95447d4083040faffd147942ab9e9",
    sha512: "3247873136ba09b060fab45e9c115239f81c1d401fce00b8fa9b872013f7135d6a40b12462ab5ac03b9fa4ed5955dd0e8d1c900109a939ad7a0a4dafe7dea47b",
    size: 341_901_312,
    file: "debian-13-genericcloud-amd64-20261111-2659.qcow2",
};

/// Debian 13 (trixie) genericcloud for arm64 (Apple Silicon Macs, Windows
/// on Arm), the same 2026-11-11 build. The SHA-512 is from Debian's
/// `SHA512SUMS` of that build and the size from the mirror's
/// `Content-Length`. **The SHA-256 is deliberately empty**: taking it
/// needs the 338 MB file. After a download whose SHA-512 matched, fill it
/// in from `sha256sum debian-13-genericcloud-arm64-20261111-2659.qcow2`.
/// Until then the SHA-512 alone decides (and an image with neither digest
/// is refused, see [`ImageError::NoChecksum`]).
pub const DEBIAN_13_ARM64: ImageSpec = ImageSpec {
    name: "Debian 13 (trixie), genericcloud, arm64, 20261111-2659",
    url: "https://cloud.debian.org/images/cloud/trixie/20261111-2659/debian-13-genericcloud-arm64-20261111-2659.qcow2",
    sha256: "",
    sha512: "4a166ab9a73f27857896b799dff913199ea982e2379889340e60734ba43bea83840c1317f6257a9a8ca466b2293862181a597edc5cdb5d19d4cb704a85b4130a",
    size: 338_231_296,
    file: "debian-13-genericcloud-arm64-20261111-2659.qcow2",
};

/// The pinned image for a CPU architecture as Rust names it
/// (`std::env::consts::ARCH`: `x86_64`, `aarch64`). The machine runs the
/// host's own architecture (no emulation): an Intel or AMD computer gets
/// amd64, an Apple Silicon Mac or a Windows on Arm computer gets arm64.
pub fn for_arch(arch: &str) -> Option<ImageSpec> {
    match arch {
        "x86_64" => Some(DEBIAN_13_AMD64),
        "aarch64" => Some(DEBIAN_13_ARM64),
        _ => None,
    }
}

/// The image for this computer. An architecture with none gets the amd64
/// spec, which is never used: its hypervisor says "not this platform"
/// before anything is downloaded.
pub fn for_host() -> ImageSpec {
    for_arch(std::env::consts::ARCH).unwrap_or(DEBIAN_13_AMD64)
}

/// The Rust target of the helper that runs inside the machine: the
/// machine's own Linux architecture, musl, static.
pub fn guest_target(arch: &str) -> Option<&'static str> {
    match arch {
        "x86_64" => Some("x86_64-unknown-linux-musl"),
        "aarch64" => Some("aarch64-unknown-linux-musl"),
        _ => None,
    }
}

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
    #[error("this build of Labib has no checksum for the image, so it will not download it")]
    NoChecksum,
    #[error("stopped")]
    Stopped,
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// The digests an image is checked against, computed together as bytes
/// arrive.
struct Digests {
    sha256: Option<Sha256>,
    sha512: Option<Sha512>,
}

impl Digests {
    /// For the digests `spec` gives; `None` when it gives none (fail
    /// closed).
    fn for_spec(spec: &ImageSpec) -> Option<Self> {
        let d = Self {
            sha256: (!spec.sha256.is_empty()).then(Sha256::new),
            sha512: (!spec.sha512.is_empty()).then(Sha512::new),
        };
        (d.sha256.is_some() || d.sha512.is_some()).then_some(d)
    }

    fn update(&mut self, bytes: &[u8]) {
        if let Some(h) = &mut self.sha256 {
            h.update(bytes);
        }
        if let Some(h) = &mut self.sha512 {
            h.update(bytes);
        }
    }

    /// Whether every digest the spec gives matches.
    fn matches(self, spec: &ImageSpec) -> bool {
        self.sha256
            .is_none_or(|h| hex(&h.finalize()) == spec.sha256)
            && self
                .sha512
                .is_none_or(|h| hex(&h.finalize()) == spec.sha512)
    }
}

/// Whether the file at `path` is the image `spec` pins.
pub fn matches_spec(spec: &ImageSpec, path: &Path) -> Result<bool, ImageError> {
    let mut digests = Digests::for_spec(spec).ok_or(ImageError::NoChecksum)?;
    let mut file = std::fs::File::open(path)?;
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        digests.update(&buf[..n]);
    }
    Ok(digests.matches(spec))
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
    if Digests::for_spec(spec).is_none() {
        return Err(ImageError::NoChecksum);
    }
    if dest.is_file() && matches_spec(spec, dest)? {
        progress(spec.size, spec.size);
        return Ok(());
    }
    let part = dest.with_extension("part");
    let _ = std::fs::remove_file(&part);
    let result = (|| -> Result<(), ImageError> {
        let mut reader: Box<dyn Read> = match source {
            ImageSource::File(p) => Box::new(std::fs::File::open(p)?),
            #[cfg(feature = "download")]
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
            #[cfg(not(feature = "download"))]
            ImageSource::Download => {
                return Err(ImageError::Download(
                    "this build of labib-vm has no download support".into(),
                ));
            }
        };
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&part)?;
        let mut digests = Digests::for_spec(spec).ok_or(ImageError::NoChecksum)?;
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
            digests.update(&buf[..n]);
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
        if !digests.matches(spec) {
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
            sha512: "",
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
    fn the_pinned_images_are_official_https_addresses_with_checksums() {
        for (spec, arch) in [(DEBIAN_13_AMD64, "amd64"), (DEBIAN_13_ARM64, "arm64")] {
            assert!(
                spec.url
                    .starts_with("https://cloud.debian.org/images/cloud/trixie/"),
                "{}",
                spec.url
            );
            assert!(spec.url.ends_with(spec.file));
            assert!(spec.file.contains(&format!("genericcloud-{arch}-")));
            assert!(spec.name.contains(arch));
            // One digest at least, each well formed.
            assert!(!spec.sha256.is_empty() || !spec.sha512.is_empty());
            for (digest, len) in [(spec.sha256, 64), (spec.sha512, 128)] {
                assert!(digest.is_empty() || digest.len() == len, "{digest}");
                assert!(
                    digest
                        .chars()
                        .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
                );
            }
            assert!(spec.size > 100_000_000 && spec.size < 2_000_000_000);
        }
        // The same build of Debian for both.
        let build = |s: &ImageSpec| s.url.split('/').nth_back(1).map(str::to_string);
        assert_eq!(build(&DEBIAN_13_AMD64), build(&DEBIAN_13_ARM64));
        assert_ne!(DEBIAN_13_AMD64.sha512, DEBIAN_13_ARM64.sha512);
    }

    #[test]
    fn the_image_follows_the_computers_architecture() {
        assert_eq!(for_arch("x86_64"), Some(DEBIAN_13_AMD64));
        assert_eq!(for_arch("aarch64"), Some(DEBIAN_13_ARM64));
        assert_eq!(for_arch("riscv64"), None);
        assert_eq!(for_arch("x86"), None);
        assert_eq!(guest_target("x86_64"), Some("x86_64-unknown-linux-musl"));
        assert_eq!(guest_target("aarch64"), Some("aarch64-unknown-linux-musl"));
        assert_eq!(guest_target("arm"), None);
        // This computer's own pick is one of the two.
        let host = for_host();
        assert!(host == DEBIAN_13_AMD64 || host == DEBIAN_13_ARM64);
        if std::env::consts::ARCH == "aarch64" {
            assert_eq!(host, DEBIAN_13_ARM64);
        } else {
            assert_eq!(host, DEBIAN_13_AMD64);
        }
    }

    #[test]
    fn an_image_with_no_checksum_is_refused_before_anything_is_read() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("source");
        std::fs::write(&source, b"bytes").unwrap();
        let mut spec = spec_for(b"bytes");
        spec.sha256 = "";
        spec.sha512 = "";
        let dest = tmp.path().join("image.qcow2");
        let err = fetch(&spec, &ImageSource::File(source), &dest, &mut |_, _| true).unwrap_err();
        assert!(matches!(err, ImageError::NoChecksum), "{err}");
        assert!(!dest.exists());
        assert!(!dest.with_extension("part").exists());
    }

    #[test]
    fn every_digest_given_must_match() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("source");
        std::fs::write(&source, b"the image bytes").unwrap();
        let sha512 = hex(&Sha512::digest(b"the image bytes"));
        // SHA-512 alone decides (the arm64 pin's case).
        let mut spec = spec_for(b"the image bytes");
        spec.sha256 = "";
        spec.sha512 = Box::leak(sha512.clone().into_boxed_str());
        let dest = tmp.path().join("a.qcow2");
        fetch(
            &spec,
            &ImageSource::File(source.clone()),
            &dest,
            &mut |_, _| true,
        )
        .unwrap();
        assert!(matches_spec(&spec, &dest).unwrap());
        // A right SHA-256 does not excuse a wrong SHA-512, nor the reverse.
        let wrong512 = "0".repeat(128);
        let mut both = spec_for(b"the image bytes");
        both.sha512 = Box::leak(wrong512.into_boxed_str());
        let dest = tmp.path().join("b.qcow2");
        let err = fetch(
            &both,
            &ImageSource::File(source.clone()),
            &dest,
            &mut |_, _| true,
        )
        .unwrap_err();
        assert!(matches!(err, ImageError::Checksum), "{err}");
        assert!(!dest.exists());
        let mut other = spec_for(b"the image bytes");
        other.sha256 = Box::leak("0".repeat(64).into_boxed_str());
        other.sha512 = Box::leak(sha512.into_boxed_str());
        let err = fetch(
            &other,
            &ImageSource::File(source),
            &tmp.path().join("c.qcow2"),
            &mut |_, _| true,
        )
        .unwrap_err();
        assert!(matches!(err, ImageError::Checksum), "{err}");
    }
}
