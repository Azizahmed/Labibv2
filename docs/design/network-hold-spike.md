# Network hold, phase 0: the spike

Status: done 2026-12-04 on `Azizahmed/nh-spike` from `0893bf3`, on the owner's Linux machine (24 cores, Linux 7.0,
`/dev/kvm`), never host1, no sudo, no spending. It answers phase 0 of `docs/design/network-hold.md` §8.

**Verdict: go. Build the transparent REDIRECT design of §2.1** (with explicit `CONNECT` accepted on the same port),
not the explicit-proxy fallback, with the seven changes listed in "What the design should change" below.

## ملخص بالعربية

**النتيجة: نمضي، ونبني التحويل الشفاف (REDIRECT) كما في التصميم، لا الوكيل الصريح.** داخل gVisor دون root نجحت
الفحوص كلها (26 من 26، و7 من 7 على بطاقة شبكة حقيقية): المطابقة بالمجموعة، والتحويل، ومعرفة الوجهة الأصلية في IPv4 وIPv6،
وحجب UDP، وعجز الجلسة عن تغيير القواعد. على خط 1 جيجابت لم يبطئ التحويل تنزيل 500 ميجابايت (0%) وأضاف 0.7 مللي ثانية
لكل اتصال. كل أدوات الوكلاء تثق بشهادة لبيب عبر متغيرات البيئة ما عدا Rust بجذور مدمجة، وكلها ترفض ما خرج عن الأسماء
المسموحة. يبقى للمالك تجربة Docker مع `runsc` على جهاز تجريبي (تحتاج root)، وإضافة `NET_RAW` مع `NET_ADMIN`.

## What ran

Everything is re-runnable from the worktree root; nothing needs root. The scripts are in `scripts/net-hold-spike/`.

| Script | What it does |
|---|---|
| `run.sh mechanism gvisor` | `runsc --rootless --network=none --net-raw do`: gVisor's own netstack (loopback only), the §2.1 rules, 26 checks |
| `run.sh mechanism native` | the same script in an unprivileged user + network namespace (`unshare -rn --map-auto`): the CI setup of §7 step 3 |
| `sandbox-net.sh mechanism` | gVisor with `--network=sandbox` on a real veth, rootless: an OCI bundle run inside a user namespace whose two network namespaces are joined by a veth; the upstream is outside the sandbox in the host kernel, as host1's bridge would be. The bundle's capability set has `NET_ADMIN` and `NET_RAW`: the hostd change, as a spec |
| `run.sh bench gvisor\|native`, `sandbox-net.sh bench` | download and upload of 500 MB and new-connection round trips, direct and through REDIRECT to a splicing egress stub. `LINK="delay 10ms rate 1gbit limit 100000"` shapes the veth with netem |
| `run.sh trust` | the CA trust matrix: a throwaway name-constrained CA made in `/tmp` of the namespace, `/etc/hosts` replaced by a bind mount so `api.github.com` etc. point at a local HTTPS server |
| `nhs.rs` | std-only Rust tool built with plain `rustc`: the egress stub (reads `SO_ORIGINAL_DST` and `IP6T_SO_ORIGINAL_DST`, reports or splices), the test upstream, the bench client |
| `udp.py`, `tls_server.py`, `summarize.py`, `inside-net.sh`, `bench.sh`, `mechanism.sh`, `trust.sh`, `rs-trust/` | helpers; each file's header says what it is |

`runsc` came from `https://storage.googleapis.com/gvisor/releases/release/20261130.0/x86_64/gvisor.tar.bz2`
(sha512 `8f8f9763…2c2a55`, checked against the `.sha512` next to it) and was unpacked into `.spike/` (not committed, git
excluded). Scripts expect it at `.spike/gvisor/runsc` or `$RUNSC`. Test certificates live only in the namespace's
`/tmp` and vanish with it. Every process the scripts start is killed by PID at the end.

