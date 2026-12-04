#!/bin/sh
# Network hold spike: throughput and per-connection cost, direct vs through a REDIRECT to a
# splicing egress stub. Runs as root inside a fresh network namespace (gVisor or native).
#
#   bench.sh <nhs binary> [upstream ip|local] [rounds]
#
# "local": the upstream is inside the same namespace on 10.99.0.1 (loopback path).
# An address: the upstream is outside, across a veth (sandbox-net.sh sets that up).
# Prints "RESULT <path> <test> <value> <unit>" lines.
set -u
NHS_SRC=$1
UP=${2:-local}
ROUNDS=${3:-3}
BIG=${BIG:-524288000}   # 500 MB, the §6.1 download budget
CONNS=${CONNS:-500}
W=/tmp/nhs-bench
mkdir -p $W && cp "$NHS_SRC" $W/nhs && chmod 755 $W $W/nhs
NHS=$W/nhs
IPT=iptables-legacy
PIDS=""
ip link set lo up 2>/dev/null
if [ "$UP" = local ]; then
  ip addr add 10.99.0.1/32 dev lo
  $NHS upstream 10.99.0.1:443 2>/dev/null & PIDS="$PIDS $!"
  UP=10.99.0.1
fi
setpriv --reuid=4000 --regid=4000 --clear-groups $NHS egress 3202 splice 2>/dev/null & PIDS="$PIDS $!"
sleep 1
$IPT -t nat -A OUTPUT -d 127.0.0.0/8 -j RETURN
$IPT -t nat -A OUTPUT -m owner --gid-owner 3002 -p tcp -j REDIRECT --to-ports 3202
$IPT -A OUTPUT -m owner --gid-owner 3002 -p udp -j DROP

as() { g=$1; shift; setpriv --reuid=1000 --regid=$g --groups=1000 --no-new-privs "$@"; }
for r in $(seq 1 "$ROUNDS"); do
  for path in direct:1000 held:3002; do
    name=${path%%:*}; gid=${path##*:}
    v=$(as $gid $NHS src $UP:443 $BIG | sed -n 's/.*MBps=\([0-9.]*\).*/\1/p'); echo "RESULT $name download_500MB $v MB/s"
    v=$(as $gid $NHS sink $UP:443 $BIG | sed -n 's/.*MBps=\([0-9.]*\).*/\1/p'); echo "RESULT $name upload_500MB $v MB/s"
    v=$(as $gid $NHS ping $UP:443 $CONNS | sed -n 's/.*per_conn_us=\([0-9]*\).*/\1/p'); echo "RESULT $name connect_roundtrip $v us"
  done
done
rss() { for p in $(pgrep -f "nhs egress 3202"); do awk '/VmRSS/{print $2}' /proc/$p/status; done | tail -1; }
echo "RESULT egress rss_after_run $(rss) kB"
as 3002 $NHS open $UP:443 200 4 >/dev/null & sleep 2.5
echo "RESULT egress rss_200_open $(rss) kB"; wait $!
kill $PIDS 2>/dev/null; wait 2>/dev/null
