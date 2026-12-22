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
| `deploy/` | `compose.yml` (hostd + the proxy), nginx sites, `labib-nginx-sync` (certificates and reloads on the host) |

Docker is the only state: a computer's id, host port and idempotency key are labels on its container.

## API

| Route | Does |
|---|---|
| `GET /health` | `{ok:true}` (no token) |
| `GET /v1/info` | computers, running, `maxComputers`, the host's `memAvailableMb`, the image and whether it is present |
| `POST /v1/computers` `{idempotencyKey, cpu, memoryMb, port, env}` | create and start one; waits for its health, then (up to `PUBLIC_TIMEOUT_SECONDS`) for its public address. `env` keys must be `LABIB_*` and include `LABIB_CLOUD_CONTROL_TOKEN`; hostd adds `LABIB_CLOUD_PORT` and `LABIB_CLOUD_PUBLIC_URL` |
| `POST /v1/computers/lookup` `{idempotencyKey}` | the computer made with that key (a retried create) |
| `GET /v1/computers/:id` | `{id, status, publicUrl, cpu, memoryMb}` |
| `POST /v1/computers/:id/start` \| `pause` \| `stop` \| `rebuild` | as named; `start` takes `{copy: true}` for one opened only to be copied from after its plan ended: it needs 1 GB free, not its whole size |
| `POST /knock/:id` (`X-Labib-Knock: <KNOCK_TOKEN>`, nginx only; `X-Labib-Path`) | the computer's address got no answer: one in idle sleep (`pause`, or stopped by the watchdog) is started when the path is the apps' channel `/secure`, a Telegram delivery `/telegram/…` or another chat channel's webhook `/hooks/<platform>/<channel>` (WhatsApp, Teams); always `503` (`waking`, `asleep`, `stopped`, `not_ready`) so the client tries again. One stopped by `stop` (on hold, plan ended) never wakes this way. host1.labib.bot answers it `404` |
| `POST /v1/computers/:id/resize` `{cpu, memoryMb}` | new limits |
| `DELETE /v1/computers/:id` | the container, its volume, its backups |
| `GET/POST /v1/computers/:id/backups`, `DELETE …/backups/:bid`, `POST …/backups/:bid/restore` | backups |

Each computer gets exactly the size the backend asks for, its plan's (`labib/server/src/plans.ts`: Starter 2 vCPU /
4 GB / 12 GB up to Ultra and Scale 4 / 32 / 80), as AppuBot's computers did. `MAX_CPUS`, `MAX_MEMORY_MB` and `MAX_DISK_GB`
are the host's safety caps: a request above one is refused (`409 too_big`), never cut down, so the app always shows what
the computer has. Past `MAX_COMPUTERS` a create is refused (`409 host_full`); a start that would leave the host under `MIN_AVAILABLE_MB` is refused (`503 low_memory`), and the
watchdog stops every running computer when the host falls under it.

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
| `READY_TIMEOUT_SECONDS`, `PUBLIC_TIMEOUT_SECONDS` | 120, 240 | |
| `DOCKER_URL`, `PORT`, `HOST`, `RATE_LIMIT_PER_MIN` | `http://127.0.0.1:2375`, 8787, `127.0.0.1`, 120 | hostd runs on the host's network, on loopback only |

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
/usr/share/acme.sh/acme.sh --home /root/.acme.sh --issue -d host1.labib.bot -w /var/lib/labib-acme --server letsencrypt --keylength ec-256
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
REL=20261130.0; ARCH=$(uname -m)   # a dated release (https://gvisor.dev/docs/user_guide/install/), x86_64
URL=https://storage.googleapis.com/gvisor/releases/release/$REL/$ARCH
cd /tmp && wget -q $URL/gvisor.tar.bz2 $URL/gvisor.tar.bz2.sha512
sha512sum -c gvisor.tar.bz2.sha512                                     # gvisor.tar.bz2: OK
mkdir -p /opt/gvisor && tar xjf gvisor.tar.bz2 -C /opt/gvisor           # runsc keeps its gvisor-bin/ sidecars beside it
ln -sf /opt/gvisor/containerd-shim-runsc-v1 /usr/local/bin/containerd-shim-runsc-v1
/opt/gvisor/runsc install                                              # adds "runsc" to /etc/docker/daemon.json
/opt/gvisor/runsc install --runtime=runsc-net -- --net-raw             # adds "runsc-net", runtimeArgs ["--net-raw"]
cat /etc/docker/daemon.json                                            # check the other settings there are untouched
kill -HUP "$(pidof dockerd)"                                           # reload: runtimes are read again, nothing restarts
docker info --format '{{json .Runtimes}}'                              # lists runsc and runsc-net
docker run --rm --runtime=runsc alpine dmesg | head -3                 # "Starting gVisor..."
```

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
