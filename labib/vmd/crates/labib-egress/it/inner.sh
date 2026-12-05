#!/bin/sh
# The egress integration test's body (§7 step 3), run by run.sh as root of a fresh user + network + mount namespace
# (unshare -rn --map-auto -m): no root on the machine, no gVisor. Prints "PASS|FAIL|INFO <check>: <what was seen>".
#
#   inner.sh <egress binary> <this folder> <repository root> <out folder>
#
# Layout: 10.99.0.1 is "the internet" (SMTP sinks on 25 and 587, a fake GitHub on 80, a TLS sink on 443, a resolver on
# 53, an SSH stand-in on 22, an idle server on 8080); session groups 3000..3063 (labib-n00..n63) go to ports 3200..3263;
# uid 1000 / gid 1000 is the person (labib); uid 999 is the core (labib-core); uid/gid 4000 is labib-net, running the
# egress; the core's side is fake-core.ts (the real gate and the real egress socket server).
# The first part runs the egress with level 2 off (phase 2's checks); then level 2 goes on: the TLS sink gives 443 to a
# fake GitHub and Gmail over HTTPS (upstream.mjs, HTTP/2 and HTTP/1.1, real git smart HTTP) with a certificate from the
# test's own authority, which the egress is told to trust upstream (--upstream-roots).
set -u
EGRESS_SRC=$1; IT=$2; ROOT=$3; OUT=$4
W=/var/tmp/labib-it
mkdir -p $W/out && chmod 755 $W $W/out
cp "$EGRESS_SRC" $W/labib-egress && cp "$IT/client.py" "$IT/servers.py" $W/ && cp "$ROOT/labib/images/computer/labib-net-rules" $W/
chmod 755 $W/labib-egress $W/labib-net-rules && chmod 644 $W/client.py $W/servers.py
export XTABLES_LOCKFILE=/var/tmp/xtables.lock
CANARY="CANARY-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
PIDS=""
FAILS=0

# the names the programs use all point at the test's internet
printf '127.0.0.1 localhost\n::1 localhost\n10.99.0.1 api.github.com github.com gmail.googleapis.com hooks.slack.com api.anthropic.com\n' > $W/hosts
mount --bind $W/hosts /etc/hosts

ip link set lo up
ip addr add 10.99.0.1/32 dev lo
ip addr add 192.0.2.1/32 dev lo   # the canary's address: routable here, so only the redirect decides who answers it
ip -6 addr add fd99::1/128 dev lo 2>/dev/null || echo "INFO ipv6: could not add fd99::1"

check() { # check <name> <expected substring, a|b for either> <output>
  old=$IFS; IFS='|'; set -f
  for want in $2; do
    case "$3" in *"$want"*) IFS=$old; set +f; echo "PASS $1: $(printf %s "$3" | head -c 300 | tr '\n' ' ')"; return ;; esac
  done
  IFS=$old; set +f
  echo "FAIL $1: expected '$2', got: $(printf %s "$3" | head -c 600 | tr '\n' ' ')"; FAILS=$((FAILS + 1))
}
same() { # same <name> <expected> <actual>
  if [ "$2" = "$3" ]; then echo "PASS $1: $3"; else echo "FAIL $1: expected $2, got $3"; FAILS=$((FAILS + 1)); fi
}
as_session() { n=$1; shift; setpriv --reuid=1000 --regid=$((3000 + n)) --groups=1000 --no-new-privs "$@"; }
as_person() { setpriv --reuid=1000 --regid=1000 --clear-groups --no-new-privs "$@"; }
as_core() { setpriv --reuid=999 --regid=999 --clear-groups --no-new-privs "$@"; }
count() { if [ -f "$1" ]; then wc -l < "$1" | tr -d ' '; else echo 0; fi; }
cards() { count $W/out/cards.jsonl; }
mode() { echo "$1" > $W/out/mode; }

# --- the internet ---------------------------------------------------------------------------------------------------
for p in 25 587; do python3 -I $W/servers.py smtp $p $W/out & PIDS="$PIDS $!"; done
python3 -I $W/servers.py github $W/out & PIDS="$PIDS $!"
python3 -I $W/servers.py tls $W/out 10.99.0.1 & TLS_SINK=$!
python3 -I $W/servers.py ssh $W/out & PIDS="$PIDS $!"
python3 -I $W/servers.py dns & PIDS="$PIDS $!"
python3 -I $W/servers.py idle & PIDS="$PIDS $!"

# --- the core's side -------------------------------------------------------------------------------------------------
mode go
start_core() {
  # node itself (with tsx's loader), so the PID is the core's own and killing it stops it
  ( cd "$ROOT/apps/headless" && exec node --import tsx "$IT/fake-core.ts" $W/out $W/egress.sock 4000 $W/net ) >>$W/out/core.out 2>&1 &
  CORE=$!
  for _ in $(seq 100); do [ -S $W/egress.sock ] && break; sleep 0.1; done
}
start_core

