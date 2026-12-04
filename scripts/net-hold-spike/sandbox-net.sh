#!/bin/sh
# Network hold spike: gVisor with --network=sandbox (its own netstack on a real veth), rootless.
# The upstream sits outside the sandbox in the host kernel, across the veth, the way host1's
# bridge would be. Run from the worktree root:
#
#   scripts/net-hold-spike/sandbox-net.sh mechanism|bench
#   LINK="delay 10ms rate 1gbit limit 100000" ROUNDS=3 scripts/net-hold-spike/sandbox-net.sh bench
#
# How: an unprivileged user namespace (we are its root) owns two network namespaces joined by a
# veth pair; runsc runs an OCI bundle whose network namespace is the inner one, with CAP_NET_ADMIN
# and CAP_NET_RAW in the container's capability set: the hostd change of §2.1, as a spec.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
SPIKE=$ROOT/.spike
RUNSC=${RUNSC:-$SPIKE/gvisor/runsc}
WHAT=${1:-mechanism}
"$HERE/run.sh" build   # builds nhs if needed
[ -x "$SPIKE/bin/nhs" ] || { echo "build nhs first: run.sh mechanism native"; exit 2; }

if [ "${NHS_IN_USERNS:-}" != 1 ]; then
  export NHS_IN_USERNS=1 XTABLES_LOCKFILE=/tmp/xtables.lock
  exec unshare -rn --map-auto -m sh -c "mount -t tmpfs tmpfs /tmp && sh '$0' '$WHAT'"
fi

# --- inside the user namespace, outer network namespace (plays host1's bridge) -------------
cp "$SPIKE/bin/nhs" /tmp/nhs && chmod 755 /tmp/nhs
ip link set lo up
unshare -n sleep 900 &
SLEEPER=$!
sleep 0.3
ip link add vh type veth peer name vs
ip link set vs netns $SLEEPER
ip addr add 10.200.0.1/24 dev vh
ip -6 addr add fd20::1/64 dev vh nodad
ip link set vh up
# LINK shapes what flows toward the sandbox (downloads, and one way of every round trip),
# e.g. LINK="delay 10ms rate 1gbit limit 100000". Empty: an unshaped veth.
if [ -n "${LINK:-}" ]; then tc qdisc add dev vh root netem $LINK; echo "INFO link: netem $LINK on the upstream side"; fi
nsenter -t $SLEEPER -n sh -c '
  ip link set lo up
  ip addr add 10.200.0.2/24 dev vs
  ip -6 addr add fd20::2/64 dev vs nodad
  ip link set vs up
  ip route add default via 10.200.0.1
  ip -6 route add default via fd20::1'
/tmp/nhs upstream 10.200.0.1:443 10.200.0.1:25 "[fd20::1]:443" 2>/dev/null &
UPSTREAM=$!
python3 -I "$HERE/udp.py" serve 10.200.0.1 443 upstream-quic &
UDPUP=$!
sleep 0.5

B=/tmp/bundle
mkdir -p $B
python3 -I - "$B/config.json" "$SLEEPER" "$HERE" "$SPIKE" "$WHAT" <<'EOF'
import json, os, sys
path, sleeper, here, spike, what = sys.argv[1:6]
caps = ["CAP_CHOWN", "CAP_DAC_OVERRIDE", "CAP_FOWNER", "CAP_SETUID", "CAP_SETGID", "CAP_SETPCAP",
        "CAP_KILL", "CAP_NET_ADMIN", "CAP_NET_RAW", "CAP_NET_BIND_SERVICE"]
cmd = f"sh {here}/inside-net.sh {spike}/bin/nhs {here}/udp.py {what}"
spec = {
    "ociVersion": "1.0.0",
    "process": {"user": {"uid": 0, "gid": 0}, "args": ["/bin/sh", "-c", cmd],
                "env": ["PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                        "XTABLES_LOCKFILE=/tmp/xtables.lock", "BIG=524288000", "CONNS=" + os.environ.get("CONNS", "500"), "ROUNDS=" + os.environ.get("ROUNDS", "5")],
                "cwd": "/",
                "capabilities": {k: caps for k in ("bounding", "effective", "inheritable", "permitted")},
                "rlimits": [{"type": "RLIMIT_NOFILE", "hard": 4096, "soft": 4096}]},
    "root": {"path": "/", "readonly": True},
    "hostname": "nhs",
    "mounts": [{"destination": "/proc", "type": "proc", "source": "proc"},
               {"destination": "/dev", "type": "tmpfs", "source": "tmpfs"},
               {"destination": "/tmp", "type": "tmpfs", "source": "tmpfs"},
               {"destination": "/run", "type": "tmpfs", "source": "tmpfs"},
               {"destination": "/sys", "type": "sysfs", "source": "sysfs", "options": ["ro"]}],
    "linux": {"namespaces": [{"type": "pid"}, {"type": "ipc"}, {"type": "uts"}, {"type": "mount"},
                             {"type": "network", "path": f"/proc/{sleeper}/ns/net"}]},
}
json.dump(spec, open(path, "w"), indent=1)
EOF

set +e
"$RUNSC" --network=sandbox --net-raw --ignore-cgroups --root=/tmp/runsc-state run --bundle $B "nhs-$$"
rc=$?
"$RUNSC" --root=/tmp/runsc-state delete -force "nhs-$$" 2>/dev/null
kill $UPSTREAM $UDPUP $SLEEPER 2>/dev/null
wait 2>/dev/null
exit $rc
