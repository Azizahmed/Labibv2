# labib-hostd

Runs Labib's cloud computers as containers on one host, behind a narrow API the backend calls
(`labib/server/src/adapters/compute/host.ts`, `COMPUTE_PROVIDER=host`; docs/DEV-PLAN.md, phase B). Adding a host means
running this on it and adding it to the backend's `COMPUTE_HOSTS`.

```
backend (CranL) ──HTTPS + Bearer──► nginx host1.labib.bot ──► labib-hostd :8787 ──► docker-socket-proxy ──► Docker
phone / app ─────HTTPS / WSS─────► nginx <id>.c.labib.bot ──► 127.0.0.1:<port> ──► container lc-<id> (gateway :7443)
```

| Piece | What |
|---|---|
| `src/hostd.ts` | the computers: container `lc-<id>` from the host's image, volume `labib-c-<id>` at `/data`, network `labib-computers`, `--cpus` / `--memory` (no swap) / `--pids-limit` / `--shm-size`, `no-new-privileges`, its port on **127.0.0.1 only**; start (waits for `/api/health`), pause and stop (`docker stop`: a computer boots in 2–4 s, so a sleeping one holds no memory), delete, resize (`docker update`), rebuild (new container from the current image, same volume), backups (a short job container tars the volume into `BACKUP_DIR/<id>/`, 7 kept per kind; one at a time per computer, a second request joins the running one; the agents' programs and caches are left out, `BACKUP_EXCLUDES` in `src/hostd.ts`, sign-ins and the people's data are not; unfinished `.part` archives are removed on failure and at start), the nginx map, the memory watchdog |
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
| `POST /v1/computers/:id/start` \| `pause` \| `stop` \| `rebuild` | as named |
| `POST /knock/:id` (no token; nginx only, `X-Labib-Path`) | the computer's address got no answer: one in idle sleep (`pause`, or stopped by the watchdog) is started when the path is the apps' channel `/secure` or a Telegram delivery `/telegram/…`; always `503` (`waking`, `asleep`, `stopped`, `not_ready`) so the client tries again. One stopped by `stop` (on hold, plan ended) never wakes this way. host1.labib.bot answers it `404` |
| `POST /v1/computers/:id/resize` `{cpu, memoryMb}` | new limits |
| `DELETE /v1/computers/:id` | the container, its volume, its backups |
| `GET/POST /v1/computers/:id/backups`, `DELETE …/backups/:bid`, `POST …/backups/:bid/restore` | backups |

A request bigger than the host's maxima (`MAX_CPUS`, `MAX_MEMORY_MB`) gets the maxima; past `MAX_COMPUTERS` a create is
refused (`409 host_full`); a start that would leave the host under `MIN_AVAILABLE_MB` is refused (`503 low_memory`), and the
watchdog stops every running computer when the host falls under it.

## Settings

| Variable | Default | |
|---|---|---|
| `HOSTD_TOKEN` | — | required, 32+ characters; the same value is this host's `token` in the backend's `COMPUTE_HOSTS` |
| `IMAGE` | `labib-computer:latest` | the computer image, local to the host (the backend cannot pick another) |
| `MAX_COMPUTERS`, `MAX_CPUS`, `MAX_MEMORY_MB` | 1, 1, 2500 | hard limits |
| `PIDS_LIMIT`, `SHM_MB` | 2048, 512 | per computer (Chromium needs the shared memory) |
| `NO_NEW_PRIVILEGES` | 1 | 0 only where Docker refuses it (a confined snap Docker) |
| `MIN_AVAILABLE_MB`, `WATCHDOG_SECONDS` | 800, 15 | the memory watchdog (0: off) |
| `COMPUTER_DOMAIN` | `c.labib.bot` | a computer is `https://<id>.<COMPUTER_DOMAIN>` |
| `PORT_FIRST`, `PORT_LAST` | 32100, 32199 | host ports for the computers (127.0.0.1) |
| `NETWORK` | `labib-computers` | |
| `MAP_FILE`, `BACKUP_DIR`, `BACKUPS_KEPT` | `/nginx/computers.map`, `/srv/labib/backups`, 7 | |
| `READY_TIMEOUT_SECONDS`, `PUBLIC_TIMEOUT_SECONDS` | 120, 240 | |
| `DOCKER_URL`, `PORT`, `HOST`, `RATE_LIMIT_PER_MIN` | `http://docker-proxy:2375`, 8787, `0.0.0.0`, 120 | |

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
( umask 077; printf 'HOSTD_TOKEN=%s\nMAX_COMPUTERS=1\nMAX_CPUS=1\nMAX_MEMORY_MB=2500\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > /srv/labib/hostd.env )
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

## Test

```sh
pnpm --filter @labib/hostd test      # against an in-memory Docker API (test/fakeDocker.ts)
LABIB_HOSTD_DOCKER=1 pnpm --filter @labib/hostd test   # also against the real Docker on this machine (test/docker.e2e.test.ts)
```
