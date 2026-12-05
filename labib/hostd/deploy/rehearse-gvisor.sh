#!/bin/bash
# A dress rehearsal of moving a computer onto gVisor (runsc-net), on a throwaway one, before the real computer is moved
# (host1 2026-12-05, builds/2026-12-05-host1-move: twice the real computer had to be rolled back, the second time for
# what only showed on hostd's own network and volume: no DNS, and folders that never became setgid).
#
# Run it as root on the host, after the new hostd is deployed with HOSTD_RUNTIME=runsc-net and before the real
# computer's rebuild. It:
#   1. checks the host (hostd, runtimes, room for one more computer, memory, disk, the backup's sha256);
#   2. makes a computer through hostd (as the backend would: its own container, a new volume, hostd's network);
#   3. stops it, and restores a copy of the backup into its new volume with a job container (no network), turning off
#      in the copy what could act for the person: routines, chat channels, the phone pairing and devices, the relay;
#   4. starts it through hostd and runs the move's whole check list: the start's log, DNS for root, the person and an
#      agent session, every agents' folder setgid, a file the core makes after the start writable by a session, the
#      network hold and level 2 (step 5, option A), the counts against the backup, the public address;
#   5. deletes it through hostd (container, volume, backups) and checks nothing else on the host changed.
# It prints PASS / FAIL / INFO lines and a verdict; exit 0 only when everything passed. Move the real computer only then.
#
#   deploy/rehearse-gvisor.sh <backup.tar>     a backup of the computer's volume: `tar -cf` of the volume's folder
#                                              (entries `_data/...`) or of /data (`./...`); a <backup.tar>.sha256 beside
#                                              it is checked
# Settings (environment): ENV_FILE (/srv/labib/hostd.env), HOSTD (http://127.0.0.1:8787), CPU (1), MEM_MB (1536),
# KEEP=1 (leave the throwaway computer for a look; delete it with DELETE /v1/computers/<id>).
#
# hostd keeps MAX_COMPUTERS computers; with the real one there, raise it by one in hostd.env for the rehearsal
# (compose up -d) and set it back after. Run it while the real computer sleeps or idles: its memory comes first, and the
# preflight refuses when the two would leave less than MIN_AVAILABLE_MB (the watchdog would stop both).
#
# What it never does: print a token, a URL with a secret, or any file's content (only names, counts and hashes); touch
# another computer, its volume or its backups; change hostd.env, nginx or Docker's settings. The throwaway copy runs
# with LABIB_QUIET=1 and without the backend's token (no heartbeat), so it doesn't run routines, poll Telegram or
# answer for the person; its public address gets a certificate as any new computer does, and loses it at the delete.
set -uo pipefail

BACKUP=${1:-}
ENV_FILE=${ENV_FILE:-/srv/labib/hostd.env}
HOSTD=${HOSTD:-http://127.0.0.1:8787}
CPU=${CPU:-1}
MEM_MB=${MEM_MB:-1536}
KEEP=${KEEP:-0}
FAILS=0 ID="" STAMP=$(date -u +%Y%m%dT%H%M%S)

pass() { echo "PASS $1: $2"; }
fail() { echo "FAIL $1: $2"; FAILS=$((FAILS + 1)); }
info() { echo "INFO $*"; }
same() { if [ "$2" = "$3" ]; then pass "$1" "$3"; else fail "$1" "expected $2, got $3"; fi; }
has() { case "$3" in *"$2"*) pass "$1" "$(printf %s "$3" | head -c 240 | tr '\n' ' ')" ;; *) fail "$1" "expected '$2', got: $(printf %s "$3" | head -c 400 | tr '\n' ' ')" ;; esac; }
die() { echo "FAIL $*"; echo "VERDICT: FAIL (stopped before the end; nothing of the real computer was touched)"; exit 1; }
# one flat field of a JSON answer (hostd's answers are flat enough for this; no jq on the host)
jget() { sed -n "s/.*\"$1\": *\(\"[^\"]*\"\|[^,}]*\).*/\1/p" | sed -n 1p | tr -d '"'; }

