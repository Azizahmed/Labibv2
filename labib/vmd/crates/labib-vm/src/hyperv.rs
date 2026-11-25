// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Windows' hypervisor (docs/PLAN.md, 8.2): Hyper-V through the Host Compute
//! Service (`computecore.dll`), with hvsocket for the link into the machine.
//! The JSON the machine is made from, the service ids and the facts read
//! from HCS are in [`crate::hcs`] (built and tested everywhere); this file
//! makes the calls and is Windows only.
//!
//! * **Pro, Enterprise, Education**: [`HyperV::available`] checks the
//!   edition (Windows Home has no Hyper-V: [`Unavailable::WindowsHome`], the
//!   app then offers the cloud computer, docs/PLAN.md 8.3), that HCS answers,
//!   and that the person may manage virtual machines (an administrator or a
//!   member of "Hyper-V Administrators").
//! * **The machine**: `HcsCreateComputeSystem` with the document of
//!   [`crate::hcs::compute_system_document`], `HcsStartComputeSystem`. It has
//!   no network adapter. `ShouldTerminateOnLastHandleClosed` ends it with
//!   Labib.
//! * **The link**: `AF_HYPERV` sockets to the machine's runtime id and the
//!   service id of the vsock port ([`crate::hcs::service_guid`]); the helper
//!   in the machine is unchanged (`AF_VSOCK`, which Linux maps to hvsocket).
//!
//! **Not run on Windows yet**: it was written against the `windows` crate's
//! signatures and compiled for `x86_64-pc-windows-msvc` from Linux
//! (`cargo check`), never executed. See the owner's checklist in
//! `labib/vmd/README.md`.

use crate::disk::DiskKind;
use crate::hcs::{self, VmDocument};
use crate::hypervisor::{Duplex, Hypervisor, Listener, MachineSpec, Vm};
use crate::tools::Unavailable;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Once};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HLOCAL, LocalFree};
use windows::Win32::Networking::WinSock::{
    AF_HYPERV, SD_BOTH, SEND_RECV_FLAGS, SOCK_STREAM, SOCKADDR, SOCKET, SOL_SOCKET, SO_RCVTIMEO,
    SO_SNDTIMEO, WSADATA, WSAGetLastError, WSAPOLLFD, WSAPoll, WSAStartup, accept, bind,
    closesocket, connect, listen, recv, send, setsockopt, shutdown, socket,
};
use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows::Win32::Security::{GetTokenInformation, TOKEN_QUERY, TOKEN_USER, TokenUser};
use windows::Win32::System::HostComputeSystem::{
    HCS_OPERATION, HCS_SYSTEM, HcsCloseComputeSystem, HcsCloseOperation, HcsCreateComputeSystem,
    HcsCreateOperation, HcsEnumerateComputeSystems, HcsGetComputeSystemProperties,
    HcsGetServiceProperties, HcsGrantVmAccess, HcsOpenComputeSystem, HcsPauseComputeSystem,
    HcsResumeComputeSystem, HcsShutDownComputeSystem, HcsStartComputeSystem,
    HcsTerminateComputeSystem, HcsWaitForOperationResult,
};
use windows::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::core::{HSTRING, PCWSTR, PWSTR};

/// `HV_PROTOCOL_RAW`: the one protocol of `AF_HYPERV`.
const HV_PROTOCOL_RAW: i32 = 1;
/// `HVSOCKET_CONNECT_TIMEOUT`, a socket option of level `HV_PROTOCOL_RAW`.
const HVSOCKET_CONNECT_TIMEOUT: i32 = 1;
/// `GENERIC_ALL`, the access `HcsOpenComputeSystem` is asked for.
const GENERIC_ALL: u32 = 0x1000_0000;
/// How long one HCS operation may take.
const OPERATION: u32 = 120_000;
/// How long a good answer of the availability check is kept, and a bad one.
const KEEP_OK: Duration = Duration::from_secs(60);
const KEEP_BAD: Duration = Duration::from_secs(5);

