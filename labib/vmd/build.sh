#!/usr/bin/env bash
# Builds labib-vmd and the static helper for the machine, and stages the packaging layout (README.md, "Packaging
# layout") in dist/lib/labib/:
#
#   ./build.sh               labib-vmd, labib-vm-guest, the licences; plus what the platform's hypervisor needs
#   ./build.sh --no-tools    without the third-party / platform programs
#   ./build.sh --sleeper-only
#                            only labib-sleeper (Linux), added to what is staged already: what the AppImage needs for
#                            hibernation when the local computer isn't packed (labib/packages/hibernate)
#   ./build.sh --guest-arch aarch64
#                            build the helper for an arm64 machine (see "The helper for another architecture")
#
# Per platform (docs/PLAN.md, phase 8):
#   Linux x86_64   cloud-hypervisor and CLOUDHV.fd from ./fetch-vm-tools.sh's cache (unless --no-tools)
#   macOS          labib-vz from macos/labib-vz/build.sh (Swift; signed) (unless --no-tools)
#   Windows        nothing more: Hyper-V is part of Windows (run this in Git Bash; the program is labib-vmd.exe)
#
# Linux also gets labib-sleeper (what stays of Labib while it rests, labib/packages/hibernate), a static musl binary
# like the helper, so the AppImage's copy runs on any distribution whatever glibc it has.
#
# The helper runs inside Debian, so it is a static musl binary of the MACHINE's architecture, which is the host's own
# (an Intel computer runs an amd64 machine, an Apple Silicon Mac or a Windows on Arm computer an arm64 one):
#   - on a musl host (Alpine) of the same architecture it is linked with crt-static for that one crate;
#   - anywhere else it is built for <arch>-unknown-linux-musl, which needs `rustup target add <arch>-unknown-linux-musl`
#     and a musl-targeting linker (below).
#
# The helper for another architecture (cross-compiling; NOT run on the machine that wrote these notes):
#   Linux or macOS or Windows host, any target:
#     rustup target add aarch64-unknown-linux-musl
#     and one of
#       - a musl cross toolchain: on macOS `brew install FiloSottile/musl-cross/musl-cross`, which provides
#         aarch64-linux-musl-gcc; then
#           export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=aarch64-linux-musl-gcc
#         (x86_64: x86_64-linux-musl-gcc and CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER)
#       - zig as the linker: `cargo install cargo-zigbuild`, then LABIB_GUEST_BUILDER=zigbuild ./build.sh
#       - the cross tool: `cargo install cross`, then LABIB_GUEST_BUILDER=cross ./build.sh (needs Docker)
#     The helper is pure Rust plus libc: no C code of its own, so any of these links it statically.
#   A Mac of either kind needs no more than that; Windows is the same from Git Bash.
set -euo pipefail
cd "$(dirname "$0")"

tools=1
sleeper_only=""
guest_arch=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-tools) tools="" ;;
    --sleeper-only) sleeper_only=1 ;;
    --guest-arch) shift; guest_arch="${1:?--guest-arch needs x86_64 or aarch64}" ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) echo "build.sh: unknown option $1" >&2; exit 1 ;;
  esac
  shift
done

os="$(uname -s)"
case "$os" in
  Linux) platform=linux ;;
  Darwin) platform=macos ;;
  MINGW*|MSYS*|CYGWIN*) platform=windows ;;
  *) echo "build.sh: unknown platform $os" >&2; exit 1 ;;
esac

# The machine's architecture: the host's own, unless asked otherwise.
if [ -z "$guest_arch" ]; then
  case "$(uname -m)" in
    x86_64|amd64|AMD64) guest_arch=x86_64 ;;
    arm64|aarch64|ARM64) guest_arch=aarch64 ;;
    *) echo "build.sh: no machine image for $(uname -m)" >&2; exit 1 ;;
  esac
fi
case "$guest_arch" in
  x86_64|aarch64) ;;
  *) echo "build.sh: --guest-arch is x86_64 or aarch64" >&2; exit 1 ;;
esac
guest_target="$guest_arch-unknown-linux-musl"

