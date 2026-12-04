#!/bin/sh
# Runs inside the gVisor sandbox that sandbox-net.sh starts (--network=sandbox, a real veth).
# The upstream is outside the sandbox at 10.200.0.1 / fd20::1.
#   inside-net.sh <nhs> <udp.py> mechanism|bench
set -u
NHS_SRC=$1; UDP=$2; WHAT=$3
W=/tmp/nhs-in; mkdir -p $W && cp "$NHS_SRC" $W/nhs && cp "$2" $W/udp.py && chmod 755 $W $W/nhs && chmod 644 $W/udp.py; NHS=$W/nhs; UDP=$W/udp.py
echo "INFO sandbox: $(uname -r), $(ip -4 addr show dev vs 2>/dev/null | awk '/inet /{print $2}') on vs"
if [ "$WHAT" = bench ]; then
  exec sh "$(dirname "$0")/bench.sh" "$NHS" 10.200.0.1 "${ROUNDS:-5}"
fi
IPT=iptables-legacy; IP6T=ip6tables-legacy; PIDS=""
setpriv --reuid=4000 --regid=4000 --clear-groups $NHS egress 3200 report 2>/dev/null & PIDS="$PIDS $!"
setpriv --reuid=4000 --regid=4000 --clear-groups $NHS egress 3202 splice 2>/dev/null & PIDS="$PIDS $!"
sleep 0.5
for T in $IPT $IP6T; do
  [ $T = $IPT ] && LO=127.0.0.0/8 || LO=::1/128
  $T -t nat -A OUTPUT -d $LO -j RETURN
  $T -t nat -A OUTPUT -m owner --gid-owner 3000 -p tcp -j REDIRECT --to-ports 3200
  $T -t nat -A OUTPUT -m owner --gid-owner 3002 -p tcp -j REDIRECT --to-ports 3202
  $T -A OUTPUT -m owner --gid-owner 3000 -p udp -j DROP
done
as() { g=$1; shift; setpriv --reuid=1000 --regid=$g --groups=1000 --no-new-privs "$@"; }
check() { case "$3" in *"$2"*) echo "PASS $1: $3" ;; *) echo "FAIL $1: expected '$2', got: $3" ;; esac; }
o=$(as 3000 $NHS whoami 10.200.0.1:443); check "veth: session redirected, SO_ORIGINAL_DST = the outside address" "orig=10.200.0.1:443" "$o"
o=$(as 1000 $NHS whoami 10.200.0.1:443); check "veth: person goes straight out" "PONG from=10.200.0.2" "$o"
o=$(as 3002 $NHS whoami 10.200.0.1:443); check "veth: splice egress reaches the outside upstream" "PONG from=10.200.0.2" "$o"
o=$(as 3000 $NHS whoami "[fd20::1]:443"); check "veth v6: session redirected, IP6T_SO_ORIGINAL_DST" "orig=[fd20::1]:443" "$o"
o=$(as 3002 $NHS whoami "[fd20::1]:443"); check "veth v6: splice reaches the outside upstream" "PONG from=[fd20::2]" "$o"
o=$(as 3000 python3 -I $UDP ask 10.200.0.1 443); check "veth: session UDP (QUIC) dropped" "TIMEOUT" "$o"
o=$(as 1000 python3 -I $UDP ask 10.200.0.1 443); check "veth: person UDP passes" "upstream-quic" "$o"
kill $PIDS 2>/dev/null; wait 2>/dev/null
