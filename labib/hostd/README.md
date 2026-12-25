# labib-hostd

Runs Labib's cloud computers as containers on one host, behind a narrow API the backend calls
(`labib/server/src/adapters/compute/host.ts`, `COMPUTE_PROVIDER=host`; docs/DEV-PLAN.md, phase B). Adding a host means
running this on it and adding it to the backend's `COMPUTE_HOSTS`.

```
backend (CranL) ──HTTPS + Bearer──► nginx host1.labib.bot ──► labib-hostd 127.0.0.1:8787 ──► docker-socket-proxy 127.0.0.1:2375 ──► Docker
phone / app ─────HTTPS / WSS─────► nginx <id>.c.labib.bot ──► 127.0.0.1:<port> ──► container lc-<id> (gateway :7443, gVisor)
```

| Piece | What |
|---|---|
| `src/hostd.ts` | the computers: container `lc-<id>` from the host's image under gVisor (`HOSTD_RUNTIME`, default `runsc`), volume `labib-c-<id>` at `/data`, network `labib-computers-isolated` (computers can't reach each other), `CapDrop: ALL` plus only `COMPUTER_CAPS`, `--cpus` / `--memory` (no swap) / `--pids-limit` / `--shm-size`, `no-new-privileges`, its port on **127.0.0.1 only**; start (waits for `/api/health`), pause and stop (`docker stop`: a computer boots in 2–4 s, so a sleeping one holds no memory), delete, resize (`docker update`), rebuild (new container from the current image, same volume), backups (a short job container tars the volume into `BACKUP_DIR/<id>/`, 7 kept per kind; one at a time per computer, a second request joins the running one; the agents' programs and caches are left out, `BACKUP_EXCLUDES` in `src/hostd.ts`, sign-ins and the people's data are not; unfinished `.part` archives are removed on failure and at start), the nginx map, the memory watchdog |
| `src/http.ts` | the API: `Authorization: Bearer <HOSTD_TOKEN>` on every `/v1` route, a rate limit per address, errors as `{error:{code,message}}` |
| `src/docker.ts` | the Docker Engine API calls, over HTTP to docker-socket-proxy (never the raw socket) |
| `deploy/` | `setup-host.sh` (a new Ubuntu or Debian host, ARM64 or x86_64), `check-computer.sh` (what a computer needs from its host, checked inside one; `RUNTIME=runc PLATFORM=linux/arm64` checks another processor's image under emulation, without gVisor), `compose.yml` (hostd + the proxy), nginx sites, `labib-nginx-sync` (certificates and reloads on the host), `labib-host-firewall` |

Docker is the only state: a computer's id, host port and idempotency key are labels on its container.

## API

| Route | Does |
|---|---|
| `GET /health` | `{ok:true}` (no token) |
| `GET /v1/info` | computers, running, `maxComputers`, the largest computer it takes (`maxCpus`, `maxMemoryMb`, `maxDiskGb`: the backend places a bigger plan on another host), the host's `memAvailableMb`, `minAvailableMb` and `diskFreeMb`, its processor (`arch`), `transfers: 1` when it can move computers, `offsite: 1` when it can send copies off the server, the image and whether it is present, `rebootRequired` (`null`: the host doesn't say; below, "Updates that need a restart"), and `memoryRestarts: [{id, at}]`: the computers that ran out of memory and were started again within a day (below) |
| `POST /v1/computers` `{idempotencyKey, cpu, memoryMb, port, env}` | create and start one; waits for its health, then (up to `PUBLIC_TIMEOUT_SECONDS`) for its public address. Refused with `503 low_memory` before anything is made when there is no memory for it. `env` keys must be `LABIB_*` and include `LABIB_CLOUD_CONTROL_TOKEN`; hostd adds `LABIB_CLOUD_PORT` and `LABIB_CLOUD_PUBLIC_URL` |
| `POST /v1/computers/lookup` `{idempotencyKey}` | the computer made with that key (a retried create) |
| `GET /v1/computers/:id` | `{id, status, publicUrl, cpu, memoryMb}` |
| `POST /v1/computers/:id/start` \| `pause` \| `stop` \| `rebuild` | as named; `start` takes `{copy: true}` for one opened only to be copied from after its plan ended: it needs 1 GB free, not its whole size |
| `POST /knock/:id` (`X-Labib-Knock: <KNOCK_TOKEN>`, nginx only; `X-Labib-Path`) | the computer's address got no answer: one in idle sleep (`pause`, or stopped by the watchdog) is started when the path is the apps' channel `/secure`, a Telegram delivery `/telegram/…` or another chat channel's webhook `/hooks/<platform>/<channel>` (WhatsApp, Teams); always `503` (`waking`, `asleep`, `stopped`, `not_ready`) so the client tries again. One stopped by `stop` (on hold, plan ended) never wakes this way. host1.labib.bot answers it `404` |
| `POST /v1/computers/:id/resize` `{cpu, memoryMb}` | new limits |
| `DELETE /v1/computers/:id` | the container, its volume, its backups |
| `GET/POST /v1/computers/:id/backups`, `DELETE …/backups/:bid`, `POST …/backups/:bid/restore` | backups |
| `POST /v1/computers/:id/export` `{key}` | moving: a fresh backup and its SHA-256. This, `import` and `fill` take minutes: each answers at once how it is going, and asking again with the same key never does the work twice |
| `POST /v1/computers/:id/backups/:bid/grant` | moving: one download of that archive, within 2 minutes |
| `GET /transfer` (header `x-labib-grant`, no token) | moving: the archive, to the host holding the grant |
| `POST /v1/computers/:id/import` `{key, from, grant, …}` | moving: fetch an archive from another host, check its size and SHA-256; checks the disk first |
| `POST /v1/computers/:id/fill` `{key, backupId, arch}` | moving: put it in a computer that was never started, compare every file, and make it wait at its start until the backend says it may work |
| `GET /v1/computers/:id/work/:what/:key` | how an `export`, `import`, `fill`, `send` or `check` is going (a `fetch` is asked about as `import`) |
| `POST /v1/computers/:id/moved` `{to}` | it lives at `to` now: never started here again, its visitors sent on; `null` takes that back |
| `POST /v1/computers/:id/offsite/send` `{key, about, secret, limitMs, backupId, partBytes, urls}` | encrypt a backup and send it to the store, one part to each address (below, "Copies off the server"). These three answer at once, as `export` does |
| `POST /v1/computers/:id/offsite/check` `{key, about, secret, limitMs, url, storedBytes, sizeBytes, sha256}` | read a copy back and compare it with what was sent |
| `POST /v1/computers/:id/offsite/fetch` (the same, and `backupId`) | bring a copy back into the backups of a computer made for it, for `fill` |
| `DELETE /v1/computers/:id?kept=1` | delete the copy a move left behind; refused (`409 not_moved`) for a computer that didn't move away |