exe=""
[ "$platform" = windows ] && exe=".exe"
out="dist/lib/labib"
cache="${LABIB_VM_CACHE:-$HOME/.cache/labib-vm-dev}"
# labib-sleeper (Linux): static musl, for the host's architecture, built like the helper below
build_sleeper() {
  local arch target bin
  arch="$(uname -m)"; [ "$arch" = arm64 ] && arch=aarch64
  target="$arch-unknown-linux-musl"
  case "$(rustc -vV | sed -n 's/^host: //p'):${LABIB_GUEST_BUILDER:-cargo}" in
    "$arch"-*-linux-musl:cargo)
      cargo rustc --release -p labib-sleeper --bin labib-sleeper --target-dir target/sleeper-static -- -C target-feature=+crt-static
      bin="target/sleeper-static/release/labib-sleeper" ;;
    *:zigbuild) cargo zigbuild --release -p labib-sleeper --bin labib-sleeper --target "$target"; bin="target/$target/release/labib-sleeper" ;;
    *:cross) cross build --release -p labib-sleeper --bin labib-sleeper --target "$target"; bin="target/$target/release/labib-sleeper" ;;
    *) cargo build --release -p labib-sleeper --bin labib-sleeper --target "$target"; bin="target/$target/release/labib-sleeper" ;;
  esac
  mkdir -p "$out"
  cp "$bin" "$out/labib-sleeper"
  strip "$out/labib-sleeper" 2>/dev/null || true
}
if [ -n "$sleeper_only" ]; then
  [ "$platform" = linux ] || { echo "build.sh: labib-sleeper is Linux only for now" >&2; exit 1; }
  build_sleeper
  echo "staged $PWD/$out/labib-sleeper"
  ls -l "$out/labib-sleeper"
  exit 0
fi

rm -rf dist
mkdir -p "$out/licenses"

cargo build --release -p labib-vmd
cp "target/release/labib-vmd$exe" "$out/labib-vmd$exe"

host="$(rustc -vV | sed -n 's/^host: //p')"
builder="${LABIB_GUEST_BUILDER:-cargo}"
case "$host:$builder" in
  "$guest_arch"-*-linux-musl:cargo)
    # A musl host of the machine's architecture (Alpine): its default musl target is dynamic, so link this crate static.
    cargo rustc --release -p labib-vm-guest --bin labib-vm-guest --target-dir target/guest-static -- -C target-feature=+crt-static
    guest="target/guest-static/release/labib-vm-guest" ;;
  *:zigbuild)
    cargo zigbuild --release -p labib-vm-guest --bin labib-vm-guest --target "$guest_target"
    guest="target/$guest_target/release/labib-vm-guest" ;;
  *:cross)
    cross build --release -p labib-vm-guest --bin labib-vm-guest --target "$guest_target"
    guest="target/$guest_target/release/labib-vm-guest" ;;
  *)
    cargo build --release -p labib-vm-guest --bin labib-vm-guest --target "$guest_target"
    guest="target/$guest_target/release/labib-vm-guest" ;;
esac
cp "$guest" "$out/labib-vm-guest"
# The helper is a Linux program: strip it with a tool that knows its format, or not at all.
strip "$out/labib-vmd$exe" 2>/dev/null || true
if [ "$platform" = linux ] && [ "$guest_arch" = "$(uname -m)" ]; then strip "$out/labib-vm-guest" 2>/dev/null || true; fi

cp licenses/* LICENSE "$out/licenses/"
if [ "$platform" = linux ]; then build_sleeper; fi

if [ -n "$tools" ]; then
  case "$platform" in
    linux)
      for pair in "cloud-hypervisor-v54.1:cloud-hypervisor" "CLOUDHV-ch-97eeb7b09.fd:CLOUDHV.fd"; do
        src="$cache/${pair%%:*}"
        if [ -f "$src" ]; then
          cp "$src" "$out/${pair##*:}"
        else
          echo "build.sh: $src is missing: run ./fetch-vm-tools.sh first (or --no-tools)" >&2
          exit 1
        fi
      done
      chmod 755 "$out/cloud-hypervisor" ;;
    macos)
      macos/labib-vz/build.sh ${LABIB_VZ_UNIVERSAL:+--universal}
      cp macos/labib-vz/.build/labib-vz "$out/labib-vz" ;;
    windows) ;;
  esac
fi
echo "staged in $PWD/$out:"
ls -l "$out"