## 1. The mechanism under gVisor

Test layout, the design's with small numbers: session gids 3000 to 3003 (`labib-n00` to `n03`) each REDIRECTed to
port 3200 + i, the person's gid 1000 (`labib`), the egress stub as uid/gid 4000 (`labib-net`), an "internet" host on
10.99.0.1 and `fd99::1` (or across the veth, 10.200.0.1 and `fd20::1`), the core's gateway on `127.0.0.1:7443`.

| Check | gVisor, netstack | gVisor, real veth | Linux netns |
|---|---|---|---|
| `-m owner --gid-owner` REDIRECT, IPv4 | pass | pass | pass |
| `SO_ORIGINAL_DST` returns the real destination and port (443, 25) | pass | pass (10.200.0.1:443) | pass |
| one port per gid: gid 3001 arrives on 3201 | pass | | pass |
| `--uid-owner` REDIRECT | pass | | pass |
| the person (gid 1000) and a `labib-core`-like uid are not redirected | pass | pass | pass |
| a session reaches loopback (7443) unredirected | pass | | pass |
| gid 3001 can't connect to gid 3000's port 3200 | pass (refused) | | pass |
| a session reaches its own port directly (explicit `CONNECT` path); `SO_ORIGINAL_DST` then returns the listener's own address | pass | | pass |
| egress not running: connection refused (fail closed) | pass | | pass |
| splice: the egress connects to the original destination; the upstream sees the egress | pass | pass | pass |
| UDP 53 from a session goes to the egress resolver (UDP REDIRECT to 5353) | pass | | pass |
| UDP 443 (QUIC) from a session dropped | pass (timeout) | pass | pass (EPERM at once) |
| connected UDP with `REJECT`: refused at once | pass (ECONNREFUSED, 0 ms) | | pass (EPERM) |
| ICMP echo from a session dropped by a per-gid catch-all `DROP`; the person's passes | pass | | not testable: Linux's `ping_group_range` refuses unprivileged ICMP in a user namespace |
| IPv6: `ip6tables` REDIRECT + `IP6T_SO_ORIGINAL_DST` | pass | pass ([fd20::1]:443) | pass |
| IPv6: `REJECT --reject-with tcp-reset` for a session gid | pass (refused at once) | | pass |
| a session's `iptables -t nat -F` fails and the rules stay in force | pass | | pass |
| a session can't leave its gid (`setresgid` under `--no-new-privs`) | pass | | pass |
| children inherit the gid | pass | | pass |
| a gid present only as a **supplementary** group is **not** matched | (info) not matched | | (info) not matched |

What gVisor adds, found on the way:
- **iptables needs the runtime flag `--net-raw`**. Without it every table reports "Table does not exist". The rootless
  `--network=host` mode (the default for `--rootless`) has no gVisor netstack at all, so no iptables.
- **The writer needs both `CAP_NET_RAW` and `CAP_NET_ADMIN`**: with `NET_ADMIN` alone, "Table does not exist"; with
  `NET_RAW` alone, "getsockopt failed strangely: Operation not permitted". The design names only `NET_ADMIN`.
- gVisor keeps **no rule counters** (always 0) and lists the owner match as `owner [unsupported revision]` while
  enforcing it. A self-test must use a canary connection (as §6.2 already says), never counters or `iptables -L` text.
- gVisor **drops UDP silently** where Linux answers `EPERM` at once, so DROP costs a client its full timeout; `REJECT`
  gives connected UDP sockets an immediate `ECONNREFUSED`.
- **Unprivileged ICMP sockets work for every gid** in gVisor (there is no `ping_group_range`); the §2.1 rules cover only
  TCP and UDP, so a session could ping out (a covert channel, not an outward act, but cheap to close).

## 2. The CA trust matrix (§3.2)

