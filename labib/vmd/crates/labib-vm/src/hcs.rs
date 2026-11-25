// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Hyper-V through the Host Compute Service (docs/PLAN.md, 8.2): the JSON
//! the machine is created from, the hvsocket service ids of its vsock ports,
//! and the small facts read from HCS's answers. Pure text and numbers, so
//! it is built and tested on every platform; `hyperv.rs` (Windows only)
//! makes the calls.
//!
//! **Not checked against a real HCS** (written from Microsoft's schema and
//! hcsshim's use of it on a computer without Windows); the unit tests pin
//! what this file produces so a change cannot be silent, and the owner's
//! checklist in `labib/vmd/README.md` is the real test.
//!
//! The machine is a generation 2 virtual machine (UEFI) with:
//!
//! * a SCSI controller holding the machine's VHDX ([`crate::vhdx`]) and the
//!   cloud-init seed as an ISO (read-only);
//! * **no network adapter** (the schema's `NetworkAdapters` is never
//!   written);
//! * no keyboard, video, serial port, shared folder or clipboard: the
//!   screen and the keys go through the helper in the machine;
//! * the processors and memory the settings give;
//! * hvsocket services for the helper's ports, nothing else: the guest's
//!   helper uses `AF_VSOCK`, which Linux maps to hvsocket on Hyper-V.
//!
//! # Ports and service ids
//!
//! Linux's `hv_sock` presents Hyper-V sockets as `AF_VSOCK`. A vsock port
//! `p` is the hvsocket **service id** `<p as 8 hex digits>-facb-11e6-bd58-64006a7986d3`
//! (Microsoft's template `00000000-facb-11e6-bd58-64006a7986d3`), and the
//! guest's `VMADDR_CID_HOST` (2) is the parent partition. So the helper in
//! the machine needs no change: `connect(CID 2, 5200)` reaches the host
//! listener of service `00001450-facb-...`, and `bind(CID_ANY, 5100)` is the
//! service `000013ec-facb-...` the host connects to
//! (`labib-vm-guest/src/vsock.rs` uses exactly those calls).

use crate::tools::Unavailable;
use labib_vm_guest::proto::{DOOR_PORT, HELPER_PORT};
use serde_json::{Value, json};
use std::path::Path;

/// The tail of every vsock port's service id (Microsoft's template).
pub const SERVICE_GUID_TAIL: &str = "facb-11e6-bd58-64006a7986d3";

/// The hvsocket service id of vsock `port`, as the text HCS takes and
/// `AF_HYPERV` is given (lower-case).
pub fn service_guid(port: u32) -> String {
    format!("{port:08x}-{SERVICE_GUID_TAIL}")
}

/// The port a service id stands for, when it is one of the template's.
pub fn port_of_service(guid: &str) -> Option<u32> {
    let (head, tail) = guid.split_once('-')?;
    if !tail.eq_ignore_ascii_case(SERVICE_GUID_TAIL) || head.len() != 8 {
        return None;
    }
    u32::from_str_radix(head, 16).ok()
}

/// The ports the machine's helper uses, in both directions: the helper
/// listens on [`HELPER_PORT`] (the host connects), the host's door listens
/// on [`DOOR_PORT`] (the machine connects).
pub fn service_ports() -> [u32; 2] {
    [HELPER_PORT, DOOR_PORT]
}

/// The SCSI controller's name in the document (HCS names controllers by
/// GUID).
pub const SCSI_CONTROLLER: &str = "0e1f9d4a-6a52-4c34-9f0a-6a7c3d5b8e21";

/// SDDL for an hvsocket service: full access for SYSTEM, the
/// Administrators group and one user (the person running Labib), nobody
/// else. HCS's usual default is Everyone (`WD`); on a computer with
/// several accounts that would let any of them talk to the machine.
pub fn service_sddl(user_sid: &str) -> Result<String, String> {
    let ok = user_sid.starts_with("S-1-")
        && user_sid.len() < 200
        && user_sid.chars().all(|c| c.is_ascii_digit() || c == '-' || c == 'S');
    if !ok {
        return Err(format!("not a security identifier: {user_sid}"));
    }
    Ok(format!("D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;{user_sid})"))
}

/// Everything the document needs.
#[derive(Clone, Debug)]
pub struct VmDocument<'a> {
    /// The name of the compute system (`labib-computer-...`).
    pub id: &'a str,
    /// The machine's VHDX, an absolute path.
    pub disk: &'a Path,
    /// The cloud-init seed ISO, an absolute path.
    pub seed: &'a Path,
    pub cpus: u8,
    pub memory_mib: u32,
    /// The SID of the user who may use the machine's sockets.
    pub user_sid: &'a str,
}