[ "$(id -u)" = 0 ] || die "run it as root on the host"
[ -n "$BACKUP" ] && [ -f "$BACKUP" ] || die "usage: rehearse-gvisor.sh <backup.tar> (a tar of the computer's volume)"
[ -r "$ENV_FILE" ] || die "no $ENV_FILE"
envget() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
TOKEN=$(envget HOSTD_TOKEN)
[ -n "$TOKEN" ] || die "no HOSTD_TOKEN in $ENV_FILE"
RUNTIME=$(envget HOSTD_RUNTIME); RUNTIME=${RUNTIME:-runsc}
JOB_RUNTIME=$(envget HOSTD_JOB_RUNTIME); JOB_RUNTIME=${JOB_RUNTIME:-$RUNTIME}
NETWORK=$(envget NETWORK); NETWORK=${NETWORK:-labib-computers-isolated}
MIN_AVAIL=$(envget MIN_AVAILABLE_MB); MIN_AVAIL=${MIN_AVAIL:-800}
BACKUP_DIR=$(envget BACKUP_DIR); BACKUP_DIR=${BACKUP_DIR:-/srv/labib/backups}

# hostd's API; the token goes in a header read from a pipe, never on a command line
CODE_FILE=$(mktemp); trap 'rm -f "$CODE_FILE"' EXIT
api() { # api METHOD PATH [JSON] [max seconds]: prints the answer, the HTTP code in $CODE_FILE
  printf 'Authorization: Bearer %s\n' "$TOKEN" | curl -sS -m "${4:-60}" -X "$1" -H @- -H 'content-type: application/json' \
    ${3:+--data-binary "$3"} -o - -w '\n%{http_code}' "$HOSTD$2" 2>/dev/null | { all=$(cat); printf '%s' "${all##*$'\n'}" > "$CODE_FILE"; printf '%s' "${all%$'\n'*}"; }
}
code() { cat "$CODE_FILE"; }

echo "== rehearsal of a move onto gVisor, $(date -u +%FT%TZ)"
# --- 1. the host --------------------------------------------------------------------------------------------------------
has "hostd answers" '"ok":true' "$(curl -s -m 5 "$HOSTD/health")"
same "hostd runs computers under runsc-net (the new hostd is deployed)" "runsc-net" "$RUNTIME"
rts=$(docker info --format '{{json .Runtimes}}' 2>/dev/null)
has "Docker has runsc-net" '"runsc-net"' "$rts"
has "Docker has the jobs' runtime ($JOB_RUNTIME)" "\"$JOB_RUNTIME\"" "$rts"
INFO_JSON=$(api GET /v1/info)
[ "$(code)" = 200 ] || die "hostd /v1/info answered $(code) (the token in $ENV_FILE?)"
n=$(printf %s "$INFO_JSON" | jget computers); max=$(printf %s "$INFO_JSON" | jget maxComputers)
IMAGE=$(printf %s "$INFO_JSON" | jget image)
info "hostd keeps $n of $max computer(s); image $IMAGE (present: $(printf %s "$INFO_JSON" | jget imagePresent))"
[ "$n" -lt "$max" ] 2>/dev/null || die "hostd has no room for a throwaway computer ($n of $max): raise MAX_COMPUTERS by one in $ENV_FILE, docker compose up -d, and set it back after"
avail=$(awk '/^MemAvailable:/{print int($2/1024)}' /proc/meminfo)
[ "$avail" -ge $((MEM_MB + MIN_AVAIL + 300)) ] || die "the host has $avail MB available; a $MEM_MB MB computer would leave less than MIN_AVAILABLE_MB ($MIN_AVAIL) + 300 MB, and the watchdog stops every computer below it. Run it while the real computer sleeps, or lower MEM_MB"
pass "memory" "$avail MB available, $MEM_MB MB for the rehearsal, $MIN_AVAIL MB kept"
size_mb=$(( $(stat -c %s "$BACKUP") / 1048576 ))
free_mb=$(df -Pm "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)" | awk 'NR==2{print $4}')
[ "$free_mb" -ge $((size_mb * 2 + 1024)) ] || die "the disk has $free_mb MB free; the copy needs about $((size_mb * 2 + 1024)) MB"
pass "disk" "$free_mb MB free, the backup is $size_mb MB"
if [ -f "$BACKUP.sha256" ]; then
  same "the backup's sha256" "$(awk '{print $1}' "$BACKUP.sha256")" "$(sha256sum "$BACKUP" | awk '{print $1}')"