Conditions: **none** = no variable, system store only; **SSL_CERT_FILE** = only that, pointing at the system bundle plus
the Labib CA; **design** = every variable §3.2 lists; **NODE_USE_SYSTEM_CA** = `SSL_CERT_FILE` plus
`NODE_USE_SYSTEM_CA=1`, nothing else; **outside** = the design's variables, but the host (`bank.test`) has a leaf from the
same CA outside its name constraints. "trusts" means the request reached the server.

| Tool (version) | none | SSL_CERT_FILE | design | NODE_USE_SYSTEM_CA | outside | Needs |
|---|---|---|---|---|---|---|
| curl 8.18 (OpenSSL 3.5) | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` or `CURL_CA_BUNDLE` |
| git 2.53 (Ubuntu build, libcurl-gnutls; Debian trixie's is the same) | refuses | **refuses** | trusts | refuses | refuses | `GIT_SSL_CAINFO` |
| Node 22.22 Ubuntu package (built to read the OpenSSL store), `https` and `fetch` | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| Node 24.22 nodejs.org build (the image's NodeSource Node 22 is this kind), `https` and `fetch` | refuses | **refuses** | trusts | trusts | refuses | `NODE_EXTRA_CA_CERTS` |
| npm 12.2 (on the Ubuntu Node) | refuses | trusts | trusts | trusts | refuses | follows its Node: `NODE_EXTRA_CA_CERTS` under NodeSource |
| Python 3.14 `urllib` | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| requests 2.32 Debian / 2.34 PyPI (with PyPI `certifi`) | refuses | **refuses** | trusts | refuses | refuses | `REQUESTS_CA_BUNDLE` |
| httpx 0.29 | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| pip 26.3 (truststore) | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` (or `PIP_CERT`) |
| uv 0.13 | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| gh 2.46 (Go `crypto/x509`; stands for Go programs) | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| Bun 1.4 `fetch` | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| Rust reqwest 0.12 + rustls, `rustls-native-certs` | refuses | trusts | trusts | trusts | refuses | `SSL_CERT_FILE` |
| Rust reqwest 0.12 + rustls, **`webpki-roots`** | refuses | **refuses** | **refuses** | refuses | refuses | **pins**: compiled-in roots, can't be told. Falls back to level 1 |

Read plainly:
- Nothing trusts the Labib CA by accident (column "none"), and **every client enforces the name constraints**
  (column "outside": OpenSSL, GnuTLS, Go, rustls, BoringSSL in Bun, Node all refuse a leaf outside them). The §3.2 safety
  claim holds.
- The design's variable list is right and sufficient: `SSL_CERT_FILE` alone misses git (GnuTLS), requests, and
  nodejs.org-built Node, which need exactly `GIT_SSL_CAINFO`, `REQUESTS_CA_BUNDLE` and `NODE_EXTRA_CA_CERTS`.
- The one pinning client found is Rust with `webpki-roots` (the reqwest default when built with rustls). Not checked:
  Deno and Java (not installed here), Go beyond gh (same standard library), the AWS CLI, Cargo, and a headless Chromium
  an agent might start (Playwright uses NSS and ignores the environment, so it would refuse and fall back to level 1).

