#!/bin/sh
# Network hold spike: the §2.1 mechanism checks. Runs as root inside a fresh network namespace,
# either gVisor's netstack (run-gvisor.sh) or the host kernel's (run-native.sh). Prints one
# "PASS|FAIL|INFO <check>: <what was seen>" line per check.
#
#   mechanism.sh <nhs binary> <udp.py>
#
# Layout (mirrors the design with small numbers):
#   10.99.0.1 and fd99::1      "the internet": the upstream test server, on lo
#   gid 1000                   the person (labib): never redirected
#   gid 3000..3003             agent session gids (labib-n00..n03), each redirected to port 3200+i
#   uid/gid 4000               labib-net, runs the egress stub
#   127.0.0.1:7443             the core's gateway: loopback passes
#   gid 3003                   its egress port (3203) has nobody listening: "egress dead"
set -u
NHS_SRC=$1
UDP_SRC=$2
W=/tmp/nhs-spike
mkdir -p $W && cp "$NHS_SRC" $W/nhs && cp "$UDP_SRC" $W/udp.py && chmod 755 $W $W/nhs && chmod 644 $W/udp.py
NHS=$W/nhs
IPT=iptables-legacy
IP6T=ip6tables-legacy

ip link set lo up 2>/dev/null
ip addr add 10.99.0.1/32 dev lo
ip -6 addr add fd99::1/128 dev lo 2>/dev/null || echo "INFO ipv6: could not add fd99::1"

PIDS=""
$NHS upstream 10.99.0.1:443 10.99.0.1:25 127.0.0.1:7443 "[fd99::1]:443" 2>/dev/null & PIDS="$PIDS $!"
setpriv --reuid=4000 --regid=4000 --clear-groups $NHS egress 3200-3201 report 2>/dev/null & PIDS="$PIDS $!"
setpriv --reuid=4000 --regid=4000 --clear-groups $NHS egress 3202 splice 2>/dev/null & PIDS="$PIDS $!"
python3 -I $W/udp.py serve 10.99.0.1 53 upstream-dns & PIDS="$PIDS $!"
python3 -I $W/udp.py serve 10.99.0.1 443 upstream-quic & PIDS="$PIDS $!"
setpriv --reuid=4000 --regid=4000 --clear-groups python3 -I $W/udp.py serve 127.0.0.1 5353 egress-resolver & PIDS="$PIDS $!"
sleep 1

# --- rules ---------------------------------------------------------------------------------
rule() { out=$("$@" 2>&1) || echo "INFO rule-error ($*): $out"; }
for T in "$IPT" "$IP6T"; do
  if [ "$T" = "$IPT" ]; then LO=127.0.0.0/8; LO1=127.0.0.1; else LO=::1/128; LO1=::1; fi
  rule $T -t nat -A OUTPUT -d $LO -j RETURN
  for i in 0 1 2 3; do
    if [ "$T" = "$IP6T" ] && [ $i = 3 ]; then continue; fi
    rule $T -t nat -A OUTPUT -m owner --gid-owner 300$i -p tcp -j REDIRECT --to-ports 320$i
  done
  rule $T -t nat -A OUTPUT -m owner --gid-owner 3000 -p udp --dport 53 -j REDIRECT --to-ports 5353
  for i in 0 1 2 3; do
    rule $T -A OUTPUT -m owner --gid-owner 300$i -p tcp -d $LO1 --dport 320$i -j ACCEPT
    rule $T -A OUTPUT -m owner --gid-owner 300$i -p tcp -d $LO1 --dport 3200:3263 -j REJECT --reject-with tcp-reset
  done
  rule $T -A OUTPUT -m owner --gid-owner 3000 -p udp -d $LO1 --dport 5353 -j ACCEPT
  for i in 0 1 2 3; do
    rule $T -A OUTPUT -m owner --gid-owner 300$i -p tcp -d $LO -j ACCEPT   # loopback passes (7443...)
    rule $T -A OUTPUT -m owner --gid-owner 300$i -p udp -j REJECT              # UDP fails at once (QUIC falls back)
    rule $T -A OUTPUT -m owner --gid-owner 300$i -j DROP                    # the rest: ICMP, raw
  done
done
# gid 3003 over IPv6: no redirect, a fast reset instead (the design's IPv6 fallback)
rule $IP6T -I OUTPUT 1 -m owner --gid-owner 3003 -p tcp -j REJECT --reject-with tcp-reset
# gid 3001 gets a uid match too, to see the uid matcher (uid 1001 only)
rule $IPT -t nat -I OUTPUT 2 -m owner --uid-owner 1001 -p tcp -j REDIRECT --to-ports 3201

as() { # as <uid> <gid> <supplementary groups or -> cmd...
  u=$1; g=$2; s=$3; shift 3
  if [ "$s" = "-" ]; then setpriv --reuid=$u --regid=$g --clear-groups --no-new-privs "$@"
  else setpriv --reuid=$u --regid=$g --groups=$s --no-new-privs "$@"; fi
}
check() { # check <name> <expected substring, or a|b for either> <output>
  old=$IFS; IFS='|'; set -f
  for want in $2; do
    case "$3" in *"$want"*) IFS=$old; set +f; echo "PASS $1: $3"; return ;; esac
  done
  IFS=$old; set +f
  echo "FAIL $1: expected '$2', got: $3"
}