Each computer gets exactly the size the backend asks for, its plan's (`labib/server/src/plans.ts`: Starter 2 vCPU /
4 GB / 12 GB up to Ultra and Scale 4 / 32 / 80), as AppuBot's computers did. `MAX_CPUS`, `MAX_MEMORY_MB` and `MAX_DISK_GB`
are the host's safety caps: a request above one is refused (`409 too_big`), never cut down, so the app always shows what
the computer has. Past `MAX_COMPUTERS` a create is refused (`409 host_full`). Making a computer and starting one follow the same rule: with its
whole size in use the host must keep `MIN_AVAILABLE_MB` free, else `503 low_memory`; the watchdog stops every running computer
when the host falls under it. A computer made for a move (`start: false`) uses no memory yet, so it is made, and its start looks.
The backend asks each host first, tries the next one with room when a host says `low_memory` or `host_full`, and after any other
error tries no other host, because the computer may exist already.

**A computer that ran out of memory.** Under gVisor one program over the computer's memory ends the whole computer, and Docker
starts it again. hostd reads Docker's events every `WATCHDOG_SECONDS`: `oom`, then `die`, then `start` of the same container.
A crash, a kill and a stop have no `oom`. `docker inspect` can't tell, because `OOMKilled` is `false` again once the computer
has started. Docker remembers its last 256 events, so a restart of Docker at that moment can hide one; none is made up. The
backend writes the owner a notice, one an hour at most.

**Updates that need a restart.** Ubuntu and Debian leave `/var/run/reboot-required` when an update (a new kernel) works only after a
restart. `labib-nginx-sync` runs as root on the host and writes `yes` or `no` into `/var/lib/labib-host/reboot-required` every minute;
hostd sees only that folder, read-only (`HOST_DIR`). The host's `/run` isn't mounted, because Docker's socket is in it. A note older than
an hour, or none (Alpine, or an old `labib-nginx-sync`), is `null`. The backend writes to the owner once and once more when it is
done. Nothing restarts by itself.

## Settings

| Variable | Default | |
|---|---|---|
| `HOSTD_TOKEN` | — | required, 32+ characters; the same value is this host's `token` in the backend's `COMPUTE_HOSTS` |
| `KNOCK_TOKEN` | — | required, 32+ characters; nginx sends it with a knock (`/etc/nginx/labib/knock-token.conf`, below) |
| `HOSTD_RUNTIME` | `runsc` | the OCI runtime of the computers and their backup jobs: gVisor. A runtime Docker doesn't have refuses creates (`503 no_runtime`); `runc` only on a development host. `runsc-net` (gVisor with `--net-raw`, "gVisor" below) turns the agents' network hold on |
| `HOSTD_JOB_RUNTIME` | the computers' | the runtime of backup and restore jobs when it should differ: `runsc` while the computers run under `runsc-net` |
| `HOSTD_DNS` | the host's resolvers | under gVisor only: the DNS servers a computer uses (IP addresses, space- or comma-separated, 3 at most). gVisor can't reach Docker's own resolver (127.0.0.11) on the computers' network, so hostd gives the servers itself (`HostConfig.Dns`, and `LABIB_DNS`, which the start script writes into `/etc/resolv.conf`). Unset: the `nameserver` lines of the host's `/etc/resolv.conf` (hostd runs on the host's network), less loopback ones (systemd-resolved's 127.0.0.53 is the host's alone); none left: 1.1.1.1 and 9.9.9.9. hostd's start log names them. A host whose only resolver is 127.0.0.53 should set it to the upstreams `resolvectl status` lists |
| `CHROMIUM_NO_SANDBOX` | 0 | 1: Chromium on the computers runs with `--no-sandbox`. A fallback for a host without gVisor only |
| `IMAGE` | `labib-computer:latest` | the computer image, local to the host (the backend cannot pick another) |
| `MAX_COMPUTERS`, `MAX_CPUS`, `MAX_MEMORY_MB`, `MAX_DISK_GB` | 1, 4, 32768, 80 | safety caps (the largest plan); above one a request is refused, not shrunk |
| `DISK_LIMIT` | `quota` | `quota`: the computer's volume gets its plan's disk as an XFS project quota (below, "Disk"); `none`: no limit (development hosts) |
| `PIDS_LIMIT`, `SHM_MB` | 2048, 512 | per computer (Chromium needs the shared memory) |
| `NO_NEW_PRIVILEGES` | 1 | 0 only where Docker refuses it (a confined snap Docker) |
| `MIN_AVAILABLE_MB`, `WATCHDOG_SECONDS` | 800, 15 | the memory watchdog (0: off) |
| `COMPUTER_DOMAIN` | `c.labib.bot` | a computer is `https://<id>.<COMPUTER_DOMAIN>` |
| `PORT_FIRST`, `PORT_LAST` | 32100, 32199 | host ports for the computers (127.0.0.1) |
| `NETWORK` | `labib-computers-isolated` | a bridge with `enable_icc=false`; hostd makes it when missing and refuses one where computers can reach each other (`503 network_shared`) |
| `MAP_FILE`, `BACKUP_DIR`, `BACKUPS_KEPT` | `/nginx/computers.map`, `/srv/labib/backups`, 7 | |
| `HOST_DIR` | `/host` | the host's notes for hostd, read-only (`/var/lib/labib-host` on the host): `reboot-required` |
| `BACKUP_RESERVE_MB` | 10240 | the free disk a backup must leave; one that might leave less isn't begun (below, "Room for a backup") |
| `OFFSITE_MB_PER_S` | 20 | how fast a copy goes to the store and is read back, in MB a second, so the computers keep the disk and the line (0: no limit). Bringing one back has no limit |
| `READY_TIMEOUT_SECONDS`, `PUBLIC_TIMEOUT_SECONDS` | 120, 240 | |
| `DOCKER_URL`, `PORT`, `HOST`, `RATE_LIMIT_PER_MIN` | `http://127.0.0.1:2375`, 8787, `127.0.0.1`, 120 | hostd runs on the host's network, on loopback only |

