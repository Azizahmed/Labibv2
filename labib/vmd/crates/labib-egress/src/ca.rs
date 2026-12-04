// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Labib's certificate authority for level 2 (§3.2, §9.9): what lets the
//! egress end an agent's TLS to a listed service and read the request's
//! method and path.
//!
//! - **Fresh at each start** of the egress, its key made here and kept in
//!   this process's memory only: never written, never in a backup, gone when
//!   the egress stops. The egress ends itself an hour before the CA expires,
//!   and its start loop brings it back with a new one.
//! - **At most 7 days** of validity.
//! - **Name-constrained** (X.509 Name Constraints): `permittedSubtrees` are
//!   exactly the services' hosts from `net-rules.json` (and, as X.509 has
//!   it, their subdomains; spike change 7), and every IP address is an
//!   excluded subtree, so even a stolen key can't sign for a bank, for any
//!   host off the list, or for an address. Every client the spike tried
//!   enforces this.
//! - **Path length 0**: it signs leaves only, never another authority.
//! - Trusted by agent sessions alone, through the files written here
//!   (`ca.pem`, and `bundle.pem` = the system's roots plus this one) and the
//!   environment the core gives a session (`netTrustEnv` in
//!   `apps/headless/src/netHold.ts`). Never the system's trust store, never
//!   Chromium's, never the person's own computer.

use rcgen::{
    BasicConstraints, CertificateParams, CidrSubnet, DistinguishedName, DnType,
    ExtendedKeyUsagePurpose, GeneralSubtree, IsCa, Issuer, KeyPair, KeyUsagePurpose,
    NameConstraints, SerialNumber,
};
use rustls::ServerConfig;
use rustls::crypto::CryptoProvider;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use std::collections::HashMap;
use std::io::{self, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};
use time::OffsetDateTime;

/// The longest a CA lives (§9.9).
pub const MAX_DAYS: u64 = 7;
/// What a leaf and the CA allow for clocks that disagree a little.
const SKEW: Duration = Duration::from_secs(3600);

pub struct Ca {
    issuer: Issuer<'static, KeyPair>,
    /// the CA's certificate, PEM: what agent sessions trust
    pub pem: String,
    /// one key for every leaf, made with the CA, in memory only
    leaf_key: KeyPair,
    hosts: Vec<String>,
    not_before: OffsetDateTime,
    not_after: OffsetDateTime,
    pub expires: SystemTime,
    provider: Arc<CryptoProvider>,
    configs: Mutex<HashMap<String, Arc<ServerConfig>>>,
}

fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    let mut got = 0;
    while got < N {
        // SAFETY: writes at most N - got bytes into b[got..].
        let n = unsafe { libc::getrandom(b[got..].as_mut_ptr().cast(), N - got, 0) };
        if n > 0 {
            got += n as usize;
        }
    }
    b
}

