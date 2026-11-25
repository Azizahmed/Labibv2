#!/usr/bin/env bash
# Builds labib-vmd and the static helper for the machine, and stages the packaging layout (README.md, "Packaging
# layout") in dist/lib/labib/:
#
#   ./build.sh               labib-vmd, labib-vm-guest, the licences; plus cloud-hypervisor and CLOUDHV.fd when
#                            ./fetch-vm-tools.sh has filled the cache
#   ./build.sh --no-tools    without the two third-party programs
#
# The helper runs inside Debian, so it is a static musl binary: on a musl host (Alpine) it is linked with crt-static
# for that one crate; on a glibc host it is built for x86_64-unknown-linux-musl (`rustup target add` it first).
set -euo pipefail
cd "$(dirname "$0")"

tools=1
for arg in "$@"; do
  case "$arg" in
    --no-tools) tools="" ;;
    -h|--help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) echo "build.sh: unknown option $arg" >&2; exit 1 ;;
  esac
done

out="dist/lib/labib"
cache="${LABIB_VM_CACHE:-$HOME/.cache/labib-vm-dev}"
rm -rf dist
mkdir -p "$out/licenses"

cargo build --release -p labib-vmd
cp target/release/labib-vmd "$out/labib-vmd"

host="$(rustc -vV | sed -n 's/^host: //p')"
case "$host" in
  *-musl)
    cargo rustc --release -p labib-vm-guest --bin labib-vm-guest --target-dir target/guest-static -- -C target-feature=+crt-static
    guest="target/guest-static/release/labib-vm-guest" ;;
  *)
    cargo build --release -p labib-vm-guest --target x86_64-unknown-linux-musl
    guest="target/x86_64-unknown-linux-musl/release/labib-vm-guest" ;;
esac
cp "$guest" "$out/labib-vm-guest"
strip "$out/labib-vmd" "$out/labib-vm-guest" 2>/dev/null || true

cp licenses/* LICENSE "$out/licenses/"

if [ -n "$tools" ]; then
  for pair in "cloud-hypervisor-v54.1:cloud-hypervisor" "CLOUDHV-ch-97eeb7b09.fd:CLOUDHV.fd"; do
    src="$cache/${pair%%:*}"
    if [ -f "$src" ]; then
      cp "$src" "$out/${pair##*:}"
    else
      echo "build.sh: $src is missing: run ./fetch-vm-tools.sh first (or --no-tools)" >&2
      exit 1
    fi
  done
  chmod 755 "$out/cloud-hypervisor"
fi
echo "staged in $PWD/$out:"
ls -l "$out"
