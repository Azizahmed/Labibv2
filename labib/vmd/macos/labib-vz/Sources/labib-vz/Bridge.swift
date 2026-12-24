// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// The vsock link, as Unix sockets (the same conventions as Cloud Hypervisor on
// Linux, so labib-vmd uses one piece of code for both; see
// crates/labib-vm/src/vsock_unix.rs):
//
//  * host -> machine: labib-vmd connects to <run>/vsock.sock and sends
//    "CONNECT <port>\n"; this file asks the machine's VZVirtioSocketDevice for
//    a connection to that port, answers "OK <n>\n" and then copies bytes both
//    ways. A refused connection is "ERR <why>\n" and a closed socket.
//  * machine -> host: for each host port given with --host-port, a socket
//    listener on the device; when the machine connects, this file connects to
//    <run>/vsock.sock_<port> (where labib-vmd listens) and copies bytes both
//    ways. Nothing else the machine tries to reach is accepted.

import Darwin
import Foundation
import LabibVZCore
import Virtualization

// MARK: Unix sockets (Darwin)

func unixAddress(_ path: String) -> (sockaddr_un, socklen_t)? {
    var addr = sockaddr_un()
    addr.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    let capacity = MemoryLayout.size(ofValue: addr.sun_path)
    guard !bytes.isEmpty, bytes.count < capacity else { return nil }
    withUnsafeMutableBytes(of: &addr.sun_path) { raw in
        raw.copyBytes(from: bytes)
        raw[bytes.count] = 0
    }
    let length = socklen_t(MemoryLayout<sockaddr_un>.size)
    addr.sun_len = UInt8(length)
    return (addr, length)
}

/// A listening Unix socket at `path` (an old file there is removed), or -1.
func unixListen(_ path: String) -> Int32 {
    guard var (addr, length) = unixAddress(path) else { return -1 }
    unlink(path)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    if fd < 0 { return -1 }
    let bound = withUnsafePointer(to: &addr) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, length) }
    }
    // Only the person's own account may use it.
    chmod(path, 0o600)
    if bound != 0 || listen(fd, 16) != 0 {
        close(fd)
        return -1
    }
    return fd
}

/// A connection to the Unix socket at `path`, or -1.
func unixConnect(_ path: String) -> Int32 {
    guard var (addr, length) = unixAddress(path) else { return -1 }
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    if fd < 0 { return -1 }
    let connected = withUnsafePointer(to: &addr) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, length) }
    }
    if connected != 0 {
        close(fd)
        return -1
    }
    return fd
}

/// Writes all of `bytes` to `fd` (a blocking socket); false when it fails.
func writeAll(_ fd: Int32, _ bytes: [UInt8]) -> Bool {
    var sent = 0
    while sent < bytes.count {
        let n = bytes[sent...].withUnsafeBytes { write(fd, $0.baseAddress, $0.count) }
        if n < 0 {
            if errno == EINTR { continue }
            return false
        }
        if n == 0 { return false }
        sent += n
    }
    return true
}

/// Reads one line of at most `limit` bytes (without the new line), or nil.
func readLineBounded(_ fd: Int32, limit: Int) -> String? {
    var line = [UInt8]()
    var byte: UInt8 = 0
    while line.count <= limit {
        let n = read(fd, &byte, 1)
        if n < 0 {
            if errno == EINTR { continue }
            return nil
        }
        if n == 0 { return nil }
        if byte == 0x0A { return String(decoding: line, as: UTF8.self) }
        line.append(byte)
    }
    return nil
}

// MARK: Copying between two sockets

/// Copies bytes both ways between two connected sockets until both
/// directions have ended, then calls `done`. A side that ends its writing
/// (end of stream) is passed on with shutdown(SHUT_WR). Runs on the thread
/// that calls it.
func pump(_ a: Int32, _ b: Int32) {
    var aOpen = true  // a can still be read
    var bOpen = true
    var buffer = [UInt8](repeating: 0, count: 64 * 1024)
    while aOpen || bOpen {
        var fds = [
            pollfd(fd: aOpen ? a : -1, events: Int16(POLLIN), revents: 0),
            pollfd(fd: bOpen ? b : -1, events: Int16(POLLIN), revents: 0),
        ]
        let ready = poll(&fds, 2, -1)
        if ready < 0 {
            if errno == EINTR { continue }
            return
        }
        for (index, (from, to)) in [(a, b), (b, a)].enumerated() {
            let revents = fds[index].revents
            if revents == 0 { continue }
            if revents & Int16(POLLIN) == 0 && revents & Int16(POLLHUP | POLLERR) == 0 { continue }
            let n = buffer.withUnsafeMutableBytes { read(from, $0.baseAddress, $0.count) }
            if n < 0 {
                if errno == EINTR || errno == EAGAIN { continue }
                return
            }
            if n == 0 {
                if index == 0 { aOpen = false } else { bOpen = false }
                shutdown(to, SHUT_WR)
                continue
            }
            if !writeAll(to, Array(buffer[0..<n])) { return }
        }
    }
}