fn serial() -> SerialNumber {
    let mut s = random::<16>();
    s[0] &= 0x7f; // positive
    s[0] |= 0x01; // and never a leading zero byte
    SerialNumber::from_slice(&s)
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

impl Ca {
    /// A new CA for `hosts` (the services' hosts), valid for `days` (1 to 7).
    pub fn new(hosts: &[String], days: u64) -> Result<Ca, String> {
        if hosts.is_empty() {
            return Err("no service hosts to sign for".into());
        }
        let days = days.clamp(1, MAX_DAYS);
        let now = SystemTime::now();
        let expires = now + Duration::from_secs(days * 86_400);
        let not_before = OffsetDateTime::from(now - SKEW);
        let not_after = OffsetDateTime::from(expires);
        let key = KeyPair::generate().map_err(|e| format!("CA key: {e}"))?;
        let leaf_key = KeyPair::generate().map_err(|e| format!("leaf key: {e}"))?;
        let mut p = CertificateParams::default();
        let mut dn = DistinguishedName::new();
        dn.push(DnType::OrganizationName, "Labib");
        // a name of its own each start, so nothing that remembers an older one confuses the two
        dn.push(
            DnType::CommonName,
            format!(
                "Labib network hold for agent sessions {}",
                hex(&random::<4>())
            ),
        );
        p.distinguished_name = dn;
        p.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
        p.key_usages = vec![
            KeyUsagePurpose::KeyCertSign,
            KeyUsagePurpose::CrlSign,
            KeyUsagePurpose::DigitalSignature,
        ];
        p.name_constraints = Some(NameConstraints {
            permitted_subtrees: hosts
                .iter()
                .map(|h| GeneralSubtree::DnsName(h.clone()))
                .collect(),
            excluded_subtrees: vec![
                GeneralSubtree::IpAddress(CidrSubnet::V4([0; 4], [0; 4])),
                GeneralSubtree::IpAddress(CidrSubnet::V6([0; 16], [0; 16])),
            ],
        });
        p.not_before = not_before;
        p.not_after = not_after;
        p.serial_number = Some(serial());
        let cert = p.self_signed(&key).map_err(|e| format!("CA: {e}"))?;
        Ok(Ca {
            pem: cert.pem(),
            issuer: Issuer::new(p, key),
            leaf_key,
            hosts: hosts.to_vec(),
            not_before,
            not_after,
            expires,
            provider: Arc::new(rustls::crypto::ring::default_provider()),
            configs: Mutex::new(HashMap::new()),
        })
    }

    /// Whether this CA signs for `host` (one of the services' hosts, exactly).
    pub fn covers(&self, host: &str) -> bool {
        self.hosts.iter().any(|h| h == host)
    }

    /// A leaf for `host`, signed by this CA (DER).
    fn leaf(&self, host: &str) -> Result<CertificateDer<'static>, String> {
        let mut p = CertificateParams::new(vec![host.to_string()]).map_err(|e| e.to_string())?;
        let mut dn = DistinguishedName::new();
        dn.push(DnType::CommonName, host);
        p.distinguished_name = dn;
        p.is_ca = IsCa::ExplicitNoCa;
        p.key_usages = vec![KeyUsagePurpose::DigitalSignature];
        p.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
        p.use_authority_key_identifier_extension = true;
        p.not_before = self.not_before;
        p.not_after = self.not_after;
        p.serial_number = Some(serial());
        let c = p
            .signed_by(&self.leaf_key, &self.issuer)
            .map_err(|e| e.to_string())?;
        Ok(c.der().clone())
    }

    /// The TLS setting the egress answers an agent's program with for
    /// `host` (HTTP/2 and HTTP/1.1 offered), made once per host; None for a
    /// host the CA doesn't sign for.
    pub fn server_config(&self, host: &str) -> Option<Arc<ServerConfig>> {
        if !self.covers(host) {
            return None;
        }
        if let Some(c) = self.configs.lock().ok()?.get(host) {
            return Some(c.clone());
        }
        let leaf = self.leaf(host).ok()?;
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(self.leaf_key.serialize_der()));
        let mut cfg = ServerConfig::builder_with_provider(self.provider.clone())
            .with_safe_default_protocol_versions()
            .ok()?
            .with_no_client_auth()
            .with_single_cert(vec![leaf], key)
            .ok()?;
        cfg.alpn_protocols = vec![b"h2".to_vec(), b"http/1.1".to_vec()];
        let cfg = Arc::new(cfg);
        if let Ok(mut m) = self.configs.lock() {
            m.insert(host.to_string(), cfg.clone());
        }
        Some(cfg)
    }

    /// The bundle agent sessions read their roots from: the system's own,
    /// then this CA.
    pub fn bundle(&self, system: &str) -> String {
        let mut s = system.trim_end().to_string();
        if !s.is_empty() {
            s.push('\n');
        }
        s.push_str("# Labib's network hold: trusted by agent sessions only, for the services it lists (docs/design/network-hold.md §3.2)\n");
        s.push_str(&self.pem);
        s
    }

    /// Writes `ca.pem` and `bundle.pem` into `dir` (readable by all, the
    /// certificates only: the key is never written).
    pub fn write(&self, dir: &Path, system: &str) -> io::Result<()> {
        write_public(&dir.join("ca.pem"), &self.pem)?;
        write_public(&dir.join("bundle.pem"), &self.bundle(system))
    }
}

