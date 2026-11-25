// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// labib-vz: runs Labib's computer on a Mac (docs/PLAN.md, 8.1).
//
//   labib-vz check     prints "ok" or "unavailable <kind> [text]" and exits
//   labib-vz version   prints the version and the protocol version
//   labib-vz run ...   runs the machine; stdin and stdout speak the line
//                      protocol (Sources/LabibVZCore/Protocol.swift); stderr
//                      is the log. Closing stdin stops the machine and ends
//                      the helper, so the helper dies with labib-vmd.
//
// Needs macOS 13, and to be signed with the entitlement
// com.apple.security.virtualization (labib-vz.entitlements; build.sh does it).

import Foundation
import LabibVZCore
import Security
import Virtualization

let helperVersion = "0.1.0"

// A closed pipe must be an error from write(), not a signal.
signal(SIGPIPE, SIG_IGN)

func log(_ line: String) {
    FileHandle.standardError.write(Data(("labib-vz: " + line + "\n").utf8))
}

/// The protocol's output: one line at a time, whole lines only.
final class Output {
    private let lock = NSLock()

    func send(_ message: Message) {
        let bytes = Array((message.encode() + "\n").utf8)
        lock.lock()
        defer { lock.unlock() }
        _ = writeAll(1, bytes)
    }

    func flush() {}
}

/// Whether this program carries the virtualization entitlement (a binary
/// that was not signed with it cannot start a machine).
func hasVirtualizationEntitlement() -> Bool {
    guard let task = SecTaskCreateFromSelf(nil) else { return false }
    let value = SecTaskCopyValueForEntitlement(
        task, "com.apple.security.virtualization" as CFString, nil
    )
    return (value as? Bool) == true
}

func check() -> String {
    guard #available(macOS 13.0, *) else {
        return checkLine(kind: "macos_too_old", text: "the agents' computer needs macOS 13 (Ventura) or newer")
    }
    guard VZVirtualMachine.isSupported else {
        return checkLine(
            kind: "virtualization_unsupported",
            text: "Apple's Virtualization framework says it is not supported on this Mac"
        )
    }
    guard hasVirtualizationEntitlement() else {
        return checkLine(
            kind: "not_entitled",
            text: "labib-vz is not signed with com.apple.security.virtualization"
        )
    }
    return checkLine(kind: nil)
}

var signalSources: [DispatchSourceSignal] = []

@available(macOS 13.0, *)
func runMachine(_ options: RunOptions) -> Never {
    let output = Output()
    let machine: Machine
    do {
        machine = try Machine(options: options, output: output)
    } catch {
        output.send(.event(.error("the machine could not be set up: \(error)")))
        exit(1)
    }

    // Commands from labib-vmd, answered on the main queue.
    let reader = Thread {
        while let line = readLine(strippingNewline: true) {
            guard let command = Command.parse(line) else {
                log("ignored a line that is not a command")
                continue
            }
            DispatchQueue.main.async { machine.handle(command) }
        }
        // End of input: labib-vmd is gone. Stop the machine, then end.
        DispatchQueue.main.async { machine.shutDown() }
    }
    reader.start()

    for number in [SIGTERM, SIGINT] {
        signal(number, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
        source.setEventHandler { machine.shutDown() }
        source.resume()
        signalSources.append(source)
    }

    machine.start()
    dispatchMain()
}

let arguments = Array(CommandLine.arguments.dropFirst())
switch arguments.first {
case "check":
    print(check())
    exit(0)
case "version":
    print("labib-vz \(helperVersion) protocol \(protocolVersion)")
    exit(0)
case "run":
    let options: RunOptions
    do {
        options = try parseRunOptions(Array(arguments.dropFirst()))
    } catch {
        log("\(error)")
        exit(2)
    }
    guard #available(macOS 13.0, *) else {
        Output().send(.event(.error("the agents' computer needs macOS 13 (Ventura) or newer")))
        exit(1)
    }
    runMachine(options)
default:
    log("usage: labib-vz check | version | run --disk P --seed P --efi-vars P --run DIR [--serial P] [--cpus N] [--memory-mib N] [--host-port N]...")
    exit(2)
}