/// Runs `pump` on a thread of its own, then `finish`.
func pumpInBackground(_ a: Int32, _ b: Int32, finish: @escaping () -> Void) {
    let thread = Thread {
        pump(a, b)
        finish()
    }
    thread.stackSize = 512 * 1024
    thread.start()
}

// MARK: The bridge

@available(macOS 13.0, *)
final class VsockBridge: NSObject, VZVirtioSocketListenerDelegate {
    private let device: VZVirtioSocketDevice
    private let options: RunOptions
    private var control: Int32 = -1
    /// The machine's connections to host ports, kept until they end.
    private let lock = NSLock()
    private var listeners: [VZVirtioSocketListener] = []

    init(device: VZVirtioSocketDevice, options: RunOptions) {
        self.device = device
        self.options = options
    }

    /// Listens for the machine's connections to the host ports, and for
    /// labib-vmd's connections to the machine. Fails (and says why) when a
    /// socket cannot be made.
    func start() -> String? {
        for port in options.hostPorts {
            let listener = VZVirtioSocketListener()
            listener.delegate = self
            device.setSocketListener(listener, forPort: port)
            lock.lock()
            listeners.append(listener)
            lock.unlock()
        }
        control = unixListen(options.controlSocket)
        if control < 0 { return "could not listen on \(options.controlSocket)" }
        let thread = Thread { [self] in acceptLoop() }
        thread.start()
        return nil
    }

    func stop() {
        if control >= 0 {
            close(control)
            control = -1
        }
        unlink(options.controlSocket)
    }

    // Host -> machine.

    private func acceptLoop() {
        while control >= 0 {
            let client = accept(control, nil, nil)
            if client < 0 {
                if errno == EINTR { continue }
                return
            }
            let thread = Thread { [self] in handle(client) }
            thread.stackSize = 512 * 1024
            thread.start()
        }
    }

    private func handle(_ client: Int32) {
        // "CONNECT <port>", nothing else.
        guard let line = readLineBounded(client, limit: 64) else { close(client); return }
        let parts = line.split(separator: " ", omittingEmptySubsequences: false)
        guard parts.count == 2, parts[0] == "CONNECT", let port = UInt32(parts[1]) else {
            _ = writeAll(client, Array("ERR bad request\n".utf8))
            close(client)
            return
        }
        DispatchQueue.main.async { [self] in
            device.connect(toPort: port) { result in
                switch result {
                case let .success(connection):
                    guard writeAll(client, Array("OK \(port)\n".utf8)) else {
                        connection.close()
                        close(client)
                        return
                    }
                    // The connection's descriptor lives as long as the
                    // connection object: it is closed only when both sides end.
                    pumpInBackground(client, connection.fileDescriptor) {
                        connection.close()
                        close(client)
                    }
                case let .failure(error):
                    let why = cleanText(error.localizedDescription)
                    _ = writeAll(client, Array("ERR \(why)\n".utf8))
                    close(client)
                }
            }
        }
    }

    // Machine -> host.

    func listener(
        _ listener: VZVirtioSocketListener,
        shouldAcceptNewConnection connection: VZVirtioSocketConnection,
        from socketDevice: VZVirtioSocketDevice
    ) -> Bool {
        let port = connection.destinationPort
        // Only the ports we were told about have a listener, but check again.
        guard options.hostPorts.contains(port) else { return false }
        let host = unixConnect(options.listenSocket(port: port))
        if host < 0 { return false }
        pumpInBackground(host, connection.fileDescriptor) {
            connection.close()
            close(host)
        }
        return true
    }
}