/// The document for `HcsCreateComputeSystem`.
pub fn compute_system_document(spec: &VmDocument<'_>) -> Result<Value, String> {
    for p in [spec.disk, spec.seed] {
        if !p.is_absolute() {
            return Err(format!("{} is not an absolute path", p.display()));
        }
    }
    if spec.id.is_empty() || !spec.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("a compute system id is letters, digits and dashes".into());
    }
    let sddl = service_sddl(spec.user_sid)?;
    let services: serde_json::Map<String, Value> = service_ports()
        .iter()
        .map(|&port| {
            (
                service_guid(port),
                json!({
                    "BindSecurityDescriptor": sddl,
                    "ConnectSecurityDescriptor": sddl,
                    "AllowWildcardBinds": false,
                }),
            )
        })
        .collect();
    Ok(json!({
        "Owner": "labib",
        "SchemaVersion": { "Major": 2, "Minor": 1 },
        "ShouldTerminateOnLastHandleClosed": true,
        "VirtualMachine": {
            "StopOnReset": true,
            "Chipset": {
                "Uefi": { "EnableDebugger": false }
            },
            "ComputeTopology": {
                "Memory": {
                    "SizeInMB": spec.memory_mib,
                    "Backing": "Virtual",
                    "AllowOvercommit": true
                },
                "Processor": { "Count": spec.cpus }
            },
            "Devices": {
                "Scsi": {
                    SCSI_CONTROLLER: {
                        "Attachments": {
                            "0": {
                                "Type": "VirtualDisk",
                                "Path": spec.disk.to_string_lossy(),
                                "ReadOnly": false
                            },
                            "1": {
                                "Type": "Iso",
                                "Path": spec.seed.to_string_lossy(),
                                "ReadOnly": true
                            }
                        }
                    }
                },
                "HvSocket": {
                    "HvSocketConfig": {
                        "DefaultBindSecurityDescriptor": "D:P(A;;FA;;;SY)",
                        "DefaultConnectSecurityDescriptor": "D:P(A;;FA;;;SY)",
                        "ServiceTable": services
                    }
                }
            }
        }
    }))
}

/// What `HcsGetComputeSystemProperties` said that the host needs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Properties {
    /// `Created`, `Running`, `Paused`, `Stopped`, ... (HCS's own words).
    pub state: String,
    /// The virtual machine's runtime id: the `VmId` of its hvsocket
    /// addresses.
    pub runtime_id: Option<String>,
}

/// Reads the properties document.
pub fn parse_properties(json: &str) -> Result<Properties, String> {
    let v: Value = serde_json::from_str(json).map_err(|e| format!("HCS properties: {e}"))?;
    let state = v
        .get("State")
        .and_then(Value::as_str)
        .ok_or("HCS properties have no State")?
        .to_string();
    let runtime_id = v
        .get("RuntimeId")
        .and_then(Value::as_str)
        .filter(|s| is_guid(s))
        .map(str::to_ascii_lowercase);
    Ok(Properties { state, runtime_id })
}

/// Whether `text` is a GUID in its 8-4-4-4-12 form (braces refused).
pub fn is_guid(text: &str) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    parts.len() == 5
        && [8, 4, 4, 4, 12]
            .iter()
            .zip(&parts)
            .all(|(n, p)| p.len() == *n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// The properties query for [`parse_properties`]: the basic ones, which
/// carry the state and the runtime id.
pub fn properties_query() -> &'static str {
    r#"{"PropertyTypes":[]}"#
}

/// Whether a Windows edition id (`EditionID` in the registry) is Windows
/// Home, which has no Hyper-V: `Core`, `CoreN`, `CoreSingleLanguage`,
/// `CoreCountrySpecific`.
pub fn is_home_edition(edition_id: &str) -> bool {
    edition_id.starts_with("Core")
}

pub const E_ACCESSDENIED: i32 = 0x8007_0005_u32 as i32;
/// `HCS_E_HYPERV_NOT_INSTALLED`.
pub const HCS_E_HYPERV_NOT_INSTALLED: i32 = 0x8037_0102_u32 as i32;
/// `HCS_E_SERVICE_NOT_AVAILABLE`.
pub const HCS_E_SERVICE_NOT_AVAILABLE: i32 = 0x8037_0113_u32 as i32;