/// An HCS failure: the HRESULT and what HCS said.
#[derive(Debug)]
struct HcsError {
    hresult: i32,
    message: String,
}

impl HcsError {
    fn from(e: &windows::core::Error, document: &str) -> Self {
        let detail = hcs_detail(document);
        let message = if detail.is_empty() {
            e.message()
        } else {
            format!("{} ({detail})", e.message())
        };
        Self {
            hresult: e.code().0,
            message,
        }
    }

    /// As the error `start` and the calls give, in words the person can
    /// read when the cause is a typed one.
    fn into_io(self, what: &str) -> io::Error {
        match hcs::unavailable_from_hresult(self.hresult) {
            Some(u) => io::Error::other(format!("{what}: {u}")),
            None => io::Error::other(format!(
                "{what}: {} (HRESULT {:#010x})",
                self.message.trim(),
                self.hresult as u32
            )),
        }
    }
}

/// HCS's result document on failure is JSON with `Error` and `ErrorMessage`.
fn hcs_detail(document: &str) -> String {
    serde_json::from_str::<serde_json::Value>(document)
        .ok()
        .and_then(|v| {
            v.get("ErrorMessage")
                .and_then(|m| m.as_str())
                .map(str::to_string)
        })
        .unwrap_or_default()
}

/// A string HCS allocated (read, then freed with `LocalFree`).
///
/// # Safety
/// `text` is null or a NUL-terminated string from HCS that nothing else
/// frees.
unsafe fn take_string(text: PWSTR) -> String {
    if text.is_null() {
        return String::new();
    }
    // SAFETY: by the caller's promise.
    unsafe {
        let s = text.to_string().unwrap_or_default();
        let _ = LocalFree(Some(HLOCAL(text.0.cast())));
        s
    }
}

/// One HCS call that takes an operation: made, waited for, closed. The
/// result document comes back with the answer.
fn operation(
    call: impl FnOnce(HCS_OPERATION) -> windows::core::Result<()>,
) -> Result<String, HcsError> {
    // SAFETY: the operation is created, used for one call and one wait, and
    // closed on every path; the result document is freed once.
    unsafe {
        let op = HcsCreateOperation(None, None);
        let outcome = (|| {
            call(op).map_err(|e| HcsError::from(&e, ""))?;
            let mut document = PWSTR::null();
            let waited = HcsWaitForOperationResult(op, OPERATION, Some(&mut document));
            let text = take_string(document);
            waited.map(|()| text.clone()).map_err(|e| HcsError::from(&e, &text))
        })();
        HcsCloseOperation(op);
        outcome
    }
}

/// An HCS compute system handle, closed on drop.
struct System(HCS_SYSTEM);

// SAFETY: HCS compute system handles are usable from any thread.
unsafe impl Send for System {}
unsafe impl Sync for System {}

impl Drop for System {
    fn drop(&mut self) {
        // SAFETY: closing the handle this value owns, once.
        unsafe { HcsCloseComputeSystem(self.0) };
    }
}

impl System {
    fn properties(&self) -> Result<hcs::Properties, HcsError> {
        let query = HSTRING::from(hcs::properties_query());
        let text = operation(|op| {
            // SAFETY: a live handle, an operation of this call, a query string.
            unsafe { HcsGetComputeSystemProperties(self.0, op, &query) }
        })?;
        hcs::parse_properties(&text).map_err(|message| HcsError {
            hresult: 0,
            message,
        })
    }

    fn act(
        &self,
        call: unsafe fn(HCS_SYSTEM, HCS_OPERATION, PCWSTR) -> windows::core::Result<()>,
    ) -> Result<(), HcsError> {
        operation(|op| {
            // SAFETY: a live handle, an operation of this call, no options.
            unsafe { call(self.0, op, PCWSTR::null()) }
        })
        .map(|_| ())
    }
}