# --- the rules and the egress ----------------------------------------------------------------------------------------
if out=$($W/labib-net-rules apply 3200 $(seq 3000 3063) 2>&1); then echo "PASS the rules are written for 64 groups (iptables-legacy-restore)"
else echo "FAIL the rules: $out"; FAILS=$((FAILS + 1)); fi
start_egress() { # start_egress [--ca-dir <dir> ...]: level 2 off unless told where its certificate goes
  extra=${*:-"--ca-dir none"}
  setpriv --reuid=4000 --regid=4000 --clear-groups --no-new-privs $W/labib-egress serve --dns-upstream 10.99.0.1:53 \
    --core $W/egress.sock --answer-timeout-ms 8000 $extra >>$W/out/egress.log 2>&1 &
  EGRESS=$!
  for _ in $(seq 100); do curl -s -o /dev/null http://127.0.0.1:3199/health && break; sleep 0.05; done
}
start_egress
for _ in $(seq 100); do curl -s http://127.0.0.1:3199/health | grep -q '"core":true' && break; sleep 0.05; done
check "health: up, and the core is there to ask" '"core":true' "$(curl -s http://127.0.0.1:3199/health)"

# --- the start's self-test --------------------------------------------------------------------------------------------
ok=0; bad=""
for n in $(seq 0 63); do
  g=$(printf 'labib-n%02d' $n)
  o=$(as_session $n $W/labib-egress probe --want $g 2>&1) && ok=$((ok + 1)) || bad="$bad $g: $o;"
done
same "self-test: every one of the 64 groups reaches its own port, its DNS the resolver, its UDP refused" 64 "$ok"
[ -n "$bad" ] && echo "INFO self-test failures:$bad"
check "self-test: the person's traffic is never redirected" "probe none: ok" "$(as_person $W/labib-egress probe --want none --timeout-ms 500 2>&1)"
check "self-test: the core's traffic is never redirected" "probe none: ok" "$(as_core $W/labib-egress probe --want none --timeout-ms 500 2>&1)"
check "self-test: a session can't use another session's port" "Connection refused|Couldn't connect|(7)" "$(as_session 1 curl -sS -m 3 -x http://127.0.0.1:3200 http://api.github.com/ 2>&1)"
check "self-test: the person can't use a session's port" "Connection refused|Couldn't connect|(7)" "$(as_person curl -sS -m 3 -x http://127.0.0.1:3200 http://api.github.com/ 2>&1)"

# --- SMTP: Undo, then go ----------------------------------------------------------------------------------------------
mode undo
c0=$(cards)
o=$(as_session 1 python3 -I $W/client.py smtp 10.99.0.1 587 "$CANARY")
check "SMTP, Undo: the program is told why (554)" "REFUSED 554 5.7.1 Not done: the person pressed Undo" "$o"
same "SMTP, Undo: nothing reached the sink" 0 "$(count $W/out/smtp.587)"
sleep 0.2; same "SMTP, Undo: one card" $((c0 + 2)) "$(cards)"   # pending + settled
check "SMTP, Undo: the card is SMTP · send email, held at the network" '"tools":["net: smtp"],"labels":["SMTP · send email (10.99.0.1)"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
o=$(as_session 1 python3 -I $W/client.py smtp 10.99.0.1 587 "$CANARY")
check "SMTP, tried again within the minute: refused at once, no new card" "REFUSED 554" "$o"
same "SMTP, tried again: still no card" $((c0 + 2)) "$(cards)"
mode go
o=$(as_session 2 python3 -I $W/client.py smtp 10.99.0.1 587 "$CANARY")
check "SMTP, go: sent after the countdown" "SENT" "$o"
same "SMTP, go: exactly one delivery" 1 "$(count $W/out/smtp.587)"