o=$(as 1000 3000 1000 $NHS whoami 10.99.0.1:443); check "gid-owner redirect, v4 (session gid 3000 to 10.99.0.1:443)" "orig=10.99.0.1:443" "$o"
check "SO_ORIGINAL_DST v4" "port=3200 orig=10.99.0.1:443" "$o"
o=$(as 1000 3000 1000 $NHS whoami 10.99.0.1:25); check "SO_ORIGINAL_DST keeps the port (SMTP 25)" "orig=10.99.0.1:25" "$o"
o=$(as 1000 3001 1000 $NHS whoami 10.99.0.1:443); check "per-gid port (gid 3001 arrives on 3201)" "port=3201" "$o"
o=$(as 1000 1000 - $NHS whoami 10.99.0.1:443); check "person (gid 1000) not redirected" "PONG" "$o"
o=$(as 1000 1000 3000 $NHS whoami 10.99.0.1:443); echo "INFO supplementary-only: egid 1000 with 3000 as a supplementary group: $o"
o=$(as 1001 1000 - $NHS whoami 10.99.0.1:443); check "uid-owner redirect (uid 1001)" "port=3201" "$o"
o=$(as 999 999 - $NHS whoami 10.99.0.1:443); check "labib-core-like uid not redirected" "PONG" "$o"
o=$(as 1000 3000 1000 $NHS whoami 127.0.0.1:7443); check "loopback passes for a session (core gateway 7443)" "PONG" "$o"
o=$(as 1000 3001 1000 $NHS whoami 127.0.0.1:3200); check "gid 3001 can't borrow gid 3000's port 3200" "CONNECT-ERR" "$o"
o=$(as 1000 3000 1000 $NHS whoami 127.0.0.1:3200); check "gid 3000 reaches its own port directly (explicit CONNECT path)" "EGRESS port=3200" "$o"
o=$(as 1000 3003 1000 $NHS whoami 10.99.0.1:443); check "egress dead: connection refused (fail closed)" "CONNECT-ERR" "$o"
o=$(as 1000 3002 1000 $NHS whoami 10.99.0.1:443); check "splice: egress connects to the original dst" "PONG from=" "$o"
check "splice: upstream sees the egress, not the program" "at=10.99.0.1:443" "$o"

o=$(as 1000 3000 1000 python3 -I $W/udp.py ask 10.99.0.1 53); check "UDP 53 from a session goes to the egress resolver" "egress-resolver" "$o"
o=$(as 1000 3000 1000 python3 -I $W/udp.py ask 10.99.0.1 443); check "UDP 443 (QUIC) from a session dropped" "TIMEOUT|ERR 1 " "$o"
o=$(as 1000 3000 1000 python3 -I $W/udp.py cask 10.99.0.1 443); check "connected UDP (QUIC) from a session refused at once" "ERR 111|ERR 1 " "$o"
o=$(as 1000 3001 1000 python3 -I $W/udp.py ask 10.99.0.1 53); check "UDP 53 from a session without the DNS redirect dropped" "TIMEOUT|ERR 1 " "$o"
o=$(as 1000 1000 - python3 -I $W/udp.py ask 10.99.0.1 443); check "UDP from the person passes" "upstream-quic" "$o"
icmp() { # Linux refuses unprivileged ICMP sockets unless ping_group_range allows (a userns can't set it)
  case "$3" in *"ERR 13"*) echo "INFO $1: not testable here, ICMP sockets refused by ping_group_range: $3" ;; *) check "$1" "$2" "$3" ;; esac
}
o=$(as 1000 3000 1000 python3 -I $W/udp.py ping 10.99.0.1); icmp "ICMP from a session dropped (catch-all DROP)" "TIMEOUT|ERR 1 " "$o"
o=$(as 1000 1000 - python3 -I $W/udp.py ping 10.99.0.1); icmp "ICMP from the person passes" "ICMP-REPLY" "$o"

o=$(as 1000 3000 1000 $NHS whoami "[fd99::1]:443"); check "gid-owner redirect + IP6T_SO_ORIGINAL_DST, v6" "orig=[fd99::1]:443" "$o"
o=$(as 1000 3003 1000 $NHS whoami "[fd99::1]:443"); check "v6 REJECT tcp-reset for a session gid" "CONNECT-ERR" "$o"
o=$(as 1000 1000 - $NHS whoami "[fd99::1]:443"); check "person v6 not redirected" "PONG" "$o"

o=$(as 1000 3000 1000 env XTABLES_LOCKFILE=/tmp/session.lock $IPT -t nat -F 2>&1); echo "INFO a session tries iptables -t nat -F: $o"
o=$(as 1000 3000 1000 $NHS whoami 10.99.0.1:443); check "rules still in force after the session's flush attempt" "port=3200" "$o"
o=$(as 1000 3000 1000 setpriv --regid=1000 --keep-groups true 2>&1); check "a session can't leave its gid" "not permitted" "$o"

o=$(as 1000 3000 1000 sh -c "$NHS whoami 10.99.0.1:443 & wait"); check "children inherit the gid" "port=3200" "$o"

echo "INFO nat OUTPUT as the kernel reports it:"; $IPT -t nat -L OUTPUT -n -v 2>&1 | sed 's/^/INFO   /'

kill $PIDS 2>/dev/null; wait 2>/dev/null