fn pause_call(s: HCS_SYSTEM, op: HCS_OPERATION, o: PCWSTR) -> windows::core::Result<()> {
    // SAFETY: forwarded from `System::act`.
    unsafe { HcsPauseComputeSystem(s, op, o) }
}
fn resume_call(s: HCS_SYSTEM, op: HCS_OPERATION, o: PCWSTR) -> windows::core::Result<()> {
    // SAFETY: forwarded from `System::act`.
    unsafe { HcsResumeComputeSystem(s, op, o) }
}
fn start_call(s: HCS_SYSTEM, op: HCS_OPERATION, o: PCWSTR) -> windows::core::Result<()> {
    // SAFETY: forwarded from `System::act`.
    unsafe { HcsStartComputeSystem(s, op, o) }
}
fn shutdown_call(s: HCS_SYSTEM, op: HCS_OPERATION, o: PCWSTR) -> windows::core::Result<()> {
    // SAFETY: forwarded from `System::act`.
    unsafe { HcsShutDownComputeSystem(s, op, o) }
}
fn terminate_call(s: HCS_SYSTEM, op: HCS_OPERATION, o: PCWSTR) -> windows::core::Result<()> {
    // SAFETY: forwarded from `System::act`.
    unsafe { HcsTerminateComputeSystem(s, op, o) }
}

/// The edition id of this Windows (`Professional`, `Core`, ...).
fn edition_id() -> Option<String> {
    let key = HSTRING::from(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
    let value = HSTRING::from("EditionID");
    let mut buf = [0u16; 128];
    let mut bytes = std::mem::size_of_val(&buf) as u32;
    // SAFETY: `buf` and `bytes` are valid for the call and `bytes` is its
    // size in bytes.
    let status = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            &key,
            &value,
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut bytes),
        )
    };
    if status.0 != 0 {
        return None;
    }
    let units = (bytes as usize / 2).min(buf.len());
    let text = String::from_utf16_lossy(&buf[..units]);
    Some(text.trim_end_matches('\0').to_string())
}

/// The SID of the user running Labib, as text (`S-1-5-21-...`).
fn current_user_sid() -> io::Result<String> {
    // SAFETY: the token handle is closed on every path; the buffer is
    // sized by the first call; the SID string is freed once.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)
            .map_err(|e| io::Error::other(format!("the user's token: {e}")))?;
        let result = (|| {
            let mut needed = 0u32;
            let _ = GetTokenInformation(token, TokenUser, None, 0, &mut needed);
            if needed == 0 {
                return Err(io::Error::other("the user's token has no size"));
            }
            // u64 elements: the TOKEN_USER inside is 8-byte aligned.
            let mut buf = vec![0u64; (needed as usize).div_ceil(8)];
            GetTokenInformation(
                token,
                TokenUser,
                Some(buf.as_mut_ptr().cast()),
                needed,
                &mut needed,
            )
            .map_err(|e| io::Error::other(format!("the user's token: {e}")))?;
            let user = &*(buf.as_ptr().cast::<TOKEN_USER>());
            let mut text = PWSTR::null();
            ConvertSidToStringSidW(user.User.Sid, &mut text)
                .map_err(|e| io::Error::other(format!("the user's SID: {e}")))?;
            Ok(take_string(text))
        })();
        let _ = CloseHandle(token);
        result
    }
}

static WINSOCK: Once = Once::new();

fn init_winsock() {
    WINSOCK.call_once(|| {
        // SAFETY: `data` is valid for the call; version 2.2.
        unsafe {
            let mut data: WSADATA = std::mem::zeroed();
            WSAStartup(0x0202, &mut data);
        }
    });
}

