#!/bin/bash
# The start script's `prepare` on a real gVisor volume, rootless: a host folder mounted through gVisor's gofer, where
# setfacl answers "Operation not supported" as on a Docker volume under runsc (host1, 2026-12-05). Rootless gVisor maps
# only uid 0, so owners can't be kept on the volume; there it checks that prepare finishes and says it took the path
# without ACLs. Then on gVisor's own tmpfs, which keeps owners: prepare with hostd's capabilities only (no CAP_FSETID)
# leaves every agents' folder setgid, and a folder and files the core makes after the start are group labib and
# writable by an agent session (host1's second move: 0 of 652 folders setgid). prepare.sh checks the whole access table.
#
#   labib/vmd/crates/labib-egress/it/prepare-gvisor.sh <runsc> [labib-computer]     exit 0 when every check passes
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../../../.." && pwd)
if [ "${1:-}" != --inside ]; then
  RUNSC=$1 SCRIPT=${2:-$ROOT/labib/images/computer/labib-computer}
  VOL=$(mktemp -d); trap 'rm -rf "$VOL"' EXIT
  STATE=$(mktemp -d); trap 'rm -rf "$VOL" "$STATE"' EXIT
  # no overlay, so the volume is the gofer's (the root stays the host's, read-only to this unprivileged sandbox); /mnt
  # exists on the host, which a rootless volume needs
  cp "$SCRIPT" "$VOL/labib-computer"
  "$RUNSC" --rootless --network=none --root="$STATE" do -force-overlay=false -volume "$VOL:/mnt" -- \
    /bin/bash "$0" --inside /mnt/labib-computer
  exit
fi
SCRIPT=$2 FAILS=0
same() { if [ "$2" = "$3" ]; then echo "PASS prepare under gVisor: $1: $3"; else echo "FAIL prepare under gVisor: $1: expected $2, got $3"; FAILS=$((FAILS + 1)); fi; }
check() { case "$3" in *"$2"*) echo "PASS prepare under gVisor: $1: $(printf %s "$3" | head -c 300 | tr '\n' ' ')" ;; *) echo "FAIL prepare under gVisor: $1: expected '$2', got: $(printf %s "$3" | head -c 300 | tr '\n' ' ')"; FAILS=$((FAILS + 1)) ;; esac; }
mount -t tmpfs tmpfs /tmp
W=$(mktemp -d)
{ cat /etc/passwd; echo 'labib:x:1000:1000::/mnt/home:/bin/sh'; echo 'labib-core:x:999:999::/mnt/core:/usr/sbin/nologin'; } > $W/passwd
{ cat /etc/group; echo 'labib:x:1000:'; echo 'labib-core:x:999:'; } > $W/group
mount --bind $W/passwd /etc/passwd && mount --bind $W/group /etc/group
D=/mnt/data
mkdir -p $D/home/.labib $D/workspace/bot1/by-core && echo c > $D/workspace/bot1/by-core/made.json
o=$(setfacl -m u:labib:rwX $D/workspace 2>&1); echo "INFO setfacl on the volume: $o"
check "the volume has no ACLs, as a Docker volume under runsc" "Operation not supported" "$o"
sed -n '/^prepare() {/,/^}/p; /^core_umask() {/,/^}/p; /^acl_works() {/,/^}/p; /^share_by_group() {/,/^}/p' "$SCRIPT" | sed "s|/data|$D|g" > $W/fns
HOSTD_CAPS=-all,+chown,+dac_override,+fowner,+setuid,+setgid,+setpcap,+kill   # hostd's COMPUTER_CAPS: no CAP_FSETID
out=$(env LOG=$W RUN=$W FNS=$W/fns setpriv --bounding-set=$HOSTD_CAPS -- bash -c 'set -euo pipefail; . "$FNS"; prepare; echo "prepare finished, share=$DATA_SHARE"' 2>&1)
check "prepare finishes on it" "prepare finished, share=group" "$out"
check "and says it took the path without ACLs" "data: no ACLs on" "$out"
same "no setfacl errors" "0" "$(printf '%s\n' "$out" | grep -c 'Operation not supported')"
echo "INFO modes: $(stat -c '%n %a %A' $D/home $D/workspace $D/workspace/bot1/by-core | tr '\n' ' ')"
same "the agents' folders are setgid" "yes yes yes" "$(for p in home workspace workspace/bot1/by-core; do [ -g $D/$p ] && printf 'yes ' || printf 'no '; done | sed 's/ $//')"
same "the core's data stays 0700" "700" "$(stat -c %a $D/core)"

# Owners on gVisor's own tmpfs, where a rootless sandbox keeps them (the volume above can't: only uid 0 is mapped): the
# no-ACL path (setfacl answers as on a volume) with hostd's capabilities only, then a file the core makes after the start,
# which an agent session must be able to write (host1 2026-12-05: setgid was dropped, and the core's new file was
# labib-core:labib-core 664, read-only to the agents)
T=/srv/data
mount -t tmpfs -o mode=0755 tmpfs /srv
mkdir -p $W/noacl $T/home/.labib $T/workspace/bot1 && chown -R 1000:1000 $T/home $T/workspace
printf '#!/bin/sh\necho "setfacl: Operation not supported" >&2\nexit 1\n' > $W/noacl/setfacl; cp $W/noacl/setfacl $W/noacl/getfacl; chmod 755 $W/noacl/*
sed "s|$D|$T|g" $W/fns > $W/fns2
out=$(env PATH=$W/noacl:$PATH LOG=$W RUN=$W FNS=$W/fns2 setpriv --bounding-set=$HOSTD_CAPS -- bash -c 'set -euo pipefail; . "$FNS"; prepare; echo "share=$DATA_SHARE"' 2>&1)
check "with owners: prepare takes the path without ACLs" "share=group" "$out"
same "with owners: the agents' folders are group labib and setgid, without CAP_FSETID" "1000 yes 1000 yes 1000 yes" "$(for p in home workspace workspace/bot1; do printf '%s %s ' $(stat -c %g $T/$p) $([ -g $T/$p ] && echo yes || echo no); done | sed 's/ $//')"
um=$(RUN=$W; . $W/fns2; core_umask)
same "the core's umask after the start" "0002" "$um"
setpriv --reuid=999 --regid=999 --clear-groups --bounding-set=-all,+setuid,+setgid,+kill,+dac_override,+chown,+fowner \
  --inh-caps=+setuid,+setgid,+kill,+dac_override,+chown,+fowner --ambient-caps=+setuid,+setgid,+kill,+dac_override,+chown,+fowner \
  sh -c "umask $um; mkdir $T/workspace/bot2; echo core > $T/workspace/bot2/made-after-start.json; echo core > $T/workspace/bot1/also.json"
same "the core's new folder and files are group labib" "999:1000 999:1000 999:1000" "$(stat -c '%u:%g' $T/workspace/bot2 $T/workspace/bot2/made-after-start.json $T/workspace/bot1/also.json | tr '\n' ' ' | sed 's/ $//')"
same "an agent session (labib in labib-n05) writes them" "ok ok ok" "$(for f in bot2/made-after-start.json bot1/also.json bot2/new-by-session; do setpriv --reuid=1000 --regid=3005 --groups=1000 sh -c "echo s >> $T/workspace/$f" 2>/dev/null && printf 'ok ' || printf 'denied '; done | sed 's/ $//')"
umount /srv
rm -rf $W
echo "INFO prepare under gVisor fails: $FAILS"
[ "$FAILS" = 0 ]