/// A file replaced whole (written aside, then renamed), mode 0644.
fn write_public(path: &Path, text: &str) -> io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    let tmp = path.with_extension("tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o644)
        .open(&tmp)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    std::fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustls::RootCertStore;
    use rustls::client::WebPkiServerVerifier;
    use rustls::client::danger::ServerCertVerifier;
    use rustls::pki_types::{ServerName, UnixTime};

    fn hosts() -> Vec<String> {
        vec!["api.github.com".into(), "gmail.googleapis.com".into()]
    }

    fn verify(ca: &Ca, leaf: &CertificateDer<'static>, name: &str) -> Result<(), String> {
        let mut roots = RootCertStore::empty();
        let ca_der = rustls::pki_types::pem::PemObject::from_pem_slice(ca.pem.as_bytes()).unwrap();
        roots.add(ca_der).unwrap();
        let v = WebPkiServerVerifier::builder_with_provider(Arc::new(roots), ca.provider.clone())
            .build()
            .unwrap();
        v.verify_server_cert(
            leaf,
            &[],
            &ServerName::try_from(name.to_string()).unwrap(),
            &[],
            UnixTime::now(),
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    #[test]
    fn leaves_for_listed_hosts_verify() {
        let ca = Ca::new(&hosts(), 7).unwrap();
        let leaf = ca.leaf("api.github.com").unwrap();
        verify(&ca, &leaf, "api.github.com").unwrap();
        // the leaf is for its own name only
        assert!(verify(&ca, &leaf, "gmail.googleapis.com").is_err());
        assert!(ca.server_config("api.github.com").is_some());
        assert!(ca.server_config("bank.test").is_none());
    }

    #[test]
    fn the_name_constraints_refuse_any_other_host_or_an_address() {
        let ca = Ca::new(&hosts(), 7).unwrap();
        // as a stolen key would: a leaf signed by the CA for a host off the list
        for name in ["bank.test", "github.com", "evil-api.github.com.test"] {
            let leaf = ca.leaf(name).unwrap();
            let e = verify(&ca, &leaf, name).unwrap_err();
            assert!(e.to_lowercase().contains("name"), "{name}: {e}");
        }
        let mut p = CertificateParams::new(vec!["192.0.2.7".to_string()]).unwrap();
        p.not_before = ca.not_before;
        p.not_after = ca.not_after;
        let ip_leaf = p.signed_by(&ca.leaf_key, &ca.issuer).unwrap();
        assert!(verify(&ca, ip_leaf.der(), "192.0.2.7").is_err());
    }

    #[test]
    fn it_lives_at_most_seven_days() {
        for days in [0, 3, 7, 30] {
            let ca = Ca::new(&hosts(), days).unwrap();
            let left = ca.expires.duration_since(SystemTime::now()).unwrap();
            assert!(left <= Duration::from_secs(MAX_DAYS * 86_400), "{days}");
            assert!(left >= Duration::from_secs(86_400 - 60), "{days}");
        }
        assert!(Ca::new(&[], 7).is_err());
    }

    #[test]
    fn two_starts_make_two_unrelated_authorities() {
        let a = Ca::new(&hosts(), 7).unwrap();
        let b = Ca::new(&hosts(), 7).unwrap();
        assert_ne!(a.pem, b.pem);
        let leaf = b.leaf("api.github.com").unwrap();
        assert!(verify(&a, &leaf, "api.github.com").is_err());
    }

    #[test]
    fn what_is_written_holds_no_key() {
        let ca = Ca::new(&hosts(), 7).unwrap();
        let dir = std::env::temp_dir().join(format!("labib-egress-ca-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let system = "-----BEGIN CERTIFICATE-----\nSYSTEMROOT\n-----END CERTIFICATE-----\n";
        ca.write(&dir, system).unwrap();
        let bundle = std::fs::read_to_string(dir.join("bundle.pem")).unwrap();
        let own = std::fs::read_to_string(dir.join("ca.pem")).unwrap();
        assert!(bundle.starts_with(system.trim_end()) && bundle.ends_with(&own));
        for text in [&bundle, &own] {
            assert!(!text.contains("PRIVATE KEY"));
        }
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join("bundle.pem"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o644);
        // written again (an egress that started again): replaced whole
        let ca2 = Ca::new(&hosts(), 7).unwrap();
        ca2.write(&dir, system).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join("ca.pem")).unwrap(),
            ca2.pem
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