/// Windows Home has none of this; Pro, Enterprise and Education do. Then
/// HCS must answer, and the person must be allowed to use it.
fn check_hyperv() -> Result<(), Unavailable> {
    if let Some(edition) = edition_id() {
        if hcs::is_home_edition(&edition) {
            return Err(Unavailable::WindowsHome);
        }
    }
    let typed = |e: &HcsError| hcs::unavailable_from_hresult(e.hresult);
    // HCS is there and the vmcompute service answers.
    // SAFETY: a null query asks for the basic properties; the answer is
    // freed once.
    match unsafe { HcsGetServiceProperties(PCWSTR::null()) } {
        Ok(text) => {
            // SAFETY: an HCS string, freed here only.
            let _ = unsafe { take_string(text) };
        }
        Err(e) => {
            return Err(hcs::unavailable_from_hresult(e.code().0).unwrap_or(Unavailable::HyperVOff));
        }
    }
    // The person may manage virtual machines: listing them needs it.
    let query = HSTRING::from("{}");
    operation(|op| {
        // SAFETY: an operation of this call and a query string.
        unsafe { HcsEnumerateComputeSystems(&query, op) }
    })
    .map(|_| ())
    .map_err(|e| typed(&e).unwrap_or(Unavailable::HyperVOff))
}

/// Hyper-V through HCS.
pub struct HyperV {
    checked: Mutex<Option<(Instant, Result<(), Unavailable>)>>,
}

impl HyperV {
    pub fn new() -> Self {
        Self {
            checked: Mutex::new(None),
        }
    }
}

impl Default for HyperV {
    fn default() -> Self {
        Self::new()
    }
}

impl Hypervisor for HyperV {
    fn name(&self) -> &'static str {
        "hyper-v"
    }

    fn available(&self) -> Result<(), Unavailable> {
        if !cfg!(any(target_arch = "x86_64", target_arch = "aarch64")) {
            return Err(Unavailable::NotThisPlatform);
        }
        let Ok(mut checked) = self.checked.lock() else {
            return check_hyperv();
        };
        if let Some((at, answer)) = &*checked {
            let keep = if answer.is_ok() { KEEP_OK } else { KEEP_BAD };
            if at.elapsed() < keep {
                return answer.clone();
            }
        }
        let answer = check_hyperv();
        *checked = Some((Instant::now(), answer.clone()));
        answer
    }

    fn disk_kind(&self) -> DiskKind {
        DiskKind::Vhdx
    }

    fn start(&self, spec: &MachineSpec) -> io::Result<Arc<dyn Vm>> {
        self.available()
            .map_err(|u| io::Error::other(u.to_string()))?;
        init_winsock();
        let disk = std::path::absolute(&spec.disk)?;
        let seed = std::path::absolute(&spec.seed)?;
        let id = compute_system_id(&disk);
        // A machine of the same name left by a crash (it normally ends with
        // Labib): ended first.
        end_stale(&id);
        let sid = current_user_sid()?;
        // The machine runs as its own virtual account: it must be allowed
        // to open its disk and the seed.
        for path in [&disk, &seed] {
            grant_access(&id, path)?;
        }
        let document = hcs::compute_system_document(&VmDocument {
            id: &id,
            disk: &disk,
            seed: &seed,
            cpus: spec.cpus,
            memory_mib: spec.memory_mib,
            user_sid: &sid,
        })
        .map_err(io::Error::other)?;
        let json = HSTRING::from(document.to_string());
        let name = HSTRING::from(id.as_str());
        let mut created = None;
        operation(|op| {
            // SAFETY: strings and an operation of this call; the handle is
            // taken into `System` below.
            let system = unsafe { HcsCreateComputeSystem(&name, &json, op, None)? };
            created = Some(System(system));
            Ok(())
        })
        .map_err(|e| e.into_io("Hyper-V could not create the machine"))?;
        let system = created.ok_or_else(|| io::Error::other("HCS gave no machine"))?;
        system
            .act(start_call)
            .map_err(|e| e.into_io("Hyper-V could not start the machine"))?;
        let runtime_id = system
            .properties()
            .map_err(|e| e.into_io("Hyper-V did not describe the machine"))?
            .runtime_id
            .ok_or_else(|| {
                let _ = system.act(terminate_call);
                io::Error::other("Hyper-V did not give the machine's runtime id")
            })?;
        Ok(Arc::new(HyperVm {
            system,
            runtime_id,
            ended: AtomicBool::new(false),
        }))
    }
}