/// What an HRESULT from HCS means for "can this computer run the machine":
/// not allowed, or Hyper-V not there. Anything else is an ordinary failure
/// (`None`).
pub fn unavailable_from_hresult(hresult: i32) -> Option<Unavailable> {
    match hresult {
        E_ACCESSDENIED => Some(Unavailable::HyperVDenied),
        HCS_E_HYPERV_NOT_INSTALLED | HCS_E_SERVICE_NOT_AVAILABLE => Some(Unavailable::HyperVOff),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const SID: &str = "S-1-5-21-1004336348-1177238915-682003330-1001";

    #[cfg(windows)]
    fn abs(rest: &str) -> PathBuf {
        PathBuf::from(format!("C:\\Users\\a\\{rest}"))
    }
    #[cfg(not(windows))]
    fn abs(rest: &str) -> PathBuf {
        PathBuf::from(format!("/users/a/{rest}"))
    }

    fn doc() -> Value {
        let disk = abs("disk.vhdx");
        let seed = abs("seed.iso");
        compute_system_document(&VmDocument {
            id: "labib-computer-1a2b",
            disk: &disk,
            seed: &seed,
            cpus: 2,
            memory_mib: 4096,
            user_sid: SID,
        })
        .unwrap()
    }

    #[test]
    fn ports_are_service_ids_in_microsofts_template() {
        assert_eq!(service_guid(5100), "000013ec-facb-11e6-bd58-64006a7986d3");
        assert_eq!(service_guid(5200), "00001450-facb-11e6-bd58-64006a7986d3");
        assert_eq!(service_guid(0), "00000000-facb-11e6-bd58-64006a7986d3");
        assert_eq!(service_guid(u32::MAX), "ffffffff-facb-11e6-bd58-64006a7986d3");
        for port in [0, 1, 5100, 5200, 65535, u32::MAX] {
            assert_eq!(port_of_service(&service_guid(port)), Some(port));
        }
        assert_eq!(port_of_service("000013EC-FACB-11E6-BD58-64006A7986D3"), Some(5100));
        assert_eq!(port_of_service("000013ec-0000-11e6-bd58-64006a7986d3"), None);
        assert_eq!(port_of_service("13ec-facb-11e6-bd58-64006a7986d3"), None);
        assert_eq!(port_of_service("nonsense"), None);
        // The helper's two ports.
        assert_eq!(service_ports(), [HELPER_PORT, DOOR_PORT]);
        assert_eq!((HELPER_PORT, DOOR_PORT), (5100, 5200));
    }

    #[test]
    fn the_document_is_a_generation_2_machine_with_two_disks() {
        let d = doc();
        assert_eq!(d["Owner"], "labib");
        assert_eq!(d["SchemaVersion"], json!({"Major": 2, "Minor": 1}));
        assert_eq!(d["ShouldTerminateOnLastHandleClosed"], true);
        let vm = &d["VirtualMachine"];
        assert_eq!(vm["Chipset"]["Uefi"]["EnableDebugger"], false);
        assert!(
            vm["Chipset"]["Uefi"].get("SecureBootTemplateId").is_none(),
            "Secure Boot stays off (Debian's boot loader is not in the Windows template)"
        );
        assert_eq!(vm["ComputeTopology"]["Memory"]["SizeInMB"], 4096);
        assert_eq!(vm["ComputeTopology"]["Processor"]["Count"], 2);
        let scsi = &vm["Devices"]["Scsi"][SCSI_CONTROLLER]["Attachments"];
        assert_eq!(scsi["0"]["Type"], "VirtualDisk");
        assert_eq!(scsi["0"]["ReadOnly"], false);
        assert_eq!(scsi["0"]["Path"], abs("disk.vhdx").to_string_lossy().to_string());
        assert_eq!(scsi["1"]["Type"], "Iso");
        assert_eq!(scsi["1"]["ReadOnly"], true);
        assert_eq!(scsi["1"]["Path"], abs("seed.iso").to_string_lossy().to_string());
        assert!(is_guid(SCSI_CONTROLLER));
    }

    #[test]
    fn the_machine_has_no_network_and_no_other_device() {
        let text = doc().to_string().to_lowercase();
        for word in ["network", "nic", "ethernet", "plan9", "mappeddirectories", "keyboard", "video", "clipboard", "gpu"] {
            assert!(!text.contains(word), "{word} in {text}");
        }
        let devices = doc()["VirtualMachine"]["Devices"].clone();
        let mut names: Vec<&String> = devices.as_object().unwrap().keys().collect();
        names.sort();
        assert_eq!(names, ["HvSocket", "Scsi"]);
    }

    #[test]
    fn hvsocket_serves_the_two_ports_to_one_user_only() {
        let d = doc();
        let cfg = &d["VirtualMachine"]["Devices"]["HvSocket"]["HvSocketConfig"];
        let table = cfg["ServiceTable"].as_object().unwrap();
        let mut ids: Vec<&String> = table.keys().collect();
        ids.sort();
        assert_eq!(
            ids,
            [
                "000013ec-facb-11e6-bd58-64006a7986d3",
                "00001450-facb-11e6-bd58-64006a7986d3"
            ]
        );
        let want = format!("D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;{SID})");
        for (id, service) in table {
            assert_eq!(service["BindSecurityDescriptor"], want, "{id}");
            assert_eq!(service["ConnectSecurityDescriptor"], want, "{id}");
            assert_eq!(service["AllowWildcardBinds"], false, "{id}");
        }
        // An unlisted service is for SYSTEM alone; never Everyone.
        for key in ["DefaultBindSecurityDescriptor", "DefaultConnectSecurityDescriptor"] {
            assert_eq!(cfg[key], "D:P(A;;FA;;;SY)");
        }
        assert!(!d.to_string().contains(";WD)"), "no Everyone anywhere");
    }

    #[test]
    fn a_document_is_refused_when_it_would_be_unsafe() {
        let disk = abs("d.vhdx");
        let seed = abs("s.iso");
        let base = VmDocument {
            id: "labib-computer",
            disk: &disk,
            seed: &seed,
            cpus: 1,
            memory_mib: 1024,
            user_sid: SID,
        };
        assert!(compute_system_document(&base).is_ok());
        let rel = Path::new("disk.vhdx");
        let with = |f: &dyn Fn(&mut VmDocument<'_>)| {
            let mut d = base.clone();
            f(&mut d);
            compute_system_document(&d).is_err()
        };
        assert!(with(&|d| d.disk = rel));
        assert!(with(&|d| d.seed = rel));
        assert!(with(&|d| d.id = ""));
        assert!(with(&|d| d.id = "a b"));
        assert!(with(&|d| d.id = "a\"b"));
        assert!(with(&|d| d.user_sid = ""));
        assert!(with(&|d| d.user_sid = "S-1-5-18)(A;;FA;;;WD"));
        assert!(with(&|d| d.user_sid = "WD"));
        assert!(service_sddl(SID).unwrap().contains(SID));
    }

    #[test]
    fn paths_with_quotes_and_backslashes_stay_one_json_string() {
        let disk = PathBuf::from(if cfg!(windows) { "C:\\a \"b\"\\d.vhdx" } else { "/a \"b\"/d.vhdx" });
        let seed = abs("s.iso");
        let d = compute_system_document(&VmDocument {
            id: "x",
            disk: &disk,
            seed: &seed,
            cpus: 1,
            memory_mib: 1024,
            user_sid: SID,
        })
        .unwrap();
        let text = serde_json::to_string(&d).unwrap();
        let back: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(back, d);
        assert_eq!(
            back["VirtualMachine"]["Devices"]["Scsi"][SCSI_CONTROLLER]["Attachments"]["0"]["Path"],
            disk.to_string_lossy().to_string()
        );
    }

    #[test]
    fn properties_give_the_state_and_the_runtime_id() {
        let p = parse_properties(
            r#"{"Id":"labib-computer-1a2b","SystemType":"VirtualMachine","State":"Running","RuntimeId":"6D4C1B55-0A8E-4E16-96A7-0B23C1D6C0AB"}"#,
        )
        .unwrap();
        assert_eq!(p.state, "Running");
        assert_eq!(p.runtime_id.as_deref(), Some("6d4c1b55-0a8e-4e16-96a7-0b23c1d6c0ab"));
        let none = parse_properties(r#"{"State":"Paused"}"#).unwrap();
        assert_eq!((none.state.as_str(), none.runtime_id), ("Paused", None));
        // A braced or broken id is no id.
        let bad = parse_properties(r#"{"State":"Running","RuntimeId":"{6d4c1b55-0a8e-4e16-96a7-0b23c1d6c0ab}"}"#).unwrap();
        assert_eq!(bad.runtime_id, None);
        assert!(parse_properties("{}").is_err());
        assert!(parse_properties("not json").is_err());
        assert_eq!(serde_json::from_str::<Value>(properties_query()).unwrap(), json!({"PropertyTypes": []}));
    }

    #[test]
    fn windows_home_is_told_by_its_edition_id() {
        for home in ["Core", "CoreN", "CoreSingleLanguage", "CoreCountrySpecific"] {
            assert!(is_home_edition(home), "{home}");
        }
        for other in ["Professional", "ProfessionalN", "Enterprise", "Education", "ProfessionalWorkstation", "ServerStandard", ""] {
            assert!(!is_home_edition(other), "{other}");
        }
    }

    #[test]
    fn hresults_that_mean_not_here_are_typed() {
        assert_eq!(unavailable_from_hresult(0x8007_0005_u32 as i32), Some(Unavailable::HyperVDenied));
        assert_eq!(unavailable_from_hresult(0x8037_0102_u32 as i32), Some(Unavailable::HyperVOff));
        assert_eq!(unavailable_from_hresult(0x8037_0113_u32 as i32), Some(Unavailable::HyperVOff));
        assert_eq!(unavailable_from_hresult(0x8037_0105_u32 as i32), None);
        assert_eq!(unavailable_from_hresult(0), None);
    }
}
