#!/usr/bin/env bash
# Builds and tests labib-vz's pure part (LabibVZCore: the line protocol and the arguments, with the vectors the Rust
# side shares) on Linux, in the official Swift image, without a Mac. The executable (Virtualization.framework) needs
# macOS: that is .github/workflows/labib-platforms.yml and the owner's checklist (labib/vmd/README.md).
#   ./check-linux.sh            (needs Docker)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/Sources" "$work/Tests"
cp -r "$here/Sources/LabibVZCore" "$work/Sources/"
cp -r "$here/Tests/LabibVZCoreTests" "$work/Tests/"
cp "$here/protocol-vectors.txt" "$work/"
cat > "$work/Package.swift" <<'SWIFT'
// swift-tools-version:5.9
import PackageDescription
let package = Package(
    name: "labib-vz-core-check",
    targets: [
        .target(name: "LabibVZCore", path: "Sources/LabibVZCore"),
        .testTarget(name: "LabibVZCoreTests", dependencies: ["LabibVZCore"], path: "Tests/LabibVZCoreTests"),
    ]
)
SWIFT
docker run --rm -v "$work:/pkg" -w /pkg swift:6.0 bash -c 'swift build && swift test'
