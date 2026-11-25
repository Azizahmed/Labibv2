// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

import Foundation
import XCTest
@testable import LabibVZCore

/// The vectors the Rust side (crates/labib-vm/src/vz_protocol.rs) tests
/// against too: protocol-vectors.txt, in the package's folder.
private func vectors() throws -> [(kind: String, wire: String)] {
    let file = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent()  // LabibVZCoreTests
        .deletingLastPathComponent()  // Tests
        .deletingLastPathComponent()  // the package
        .appendingPathComponent("protocol-vectors.txt")
    let text = try String(contentsOf: file, encoding: .utf8)
    var out: [(String, String)] = []
    for raw in text.split(separator: "\n", omittingEmptySubsequences: false) {
        var line = String(raw)
        while line.hasSuffix(" ") || line.hasSuffix("\r") { line.removeLast() }
        if line.isEmpty || line.hasPrefix("#") { continue }
        let (kind, wire) = splitOnce(line)
        out.append((kind, wire ?? ""))
    }
    return out
}

final class ProtocolTests: XCTestCase {
    func testTheSharedVectorsHoldOnThisSide() throws {
        var seen: [String: Int] = [:]
        for (kind, wire) in try vectors() {
            seen[kind, default: 0] += 1
            let at = "\(kind) \(wire)"
            switch kind {
            case "command":
                let command = try XCTUnwrap(Command.parse(wire), at)
                XCTAssertEqual(command.encode(), wire, at)
            case "message":
                let message = try XCTUnwrap(Message.parse(wire), at)
                XCTAssertEqual(message.encode(), wire, at)
            case "bad-command":
                XCTAssertNil(Command.parse(wire), at)
            case "bad-message":
                XCTAssertNil(Message.parse(wire), at)
            case "check":
                // `check <output> => <kind>`: the helper writes <output>; the
                // Rust side reads it. Only what this side can write is checked.
                guard let range = wire.range(of: " => ", options: .backwards) else {
                    return XCTFail(at)
                }
                let output = String(wire[..<range.lowerBound])
                if output == "ok" {
                    XCTAssertEqual(checkLine(kind: nil), output, at)
                } else if output.hasPrefix("unavailable ") {
                    let (kind, text) = splitOnce(String(output.dropFirst("unavailable ".count)))
                    XCTAssertEqual(checkLine(kind: kind, text: text ?? ""), output, at)
                }
            default:
                XCTFail("unknown vector kind \(kind)")
            }
        }
        for kind in ["command", "message", "bad-command", "bad-message", "check"] {
            XCTAssertGreaterThanOrEqual(seen[kind] ?? 0, 3, kind)
        }
    }

    func testFreeTextNeverBreaksALine() {
        let message = Message.reply(id: 2, ok: false, text: "it failed\nbadly\t  at\u{0}the end \r\n")
        XCTAssertEqual(message.encode(), "2 err it failed badly at the end")
        XCTAssertEqual(
            Message.parse(message.encode()),
            .reply(id: 2, ok: false, text: "it failed badly at the end")
        )
        // Empty text still makes a line that parses.
        for m in [
            Message.reply(id: 1, ok: false, text: ""),
            Message.event(.error("")),
            Message.event(.state("")),
            Message.event(.state("two words")),
        ] {
            XCTAssertNotNil(Message.parse(m.encode()), m.encode())
        }
        let long = Message.event(.error(String(repeating: "é", count: 5000)))
        XCTAssertLessThanOrEqual(long.encode().utf8.count, maxLine)
        XCTAssertNil(Message.parse(String(repeating: "x", count: maxLine + 1)))
    }

    func testALineEndingIsNotPartOfTheMessage() {
        XCTAssertEqual(Command.parse("7 pause\r\n"), Command(id: 7, verb: .pause))
        XCTAssertEqual(Command.parse("7 pause\n"), Command(id: 7, verb: .pause))
        XCTAssertNil(Command.parse("7 pause\n8 pause\n"))
        XCTAssertEqual(Message.parse("7 ok paused\r\n"), .reply(id: 7, ok: true, text: "paused"))
    }
}

final class OptionsTests: XCTestCase {
    private let good = [
        "--disk", "/d/disk.raw", "--seed", "/d/seed.iso", "--efi-vars", "/d/efi-vars.fd",
        "--run", "/r", "--serial", "/d/logs/serial.log", "--cpus", "2", "--memory-mib", "4096",
        "--host-port", "5200",
    ]

    func testTheArgumentsLabibVmdSendsAreRead() throws {
        let o = try parseRunOptions(good)
        XCTAssertEqual(o.disk, "/d/disk.raw")
        XCTAssertEqual(o.seed, "/d/seed.iso")
        XCTAssertEqual(o.efiVars, "/d/efi-vars.fd")
        XCTAssertEqual(o.run, "/r")
        XCTAssertEqual(o.serial, "/d/logs/serial.log")
        XCTAssertEqual(o.cpus, 2)
        XCTAssertEqual(o.memoryMiB, 4096)
        XCTAssertEqual(o.hostPorts, [5200])
        XCTAssertEqual(o.controlSocket, "/r/vsock.sock")
        XCTAssertEqual(o.listenSocket(port: 5200), "/r/vsock.sock_5200")
    }

    func testAnythingElseIsAnError() {
        func bad(_ args: [String], _ why: String, line: UInt = #line) {
            XCTAssertThrowsError(try parseRunOptions(args), why, line: line) { error in
                XCTAssertTrue("\(error)".contains(why), "\(error)", line: line)
            }
        }
        bad([], "--disk is needed")
        bad(good + ["--network", "nat"], "unknown option")
        bad(good + ["--disk", "/x"], "given twice")
        bad(["--disk"], "needs a value")
        bad(["--disk", "relative.raw"], "absolute")
        bad(good.map { $0 == "2" ? "0" : $0 }, "--cpus")
        bad(good.map { $0 == "4096" ? "lots" : $0 }, "--memory-mib")
        bad(good + ["--host-port", "70000"], "--host-port")
        let long = "/" + String(repeating: "a", count: 100)
        bad(good.map { $0 == "/r" ? long : $0 }, "too long")
    }

    func testThereIsNoFlagForANetwork() {
        for flag in ["--net", "--network", "--nat", "--bridge"] {
            XCTAssertThrowsError(try parseRunOptions(good + [flag, "x"]), flag)
        }
    }
}
