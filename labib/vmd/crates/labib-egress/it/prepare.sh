#!/bin/bash
# The start script's `prepare` (labib/images/computer/labib-computer) on a /data with POSIX ACLs and on one without (a
# gVisor volume: setfacl says "Operation not supported", host1 2026-12-05), with a computer's own users and real uids, in
# a user + mount namespace (no root). The two must give every user the same access to the same files; "other" bits
# never change; a hard link is never handed over. Run alone, or from run.sh's inner.sh (already inside a namespace).
#
#   labib/vmd/crates/labib-egress/it/prepare.sh [labib-computer]     exit 0 when every check passes
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../../../.." && pwd)
SCRIPT=${1:-$ROOT/labib/images/computer/labib-computer}
if [ "${LABIB_PREPARE_INSIDE:-}" != 1 ]; then
  exec env LABIB_PREPARE_INSIDE=1 unshare -rm --map-auto bash "$0" "$SCRIPT"
fi
W=$(mktemp -d); chmod 755 $W   # the users below must reach $W/data
FAILS=0
same() { if [ "$2" = "$3" ]; then echo "PASS prepare: $1: $3"; else echo "FAIL prepare: $1: expected $2, got $3"; FAILS=$((FAILS + 1)); fi; }
check() { case "$3" in *"$2"*) echo "PASS prepare: $1: $3" ;; *) echo "FAIL prepare: $1: expected '$2', got: $3"; FAILS=$((FAILS + 1)) ;; esac; }

# a computer's users, by name (uids as in inner.sh)
{ echo 'root:x:0:0::/root:/bin/sh'; echo 'labib:x:1000:1000::/data/home:/bin/sh'; echo 'labib-core:x:999:999::/data/core:/usr/sbin/nologin'
  echo 'labib-net:x:4000:4000::/nonexistent:/usr/sbin/nologin'; } > $W/passwd
{ echo 'root:x:0:'; echo 'labib:x:1000:'; echo 'labib-core:x:999:'; echo 'labib-net:x:4000:'
  for n in $(seq 0 63); do printf 'labib-n%02d:x:%d:\n' "$n" $((3000 + n)); done; } > $W/group