/// The compute system's name: stable for one machine folder.
fn compute_system_id(disk: &Path) -> String {
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(disk.as_os_str().to_string_lossy().to_lowercase().as_bytes());
    let short: String = hash.iter().take(6).map(|b| format!("{b:02x}")).collect();
    format!("labib-computer-{short}")
}

fn end_stale(id: &str) {
    // SAFETY: a name string; the handle, when there is one, is owned by the
    // `System` that closes it.
    let opened = unsafe { HcsOpenComputeSystem(&HSTRING::from(id), GENERIC_ALL) };
    if let Ok(handle) = opened {
        let stale = System(handle);
        let _ = stale.act(terminate_call);
    }
}

fn grant_access(id: &str, path: &Path) -> io::Result<()> {
    // SAFETY: two strings.
    unsafe {
        HcsGrantVmAccess(
            &HSTRING::from(id),
            &HSTRING::from(path.as_os_str().to_string_lossy().as_ref()),
        )
    }
    .map_err(|e| {
        HcsError::from(&e, "").into_io(&format!("Hyper-V could not be given {}", path.display()))
    })
}

/// A running machine.
pub struct HyperVm {
    system: System,
    /// The virtual machine's runtime id: the `VmId` of its hvsocket
    /// addresses.
    runtime_id: String,
    ended: AtomicBool,
}

impl HyperVm {
    fn state(&self) -> Option<String> {
        if self.ended.load(Ordering::SeqCst) {
            return None;
        }
        match self.system.properties() {
            Ok(p) if p.state != "Stopped" => Some(p.state),
            _ => {
                self.ended.store(true, Ordering::SeqCst);
                None
            }
        }
    }

    fn act(
        &self,
        call: unsafe fn(HCS_SYSTEM, HCS_OPERATION, PCWSTR) -> windows::core::Result<()>,
        what: &str,
    ) -> io::Result<()> {
        self.system
            .act(call)
            .map_err(|e| e.into_io(&format!("Hyper-V could not {what}")))
    }
}

impl Vm for HyperVm {
    fn alive(&self) -> bool {
        self.state().is_some()
    }