## Deploy: Ubuntu or Debian (a new host: Oracle Cloud, OVH; x86_64 or ARM64)

`deploy/setup-host.sh` does everything on the host, the same way on both processors: XFS with project quotas, Docker, gVisor
(checked by its sha512), the firewall, nginx and certificates, `hostd.env` with limits worked out from the machine, both images
built there (so for its own processor), and hostd. It can be run again: tokens, disk and certificates are kept.

**Have ready:**

| | Oracle Cloud, `oci1` | OVH SYS-GAME-2, `ovh1` |
|---|---|---|
| Machine | `VM.Standard.E5.Flex` (AMD, x86_64): 8 threads, 31 GB, Ubuntu 24.04 (not Oracle Linux) | Ubuntu 24.04 x86_64, the two disks in RAID-1, one partition left empty |
| `LABIB_DISK` | a 150 GB block volume, attached paravirtualized: `/dev/sdb` | the empty partition: `/dev/md3` |
| Provider's firewall | the subnet's security list: TCP 80 and 443 in, from anywhere | none by default |
| DNS (A records) | `oci1`, `*.oci1.c` → its public IP | `ovh1`, `*.ovh1.c` → its public IP |

Oracle's IP should be a *reserved* public IP: an ephemeral one changes when the machine is made again.

```sh
# on your machine, from the repository: an export with Unix line endings, over SSH (the host needs no access to GitHub)
git -c core.autocrlf=false archive HEAD | ssh ubuntu@<ip> 'mkdir -p labib && tar -x -C labib'
# on the host
lsblk                                                     # find the empty disk
sudo LABIB_HOST_NAME=oci1 LABIB_DISK=/dev/sdb bash labib/labib/hostd/deploy/setup-host.sh
sudo bash labib/labib/hostd/deploy/check-computer.sh --run labib-computer:latest       # must end in VERDICT: PASS
```

The limits it writes (`setup-host.sh limits <memory MB> <processors> <disk GB>` prints them for any machine; change them in
`/srv/labib/hostd.env`, then `docker compose -p labib-hostd up -d` in `deploy/`):

| Machine | `MAX_COMPUTERS` | `MAX_CPUS` | `MAX_MEMORY_MB` | `MAX_DISK_GB` | `MIN_AVAILABLE_MB` | Largest plan |
|---|---|---|---|---|---|---|
| `oci1`: E5.Flex, 8 threads / 31 GB / 150 GB volume | 10 | 4 | 8192 | 20 | about 3100 | Pro |
| Oracle's free ARM64 A1.Flex, 2 OCPU / 12 GB / 150 GB volume (not used) | 9 | 2 | 4096 | 12 | 1190 | Starter |
| A1.Flex, 4 OCPU / 24 GB / 150 GB volume (not used) | 10 | 4 | 8192 | 20 | 2390 | Pro |
| SYS-GAME-2, 64 GB / about 890 GB | 55 | 4 | 16384 | 40 | 6400 | Max (`LABIB_MAX_MEMORY_MB=32768` and `MAX_DISK_GB=80` for Ultra) |

`MAX_COMPUTERS` counts every computer kept, asleep or awake, each with its whole 12 GB of disk set aside. Quotas are ceilings,
not reservations, so on a 150 GB volume 30 light testers fit as long as they stay under about 4 GB each: that is a choice to
make (`LABIB_MAX_COMPUTERS=30`) and `df -h /srv/labib/disk` a number to watch. How many are awake at once is held by memory:
a start needs the plan's whole size free above `MIN_AVAILABLE_MB`.

