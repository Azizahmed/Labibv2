# Network hold, phase 2: report

Branch `Azizahmed/nh-egress` from `a50ac6f`, 2026-12-04. What phase 2 built and how it differs from the design is in
`network-hold.md` §10. This file has the test results and what only the owner can do.

## Commits

- `1ba468b` the egress crate (`labib-egress`), the shared readers and rules (`labib-netrules`, also used by the door),
  the rules script (`labib-net-rules`), the integration test, `net-rules.json` with English words and `net-cases.json`.
- `a3910fc` image (iptables, `labib-net`, groups `labib-n00..n63` at gids 3000..3063, the binary, `labib-computer start`
  with the 64-group self-test and `net-ready`), hostd (`NET_ADMIN`/`NET_RAW` under gVisor only, `HOSTD_JOB_RUNTIME`,
  gVisor install steps fixed), the core's egress socket given group `labib-net`.
- `7ecbe84` `outward.list` says `netHold`; the Full access note (windows) and the phone's warning are softer where the
  hold is on (English and Arabic).
- `64cc7e2` fuzz targets (ClientHello, HTTP head, DNS) and the DNS fix the fuzzer found; design doc §10.

## Results

| Command | Result |
|---|---|
| `(cd labib/vmd && cargo test --locked)` | all pass except `labib-vmd` `protocol::screens_give_shots_frames_and_take_input_until_the_person_drives` (`unchanged` is `Null`): fails the same at `a50ac6f` on reruns (passed once on a fresh build), a timing flake this branch doesn't touch |
| `labib/vmd/crates/labib-egress/it/run.sh` | 66/66 PASS (egress 4.9 MB idle, 10.4 MB at 200 connections) |
| rules + egress + probes under rootless `runsc --net-raw` (spike's runsc) | rules load with `iptables-legacy-restore --noflush` and re-apply; probes for `labib-n05` and `labib-n63` pass, the person's traffic is not redirected |
| `cargo fuzz run -O <t> -- -max_total_time=60` (RUSTC_BOOTSTRAP=1, stable) | client_hello 395,537 runs, http_head 2,836,136, no crash; dns_message crashed before the fix, 19,150,389 runs clean after |
| `cargo clippy -p labib-netrules -p labib-egress --all-targets` | clean |
| `pnpm -C labib/packages/outward exec vitest run` | 233 passed |
| `pnpm -C apps/headless exec vitest run` | 100 passed, 1 skipped |
| `pnpm -C packages/mcp-bridge build && pnpm -C labib/packages/office-mcp build` | ok |
| `pnpm typecheck` | 33/33 |
| `pnpm exec turbo run test --continue` | failed: desktop `gateway.lan.test.ts` (known), ui `accounts.test.tsx` ×2 (known), mobile `pluralRules` (known flake; 3/3 alone), headless `e2e.test.ts` 9/10 timed out waiting for the computer to pair under the parallel run (10/10 alone in 6.75 s; not on the known list) |
| `docker build --target egress` | could not run: this machine's container engine (Kiri) has no DNS for builds or containers |

## What only the owner can do (root, never host1 until the yes)

The image's Docker end-to-end (§7 step 4), on a scratch Linux VM with dockerd, as root:

```sh
REL=20261130.0; ARCH=$(uname -m); URL=https://storage.googleapis.com/gvisor/releases/release/$REL/$ARCH
cd /tmp && curl -fsSLO $URL/gvisor.tar.bz2 && curl -fsSLO $URL/gvisor.tar.bz2.sha512 && sha512sum -c gvisor.tar.bz2.sha512
mkdir -p /opt/gvisor && tar xjf gvisor.tar.bz2 -C /opt/gvisor
/opt/gvisor/runsc install && /opt/gvisor/runsc install --runtime=runsc-net -- --net-raw && kill -HUP "$(pidof dockerd)"
# from a checkout of Azizahmed/nh-egress
docker build -f labib/images/computer/Dockerfile --build-arg WITH_VOXL=0 -t labib-computer:nh-egress .
CAPS="--cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add KILL"
# on a user-defined network with inter-container traffic off, as hostd puts every computer (the default bridge has no
# 127.0.0.11, so runs there missed host1's 12-05 failure), with the resolvers hostd gives under gVisor (HOSTD_DNS)
docker network create -o com.docker.network.bridge.enable_icc=false nh-e2e-net
NET="--network nh-e2e-net --dns 1.1.1.1 --dns 9.9.9.9 -e LABIB_DNS='1.1.1.1 9.9.9.9'"
docker volume create nh-e2e-data
eval docker run -d --name nh-e2e --runtime=runsc-net $CAPS --cap-add NET_ADMIN --cap-add NET_RAW -v nh-e2e-data:/data $NET \
  --security-opt no-new-privileges:true --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-egress
sleep 30; docker logs nh-e2e 2>&1 | grep 'network hold'   # network hold: on (64 session groups, egress self-test passed)
# /data is a volume, as on every real computer (gVisor has no POSIX ACLs on one: host1 2026-12-05). prepare says which
# way it shares the agents' folders, the start goes on, and the running core's umask keeps its files group-writable
docker logs nh-e2e 2>&1 | grep '^data:'   # data: no ACLs on /data (a gVisor volume): ... shared with labib by group labib ...
docker exec nh-e2e stat -c '%U:%G %A %n' /data/home /data/workspace /data/core   # labib:labib drwxr-s..., labib-core:labib-core drwx------
# the running core's umask (0002), from what it made since its start: gVisor's /proc/<pid>/status has no Umask line
docker exec nh-e2e sh -c 'find /data/home /data/workspace -xdev -user labib-core -newer /run/labib/headless.pid -printf "%y %g %m\n" | sort | uniq -c'   # d labib 2775, f labib 664
# names resolve for the person and for an agent session (through the egress); the start log says which resolvers
docker logs nh-e2e 2>&1 | grep '^dns:'   # dns: 1.1.1.1 9.9.9.9 (LABIB_DNS, from labib-hostd)
docker exec nh-e2e setpriv --reuid=labib --regid=labib --groups=labib getent hosts api.github.com      # an address
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n03 --groups=labib getent hosts api.github.com  # an address
# every agents' folder is setgid, and a file the core makes after the start is the agents' to write (the access table)
docker exec nh-e2e find /data/home /data/workspace -xdev -type d ! -perm -2000 ! -path /data/home/.gnupg/private-keys-v1.d   # nothing (gpg-agent resets its own folder's mode)
docker exec nh-e2e labib-computer as-core sh -c 'mkdir -p /data/workspace/e2e && echo core > /data/workspace/e2e/made-later.json'
docker exec nh-e2e stat -c '%U:%G %A' /data/workspace/e2e /data/workspace/e2e/made-later.json   # labib-core:labib drwxrwsr-x, -rw-rw-r--
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n03 --groups=labib sh -c 'echo s >> /data/workspace/e2e/made-later.json && echo writable'   # writable
docker exec nh-e2e rm -r /data/workspace/e2e
docker exec nh-e2e curl -s http://127.0.0.1:3199/health    # "ok":true,"core":true
# a session group with no chat is refused at once; the person goes straight out
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n00 --groups=labib bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3'   # 554 ...
docker exec nh-e2e setpriv --reuid=labib --regid=labib --groups=labib bash -c 'exec 3<>/dev/tcp/smtp.gmail.com/587; head -1 <&3'       # 220 ...
docker rm -f nh-e2e && docker volume rm nh-e2e-data
# the same image under runc, without the network capabilities: the hold must say it is off; its volume takes ACLs; hostd
# gives no resolvers there (Docker's 127.0.0.11 works under runc), and the start script leaves resolv.conf alone
docker run -d --name nh-runc --runtime=runc $CAPS -v nh-runc-data:/data --network nh-e2e-net --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-egress
sleep 30; docker logs nh-runc 2>&1 | grep -e 'network hold' -e '^data:'  # network hold: off, the rules could not be written ...; data: ... by ACL
docker exec nh-runc setpriv --reuid=labib --regid=labib --groups=labib getent hosts api.github.com   # an address
docker rm -f nh-runc && docker volume rm nh-runc-data && docker network rm nh-e2e-net
```

On host1, after the owner's yes: the hostd README "gVisor" steps, then `HOSTD_RUNTIME=runsc-net` and
`HOSTD_JOB_RUNTIME=runsc`, the new image, `labib/hostd/deploy/rehearse-gvisor.sh` on a copy of the latest backup (a
throwaway computer; below), and only after its PASS a rebuild of the owner's computer.

## After host1 (2026-12-04, `builds/2026-12-04-host1-gvisor/REPORT.md`)

host1 (systrap, no KVM, 1 vCPU) found four things; this branch fixes them on top of `Azizahmed/Labibv2` (`ebeb2f2`,
with level 2).

| Finding on host1 | Cause | Fix | Measured here (rootless runsc 20261130.0, systrap, pinned to 1 CPU) |
|---|---|---|---|
| the start self-test failed 4 of 8 starts | gVisor loses about 1 to 4% of REDIRECTed connects made at the same moment: the SYN never reaches the egress (it logs nothing, there is no accept to fix), waiting doesn't help, a fresh socket does | probes run 8 at a time and each tries up to 3 times (`probe --tries`, a wrong answer is never retried); every one of the 64 groups must still pass, with the person and the core; each probe is under `timeout` | old (64 at once, 1 try): 7 of 16 runs failed. New: 0 of 16 failed, 8 of 16 needed a second try for one group, about 1 s a run |
| a failed self-test left the hold off for the whole boot | the core read `net-ready` only when it started | the egress keeps running and `labib-computer netcheck` reruns the test after 15 s, 30 s, 1 min, ... up to 15 min (about an hour; `LABIB_NET_RETRY_DELAYS`), logging each run to `netcheck.log`; the core watches `net-ready` every 5 s and opens its socket when it appears (`net hold: on now: ...`); sessions started before that run unheld, and `outward.list` says `netHold` only once it is on | `it/run.sh`: a canary port taken so the test fails, the log says "off for now", no `net-ready`; freed, the recheck writes it and says "on: the self-test passed on run 2" |
| about half of a session's HTTPS to dual-stack names reset | the resolver handed sessions AAAA on an IPv4-only computer, and an AAAA answer replaced the name's A answer in the book, so the egress dialled IPv6 | no IPv6 route (checked at start and every minute): AAAA gets an empty answer and nothing is dialled over IPv6; A and AAAA are kept side by side; the egress tries the name's other addresses when the first fails; where IPv6 exists, AAAA passes as before | unit tests for both; the egress logs "no IPv6 route" at start |
| held downloads at 53% of the person's speed (26.5 vs 49.6 MB/s) | a 32 KB copy buffer: under systrap every read and write is a trap | 256 KB per direction (`splice(2)` and 1 MB were tried: slower and no better) | `it/gvisor.sh bench`, 50 MB, median of 5: held/person 90 to 109% over 7 runs (32 KB: 79 to 86% here) |

Results on this branch: `cargo test --locked` 160 passed, 1 failed (the known `labib-vmd` screens flake, untouched);
clippy clean; `it/run.sh` 127/127 PASS (egress 6.6 MB idle, 14.4 MB at 200 connections); `apps/headless` vitest 105
passed, 1 skipped; `pnpm typecheck` 33/33; `turbo run test --continue` fails only on the known desktop
`gateway.lan` and ui `accounts` ×2.

The second host1 run (`3ee577c`, `builds/2026-12-04-host1-gvisor-2/REPORT.md`) passed, and found that a
`labib-computer net` rerun deleted `/run/labib-net/*.pem` while the running egress kept its certificate, so the line
said "level 2 off" and sessions given the bundle path would fail TLS to the listed hosts. A rerun now keeps the running
egress and its files; if the files are gone it starts the egress again, which writes a new certificate. `it/run.sh`
checks both (137/137; the script before the fix fails 5 of them).

Moving the owner's computer to `runsc-net` (2026-12-05, `builds/2026-12-05-host1-move/REPORT.md`) failed and was
rolled back: `labib-computer prepare` ran `setfacl -R` on `/data/home` and `/data/workspace`, gVisor has no POSIX ACLs on
a Docker volume ("Operation not supported"), and `set -e` ended the start, so the container restart-looped. The 12-04
runs had no volume at `/data`. Now `prepare` tries an ACL on a scratch file in each folder: where it works, the ACL path
runs as before and logs `data: the agents' folders are shared with labib by ACL`; where it doesn't, it gives the same
access from owner, group and mode and logs `data: no ACLs on /data (a gVisor volume): ...`:

- every folder under `/data/home` and `/data/workspace` gets group `labib` and setgid, so what anyone makes there is
  group `labib`'s (group `labib` has one member, `labib`);
- what isn't `labib`'s own (the core's) gets group `labib` with group read and write, and search on folders: what
  `u:labib:rwX` gave. `labib`'s own entries are left as they are: its owner bits already came first under the ACL;
- the core runs with umask 0002 (`core_umask`), so what it makes later is group-writable, as the default ACL made it;
- "other" bits are never touched; symlinks, other filesystems and files with more than one link are skipped (a hard link
  in the agents' folders must not hand them a file from elsewhere);
- a change that fails logs a line and the start goes on.

What each user can do on `/data`, the same in both paths (`it/prepare.sh` builds this matrix for 16 paths and 5 users
in each path and checks that the two are equal):

| Who | `/data/home`, `/data/workspace` and all in them | `/data/core` |
|---|---|---|
| `labib` (the person's desktop and terminals, every agent program) | read and write everything there, its own and the core's, made before the start or after (a file the core makes later with mode 0600 stays the core's alone, in both paths) | nothing (0700) |
| an agent session (`labib` with primary group `labib-nNN` and `labib` beside it) | the same as `labib`: its programs are uid `labib`. The session group gives no file access in either path; a session's new files are group `labib-nNN` with ACLs, `labib` without | nothing |
| `labib-core` (the core) | everything, through `dac_override`, `fowner` and `chown`, in both paths; as a plain user, its own files and what "other" allows | its own, 0700 |
| `labib-net` (the egress) and any other user | only the "other" bits, unchanged in both: today the folders are 0755 and most files 0644, so it can list and read what is world-readable; it writes nothing | nothing |

The last row was so before and is unchanged here; closing it (0750 on `/data/home` and `/data/workspace`) is a separate
change. Tests: `it/prepare.sh` (run by `it/run.sh`) runs the script's own `prepare` on a tmpfs with ACLs and with a
`setfacl` that fails as gVisor's does, with real uids; the script before the fix fails 6 of its 16 checks.
`it/prepare-gvisor.sh <runsc>` runs it on a real gVisor volume (rootless runsc, a gofer-backed folder, where `setfacl`
says "Operation not supported"): it passes, and the old script stops with host1's errors.

Left as it is: real agent traffic under gVisor still loses about 1 to 2% of connects made in a burst (the program sees
a connect timeout and its own retry gets through). That is gVisor's, not the egress's, and `it/gvisor.sh selftest`
reproduces it for an upstream report.

### The second move (2026-12-05, `builds/2026-12-05-host1-move/REPORT.md`, "Second try")

With the no-ACL path the owner's computer came up under `runsc-net` (hold on, level 2 on, every count the same) and was
rolled back for two things none of the tests had: they ran containers on Docker's default bridge, and as a root that
had `CAP_FSETID`.

| Finding | Cause | Fix | Tests |
|---|---|---|---|
| no name resolved for anyone, the person's own traffic included | hostd puts computers on a user-defined network, where Docker's `resolv.conf` says `nameserver 127.0.0.11`: a resolver reached through NAT rules in the container's namespace, which gVisor's own network stack never passes through | under gVisor hostd gives each computer explicit resolvers, `HostConfig.Dns` and `LABIB_DNS`; `labib-computer dns` (run by `start` first, before the egress reads its upstreams) writes them into `/etc/resolv.conf` in place, keeping `search` and `options`, and logs `dns: ...`. The servers: `HOSTD_DNS`, else the host's own `resolv.conf` less loopback ones, else 1.1.1.1 and 9.9.9.9; hostd's start log names them. Under runc nothing changes | hostd: `Dns` and `LABIB_DNS` under gVisor only, and the setting's parsing; `it/run.sh`: `resolv.conf` starts as Docker's, where the person resolves nothing; after `dns` the person and a session (through the egress) resolve, and the egress's upstream is hostd's. The script before the fix fails all 6 |
| 0 of 652 folders setgid, so what the core makes later is `labib-core:labib-core 664`, read-only to the agents | without `CAP_FSETID` the kernel (and gVisor) drops setgid from a `chmod` by a caller outside the file's group; hostd gives no `FSETID`, and the start's root isn't in group `labib` | the `chmod g+s` runs as `setpriv --groups=labib`: root with `labib` among its groups, so the bit stays, with no new capability. New folders inherit setgid from their parent, new files the group; the core's umask 0002 now also applies to `labib-computer as-core` | `it/prepare.sh` runs `prepare` under hostd's bounding set (no `FSETID`) and checks every folder is setgid and the matrix; `it/prepare-gvisor.sh` adds a gVisor tmpfs with real owners, where the core makes a folder and files after the start and a session writes them. `it/run.sh` checks `as-core`'s umask follows the path. The script before the fix fails 3 checks in `prepare.sh`, 1 more in `it/run.sh`, and 2 in `prepare-gvisor.sh` |

Why these and not the others:

- **DNS.** Of the two options, explicit resolvers from hostd are the smaller change. `HostConfig.Dns` alone isn't
  enough: on a user-defined network it only sets the upstreams of Docker's resolver, and `resolv.conf` still says
  127.0.0.11, so the start script writes the file. The other option was the egress serving everyone, with `labib-net`
  forwarding upstream. It would put the person's own lookups behind a process meant for the agents' sessions: if the
  egress were down, nobody could resolve, and it would see the person's lookups, which the hold never reads now.
  Security effect: the computer's lookups go to the host's resolvers (or the configured ones) instead of Docker's,
  which forwarded to the same servers. The sessions' lookups still go through the egress, which asks those servers.
  No capability changes. The computers' isolation from each other (`enable_icc=false`) doesn't depend on DNS.
- **setgid.** The bit is set by a root that has group `labib` for that one command, which `SETGID` (already given)
  allows. `CAP_FSETID` was the other option. It would let the start's root, and anything it runs before dropping
  capabilities, keep setuid and setgid bits on files it writes or changes, which hostd has never given a computer.
  The third option was a shared primary group for the core and the agents, a bigger change. It would touch every
  service's user, the session groups and the core's own data: the core's private files would then be group-shared,
  and `/data/core` 0700 would have to carry that alone. Security effect: none added. Group `labib` has one member,
  `labib`, and the access table above is unchanged; the matrix test checks that.

The end-to-end commands above now run on a user-defined network with `enable_icc=false`, given the resolvers hostd
would give. They check names for the person and a session, that every agents' folder is setgid, and that a session
can write a file the core makes after the start.

**The rehearsal.** `labib/hostd/deploy/rehearse-gvisor.sh <backup.tar>` runs as root on host1 after the new hostd is
deployed and before the owner's rebuild. It refuses to start if hostd has no room (raise `MAX_COMPUTERS` by one for
the run) or if memory would fall under the watchdog's floor. It then:

1. makes a throwaway computer through hostd and checks its runtime, network, `Dns` and `LABIB_DNS`, and that it has
   no `FSETID`;
2. stops it and restores the backup into its new volume with a job container under the jobs' runtime, with no
   network, checking the entry count and the hashes of `bots.json` and `threads.json`;
3. turns off what could act for the owner in the copy: routines, channels, phone pairing and devices, and the relay.
   It also runs with `LABIB_QUIET=1` and without the backend's token;
4. starts it and runs the whole check list:
   - the start's `dns:`, `data:` and hold lines, and no restarts;
   - names for root, the person and a session;
   - zero folders without setgid, and a file the core makes after the start that a session can write;
   - step 5 option A: health, the certificate's constraints, dates and missing key, a session's read and its refused
     write, the fallback, the person direct, SMTP 554 vs 220, dual-stack names;
   - the copy's data against the backup, and the public address;
5. deletes it through hostd and checks that its container, volume and backups are gone, and that the other computers
   and `hostd.env` are unchanged.

It prints PASS, FAIL and INFO lines and a verdict. Only after PASS is the owner's computer rebuilt.

### The third move (2026-12-05, `1adce8e`, REPORT.md "Third try"): moved

The rehearsal ran first, then the owner's computer moved to `runsc-net` and every check passed. Four things came back
for the repo:

- **The rehearsal script.** Docker 28 refuses `{{join .HostConfig.Dns " "}}`, so it now ranges over the list. The
  restore job's `tar -tf | head -1` died of SIGPIPE under `pipefail` (exit 141), so it now uses `sed -n 1p`; the
  other `head -1` in pipes were changed too.
- **Two checks that were wrong.**
  - gpg-agent (labib's own) resets `/data/home/.gnupg/private-keys-v1.d` to 770 each time it starts, and the core
    never writes there, so the setgid check now leaves that folder out.
  - gVisor's `/proc/<pid>/status` has no `Umask:` line, and the core runs as `node …/headless.mjs`, not
    `labib-headless`. The umask check now reads it from what the running core has made since
    `/run/labib/headless.pid`: all of it must be group `labib` and group-writable, and folders setgid. The end-to-end
    commands above do the same.
- **The wake outage, 00:13 to 00:20.** The old compose file declared `labib-computers`, so the redeploy's `compose
  down` removed it while the owner's computer slept. A stopped container keeps its network's ID, so even a network
  made again by that name couldn't start it.
  - hostd now repairs this at its start and before every start or wake. It makes the network again if it's gone
    (inter-container traffic off), drops the stale endpoint and joins the computer by name, which is the fix done by
    hand on host1.
  - The new compose file never declares the computers' network, and a test checks that.
  - The rehearsal checks that every computer's network exists and isn't a compose project's.
  - The README's move steps now say what happens at `down`/`up`.
  - Tests: a sleeping computer whose network was removed wakes on a knock, including when the name was made again
    by hand; a restarted hostd rejoins stopped computers. Without the repair all three fail.
- **Plan sizes (unchanged).** host1's `hostd.env` has `MAX_CPUS=1` and a 4-digit `MAX_MEMORY_MB`, at least the
  owner's 2500. The old hostd cut a request down to those caps, which is why the owner's computer is 1 CPU / 2500 MB.
  The new one answers `409 too_big`, so the app never shows a size the computer doesn't have. Every plan asks for more
  (Starter 2 vCPU / 4 GB, the others 4 vCPU and 8 to 32 GB), so on host1:
  - **A new paid computer** doesn't get that far today: with `MAX_COMPUTERS=1` and the owner's computer there, the
    backend finds no host with room. With room, the create gets `too_big`, is retried 8 times over about 20 minutes,
    and the app then says "Setting up didn't finish. We're on it; write to support if it takes more than a day."
  - **A plan change or renewal that resizes** the owner's (or any) computer gets `too_big` 5 times over about 4
    minutes, and the job then fails with no give-up step. The computer keeps its size and keeps working, but the app
    keeps saying "Awake, and being resized to your plan" until someone clears `resizing`.
  - To serve a plan on host1, raise `MAX_CPUS` and `MAX_MEMORY_MB` to its size if the host can hold it; host1 has
    about 4.5 GB available. A give-up for a failed resize is backend work, not done here.

### host1 rerun (after the owner's yes; the same throwaway container as before, never the owner's computer)

```sh
# 1. image from this branch, as before
cd /srv/labib/scratch && rm -rf nh-egress && mkdir nh-egress && git -C <checkout> archive <commit> | tar x -C nh-egress
cd nh-egress && docker build -f labib/images/computer/Dockerfile --build-arg WITH_VOXL=0 --build-arg LABIB_CARGO_JOBS=1 -t labib-computer:nh-egress .
# 2. the end-to-end container, 1 CPU like the owner's
CAPS="--cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add KILL"
#    with a volume at /data, as hostd gives every computer (the 12-04 runs had none and missed host1's 12-05 failure)
# on a user-defined network with inter-container traffic off, as hostd puts every computer (the default bridge has no
# 127.0.0.11, so runs there missed host1's 12-05 failure), with the resolvers hostd gives under gVisor (HOSTD_DNS)
docker network create -o com.docker.network.bridge.enable_icc=false nh-e2e-net
NET="--network nh-e2e-net --dns 1.1.1.1 --dns 9.9.9.9 -e LABIB_DNS='1.1.1.1 9.9.9.9'"
docker volume create nh-e2e-data
eval docker run -d --name nh-e2e --runtime=runsc-net --cpus 1 --memory 2g $CAPS --cap-add NET_ADMIN --cap-add NET_RAW -v nh-e2e-data:/data $NET \
  --security-opt no-new-privileges:true --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-egress
sleep 40; docker logs nh-e2e 2>&1 | grep 'network hold'   # on (...; N group(s) needed a second try; level 2 ...)
docker inspect -f '{{.RestartCount}} {{.State.Status}}' nh-e2e   # 0 running
# /data is a volume, as on every real computer (gVisor has no POSIX ACLs on one: host1 2026-12-05). prepare says which
# way it shares the agents' folders, the start goes on, and the running core's umask keeps its files group-writable
docker logs nh-e2e 2>&1 | grep '^data:'   # data: no ACLs on /data (a gVisor volume): ... shared with labib by group labib ...
docker exec nh-e2e stat -c '%U:%G %A %n' /data/home /data/workspace /data/core   # labib:labib drwxr-s..., labib-core:labib-core drwx------
# the running core's umask (0002), from what it made since its start: gVisor's /proc/<pid>/status has no Umask line
docker exec nh-e2e sh -c 'find /data/home /data/workspace -xdev -user labib-core -newer /run/labib/headless.pid -printf "%y %g %m\n" | sort | uniq -c'   # d labib 2775, f labib 664
# names resolve for the person and for an agent session (through the egress); the start log says which resolvers
docker logs nh-e2e 2>&1 | grep '^dns:'   # dns: 1.1.1.1 9.9.9.9 (LABIB_DNS, from labib-hostd)
docker exec nh-e2e setpriv --reuid=labib --regid=labib --groups=labib getent hosts api.github.com      # an address
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n03 --groups=labib getent hosts api.github.com  # an address
# every agents' folder is setgid, and a file the core makes after the start is the agents' to write (the access table)
docker exec nh-e2e find /data/home /data/workspace -xdev -type d ! -perm -2000 ! -path /data/home/.gnupg/private-keys-v1.d   # nothing (gpg-agent resets its own folder's mode)
docker exec nh-e2e labib-computer as-core sh -c 'mkdir -p /data/workspace/e2e && echo core > /data/workspace/e2e/made-later.json'
docker exec nh-e2e stat -c '%U:%G %A' /data/workspace/e2e /data/workspace/e2e/made-later.json   # labib-core:labib drwxrwsr-x, -rw-rw-r--
docker exec nh-e2e setpriv --reuid=labib --regid=labib-n03 --groups=labib sh -c 'echo s >> /data/workspace/e2e/made-later.json && echo writable'   # writable
docker exec nh-e2e rm -r /data/workspace/e2e
# 3. eight starts: each must say "on" and "level 2 for the listed services" (a rerun keeps the running egress and its
#    certificate); an "off for now" must be followed by "on: the self-test passed on run N"
for i in 1 2 3 4 5 6 7 8; do docker exec nh-e2e labib-computer net; done
docker exec nh-e2e ls /run/labib-net   # bundle.pem ca.pem
docker exec nh-e2e sh -c 'cat /var/log/labib/netcheck.log 2>/dev/null'   # only after an "off for now"
docker logs nh-e2e 2>&1 | grep 'net hold'                           # the core: "on now" if it started before a pass
# 4. the old diagnosis (raw loss, for the gVisor report): scripts/nh-host1/probe-diag.sh, with --tries 1 added to its probe
# 5. dual-stack names as a session, without -4: all must answer 200. A real session trusts Labib's certificate through
#    its environment (CURL_CA_BUNDLE and the rest, level 2); the bundle also holds the system's roots, so it serves every
#    name. Without it, github.com (a level 2 host) refuses the certificate and is held whole from then on.
for u in https://www.google.com https://example.com https://registry.npmjs.org/ https://github.com; do for i in 1 2 3 4 5; do
  docker exec nh-e2e setpriv --reuid=labib --regid=labib-n03 --groups=labib env CURL_CA_BUNDLE=/run/labib-net/bundle.pem \
    curl -s -o /dev/null -w "%{http_code} $u\n" "$u"; done; done
# 6. throughput: scripts/nh-host1/bench-in.sh direct, then held; held must be within 15% of direct
docker cp scripts/nh-host1/bench-in.sh nh-e2e:/tmp/ && docker exec nh-e2e bash /tmp/bench-in.sh direct && docker exec nh-e2e bash /tmp/bench-in.sh held
# 7. clean up
docker rm -f nh-e2e && docker volume rm nh-e2e-data && docker network rm nh-e2e-net && docker rmi labib-computer:nh-egress
```

## Not built in phase 2

The core's "internet paused" message while the egress restarts, the retry count on a settled card, the core restarting
the egress (the start script's loop does it), and TLS termination (phase 3; the handshake-abort classifier is ready).

## Next step

Run the scratch-VM commands above; if the logs say "network hold: on" and the two SMTP lines differ as shown, phase 2
is ready for host1, and phase 3 (the name-constrained CA) can start.