else info "no $BACKUP.sha256 beside the backup: its sha256 is $(sha256sum "$BACKUP" | awk '{print $1}')"; fi
[ "$FAILS" = 0 ] || die "the host isn't ready (above)"
# what the other computers are now, to check at the end that nothing of theirs changed
others() { docker ps -a --filter label=labib.computer --format '{{.Names}}' | grep -E '^lc-[a-z][a-z0-9]{11}$' | grep -vx "lc-$ID" | sort | while read -r c; do
  docker inspect -f "$c {{.Id}} {{.Image}} {{.HostConfig.Runtime}} {{.HostConfig.NetworkMode}} restarts={{.RestartCount}} {{range .Mounts}}{{.Name}}{{end}}" "$c"; done; }
OTHERS_BEFORE=$(others)
# every computer can start: the network each one joined (by ID: a stopped container keeps it) still exists, and none is
# a compose project's, which a hostd redeploy's `compose down` removes (host1 2026-12-05: 7 minutes without a wake)
nets_ok() { docker ps -a --filter label=labib.computer --format '{{.Names}}' | grep -E '^lc-[a-z][a-z0-9]{11}$' | sort | while read -r c; do
  docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{$v.NetworkID}}{{"\n"}}{{end}}' "$c" | while read -r n nid; do
    [ -n "$n" ] || continue
    if ! docker network inspect "$nid" >/dev/null 2>&1; then echo "$c: $n gone"
    elif [ -n "$(docker network inspect -f '{{index .Labels "com.docker.compose.project"}}' "$nid")" ]; then echo "$c: $n is a compose project's"; fi
  done; done; }
same "every computer's network exists and is hostd's, not a compose project's (a redeploy can't take it)" "" "$(nets_ok)"
info "other computers: $(printf '%s\n' "$OTHERS_BEFORE" | awk '{print $1, $4}' | paste -sd, | sed 's/^$/none/')"
ENV_SUM=$(sha256sum "$ENV_FILE" | awk '{print $1}')

# --- 2. a throwaway computer through hostd ------------------------------------------------------------------------------
cleanup() {
  [ -n "$ID" ] || return 0
  if [ "$KEEP" = 1 ]; then info "KEEP=1: the throwaway computer $ID is left; delete it with DELETE /v1/computers/$ID"; return 0; fi
  api DELETE "/v1/computers/$ID" '' 120 >/dev/null
  info "deleted the throwaway computer $ID (hostd answered $(code))"
}
trap 'cleanup; rm -f "$CODE_FILE"' EXIT
trap 'echo "INFO interrupted"; exit 1' INT TERM
CTL=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
body=$(printf '{"idempotencyKey":"rehearse-gvisor-%s","cpu":%s,"memoryMb":%s,"port":7443,"env":{"LABIB_CLOUD_CONTROL_TOKEN":"rehearsal-%s","LABIB_QUIET":"1"}}' "$STAMP" "$CPU" "$MEM_MB" "$CTL")
info "making a throwaway computer through hostd (it waits for its health and its public address, up to a few minutes)"
v=$(api POST /v1/computers "$body" 600)
ID=$(printf %s "$v" | jget id)
[ "$(code)" = 201 ] && [ -n "$ID" ] || die "hostd's create answered $(code): $(printf %s "$v" | jget code) $(printf %s "$v" | jget message)"
C=lc-$ID VOL=labib-c-$ID PUBLIC=$(printf %s "$v" | jget publicUrl)
pass "hostd made a computer" "$ID ($(printf %s "$v" | jget status))"
same "its runtime, network and volume" "$RUNTIME $NETWORK $VOL" "$(docker inspect -f '{{.HostConfig.Runtime}} {{.HostConfig.NetworkMode}} {{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$C")"
# not `join`: Docker 28's templates refuse it on this field ([]interface {}), which left $dns empty on host1's first run
dns=$(docker inspect -f '{{range .HostConfig.Dns}}{{.}} {{end}}' "$C" | sed 's/ $//')
[ -n "$dns" ] && pass "hostd gave it resolvers (gVisor can't reach Docker's 127.0.0.11)" "$dns" || fail "hostd gave it resolvers" "HostConfig.Dns is empty: an old hostd?"
has "... and told the start script (LABIB_DNS)" "LABIB_DNS=$dns" "$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$C" | grep '^LABIB_DNS=')"
caps=$(docker inspect -f '{{.HostConfig.CapAdd}}' "$C")
case "$caps" in *FSETID*) fail "no CAP_FSETID for a computer" "$caps" ;; *) pass "no CAP_FSETID for a computer" "$caps" ;; esac

