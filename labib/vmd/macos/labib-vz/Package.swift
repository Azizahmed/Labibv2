// swift-tools-version:5.9
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// labib-vz: the helper that runs Labib's computer on a Mac with Apple's
// Virtualization.framework (docs/PLAN.md, 8.1). `labib-vmd` starts it and
// speaks the line protocol in ../../crates/labib-vm/src/vz_protocol.rs to it.
//
//   swift build -c release       (see ./build.sh, which also signs it)
//   swift test                   (the protocol and the argument parsing; no VM)
//
// macOS 12 is the floor of the package so that the helper can start on macOS
// 12 and say "unavailable macos_too_old" instead of being refused by the
// system; everything that needs macOS 13 (EFI boot) is behind #available.

import PackageDescription

let package = Package(
    name: "labib-vz",
    platforms: [.macOS(.v12)],
    products: [
        .executable(name: "labib-vz", targets: ["labib-vz"]),
    ],
    targets: [
        // Pure Foundation: the line protocol, the arguments. Tested without a VM.
        .target(name: "LabibVZCore", path: "Sources/LabibVZCore"),
        .executableTarget(
            name: "labib-vz",
            dependencies: ["LabibVZCore"],
            path: "Sources/labib-vz",
            linkerSettings: [.linkedFramework("Virtualization"), .linkedFramework("Security")]
        ),
        .testTarget(
            name: "LabibVZCoreTests",
            dependencies: ["LabibVZCore"],
            path: "Tests/LabibVZCoreTests"
        ),
    ]
)