mount --bind $W/passwd /etc/passwd && mount --bind $W/group /etc/group
# setfacl as gVisor answers it on a Docker volume
mkdir -p $W/noacl
printf '#!/bin/sh\necho "setfacl: $(eval echo \\${$#}): Operation not supported" >&2\nexit 1\n' > $W/noacl/setfacl
printf '#!/bin/sh\necho "getfacl: $(eval echo \\${$#}): Operation not supported" >&2\nexit 1\n' > $W/noacl/getfacl
chmod 755 $W/noacl/*

# prepare and its helpers, from the script itself, with /data at $D
D=$W/data
sed -n '/^prepare() {/,/^}/p; /^core_umask() {/,/^}/p; /^acl_works() {/,/^}/p; /^share_by_group() {/,/^}/p' "$SCRIPT" | sed "s|/data|$D|g" > $W/prepare.fns

as() { local u=$1 g=$2 gs=$3; shift 3; if [ -n "$gs" ]; then setpriv --reuid=$u --regid=$g --groups=$gs "$@"; else setpriv --reuid=$u --regid=$g --clear-groups "$@"; fi; }
# who: name uid gid groups. The core's own rights come from dac_override, which it has in both cases; here is its user alone.
WHO="labib:1000:1000:1000 session:1000:3005:1000 core-user:999:999: labib-net:4000:4000: nobody:65534:65534:"

# A /data as a used computer has it, before prepare: the agents' own files, a session's, the core's, a hard link, a symlink.
populate() {
  mount -t tmpfs -o mode=0755 tmpfs $D 2>/dev/null || { mkdir -p $D; mount -t tmpfs -o mode=0755 tmpfs $D; }
  mkdir -p $D/home/.labib $D/home/.ssh $D/workspace/bot1 $D/core
  echo key > $D/home/.ssh/id_ed25519; chmod 700 $D/home/.ssh; chmod 600 $D/home/.ssh/id_ed25519
  echo notes > $D/workspace/bot1/notes.md
  chown -R 1000:1000 $D/home $D/workspace
  echo s > $D/workspace/bot1/by-session.txt; chown 1000:3005 $D/workspace/bot1/by-session.txt
  mkdir $D/workspace/bot1/by-core; echo c > $D/workspace/bot1/by-core/made.json; chown -R 999:999 $D/workspace/bot1/by-core
  echo p > $D/workspace/bot1/core-private; chown 999:999 $D/workspace/bot1/core-private; chmod 600 $D/workspace/bot1/core-private
  echo secret > $D/core/keys; chown -R 999:999 $D/core; chmod 700 $D/core; chmod 600 $D/core/keys
  echo t > $D/core-elsewhere; chown 999:999 $D/core-elsewhere; chmod 600 $D/core-elsewhere; ln $D/core-elsewhere $D/workspace/bot1/hardlink
  ln -s $D/core/keys $D/workspace/bot1/symlink
}
# What happens after prepare, as on a running computer: the core makes a file and a folder (with the umask start gives
# it), a session makes one.
after() {
  local um; um=$(DATA_SHARE=$1; core_umask)
  # the core as start runs it: its user with its six capabilities (dac_override lets it write in labib's folders)
  setpriv --reuid=999 --regid=999 --clear-groups --inh-caps=+setuid,+setgid,+kill,+dac_override,+chown,+fowner \
    --ambient-caps=+setuid,+setgid,+kill,+dac_override,+chown,+fowner sh -c "umask $um; echo n > $D/workspace/bot1/core-new.json; mkdir $D/workspace/bot1/core-new-dir; mkdir $D/home/.labib/core-profile"
  as 1000 3005 1000 sh -c "umask 0022; echo n > $D/workspace/bot1/session-new.txt"
}
PATHS="home home/.ssh home/.ssh/id_ed25519 home/.labib/core-profile workspace workspace/bot1 workspace/bot1/notes.md
workspace/bot1/by-session.txt workspace/bot1/by-core workspace/bot1/by-core/made.json workspace/bot1/core-private
workspace/bot1/core-new.json workspace/bot1/core-new-dir workspace/bot1/session-new.txt core core/keys"
matrix() {
  local w name u g gs p r
  for w in $WHO; do
    IFS=: read -r name u g gs <<< "$w"
    for p in $PATHS; do
      r=$(as "$u" "$g" "$gs" sh -c "f=$D/$p; [ -r \$f ] && printf r || printf -; [ -w \$f ] && printf w || printf -; if [ -d \$f ]; then [ -x \$f ] && printf x || printf -; fi")
      echo "$name $p $r"
    done
  done
}
# each path's "other" bits (paths not made yet are left out)
others() { local p; for p in $PATHS workspace/bot1/hardlink; do [ -e $D/$p ] && printf '%s %s\n' "$p" "$(( 0$(stat -c %a $D/$p) & 7 ))"; done; }

# prepare as the start runs it on a computer: root with only the capabilities hostd gives (COMPUTER_CAPS: no CAP_FSETID,
# so a setgid the kernel would drop is dropped here too; host1 2026-12-05: 0 of 652 folders)
HOSTD_CAPS=-all,+chown,+dac_override,+fowner,+setuid,+setgid,+setpcap,+kill
run_prepare() { # run_prepare acl|noacl
  local path=$PATH; [ "$1" = noacl ] && path=$W/noacl:$PATH
  mkdir -p $W/log $W/run
  env PATH="$path" LOG=$W/log RUN=$W/run FNS=$W/prepare.fns setpriv --bounding-set=$HOSTD_CAPS -- \
    bash -c 'set -euo pipefail; . "$FNS"; prepare; echo "share=$DATA_SHARE"'
}
run_case() { # run_case acl|noacl
  populate
  local before out; before=$(others | grep -v -e core-new -e session-new -e core-profile)
  out=$(run_prepare "$1" 2>&1)
  echo "$out" > $W/$1.out
  . $W/prepare.fns
  after "$(sed -n 's/^share=//p' $W/$1.out)"
  matrix > $W/$1.matrix
  same "$1: no file's \"other\" bits changed" "$before" "$(others | grep -v -e core-new -e session-new -e core-profile)"
  same "$1: nothing world-writable" "" "$(find $D -xdev ! -type l -perm -0002 | sed "s|$D/||")"
  stat -c '%u:%g %a' $D/workspace/bot1/hardlink > $W/$1.hardlink
  find $D/home $D/workspace -xdev -type d ! -perm -2000 | sed "s|$D/||" > $W/$1.nosetgid
  umount $D
}

run_case acl
check "with ACLs: prepare takes the ACL path and says so" "data: the agents' folders are shared with labib by ACL" "$(cat $W/acl.out)"
run_case noacl
check "without ACLs (gVisor's volume): prepare finishes and says which path it took" "(a gVisor volume): the agents' folders are shared with labib by group labib" "$(cat $W/noacl.out)"
check "without ACLs: the share is by group" "share=group" "$(cat $W/noacl.out)"
same "prepare ran without CAP_FSETID, as hostd gives it" "0" "$(env FNS=$W/prepare.fns setpriv --bounding-set=$HOSTD_CAPS -- bash -c 'printf %d $(( (0x$(awk "/CapEff/{print \$2}" /proc/self/status) >> 4) & 1 ))')"
same "without ACLs: every folder of the agents' is setgid, so what the core makes later is group labib's" "" "$(cat $W/noacl.nosetgid)"
same "every user's access to every file and folder is the same in both" "" "$(diff $W/acl.matrix $W/noacl.matrix)"
same "without ACLs: a hard link the agents' folders hold is not handed to them" "999:999 600" "$(cat $W/noacl.hardlink)"
# what the two give, spelt out (the report's table): labib and a session read and write everything in the agents' folders,
# the core's files there included (as the ACL u:labib:rwX gave), and the core's own data stays its own
g() { grep "^$1 $2 " $W/noacl.matrix | cut -d' ' -f3; }
same "labib writes what the core made before" "rw rwx rw" "$(g labib workspace/bot1/by-core/made.json) $(g labib workspace/bot1/by-core) $(g labib workspace/bot1/core-private)"
same "labib writes what the core makes after" "rw rwx rwx" "$(g labib workspace/bot1/core-new.json) $(g labib workspace/bot1/core-new-dir) $(g labib home/.labib/core-profile)"
same "a session (labib in labib-n05) has labib's access" "$(grep '^labib ' $W/noacl.matrix | cut -d' ' -f2-)" "$(grep '^session ' $W/noacl.matrix | cut -d' ' -f2-)"
same "labib's own private key stays 0600" "600" "$(populate; run_prepare noacl >/dev/null 2>&1; stat -c %a $D/home/.ssh/id_ed25519; umount $D)"
same "neither labib nor the egress's user can open the core's data" "-- -- -- ---" "$(g labib core/keys) $(g session core/keys) $(g labib-net core/keys) $(g labib-net core)"
same "the egress's user and nobody write nothing" "" "$(grep -E '^(labib-net|nobody) ' $W/noacl.matrix | awk '$3 ~ /w/')"
same "the core's user, without its capabilities, writes nothing of the agents' it didn't make" "" "$(grep '^core-user ' $W/noacl.matrix | grep -v -e by-core -e core-private -e core-new -e core-profile -e ' core' | awk '$3 ~ /w/')"
[ -n "${PREPARE_OUT:-}" ] && cp $W/acl.matrix $W/noacl.matrix "$PREPARE_OUT/"
[ -n "${PREPARE_KEEP:-}" ] && cp $W/*.out "$PREPARE_KEEP/"; rm -rf $W
echo "INFO prepare fails: $FAILS"
[ "$FAILS" = 0 ]
