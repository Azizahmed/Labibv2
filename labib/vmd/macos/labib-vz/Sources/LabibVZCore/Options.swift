// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// The arguments of `labib-vz run`, as labib-vmd builds them
// (crates/labib-vm/src/macos.rs, `run_args`). Strict: an unknown flag, a
// missing value or a relative path is an error, never a guess. There is no
// flag for a network device: the machine never has one.

import Foundation

public struct RunOptions: Equatable {
    public var disk = ""
    public var seed = ""
    public var efiVars = ""
    /// The folder of the sockets: `vsock.sock` (the host connects to the
    /// machine's ports) and `vsock.sock_<port>` (the host listens for the
    /// machine's connections to host ports).
    public var run = ""
    public var serial = ""
    public var cpus = 2
    public var memoryMiB = 4096
    /// Host ports the machine may connect to (the door).
    public var hostPorts: [UInt32] = []

    public init() {}

    public var controlSocket: String { return run + "/vsock.sock" }

    public func listenSocket(port: UInt32) -> String {
        return run + "/vsock.sock_\(port)"
    }
}

public struct OptionsError: Error, Equatable, CustomStringConvertible {
    public let description: String
}

public func parseRunOptions(_ args: [String]) throws -> RunOptions {
    var o = RunOptions()
    var seen = Set<String>()
    var i = 0
    func value(_ name: String) throws -> String {
        i += 1
        guard i < args.count else { throw OptionsError(description: "\(name) needs a value") }
        return args[i]
    }
    func path(_ name: String) throws -> String {
        let v = try value(name)
        guard v.hasPrefix("/"), !v.utf8.contains(0) else {
            throw OptionsError(description: "\(name) needs an absolute path")
        }
        return v
    }
    func number(_ name: String, _ range: ClosedRange<Int>) throws -> Int {
        let v = try value(name)
        guard let n = Int(v), range.contains(n) else {
            throw OptionsError(description: "\(name) is a number from \(range.lowerBound) to \(range.upperBound)")
        }
        return n
    }
    while i < args.count {
        let name = args[i]
        switch name {
        case "--disk": o.disk = try path(name)
        case "--seed": o.seed = try path(name)
        case "--efi-vars": o.efiVars = try path(name)
        case "--run": o.run = try path(name)
        case "--serial": o.serial = try path(name)
        case "--cpus": o.cpus = try number(name, 1...64)
        case "--memory-mib": o.memoryMiB = try number(name, 512...262_144)
        case "--host-port": o.hostPorts.append(UInt32(try number(name, 1...65_535)))
        default: throw OptionsError(description: "unknown option \(name)")
        }
        if name != "--host-port" {
            guard seen.insert(name).inserted else {
                throw OptionsError(description: "\(name) is given twice")
            }
        }
        i += 1
    }
    for (name, v) in [("--disk", o.disk), ("--seed", o.seed), ("--efi-vars", o.efiVars), ("--run", o.run)]
    where v.isEmpty {
        throw OptionsError(description: "\(name) is needed")
    }
    // A Unix socket address holds 103 bytes (sun_path is 104 on macOS).
    let longest = o.listenSocket(port: 65_535)
    guard longest.utf8.count < 100 else {
        throw OptionsError(description: "the run folder's path is too long for a socket")
    }
    return o
}