    fn wait_exit(&self, timeout: Duration) -> bool {
        let until = Instant::now() + timeout;
        loop {
            if !self.alive() {
                return true;
            }
            if Instant::now() >= until {
                return false;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    fn pause(&self) -> io::Result<()> {
        self.act(pause_call, "pause the machine")
    }

    fn resume(&self) -> io::Result<()> {
        self.act(resume_call, "resume the machine")
    }

    fn paused(&self) -> io::Result<bool> {
        let p = self
            .system
            .properties()
            .map_err(|e| e.into_io("Hyper-V did not describe the machine"))?;
        Ok(p.state == "Paused")
    }

    /// A graceful shutdown (the guest's Hyper-V integration services take
    /// it; the helper's own power-off over the link is tried first).
    fn power_button(&self) -> io::Result<()> {
        self.act(shutdown_call, "shut the machine down")
    }

    fn kill(&self, grace: Duration) {
        // The machine is ended at once; `grace` is for it to be gone.
        let _ = self.system.act(terminate_call);
        self.wait_exit(grace.max(Duration::from_secs(5)));
    }

    fn link_ready(&self) -> bool {
        self.state().is_some_and(|s| s == "Running")
    }

    fn connect(&self, port: u32, timeout: Duration) -> io::Result<Box<dyn Duplex>> {
        let vm = parse_guid(&self.runtime_id)?;
        let service = parse_guid(&hcs::service_guid(port))?;
        Ok(Box::new(HvSocket::connect(vm, service, timeout)?))
    }

    fn listen(&self, port: u32) -> io::Result<Box<dyn Listener>> {
        let vm = parse_guid(&self.runtime_id)?;
        let service = parse_guid(&hcs::service_guid(port))?;
        Ok(Box::new(HvListener::bind(vm, service)?))
    }
}

impl Drop for HyperVm {
    fn drop(&mut self) {
        // `ShouldTerminateOnLastHandleClosed` ends the machine when the
        // handle closes just after this.
        if !self.ended.load(Ordering::SeqCst) {
            let _ = self.system.act(terminate_call);
        }
    }
}

// ---------------------------------------------------------------------
// hvsocket

/// A GUID as the bytes of `SOCKADDR_HV` (little-endian first fields).
type Guid = [u8; 16];

fn parse_guid(text: &str) -> io::Result<Guid> {
    if !hcs::is_guid(text) {
        return Err(io::Error::other(format!("not a GUID: {text}")));
    }
    Ok(crate::vhdx::guid_bytes(text))
}

/// `SOCKADDR_HV` (hvsocket.h): the family, a reserved word, the virtual
/// machine's id and the service id.
#[repr(C)]
struct SockaddrHv {
    family: u16,
    reserved: u16,
    vm_id: Guid,
    service_id: Guid,
}

impl SockaddrHv {
    fn new(vm_id: Guid, service_id: Guid) -> Self {
        Self {
            family: AF_HYPERV,
            reserved: 0,
            vm_id,
            service_id,
        }
    }

    fn as_ptr(&self) -> (*const SOCKADDR, i32) {
        (
            (self as *const Self).cast(),
            std::mem::size_of::<Self>() as i32,
        )
    }
}

fn wsa_error() -> io::Error {
    // SAFETY: reads the calling thread's last Winsock error.
    io::Error::from_raw_os_error(unsafe { WSAGetLastError() }.0)
}

/// A socket closed on drop.
struct Raw(SOCKET);

impl Drop for Raw {
    fn drop(&mut self) {
        // SAFETY: closing the socket this value owns, once.
        unsafe { closesocket(self.0) };
    }
}

// SAFETY: a SOCKET is an integer handle; Winsock allows concurrent use.
unsafe impl Send for Raw {}
unsafe impl Sync for Raw {}

fn new_socket() -> io::Result<Raw> {
    // SAFETY: a plain socket call.
    unsafe { socket(i32::from(AF_HYPERV), SOCK_STREAM, HV_PROTOCOL_RAW) }
        .map(Raw)
        .map_err(|e| io::Error::other(format!("no hvsocket: {e}")))
}

/// A connected hvsocket. Clones share the socket.
struct HvSocket(Arc<Raw>);

impl HvSocket {
    fn connect(vm: Guid, service: Guid, timeout: Duration) -> io::Result<Self> {
        let sock = new_socket()?;
        // The connect itself has no timeout argument: the socket option
        // bounds it (milliseconds).
        let ms = (timeout.as_millis().min(u128::from(u32::MAX)) as u32).to_ne_bytes();
        // SAFETY: a live socket and a 4-byte option value.
        unsafe { setsockopt(sock.0, HV_PROTOCOL_RAW, HVSOCKET_CONNECT_TIMEOUT, Some(&ms)) };
        let addr = SockaddrHv::new(vm, service);
        let (ptr, len) = addr.as_ptr();
        // SAFETY: `addr` lives across the call and `len` is its size.
        if unsafe { connect(sock.0, ptr, len) } != 0 {
            return Err(wsa_error());
        }
        Ok(Self(Arc::new(sock)))
    }

    fn set_timeout(&self, option: i32, timeout: Option<Duration>) -> io::Result<()> {
        let ms = timeout
            .map(|d| d.as_millis().clamp(1, u128::from(u32::MAX)) as u32)
            .unwrap_or(0);
        // SAFETY: a live socket and a 4-byte option value.
        let rc = unsafe { setsockopt((self.0).0, SOL_SOCKET, option, Some(&ms.to_ne_bytes())) };
        if rc != 0 { Err(wsa_error()) } else { Ok(()) }
    }
}

impl Read for HvSocket {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        // SAFETY: a live socket and a buffer valid for its length.
        let n = unsafe { recv((self.0).0, buf, SEND_RECV_FLAGS(0)) };
        if n < 0 { Err(wsa_error()) } else { Ok(n as usize) }
    }
}

impl Write for HvSocket {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        // SAFETY: a live socket and a buffer valid for its length.
        let n = unsafe { send((self.0).0, buf, SEND_RECV_FLAGS(0)) };
        if n < 0 { Err(wsa_error()) } else { Ok(n as usize) }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Duplex for HvSocket {
    fn try_clone_duplex(&self) -> io::Result<Box<dyn Duplex>> {
        Ok(Box::new(Self(self.0.clone())))
    }

    fn shutdown(&self) -> io::Result<()> {
        // SAFETY: a live socket.
        if unsafe { shutdown((self.0).0, SD_BOTH) } != 0 {
            Err(wsa_error())
        } else {
            Ok(())
        }
    }

    fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        self.set_timeout(SO_RCVTIMEO, timeout)
    }

    fn set_write_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        self.set_timeout(SO_SNDTIMEO, timeout)
    }
}

/// A listening hvsocket for one service of one machine, polled without
/// blocking.
struct HvListener(Raw);

impl HvListener {
    fn bind(vm: Guid, service: Guid) -> io::Result<Self> {
        init_winsock();
        let sock = new_socket()?;
        let addr = SockaddrHv::new(vm, service);
        let (ptr, len) = addr.as_ptr();
        // SAFETY: `addr` lives across the call and `len` is its size.
        if unsafe { bind(sock.0, ptr, len) } != 0 {
            return Err(wsa_error());
        }
        // SAFETY: a bound socket.
        if unsafe { listen(sock.0, 16) } != 0 {
            return Err(wsa_error());
        }
        Ok(Self(sock))
    }
}

impl Listener for HvListener {
    fn try_accept(&self) -> io::Result<Option<Box<dyn Duplex>>> {
        let mut poll = WSAPOLLFD {
            fd: (self.0).0,
            events: windows::Win32::Networking::WinSock::POLLRDNORM,
            revents: Default::default(),
        };
        // SAFETY: one valid entry; a zero timeout does not block.
        let ready = unsafe { WSAPoll(&mut poll, 1, 0) };
        if ready < 0 {
            return Err(wsa_error());
        }
        if ready == 0 {
            return Ok(None);
        }
        // SAFETY: a listening socket with a connection waiting.
        let conn = unsafe { accept((self.0).0, None, None) }
            .map_err(|e| io::Error::other(format!("accept: {e}")))?;
        Ok(Some(Box::new(HvSocket(Arc::new(Raw(conn))))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sockaddr_is_what_hvsocket_h_says() {
        // USHORT, USHORT, GUID, GUID: 4 + 16 + 16.
        assert_eq!(std::mem::size_of::<SockaddrHv>(), 36);
        let a = SockaddrHv::new([1; 16], [2; 16]);
        assert_eq!(a.family, 34);
    }

    #[test]
    fn the_compute_system_name_is_stable_per_folder() {
        let a = compute_system_id(Path::new(r"C:\Users\a\Labib\computer\disk.vhdx"));
        assert_eq!(a, compute_system_id(Path::new(r"c:\users\a\labib\computer\disk.vhdx")));
        assert_ne!(a, compute_system_id(Path::new(r"C:\Users\b\Labib\computer\disk.vhdx")));
        assert!(a.starts_with("labib-computer-") && a.len() == "labib-computer-".len() + 12);
    }
}
