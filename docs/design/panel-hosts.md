# Servers in the panel: the next step

Status: a design note from before this was built. It followed the first version of the operator panel, which only read each
host's health for the hosts listed in `COMPUTE_HOSTS`. Servers are now added, drained and removed in the panel on the website
(`https://labib.bot/admin/`, tab "Servers"); what runs today is in `labib/server/README.md` and `labib/hostd/README.md`.

## What changes

Today a host is added by hand: install `labib-hostd` on it, then edit `COMPUTE_HOSTS` in the backend's environment on
CranL and restart. The next step moves the list into the database and makes adding a host one command.

## The `hosts` table

A table of its own in `labib/server/src/db/tables.ts` (tables are made with `CREATE TABLE IF NOT EXISTS`, so new columns
later mean a second table, as `team_spaces` did).

| Column | Meaning |
|---|---|
| `id` | the host's name (`host2`): `a-z0-9-`, the prefix of a computer's `providerId` (`host2:<hostd id>`), so today's rows keep working |
| `url` | where hostd answers (`https://host2.labib.bot`) |
| `token` | hostd's `HOSTD_TOKEN`, sealed under `SERVER_SECRET` as the panel's TOTP secrets are (`panel/totp.ts` `sealSecret`); never shown |
| `state` | `enrolling`, `active`, `draining`, `removed` |
| `maxComputers`, `memAvailableMb`, `running`, `image`, `imagePresent` | the last `/v1/info`, with `checkedAt` and `reachable`, written by a worker sweep (every minute) so the panel and placement don't wait on a slow host |
| `region`, `provider` | `riyadh-1`; `hostinger`, `contabo` (for the owner's reading, not for logic) |
| `createdAt`, `createdBy` | who enrolled it (an operator's email) |

`HostProvider` reads its hosts from this table (cached for a few seconds) instead of the constructor's list.
`COMPUTE_HOSTS` stays as the bootstrap: on start, a host named there and missing from the table is inserted as `active`,
so the move needs no hand-copying and a deploy without the variable keeps running.

## Enrolment in one command

1. In the panel (owner role, with a fresh authenticator code, since it changes live hosts), "Add a server" takes a name
   and makes a single-use enrolment token: 15 minutes, stored hashed, recorded in `panel_audit`.
2. The panel shows one line to run on a fresh Ubuntu server as root:
   `curl -fsSL https://run.labib.bot/enrol.sh | sudo LABIB_ENROL=<token> bash`
3. `enrol.sh` (served by the backend, kept in `labib/hostd/deploy/`) installs Docker and gVisor (`runsc`), writes
   `/srv/labib/hostd.env` with a `HOSTD_TOKEN` it generates on the host, pulls the hostd and computer images from the
   registry, starts `deploy/compose.yml` and `labib-nginx-sync`, then calls
   `POST /v1/hosts/enrol` with the enrolment token, its hostd URL and its `HOSTD_TOKEN`.
4. The backend checks the token, calls the new host's `/v1/info` itself (reachable over HTTPS, `imagePresent`, the gVisor
   runtime present), and only then turns the row `active`. A host that fails the check stays `enrolling` with the reason
   shown in the panel.

The enrolment route is the only one a host calls unauthenticated-by-session; it takes nothing but that one-time token.

## Drain, remove, placement

- **Drain**: `state = draining`. Placement skips it. Moving its computers off is built: one computer, or everything on a
  server, from the console (Servers, "Move computers between servers"), one at a time, a running one too: it waits up to 30
  minutes for an agent at work, then its person waits some minutes. How, what fails how, and the runbook:
  `labib/hostd/README.md`, "Moving computers"; the code: `labib/server/src/services/moves.ts`.
- **Remove**: allowed only at zero computers, and no kept copy of a moved one while the host still answers; `state = removed` (the row stays for the audit trail).
- **Placement**: today's rule in `HostProvider` (the host with the most room), over `active` hosts only, from the cached
  `/v1/info`: room is `maxComputers - computers` and enough `memAvailableMb` for the plan's shape, same region first.
  No host with room: the job waits and the owner is alerted (`ALERT_ACCOUNTS`), as low credit is today.

Each of these is a panel action with typed confirmation, the owner role, and a row in `panel_audit`.

## Two prerequisites

1. **The computer image in a registry.** `labib-computer:latest` exists only on host1's disk. A second host needs to
   pull it: push to GHCR (`ghcr.io/azizahmed/labib-computer`, the owner's earlier decision for when hosting moves),
   tagged by revision so `COMPUTER_IMAGE_REVISION` and a host's `image` can be compared, with a read-only pull token in
   `hostd.env`. hostd's own image goes there too.
2. **A domain scheme for several hosts.** `<id>.c.labib.bot` is one wildcard record pointing at host1. With more hosts
   the address must reach the host that keeps the computer. Recommended: put the host in the name,
   `<id>.<host>.c.labib.bot`, with one wildcard record per host (`*.host2.c.labib.bot`), added by hand at Namecheap when
   a host is enrolled (its API stays off, the owner's decision). Certificates stay HTTP-01, one per computer, as
   `labib-nginx-sync` issues them now. A move between hosts then changes the computer's address, which the apps already
   read from the backend (`publicUrl`) on every connect. The alternative, a per-computer DNS record, needs a DNS API.

## Order of work

1. Image to GHCR, hostd pulling it (prerequisite 1).
2. `COMPUTER_DOMAIN` per host and the wildcard record for host1 under the new scheme, old addresses kept (prerequisite 2).
3. `hosts` table, bootstrap from `COMPUTE_HOSTS`, the health sweep; the panel's Servers page reads the table.
4. Enrolment token, `enrol.sh`, `POST /v1/hosts/enrol`.
5. Drain and remove.