# --- 3. the backup's copy in its new volume -----------------------------------------------------------------------------
v=$(api POST "/v1/computers/$ID/stop" '' 120)
same "hostd stopped it for the restore" "200 false" "$(code) $(docker inspect -f '{{.State.Running}}' "$C")"
# a job container as hostd's own restore runs one: its runtime, no network, only the capabilities to put owners back
RESTORE='set -euo pipefail
# sed reads to the end: with head, tar dies of SIGPIPE and pipefail ends the job (host1, first run: exit 141)
first=$(tar -tf /in/backup.tar | sed -n 1p)
case $first in _data/*|_data) p=_data/; strip=1 ;; ./*) p=./; strip=0 ;; *) p=; strip=0 ;; esac
find /data -mindepth 1 -delete
tar -xpf /in/backup.tar -C /data --numeric-owner --strip-components=$strip
echo "entries-in-backup: $(tar -tf /in/backup.tar | grep -cvE "^(_data/?|\./?|\.)$")"
echo "entries-restored: $(find /data -mindepth 1 | wc -l)"
for f in bots.json threads.json; do
  echo "hash-backup-$f: $(tar -xOf /in/backup.tar "${p}core/.labib/$f" 2>/dev/null | sha256sum | cut -c1-16)"
done
# what could act for the person from the copy: off, by renaming (names only are printed)
for f in core/.labib/routines.json core/.labib/channels.json core/.labib/labib-chat-channels.json \
         core/.labib-system/connect.json core/.labib-system/devices.json core/.labib-system/cloud-bootstrap.json; do
  if [ -e "/data/$f" ]; then mv "/data/$f" "/data/$f.rehearsal-off"; echo "turned-off: $f"; fi
done'
out=$(docker run --rm --name "lc-$ID-rehearsal-restore" --runtime="$JOB_RUNTIME" --network none --cap-drop ALL \
  --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add FSETID --security-opt no-new-privileges:true \
  --memory 512m --memory-swap 512m -v "$VOL:/data" -v "$BACKUP:/in/backup.tar:ro" --entrypoint /bin/bash "$IMAGE" -c "$RESTORE" 2>&1)
rc=$?
printf '%s\n' "$out" | grep -E '^(entries|turned-off|hash)' | sed 's/^/INFO restore: /'
[ "$rc" = 0 ] || die "the restore job failed ($rc): $(printf '%s\n' "$out" | grep -vE '^(entries|turned-off|hash)' | tail -3 | tr '\n' ' ')"
nb=$(printf '%s\n' "$out" | sed -n 's/^entries-in-backup: //p'); nr=$(printf '%s\n' "$out" | sed -n 's/^entries-restored: //p')
# sockets are left out of a backup (tar ignores them), so the two agree
same "every entry of the backup is in the new volume" "$nb" "$nr"
H_BOTS=$(printf '%s\n' "$out" | sed -n 's/^hash-backup-bots.json: //p'); H_THREADS=$(printf '%s\n' "$out" | sed -n 's/^hash-backup-threads.json: //p')
X="docker exec $C"
# counts of the core's data after the start, by names only (for the report)
counts() { $X sh -c 'd=/data/core/.labib; printf "bots=%s threads=%s files=%s workspace=%s memory=%s" \
  "$(grep -o "\"id\"" $d/bots.json 2>/dev/null | wc -l)" "$(ls $d/threads 2>/dev/null | wc -l)" "$(ls $d/files 2>/dev/null | wc -l)" \
  "$(find /data/workspace -type f 2>/dev/null | grep -vc "/\.lc-\|/\.rehearsal")" "$(find /data/workspace -type f -path "*memory*" 2>/dev/null | wc -l)"'; }

# --- 4. its start under gVisor, and the check list ----------------------------------------------------------------------
v=$(api POST "/v1/computers/$ID/start" '' 300)
same "hostd started it with the copy (it answers its health)" "200 running" "$(code) $(printf %s "$v" | jget status)"
for _ in $(seq 60); do docker logs "$C" 2>&1 | grep -q '^network hold: \(on\|off\)' && break; sleep 3; done
logs=$(docker logs "$C" 2>&1)
same "no restarts" "0 running" "$(docker inspect -f '{{.RestartCount}} {{.State.Status}}' "$C")"
has "the start's dns line" "dns: $dns (LABIB_DNS, from labib-hostd)" "$(printf '%s\n' "$logs" | grep '^dns:' | tail -1)"
has "the start's data line: no ACLs on a gVisor volume, shared by group" "shared with labib by group labib" "$(printf '%s\n' "$logs" | grep '^data:' | tail -1)"
has "the network hold is on, with level 2" "level 2 for the listed services" "$(printf '%s\n' "$logs" | grep '^network hold:' | tail -1)"
same "resolv.conf has hostd's resolvers, not 127.0.0.11" "$dns" "$($X sh -c "grep '^nameserver' /etc/resolv.conf | awk '{print \$2}' | paste -sd' '")"
P="setpriv --reuid=labib --regid=labib --groups=labib"
S() { echo "setpriv --reuid=labib --regid=labib-n$1 --groups=labib"; }
for who in root "person:$P" "session labib-n03:$(S 03)"; do
  name=${who%%:*}; run=${who#*:}; [ "$who" = root ] && run=
  r=$($X $run getent hosts api.github.com 2>&1 | sed -n 1p)
  [ -n "$r" ] && pass "names resolve for $name" "$r" || fail "names resolve for $name" "nothing for api.github.com"
done
# gpg-agent (labib's own) sets its private-keys folder back to 0700/0770 each time it starts; the core never writes there
nosgid=$($X sh -c 'find /data/home /data/workspace -xdev -type d ! -perm -2000 ! -path /data/home/.gnupg/private-keys-v1.d')
same "every agents' folder is setgid (gpg-agent's own private-keys-v1.d aside)" "" "$nosgid"
# the running core's umask, from what it has made since its start (gVisor's /proc/<pid>/status has no Umask line; the
# core is node .../headless.mjs, its pid in /run/labib/headless.pid): every such folder and file is group labib and
# group-writable, and every folder setgid
made=$($X sh -c 'f=/run/labib/headless.pid; [ -e $f ] || exit 0
  find /data/home /data/workspace -xdev -user labib-core -newer $f ! -type l \( -type d -o -type f -links 1 \) -printf "%y %g %m %p\n"')
nmade=$(printf '%s' "$made" | grep -c .)
bad=$(printf '%s\n' "$made" | awk 'NF && ($2 != "labib" || int(substr($3, length($3)-1, 1)) % 4 < 2 || ($1 == "d" && (length($3) < 4 || int(substr($3, 1, 1)) % 4 < 2))) {print $4}')
if [ "$nmade" -gt 0 ]; then same "the core's umask: what it made since its start ($nmade) is group labib, group-writable, folders setgid" "" "$bad"
else info "the running core made nothing in the agents' folders yet: its umask is checked by as-core below"; fi
T=/data/workspace/.rehearsal-$STAMP
$X labib-computer as-core sh -c "mkdir $T && echo core > $T/made-later.json" >/dev/null 2>&1
same "a folder and file the core makes after the start: group labib, group-writable" "labib-core:labib 2775 labib-core:labib 664" "$($X stat -c '%U:%G %a' $T $T/made-later.json 2>&1 | paste -sd' ')"
same "... an agent session writes them (as with the ACL)" "writable writable" "$($X $(S 05) sh -c "echo s >> $T/made-later.json && echo writable; echo s > $T/by-session && echo writable" 2>&1 | paste -sd' ')"
$X rm -rf "$T"
same "the copy's bots and chats, against the backup" "$H_BOTS $H_THREADS" "$($X sh -c 'cd /data/core/.labib && for f in bots.json threads.json; do sha256sum $f | cut -c1-16; done' | paste -sd' ')"
info "counts after the start: $(counts)"
# step 5, option A: the hold on the real core, as network-hold-phase3.md runs it on a scratch VM
health=$($X curl -s -m 5 http://127.0.0.1:3199/health)
has "the egress's health: level 2" '"level2":true' "$health"
has "... and the core behind it" '"core":true' "$health"
ca=$($X openssl x509 -in /run/labib-net/ca.pem -noout -enddate -ext nameConstraints 2>&1)
has "level 2's certificate is name-constrained" "Permitted" "$ca"
end=$(printf '%s\n' "$ca" | sed -n 's/^notAfter=//p')
has "... valid now and for a week at most" "valid ends-within-8-days" "$($X sh -c 'c=/run/labib-net/ca.pem; openssl x509 -in $c -noout -checkend 0 >/dev/null && echo valid || echo expired; openssl x509 -in $c -noout -checkend 691200 >/dev/null && echo lasts-longer || echo ends-within-8-days' | paste -sd' ') ($end)"
same "... and its key is not on disk" "no key" "$($X sh -c 'grep -l "PRIVATE KEY" /run/labib-net/* 2>/dev/null || echo no key')"
B="env CURL_CA_BUNDLE=/run/labib-net/bundle.pem"
same "a session's read with Labib's certificate" "200" "$($X $(S 01) $B curl -s -m 20 -o /dev/null -w '%{http_code}' https://api.github.com/zen)"
has "a session's write with no chat behind it is refused, nothing sent" "unattributed" "$($X $(S 00) $B curl -s -m 20 -i -X POST https://api.github.com/repos/octocat/hello-world/issues -d '{}' | grep -i labib-outward)"
same "a program that trusts only the real roots is refused once" "000" "$($X $(S 02) curl -s -m 20 -o /dev/null -w '%{http_code}' https://api.github.com/zen)"
has "... and falls back to being held whole" "fallback labib-n02" "$($X grep fallback /var/log/labib/egress.log)"
same "the person's own HTTPS is never read" "200" "$($X $P curl -s -m 20 -o /dev/null -w '%{http_code}' https://api.github.com/zen)"
has "SMTP from a session with no chat: refused at once" "554" "$($X $(S 04) timeout 20 bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3' 2>&1)"
has "SMTP from the person: straight out" "220" "$($X $P timeout 20 bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3' 2>&1)"
for u in https://www.google.com https://example.com https://registry.npmjs.org/ https://github.com; do
  same "a session reaches $u (dual-stack, with the bundle)" "200 200 200" "$(for _ in 1 2 3; do $X $(S 06) $B curl -s -m 20 -o /dev/null -w '%{http_code}\n' "$u"; done | paste -sd' ')"
done
same "its public address" "200" "$(curl -s -m 20 -o /dev/null -w '%{http_code}' "$PUBLIC/api/health")"
same "hostd has it running" "running" "$(api GET "/v1/computers/$ID" | jget status)"

# --- 5. gone again, and nothing else changed ----------------------------------------------------------------------------
if [ "$KEEP" != 1 ]; then
  api DELETE "/v1/computers/$ID" '' 120 >/dev/null
  same "hostd deleted it" "204" "$(code)"
  same "... its container, volume and backups are gone" "gone gone gone" "$(docker inspect "$C" >/dev/null 2>&1 && echo there || echo gone) $(docker volume inspect "$VOL" >/dev/null 2>&1 && echo there || echo gone) $([ -e "$BACKUP_DIR/$ID" ] && echo there || echo gone)"
  ID=""
fi
same "the other computers are as they were (container, image, runtime, network, restarts, volume)" "$OTHERS_BEFORE" "$(others)"
same "every computer's network still exists and is hostd's" "" "$(nets_ok)"
same "hostd.env is unchanged" "$ENV_SUM" "$(sha256sum "$ENV_FILE" | awk '{print $1}')"

echo
if [ "$FAILS" = 0 ]; then echo "VERDICT: PASS: the real computer can be moved (hostd's rebuild); set MAX_COMPUTERS back first"; exit 0; fi
echo "VERDICT: FAIL ($FAILS check(s) above): don't move the real computer"; exit 1
