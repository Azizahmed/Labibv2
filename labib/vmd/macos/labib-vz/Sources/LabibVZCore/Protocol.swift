// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// The line protocol between labib-vmd (Rust) and labib-vz, the Swift side.
// The reference is labib/vmd/crates/labib-vm/src/vz_protocol.rs; both are
// tested against protocol-vectors.txt (one level up from this package's
// Sources), so they cannot drift apart.
//
//   host -> helper (stdin)    <id> <verb>        pause resume state power-button stop quit
//   helper -> host (stdout)   <id> ok [text]
//                             <id> err <text>
//                             * ready
//                             * state <name>
//                             * stopped
//                             * error <text>
//
// One line each way per message, UTF-8, ending in a new line, at most 4096
// bytes, single spaces between fields, free text only as the last field.

import Foundation

public let protocolVersion = 1
public let maxLine = 4096

public enum Verb: String, Equatable {
    case pause
    case resume
    case state
    case powerButton = "power-button"
    case stop
    case quit
}

/// A line the host sends.
public struct Command: Equatable {
    public var id: UInt32
    public var verb: Verb

    public init(id: UInt32, verb: Verb) {
        self.id = id
        self.verb = verb
    }

    /// The line without its new line.
    public func encode() -> String {
        return "\(id) \(verb.rawValue)"
    }

    /// nil when the line is not a command.
    public static func parse(_ line: String) -> Command? {
        guard let text = trimLine(line) else { return nil }
        let (first, rest) = splitOnce(text)
        guard let word = rest, let verb = Verb(rawValue: word), let id = parseID(first) else {
            return nil
        }
        return Command(id: id, verb: verb)
    }
}

/// Something the helper says on its own.
public enum Event: Equatable {
    case ready
    case state(String)
    case stopped
    case error(String)
}

/// A line the helper sends.
public enum Message: Equatable {
    case reply(id: UInt32, ok: Bool, text: String)
    case event(Event)

    /// The line without its new line (free text cleaned).
    public func encode() -> String {
        switch self {
        case let .reply(id, ok, text):
            let t = cleanText(text)
            if ok {
                return t.isEmpty ? "\(id) ok" : "\(id) ok \(t)"
            }
            return "\(id) err \(t.isEmpty ? "failed" : t)"
        case .event(.ready):
            return "* ready"
        case let .event(.state(name)):
            let t = cleanText(name).replacingOccurrences(of: " ", with: "-")
            return "* state \(t.isEmpty ? "unknown" : t)"
        case .event(.stopped):
            return "* stopped"
        case let .event(.error(text)):
            let t = cleanText(text)
            return "* error \(t.isEmpty ? "unknown" : t)"
        }
    }

    /// nil when the line is not a reply or an event.
    public static func parse(_ line: String) -> Message? {
        guard let text = trimLine(line) else { return nil }
        let (first, rest) = splitOnce(text)
        if first == "*" {
            guard let rest = rest else { return nil }
            let (word, detail) = splitOnce(rest)
            switch (word, detail) {
            case ("ready", nil):
                return .event(.ready)
            case ("stopped", nil):
                return .event(.stopped)
            case ("state", let name?) where !name.isEmpty && !name.utf8.contains(0x20):
                return .event(.state(name))
            case ("error", let message?) where !message.isEmpty:
                return .event(.error(message))
            default:
                return nil
            }
        }
        guard let id = parseID(first), let rest = rest else { return nil }
        let (word, detail) = splitOnce(rest)
        switch (word, detail) {
        case ("ok", _):
            return .reply(id: id, ok: true, text: detail ?? "")
        case ("err", let message?) where !message.isEmpty:
            return .reply(id: id, ok: false, text: message)
        default:
            return nil
        }
    }
}

/// Free text made fit for a line: control characters (new lines among them)
/// become spaces, runs of spaces shrink, at most 1000 characters (scalars).
public func cleanText(_ text: String) -> String {
    var out = String.UnicodeScalarView()
    var count = 0
    var space = true
    for scalar in text.unicodeScalars {
        var c = scalar
        if c.properties.generalCategory == .control {
            c = " "
        }
        if c == " " {
            if space { continue }
            space = true
        } else {
            space = false
        }
        out.append(c)
        count += 1
        if count >= 1000 { break }
    }
    var result = String(out)
    while result.hasSuffix(" ") { result.removeLast() }
    return result
}

/// The line without its new line, or nil when it is empty, too long, or
/// holds more than one line. Works on bytes: Swift treats "\r\n" as one
/// Character, which is not what a protocol wants.
func trimLine(_ line: String) -> String? {
    var bytes = Array(line.utf8)
    if bytes.count > maxLine { return nil }
    if bytes.last == 0x0A { bytes.removeLast() }
    if bytes.last == 0x0D { bytes.removeLast() }
    if bytes.isEmpty { return nil }
    if bytes.contains(0x0A) || bytes.contains(0x0D) { return nil }
    return String(decoding: bytes, as: UTF8.self)
}

/// Splits at the first space: ("a", "b c") for "a b c", ("a", nil) for "a".
func splitOnce(_ text: String) -> (String, String?) {
    let bytes = Array(text.utf8)
    guard let at = bytes.firstIndex(of: 0x20) else { return (text, nil) }
    let head = String(decoding: bytes[..<at], as: UTF8.self)
    let tail = String(decoding: bytes[(at + 1)...], as: UTF8.self)
    return (head, tail)
}

/// A decimal number of ASCII digits that fits 32 bits.
func parseID(_ word: String) -> UInt32? {
    if word.isEmpty { return nil }
    for b in word.utf8 where b < 0x30 || b > 0x39 { return nil }
    return UInt32(word)
}

/// What `labib-vz check` prints: "ok", or "unavailable <kind> [text]".
public func checkLine(kind: String?, text: String = "") -> String {
    guard let kind = kind else { return "ok" }
    let t = cleanText(text)
    return t.isEmpty ? "unavailable \(kind)" : "unavailable \(kind) \(t)"
}