**How clients refuse** (the server's view of the handshake), which matters for §3.2's fallback ("the egress notices the
client's `unknown_ca` alert"):

| Client | What the egress would see |
|---|---|
| Python (OpenSSL), pip, uv, Rust rustls | alert `unknown_ca` (or `certificate_unknown` for the name-constraint case) |
| gh / Go | alert `bad_certificate` |
| Node, npm | connection closed with **no alert** (EOF) |
| curl, git | TCP reset after the handshake |
| Bun | closed, nothing readable |

So the egress must treat **any** abort between sending its certificate and receiving the first request (an alert of
any kind, EOF or reset) as "this program refused the Labib CA", not only `unknown_ca`.

## 3. Throughput and cost (§6.1)

Direct versus through REDIRECT to the splicing egress stub, medians (n = 5, the shaped run n = 3). The stub is a
thread pair per connection with 64 KB buffers; the real egress would be async Rust.

| Setup | Test | Direct | Held path | Change |
|---|---|---|---|---|
| **gVisor, veth, 1 Gbit/s + 10 ms (netem)** | 500 MB download | 118 MB/s | 118 MB/s | **0%** (line rate) |
| | 500 MB upload (direction not shaped) | 366 MB/s | 338 MB/s | 7% |
| | new connection + one request/answer | 20.37 ms | 21.06 ms | **+0.70 ms** (3.4%) |
| gVisor, veth, unshaped | 500 MB download | 6142 MB/s | 2395 MB/s (1636 to 2947) | CPU ceiling, 61% |
| | 500 MB upload | 6802 MB/s | 1936 MB/s | 72% |
| | new connection | 163 µs | 496 µs | +333 µs |
| gVisor, all on its loopback (client, egress and upstream in one netstack) | 500 MB download | 3855 MB/s | 115 MB/s (98 to 470) | erratic |
| | new connection | 209 µs | 559 µs | +350 µs |
| Linux netns, loopback | 500 MB download | 10995 MB/s | 5213 MB/s | |
| | new connection | 40 µs | 91 µs | +51 µs |

Egress stub memory (RSS): 6 to 8 MB idle under gVisor (3 MB on Linux); **83 to 88 MB with 200 idle connections under
gVisor** (32 MB on Linux).

Against the budgets:
- **500 MB download at most 15% slower: met.** On a 1 Gbit/s link the held stream runs at line rate; the held path's
  ceiling over a real veth is about 1.6 to 2.9 GB/s, ten times a 1 Gbit/s link. The all-loopback gVisor numbers dip to
  ~100 MB/s, but that layout puts three busy endpoints in one netstack and is not the production path (the egress's
  upstream leg leaves over the NIC).
- **`npm install` at most 10% slower: not measured directly** (no internet inside a rootless sandbox, see below).
  Estimate from the per-connection cost: +0.3 to 0.7 ms per new connection; npm keeps connections alive, so an install
  that opens a few dozen connections pays tens of milliseconds over a run of tens of seconds, well under 1%.
- **Egress memory under 50 MB at 200 open connections: the stub misses it under gVisor** (thread stacks are counted in
  full). The real egress must be async (one task per connection, buffers of 16 to 64 KB), not a thread pair; re-measure
  in phase 2.

## 4. REDIRECT or explicit proxy

**REDIRECT.** Everything §2.1 needs works under today's `runsc`: owner match by uid and gid, REDIRECT for TCP and UDP,
`SO_ORIGINAL_DST` for both families, per-gid ports, fail-closed when the egress is gone, and the rules can't be changed
from a session. The explicit-proxy fallback (§2.1, last paragraph) is not needed. Explicit `CONNECT` still works on the
same port, and `SO_ORIGINAL_DST` tells the two apart for free: on a direct connection it returns the listener's own
address.

## What the design should change (for phases 1 and 2)

1. **hostd: `NET_ADMIN` and `NET_RAW`** in `COMPUTER_CAPS` under `runsc` only, and the runtime must run with
   `--net-raw`. Best as its own Docker runtime name (`runsc-net`, `runtimeArgs: ["--net-raw"]`) so backup jobs keep
   plain `runsc`. The start script drops both from every service's bounding set after writing the rules.
2. **A per-gid catch-all at the end of `OUTPUT`**: after the own-port `ACCEPT`, the 3200 to 3263 `REJECT`, the DNS
   `ACCEPT` and the loopback `ACCEPT`, add `-p udp -j REJECT` and then `-j DROP`. That closes ICMP and anything that isn't
   TCP or UDP, and makes QUIC fail at once instead of after a timeout. No negated matches needed (all tested in
   `mechanism.sh`).
3. **The session gid must be the primary gid** (as §2.1 already says): a supplementary-only gid is not matched by gVisor
   or Linux.
4. **Self-test by canary connection only**: gVisor has no counters and prints the owner match as "unsupported revision".
5. **CA refusal detection**: any handshake abort after the egress's certificate, not only `unknown_ca` (Node sends no
   alert, curl and git reset, Go sends `bad_certificate`).
6. **The egress is async**: the thread-pair stub uses 84 MB at 200 connections under gVisor.
7. Name constraints: a `permittedSubtrees` entry for `github.com` also covers every subdomain of it. "Exactly the chosen
   hosts" means "the chosen hosts and their subdomains" unless `excludedSubtrees` are added; say so in §3.2.

Side finding for the owner: **the gVisor install commands in `labib/hostd/README.md` ("gVisor (host1: install by hand,
once)") no longer work.** `releases/release/latest/x86_64/runsc` and its `.sha512` now answer 404; releases ship as one
`gvisor.tar.bz2` holding `runsc`, `containerd-shim-runsc-v1` and a `gvisor-bin/` folder of sidecar binaries that must
stay next to `runsc`. Not changed here (outside this phase).

## What could not be checked here, and why

| Not checked | Why | What it takes |
|---|---|---|
| The production shape: Docker with a `runsc` runtime, a container with `--cap-add NET_ADMIN --cap-add NET_RAW` on a Docker bridge with real internet | needs root (installing a runtime into dockerd) and this machine's Docker is the owner's Kiri context | the owner's commands below, on a scratch VM, never host1 |
| `npm install` of a fixed lockfile through the hold, and a 500 MB download from the real internet | the rootless sandbox has no route out (`--network=sandbox` refuses `--rootless`; the veth setup has no uplink without root) | same |
| gVisor's KVM platform, and host1's CPU | the spike used gVisor's default platform (systrap) on this machine; host1 is a different VPS | phase 2 bench on host1 after the owner's yes |
| The real egress's memory, TLS termination (level 2), HTTP/2 | phase 2 and 3 work | phase 2 and 3 benches |
| Deno, Java, Cargo, AWS CLI, Playwright's Chromium in the trust matrix | not installed here | rerun `run.sh trust` where they are |

The owner's commands, as root on a scratch Linux VM with dockerd (not host1, not this machine's Kiri context):