**Then register it**, beside the others and never instead of them (a computer's id names its host): the panel's Servers page,
or one entry per host in the backend's `COMPUTE_HOSTS`:

```json
[{"name":"host1","url":"https://host1.labib.bot","token":"…"},
 {"name":"oci1","url":"https://oci1.labib.bot","token":"…"},
 {"name":"ovh1","url":"https://ovh1.labib.bot","token":"…"}]
```

A new computer goes to the host with the most free places among those that take its size, so once `oci1` is registered it gets
the new ones; set a host to draining in the panel to stop that. The processor is the host's own matter: each builds its image,
and nothing in `COMPUTE_HOSTS` names it. A computer's files are the same on both, but what it installed for one processor
(agents' programs, `node_modules` with native parts) isn't: a backup leaves the agents' programs out (`BACKUP_EXCLUDES`)
and the core installs them again; a project's own packages have to be installed again.

The one-line `enrol.sh` the panel offers does less: it expects Docker, gVisor and nginx to be there already.

## Deploy (an Alpine host with Docker and nginx; the Hostinger host is `host1`)

Build from a clean export of the repository, so no `node_modules` ends up in a build context:

```sh
git clone https://github.com/Azizahmed/Labibv2 /srv/labib/src && cd /srv/labib/src   # or git pull
rm -rf /srv/labib/ctx && mkdir -p /srv/labib/ctx && git archive HEAD | tar -x -C /srv/labib/ctx
cd /srv/labib/ctx
docker build -f Dockerfile.hostd -t labib-hostd:latest .
docker build -f labib/images/computer/Dockerfile -t labib-computer:latest .   # with voxl: long on 2 vCPU
```

Then, once:

```sh
mkdir -p /etc/nginx/labib/certs /etc/nginx/labib/map /srv/labib/backups /var/lib/labib-acme
chown 1000:1000 /etc/nginx/labib/map /srv/labib/backups  # hostd runs as uid 1000 and writes only these
touch /etc/nginx/labib/map/computers.map && chown 1000:1000 /etc/nginx/labib/map/computers.map
rnd() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
KNOCK=$(rnd)
# MAX_COMPUTERS: how many plan-sized computers this host's memory holds (a Starter is 4 GB; keep the watchdog's 800 MB free)
( umask 077; printf 'HOSTD_TOKEN=%s\nKNOCK_TOKEN=%s\nMAX_COMPUTERS=1\n' "$(rnd)" "$KNOCK" > /srv/labib/hostd.env )
# nginx sends the knock token (@labib_knock in labib-computers.conf includes this file); root-only, nginx reads it as root
( umask 077; printf 'proxy_set_header X-Labib-Knock "%s";\n' "$KNOCK" > /etc/nginx/labib/knock-token.conf )
cp deploy/nginx/*.conf /etc/nginx/http.d/
install -m 0755 deploy/labib-nginx-sync /usr/local/bin/ && install -m 0755 deploy/labib-nginx-sync.initd /etc/init.d/labib-nginx-sync
/usr/share/acme.sh/acme.sh --home /root/.acme.sh --issue -d host1.labib.bot -w /var/lib/labib-acme --server letsencrypt --keylength ec-384
/usr/share/acme.sh/acme.sh --home /root/.acme.sh --install-cert -d host1.labib.bot --ecc --fullchain-file /etc/nginx/labib/certs/host1.labib.bot.crt \
  --key-file /etc/nginx/labib/certs/host1.labib.bot.key --reloadcmd "nginx -t -q && nginx -s reload"
nginx -t && nginx -s reload
rc-update add labib-nginx-sync default && rc-service labib-nginx-sync start
cd labib/hostd/deploy && docker compose -p labib-hostd up -d
curl -s https://host1.labib.bot/health                    # {"ok":true}
```

The certificate for `host1` needs the site's port-80 block first: copy the confs, `nginx -t && nginx -s reload`, then
issue. Until its certificate exists nginx refuses the 443 block, so issue it with only the port-80 server in place, or
start with a temporary self-signed pair at that path.

Computers' certificates: `labib-nginx-sync` gets one per computer from Let's Encrypt when it appears in the map. nginx's
workers read a computer's key at the handshake (the certificate is chosen by name), so its key is group `nginx`, mode 0640. With a
wildcard certificate for `*.c.labib.bot` (acme.sh `dns_namecheap`, which needs Namecheap API access), put
`WILDCARD_DIR=/path/with/fullchain.pem+key.pem` in `/etc/conf.d/labib-nginx-sync` and it is linked instead.

On the backend (CranL, `labib-api`): `COMPUTE_PROVIDER=host` and
`COMPUTE_HOSTS=[{"name":"host1","url":"https://host1.labib.bot","token":"<HOSTD_TOKEN>"}]`.

**On a host that runs other services:** keep the hard limits, keep the watchdog on, and never restart Docker; nginx is only
ever reloaded after `nginx -t`.

## Moving computers

The owner moves one computer, or everything on a server, from the admin console (Servers, "Move computers between servers").
The backend does it (`labib/server/src/services/moves.ts`), one computer at a time per host, and goes on by itself after a
restart. Nobody copies anything by hand. **The first time on real servers: [FIRST-MOVE.md](FIRST-MOVE.md).**

| Step | What happens | The person |
|---|---|---|
| `queued` | its turn; the target must be active, updated, with the image, a place, and the plan's CPU, memory and disk | works |
| `reserving` | an empty computer is made on the target, with the same id, until its new address answers | works |
| `waiting` | an agent at work finishes, 30 minutes at most | works |
| `closing` | the computer finishes what it runs and is stopped | **waits** |
| `saving` | a fresh backup with its SHA-256 | waits |
| `copying` | the target fetches it straight from the old host | waits |
| `filling` | it is unpacked, and every file compared with the archive | waits |
| `checking` | it starts, not allowed to work yet, and must have the same key and paired devices, and reach the backend | waits |
| `switching`, `opening` | one database write: the new one is the computer. It may work | **works again** |
| `retiring`, `done` | the old host is told. The old copy stays 7 days, stopped, then is deleted | works |

- **Before the switch, whatever fails takes the computer back to the old host**, as it was, and the console says why: a refusal
  at once, a server that doesn't answer after 10 minutes. **After it, the move only goes on.** While everything on a server
  moves, one failure after `closing` stops the rest.
- **It never works in both places.** The old one is stopped before the new one gets its files; the new one waits to be told; and
  only the token the backend's row names is ever answered `ok`, so a copy started by mistake runs no routine, channel or agent.
- **The archive** goes host to host over https, never through the backend or a link: the target shows a grant good for one download of
  that one archive, made for it with the old host's token, sent in a header, kept hashed and in memory only.
- **What a backup leaves out** (`BACKUP_EXCLUDES`: the agents' programs, caches) comes back by itself on the target, also when its
  processor is another one. Files, chats, sign-ins and settings move as they are. What a person built for one processor
  themselves (`node_modules` with native parts, compiled programs) has to be built again; the console says so before such a move.
- **Its address changes** (`<id>.<host>.c.labib.bot`). Apps learn the new one from the backend; until then, and for phones paired by
  the old name, the old host sends visitors on. That ends with the old host, unless its names are pointed at the new one (step 6 below).

### Everyone off a host

**Once, before the first move**, on *both* hosts (the console shows "needs a newer hostd" until then):

1. Deploy the backend. It makes its table and columns itself. Nothing moves until a host can.
2. On the new host: `setup-host.sh` from this version, then `check-computer.sh`, then register it. On a host that runs already
   (Deploy: build both images; `setup-host.sh` again on Ubuntu, by hand on `host1`): the new `labib-hostd` image, the new
   `labib-computers.conf` and `labib-nginx-sync` (restart the service), `nginx -t && nginx -s reload`. nginx checks the new host's
   certificate with `/etc/ssl/certs/ca-certificates.crt` (package `ca-certificates`). Restarting hostd doesn't stop computers.
3. The new host's computer image must be built from this version too: it is what makes a moved computer wait until it is told to
   work, and fetch its programs again. It must not be older than the computers' own. The old host's computers can stay as they are; build the
   image there as well if anything may move back.
4. Look at `df -h` on both: the old host holds one more archive per computer until its copy is deleted, the new one the
   archive and the files. A move is refused when the target lacks room.

**After the first move, never put the backend back to a version from before moving existed**: it wouldn't know the tokens of the
computers that moved, and would refuse them.

**Then:**

1. Rehearse (below), then move one of your own computers. Open it in the app, on the phone, and send its Telegram bot a message.
2. Console, Servers, Move computers: **Everything on a server**, pick the old and the new one, type the old one's name. It takes
   no new computers from then on, and its computers go one after another. The page shows each one's step, how long it was
   down, and what failed. It can be left; the moves go on. **Cancel** works until the switch.
3. **Check**: every line says done; the new host's count is right; `docker ps` on the old host shows no `lc-*` container.
   Whatever needs a person comes by email (labib/server README, "Alerts"): a move that failed or is stuck, a copy that can't be deleted.
4. A failed one is simply moved again, once its reason is gone.
5. Keep the old host on for the 7 days: it holds the old copies and sends visitors on.
6. **Before the old host goes away**, point its computers' names at the new host (`*.oci1.c` → the new host's IP, or one record per
   computer when they went to several hosts). `labib-nginx-sync` there gets the old names' certificates within minutes and phones
   paired by the old name go on. Leave that record in place. Let's Encrypt gives 50 new certificates a week for all of `labib.bot`, and a moved
   computer takes two, one for each name: with more than about 20 computers, spread them over the weeks.
7. Then remove the host in the console. It refuses while a computer or a kept copy is still there.

For `oci1`, whose credit ends 2027-01-20: start by 2027-01-06, so that the 7 days pass before the names are pointed over.

**An account that is deleted**: while its deletion only waits for its day, its computer moves as any other. Once the deletion runs, no move
begins, and one that hasn't switched yet ends without starting the old computer again. The deletion waits for the move, then deletes the
computer and the copy kept on the old host, and is done only when both are gone. An old host that never answers again is given up after a week,
and the operators are told.

### Undoing

- **Move it back**, like any move: nothing is lost. This is the way as long as the new host works.
- **Go back to the old copy** (in the list, for 7 days): when the new computer is broken. What changed since the move is lost. If the new host is
  gone, tick that it is: the old copy starts although the new one can't be stopped (it gets no `ok` any more, so it can't work).
- **Delete the old copy now**: only when sure. After that there is no going back.

### Rehearsal

`rehearsal/rehearse.mjs` needs only Docker (about 15 GB of disk, 8 GB of memory) and Node: two throwaway hosts with their own Docker, the
real hostd, nginx, `labib-nginx-sync`, backend and Postgres, on a network with no way out. It moves a computer full of files,
kills the backend, either hostd and the network at each step, loses a host, cancels, empties a server and goes back, and
after each compares every file and checks that nothing ran twice.

```sh
cd labib/hostd/rehearsal
node rehearse.mjs build       # on Windows: SOURCE=<an export with LF line endings, as in Deploy>
node rehearse.mjs up
node rehearse.mjs check       # SIZE_MB=3000 for a larger one; ONLY=plain (alias, cuts, switched, lost, cancel, asleep, refused, drain, logs) for one part
node rehearse.mjs down
```

On 2026-12-23, on one PC with a fast disk, a person was without their computer for 41 s with 300 MB of files that don't shrink, and for 4.6
minutes with 3 GB; a crash in the middle added about half a minute. Between real hosts count on longer: gVisor, their disks and the line decide.

It leaves out gVisor, disk quotas, Let's Encrypt, the network between two providers, the desktop and a processor change. Those need two
real hosts: give a throwaway computer on the old one, move it, and run the checks of step 1.

## Isolation

Each computer is a stranger to the host and to the other computers:

- **gVisor** (`HOSTD_RUNTIME=runsc`): the computer's programs talk to gVisor's own kernel, not the host's.
- **Capabilities:** `CapDrop: ALL`, then only `COMPUTER_CAPS` (`src/hostd.ts`): CHOWN, DAC_OVERRIDE, FOWNER, SETUID,
  SETGID, SETPCAP and KILL, which `labib-computer start` needs to hand each service its user. Under gVisor only, also
  NET_ADMIN and NET_RAW (`NET_CAPS`): the start writes the agents' network hold rules with them on gVisor's own netstack
  (docs/design/network-hold.md) and drops them from every service. Never under `runc`, where they would act on the
  host kernel's network: there the hold stays off and the app says what isn't held. Backup jobs keep only CHOWN,
  DAC_OVERRIDE, FOWNER and FSETID, with no network. Both run with `no-new-privileges`.
- **Network:** the computers' bridge has inter-container traffic off (`com.docker.network.bridge.enable_icc=false`), so a
  computer reaches the internet and nothing else on the bridge. hostd is on no Docker network at all: it runs on the host's
  network on 127.0.0.1 and checks a computer's health on its 127.0.0.1 port, as nginx does.
  Of the host itself it reaches only 80 and 443 (`labib-host-firewall`), also by a public address that is the provider's NAT:
  `PUBLIC_IP` in `/etc/conf.d/labib-host-firewall`, written by `setup-host.sh` from the host's DNS name.
- **`/knock`:** hostd listens on the host's loopback only, `host1.labib.bot` answers `/knock/` with 404, and a knock
  needs `KNOCK_TOKEN`, which only nginx has.

**The computers' network outlives hostd.** hostd makes it itself, so it doesn't belong to the compose project
`labib-hostd` (`deploy/compose.yml` declares only the proxy's network). A redeploy (`docker compose -p labib-hostd
down`, then `up -d`) therefore leaves it alone. A stopped computer keeps the network's ID, not its name. If the network
is removed anyway while the computer sleeps (an old compose file that declared it, `docker network rm`, or
`docker network prune`, which removes networks with no running container), Docker can't start it. A network made
again by the same name doesn't help ("network … not found"). hostd repairs this at its own start and before every start
or wake: it makes the network again when it's gone (inter-container traffic off), drops the stale endpoint and joins
the computer to it by name, and logs `<id>: its network … was gone`. host1 2026-12-05 had this outage: the owner's
computer couldn't wake for 7 minutes and was fixed by hand the same way. `deploy/rehearse-gvisor.sh` checks that every
computer's network exists and isn't a compose project's.

**Moving a host that ran an older hostd** (computers on `labib-computers`, Docker's runtime, every default
capability). The old compose file declares `labib-computers`, so its `down` removes that network while computers
sleep on it:

1. Build the new images (Deploy). Write `KNOCK_TOKEN` into `hostd.env` and `knock-token.conf`, and install the new
   nginx confs; then `nginx -t && nginx -s reload`.
2. In the folder with the **new** compose file: `docker compose -p labib-hostd down && docker compose -p labib-hostd up -d`.
   The old project's `down` removes `labib-computers`. The new hostd makes it again at start (inter-container traffic
   off) and rejoins every stopped computer, so a knock wakes them as before. Check that hostd's log has a
   `… was gone; made it again …` line for each sleeping computer, and that `docker network ls` lists `labib-computers`.
3. Rehearse: `deploy/rehearse-gvisor.sh <backup.tar>` (gVisor, below). Raise `MAX_COMPUTERS` by one for the run, then
   set it back.
4. Rebuild each computer (`POST /v1/computers/:id/rebuild`, or Fix your computer › Update in the app). The rebuild
   makes the new container on the isolated network under gVisor with the same volume.
5. When no container is left on `labib-computers`, remove it: `docker network rm labib-computers`.

**Plan sizes:** hostd refuses a create or resize above `MAX_CPUS` or `MAX_MEMORY_MB` with `409 too_big`. It doesn't
cut the request down, so the person never gets less than their plan without being told. Set both to the largest plan
this host is meant to run.

## Copies off the server

The nightly copies are on the same server as the computers, so a lost server would take both. With a store set up, the **newest**
nightly copy of every computer is kept a second time in it, encrypted on the server before it leaves. A lost server then costs at most
the work since the last night. **Off by default**: without the settings below nothing is sent, asked or shown, and all is as before.

**Each night**, after a computer's nightly copy is made (`labib/server/src/services/offsite.ts`; one computer at a time per host):

1. The backend begins an upload in the store and signs one address for each part.
2. hostd reads the archive, encrypts it piece by piece and sends it. Nothing big is in memory (about 120 MB more for hostd at most, whatever the
   size) and nothing is written to the disk a second time.
3. hostd reads all of it back from the store, opens it and compares it with what it sent.
4. Only then does the backend write down that this is the copy, and delete the older one.

What fails is tried again: each part 5 times, the whole 4 times, then from the start after 30 minutes to 3 hours, with the newest nightly copy
of that moment. The older copy in the store and the server's own copies stay as they are meanwhile. A copy under way holds nothing up:
the computer starts, stops and moves as always. One that takes over 12 hours is given up.

**How it is encrypted.** AES-256-GCM in chunks of 1 MiB, with Node's own crypto. Every chunk is sealed with its number and with whether it is
the last one (the STREAM construction, which `age` uses too), under a key made for this one copy (HKDF-SHA256) from the computer's key, a random salt and
the computer's id. So a chunk that was changed, moved, left out or repeated doesn't open, nor does a copy that was cut short, or one of another
computer. `age` itself was the other choice: it would have been one more package, and gives no more here. The format is written at the
top of `src/offsite.ts`.

**Who holds what.**

| | Has | Hasn't |
|---|---|---|
| The backend | the store's keys (its environment); each computer's key, a random one, sealed under `SERVER_SECRET` in `offsite_copies` | the files |
| A host | for the length of one copy, in memory: that computer's key, and addresses good for that one copy for 13 hours | the store's keys; other computers' keys |
| The store | encrypted copies, under the computers' ids | any key |

Keys and signed addresses are never logged, by the backend or by hostd. **If `SERVER_SECRET` is lost or changed, the copies made until then can
never be read again.** Keep it, and a backup of the backend's database, somewhere outside this server and outside CranL. After a change,
`offsite new-key all now` (below) begins with new keys and new copies; until each is made that computer has none off its server.

**When a computer is deleted** (its account is deleted, or its plan ended and its files' days are over), its key is destroyed first, so its copy can't be read by anyone from that
moment, then the copy is deleted. If the store doesn't answer, that is tried again every hour. **A computer that moves** keeps its copy; the next one
is made from its new host.

**The size.** A copy is as large as the archive and 0.002% more (1 GB: 16 KB more). At the default 20 MB a second, 1 GB takes about 54 seconds to send
and as long to read back. Without a limit, on one PC with the store on the same machine, it was 3 s and 4 s for 1 GB (2026-12-25), so the
line and the limit decide, not the encryption. The traffic each night is twice the size: once out, once back in. Some stores charge for that.

### Switching it on

**What the store must offer**: S3 with Signature Version 4, multipart uploads, presigned addresses for `PUT` of a part and for `GET`, `GET` with `Range`, `HEAD`, `DELETE`.
Labib never lists the bucket and needs no versions. **If versions are switched on, a deleted copy stays there**, so leave them off. The keys should be
for that one bucket only. If the store has lifecycle rules, set one that removes unfinished uploads after 7 days: one that began in the
second the backend crashed can't be found again by it. Never set a rule that deletes finished objects.

1. **Try the store first**, with a bucket for tests. This was tested with a small store made for the tests, never with a real one.
2. **The backend first**: deploy this version. It makes its table itself. Without the settings nothing else changes.
3. **Then each host**: the new `labib-hostd` image (Deploy, above). A restart of hostd doesn't stop computers. `GET /v1/info` then says `offsite: 1`.
4. **Then the settings, in the backend's environment only**, and a restart of it:

   ```
   OFFSITE_S3_ENDPOINT=https://…      # the store's address, without the bucket
   OFFSITE_S3_REGION=…                # as the store names it (default us-east-1)
   OFFSITE_S3_BUCKET=…
   OFFSITE_S3_ACCESS_KEY=…
   OFFSITE_S3_SECRET_KEY=…
   OFFSITE_S3_PATH_STYLE=1            # 1: https://host/bucket/… (default)   0: https://bucket.host/…
   ```
5. Within the hour the first copies begin. See them with `offsite status` (below) or in the console, Servers. A computer without a copy after 2 days
   comes by email (labib/server README, "Alerts").
6. **Bring one back as a rehearsal** before you count on it: a test computer on a host you switch off.

To switch it off, empty the settings and restart. The copies in the store stay there: delete the bucket by hand. **Another store**: change the settings; new copies go
there, and the old bucket is yours to delete once `offsite status` shows a copy for every computer.

### A server is lost

Only when it won't come back. A server that is just away keeps everything, and its computers go on by themselves when it returns.

1. **Make sure it is gone**: switched off or deleted at the provider. The command refuses while the server answers and has the computer, or while the
   computer called the backend within the last 10 minutes.
2. **Set up another host** (Deploy, above) **with a name of its own**, never the lost one's, and register it in the console. It needs the disk for each copy three times over and 2 GB more while it
   is brought back.
3. Where the backend runs, with its environment, see what there is:

   ```sh
   pnpm --filter @labib/server offsite status
   pnpm --filter @labib/server offsite restore server:<lost server> <new server>        # only says what it would do, and how many hours are lost
   ```
4. Do it: the same line with `now` at the end. One computer: `offsite restore cmp_… <new server> now`.
5. Follow it in the console under Moves. For each computer an empty one is made under the same id, the new host fetches the copy, opens and checks it,
   unpacks it and compares every file; then the computer starts there and works. Its owner reads that it is being brought back from its last nightly copy.
6. One that failed says why, stays as it was and can be asked for again.
7. **Point the lost server's names at the new host** (`*.<lost>.c`), as in step 6 of "Everyone off a host": until then phones paired by the old name can't find it.
8. Tell the owners what was lost: what they did since that night. The files of a computer that never had a copy are gone.

If the lost server does come back, its old copies may do nothing: the backend answers them no more `ok`. They are deleted after 7 days. If it never
answers again, an email says about two weeks later that they couldn't be deleted. Nothing needs to be done then.

Without the backend's database and its `SERVER_SECRET` there is no way to bring a copy back.

## Room for a backup

Computers and backups share one disk, and when it is full no computer can write. So a nightly or manual backup looks first:

- **How much it may take**: the backup job measures the computer's files with `du`, without what a backup leaves out, and
  adds 5%. That is the most the archive can be (it is packed, so it is usually much smaller), for the first backup as for
  every other, also when the computer grew a lot since the last one.
- **What must stay free**: `BACKUP_RESERVE_MB`, 10 GB. The backend writes to the owner at 30 GB free and again at 12.
- **No room**: `503 backup_no_room`. No archive and no `.part` is written, no older backup is deleted to make room, and the
  computer isn't touched. The backend skips that night's copy, tells the owner, and asks again every 3 hours.
- **It can't be measured**: no backup either (`503 disk_unknown` for the disk, `503 size_unknown` for the files). A missed
  night can be made up for; a full disk stops every computer.
- **One at a time**: backups of different computers take turns on a host, so two never count on the same free space. A
  computer whose backup waits its turn can be started and stopped meanwhile.

A move's archive (`export`) isn't held to the reserve, because moving computers away is how a full disk gets room. The
receiving host checks its own disk, as before.

## Disk

A computer's files are its volume `labib-c-<id>` at `/data`. hostd makes it with Docker's local driver and `size=<plan's
GB>G`, which Docker turns into an **XFS project quota** on the volume's folder: writing past it fails with "no space
left", for the computer only. This needs Docker's data root (`/var/lib/docker`) on an XFS filesystem mounted with
`pquota`. Docker refuses the option elsewhere, and hostd then refuses the create with `503 no_disk_quota`. The rest of
the container (its image layer, `/tmp`) is not counted: the computer's own data is all in `/data`.

On host1 (Alpine, its root on ext4), once, before the first plan-sized computer:

```sh
df -T /var/lib/docker                         # ext4 today: no project quotas
# a dedicated XFS disk (Hostinger: an added volume; or a file of the size the computers need, below)
apk add xfsprogs
truncate -s 200G /srv/labib/docker-data.img && mkfs.xfs /srv/labib/docker-data.img
# Docker's data moves there: computers are stopped for it, so plan the window (other services on this Docker restart too)
echo '/srv/labib/docker-data.img /var/lib/docker xfs loop,pquota 0 0' >> /etc/fstab
```

Moving `/var/lib/docker` means stopping Docker once (everything on it), copying its data, mounting, and starting it
again. That is the owner's call for host1, which runs other services. Until then, `DISK_LIMIT=none` keeps creating
computers with no disk limit; each says so (`diskGb: null`) and the backend keeps the plan's number for the app.

A disk can't grow through Docker after it is made. On an upgrade, CPU and memory change at once and hostd reports the
disk the computer still has, so the app shows that. Growing a disk (a new volume of the new size, the files copied over)
is not built yet.

## gVisor (host1: install by hand, once)

host1 is Alpine on a KVM VPS. gVisor's `runsc` needs no KVM of its own (its default platform, `systrap`, runs anywhere).
Releases ship as one `gvisor.tar.bz2` holding `runsc`, `containerd-shim-runsc-v1` and a `gvisor-bin/` folder of sidecar
binaries that must stay next to `runsc` (the old per-file `releases/release/latest/<arch>/runsc` links now answer 404).
Docker learns new runtimes on a reload, so Docker is not restarted. Two runtimes: `runsc` for backup jobs, and
`runsc-net`, the same gVisor with `--net-raw`, for the computers: the network hold's rules (iptables on gVisor's
netstack) need that flag as well as NET_ADMIN and NET_RAW, which hostd gives a computer under gVisor only.

```sh
REL=20261130.0; ARCH=$(uname -m)   # a dated release (https://gvisor.dev/docs/user_guide/install/), x86_64 or aarch64
URL=https://storage.googleapis.com/gvisor/releases/release/$REL/$ARCH
cd /tmp && wget -q $URL/gvisor.tar.bz2 $URL/gvisor.tar.bz2.sha512
sha512sum -c gvisor.tar.bz2.sha512                                     # gvisor.tar.bz2: OK
mkdir -p /opt/gvisor && tar xjf gvisor.tar.bz2 -C /opt/gvisor           # runsc keeps its gvisor-bin/ sidecars beside it
ln -sf /opt/gvisor/containerd-shim-runsc-v1 /usr/local/bin/containerd-shim-runsc-v1
mkdir -p -m 0700 /var/lib/labib-gvisor
F="--oci-seccomp=false --overlay2=root:dir=/var/lib/labib-gvisor"       # why: below
/opt/gvisor/runsc install -- $F                                        # adds "runsc" to /etc/docker/daemon.json
/opt/gvisor/runsc install --runtime=runsc-net -- $F --net-raw          # adds "runsc-net"
cat /etc/docker/daemon.json                                            # check the other settings there are untouched
kill -HUP "$(pidof dockerd)"                                           # reload: runtimes are read again, nothing restarts
docker info --format '{{json .Runtimes}}'                              # lists runsc and runsc-net
docker run --rm --runtime=runsc alpine cat /proc/version               # "Linux version 4.19.0-gvisor"
docker run --rm --runtime=runsc --user 1000 --cap-drop ALL --security-opt no-new-privileges:true alpine unshare -Ur true && echo ok
```

`--oci-seccomp=false`: this release applies Docker's own seccomp profile inside the sandbox unless told not to, and that profile
refuses the user namespaces Chromium's sandbox is made of. Without the flag the last line above says "Operation not permitted"
and Chromium ends with "No usable sandbox!" (seen 2026-12-22 on a test host with this release). gVisor's own filter, between
it and the host's kernel, isn't affected.

`--overlay2=root:dir=…`: by default gVisor keeps a running container's scratch file inside the container's own folder. When the host
loses power, or reboots before a computer has stopped, the file stays and Docker can't start that computer again
("mount source already has a filestore file"; its data is safe, and a rebuild makes a new container). In a folder of its own
nothing is left (both tried 2026-12-22 by cutting a test host off).

**host1 was set up without these two flags.** Check it with the last line above and `cat /etc/docker/daemon.json`; to add them,
install both runtimes again as above and reload Docker. A computer gets them at its next start, one stuck on a left file included.

Then let hostd use them: `HOSTD_RUNTIME=runsc-net` and `HOSTD_JOB_RUNTIME=runsc` (with the default `HOSTD_RUNTIME=runsc`
computers still run under gVisor, and the network hold stays off: its rules can't be written without `--net-raw`). The
proxy answers `/info` (`INFO: 1` in `deploy/compose.yml`), so a missing runtime is reported at start and refused at
create. Chromium on the computers then runs with its own sandbox (labib/images/computer/setup.sh);
`CHROMIUM_NO_SANDBOX=1` exists only for a host without gVisor. A computer made before the change gets the new runtime
and capabilities when it is rebuilt (`POST /v1/computers/<id>/rebuild`); `labib-computer start`'s log then says
"network hold: on".

Under gVisor a computer resolves names through `HOSTD_DNS` (above): Docker's resolver at 127.0.0.11 is reached through
NAT rules in the container's namespace that gVisor's network stack never passes through (host1 2026-12-05: no name
resolved, the person's own traffic included). The agents' sessions go through the network hold's resolver, which asks
the same servers. Without ACLs on a gVisor volume, the start script shares the agents' folders by group (setgid folders,
the core's umask 0002) with the capabilities above; no `CAP_FSETID` is added.

Before the first real computer moves to `runsc-net`, rehearse it on a throwaway one: `deploy/rehearse-gvisor.sh`
(as root on the host, with a copy of the computer's latest backup) makes a computer through hostd, restores the copy into
its new volume, runs every check (start log, folders, a file the core makes later, names for the person and a session,
level 2, counts against the backup, the public address) and deletes it. Move the real computer only after it says PASS.

Undo: set `HOSTD_RUNTIME=runsc` (the hold goes off at each computer's next rebuild), or remove the entries from
`/etc/docker/daemon.json`, `kill -HUP "$(pidof dockerd)"`, and set `HOSTD_RUNTIME=runc` (computers then run without
gVisor: not for customers).

## Test

```sh
pnpm --filter @labib/hostd test      # against an in-memory Docker API (test/fakeDocker.ts)
LABIB_HOSTD_DOCKER=1 pnpm --filter @labib/hostd test   # also against the real Docker on this machine (test/docker.e2e.test.ts)
```
