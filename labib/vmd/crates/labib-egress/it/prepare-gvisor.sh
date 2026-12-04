#!/bin/bash
# The start script's `prepare` on a real gVisor volume, rootless: a host folder mounted through gVisor's gofer, where
# setfacl answers "Operation not supported" as on a Docker volume under runsc (host1, 2026-12-05). Rootless gVisor maps
# only uid 0, so owners can't be checked here (prepare.sh checks every user's access with real uids); this checks that
# prepare finishes on such a volume and says it took the path without ACLs, and that the script before the fix did not.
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
out=$( LOG=$W; set -euo pipefail; . $W/fns; prepare; echo "prepare finished, share=$DATA_SHARE" ) 2>&1
check "prepare finishes on it" "prepare finished, share=group" "$out"
check "and says it took the path without ACLs" "data: no ACLs on" "$out"
same "no setfacl errors" "0" "$(printf '%s\n' "$out" | grep -c 'Operation not supported')"
echo "INFO modes: $(stat -c '%n %a %A' $D/home $D/workspace $D/workspace/bot1/by-core | tr '\n' ' ')"
same "the agents' folders are setgid" "yes yes yes" "$(for p in home workspace workspace/bot1/by-core; do [ -g $D/$p ] && printf 'yes ' || printf 'no '; done | sed 's/ $//')"
same "the core's data stays 0700" "700" "$(stat -c %a $D/core)"
rm -rf $W
echo "INFO prepare under gVisor fails: $FAILS"
[ "$FAILS" = 0 ]
