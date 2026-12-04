#!/bin/sh
# Network hold spike runner. Needs no root: gVisor runs rootless, the native half uses an
# unprivileged user + network namespace (the same setup CI would use, §7 step 3).
#
#   scripts/net-hold-spike/run.sh mechanism gvisor|native
#   scripts/net-hold-spike/run.sh bench     gvisor|native
#   scripts/net-hold-spike/run.sh trust                      (CA trust matrix, native netns)
#   scripts/net-hold-spike/run.sh build                      (only build nhs)
#
# Downloads nothing. Expects runsc at $RUNSC (default .spike/gvisor/runsc, see the spike doc for
# where it came from) and builds nhs.rs into .spike/bin with rustc.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
SPIKE=$ROOT/.spike
RUNSC=${RUNSC:-$SPIKE/gvisor/runsc}
RUSTC=${RUSTC:-$(command -v rustc || echo "$HOME/.cargo/bin/rustc")}
mkdir -p "$SPIKE/bin" "$SPIKE/state"
if [ ! -x "$SPIKE/bin/nhs" ] || [ "$HERE/nhs.rs" -nt "$SPIKE/bin/nhs" ]; then
  "$RUSTC" -O --edition 2021 -o "$SPIKE/bin/nhs" "$HERE/nhs.rs"
fi
what=$1; where=${2:-native}
case $what in
  mechanism) script="$HERE/mechanism.sh $SPIKE/bin/nhs $HERE/udp.py" ;;
  bench)     script="$HERE/bench.sh $SPIKE/bin/nhs local ${ROUNDS:-3}" ;;
  trust)     script="$HERE/trust.sh $SPIKE"; where=native ;;  # NODE_UPSTREAM=/path/to/node adds rows
  build)     exit 0 ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
if [ "$where" = gvisor ]; then
  # --network=none still gives gVisor's own netstack (loopback only), where iptables lives.
  # --net-raw is what gVisor needs before it accepts iptables at all.
  exec "$RUNSC" --rootless --network=none --net-raw --root="$SPIKE/state" do -- /bin/sh $script
else
  export XTABLES_LOCKFILE=/tmp/xtables.lock
  exec unshare -rn --map-auto -m sh -c "mount -t tmpfs tmpfs /tmp && /bin/sh $script"
fi
