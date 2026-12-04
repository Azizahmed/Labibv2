#!/bin/sh
# The egress's integration test (docs/design/network-hold.md §7 step 3): the real labib-egress, the image's own rules
# (labib/images/computer/labib-net-rules), the real gate and egress socket of the core (fake-core.ts), and stand-ins for
# the internet, in a fresh user + network + mount namespace. Needs no root and no gVisor; needs unshare with
# --map-auto (newuidmap), iptables-legacy, python3, curl, and this checkout's node_modules (pnpm install).
#
#   labib/vmd/crates/labib-egress/it/run.sh [out folder]    exit 0 when every check passes; the logs land in the folder
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../../../.." && pwd)
VMD=$ROOT/labib/vmd
PATH=$HOME/.cargo/bin:$PATH
(cd "$VMD" && cargo build --locked --release -p labib-egress >/dev/null)
OUT=${1:-$(mktemp -d)}
mkdir -p "$OUT"
echo "logs: $OUT"
# a PID namespace of its own too: whatever the test started ends with it
exec unshare -rn --map-auto -m -p --fork --mount-proc sh -c "mount -t tmpfs tmpfs /var/tmp && exec sh '$HERE/inner.sh' '$VMD/target/release/labib-egress' '$HERE' '$ROOT' '$OUT'"