```sh
REL=20261130.0; ARCH=$(uname -m)
URL=https://storage.googleapis.com/gvisor/releases/release/$REL/$ARCH
cd /tmp && curl -fsSLO $URL/gvisor.tar.bz2 && curl -fsSLO $URL/gvisor.tar.bz2.sha512 && sha512sum -c gvisor.tar.bz2.sha512
mkdir -p /opt/gvisor && tar xjf gvisor.tar.bz2 -C /opt/gvisor  # runsc keeps its gvisor-bin/ sidecars next to it
/opt/gvisor/runsc install --runtime=runsc-net -- --net-raw     # adds "runsc-net" with runtimeArgs ["--net-raw"] to /etc/docker/daemon.json
kill -HUP "$(pidof dockerd)"
# from a checkout of this branch, after scripts/net-hold-spike/run.sh build:
docker run --rm --runtime=runsc-net --cap-add NET_ADMIN --cap-add NET_RAW \
  -v "$PWD/scripts/net-hold-spike:/s:ro" -v "$PWD/.spike/bin/nhs:/nhs:ro" debian:trixie-slim sh -c \
  'apt-get update -qq && apt-get install -y -qq iptables iproute2 python3 util-linux >/dev/null && sh /s/mechanism.sh /nhs /s/udp.py'
```

Expected: the same 26 `PASS` lines. For the budgets, the same container with the image's Node, an `npm ci` of a fixed
lockfile run once as gid 1000 and once as a redirected gid (with the `nhs egress <port> splice` stub), and a 500 MB
download from a public mirror both ways.