# --- a fake GitHub over plain HTTP: Undo, go, reads ---------------------------------------------------------------------
mode undo
o=$(as_session 3 curl -s -i -m 20 -X POST http://api.github.com/repos/acme/site/issues -H "Authorization: token $CANARY" -d "{\"title\":\"$CANARY\"}")
check "GitHub, Undo: 403" "HTTP/1.1 403 Forbidden" "$o"
check "GitHub, Undo: Labib-Outward: undone" "Labib-Outward: undone" "$o"
check "GitHub, Undo: the agent reads why" '{"error":{"code":"labib_undo","message":"Not done: the person pressed Undo during the countdown, so GitHub · create issue (acme/site) did not run (post).' "$o"
same "GitHub, Undo: nothing delivered" 0 "$(count $W/out/github.log)"
o=$(as_session 3 curl -s -i -m 20 -X POST http://github.com/acme/site.git/git-receive-pack -H 'content-type: application/x-git-receive-pack-request' --data-binary "0000$CANARY")
check "git push over HTTP, Undo: refused with Labib's words" "Labib-Outward: undone" "$o"
same "git push, Undo: nothing delivered" 0 "$(count $W/out/github.log)"
mode go
o=$(as_session 4 curl -s -i -m 20 -X POST http://api.github.com/repos/acme/site/issues -d '{"title":"x"}')
check "GitHub, go: the service answers" "HTTP/1.0 201|HTTP/1.1 201" "$o"
same "GitHub, go: exactly one delivery" 1 "$(count $W/out/github.log)"
c0=$(cards)
o=$(as_session 5 curl -s -m 10 http://api.github.com/repos/acme/site/issues)
check "GitHub GET passes" "[]" "$o"
o=$(as_session 5 curl -s -m 10 -X POST http://github.com/acme/site.git/git-upload-pack --data-binary 0000)
check "git-upload-pack (clone, fetch) passes" '{"ok":true}' "$o"
same "GET and upload-pack: no card" "$c0" "$(cards)"

# --- TLS, held whole by its server name ---------------------------------------------------------------------------------
mode undo
o=$(as_session 6 python3 -I $W/client.py tls hooks.slack.com 443 hooks.slack.com)
check "TLS to hooks.slack.com, Undo: reset" "RESET" "$o"
same "TLS, Undo: nothing reached the server" 0 "$(count $W/out/tls.log)"
mode go
o=$(as_session 7 python3 -I $W/client.py tls hooks.slack.com 443 hooks.slack.com)
same "TLS, go: the ClientHello reaches the server once, as sent" "hello sni=hooks.slack.com" "$(cat $W/out/tls.log 2>/dev/null)"
c0=$(cards)
o=$(as_session 7 python3 -I $W/client.py tls api.github.com 443 api.github.com)
same "TLS to a host the rules don't hold: no card" "$c0" "$(cards)"

# --- the explicit proxy -------------------------------------------------------------------------------------------------
mode undo
o=$(as_session 8 curl -s -i -m 20 -x http://127.0.0.1:3208 -X POST http://api.github.com/repos/acme/proxy/issues -d '{}')
check "proxy, plain request, Undo: 403" "Labib-Outward: undone" "$o"
o=$(as_session 8 curl -sS -m 20 -x http://127.0.0.1:3208 -k https://hooks.slack.com/services/x 2>&1)
check "proxy, CONNECT, Undo: the tunnel is refused with 403" "403" "$o"
c0=$(cards); s0=$(count $W/out/smtp.25)
o=$(printf 'CONNECT api.anthropic.com:25 HTTP/1.1\r\n\r\nQUIT\r\n' | as_session 8 timeout 5 python3 -I -c '
import socket,sys
s=socket.create_connection(("127.0.0.1",3208)); s.sendall(sys.stdin.buffer.read()); s.settimeout(3)
b=b""
try:
    while True:
        d=s.recv(4096)
        if not d: break
        b+=d
except OSError: pass
print(b.decode(errors="replace"))')
check "never-touch wins: CONNECT api.anthropic.com:25 passes at once (SMTP's port rule would hold it)" "200 Connection Established|220 sink" "$o"
same "never-touch: no card" "$c0" "$(cards)"

# --- the egress's resolver ------------------------------------------------------------------------------------------------
check "DNS from a session goes to the egress's resolver and on upstream" "ANSWERS 1 10.99.0.1" "$(as_session 9 python3 -I $W/client.py dns 10.99.0.1 mail.example.test 1)"
check "DNS: HTTPS records are stripped (no Encrypted Client Hello)" "ANSWERS 0" "$(as_session 9 python3 -I $W/client.py dns 10.99.0.1 mail.example.test 65)"
check "DNS: the person's HTTPS query is not touched" "ANSWERS 1" "$(as_person python3 -I $W/client.py dns 10.99.0.1 mail.example.test 65)"
mode undo
o=$(as_session 9 python3 -I $W/client.py smtp 10.99.0.1 25 "$CANARY")
check "SMTP to an address the session looked up: the card names the server" '"labels":["SMTP · send email (mail.example.test)"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
check "UDP other than DNS (QUIC) from a session: refused at once" "ERR 111|ERR 1 " "$(as_session 9 python3 -I $W/client.py udp 10.99.0.1 443)"

# --- IPv6 -------------------------------------------------------------------------------------------------------------
if ip -6 addr show dev lo | grep -q fd99::1; then
  check "IPv6: a session's request is redirected and passes" "[]" "$(as_session 10 curl -s -m 10 -g 'http://[fd99::1]/repos/acme/site')"
fi

# --- the person and the core are never held ------------------------------------------------------------------------------
c0=$(cards); g0=$(count $W/out/github.log)
o=$(as_person curl -s -i -m 10 -X POST http://api.github.com/repos/acme/site/issues -d '{}')
check "the person's POST goes straight out (no card)" "201" "$o"
o=$(as_core curl -s -i -m 10 -X POST http://api.github.com/repos/acme/site/issues -d '{}')
check "the core's POST goes straight out (no card)" "201" "$o"
same "the person and the core: no card" "$c0" "$(cards)"
same "the person and the core: both delivered" $((g0 + 2)) "$(count $W/out/github.log)"

# --- memory at 200 open connections ---------------------------------------------------------------------------------------
rss0=$(awk '/VmRSS/{print $2}' /proc/$EGRESS/status)
as_session 11 python3 -I $W/client.py idle 10.99.0.1 8080 200 4 > $W/out/idle.out &
IDLE=$!
sleep 2.5
rss=$(awk '/VmRSS/{print $2}' /proc/$EGRESS/status)
open=$(curl -s http://127.0.0.1:3199/health)
wait $IDLE
echo "INFO egress memory: ${rss0} kB idle, ${rss} kB with 200 open connections ($open)"
[ "$rss" -lt 51200 ] && echo "PASS memory under 50 MB at 200 connections: ${rss} kB" || { echo "FAIL memory at 200 connections: ${rss} kB"; FAILS=$((FAILS + 1)); }

# --- Labib down never means open --------------------------------------------------------------------------------------------
kill -9 $EGRESS; wait $EGRESS 2>/dev/null
o=$(as_session 12 curl -sS -m 5 http://api.github.com/repos/acme/site 2>&1)
check "the egress killed: a session's connections are refused" "Connection refused|Couldn't connect|(7)" "$o"
check "the egress killed: its SMTP too" "ERR ConnectionRefusedError" "$(as_session 12 python3 -I $W/client.py smtp 10.99.0.1 587 x)"
check "the egress killed: the person's traffic carries on" "[]" "$(as_person curl -s -m 5 http://api.github.com/repos/acme/site)"
start_egress
for _ in $(seq 100); do curl -s http://127.0.0.1:3199/health | grep -q '"core":true' && break; sleep 0.05; done
kill -9 $CORE; wait $CORE 2>/dev/null
for _ in $(seq 100); do curl -s http://127.0.0.1:3199/health | grep -q '"core":false' && break; sleep 0.05; done
g0=$(count $W/out/github.log)
o=$(as_session 13 curl -s -i -m 20 -X POST http://api.github.com/repos/acme/site/issues -d '{}')
check "the core stopped: a held request is refused at once" "labib_unanswered" "$o"
same "the core stopped: nothing delivered" "$g0" "$(count $W/out/github.log)"
check "the core stopped: reads still pass" "[]" "$(as_session 13 curl -s -m 10 http://api.github.com/repos/acme/site)"
start_core
for _ in $(seq 100); do curl -s http://127.0.0.1:3199/health | grep -q '"core":true' && break; sleep 0.1; done
check "the core back: the egress reconnects by itself" '"core":true' "$(curl -s http://127.0.0.1:3199/health)"

# --- level 2: the listed services' HTTPS, read for what it does (§3.2, phase 3) ----------------------------------------
# the test's own authority for the fake services (never Labib's): the egress must verify them against it
mkdir -p $W/up $W/net $W/git $W/s $W/home && chown 4000:4000 $W/net && chmod 777 $W/s $W/home
( cd $W/up
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ca.key -out ca.pem -days 2 -subj /CN=it-upstream-ca \
    -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout leaf.key -out leaf.csr -subj /CN=it-upstream
  printf 'subjectAltName=DNS:github.com,DNS:api.github.com,DNS:gmail.googleapis.com\nextendedKeyUsage=serverAuth\n' > ext
  openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out leaf.pem -days 2 -extfile ext
  chmod 644 ca.pem ) >$W/out/openssl.out 2>&1
# a bare repository with one commit, which git http-backend serves (pushes included)
git init -q --bare -b main $W/git/acme/site.git && git -C $W/git/acme/site.git config http.receivepack true
git init -q -b main $W/seed && git -C $W/seed -c user.name=it -c user.email=it@example.test commit -q --allow-empty -m seed \
  && git -C $W/seed push -q $W/git/acme/site.git main
kill $TLS_SINK 2>/dev/null; wait $TLS_SINK 2>/dev/null
node "$IT/upstream.mjs" $W/out $W/up/leaf.key $W/up/leaf.pem $W/git >>$W/out/upstream.out 2>&1 & PIDS="$PIDS $!"
kill $EGRESS; wait $EGRESS 2>/dev/null
start_egress --ca-dir $W/net --upstream-roots $W/up/ca.pem
for _ in $(seq 100); do curl -s http://127.0.0.1:3199/health | grep -q '"core":true' && break; sleep 0.05; done
for _ in $(seq 100); do curl -s -m 1 -o /dev/null --cacert $W/up/ca.pem https://github.com/ && break; sleep 0.1; done
check "level 2: on" '"level2":true' "$(curl -s http://127.0.0.1:3199/health)"
check "level 2: the egress says so, and for how many hosts" "level 2: on for" "$(cat $W/out/egress.log)"

# its certificate: public files only, its own name list, a week at most
same "level 2: the folder holds the certificate and the bundle, and no key" "bundle.pem ca.pem|" "$(ls $W/net | tr '\n' ' ' | sed 's/ $//')|$(grep -l 'PRIVATE KEY' $W/net/* 2>/dev/null)"
same "level 2: both files are readable by anyone (0644), owned by labib-net" "644 4000 644 4000" "$(stat -c '%a %u' $W/net/bundle.pem $W/net/ca.pem | tr '\n' ' ' | sed 's/ $//')"
nc=$(openssl x509 -in $W/net/ca.pem -noout -ext nameConstraints,basicConstraints 2>&1)
check "level 2: the authority is limited to the listed hosts" "Permitted:" "$nc"
check "level 2: ... GitHub among them" "DNS:github.com" "$nc"
check "level 2: ... and no IP address at all" "IP:0.0.0.0/0.0.0.0" "$nc"
check "level 2: ... and signs no other authority" "pathlen:0" "$nc"
same "level 2: the authority lasts a week at most" "expires within 7 days" "$(openssl x509 -in $W/net/ca.pem -noout -checkend 604860 >/dev/null && echo 'lasts longer' || echo 'expires within 7 days')"
same "level 2: the bundle is the system's plus Labib's" "$(($(grep -c 'BEGIN CERTIFICATE' /etc/ssl/certs/ca-certificates.crt) + 1))" "$(grep -c 'BEGIN CERTIFICATE' $W/net/bundle.pem)"
check "level 2: an agent session is given the bundle and the git rewrites" "GIT_SSL_CAINFO=$W/net/bundle.pem" "$(cat $W/out/session.env)"

# a session with what the core gives an agent session where level 2 is on
l2() { n=$1; shift; as_session $n env -C $W/s $(cat $W/out/session.env) HOME=$W/home GIT_CONFIG_NOSYSTEM=1 "$@"; }
https_log() { count $W/out/https.log; }

mode undo
c0=$(cards)
o=$(l2 30 curl -s -m 10 -w ' %{http_version}' https://api.github.com/repos/acme/site/issues)
check "level 2, HTTP/2: a GET passes, no card" "[] 2" "$o"
o=$(l2 30 curl -s -m 10 --http1.1 -w ' %{http_version}' https://api.github.com/repos/acme/site/issues)
check "level 2, HTTP/1.1: a GET passes, no card" "[] 1.1" "$o"
o=$(l2 30 curl -s -m 10 -X POST https://api.github.com/graphql -d '{"query":"query { viewer { login } }"}')
check "level 2: a GraphQL query passes" "[]|ok" "$o"
same "level 2: reads make no card" "$c0" "$(cards)"
h0=$(https_log)
o=$(l2 31 curl -s -i -m 20 -X POST https://api.github.com/repos/acme/site/issues -H "Authorization: token $CANARY" -d "{\"title\":\"$CANARY\"}")
check "level 2, HTTP/2, Undo: 403" "HTTP/2 403" "$o"
check "level 2, Undo: labib-outward: undone" "labib-outward: undone" "$o"
check "level 2, Undo: the agent reads why" "Not done: the person pressed Undo during the countdown, so GitHub · create issue (acme/site) did not run" "$o"
check "level 2, Undo: the card names the issue's repository" '"labels":["GitHub · create issue (acme/site)"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
o=$(l2 32 curl -s -i -m 20 --http1.1 -X POST https://api.github.com/graphql -H "Authorization: bearer $CANARY" -d "{\"query\":\"mutation { addComment(input: {body: \\\"$CANARY\\\"}) { clientMutationId } }\"}")
check "level 2, HTTP/1.1, a GraphQL mutation, Undo: 403" "HTTP/1.1 403" "$o"
o=$(l2 33 curl -s -i -m 20 -X POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send -H "Authorization: Bearer $CANARY" -d "{\"raw\":\"$CANARY\"}")
check "level 2, Gmail send, Undo: 403" "labib-outward: undone" "$o"
o=$(l2 34 node -e 'fetch("https://api.github.com/repos/acme/site/issues",{method:"POST",body:"{}"}).then(r=>console.log(r.status,r.headers.get("labib-outward")),e=>console.log("ERR",e.cause?.code??e.message))')
check "level 2: node's fetch trusts Labib (NODE_EXTRA_CA_CERTS), Undo: 403" "403 undone" "$o"
o=$(l2 35 python3 -I -c '
import urllib.request, urllib.error
try:
    urllib.request.urlopen(urllib.request.Request("https://api.github.com/repos/acme/site/issues", data=b"{}", method="POST"), timeout=20)
    print("SENT")
except urllib.error.HTTPError as e:
    print(e.code, e.headers.get("labib-outward"))
except Exception as e:
    print("ERR", e)')
check "level 2: python's urllib trusts Labib (SSL_CERT_FILE), Undo: 403" "403 undone" "$o"
same "level 2, Undo: nothing reached the services" "$h0" "$(https_log)"

mode go
o=$(l2 36 curl -s -m 20 -X POST https://api.github.com/repos/acme/site/issues -d '{"title":"x"}' -w ' %{http_code}')
check "level 2, HTTP/2, go: the service answers" '{"ok":true} 201' "$o"
o=$(l2 36 curl -s -m 20 --http1.1 -X POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send -d '{"raw":"x"}' -w ' %{http_code}')
check "level 2, HTTP/1.1, Gmail send, go: sent" '{"ok":true} 201' "$o"
same "level 2, go: each delivered once, as sent" "POST api.github.com /repos/acme/site/issues h2.0|POST gmail.googleapis.com /gmail/v1/users/me/messages/send h1.1" "$(tail -2 $W/out/https.log | tr '\n' '|' | sed 's/|$//')"

# git over HTTPS: clone and fetch pass; a push is held, as is one to a git@ address (rewritten to HTTPS)
c0=$(cards)
o=$(l2 37 git clone -q https://github.com/acme/site.git $W/s/site 2>&1 && echo CLONED)
check "level 2: git clone passes" "CLONED" "$o"
check "level 2: git ls-remote of a git@ address goes over HTTPS and passes" "refs/heads/main" "$(l2 37 git ls-remote git@github.com:acme/site.git 2>&1)"
same "level 2: clone and ls-remote make no card" "$c0" "$(cards)"
l2 37 git -C $W/s/site -c user.name=it -c user.email=it@example.test commit -q --allow-empty -m "$CANARY"
mode undo
h0=$(https_log)
o=$(l2 37 git -C $W/s/site push origin main 2>&1)
check "level 2: git push, Undo: refused (403)" "403" "$o"
check "level 2: the push's card" '"labels":["GitHub · push commits (acme/site)"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
o=$(l2 38 git -C $W/s/site push git@github.com:acme/site.git main 2>&1)
check "level 2: a push to a git@ address is rewritten to HTTPS and held, Undo: 403" "403" "$o"
same "level 2: git push, Undo: nothing reached the repository" "$h0|$(git -C $W/git/acme/site.git rev-parse main)" "$(https_log)|$(git -C $W/seed rev-parse main)"
mode go
o=$(l2 39 git -C $W/s/site push origin main 2>&1 && echo PUSHED)
check "level 2: git push, go: pushed" "PUSHED" "$o"
same "level 2: git push, go: the repository has the commit" "$(git -c safe.directory='*' -C $W/s/site rev-parse main)" "$(git -C $W/git/acme/site.git rev-parse main)"

# one connection, one service; an authority other than the certificate's name is refused
check "level 2: a request for another host on the connection: 421" "421" "$(l2 39 curl -s -o /dev/null -m 10 --http1.1 -w '%{http_code}' https://github.com/ -H 'Host: api.github.com')"

# a program that refuses Labib's certificate: that destination falls back to level 1, held whole
mode go
o=$(as_session 40 curl -sS -m 10 --cacert $W/up/ca.pem https://github.com/ 2>&1)
check "level 2, fallback: a program that trusts only its own list refuses the certificate (curl: after the handshake)" "(60)|(35)|certificate" "$o"
for _ in $(seq 40); do grep -q ' fallback ' $W/out/egress.log && break; sleep 0.05; done
check "level 2, fallback: the egress says so (group and service only)" "fallback 3040 github|fallback labib-n40 github" "$(grep fallback $W/out/egress.log | tail -1)"
c0=$(cards)
o=$(as_session 40 curl -s -m 20 --cacert $W/up/ca.pem https://github.com/)
check "level 2, fallback: the next connection is held whole, then, after go, reaches the service as the program sent it" "[]" "$o"
check "level 2, fallback: its card is level 1's, the whole connection" '"labels":["GitHub · send request"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
same "level 2, fallback: one card" $((c0 + 2)) "$(cards)"
mode undo
o=$(as_session 40 curl -sS -m 20 --cacert $W/up/ca.pem https://github.com/x 2>&1)
check "level 2, fallback, Undo: the connection is reset" "(35)|(56)|reset" "$o"
o=$(as_session 41 curl -sS -m 10 -o /dev/null -w '%{http_code}' --cacert $W/net/ca.pem https://github.com/ 2>&1)
check "level 2, fallback: only for that session; another still has level 2" "200" "$o"

# what's left on port 22 to a git host is held whole
mode undo
as_session 42 python3 -I $W/client.py dns 10.99.0.1 github.com 1 >/dev/null
c0=$(cards)
o=$(as_session 42 python3 -I $W/client.py ssh 10.99.0.1 22)
check "SSH to github.com, Undo: closed before the server is reached" "RESET|CLOSED" "$o"
check "SSH: the card" '"labels":["Git over SSH · send request (github.com)"]' "$(grep pending $W/out/cards.jsonl | tail -1)"
same "SSH, Undo: nothing reached the server" 0 "$(count $W/out/ssh.log)"
mode go
o=$(as_session 43 python3 -I $W/client.py ssh 10.99.0.1 22)
check "SSH, go: the server answers" "SSH-2.0-sink" "$o"
same "SSH, go: reached once" 1 "$(count $W/out/ssh.log)"

# the person's own HTTPS is never read: they see the service's own certificate, and nothing is held
mode undo
c0=$(cards); h0=$(https_log)
check "level 2: the person's HTTPS reaches the service with the service's own certificate" "[]" "$(as_person curl -s -m 10 --cacert $W/up/ca.pem https://api.github.com/repos/acme/site)"
check "level 2: the person's POST goes straight out" "201" "$(as_person curl -s -m 10 -o /dev/null -w '%{http_code}' --cacert $W/up/ca.pem -X POST https://api.github.com/repos/acme/site/issues -d '{}')"
same "level 2: the person: no card, delivered" "$c0|$((h0 + 1))" "$(cards)|$(https_log)"
mode go

# --- the canary -------------------------------------------------------------------------------------------------------------
hits=$(grep -rl "$CANARY" $W/out/egress.log $W/out/core.log $W/out/cards.jsonl $W/out/core.out $W/out/session.env $W/net 2>/dev/null | tr '\n' ' ')
same "the canary (a token and a body, in plain HTTP, SMTP and level 2's HTTPS) is in no log, card, core output or certificate file" "" "$hits"
check "the canary did reach the service after go (so the check above had something to miss)" "$CANARY" "$(git -C $W/git/acme/site.git log -1 --format=%s main)"
check "the egress's log has holds, without hosts or paths" "hold " "$(cat $W/out/egress.log)"
leak=$(grep -E 'api\.github\.com|/repos/|acme|10\.99\.0\.1|mail\.example' $W/out/egress.log | head -3)
same "the egress's log names no host, path or repository" "" "$leak"

# --- the image's start script (labib/images/computer/labib-computer net) ---------------------------------------------------
# Its own users and groups by name, its own paths (/opt/labib, /run/labib, /var/log/labib), as a computer has them.
kill $EGRESS 2>/dev/null
{ echo 'root:x:0:0::/root:/bin/sh'; echo 'labib:x:1000:1000::/data/home:/bin/sh'; echo 'labib-core:x:999:999::/data/core:/usr/sbin/nologin'
  echo 'labib-net:x:4000:4000::/nonexistent:/usr/sbin/nologin'; } > $W/passwd
{ echo 'root:x:0:'; echo 'labib:x:1000:'; echo 'labib-core:x:999:'; echo 'labib-net:x:4000:'
  for n in $(seq 0 63); do printf 'labib-n%02d:x:%d:\n' "$n" $((3000 + n)); done; } > $W/group
# resolv.conf as Docker writes it on a user-defined network (hostd's): its embedded resolver, which gVisor can't reach
# (host1 2026-12-05: no name resolved for anyone). Here nothing answers on 127.0.0.11 either; `labib-computer dns`, run by
# start before net, writes the resolvers hostd gives in LABIB_DNS (the egress reads its upstreams from it at start).
printf 'nameserver 127.0.0.11\nsearch example.internal\noptions ndots:0\n' > $W/resolv.conf
mount --bind $W/passwd /etc/passwd && mount --bind $W/group /etc/group
for d in /opt /run /var/log; do mount -t tmpfs tmpfs $d || echo "FAIL could not mount a tmpfs on $d"; done
# the egress asks the resolver /etc/resolv.conf names: often a link into /run (systemd-resolved), now an empty tmpfs
r=$(readlink -m /etc/resolv.conf)
case $r in /run/*) mkdir -p "$(dirname "$r")" && cp $W/resolv.conf "$r" ;; *) mount --bind $W/resolv.conf /etc/resolv.conf ;; esac
mkdir -p /opt/labib/bin
cp $W/labib-egress $W/labib-net-rules /opt/labib/bin/ && cp "$ROOT/labib/packages/outward/net-rules.json" /opt/labib/
cp "$ROOT/labib/images/computer/labib-computer" /opt/labib/bin/ && chmod 755 /opt/labib /opt/labib/bin /opt/labib/bin/*
LC="env PATH=/opt/labib/bin:$PATH /opt/labib/bin/labib-computer"
same "the start script: with Docker's 127.0.0.11, the person resolves no name (gVisor on hostd's network)" "" "$(as_person timeout 10 getent hosts mail.example.test)"
check "the start script: dns writes the resolvers hostd gives" "dns: 10.99.0.1 (LABIB_DNS, from labib-hostd)" "$(LABIB_DNS='10.99.0.1 not-an-ip' $LC dns 2>&1)"
same "the start script: ... in place of 127.0.0.11, keeping search and options" "nameserver 10.99.0.1|search example.internal|options ndots:0" "$(grep -v '^#' /etc/resolv.conf | paste -sd'|')"
same "the start script: ... without LABIB_DNS (runc) it leaves resolv.conf alone" "nameserver 10.99.0.1" "$($LC dns 2>&1; grep '^nameserver' /etc/resolv.conf)"
check "the start script: the person resolves names" "10.99.0.1" "$(as_person timeout 10 getent hosts mail.example.test)"
o=$($LC net 2>&1)
check "the start script: rules, egress as labib-net, 64 groups' self-test (8 at a time, 3 tries each), then net-ready" "network hold: on (64 session groups, egress self-test passed;" "$o"
same "the start script: net-ready written" "yes" "$([ -e /run/labib/net-ready ] && echo yes || echo no)"
check "the start script: level 2 on, said so" "level 2 for the listed services" "$o"
same "the start script: level 2's certificate in /run/labib-net, readable by sessions, no key" "644 644 " "$(stat -c '%a ' /run/labib-net/ca.pem /run/labib-net/bundle.pem 2>&1 | tr -d '\n')$(grep -l 'PRIVATE KEY' /run/labib-net/* 2>/dev/null)"
same "the start script: the egress runs as labib-net" "4000" "$(ps -o uid= -C labib-egress | tr -d ' ' | sort -u)"
same "the start script: the egress has no capabilities" "0000000000000000" "$(awk '/CapEff/{print $2}' /proc/$(pgrep -x labib-egress | head -1)/status)"
check "the start script: a session's DNS reaches the started egress" "ANSWERS 1 10.99.0.1" "$(as_session 20 python3 -I $W/client.py dns 10.99.0.1 mail.example.test 1)"
check "the start script: a session resolves names, through the egress and on to hostd's resolver" "10.99.0.1" "$(as_session 21 timeout 10 getent hosts mail.example.test)"
# the core's umask follows the path prepare took (the file it writes), so what it makes in the agents' folders without
# ACLs is group-writable (prepare.sh below checks who can write it)
mkdir -p /run/labib && echo group > /run/labib/agents-share
same "the start script: as-core runs with umask 0002 without ACLs" "0002" "$($LC as-core sh -c umask 2>&1)"
echo acl > /run/labib/agents-share
same "the start script: ... and 0022 with them" "0022" "$($LC as-core sh -c umask 2>&1)"
rm -f /run/labib/agents-share
kill -9 "$(pgrep -x labib-egress | head -1)"
for _ in $(seq 40); do curl -fs -m 1 http://127.0.0.1:3199/health >/dev/null && break; sleep 0.1; done
check "the start script: a killed egress starts again by itself" '"ok":true' "$(curl -s -m 2 http://127.0.0.1:3199/health)"
# a rerun (labib-computer net, as the "off for this boot" line says) keeps the running egress and its certificate's files
# (host1 2026-12-04, second run: the files were deleted while the egress kept the certificate in memory)
for _ in $(seq 50); do [ -s /run/labib-net/bundle.pem ] && break; sleep 0.1; done
ca1=$(cat /run/labib-net/ca.pem 2>&1); eg1=$(pgrep -x labib-egress)
o=$($LC net 2>&1)
check "the start script: a rerun with the egress up says the hold and level 2 are on" "level 2 for the listed services" "$o"
check "the start script: ... and keeps the running egress" "egress: running" "$o"
same "the start script: ... the same egress process" "$eg1" "$(pgrep -x labib-egress)"
same "the start script: ... its certificate's files kept, the same certificate" "yes 644 644 " "$([ "$ca1" = "$(cat /run/labib-net/ca.pem 2>&1)" ] && echo yes || echo no) $(stat -c '%a ' /run/labib-net/ca.pem /run/labib-net/bundle.pem 2>&1 | tr -d '\n')"
same "the start script: ... and net-ready" "yes" "$([ -e /run/labib/net-ready ] && echo yes || echo no)"
# the files gone while the egress runs (a rerun from before this fix): the rerun starts the egress again for a new one
rm -f /run/labib-net/*.pem
o=$($LC net 2>&1)
check "the start script: a rerun with the certificate's files gone starts the egress again" "egress: restarted, its certificate's files were gone" "$o"
check "the start script: ... and level 2 is on again" "level 2 for the listed services" "$o"
same "the start script: ... a new certificate, in both files" "no 644 644 " "$([ "$ca1" = "$(cat /run/labib-net/ca.pem 2>&1)" ] && echo yes || echo no) $(stat -c '%a ' /run/labib-net/ca.pem /run/labib-net/bundle.pem 2>&1 | tr -d '\n')"
same "the start script: ... one egress" "1" "$(pgrep -x labib-egress | wc -l)"
check "the start script: ... health says level 2" '"level2":true' "$(curl -s -m 2 http://127.0.0.1:3199/health)"
check "the start script: stop ends the egress and its loop" "egress: stopped" "$($LC stop 2>&1)"
sleep 0.3
same "the start script: no egress left" "" "$(pgrep -x labib-egress)"
same "the start script: stop takes level 2's certificate away, so new sessions aren't told to trust it" "" "$(ls /run/labib-net 2>&1)"
o=$(LABIB_IPTABLES=false $LC net 2>&1)
check "the start script: rules that can't be written leave the hold off (no NET_ADMIN, runc)" "network hold: off, the rules could not be written" "$o"
same "the start script: no net-ready then" "no" "$([ -e /run/labib/net-ready ] && echo yes || echo no)"
o=$(LABIB_NET_HOLD=0 $LC net 2>&1)
check "the start script: LABIB_NET_HOLD=0 turns it off" "network hold: off (LABIB_NET_HOLD=0)" "$o"
# a self-test that fails at start (here: one of the egress's ports is taken, so it can't start) is tried again in the
# background, and a later pass writes net-ready without a restart (host1: 4 of 8 starts came up off)
python3 -I -c 'import socket,time; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("127.0.0.1", 3205)); s.listen(1); time.sleep(600)' &
BLOCK=$!
sleep 0.3
o=$(LABIB_NET_RETRY_DELAYS="1 1 1 1 1 1" $LC net 2>&1)
check "the start script: a failed self-test leaves the hold off for now and tries again" "network hold: off for now, the self-test failed for:" "$o"
same "the start script: no net-ready while it fails" "no" "$([ -e /run/labib/net-ready ] && echo yes || echo no)"
kill $BLOCK; wait $BLOCK 2>/dev/null
for _ in $(seq 150); do [ -e /run/labib/net-ready ] && break; sleep 0.1; done
same "the start script: a later pass in the background turns it on" "yes" "$([ -e /run/labib/net-ready ] && echo yes || echo no)"
check "the start script: the recheck says so in its log" "network hold: on: the self-test passed on run" "$(cat /var/log/labib/netcheck.log 2>&1)"
check "the start script: stop ends the egress" "egress: stopped" "$($LC stop 2>&1)"

# --- the start script's prepare: with ACLs and without (a gVisor volume, host1 2026-12-05) ----------------------------------
o=$(unshare -m env LABIB_PREPARE_INSIDE=1 PREPARE_OUT=$W/out bash "$IT/prepare.sh" "$ROOT/labib/images/computer/labib-computer" 2>&1)
printf '%s\n' "$o" | grep -E '^(PASS|FAIL)' | cut -c1-400
FAILS=$((FAILS + $(printf '%s\n' "$o" | grep -c '^FAIL')))

kill $PIDS $EGRESS 2>/dev/null
cp -r /var/log/labib/. $W/out/start-logs/ 2>/dev/null || { mkdir -p $W/out/start-logs && cp -r /var/log/labib/. $W/out/start-logs/; }
cp -r $W/out/. "$OUT/" 2>/dev/null
echo "INFO fails: $FAILS"
[ "$FAILS" = 0 ]
