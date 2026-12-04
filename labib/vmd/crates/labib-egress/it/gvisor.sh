#!/bin/bash
# The two host1 findings of 2026-12-04, measured under rootless gVisor with no root and no Docker: the start self-test
# against gVisor's lost REDIRECTed connects, and a held download against the person's own. The real labib-egress and the
# image's rules, as in run.sh; nothing leaves the sandbox (--network=none, upstreams on loopback).
#
#   labib/vmd/crates/labib-egress/it/gvisor.sh <runsc> selftest [rounds]   the old self-test (64 at once, one try)
#                                                                           against the new (8 at a time, 3 tries)
#   labib/vmd/crates/labib-egress/it/gvisor.sh <runsc> bench               50 MB, the person and a session, median of 5
#
# Pin it to one CPU to match a 1-vCPU computer: taskset -c 1 labib/vmd/crates/labib-egress/it/gvisor.sh ...
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../../../.." && pwd)
E=$ROOT/labib/vmd/target/release/labib-egress
if [ "${1:-}" != --inside ]; then
  RUNSC=$1; shift
  (cd "$ROOT/labib/vmd" && PATH=$HOME/.cargo/bin:$PATH cargo build --locked --release -p labib-egress >/dev/null)
  STATE=$(mktemp -d); trap 'rm -rf "$STATE"' EXIT
  "$RUNSC" --rootless --network=none --net-raw --root="$STATE" do -- /bin/bash "$0" --inside "$@"
  exit
fi
shift
export XTABLES_LOCKFILE=/tmp/xtables.lock
ip link set lo up 2>/dev/null || true
ip addr add 192.0.2.1/32 dev lo; ip addr add 10.99.0.1/32 dev lo
sh "$ROOT/labib/images/computer/labib-net-rules" apply 3200 $(seq 3000 3063) >/dev/null
"$E" serve --dns-upstream 127.0.0.1:53 --core /tmp/none.sock >/tmp/egress.log 2>&1 &
for _ in $(seq 50); do curl -fsS --max-time 1 http://127.0.0.1:3199/health >/dev/null 2>&1 && break; sleep 0.1; done

selftest() { # selftest <batch> <tries>: one run of the 64 session-group probes, as labib-computer runs them
  local t n g pids="" s; t=$(mktemp -d); s=$(date +%s%N)
  for n in $(seq 0 63); do
    g=$(printf 'labib-n%02d' "$n")
    timeout 60 setpriv --reuid=1000 --regid=$((3000 + n)) --groups=1000 "$E" probe --want "$g" --tries "$2" >"$t/$g" 2>&1 &
    pids="$pids $!"
    if [ $(( (n + 1) % $1 )) = 0 ]; then wait $pids; pids=""; fi
  done
  [ -z "$pids" ] || wait $pids
  echo "batch=$1 tries=$2: failed_groups=$(grep -L ': ok' "$t"/* | wc -l) retried_groups=$(grep -l 'ok (' "$t"/* | wc -l) time=$(( ($(date +%s%N) - s) / 1000000 ))ms"
  rm -rf "$t"
}

case "${1:-}" in
  selftest)
    for _ in $(seq "${2:-8}"); do selftest 64 1; selftest 8 3; done ;;
  bench)
    # a fast upstream: every GET gets 50 MB by sendfile
    python3 -I -c '
import os, socket, threading
size = 50 << 20; path = "/tmp/blob"
with open(path, "wb") as f: f.write(os.urandom(1 << 20) * 50)
def serve(c):
    try:
        b = b""
        while b"\r\n\r\n" not in b:
            d = c.recv(4096)
            if not d: return
            b += d
        c.sendall(b"HTTP/1.1 200 OK\r\ncontent-length: %d\r\nconnection: close\r\n\r\n" % size)
        with open(path, "rb") as f:
            off = 0
            while off < size: off += os.sendfile(c.fileno(), f.fileno(), off, size - off)
    finally: c.close()
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("10.99.0.1", 8080)); s.listen(64)
while True:
    c, _ = s.accept(); threading.Thread(target=serve, args=(c,), daemon=True).start()
' &
    sleep 2
    dl() { setpriv --reuid=1000 --regid="$1" --groups=1000 curl -s -o /dev/null -w '%{speed_download}\n' http://10.99.0.1:8080/; }
    med() { sort -n | awk '{a[NR]=$1} END{printf "%.1f", a[int((NR+1)/2)]/1e6}'; }
    p=$(for _ in 1 2 3 4 5; do dl 1000; done | med)
    h=$(for _ in 1 2 3 4 5; do dl 3003; done | med)
    echo "person $p MB/s, session through the egress $h MB/s, held/person $(awk "BEGIN{printf \"%.0f\", 100*$h/$p}")%" ;;
  *) echo "usage: gvisor.sh <runsc> selftest [rounds] | bench" >&2; exit 2 ;;
esac
